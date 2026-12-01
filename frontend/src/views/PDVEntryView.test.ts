import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { createPinia, setActivePinia, disposePinia } from 'pinia'
import i18n from '@/i18n'
import PDVEntryView from './PDVEntryView.vue'
import { useAuthStore } from '@/stores/auth'
import { usePdvWorkspaces } from '@/stores/pdvWorkspaces'
import type { User } from '@/services/api'

vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }), useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))
vi.mock('./PDVView.vue', () => ({ default: { template: '<div><slot name="workspaces" /></div>' } }))
let app: App, root: HTMLDivElement, pinia: ReturnType<typeof createPinia>
beforeEach(async () => {
  sessionStorage.clear(); pinia = createPinia(); setActivePinia(pinia)
  const auth = useAuthStore(); auth.token = 'synthetic'; auth.status = 'authenticated'
  auth.user = { id: 'qa', nome: 'QA', role: 'ADMIN', ativo: true } as User
  root = document.createElement('div'); document.body.append(root)
  app = createApp(PDVEntryView).use(pinia).use(i18n); app.mount(root); await nextTick()
})
afterEach(() => { app.unmount(); root.remove(); disposePinia(pinia); vi.restoreAllMocks() })
it('closes the chosen background tab from its own bubble, with confirmation, preserving the active basket', async () => {
  const work = usePdvWorkspaces(), first = work.active!
  first.store.clienteNome = 'Ana'; first.store.addItem({item_id:null,item_name:'Peça QA',quantity:1,unit_price_gs:6000,original_price_gs:6000,original_price:6000,sale_currency:'PYG',discount_gs:0,is_avulso:true,location:'loja',item_sku:null,item_category:null,item_size:null,item_color:null,image_data:null})
  const plus = root.querySelector<HTMLButtonElement>('.workspace-add')!
  expect(plus.textContent).toBe('+'); expect(plus.getAttribute('aria-label')).toBe('Novo atendimento')
  plus.click(); await nextTick(); const activeId = work.activeId
  const bubbles = root.querySelectorAll('.workspace-tab')
  expect(bubbles).toHaveLength(2); expect(bubbles[0].querySelector('button button')).toBeNull()
  const close = bubbles[0].querySelector<HTMLButtonElement>('.workspace-tab-close')!
  expect(close.getAttribute('aria-label')).toContain('Ana')
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  close.click(); await nextTick(); expect(work.tabs).toHaveLength(2)
  confirm.mockReturnValue(true); close.click(); await nextTick()
  expect(work.tabs).toHaveLength(1); expect(work.activeId).toBe(activeId)
})
it('locks closing a busy background tab and retains a usable tab when the last one closes', async () => {
  const work = usePdvWorkspaces(), first = work.active!; first.store.loading = true
  work.create(); await nextTick()
  expect(root.querySelector<HTMLButtonElement>('.workspace-tab-close')!.disabled).toBe(true)
  first.store.loading = false; work.close(first.id); await nextTick()
  root.querySelector<HTMLButtonElement>('.workspace-tab-close')!.click(); await nextTick()
  expect(work.tabs).toHaveLength(1); expect(work.active).toBeDefined()
})
