import type { RouteLocationNormalized } from 'vue-router'
import type { useAuthStore } from '@/stores/auth'
import { storedToken } from '@/services/sessionStorage'
import { resellerCanVisit } from '@/services/accessProfile'

export function createAuthGuard(getAuth: () => ReturnType<typeof useAuthStore>) {
  let navigationEpoch = 0
  return async (to: RouteLocationNormalized) => {
    const navigation = ++navigationEpoch, auth = getAuth(), ownerToken = storedToken()
    const verified = await auth.ensureSession()
    // Returning a redirect from an old guard can override newer Vue navigation.
    if (navigation !== navigationEpoch) return false
    if (storedToken() !== ownerToken && (storedToken() || auth.isLoading)) return false
    if (auth.status === 'offline') {
      if (!auth.workingLocally) return to.path === '/inventory' ? true : '/inventory'
      if (!['/dashboard', '/inventory', '/pdv'].includes(to.path) || to.query?.pedido_id) return '/dashboard'
    } else if (!verified) return to.meta.requiresAuth ? '/login' : true
    if (auth.user?.must_change_password && to.path !== '/conta') return '/conta'
    if (to.meta.requiresGuest) return '/dashboard'
    if (auth.isReseller && !resellerCanVisit(to.path)) return '/dashboard'
    if (to.meta.requiresOwner && !auth.isOwner) return '/dashboard'
    if (to.meta.requiresAdmin && !auth.isOwner) return '/dashboard'
    if (to.meta.requiresManager && !['ADMIN', 'GERENTE'].includes(auth.user?.role || '')) return '/dashboard'
    if (to.meta.requiresAllSales && auth.ownSales) return '/dashboard'
    return true
  }
}
