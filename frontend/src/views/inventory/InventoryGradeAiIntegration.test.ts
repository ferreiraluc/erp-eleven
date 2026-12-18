import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, reactive, type App } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createI18n } from 'vue-i18n'
import InventoryListView from './InventoryListView.vue'
import { useInventoryStore } from '@/stores/inventory'
import type { InventoryItem } from '@/services/api'

const api = vi.hoisted(() => ({ getGradeDirectory: vi.fn(), getItemForSale: vi.fn(), getItems: vi.fn(), getGroups: vi.fn(), getSuggestions: vi.fn(), getAlertsSummary: vi.fn(), getSuppliers: vi.fn(), getDistinctValues: vi.fn() }))
const grade = vi.hoisted(() => ({ preview: vi.fn(), apply: vi.fn() }))
vi.mock('@/services/inventoryGradeAi', async importOriginal => ({
  ...await importOriginal<typeof import('@/services/inventoryGradeAi')>(), inventoryGradeAi: grade,
}))
let auth = reactive({ userRole: 'ADMIN', isOwner: false, user: { id: 'user-a' } })
vi.mock('@/services/api', () => ({ inventoryAPI: { ...api, getItemPhotos: async () => ({ additional_images: [] }) }, ocrAPI: {} }))
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => auth }))
vi.mock('@/components/inventory/GradeAiModal.vue', () => ({ default: {
  props: ['itemIds'], emits: ['close', 'applied'],
  template: '<section role="dialog" class="grade-ai-test"><span>{{ itemIds.join(",") }}</span><button @click="$emit(\'close\')">Fechar IA</button><button @click="$emit(\'applied\', \'Boss\', itemIds.length)">Concluir vínculos teste</button></section>',
} }))

let app: App | undefined, root: HTMLDivElement
const item = (id: string) => ({ id, name: `Camisa ${id}`, size: 'S', current_stock: 3, stock_loja: 1, stock_deposito: 2,
  sale_price: 10, is_active: true, alert_level: 'ok', created_at: '2026-10-08T10:00:00Z' } as InventoryItem)
async function flush() { await nextTick(); await vi.dynamicImportSettled(); for (let i = 0; i < 10; i++) { await Promise.resolve(); await nextTick() } }
async function mount() {
  root = document.createElement('div'); document.body.append(root)
  const pinia = createPinia(); setActivePinia(pinia)
  const i18n = createI18n({ legacy: false, locale: 'pt', messages: { pt: {}, es: {}, en: {} } })
  app = createApp(InventoryListView).use(pinia).use(i18n); app.mount(root); await flush()
  return { store: useInventoryStore(), i18n }
}
function button(text: string) {
  const el = Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.trim() === text)
  if (!el) throw new Error(`Missing ${text}`)
  return el
}
async function selectTwo() {
  button('Selecionar').click(); await flush()
  for (const id of ['a', 'b']) root.querySelector<HTMLElement>(`[data-item-id="${id}"]`)!.click()
  await flush()
}
beforeEach(() => {
  vi.resetAllMocks(); localStorage.clear(); sessionStorage.clear(); auth = reactive({ userRole: 'ADMIN', isOwner: false, user: { id: 'user-a' } })
  vi.stubGlobal('IntersectionObserver', class { observe() {} disconnect() {} unobserve() {} })
  api.getGradeDirectory.mockResolvedValue({ groups: [] }); api.getItemForSale.mockImplementation(async id => item(id));
  api.getGroups.mockResolvedValue([]); api.getSuggestions.mockResolvedValue([]); api.getAlertsSummary.mockResolvedValue(null); api.getSuppliers.mockResolvedValue([])
  api.getDistinctValues.mockResolvedValue({ brands: [], categories: [] })
  api.getItems.mockResolvedValue({ items: [item('a'), item('b')], page: 1, page_size: 50, total: 2, total_pages: 1 })
  grade.preview.mockResolvedValue({ target_group_key: 'Camisa conjunta', preview_token: 'signed-review-token', items: [item('a'), item('b')], source_groups: [], warnings: [] })
  grade.apply.mockResolvedValue({ count: 2 })
})
afterEach(() => { app?.unmount(); app = undefined; root?.remove(); vi.unstubAllGlobals() })

describe('Inventory AI entry and selection lifecycle', () => {
  it('keeps an existing destination identity after refreshing directory results', async () => {
    api.getGradeDirectory.mockResolvedValue({ groups: [{ group_key: 'existing-key', display_name: 'Camisa', member_count: 3 }] })
    await mount(); await selectTwo(); button('Editar grades').click(); await flush()
    const input = document.querySelector<HTMLInputElement>('.grade-destination input')!
    input.value = 'existing-key'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush()
    api.getGradeDirectory.mockResolvedValue({ groups: [] })
    document.querySelector<HTMLFormElement>('.grades-search')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await flush()
    button('Conferir vínculos').click(); await flush()
    expect(grade.preview).toHaveBeenCalledWith({ item_ids: ['a', 'b'], target_group_key: 'existing-key' })
  })
  it('organizes manually through a reviewed preview without running AI and keeps the inventory selection', async () => {
    await mount(); await selectTwo(); button('Editar grades').click(); await flush()
    const input = document.querySelector<HTMLInputElement>('.grade-destination input')!
    input.value = 'Camisa conjunta'; input.dispatchEvent(new Event('input', { bubbles: true })); await flush()
    button('Conferir vínculos').click(); await flush()
    expect(grade.preview).toHaveBeenCalledWith({ item_ids: ['a', 'b'], new_group_name: 'Camisa conjunta' })
    expect(document.querySelector('.grade-ai-test')).toBeNull()
    expect(button('Confirmar vínculos').disabled).toBe(true)
    document.querySelector<HTMLInputElement>('.grades-body input[type=checkbox]')!.click(); await flush()
    button('Confirmar vínculos').click(); await flush()
    expect(grade.apply).toHaveBeenCalledExactlyOnceWith('signed-review-token')
    expect(root.querySelectorAll('.item-card.card-selected')).toHaveLength(2)
  })
  it.each(['ADMIN', 'GERENTE'])('opens the selected IDs for %s, hides the floating bar and preserves selection when closing', async role => {
    auth.userRole = role; await mount()
    expect(document.querySelector('.grade-ai-test')).toBeNull()
    await selectTwo(); button('Editar grades').click(); await flush(); button('Analisar semelhanças com IA').click(); await flush()
    await vi.waitFor(() => expect(root.querySelector('.selection-bar')).toBeNull())
    expect(document.querySelector('.grade-ai-test span')?.textContent).toBe('a,b')
    expect(api.getItems).toHaveBeenCalledTimes(2)
    button('Fechar IA').click(); await flush(); document.querySelector<HTMLButtonElement>('.grades-dialog [data-dialog-close]')!.click(); await flush()
    expect(document.querySelector('.grade-ai-test')).toBeNull()
    expect(root.querySelectorAll('.item-card.card-selected')).toHaveLength(2)
    expect(root.querySelector('.sel-count')?.textContent).toBe('Itens selecionados: 2')
  })

  it('passes selected IDs outside the current list without silently dropping them', async () => {
    const { store } = await mount(); await selectTwo()
    store.items = [item('c')]; await flush()
    expect(root.querySelector('.sel-outside-view')?.textContent).toContain('2 fora da lista atual')
    button('Editar grades').click(); await flush(); button('Analisar semelhanças com IA').click(); await flush()
    expect(document.querySelector('.grade-ai-test span')?.textContent).toBe('a,b')
    expect(api.getItems).toHaveBeenCalledTimes(2)
  })

  it('refreshes confirmed membership data and closes the modal while keeping selected products', async () => {
    await mount(); await selectTwo(); button('Editar grades').click(); await flush(); button('Analisar semelhanças com IA').click(); await flush()
    const calls = api.getGroups.mock.calls.length
    button('Concluir vínculos teste').click(); await flush()
    expect(document.querySelector('.grade-ai-test')).toBeNull()
    expect(api.getItems.mock.calls.length).toBeGreaterThanOrEqual(3)
    expect(api.getGroups).toHaveBeenCalledTimes(calls + 1)
    expect(root.querySelectorAll('.item-card.card-selected')).toHaveLength(2)
  })

  it('does not expose the action to a seller and closes it if management permission is removed', async () => {
    await mount(); await selectTwo(); button('Editar grades').click(); await flush(); button('Analisar semelhanças com IA').click(); await flush()
    await vi.waitFor(() => expect(root.querySelector('.selection-bar')).toBeNull())
    expect(document.querySelector('.grade-ai-test')).not.toBeNull()
    auth.userRole = 'VENDEDOR'; await flush()
    expect(document.querySelector('.grade-ai-test')).toBeNull()
    expect(root.textContent).not.toContain('Grades com IA')
    expect(root.querySelector('.selection-bar')).not.toBeNull()
  })

  it.each([['es', 'Editar variantes'], ['en', 'Edit product groups']] as const)('translates the menu entry in %s', async (locale, label) => {
    const { i18n } = await mount(); await selectTwo()
    i18n.global.locale.value = locale; await flush()
    button(label).click(); await flush(); i18n.global.locale.value = 'pt'; await flush(); button('Analisar semelhanças com IA').click(); await flush()
    expect(document.querySelector('.grade-ai-test span')?.textContent).toBe('a,b')
  })
})
