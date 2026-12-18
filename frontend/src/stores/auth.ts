import { defineStore } from 'pinia'
import { ref, computed, onScopeDispose } from 'vue'
import axios from 'axios'
import { authAPI, type LoginRequest, type User } from '@/services/api'
import { clearSession, saveToken, saveSessionExpiry, sessionExpiry, storedToken, tokenIsCurrent, flushSessionStorage, sessionIsRemembered } from '@/services/sessionStorage'
import i18n from '@/i18n'
import { isNativeSession, isNativeSessionStorageError, nativeSessionStorageMessage, nativeSessionVault, type NativeOfflineViewer } from '@/services/nativeSessionVault'
import { setOfflineReadOnly } from '@/services/offlineAccess'
import { AuthOperationSuperseded, isAuthOperationSuperseded } from '@/services/authOperation'
import { clearCatalogIndex } from '@/services/catalogIndex'
import { clearOfflineCatalog } from '@/services/offlineCatalog'
import { clearNotificationDevice } from '@/services/notificationPush'

export const useAuthStore = defineStore('auth', () => {
  const user = ref<User | null>(null)
  const token = ref<string | null>(null)
  const status = ref<'unknown' | 'checking' | 'authenticated' | 'offline' | 'guest' | 'error'>('unknown')
  const offlineViewer = ref<NativeOfflineViewer | null>(null)
  const isLoading = ref(false)
  const error = ref<string | null>(null)
  let verifiedToken: string | null = null
  let checkedAt = 0
  let checking: Promise<boolean> | null = null
  let checkingToken: string | null = null
  let generation = 0
  let operationEpoch = 0
  let expiryTimer: ReturnType<typeof setTimeout> | null = null
  const isAuthenticated = computed(() => status.value === 'authenticated' && !!user.value)
  const canProbeConnection = () => isAuthenticated.value && verifiedToken === token.value && !!verifiedToken && Date.now() - checkedAt > 5000
  const workingLocally = computed(() => status.value === 'offline' && !!user.value)
  const isReseller = computed(() => user.value?.access_profile === 'reseller')
  const isOwner = computed(() => !isReseller.value && user.value?.role === 'ADMIN' && user.value?.email.toLowerCase() === 'lucas@eleven.com')
  const ownSales = computed(() => user.value?.sales_scope === 'own')
  const userRole = computed(() => user.value?.role || '')
  const userName = computed(() => user.value?.nome || '')

  function expire() {
    offlineViewer.value = null
    setOfflineReadOnly(null)
    verifiedToken = null
    cancelExpiryTimer()
    clearNotificationDevice()
    clearCatalogIndex()
    void clearOfflineCatalog().catch(() => undefined)
    operationEpoch++
    generation++
    checking = null
    checkingToken = null
    clearSession()
    user.value = null
    token.value = null
    checkedAt = 0
    status.value = 'guest'
    isLoading.value = false
    error.value = null
  }

  function cancelExpiryTimer() {
    if (expiryTimer !== null) clearTimeout(expiryTimer)
    expiryTimer = null
  }

  function scheduleExpiry(ownerToken: string) {
    cancelExpiryTimer()
    const deadline = sessionExpiry(ownerToken)
    if (deadline === null) return
    expiryTimer = setTimeout(() => {
      expiryTimer = null
      // A timer from a former login must never sign the next user out.
      if (storedToken() !== ownerToken || token.value !== ownerToken) return
      if (tokenIsCurrent(ownerToken)) { scheduleExpiry(ownerToken); return }
      window.dispatchEvent(new Event('erp:session-expired'))
    }, Math.min(Math.max(0, deadline - Date.now()), 2147483647))
  }

  async function ensureSession(force = false): Promise<boolean> {
    const saved = storedToken()
    if (!saved || !tokenIsCurrent(saved)) { expire(); return false }
    const enterOffline = () => {
      if (!tokenIsCurrent(saved) || storedToken() !== saved) return false
      const native = isNativeSession()
      const viewer = native ? nativeSessionVault().offlineViewer(saved) : null
      // Only the original, verified in-memory session can keep an operational draft.
      // Never hydrate permissions from browser storage or the native catalog.
      const owner = user.value
      const warm = verifiedToken === saved && token.value === saved && owner?.ativo &&
        !owner.must_change_password && ['standard', 'reseller'].includes(owner.access_profile || 'standard') &&
        (!native || (viewer?.id === owner.id && viewer.profile === (owner.access_profile || 'standard')))
      if (!warm && !viewer) return false
      setOfflineReadOnly(saved)
      offlineViewer.value = viewer
      if (!warm) { user.value = null; verifiedToken = null }
      status.value = 'offline'
      token.value = saved
      checkedAt = 0
      error.value = null
      scheduleExpiry(saved)
      return true
    }
    if (!navigator.onLine && enterOffline()) return false
    if (checking && checkingToken === saved) return checking
    if (!force && status.value === 'offline' && saved === token.value) return false
    if (!force && isAuthenticated.value && saved === token.value && Date.now() - checkedAt < 60000) return true
    const current = ++generation
    // Keep an already verified view mounted during background validation so an
    // ordinary window focus does not discard an in-progress form.
    if ((!isAuthenticated.value && status.value !== 'offline') || token.value !== saved) status.value = 'checking'
    token.value = saved
    scheduleExpiry(saved)
    checkingToken = saved
    checking = (async () => {
      try {
        const verified = await authAPI.getCurrentUser(saved)
        if (current !== generation || saved !== storedToken()) return false
        saveSessionExpiry(saved, verified.session_expires_at)
        if (isNativeSession()) {
          nativeSessionVault().rememberOfflineViewer(saved, verified.ativo && !verified.must_change_password &&
            (!verified.access_profile || ['standard', 'reseller'].includes(verified.access_profile)) ? {
              id: verified.id, name: verified.nome.slice(0, 200), profile: verified.access_profile || 'standard', verifiedAt: Date.now(),
            } : null)
          await flushSessionStorage()
        }
        if (current !== generation || saved !== storedToken()) return false
        if (!tokenIsCurrent(saved)) {
          window.dispatchEvent(new Event('erp:session-expired'))
          return false
        }
        scheduleExpiry(saved)
        verifiedToken = saved
        user.value = verified
        if (!navigator.onLine && enterOffline()) return false
        offlineViewer.value = null
        setOfflineReadOnly(null)
        status.value = 'authenticated'
        checkedAt = Date.now()
        error.value = null
        return true
      } catch (e) {
        if (isNativeSessionStorageError(e) && current === generation) {
          expire()
          status.value = 'error'
          error.value = nativeSessionStorageMessage(String(i18n.global.locale.value))
          return false
        }
        if (current !== generation || saved !== storedToken()) return false
        if (axios.isAxiosError(e) && [401, 403].includes(e.response?.status || 0)) expire()
        else {
          const unavailable = axios.isAxiosError(e) && !axios.isCancel(e) && (
            (!e.response && ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(e.code || '')) ||
            [502, 503, 504].includes(e.response?.status || 0))
          if (unavailable && enterOffline()) return false
          offlineViewer.value = null
          status.value = 'error'
          user.value = null
          error.value = i18n.global.t('access.connectionError')
        }
        return false
      } finally { if (current === generation) { checking = null; checkingToken = null } }
    })()
    return checking
  }

  function assertOperation(epoch: number, expectedToken: string | null) {
    if (epoch !== operationEpoch || storedToken() !== expectedToken) throw new AuthOperationSuperseded()
  }

  async function login(credentials: LoginRequest, remember = true) {
    expire()
    const operation = operationEpoch
    let expectedToken: string | null = null
    isLoading.value = true
    error.value = null
    try {
      const result = await authAPI.login({ ...credentials, email: credentials.email.trim().toLowerCase() })
      assertOperation(operation, null)
      saveToken(result.access_token, remember)
      expectedToken = result.access_token
      if (isNativeSession()) await flushSessionStorage()
      assertOperation(operation, result.access_token)
      if (!await ensureSession(true)) throw new Error('session_not_verified')
      assertOperation(operation, result.access_token)
      return result
    } catch (e) {
      if (isNativeSessionStorageError(e) && operation === operationEpoch) {
        expire()
        error.value = nativeSessionStorageMessage(String(i18n.global.locale.value))
        throw e
      }
      if (operation !== operationEpoch || storedToken() !== expectedToken || isAuthOperationSuperseded(e)) throw new AuthOperationSuperseded()
      if (!error.value) {
        const status = axios.isAxiosError(e) ? e.response?.status : undefined
        error.value = i18n.global.t(status === 429 ? 'access.tooManyAttempts' : status === 401 || status === 422 ? 'access.invalidLogin' : 'access.connectionError')
      }
      throw e
    } finally { if (operation === operationEpoch) isLoading.value = false }
  }

  async function changePassword(currentPassword: string, newPassword: string) {
    const originalToken = storedToken()
    if (!originalToken || !tokenIsCurrent(originalToken)) { expire(); throw new AuthOperationSuperseded() }
    const operation = ++operationEpoch
    let expectedToken = originalToken
    const remember = sessionIsRemembered(originalToken)
    try {
      const result = await authAPI.changePassword(currentPassword, newPassword, originalToken)
      assertOperation(operation, originalToken)
      saveToken(result.access_token, remember)
      expectedToken = result.access_token
      if (isNativeSession()) await flushSessionStorage()
      assertOperation(operation, result.access_token)
      generation++
      checking = null
      checkingToken = null
      if (!await ensureSession(true)) throw new Error('session_not_verified')
      assertOperation(operation, result.access_token)
      return result
    } catch (e) {
      if (isNativeSessionStorageError(e) && operation === operationEpoch) {
        expire()
        error.value = nativeSessionStorageMessage(String(i18n.global.locale.value))
        throw e
      }
      if (operation !== operationEpoch || storedToken() !== expectedToken || isAuthOperationSuperseded(e)) throw new AuthOperationSuperseded()
      throw e
    }
  }

  async function logout() {
    const originalToken = storedToken()
    // Remove private UI immediately. Only this captured token may be revoked;
    // a delayed response never clears the next user's identity.
    expire()
    const operation = operationEpoch
    try {
      // Revoke even if native disk cleanup fails, and never leave a token visible
      // while awaiting either operation.
      await Promise.all([originalToken ? authAPI.logout(originalToken) : Promise.resolve(), flushSessionStorage()])
    } catch (e) {
      if (isNativeSessionStorageError(e) && operation === operationEpoch) error.value = nativeSessionStorageMessage(String(i18n.global.locale.value))
      throw e
    }
  }

  window.addEventListener('erp:session-expired', expire)
  onScopeDispose(() => {
    cancelExpiryTimer()
    window.removeEventListener('erp:session-expired', expire)
  })
  return { user, token, status, offlineViewer, workingLocally, canProbeConnection, isLoading, error, isAuthenticated, isOwner, isReseller, ownSales, userRole, userName,
           login, logout, expire, ensureSession, changePassword, clearError: () => { error.value = null } }
})
