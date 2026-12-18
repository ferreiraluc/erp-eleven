import { chooseDropdown } from '@/test/dropdown'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, h, nextTick, reactive, ref, type App } from 'vue'
import { createI18n } from 'vue-i18n'
import PDVAvulsoModal from './PDVAvulsoModal.vue'
import PDVCustomerPicker from './PDVCustomerPicker.vue'

const mocks = vi.hoisted(() => ({ searchCustomers: vi.fn(), selectCustomer: vi.fn(), createCustomer: vi.fn(), auth: {} as any }))
vi.mock('@/services/api', () => ({ pdvAPI: mocks, clientesAPI: { create: mocks.createCustomer } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => mocks.auth }))
let app: App | undefined, container: HTMLDivElement
const fixture = { id: 'main-1', source: 'cadastro', nome: 'João Ávila', doc: '123.456.789-09', telefone: '+595972123456', ceps: ['85865-310'] }
const tick = async () => { await vi.advanceTimersByTimeAsync(260); await nextTick() }
function mount(component: any, props: any = {}) {
  container = document.createElement('div'); document.body.append(container)
  const i18n = createI18n({ legacy: false, locale: 'pt', messages: { pt: {}, es: {}, en: {} } })
  app = createApp(component, props).use(i18n); app.mount(container)
  return i18n
}
async function set(selector: string, value: string, event = 'input') {
  const input = container.querySelector(selector) as HTMLInputElement
  if (input.matches('[aria-haspopup=listbox]')) { await chooseDropdown(input, value); return }
  input.value = value; input.dispatchEvent(new Event(event, { bubbles: true })); await nextTick()
}
beforeEach(() => {
  vi.useFakeTimers(); mocks.auth = reactive({ token: 'one', user: { id: 'one' } })
  mocks.searchCustomers.mockResolvedValue({ items: [fixture], has_more: false })
  mocks.selectCustomer.mockResolvedValue({ id: 'pdv-1', nome: fixture.nome })
})
afterEach(() => { app?.unmount(); container?.remove(); vi.clearAllTimers(); vi.useRealTimers(); vi.resetAllMocks() })

describe('manual item currency', () => {
  const rates = { PYG: 1, BRL: 1280, USD: 6400, EUR: 7000 }
  it.each([['PYG', 25], ['BRL', 32000], ['USD', 160000], ['EUR', 175000]])('converts %s while preserving its original price', async (currency, expected) => {
    const add = vi.fn()
    mount(PDVAvulsoModal, { rates, onAdd: add })
    await set('input[type=text]', 'Peça avulsa')
    await set('#avulso-currency', currency as string, 'change')
    await set('#avulso-price', '25')
    ;(container.querySelector('.avulso-btn-add') as HTMLButtonElement).click(); await nextTick()
    expect(add).toHaveBeenCalledWith(expect.objectContaining({ original_price: 25, sale_currency: currency, unit_price_gs: expected, is_avulso: true }))
    if (currency !== 'PYG') expect(container.querySelector('.avulso-conversion')?.textContent).toContain('Equivalente por unidade')
  })
  it('uses decimal prices, switches preview currency, and never applies an unavailable rate as 1', async () => {
    const add = vi.fn()
    const i18n = mount(PDVAvulsoModal, { rates: { ...rates, EUR: 0 }, onAdd: add })
    await set('input[type=text]', 'Peça avulsa'); await set('#avulso-price', '12.50')
    await set('#avulso-currency', 'BRL', 'change')
    expect(container.querySelector('.avulso-conversion')?.textContent).toContain('16.000')
    await set('#avulso-currency', 'USD', 'change')
    expect(container.querySelector('.avulso-conversion')?.textContent).toContain('80.000')
    await set('#avulso-currency', 'EUR', 'change')
    expect((container.querySelector('.avulso-btn-add') as HTMLButtonElement).disabled).toBe(true)
    expect(container.textContent).toContain('Câmbio indisponível')
    ;(container.querySelector('#avulso-price') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(add).not.toHaveBeenCalled()
    i18n.global.locale.value = 'es'; await nextTick(); expect(container.textContent).toContain('Moneda del artículo')
    i18n.global.locale.value = 'en'; await nextTick(); expect(container.textContent).toContain('Item currency')
  })
})

describe('PDV customer picker', () => {
  function picker(required = false) {
    const id = ref<string | null>(null), name = ref<string | null>(null), busy = ref(false)
    const i18n = mount(defineComponent({ setup: () => () => h(PDVCustomerPicker, {
      customerId: id.value, customerName: name.value, required,
      'onUpdate:customerId': (v: string | null) => id.value = v,
      'onUpdate:customerName': (v: string | null) => name.value = v,
      onBusy: (v: boolean) => busy.value = v,
    }) }))
    return { id, name, busy, i18n }
  }
  it('selects an explicit result by keyboard and clears both IDs and names', async () => {
    const state = picker()
    await set('input', '85865310'); await tick()
    expect(container.textContent).toContain('João Ávila')
    expect(container.textContent).toContain('85865-310')
    expect(state.id.value).toBeNull()
    for (const key of ['ArrowDown', 'Enter']) (container.querySelector('input') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await tick()
    expect(mocks.selectCustomer).toHaveBeenCalledWith({ id: 'main-1', source: 'cadastro' })
    expect(state.id.value).toBe('pdv-1'); expect(state.name.value).toBe('João Ávila')
    ;(container.querySelector('.customer-selected button') as HTMLButtonElement).click(); await nextTick()
    expect(state.id.value).toBeNull(); expect(state.name.value).toBeNull()
    expect(document.activeElement).not.toBe(container.querySelector('input'))
  })
  it('debounces search, discards stale responses and never treats a telephone as a name', async () => {
    let finish!: (value: any) => void
    mocks.searchCustomers.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    picker(); await set('input', 'João'); await tick()
    await set('input', '9999'); mocks.searchCustomers.mockResolvedValue({ items: [], has_more: false }); await tick()
    finish({ items: [fixture], has_more: false }); await tick()
    expect(container.textContent).not.toContain('João Ávila')
    expect(container.textContent).toContain('Nenhum cliente encontrado')
    expect(container.querySelector('.customer-name-only')).toBeNull()
  })
  it('requires an explicit action for a name-only sale and resets after checkout', async () => {
    const state = picker(); await set('input', 'Visitante'); await tick()
    expect(state.name.value).toBeNull()
    ;(container.querySelector('.customer-name-only') as HTMLButtonElement).click(); await nextTick()
    expect(state.name.value).toBe('Visitante'); expect(state.id.value).toBeNull()
    state.name.value = null; await nextTick()
    expect((container.querySelector('input') as HTMLInputElement).value).toBe('')
  })
  it('requires a registered customer for reservations without changing ordinary PDV entry', async () => {
    const state = picker(true)
    await set('input', 'Visitante'); await tick()
    expect(container.querySelector('.customer-name-only')).toBeNull()
    expect(container.textContent).not.toContain('Cliente (opcional)')
    expect(state.id.value).toBeNull(); expect(state.name.value).toBeNull()
    ;(container.querySelector('li button') as HTMLButtonElement).click(); await tick()
    expect(state.id.value).toBe('pdv-1')
  })
  it('does not link an old session response and clears pending state on logout', async () => {
    let finish!: (value: any) => void
    mocks.selectCustomer.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const state = picker(); await set('input', 'João'); await tick()
    ;(container.querySelector('li button') as HTMLButtonElement).click(); await nextTick()
    expect(state.busy.value).toBe(true)
    mocks.auth.token = 'two'; await nextTick()
    finish({ id: 'stale', nome: fixture.nome }); await tick()
    expect(state.id.value).toBeNull(); expect(state.busy.value).toBe(false)
  })
  it('shows lookup and selection failures, preserving the search for a retry', async () => {
    mocks.searchCustomers.mockRejectedValueOnce(new Error('offline'))
    picker(); await set('input', 'João'); await tick()
    expect(container.textContent).toContain('Não foi possível buscar')
    await set('input', 'Joao'); await tick()
    mocks.selectCustomer.mockRejectedValueOnce({ response: { data: { detail: 'Confira o cadastro PDV.' } } })
    ;(container.querySelector('li button') as HTMLButtonElement).click(); await tick()
    expect(container.textContent).toContain('Confira o cadastro PDV.')
    expect((container.querySelector('input') as HTMLInputElement).disabled).toBe(false)
  })
  it('retries a failed search without requiring the user to retype', async () => {
    mocks.searchCustomers.mockRejectedValueOnce(new Error('offline'))
    picker(); await set('input', 'João'); await tick()
    ;(container.querySelector('.customer-search-retry') as HTMLButtonElement).click(); await tick()
    expect(mocks.searchCustomers).toHaveBeenLastCalledWith('João', 0)
    expect(container.textContent).toContain('João Ávila')
    expect(container.querySelector('.customer-error')).toBeNull()
  })
  it('loads further matches and keeps the current page available after a network failure', async () => {
    const second = { ...fixture, id: 'main-2', nome: 'João Martins', doc: '3456789', doc_tipo: 'CI' }
    mocks.searchCustomers.mockResolvedValueOnce({ items: [fixture], has_more: true })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [second], has_more: false })
    const state = picker(); await set('input', 'João'); await tick()
    ;(container.querySelector('.customer-load-more') as HTMLButtonElement).click(); await tick()
    expect(mocks.searchCustomers).toHaveBeenLastCalledWith('João', 1)
    expect(container.querySelectorAll('li')).toHaveLength(1)
    expect(container.textContent).toContain('João Ávila')
    ;(container.querySelector('.customer-search-retry') as HTMLButtonElement).click(); await tick()
    expect(mocks.searchCustomers).toHaveBeenLastCalledWith('João', 1)
    expect(container.querySelectorAll('li')).toHaveLength(2)
    expect(container.textContent).toContain('CI 3456789')
    expect(container.querySelector('.customer-load-more')).toBeNull()
    expect(state.id.value).toBeNull()
    for (const key of ['ArrowUp', 'Enter']) (container.querySelector('input') as HTMLInputElement).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await tick()
    expect(mocks.selectCustomer).toHaveBeenLastCalledWith({ id: 'main-2', source: 'cadastro' })
  })
  it('discards a late additional page when the search has changed', async () => {
    let finish!: (value: any) => void
    mocks.searchCustomers.mockResolvedValueOnce({ items: [fixture], has_more: true })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
      .mockResolvedValueOnce({ items: [], has_more: false })
    picker(); await set('input', 'João'); await tick()
    ;(container.querySelector('.customer-load-more') as HTMLButtonElement).click(); await nextTick()
    await set('input', 'Visitante'); await tick()
    finish({ items: [{ ...fixture, id: 'stale' }], has_more: false }); await tick()
    expect(container.querySelectorAll('li')).toHaveLength(0)
    expect(container.textContent).not.toContain('João Ávila')
    expect(container.textContent).toContain('Nenhum cliente encontrado')
  })
})

 it('creates a directory customer once and retries only the PDV link after a selection failure', async () => {
    mocks.createCustomer.mockResolvedValue({id:'new-directory',nome:'Novo cliente',telefone:'595123',cpf:null})
    mocks.selectCustomer.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({id:'pdv-new',nome:'Novo cliente'})
    const id=ref<string|null>(null), name=ref<string|null>(null)
    mount(defineComponent({setup:()=>()=>h(PDVCustomerPicker,{customerId:id.value,customerName:name.value,
      'onUpdate:customerId':(v:string|null)=>id.value=v,'onUpdate:customerName':(v:string|null)=>name.value=v})}))
    ;(container.querySelector('button[aria-label="Novo Cliente"]') as HTMLButtonElement).click();await nextTick()
    const field=document.querySelector('#customer-form-name') as HTMLInputElement
    field.value='Novo cliente';field.dispatchEvent(new Event('input',{bubbles:true}));await nextTick()
    document.querySelector('.modal-body')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));await tick()
    expect(mocks.createCustomer).toHaveBeenCalledOnce();expect(id.value).toBeNull()
    const retry=Array.from(container.querySelectorAll('button')).find(b=>b.textContent?.includes('Associar cliente cadastrado'))!
    retry.click();await tick()
    expect(mocks.createCustomer).toHaveBeenCalledOnce();expect(id.value).toBe('pdv-new')
    expect(mocks.selectCustomer).toHaveBeenLastCalledWith({id:'new-directory',source:'cadastro'})
  })

describe('PDV customer paste', () => {
  async function open(query = '') {
    const i18n = mount(PDVCustomerPicker, { customerId: null, customerName: null })
    if (query) await set('#pdv-customer-search', query)
    container.querySelector<HTMLButtonElement>('[aria-label="Novo Cliente"]')!.click()
    await nextTick()
    return i18n
  }
  const input = (id: string) => document.querySelector<HTMLInputElement>('#customer-form-' + id)!
  const submit = async () => {
    document.querySelector('.modal-body')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await tick()
  }
  async function paste(text: string) {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'clipboardData', { value: { getData: (kind: string) => kind === 'text/plain' ? text : '' } })
    input('address').dispatchEvent(event)
    await nextTick()
    return event.defaultPrevented
  }

  it('prepares a complete editable entry locally and links only when the cashier submits', async () => {
    mocks.createCustomer.mockResolvedValue({ id: 'dir-1', nome: 'Ana Ávila' })
    const i18n = await open('Ana')
    expect(await paste('Nome: Ana Ávila\nWhatsApp: +55 (11) 91234-5678\nCPF: 123.456.789-09\nEmail: ana@example.test\nEndereço: Rua A, 42\nCEP: 01234-123')).toBe(true)
    await tick()
    expect(mocks.searchCustomers).not.toHaveBeenCalled()
    expect(mocks.createCustomer).not.toHaveBeenCalled()
    expect(mocks.selectCustomer).not.toHaveBeenCalled()
    expect(input('name').value).toBe('Ana Ávila')
    expect(input('phone').value).toBe('+55 (11) 91234-5678')
    expect(input('email').value).toBe('ana@example.test')
    expect(input('address').value).toBe('Rua A, 42\nCEP: 01234-123')
    expect(document.querySelector<HTMLInputElement>('.document-row input')?.value).toBe('12345678909')
    i18n.global.locale.value = 'es'
    await nextTick()
    expect(document.querySelector('#customer-paste-feedback')?.textContent).toContain('Datos completados')
    await submit()
    expect(mocks.createCustomer).toHaveBeenCalledExactlyOnceWith({
      nome: 'Ana Ávila', email: 'ana@example.test', telefone: '+5511912345678', telefone_pais: 'BR', ativo: true,
      cpf: '12345678909', documentos: [{ pais: 'BR', tipo: 'CPF', numero: '12345678909' }], endereco: 'Rua A, 42\nCEP: 01234-123',
    })
    expect(mocks.selectCustomer).toHaveBeenCalledExactlyOnceWith({ id: 'dir-1', source: 'cadastro' })
  })

  it('keeps local country selection explicit, supports undo and preserves typed values', async () => {
    await open()
    expect(await paste('Rua da Paz, 20')).toBe(false)
    input('name').value = 'Ana Lima'
    input('name').dispatchEvent(new Event('input'))
    input('address').value = 'Rua da Paz, 20'
    input('address').dispatchEvent(new Event('input'))
    await nextTick()
    await paste('Telefone: 0981 234567\nCI: 1.234.567\nCalle Falsa 123')
    expect(input('address').value).toBe('Rua da Paz, 20')
    expect(input('name').value).toBe('Ana Lima')
    expect(document.querySelector('#customer-phone-preview')).toBeNull()
    await submit()
    expect(mocks.createCustomer).not.toHaveBeenCalled()
    expect(document.querySelector('.error-msg')?.textContent).toContain('Escolha o país')
    document.querySelector<HTMLButtonElement>('#customer-paste-feedback button')!.click()
    await nextTick()
    expect(input('name').value).toBe('Ana Lima')
    expect(input('phone').value).toBe('')
    expect(document.querySelector('.document-row')).toBeNull()
    expect(input('address').value).toBe('Rua da Paz, 20')
  })

  it('avoids assigning another person’s document to a customer in progress', async () => {
    await open('Ana')
    await paste('Nome: Marcela Braga\nCPF: 12345678909')
    expect(document.querySelector('#customer-paste-feedback')?.textContent).toContain('diferem')
    expect(input('name').value).toBe('Ana')
    expect(document.querySelector('.document-row')).toBeNull()
    await paste('CPF: 12345678909\nCPF: 99988877766')
    expect(document.querySelector('#customer-paste-feedback')?.textContent).toContain('conflitantes')
    expect(input('address').value).toBe('')
    expect(mocks.createCustomer).not.toHaveBeenCalled()
  })

  it('supports a Paraguayan CI with no CPF and does not duplicate a repeated paste', async () => {
    await open()
    mocks.createCustomer.mockResolvedValue({ id: 'dir-py', nome: 'Ana Ramos' })
    const message = 'Nombre: Ana Ramos\nTeléfono: +595 981 234567\nC.I.: 1.234.567'
    await paste(message)
    await paste(message)
    expect(document.querySelectorAll('.document-row')).toHaveLength(1)
    await submit()
    expect(mocks.createCustomer).toHaveBeenCalledExactlyOnceWith({
      nome: 'Ana Ramos', telefone: '+595981234567', telefone_pais: 'PY', ativo: true, cpf: null,
      documentos: [{ pais: 'PY', tipo: 'CI', numero: '1234567' }],
    })
  })
})

it('opens manual item entry without focusing a text input automatically', async () => {
  mount(PDVAvulsoModal)
  await nextTick()
  expect(document.activeElement?.tagName).not.toBe('INPUT')
  const name = container.querySelector('input[type=text]') as HTMLInputElement
  name.focus()
  expect(document.activeElement).toBe(name)
})
