// Order editing now mounts the same composer as a sale, rather than a second UI.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import i18n from '@/i18n'
import PDVView from '@/views/PDVView.vue'
import { createPdvStore, type PdvStore } from '@/stores/pdv'
import type { ReservationDetail } from '@/services/orderReservations'

const mock = vi.hoisted(() => ({ compose: vi.fn(), detail: vi.fn(), getItems: vi.fn(), getAvailability: vi.fn(), getItemForSale: vi.fn(), createSale: vi.fn() }))
vi.mock('@/services/api', () => ({ inventoryAPI: mock, pdvAPI: { createSale: mock.createSale } }))
vi.mock('@/services/orderReservations', async original => ({ ...await original<typeof import('@/services/orderReservations')>(), orderReservations: mock }))
vi.mock('@/services/catalogIndex', () => ({ prepareCatalogIndex: vi.fn().mockResolvedValue(undefined), searchDeviceCatalog: vi.fn().mockResolvedValue([]) }))
vi.mock('@/stores/currency', () => ({ useCurrencyStore: () => ({ currentRates: {}, exchangeRates: { 'G$': 6000, 'R$': 5, EUR: .9 }, loadCurrentRates: vi.fn().mockResolvedValue(true) }) }))
vi.mock('@/stores/auth', () => ({ useAuthStore: () => ({ token: 'token', user: { id: 'seller', role: 'ADMIN' } }) }))
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }))
vi.mock('@/components/orders/OrderReservationDetails.vue', () => ({ default: { props: ['orderId'], template: '<div class="saved-order">{{orderId}}</div>' } }))
vi.mock('@/components/pdv/PDVReceiptModal.vue', () => ({ default: { props: ['sale'], template: '<div class="saved-sale">{{sale.id}}</div>' } }))
vi.mock('@/components/pdv/PDVCustomerPicker.vue', () => ({ default: { props: ['customerName', 'disabled'], template: '<div>{{customerName}}</div>' } }))
let app: App | undefined, root: HTMLDivElement, store: PdvStore
const settle = async () => { for (let i = 0; i < 12; i++) { await Promise.resolve(); await nextTick() } }
const item = { id:'line', item_id:null,item_name:'Avulso QA',item_sku:null,item_category:null,item_size:null,item_color:null,quantity:1.5,unit_price_gs:60000,original_price_gs:60000,original_price:60000,sale_currency:'PYG',image_data:null,discount_gs:0,is_avulso:true,location:'loja' }
const saved = (extra = {}) => ({ id: 'order-1', numero_pedido: 'PED-QA', commerce_status: 'quote', commerce_version: 1, pdv_cliente_id:null, cliente_nome:'Consumidor', usd_rate_gs:6000, subtotal_gs:90000,total_gs:90000,desconto_gs:0,paid_gs:0,balance_gs:90000,cliente_id:null,vendedor_id:'seller',vendedor_nome:'Sol',reserved_at:'',created_at:'2026-12-01T12:00:00Z',sale_id:null,notas:null,items:[{...item,total_gs:90000}],payments:[],...extra } as ReservationDetail)
async function mount() { app = createApp(PDVView, { workspace: store }).use(i18n); app.config.globalProperties.$tr = (text:string) => text; app.mount(root); await settle() }
const button = (selector: string) => root.querySelector<HTMLButtonElement>(selector)!
beforeEach(() => {
  vi.clearAllMocks(); vi.spyOn(window,'confirm').mockReturnValue(true)
  setActivePinia(createPinia()); store = createPdvStore(crypto.randomUUID())(); store.addItem(item)
  mock.getItems.mockResolvedValue({items:[]}); mock.getAvailability.mockResolvedValue([]); mock.compose.mockResolvedValue({order:saved(),sale:null})
  root=document.createElement('div');document.body.append(root)
})
afterEach(() => { app?.unmount(); root.remove(); vi.restoreAllMocks() })

it('saves the sale basket as a quote without creating a sale or receiving typed payments', async () => {
  store.payments=[{id:'payment',method:'cash_gs',currency:'GS',amount_original:90000,exchange_rate:1,amount_gs:90000,label:'Dinheiro',cambista_id:null,reference:null}]
  await mount(); button('.pdv-save-order').click(); await settle()
  expect(mock.compose).toHaveBeenCalledWith(expect.objectContaining({mode:'quote',action:'save',payments:[],pdv_cliente_id:null,items:[expect.objectContaining({is_avulso:true,quantity:1.5})]}))
  expect(mock.createSale).not.toHaveBeenCalled(); expect(root.querySelector('.saved-order')?.textContent).toBe('order-1'); expect(store.payments).toEqual([])
})
it('requires a customer to reserve, then submits one atomic basket and partial receipt', async () => {
  store.mode='reserved'; await mount(); expect(button('.pdv-save-order').disabled).toBe(true)
  store.clienteId='customer';store.clienteNome='Gustavo';await settle();expect(button('.pdv-save-order').disabled).toBe(false)
  button('.pdv-save-order').click();await settle()
  expect(mock.compose).toHaveBeenCalledWith(expect.objectContaining({mode:'reserved',pdv_cliente_id:'customer',confirm:true,action:'save'}))
})
it('locks an uncertain save, recovers the exact command after remount and never resubmits automatically', async () => {
  mock.compose.mockRejectedValueOnce(new Error('lost response'))
  await mount();button('.pdv-save-order').click();await settle();const request=mock.compose.mock.calls[0][0]
  expect(root.querySelector<HTMLFieldSetElement>('fieldset')?.disabled).toBe(true)
  app!.unmount();app=undefined;await mount();expect(mock.compose).toHaveBeenCalledTimes(1)
  button('.pdv-order-recovery button').click();await settle();expect(mock.compose.mock.calls[1][0]).toEqual(request)
  expect(store.pendingOrder).toBeNull()
})
it('loads an existing order at its frozen rate and only consumes its own reservation allowance', async () => {
  const order=saved({commerce_status:'reserved',usd_rate_gs:5500,pdv_cliente_id:'customer',items:[{...item,item_id:'product',is_avulso:false,quantity:1,unit_price_gs:55000,total_gs:55000,available_loja:0,available_deposito:0}],subtotal_gs:55000,total_gs:55000,balance_gs:55000})
  store.loadOrder(order)
  mock.getAvailability.mockResolvedValue([{id:'product',current_stock:3,stock_loja:3,stock_deposito:0,reserved_loja:3,reserved_deposito:0,is_active:true}])
  await mount();expect(store.availableStock('product','loja')).toBe(0)
  expect(button('[aria-label="Aumentar quantidade"]').disabled).toBe(true)
  button('.pdv-save-order').click();await settle()
  expect(mock.compose).toHaveBeenCalledWith(expect.objectContaining({order_id:'order-1',expected_version:1,usd_rate_gs:5500}))
})
it('keeps different baskets and unfinished payment inputs while switching mounted workspaces', async () => {
  const second=createPdvStore('second')();second.addItem({...item,item_name:'Cliente B'})
  const active=ref(0), stores=[store,second]
  app=createApp({setup:()=>()=>h(PDVView,{key:active.value,workspace:stores[active.value]})}).use(i18n)
  app.config.globalProperties.$tr=(text:string)=>text;app.mount(root);await settle()
  const input=root.querySelector<HTMLInputElement>('.pay-amount-input')!;input.value='10';input.dispatchEvent(new Event('input',{bubbles:true}));await settle()
  active.value=1;await settle();expect(root.textContent).toContain('Cliente B');expect(root.querySelector<HTMLInputElement>('.pay-amount-input')!.value).toBe('')
  active.value=0;await settle();expect(root.textContent).toContain('Avulso QA');expect(root.querySelector<HTMLInputElement>('.pay-amount-input')!.value).toContain('10')
  expect(store.cart).toHaveLength(1);expect(second.cart).toHaveLength(1)
})
