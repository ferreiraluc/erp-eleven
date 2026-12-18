import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createRouter, createMemoryHistory } from 'vue-router'
import { createAuthGuard } from './authGuard'
import { clearSession, saveToken } from '@/services/sessionStorage'
import type { useAuthStore } from '@/stores/auth'
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(yes => { resolve = yes }); return { promise, resolve } }
function fixture() {
  const auth = { token: 'first', isLoading: false, status: 'authenticated', isOwner: false, ownSales: true, user: { must_change_password: false, role: 'GERENTE' }, ensureSession: vi.fn().mockResolvedValue(true) } as unknown as ReturnType<typeof useAuthStore>
  const routes = ['/dashboard', '/pedidos', '/inventory', '/conta', '/usuarios', '/exchange-rates', '/notificacoes', '/inventory/labels', '/inventory/replenishment', '/pdv', '/vendas-pdv', '/clientes', '/rastreamento', '/future-module'].map(path => ({ path, component: { template: '<div />' }, meta: { requiresAuth: true, requiresOwner: path === '/usuarios' } }))
  const router = createRouter({ history: createMemoryHistory(), routes: [...routes, { path: '/login', component: { template: '<div />' }, meta: { requiresGuest: true } }] })
  router.beforeEach(createAuthGuard(() => auth))
  return { router, auth }
}
beforeEach(() => { clearSession(); saveToken('first') })
describe('Authentication navigation guard ownership', () => {
  it('lets a verified warm operator navigate to drafts and stock only with their existing scope', async () => {
    const { router, auth } = fixture()
    Object.assign(auth, { status: 'offline', workingLocally: true })
    vi.mocked(auth.ensureSession).mockResolvedValue(false)
    for (const path of ['/inventory', '/pdv', '/dashboard']) {
      await router.push(path)
      expect(router.currentRoute.value.path).toBe(path)
    }
    for (const path of ['/usuarios', '/pdv?pedido_id=123', '/inventory/labels']) {
      await router.push(path)
      expect(router.currentRoute.value.path).toBe('/dashboard')
    }
    Object.assign(auth, { isReseller: true })
    await router.push('/pdv')
    expect(router.currentRoute.value.path).toBe('/dashboard')
  })
  it('restricts offline identity to the read-only catalog regardless of requested route', async () => {
    const { router, auth } = fixture()
    auth.status = 'offline'
    auth.user = null
    vi.mocked(auth.ensureSession).mockResolvedValue(false)
    for (const path of ['/pdv', '/usuarios', '/inventory/labels', '/dashboard', '/login', '/inventory']) {
      await router.push(path)
      expect(router.currentRoute.value.path).toBe('/inventory')
    }
    auth.status = 'guest'
    await router.push('/pdv')
    expect(router.currentRoute.value.path).toBe('/login')
  })
  it('cancels a delayed failed guard instead of redirecting a newer successful navigation', async () => {
    const { router, auth } = fixture(); await router.push('/dashboard')
    const old = deferred<boolean>(); vi.mocked(auth.ensureSession).mockReturnValueOnce(old.promise)
    const first = router.push('/inventory'); await vi.waitFor(() => expect(auth.ensureSession).toHaveBeenCalledTimes(2))
    await router.push('/pedidos'); expect(router.currentRoute.value.path).toBe('/pedidos')
    old.resolve(false); await first
    expect(router.currentRoute.value.path).toBe('/pedidos')
  })
  it('cancels an old privileged request when another token takes ownership without a second navigation', async () => {
    const { router, auth } = fixture(); await router.push('/dashboard')
    const old = deferred<boolean>(); vi.mocked(auth.ensureSession).mockReturnValueOnce(old.promise)
    const pending = router.push('/inventory'); await vi.waitFor(() => expect(auth.ensureSession).toHaveBeenCalledTimes(2))
    saveToken('new-account'); auth.token = 'new-account'; old.resolve(false); await pending
    expect(router.currentRoute.value.path).toBe('/dashboard')
  })
  it('redirects a genuine expiry to login after validation clears its token', async () => {
    const { router, auth } = fixture(); await router.push('/dashboard')
    vi.mocked(auth.ensureSession).mockImplementation(async () => { clearSession(); auth.token = null; auth.status = 'guest'; return false })
    await router.push('/inventory')
    expect(router.currentRoute.value.path).toBe('/login')
  })
  it('preserves current account restrictions and first-password navigation', async () => {
    const { router, auth } = fixture(); await router.push('/usuarios')
    expect(router.currentRoute.value.path).toBe('/dashboard')
    auth.user!.must_change_password = true; await router.push('/pedidos')
    expect(router.currentRoute.value.path).toBe('/conta')
  })

  it('limits a reseller to explicit consultation routes, including direct links', async () => {
    const { router, auth } = fixture()
    Object.assign(auth, { isReseller: true, isOwner: true, ownSales: false })
    for (const path of ['/inventory?search=INV-ABC12', '/inventory/', '/exchange-rates', '/conta', '/notificacoes', '/dashboard']) {
      await router.push(path)
      expect(router.currentRoute.value.fullPath).toBe(path)
    }
    for (const path of ['/usuarios', '/pedidos', '/pdv', '/vendas-pdv?sale_id=private', '/clientes', '/rastreamento', '/inventory/labels', '/inventory/replenishment', '/future-module']) {
      await router.push(path)
      expect(router.currentRoute.value.path).toBe('/dashboard')
    }
    auth.user!.must_change_password = true
    await router.push('/inventory')
    expect(router.currentRoute.value.path).toBe('/conta')
  })
})
