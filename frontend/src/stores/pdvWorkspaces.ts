import { defineStore } from 'pinia'
import { computed, markRaw, ref, watch, onScopeDispose } from 'vue'
import { useAuthStore } from './auth'
import { createPdvStore, type PdvStore } from './pdv'

const STORAGE = 'eleven:pdv:workspaces:v1'
const LIMIT = 12
type Workspace = { id: string; label: string; store: PdvStore }

export const usePdvWorkspaces = defineStore('pdv-workspaces', () => {
  const auth = useAuthStore()
  const tabs = ref<Workspace[]>([])
  const activeId = ref('')
  const storageError = ref(false)
  const active = computed(() => tabs.value.find(tab => tab.id === activeId.value))
  let identity = '', token: string | null = null
  let restoring = false
  let timer: ReturnType<typeof setTimeout> | undefined
  const owner = () => auth.user && JSON.stringify([auth.user.id, auth.user.access_profile || 'standard',
    auth.user.role, auth.user.sales_scope, auth.user.vendedor_id, auth.user.sales_seller, auth.user.ativo, auth.user.must_change_password])

  function create(label?: string, id = crypto.randomUUID()) {
    if (tabs.value.length >= LIMIT || tabs.value.some(tab => tab.id === id)) return null
    const store = markRaw(createPdvStore(`pdv-workspace:${id}`)())
    const tab = { id, label: label || `Atendimento ${tabs.value.length + 1}`, store }
    tabs.value.push(tab)
    activeId.value = id
    return tab
  }
  function select(id: string) {
    if (tabs.value.some(tab => tab.id === id)) activeId.value = id
  }
  function close(id: string) {
    const tab = tabs.value.find(item => item.id === id)
    if (!tab || tab.store.loading || tab.store.pendingOrder || tab.store.checkoutUncertain) return false
    tab.store.$dispose()
    tabs.value = tabs.value.filter(item => item.id !== id)
    if (!tabs.value.length) create()
    else if (activeId.value === id) activeId.value = tabs.value[0].id
    return true
  }
  function clear() {
    clearTimeout(timer)
    for (const tab of tabs.value) tab.store.$dispose()
    tabs.value = []; activeId.value = ''
    try { sessionStorage.removeItem(STORAGE) } catch { /* Memory still clears. */ }
  }
  function initialize() {
    const next = owner()
    if (!next || !auth.token) {
      // Network revalidation is not logout; keep the same operator's drafts.
      if (auth.status === 'guest' || !auth.token) { clear(); identity = ''; token = null }
      return
    }
    if (identity === next && token === auth.token) return
    if (identity) clear()
    identity = next; token = auth.token
    restoring = true
    try {
      const saved = JSON.parse(sessionStorage.getItem(STORAGE) || 'null')
      if (saved?.owner === identity && saved.expiresAt > Date.now() && Array.isArray(saved.tabs)) {
        for (const value of saved.tabs.slice(0, LIMIT)) {
          if (typeof value.id !== 'string' || typeof value.label !== 'string') continue
          create(value.label, value.id)?.store.restore(value.draft)
        }
        select(saved.activeId)
      }
    } catch { storageError.value = true }
    if (!tabs.value.length) create()
    restoring = false
  }
  watch([() => auth.user, () => auth.token, () => auth.status], initialize, { deep: true, flush: 'sync', immediate: true })
  function persist() {
    clearTimeout(timer)
    if (restoring || !identity || !tabs.value.length) return
    try {
      sessionStorage.setItem(STORAGE, JSON.stringify({ owner: identity, expiresAt: Date.now() + 24 * 60 * 60 * 1000,
        activeId: activeId.value, tabs: tabs.value.map(tab => ({ id: tab.id, label: tab.label, draft: tab.store.draft() })) }))
      storageError.value = false
    } catch { storageError.value = true }
  }
  watch(() => [activeId.value, ...tabs.value.map(tab => ({ id: tab.id, label: tab.label, draft: tab.store.draft() }))], () => {
    clearTimeout(timer); timer = setTimeout(persist, 150)
  }, { deep: true })
  // Persist an operation's recovery key BEFORE the network promise can settle.
  watch(() => tabs.value.map(tab => [tab.store.pendingOrder, tab.store.pendingSale, tab.store.loading, tab.store.checkoutUncertain]), persist, { flush: 'sync' })
  window.addEventListener('pagehide', persist)
  document.addEventListener('visibilitychange', persist)
  onScopeDispose(() => { persist(); clearTimeout(timer); window.removeEventListener('pagehide', persist); document.removeEventListener('visibilitychange', persist) })
  return { tabs, activeId, active, storageError, create, select, close, limit: LIMIT }
})
