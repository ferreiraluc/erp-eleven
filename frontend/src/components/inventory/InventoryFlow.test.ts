import { createPinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, type App, type Component } from 'vue'
import { createI18n } from 'vue-i18n'
import MovementModal from './MovementModal.vue'
import ItemFormModal from './ItemFormModal.vue'
import BulkTransferModal from './BulkTransferModal.vue'
import BulkEditModal from './BulkEditModal.vue'
import { inventoryMessages, useInventoryI18n } from './i18n'
import { chooseDropdown } from '@/test/dropdown'

const api = vi.hoisted(() => ({ createMovement: vi.fn(), createBatchMovement: vi.fn(), transferBulk: vi.fn(), reviewedMovements: vi.fn(),
  batchEdit: vi.fn(), createItem: vi.fn(), updateItem: vi.fn(), createGrade: vi.fn(), getByBarcode: vi.fn() }))
vi.mock('@/services/api', () => ({ inventoryAPI: { ...api, getItemPhotos: async () => ({ additional_images: [] }) }, ocrAPI: {} }))
let app: App | undefined, container: HTMLDivElement
const item = { id: 'item-1', name: 'Loja', sku_internal: 'TEST-001', current_stock: 10, stock_loja: 5, stock_deposito: 5,
  cost_price: 0, sale_price: 0, currency: 'PYG', is_active: true }
async function mount(component: Component, props: Record<string, unknown> = {}) {
  container = document.createElement('div'); document.body.append(container)
  const i18n = createI18n({ legacy: false, locale: 'pt', fallbackLocale: 'pt', messages: { pt: {}, es: {}, en: {} } })
  app = createApp(component, props).use(createPinia()).use(i18n); app.mount(container); await nextTick()
  if (component === ItemFormModal && !props.item) { button('Conferir dados').click(); await nextTick() }
  return i18n
}
function button(text: string) {
  const found = Array.from(container.querySelectorAll('button')).find(b => b.textContent?.trim() === text || b.textContent?.trim() === '3 · ' + text)
  if (!found) throw new Error(`Button missing: ${text}`)
  return found
}
function setInput(input: HTMLInputElement, value: string) {
  input.value = value; input.dispatchEvent(new Event('input', { bubbles: true }))
}
function field(label: string) {
  const group = Array.from(container.querySelectorAll('.form-group')).find(g => g.querySelector('label')?.textContent?.trim() === label)
  if (!group) throw new Error(`Field missing: ${label}`)
  return group.querySelector('input') as HTMLInputElement
}
async function reviewProduct() {
  await nextTick()
  const checkbox = container.querySelector('.intake-review-check input') as HTMLInputElement
  checkbox.checked = true; checkbox.dispatchEvent(new Event('change', { bubbles: true })); await nextTick()
  button('Continuar para estoque').click(); await nextTick()
}
beforeEach(() => { sessionStorage.clear();
  localStorage.clear(); api.createMovement.mockResolvedValue({}); api.transferBulk.mockResolvedValue({})
  api.createItem.mockResolvedValue(item); api.getByBarcode.mockResolvedValue([])
})
afterEach(() => { app?.unmount(); container?.remove(); vi.resetAllMocks() })

describe('Inventory locale and movement contracts', () => {
  it('shows permanent deletion only when editing with the owner permission', async () => {
    await mount(ItemFormModal, { item })
    expect(container.textContent).not.toContain('Excluir definitivamente')
    app?.unmount(); container.remove()
    await mount(ItemFormModal, { item, canDeletePermanently: true })
    expect(button('Excluir definitivamente')).toBeDefined()
  })
  it('translates an open movement modal and validation while retaining adjustment/location values', async () => {
    const i18n = await mount(MovementModal, { item })
    i18n.global.locale.value = 'es'; await nextTick()
    expect(container.textContent).toContain('Movimiento de stock')
    expect(container.querySelector('.item-name')?.textContent).toBe('Loja')
    i18n.global.locale.value = 'en'; await nextTick()
    expect(container.textContent).toContain('Stock movement')
    button('Adjustment').click(); await nextTick()
    button('Warehouse').click(); await nextTick()
    setInput(container.querySelector('.movement-product input') as HTMLInputElement, '0'); await nextTick()
    expect(button('Register').disabled).toBe(true)
    i18n.global.locale.value = 'es'; await nextTick()
    const reason = container.querySelector('.form-group input') as HTMLInputElement
    setInput(reason, 'Contagem local'); await nextTick()
    const check = container.querySelector('.checkbox-label input') as HTMLInputElement
    check.checked = true; check.dispatchEvent(new Event('change', { bubbles: true })); await nextTick()
    button('Registrar').click(); await nextTick()
    expect(api.reviewedMovements).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ movement_type: 'adjustment', quantity: 0, location: 'deposito', reason: 'Contagem local' })] }))
  })

  it('changes transfer labels without translating operational names or direction payload', async () => {
    const i18n = await mount(BulkTransferModal, { items: [item] })
    i18n.global.locale.value = 'en'; await nextTick()
    expect(container.textContent).toContain('Stock movement · 1')
    expect(container.querySelector('.item-name')?.textContent).toBe('Loja')
    const check = container.querySelector('.checkbox-label input') as HTMLInputElement
    check.checked = true; check.dispatchEvent(new Event('change', { bubbles: true })); await nextTick()
    button('Register').click(); await nextTick()
    expect(api.reviewedMovements).toHaveBeenCalledWith(expect.objectContaining({ items: [expect.objectContaining({ movement_type: 'transfer', location_from: 'deposito', location_to: 'loja', item_id: 'item-1', quantity: 1 })] }))
  })

  it('recovers a lost transfer response after reopening without changing the request or duplicating stock', async () => {
    api.reviewedMovements.mockRejectedValueOnce(new Error('offline'))
    await mount(BulkTransferModal, { items: [item, { ...item, id: 'item-2', name: 'Camisa M' }] })
    const check = container.querySelector('.checkbox-label input') as HTMLInputElement
    check.click(); await nextTick(); button('Registrar').click()
    await vi.waitFor(() => expect(button('Recuperar confirmação').disabled).toBe(false))
    const originalRequest = JSON.parse(JSON.stringify(api.reviewedMovements.mock.calls[0][0]))
    expect(originalRequest.items).toHaveLength(2)
    expect(container.querySelector('fieldset')?.disabled).toBe(true)
    expect(sessionStorage.getItem('eleven:movement:pending:session')).not.toBeNull()
    app?.unmount(); container.remove()
    const saved = vi.fn()
    api.reviewedMovements.mockResolvedValueOnce({ count: 2, already_applied: true })
    await mount(MovementModal, { item: { ...item, stock_loja: 6, stock_deposito: 4 }, onSaved: saved })
    expect(container.textContent).toContain('Confirmação pendente')
    button('Recuperar confirmação').click()
    await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(JSON.parse(JSON.stringify(api.reviewedMovements.mock.calls[1][0]))).toEqual(originalRequest)
    expect(sessionStorage.getItem('eleven:movement:pending:session')).toBeNull()
  })

  it('preserves interpolation keys in all translations and formats numbers with reactive locale', async () => {
    const tokens = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort()
    for (const [source, languages] of Object.entries(inventoryMessages)) {
      expect(languages).toHaveLength(2)
      for (const translated of languages) {
        expect(translated.trim()).not.toBe('')
        expect(tokens(translated), source).toEqual(tokens(source))
      }
    }
    const Harness = defineComponent({ setup() { const { tr, numberLocale } = useInventoryI18n()
      return () => h('p', `${tr('Já pertence ao grupo: {group}', { group: 'Loja' })} / ${Number(1234.5).toLocaleString(numberLocale())} / ${tr('Saldo insuficiente no local de origem: disponível 2, solicitado 8.')}`)
    } })
    const i18n = await mount(Harness)
    expect(container.textContent).toContain('1.234,5')
    i18n.global.locale.value = 'en'; await nextTick()
    expect(container.textContent).toContain('Already belongs to group: Loja / 1,234.5')
    expect(container.textContent).toContain('Insufficient source stock: available 2, requested 8.')
    i18n.global.locale.value = 'es'; await nextTick()
    expect(container.textContent).toContain('Ya pertenece al grupo: Loja')
  })
})

describe('Initial stock registration failures', () => {
  it('rejects a fractional initial balance before creating any item', async () => {
    await mount(ItemFormModal)
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Loja')
    await reviewProduct()
    setInput(field('Estoque inicial'), '1.5')
    button('Criar').click(); await nextTick()
    expect(api.createItem).not.toHaveBeenCalled()
    expect(api.createMovement).not.toHaveBeenCalled()
    expect(container.textContent).toContain('Estoque inicial deve ser inteiro')
  })

  it('reports an item already created when initial stock fails and prevents a duplicate retry', async () => {
    api.createMovement.mockRejectedValue({ response: { status: 409, data: { detail: 'O saldo por local diverge do total ou está negativo. Confira o inventário e registre um ajuste antes de movimentar.' } } })
    const saved = vi.fn(), partial = vi.fn()
    const i18n = await mount(ItemFormModal, { onSaved: saved, onPartial: partial })
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Loja')
    await reviewProduct()
    setInput(field('Estoque inicial'), '5')
    button('Criar').click()
    await vi.waitFor(() => expect(partial).toHaveBeenCalledWith([item]))
    expect(saved).not.toHaveBeenCalled()
    expect(api.createItem).toHaveBeenCalledTimes(1)
    expect(api.createMovement).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Cadastro parcialmente concluído')
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('TEST-001')
    expect(Array.from(container.querySelectorAll('.modal-footer button')).map(b => b.textContent?.trim())).toEqual(['Fechar'])
    i18n.global.locale.value = 'en'; await nextTick()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Registration partially completed')
    expect(api.createItem).toHaveBeenCalledTimes(1)
  })

  it('keeps a normal successful creation flow with exactly one initial movement', async () => {
    const saved = vi.fn(), partial = vi.fn()
    await mount(ItemFormModal, { onSaved: saved, onPartial: partial })
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Loja')
    await reviewProduct()
    setInput(field('Estoque inicial'), '3')
    button('Criar').click()
    await vi.waitFor(() => expect(saved).toHaveBeenCalledWith(item))
    expect(partial).not.toHaveBeenCalled()
    expect(api.createMovement).toHaveBeenCalledWith(expect.objectContaining({ item_id: 'item-1', quantity: 3, location: 'loja' }))
  })

  it('reuses the typed starting quantity when enabling a grade and keeps individual overrides', async () => {
    await mount(ItemFormModal)
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Camiseta')
    await reviewProduct(); setInput(field('Estoque inicial'), '3')
    button('Criar grade deste modelo').click(); await nextTick()
    button('Navy').click(); await nextTick()
    expect(field('Estoque inicial por tamanho').value).toBe('3')
    const quantity = container.querySelector<HTMLInputElement>('.gp-quantity input')!
    expect(quantity.value).toBe('3')
    setInput(quantity, '8'); await nextTick()
    setInput(field('Estoque inicial por tamanho'), '4'); await nextTick()
    expect(quantity.value).toBe('8')
    expect(api.createItem).not.toHaveBeenCalled()
  })

  it('retains the already created color when a later variant fails', async () => {
    api.createItem.mockReset().mockResolvedValueOnce(item).mockRejectedValueOnce({ response: { status: 409, data: { detail: 'Erro ao salvar' } } })
    const saved = vi.fn(), partial = vi.fn()
    await mount(ItemFormModal, { onSaved: saved, onPartial: partial })
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Loja')
    await reviewProduct(); button('Criar grade deste modelo').click(); await nextTick()
    button('Navy').click(); button('Branco').click(); await nextTick()
    setInput(field('Estoque inicial por tamanho'), '2')
    button('Criar grade (2 itens)').click()
    await vi.waitFor(() => expect(partial).toHaveBeenCalledWith([item]))
    expect(saved).not.toHaveBeenCalled()
    expect(api.createItem).toHaveBeenCalledTimes(2)
    expect(api.createMovement).toHaveBeenCalledTimes(1)
    expect(api.createItem.mock.calls.map(call => call[0].color)).toEqual(['Navy', 'Branco'])
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Itens já criados: 1')
    expect(Array.from(container.querySelectorAll('.modal-footer button')).map(b => b.textContent?.trim())).toEqual(['Fechar'])
  })

  it('uses the model name without the source color for a new multicolor size grade', async () => {
    api.createGrade.mockImplementation(async (payload) => {
      if (payload.color !== 'Preto' && payload.name.endsWith(' Preto')) {
        throw { response: { status: 409, data: { detail: 'Nome da cor incorreta' } } }
      }
      return { items: [item] }
    })
    const saved = vi.fn()
    await mount(ItemFormModal, { onSaved: saved })
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Boné Boss 2001020 Preto')
    setInput(field('Cor'), 'Preto')
    await reviewProduct()
    button('Criar grade deste modelo').click(); await nextTick()
    button('S → 2XL').click(); button('Preto').click(); button('Navy').click(); await nextTick()
    expect(container.querySelector('.gp-name')?.textContent).toContain('Boné Boss 2001020 S Preto')
    button('Criar grade (10 itens)').click()
    await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce())
    expect(api.createGrade).toHaveBeenCalledTimes(2)
    expect(api.createGrade.mock.calls.map(call => [call[0].name, call[0].color])).toEqual([
      ['Boné Boss 2001020', 'Preto'], ['Boné Boss 2001020', 'Navy'],
    ])
  })

  it('keeps the source color in the name of a one-color grade', async () => {
    api.createGrade.mockResolvedValue({ items: [item] })
    await mount(ItemFormModal, { onSaved: vi.fn() })
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Boné Boss 2001020 Preto')
    setInput(field('Cor'), 'Preto')
    await reviewProduct()
    button('Criar grade deste modelo').click(); await nextTick()
    button('S → 2XL').click(); await nextTick()
    button('Criar grade (5 itens)').click()
    await vi.waitFor(() => expect(api.createGrade).toHaveBeenCalledOnce())
    expect(api.createGrade.mock.calls[0][0]).toMatchObject({ name: 'Boné Boss 2001020 Preto', color: 'Preto' })
  })

  it('removes structured size and color in either order for a multicolor grade', async () => {
    api.createGrade.mockResolvedValue({ items: [item] })
    await mount(ItemFormModal, { onSaved: vi.fn() })
    setInput(field('Tamanho'), 'S')
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Boné Boss 2001020 S Preto')
    setInput(field('Cor'), 'Preto')
    await reviewProduct()
    button('Criar grade deste modelo').click(); await nextTick()
    button('S → 2XL').click(); button('Preto').click(); button('Navy').click(); await nextTick()
    button('Criar grade (10 itens)').click()
    await vi.waitFor(() => expect(api.createGrade).toHaveBeenCalledTimes(2))
    expect(api.createGrade.mock.calls.map(call => call[0].name)).toEqual([
      'Boné Boss 2001020', 'Boné Boss 2001020',
    ])
  })

  it('blocks uncertain network retries until the user checks inventory', async () => {
    api.createItem.mockRejectedValue(new Error('Network timeout'))
    const saved = vi.fn(), partial = vi.fn()
    await mount(ItemFormModal, { onSaved: saved, onPartial: partial })
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Loja')
    await reviewProduct(); button('Criar').click()
    await vi.waitFor(() => expect(partial).toHaveBeenCalledWith([]))
    expect(saved).not.toHaveBeenCalled(); expect(api.createMovement).not.toHaveBeenCalled()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Confira o inventário antes de tentar criar novamente.')
    expect(Array.from(container.querySelectorAll('.modal-footer button')).map(b => b.textContent?.trim())).toEqual(['Fechar'])
  })
})


describe('Unknown balances remain unknown during product operations', () => {
  const incomplete = { ...item, current_stock: null, stock_loja: null, stock_deposito: 0 }

  it('shows missing and zero separately, blocks movement and translates the open warning', async () => {
    const i18n = await mount(MovementModal, { item: incomplete })
    expect(Array.from(container.querySelectorAll('.item-stock strong')).map(el => el.textContent)).toEqual(['—', '0'])
    expect((container.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(true)
    expect(button('Registrar').disabled).toBe(true)
    button('Registrar').click(); await nextTick()
    expect(api.createMovement).not.toHaveBeenCalled()
    expect(api.createBatchMovement).not.toHaveBeenCalled()
    i18n.global.locale.value = 'es'; await nextTick()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Uno o más saldos')
    i18n.global.locale.value = 'en'; await nextTick()
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('One or more balances')
  })

  it('blocks a mixed transfer selection without inferring an unknown source from the total', async () => {
    await mount(BulkTransferModal, { items: [{ ...item, stock_deposito: null }, { ...item, id: 'known' }] })
    expect(container.querySelector('.item-stock-row')?.textContent).toContain('Depósito: —')
    expect((container.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(true)
    expect((container.querySelector('fieldset') as HTMLFieldSetElement).disabled).toBe(true)
    expect(button('Registrar').disabled).toBe(true)
    button('Registrar').click(); await nextTick()
    expect(api.transferBulk).not.toHaveBeenCalled()
    button('Loja → Depósito').click(); await nextTick()
    expect(container.querySelector('.item-stock-row')?.textContent).toContain('Loja: 5')
    expect(button('Registrar').disabled).toBe(true)
  })

  it('edits metadata while leaving all balance fields out of the item update', async () => {
    api.updateItem.mockResolvedValue({ ...incomplete, name: 'Nome corrigido' })
    const saved = vi.fn()
    const i18n = await mount(ItemFormModal, { item: incomplete, onSaved: saved })
    expect(Array.from(container.querySelectorAll('.stock-readout-values strong')).map(el => el.textContent)).toEqual(['—', '—', '0'])
    expect(container.querySelector('.stock-readout-warning')?.textContent).toContain('Salvar não preenche nem altera')
    button('Estoque').click(); await nextTick()
    expect(container.querySelector('.stock-readout-warning')).not.toBeNull()
    expect(container.querySelector('input[placeholder="Estoque inicial"]')).toBeNull()
    button('Básico').click(); await nextTick()
    setInput(container.querySelector('input[placeholder="Nome do produto"]') as HTMLInputElement, 'Nome corrigido')
    button('Atualizar').click()
    await vi.waitFor(() => expect(saved).toHaveBeenCalled())
    expect(api.updateItem).toHaveBeenCalledWith('item-1', expect.objectContaining({ name: 'Nome corrigido' }))
    const payload = api.updateItem.mock.calls[0][1]
    for (const key of ['current_stock', 'stock_loja', 'stock_deposito']) expect(payload).not.toHaveProperty(key)
    expect(api.createItem).not.toHaveBeenCalled()
    expect(api.createMovement).not.toHaveBeenCalled()
    i18n.global.locale.value = 'en'; await nextTick()
    expect(container.querySelector('.stock-readout-warning')?.textContent).toContain('Saving does not fill')
  })

  it('allows bulk metadata editing but disables shared and per-item stock changes for unknown balances', async () => {
    api.batchEdit.mockResolvedValue({})
    const saved = vi.fn()
    await mount(BulkEditModal, { items: [incomplete], onSaved: saved })
    await chooseDropdown(container.querySelector('button[aria-label="Campo para editar"]'), 'stock')
    await chooseDropdown(container.querySelector('button[aria-label="Operação de quantidade"]'), 'set')
    expect((container.querySelector('input[aria-label="Quantidade para aplicar"]') as HTMLInputElement).disabled).toBe(true)
    expect((container.querySelector('[data-stock-item] input[type="number"]') as HTMLInputElement).disabled).toBe(true)
    expect(container.querySelector('.product-row')?.textContent).toContain('Revisar estoque')
    await chooseDropdown(container.querySelector('button[aria-label="Campo para editar"]'), 'name_replace')
    setInput(container.querySelector('input[aria-label^="Nome de"]') as HTMLInputElement, 'Nome corrigido')
    await nextTick(); button('Salvar 1 itens').click()
    await vi.waitFor(() => expect(saved).toHaveBeenCalled())
    const payload = api.batchEdit.mock.calls[0][0]
    expect(payload.sizes).toEqual([{ id: 'item-1', name: 'Nome corrigido' }])
    expect(payload.stock_delta).toBeUndefined()
    for (const key of ['current_stock', 'stock_loja', 'stock_deposito']) expect(payload).not.toHaveProperty(key)
  })
})

it('previews a bulk word correction and sends distinct complete names only on Save', async () => {
  api.batchEdit.mockResolvedValue({})
  await mount(BulkEditModal, { items: [
    { ...item, id: 's', name: 'T-shirt Biss Y-26-09 S', size: 'S' },
    { ...item, id: 'm', name: 'T-shirt Biss Y-26-09 M', size: 'M' },
  ] })
  await chooseDropdown(container.querySelector('button[aria-label="Campo para editar"]'), 'name_replace')
  const fields = container.querySelectorAll<HTMLInputElement>('.name-controls input')
  setInput(fields[0]!, 'Biss'); setInput(fields[1]!, 'Boss'); await nextTick()
  expect(container.querySelector('.name-controls')?.textContent).toContain('2 nomes serão alterados')
  button('Preparar alteração · 2').click(); await nextTick()
  expect(container.querySelector<HTMLInputElement>('input[aria-label="Nome de T-shirt Biss Y-26-09 M"]')?.value).toBe('T-shirt Boss Y-26-09 M')
  expect(api.batchEdit).not.toHaveBeenCalled()
  button('Salvar 2 itens').click(); await nextTick(); await nextTick()
  expect(api.batchEdit.mock.calls[0]![0].sizes).toEqual([
    { id: 's', name: 'T-shirt Boss Y-26-09 S' }, { id: 'm', name: 'T-shirt Boss Y-26-09 M' },
  ])
})
