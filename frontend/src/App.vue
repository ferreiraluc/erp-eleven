<template>
  <div id="app">
    <a class="skip-link" href="#main-content">{{ $t('access.skipToContent') }}</a>
    <AccountNavigation
      v-if="auth.status !== 'offline' && (!route.matched.some(record => record.path === '/dashboard') || !auth.isAuthenticated)"
      :class="{ 'operational-account-bar': route.meta.requiresAuth }"
    />
    <NotificationInvitation v-if="auth.isAuthenticated" />
    <div v-if="auth.workingLocally" class="connection-status" role="status">
      <span>{{ uiText(route.path === '/pdv' ? 'Sem conexão · Rascunho local' : 'Sem conexão · Dados salvos') }}</span>
      <button :disabled="retryingOffline" @click="retrySession">{{ uiText('Reconectar') }}</button>
      <button @click="logout">{{ $t('common.logout') }}</button>
    </div>
    <main v-if="auth.status === 'offline' && !auth.workingLocally && auth.offlineViewer" id="main-content" tabindex="-1">
      <OfflineCatalog :key="auth.offlineViewer.id" :user-name="auth.offlineViewer.name" :loading="retryingOffline" @retry="retrySession" @logout="logout" />
    </main>
    <div v-else-if="auth.status === 'checking'" class="session-state" role="status">{{ $t('access.checking') }}</div>
    <section v-else-if="auth.status === 'error' && route.meta.requiresAuth" class="session-state session-error" role="alert">
      <p>{{ $t('access.connectionError') }}</p>
      <div><button class="erp-button erp-button--secondary" @click="retrySession">{{ $t('common.refresh') }}</button><button class="erp-button erp-button--secondary" @click="logout">{{ $t('common.logout') }}</button></div>
    </section>
    <main v-else-if="!route.meta.requiresAuth || auth.isAuthenticated || auth.workingLocally" id="main-content" tabindex="-1">
      <RouterView v-if="!auth.isReseller || resellerCanVisit(route.path)" :key="`${auth.user?.id || 'guest'}:${auth.user?.access_profile || 'standard'}`" />
      <OfflineCacheStatus v-if="isNativeSession() && auth.isAuthenticated && route.path === '/dashboard'" />
    </main>
    <NotificationToast />
  </div>
</template>
<script setup lang="ts">
import { defineAsyncComponent, onBeforeUnmount, ref, watch } from 'vue'
import { uiText } from '@/i18n/uiText'
import { useCurrencyStore } from '@/stores/currency'
import { RouterView, useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import NotificationToast from '@/components/NotificationToast.vue'
import AccountNavigation from '@/components/AccountNavigation.vue'
import { logoutToLogin } from '@/services/logoutNavigation'
import { prepareCatalogIndex } from '@/services/catalogIndex'
const NotificationInvitation = defineAsyncComponent(() => import('@/components/notifications/NotificationInvitation.vue'))
import { useNotificationCenter } from '@/stores/notificationCenter'
import { safeNotificationPath } from '@/services/notifications'
import { resellerCanVisit } from '@/services/accessProfile'
import { isNativeSession } from '@/services/nativeSessionVault'
import { storedToken, tokenIsCurrent } from '@/services/sessionStorage'
import { prepareOfflineCatalog, stopOfflineCatalog } from '@/services/offlineCatalog'
const OfflineCatalog = defineAsyncComponent(() => import('@/components/offline/OfflineCatalog.vue').then(module => module.default))
const OfflineCacheStatus = defineAsyncComponent(() => import('@/components/offline/OfflineCacheStatus.vue').then(module => module.default))
const auth = useAuthStore(), router = useRouter(), route = useRoute()
const retryingOffline = ref(false)
watch(() => [auth.status, auth.token, auth.user?.id, auth.offlineViewer?.id], () => {
  if (!isNativeSession()) return
  const token = auth.token
  const userId = auth.isAuthenticated ? auth.user?.id : auth.status === 'offline' ? auth.offlineViewer?.id : undefined
  if (!token || !userId) { stopOfflineCatalog(); return }
  void prepareOfflineCatalog({ userId, token, isCurrent: () => storedToken() === token && tokenIsCurrent(token) &&
    (auth.isAuthenticated && auth.user?.id === userId || auth.status === 'offline' && auth.offlineViewer?.id === userId) })
}, { immediate: true })
// On the web, fetch the two most-used routes only after the first render.
watch(() => auth.isAuthenticated && auth.user?.id, (id, _, cleanup) => {
  if (!id || isNativeSession() || auth.user?.must_change_password) return
  const token = auth.token
  const timer = setTimeout(() => {
    if (document.hidden || token !== storedToken() || !navigator.onLine) return
    void prepareCatalogIndex(id)
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection
    if (connection?.saveData || connection?.effectiveType?.includes('2g')) return
    void import('@/views/DashboardView.vue').catch(() => {})
    if (!auth.isReseller) void import('@/views/PDVEntryView.vue').catch(() => {})
    void import('@/views/inventory/InventoryListView.vue').catch(() => {})
  }, 3500)
  cleanup(() => clearTimeout(timer))
}, { immediate: true })
function connectivityChanged() {
  if (auth.token && !auth.isLoading && !document.hidden) void retrySession()
}
// A router may stay connected to Wi-Fi while its upstream connection is down.
let lastProbe = 0
function checkConnection() {
  if (!auth.canProbeConnection() || Date.now() - lastProbe < 15000) return
  lastProbe = Date.now()
  connectivityChanged()
}
watch(() => auth.status, (status, _, cleanup) => {
  if (status !== 'offline') return
  const timer = setInterval(() => { if (navigator.onLine) connectivityChanged() }, 30000)
  cleanup(() => clearInterval(timer))
}, { immediate: true })
window.addEventListener('erp:check-connection', checkConnection)
window.addEventListener('online', connectivityChanged)
window.addEventListener('offline', connectivityChanged)
onBeforeUnmount(() => {
  stopOfflineCatalog()
  window.removeEventListener('erp:check-connection', checkConnection)
  window.removeEventListener('online', connectivityChanged)
  window.removeEventListener('offline', connectivityChanged)
})
const notificationCenter = useNotificationCenter()
watch([() => auth.isAuthenticated, () => auth.isReseller, () => route.path], ([authenticated, reseller]) => {
  if (authenticated && reseller && !resellerCanVisit(route.path)) void router.replace(auth.user?.must_change_password ? '/conta' : '/dashboard')
}, { immediate: true })
function notificationMessage(event: MessageEvent) {
  if (!auth.isAuthenticated || event.data?.user_id !== auth.user?.id) return
  if (event.data.type === 'eleven-notification-refresh') void notificationCenter.refreshFromPush()
  if (event.data.type === 'eleven-notification-open') {
    const path = safeNotificationPath(event.data.action_path)
    if (path) void router.push(path)
  }
}
navigator.serviceWorker?.addEventListener('message', notificationMessage)
onBeforeUnmount(() => navigator.serviceWorker?.removeEventListener('message', notificationMessage))
const currency = useCurrencyStore()
watch(() => auth.isAuthenticated && auth.user?.id, id => { if (id) void currency.loadCurrentRates() }, { immediate: true })
async function retrySession() {
  if (retryingOffline.value) return
  retryingOffline.value = true
  const ownerToken = auth.token
  try {
    const valid = await auth.ensureSession(true)
    if (auth.isLoading || (auth.token !== ownerToken && auth.token)) return
    if (valid && auth.user?.must_change_password) await router.replace('/conta')
    else if (!valid && auth.status === 'offline' && !auth.workingLocally) await router.replace('/inventory')
    else if (!valid && auth.status === 'guest') await router.replace('/login')
  } finally { retryingOffline.value = false }
}
function logout() { return logoutToLogin(auth, router) }
</script>
<style>
@media (max-width: 768px) {
  #app > .operational-account-bar { display: none; }
}
.connection-status { display:flex; align-items:center; justify-content:center; gap:.6rem; padding:0 .4rem; height:2.25rem; color:#854d0e; background:#fef9c3; font-size:.76rem; }
.connection-status span { min-width:0; overflow-wrap:anywhere; }
.connection-status button { min-height:2rem; font-weight:600; color:#713f12; text-decoration:underline; }
.connection-status + #main-content .pdv-root { height:calc(100dvh - 2.25rem); }
.session-error { align-content: center; gap: 1rem; padding: 1.5rem; text-align: center; }
.session-error p { max-width: 36rem; margin: 0; }
.session-error button { margin: 0 .4rem; padding: .55rem .9rem; border: 1px solid #cbd5e1; border-radius: 8px; background: white; color: #1d4ed8; cursor: pointer; }
.session-state{min-height:70vh;display:grid;place-items:center;color:#64748b;font-size:16px}
.skip-link {
  position: fixed;
  z-index: 10000;
  top: var(--space-2);
  left: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  background: var(--color-brand-700);
  color: #fff;
  font-weight: 700;
  text-decoration: none;
  transform: translateY(calc(-100% - var(--space-4)));
  transition: transform var(--motion-fast);
}
.skip-link:focus { transform: translateY(0); }
#main-content:focus { outline: none; }
</style>
