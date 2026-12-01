import { chooseDropdown, openDropdown } from '@/test/dropdown'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, reactive, type App } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import i18n from '@/i18n'
import PDVView from './PDVView.vue'
import { usePdvStore } from '@/stores/pdv'
import { paymentMethods, paymentSymbol } from '@/services/pdvPayments'
const mocks = vi.hoisted(() => ({ rates: {} as Record<string, number>, getItems: vi.fn(), createSale: vi.fn(), indexSearch:vi.fn(), getItemForSale:vi.fn() }))
vi.mock('@/services/catalogIndex',()=>({prepareCatalogIndex:vi.fn().mockResolvedValue(undefined),searchDeviceCatalog:mocks.indexSearch}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/services/api', () => ({ inventoryAPI: { getItems: mocks.getItems, getItemForSale:mocks.getItemForSale }, pdvAPI: { createSale: mocks.createSale } }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ user: { id: 'test', role: 'ADMIN' } }) }))
vi.mock('@/stores/currency', () => ({ useCurrencyStore: () => ({ currentRates: {}, loadCurrentRates: vi.fn().mockResolvedValue(true), exchangeRates: mocks.rates }) }))
let app: App | undefined, root: HTMLDivElement, pinia: ReturnType<typeof createPinia>
async function tick() { await nextTick(); await Promise.resolve(); await nextTick() }
const input = (selector: string) => root.querySelector(selector) as HTMLInputElement
async function set(selector: string, value: string, event = 'input') { const el = input(selector); if (el.matches('.erp-dropdown')) { await chooseDropdown(el, value); await tick(); return } el.value = value; el.dispatchEvent(new Event(event, { bubbles: true })); await tick() }
async function method(value: string) { await set('.pay-select', value, 'change') }
const button = (selector: string) => root.querySelector(selector) as HTMLButtonElement
beforeEach(async () => {
  vi.useFakeTimers(); vi.clearAllMocks(); i18n.global.locale.value = 'pt'
  mocks.indexSearch.mockResolvedValue([])
  mocks.rates = reactive({ 'G$': 6500, 'R$': 5, EUR: .9 })
  mocks.getItems.mockResolvedValue({items: [{id:'one',name:'Produto sintético',sku_internal:'TEST',sale_price:100,sale_currency:'USD',stock_loja:5,stock_deposito:0,current_stock:5,is_active:true}]})
  pinia = createPinia(); setActivePinia(pinia)
  usePdvStore().addItem({item_id:null,item_name:'Peça teste',item_sku:null,item_category:null,item_size:null,item_color:null,quantity:1,unit_price_gs:650000,original_price_gs:650000,original_price:100,sale_currency:'USD',image_data:null,discount_gs:0,is_avulso:true,location:'loja'})
  root = document.createElement('div'); document.body.append(root)
  app = createApp(PDVView).use(pinia).use(i18n); app.config.globalProperties.$tr = (text:string) => text
  app.mount(root); await tick()
})
afterEach(() => { app?.unmount(); root?.remove(); vi.clearAllTimers(); vi.useRealTimers(); i18n.global.locale.value = 'pt' })

it('offers exactly the requested methods and locks each amount to its currency', async () => {
  expect((await openDropdown(root.querySelector('.pay-select'))).map(el => el.value)).toEqual(paymentMethods.map(m => m.value))
  for (const m of paymentMethods) {
    await method(m.value)
    expect(root.querySelector('.pay-input-wrap .pay-currency-prefix')?.textContent).toBe(paymentSymbol(m.currency))
    expect(root.querySelector('.pay-cash-currency')).toBeNull()
    expect(root.querySelector('.pay-fixed-currency')).toBeNull()
    expect(input('.pay-amount-input').getAttribute('aria-label')).toContain(paymentSymbol(m.currency))
    expect(root.querySelector('.pay-select-sm')).toBeNull()
  }
  await method('pix_personal'); await set('.pay-amount-input','50'); await method('card_debit_py')
  expect(input('.pay-amount-input').value).toBe('')
  expect(root.querySelector('.pay-rate-input')).toBeNull()
  expect(mocks.createSale).not.toHaveBeenCalled()
})

it('fills the remaining amount in reais, permits negotiated rates and keeps mixed payment snapshots', async () => {
  await method('pix_thais'); button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value.replace(',', '.'))).toBe(500)
  await set('.pay-rate-input','1250'); await set('.pay-amount-input','100'); button('.pay-btn-add').click(); await tick()
  expect(root.querySelector('.pay-entry')?.textContent).toContain('R$ 100')
  expect(root.querySelector('.pay-entry')?.textContent).toContain('125.000')
  await method('cash_usd'); button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value.replace(',', '.'))).toBe(80.77)
  mocks.rates['G$']=7000; await tick()
  expect(usePdvStore().total).toBe(700000)
  expect(root.querySelector('.pay-entry')?.textContent).toContain('125.000')
  expect(root.querySelector('.pdv-total-usd')?.textContent).toContain('R$ 500')
})

it('recovers an erased rate before Enter and still requires a customer for fiado; USDT starts at the USD rate', async () => {
  await method('usdt')
  expect(input('.pay-rate-input').value).toBe('6500')
  await set('.pay-amount-input','10'); await set('.pay-rate-input','0')
  expect(button('.pay-btn-add').disabled).toBe(false)
  input('.pay-amount-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); await tick()
  expect(usePdvStore().payments[0]).toMatchObject({exchange_rate:6500, amount_gs:65000})
  expect(input('.pay-rate-input').value).toBe('6500')
  await method('fiado'); await set('.pay-amount-input','100')
  expect(button('.pay-btn-add').disabled).toBe(true)
  usePdvStore().clienteId='synthetic'; await tick()
  expect(button('.pay-btn-add').disabled).toBe(false)
})

it('shows product search and cart prices in G$, U$ and R$ and uses current exchange rates', async () => {
  await set('.pdv-search-input','Produto'); await vi.advanceTimersByTimeAsync(310); await tick()
  const price = root.querySelector('.pdv-result-price')?.textContent
  expect(price).toContain('U$ 100'); expect(price).toContain('G$ 650.000'); expect(price).toContain('R$ 500')
  expect(root.querySelector('.ci-gs-equiv')?.textContent).toContain('R$ 500')
  mocks.rates['R$']=5.5; await tick()
  expect(root.querySelector('.pdv-result-price')?.textContent).toContain('R$ 550')
  expect(root.querySelector('.pdv-total-usd')?.textContent).toContain('R$ 550')
})

it('shows cached results before network debounce and preserves a late local reply after failure', async () => {
  const cached = {id:'saved',name:'Camiseta salva',catalog_cached:true,sale_price:80,sale_currency:'USD',stock_loja:null,stock_deposito:null,current_stock:null,
    catalog_saved_stock:{loja:2,deposito:3,at:'2026-11-30T18:00:00Z'}}
  mocks.indexSearch.mockResolvedValueOnce([cached])
  mocks.getItems.mockClear()
  await set('.pdv-search-input','Camiseta'); await tick(); await tick()
  expect(root.querySelector('.pdv-results')?.textContent).toContain('Camiseta salva')
  expect(root.querySelector('.saved-stock-hint')?.textContent).toContain('2 L | 3 D')
  expect(mocks.getItems).not.toHaveBeenCalled()
  let resolveLocal!: (rows: unknown[]) => void
  mocks.indexSearch.mockReturnValueOnce(new Promise(resolve => { resolveLocal = resolve }))
  mocks.getItems.mockRejectedValueOnce(new Error('Offline'))
  await set('.pdv-search-input','Camiseta outra')
  await vi.advanceTimersByTimeAsync(300); await tick()
  resolveLocal([cached]); await tick(); await tick()
  expect(root.querySelector('.pdv-results')?.textContent).toContain('Camiseta salva')
  expect(usePdvStore().availableStock('saved','loja')).toBeNull()
})

it('never replaces a confirmed empty search or a newer query with a delayed cache reply', async () => {
  let resolveOld!: (rows: unknown[]) => void
  mocks.indexSearch.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve }))
  await set('.pdv-search-input','antigo')
  let resolveNew!: (rows: unknown[]) => void
  mocks.indexSearch.mockReturnValueOnce(new Promise(resolve => { resolveNew = resolve }))
  mocks.getItems.mockResolvedValueOnce({ items: [], total: 0 })
  await set('.pdv-search-input','novo'); await vi.advanceTimersByTimeAsync(300); await tick()
  resolveOld([{ id:'old',name:'Resultado antigo',catalog_cached:true }])
  resolveNew([{ id:'new',name:'Resultado local atrasado',catalog_cached:true }])
  await tick(); await tick()
  expect(root.textContent).not.toContain('Resultado antigo')
  expect(root.textContent).not.toContain('Resultado local atrasado')
})


it('updates prices while typing comma decimals, changes currency and keeps removal beside the inputs', async () => {
  const price=input('.pdv-ci-price');price.focus()
  await set('.pdv-ci-price','80,50')
  expect(price.value).toBe('80,50')
  expect(usePdvStore().total).toBe(523250)
  await set('.pdv-ci-currency','BRL','change')
  expect(usePdvStore().cart[0].sale_currency).toBe('BRL')
  expect(usePdvStore().cart[0].original_price).toBe(402.5)
  await set('.pdv-ci-price','')
  expect(button('.pay-confirm-btn').disabled).toBe(true)
  await set('.pdv-ci-price','10,25')
  expect(usePdvStore().total).toBe(13325)
  expect(root.querySelector('.pdv-ci-controls .pdv-ci-remove')).not.toBeNull()
  await method('cash_brl')
  expect(root.querySelector('.pay-select')?.textContent).toContain('Dinheiro R$')
  await set('.pay-amount-input','10,25')
  expect(root.querySelector('.pay-converted')?.textContent).toContain('13.325')
  expect(mocks.createSale).not.toHaveBeenCalled()
})

it('shows a bounded recent list without original photos and ignores late search responses', async () => {
  expect(mocks.getItems).toHaveBeenCalledWith(expect.objectContaining({page_size:8,sort_by:'created_at',include_images:false}),expect.any(AbortSignal))
  expect(root.textContent).toContain('Produtos recentes')
  let finish!: (value:unknown)=>void
  mocks.getItems.mockReturnValueOnce(new Promise(resolve=>{finish=resolve}))
  await set('.pdv-search-input','old');await vi.advanceTimersByTimeAsync(300)
  await set('.pdv-search-input','new');await vi.advanceTimersByTimeAsync(300)
  finish({items:[{id:'old',name:'Stale result'}]});await tick()
  expect(root.textContent).not.toContain('Stale result')
})

it('does not open or retain the input keyboard when Total, Add or Confirm are clicked', async () => {
  const amount = input('.pay-amount-input')
  button('.pay-btn-total').click(); await tick()
  expect(document.activeElement).not.toBe(amount)
  amount.focus(); button('.pay-btn-total').click(); await tick()
  expect(document.activeElement).not.toBe(amount)
  expect(Number(amount.value.replace(',', '.'))).toBe(100)
  amount.focus(); button('.pay-btn-add').click(); await tick()
  expect(document.activeElement).not.toBe(amount)
  expect(root.querySelectorAll('.pay-entry')).toHaveLength(1)
  mocks.createSale.mockRejectedValueOnce({ response: { status: 409, data: { detail: 'Conferir venda' } } })
  input('.pdv-ci-price').focus(); button('.pay-confirm-btn').click(); await tick()
  expect(document.activeElement?.tagName).not.toBe('INPUT')
  expect(mocks.createSale).toHaveBeenCalledOnce()
  expect(usePdvStore().cart).toHaveLength(1)
})

it('still accepts explicit typing, Enter to add a payment, and the F5 keyboard shortcut', async () => {
  const amount = input('.pay-amount-input'); amount.focus()
  await set('.pay-amount-input','100')
  amount.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); await tick()
  expect(root.querySelectorAll('.pay-entry')).toHaveLength(1)
  expect(document.activeElement).toBe(amount)
  amount.blur()
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'F5',bubbles:true})); await tick()
  expect(document.activeElement).toBe(amount)
  expect(mocks.createSale).not.toHaveBeenCalled()
})

it('reloads products after checkout and does not offer old stock while the response is pending', async () => {
  button('.pay-btn-total').click(); await tick(); button('.pay-btn-add').click(); await tick()
  let finish!: (value: unknown) => void
  mocks.getItems.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  mocks.createSale.mockResolvedValueOnce({id:'completed-fixture',vendedor_id:'test',items:[],payments:[],subtotal_gs:650000,desconto_gs:0,total_gs:650000,status:'completed',created_at:'2026-10-12T12:00:00Z'})
  button('.pay-confirm-btn').click(); await vi.advanceTimersByTimeAsync(0); await tick()
  expect(usePdvStore().cart).toEqual([])
  expect(root.querySelectorAll('.pdv-result-row')).toHaveLength(0)
  expect(root.querySelector('.pdv-search-loading')).not.toBeNull()
  finish({items:[{id:'one',name:'Produto sintético',sale_price:'100.00',sale_currency:'USD',stock_loja:0,stock_deposito:0,current_stock:0,is_active:true}]})
  await tick()
  expect(root.querySelector('.pdv-result-stock')?.textContent).toContain('Disponível: 0')
  expect(button('.pdv-result-add').disabled).toBe(false)
  expect(root.querySelector('.pdv-price-orig')?.textContent).toBe('U$ 100')
})


it('edits the discount below the rate and before Paid, recalculating the outstanding amount', async () => {
  const rate = root.querySelector('.pay-rate-row')!, discount = root.querySelector('.pay-discount-row')!, paid = root.querySelector('.pay-summary-inline')!
  expect(rate.compareDocumentPosition(discount) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  expect(discount.compareDocumentPosition(paid) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await set('.pay-discount-input', '65000')
  expect(usePdvStore().total).toBe(585000)
  button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value)).toBe(90)
  expect(mocks.createSale).not.toHaveBeenCalled()
})

async function setRoundingExample() {
  mocks.rates['G$'] = 6000
  await tick()
  const item = usePdvStore().cart[0]
  item.unit_price_gs = 2571450
  item.original_price_gs = 2571450
  item.original_price = 428.575
  await tick()
}

it('settles MaquinaThais to the ledger cent for several units and restores it on removal', async () => {
  mocks.rates['G$'] = 6000; mocks.rates['R$'] = 5.1; await tick()
  const store = usePdvStore(), line = store.cart[0]
  line.quantity = 3; line.unit_price_gs = 111112; await tick()
  await method('maquina_thais')
  button('.pay-btn-total').click(); await tick()
  expect(input('.pay-amount-input').value.replace(',', '.')).toBe('283.34')
  button('.pay-btn-add').click(); await tick()
  expect(store.total).toBe(333341.18)
  expect(store.totalPaid).toBe(333341.18)
  expect(store.remaining).toBe(0)
  expect(button('.pay-confirm-btn').disabled).toBe(false)
  expect(root.querySelector('.pay-troco')).toBeNull()
  button('.pay-entry-remove').click(); await tick()
  expect(store.total).toBe(333336)
  expect(line.unit_price_gs).toBe(111112)
  expect(line.discount_gs).toBe(0)
})

it('does not leave a floating-point remainder after a paid MaquinaThais total', async () => {
  mocks.rates['G$'] = 6000; mocks.rates['R$'] = 5.1; await tick()
  const store = usePdvStore(), line = store.cart[0]
  line.unit_price_gs = 10076.47
  store.addItem({ ...line, item_name: 'Segunda peça', unit_price_gs: 10076.47 })
  await tick(); await method('maquina_thais')
  button('.pay-btn-total').click(); await tick(); button('.pay-btn-add').click(); await tick()
  expect(store.total).toBe(20152.94)
  expect(store.remaining).toBe(0)
  expect(button('.pay-confirm-btn').disabled).toBe(false)
})

it('preserves an actual MaquinaThais shortage beyond conversion rounding', async () => {
  await method('maquina_thais'); await set('.pay-amount-input', '499,98')
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().total).toBe(650000)
  expect(usePdvStore().remaining).toBe(26)
  expect(button('.pay-confirm-btn').disabled).toBe(true)
})

it('closes a Total payment without artificial change and restores the draft after navigating away', async () => {
  await setRoundingExample()
  button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value.replace(',', '.'))).toBe(428.58)
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().total).toBe(2571480)
  expect(root.querySelector('.pay-troco')).toBeNull()
  expect(usePdvStore().payments).toHaveLength(1)

  app?.unmount()
  app = createApp(PDVView).use(pinia).use(i18n)
  app.config.globalProperties.$tr = (text: string) => text
  app.mount(root); await tick()
  expect(root.querySelectorAll('.pay-entry')).toHaveLength(1)
  expect(root.querySelector('.pay-troco')).toBeNull()
  button('.pay-entry-remove').click(); await tick()
  expect(usePdvStore().total).toBe(2571450)
  expect(usePdvStore().payments).toHaveLength(0)
})

it('rounds a manually entered noncash final amount but preserves genuine cash change', async () => {
  await setRoundingExample()
  await method('pix_personal')
  await set('.pay-amount-input', '2142,88')
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().total).toBe(2571456)
  expect(root.querySelector('.pay-troco')).toBeNull()
  button('.pay-entry-remove').click(); await tick()
  expect(usePdvStore().total).toBe(2571450)

  await method('cash_usd')
  await set('.pay-amount-input', '428,58')
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().total).toBe(2571450)
  expect(root.querySelector('.pay-troco')?.textContent).toContain('30')
})

it('uses the smallest cash cent when the G$ remainder is less than half a foreign cent', async () => {
  mocks.rates['G$'] = 6000; await tick()
  usePdvStore().cart[0].unit_price_gs = 20
  await tick()
  button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value.replace(',', '.'))).toBe(0.01)
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().total).toBe(20)
  expect(root.querySelector('.pay-troco')?.textContent).toContain('40')
})

it('blocks noncash overpayment before checkout and tolerates rates changing during checkout', async () => {
  await setRoundingExample()
  button('.pay-btn-total').click(); await tick()
  button('.pay-btn-add').click(); await tick()
  usePdvStore().loading = true
  mocks.rates['G$'] = 7000
  await tick()
  usePdvStore().loading = false
  await tick()
  expect(usePdvStore().cart[0].unit_price_gs).toBe(Math.round(428.575 * 7000))

  button('.pay-entry-remove').click(); await tick()
  await method('pix_personal')
  await set('.pay-amount-input', '3000')
  button('.pay-btn-add').click(); await tick()
  expect(root.querySelector('.pay-validation[role="alert"]')?.textContent).toContain('dinheiro')
  expect(button('.pay-confirm-btn').disabled).toBe(true)
})

it.each(['card_credit_py','card_debit_py'])('grosses up %s by dividing by .94 without changing goods, and submits both amounts', async (selected) => {
  mocks.rates['G$'] = 5850; await tick()
  await set('.pdv-ci-price', '80')
  await method(selected)
  expect(root.querySelector('.pay-card-preview')?.textContent).toContain('497.873')
  expect(mocks.rates['G$']).toBe(5850)
  button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value.replace(',', '.'))).toBe(497873)
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().total).toBe(468000)
  expect(usePdvStore().payments[0]).toMatchObject({amount_original:497873,amount_gs:468000,card_fee_gs:29873,card_fee_percent:6,exchange_rate:1})
  expect(root.querySelector('.pay-summary-troco')).toBeNull()
  expect(button('.pay-confirm-btn').disabled).toBe(false)
  expect(root.querySelector('.pay-card-summary')?.textContent).toContain('85,11')
  mocks.createSale.mockRejectedValueOnce({response:{status:409,data:{detail:'Synthetic validation'}}})
  button('.pay-confirm-btn').click(); await tick()
  expect(mocks.createSale).toHaveBeenCalledWith(expect.objectContaining({payments:[expect.objectContaining({amount_gs:468000,amount_original:497873,card_fee_gs:29873,card_fee_percent:6})]}))
})

it('applies the charge only to the card portion and removes it with the payment', async () => {
  mocks.rates['G$'] = 5850; await tick(); await set('.pdv-ci-price','80')
  await method('cash_usd'); await set('.pay-amount-input','40'); button('.pay-btn-add').click(); await tick()
  await method('card_credit_py'); button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value.replace(',', '.'))).toBe(248937)
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().total).toBe(468000)
  expect(usePdvStore().payments[1]).toMatchObject({amount_original:248937,amount_gs:234000,card_fee_gs:14937})
  root.querySelectorAll<HTMLButtonElement>('.pay-entry-remove')[1].click(); await tick()
  expect(usePdvStore().payments).toHaveLength(1)
  expect(root.querySelector('.pay-card-summary')).toBeNull()
  await method('qr_py'); button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value.replace(',', '.'))).toBe(234000)
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().payments[1].card_fee_gs || 0).toBe(0)
})

it('uses net value for a manual partial card charge, rejects fractional guaranis and never repeats the fee', async () => {
  await method('card_debit_py'); await set('.pay-amount-input','200000,50')
  expect(button('.pay-btn-add').disabled).toBe(true)
  await set('.pay-amount-input','200000')
  expect(root.querySelector('.pay-card-preview')?.textContent).toContain('Valor na máquina: G$ 200.000')
  expect(root.querySelector('.pay-card-preview')?.textContent).toContain('Aplicado à venda: G$ 188.000')
  expect(root.querySelector('.pay-card-preview')?.textContent).toContain('Acréscimo cartão: G$ 12.000')
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().payments[0]).toMatchObject({amount_gs:188000,card_fee_gs:12000})
  await method('cash_gs'); button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value.replace(',', '.'))).toBe(462000)
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().total).toBe(650000)
  expect(usePdvStore().payments.reduce((sum,p)=>sum+(p.card_fee_gs||0),0)).toBe(12000)
})

async function waiveCardFee() {
  input('.pay-card-fee-choice input').click()
  await tick()
}

it.each(['card_credit_py', 'card_debit_py'])('allows %s without surcharge and keeps the explicit choice in checkout', async (selected) => {
  await method(selected)
  expect(input('.pay-card-fee-choice input').checked).toBe(true)
  button('.pay-btn-total').click(); await tick()
  await waiveCardFee()
  expect(input('.pay-amount-input').value).toBe('')
  expect(root.querySelector('.pay-card-preview')?.textContent).toContain('Sem acréscimo de cartão')
  button('.pay-btn-total').click(); await tick()
  expect(Number(input('.pay-amount-input').value.replace(',', '.'))).toBe(650000)
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().payments[0]).toMatchObject({method:selected, amount_original:650000, amount_gs:650000, card_fee_gs:0, card_fee_percent:0})
  expect(root.querySelector('.pay-card-summary')).toBeNull()
  expect(button('.pay-confirm-btn').disabled).toBe(false)
  mocks.createSale.mockRejectedValueOnce({response:{status:409,data:{detail:'Synthetic validation'}}})
  button('.pay-confirm-btn').click(); await tick()
  expect(mocks.createSale).toHaveBeenCalledWith(expect.objectContaining({payments:[expect.objectContaining({card_fee_gs:0,card_fee_percent:0})]}))
})

it('keeps the surcharge on an earlier installment when the next card payment is exempt', async () => {
  await method('card_credit_py'); await set('.pay-amount-input','200000'); button('.pay-btn-add').click(); await tick()
  await waiveCardFee(); button('.pay-btn-total').click(); await tick(); button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().payments).toEqual([
    expect.objectContaining({amount_original:200000,amount_gs:188000,card_fee_percent:6,card_fee_gs:12000}),
    expect.objectContaining({amount_original:462000,amount_gs:462000,card_fee_percent:0,card_fee_gs:0}),
  ])
  expect(usePdvStore().total).toBe(650000)
  expect(button('.pay-confirm-btn').disabled).toBe(false)
})

it('shows the exact exempt terminal amount when a converted payment leaves fractional guaranis', async () => {
  await method('cash_brl'); await set('.pay-rate-input', '1234,567891'); await set('.pay-amount-input', '1'); button('.pay-btn-add').click(); await tick()
  await method('card_credit_py'); await waiveCardFee(); button('.pay-btn-total').click(); await tick()
  expect(root.querySelector('.pay-card-preview')?.textContent).toContain('Valor na máquina: G$ 648.765,43')
  button('.pay-btn-add').click(); await tick()
  expect(usePdvStore().payments[1]).toMatchObject({amount_original:648765.43,amount_gs:648765.43,card_fee_gs:0,card_fee_percent:0})
  expect(button('.pay-confirm-btn').disabled).toBe(false)
})

it('settles a negotiated reais payment with one discount click without automatically creating the sale', async () => {
  mocks.rates['G$'] = 6000; mocks.rates['R$'] = 5.1; await tick()
  await set('.pdv-ci-price', '576')
  expect(button('.pay-discount-label').disabled).toBe(true)
  await method('cash_brl'); await set('.pay-amount-input', '2800'); button('.pay-btn-add').click(); await tick()
  expect(button('.pay-confirm-btn').disabled).toBe(true)
  button('.pay-discount-label').click(); await tick()
  expect(usePdvStore().discountGs).toBe(161882.35)
  expect(usePdvStore().total).toBeCloseTo(3294117.65, 2)
  expect(usePdvStore().payments[0].amount_original).toBe(2800)
  expect(button('.pay-confirm-btn').disabled).toBe(false)
  expect(button('.pay-discount-label').disabled).toBe(true)
  expect(mocks.createSale).not.toHaveBeenCalled()
})

it('keeps existing discounts, never gives unpaid merchandise away, and never discounts cash change', async () => {
  await set('.pay-discount-input', '65000')
  expect(button('.pay-discount-label').disabled).toBe(true)
  await set('.pay-amount-input', '80'); button('.pay-btn-add').click(); await tick()
  button('.pay-discount-label').click(); await tick()
  expect(usePdvStore().discountGs).toBe(130000)
  expect(usePdvStore().total).toBe(520000)
  button('.pay-entry-remove').click(); await tick()
  await set('.pay-amount-input', '100'); button('.pay-btn-add').click(); await tick()
  expect(button('.pay-discount-label').disabled).toBe(true)
  expect(usePdvStore().discountGs).toBe(130000)
  expect(root.querySelector('.pay-troco')).not.toBeNull()
})

it('discounts only the unpaid merchandise in a mixed payment, keeping the card fee separate', async () => {
  await method('card_credit_py'); await set('.pay-amount-input', '200000'); button('.pay-btn-add').click(); await tick()
  await method('cash_usd'); await set('.pay-amount-input', '50'); button('.pay-btn-add').click(); await tick()
  button('.pay-discount-label').click(); await tick()
  expect(usePdvStore().discountGs).toBe(137000)
  expect(usePdvStore().total).toBe(513000)
  expect(usePdvStore().payments[0]).toMatchObject({amount_gs:188000,card_fee_gs:12000})
  expect(button('.pay-confirm-btn').disabled).toBe(false)
  expect(mocks.createSale).not.toHaveBeenCalled()
})

it('opens the existing standalone item form directly from the search toolbar', async () => {
  expect(root.querySelector('.pdv-quick-avulso')?.nextElementSibling?.classList.contains('pdv-scan-btn')).toBe(true)
  button('.pdv-quick-avulso').click(); await tick()
  expect(document.body.textContent).toContain('Adicionar item avulso')
  expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  expect(mocks.createSale).not.toHaveBeenCalled()
})


it('shows a local result during slow Wi-Fi and confirms current stock and price before adding it',async()=>{
 const cached={id:'local',name:'Local cached product',sku_internal:'LOCAL',sale_price:80,sale_currency:'USD',is_active:true,current_stock:null,stock_loja:null,stock_deposito:null,catalog_cached:true}
 mocks.indexSearch.mockResolvedValue([cached]);mocks.getItems.mockReturnValueOnce(new Promise(()=>{}))
 await set('.pdv-search-input','Local');await vi.advanceTimersByTimeAsync(310);await tick()
 expect(root.textContent).toContain('Consulta local · conferir saldo online')
 expect(usePdvStore().cart).toHaveLength(1)
 mocks.getItemForSale.mockResolvedValue({...cached,catalog_cached:undefined,sale_price:90,current_stock:3,stock_loja:3,stock_deposito:0})
 button('.pdv-result-add').click();await tick()
 expect(mocks.getItemForSale).toHaveBeenCalledWith('local')
 expect(usePdvStore().cart).toHaveLength(2)
 expect(usePdvStore().cart[1]).toMatchObject({item_id:'local',unit_price_gs:585000})
})


it('converts discount currencies without reinterpreting an existing negotiated amount', async () => {
  await set('.pay-discount-currency', 'USD', 'change')
  await set('.pay-discount-input', '10,50')
  expect(usePdvStore().discountGs).toBe(68250)
  await set('.pay-discount-currency', 'BRL', 'change')
  expect(Number(input('.pay-discount-input').value.replace(',', '.'))).toBe(52.5)
  expect(usePdvStore().discountGs).toBe(68250)
  await set('.pay-discount-input', '50')
  expect(usePdvStore().discountGs).toBe(65000)
  await set('.pay-discount-currency', 'EUR', 'change')
  expect(usePdvStore().discountGs).toBe(65000)
  await set('.pay-discount-input', '9')
  expect(usePdvStore().discountGs).toBe(65000)
  mocks.rates['G$'] = 7000; await tick()
  expect(usePdvStore().discountGs).toBe(65000)
  expect(mocks.createSale).not.toHaveBeenCalled()
})

it('rejects invalid or excessive discounts and retains exact shortfall settlement in reais', async () => {
  await set('.pay-discount-currency', 'BRL', 'change')
  await set('.pay-discount-input', '501')
  expect(button('.pay-confirm-btn').disabled).toBe(true)
  expect(root.textContent).toContain('Informe um desconto válido')
  await set('.pay-discount-input', '0')
  await method('cash_brl'); await set('.pay-amount-input', '400'); button('.pay-btn-add').click(); await tick()
  button('.pay-discount-label').click(); await tick()
  expect(usePdvStore().discountGs).toBe(130000)
  expect(button('.pay-confirm-btn').disabled).toBe(false)
  await set('.pay-discount-input', 'not a number')
  expect(button('.pay-confirm-btn').disabled).toBe(true)
  expect(usePdvStore().discountGs).toBe(130000)
})

it('requires confirmation before adding known zero stock and preserves cancellation', async () => {
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const pdv = usePdvStore()
  pdv.rememberStock([{id:'one',stock_loja:0,stock_deposito:0,current_stock:0,is_active:true}])
  await tick()
  button('.pdv-result-add').click(); await tick()
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining('ficará -1'))
  expect(pdv.cart).toHaveLength(1)
  expect(pdv.allowNegativeStock).toBe(false)
  confirm.mockReturnValue(true)
  button('.pdv-result-add').click(); await tick()
  expect(pdv.cart).toHaveLength(2)
  expect(pdv.allowNegativeStock).toBe(true)
  expect(pdv.availableStock('one','loja')).toBe(-1)
  expect(root.textContent).toContain('Venda sem saldo autorizada')
  confirm.mockRestore()
})


it('resets an invalid discount draft when changing its display currency', async () => {
  await set('.pay-discount-input', 'invalid')
  expect(input('.pay-discount-input').getAttribute('aria-invalid')).toBe('true')
  await set('.pay-discount-currency', 'USD', 'change')
  expect(input('.pay-discount-input').value).toBe('0')
  expect(input('.pay-discount-input').getAttribute('aria-invalid')).toBe('false')
})


it('restores missing digits and empty drafts on blur without interrupting typing or changing recorded payments', async () => {
  mocks.rates['G$'] = 6250; await tick()
  await set('.pay-amount-input', '10'); button('.pay-btn-add').click(); await tick()
  const recorded = JSON.parse(JSON.stringify(usePdvStore().draft().payments))
  input('.pay-rate-input').dispatchEvent(new FocusEvent('focus')); await set('.pay-rate-input', '625')
  expect(input('.pay-rate-input').value).toBe('625')
  input('.pay-rate-input').dispatchEvent(new FocusEvent('blur')); await tick()
  expect(input('.pay-rate-input').value).toBe('6250')
  expect(root.querySelector('.pay-rate-restored')?.textContent).toContain('6.250')
  await set('.pay-rate-input', ''); input('.pay-rate-input').dispatchEvent(new FocusEvent('blur')); await tick()
  expect(input('.pay-rate-input').value).toBe('6250')
  expect(usePdvStore().draft().payments).toEqual(recorded)
})
it('Total repairs a bad exchange rate before computing the amount, and normal negotiated rates survive blur', async () => {
  await method('cash_brl'); await set('.pay-rate-input', '130')
  button('.pay-btn-total').click(); await tick()
  expect(input('.pay-rate-input').value).toBe('1300')
  expect(input('.pay-amount-input').value).toBe('500')
  await set('.pay-rate-input', '1250'); input('.pay-rate-input').dispatchEvent(new FocusEvent('blur')); await tick()
  expect(input('.pay-rate-input').value).toBe('1250')
  button('.pay-btn-total').click(); await tick(); expect(input('.pay-amount-input').value).toBe('520')
})
it('cannot recover or add a payment without a valid system quote and does not modify an uncertain sale', async () => {
  await set('.pay-amount-input', '10'); mocks.rates['G$'] = 0; await tick()
  await set('.pay-rate-input', '625'); input('.pay-rate-input').dispatchEvent(new FocusEvent('blur')); await tick()
  expect(button('.pay-btn-add').disabled).toBe(true); expect(button('.pay-btn-total').disabled).toBe(true)
  expect(usePdvStore().payments).toEqual([])
  mocks.rates['G$'] = 6500; await tick(); await set('.pay-rate-input', '625')
  usePdvStore().checkoutUncertain = true
  input('.pay-rate-input').dispatchEvent(new FocusEvent('blur')); await tick()
  expect(input('.pay-rate-input').value).toBe('625')
  input('.pay-amount-input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); await tick()
  expect(usePdvStore().payments).toEqual([])
})
