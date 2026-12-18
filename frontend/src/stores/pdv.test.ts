import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useAuthStore } from './auth'
import { usePdvStore } from './pdv'
import { pdvAPI, type User, type PdvSaleResponse, type PdvClienteResponse } from '@/services/api'

function account(name: string, scope: 'all'|'own' = 'own'): User {
  return {id:name,nome:name,email:name.toLowerCase()+'@eleven.com',role:name==='Lucas'?'ADMIN':'GERENTE',ativo:true,
    sales_scope:scope,sales_seller:name,vendedor_id:name,must_change_password:false,created_at:'',updated_at:''}
}
function login(name: string, scope: 'all'|'own' = 'own') {
  const auth=useAuthStore();auth.user=account(name,scope);auth.token=`token-${name}`;auth.status='authenticated';return auth
}
const item = { item_id:null,item_name:'Private draft',item_sku:null,item_category:null,item_size:null,item_color:null,
  quantity:1,unit_price_gs:100,original_price_gs:null,original_price:100,sale_currency:'PYG',image_data:null,
  discount_gs:0,is_avulso:true,location:'loja' }
function sale(id: string): PdvSaleResponse { return {id,vendedor_id:'Lucas',cliente_id:null,cliente_nome:'Private customer',subtotal_gs:100,
  desconto_gs:0,total_gs:100,status:'completed',stock_applied:false,notas:null,items:[],payments:[],created_at:''} }
function client(balance: number|null): PdvClienteResponse { return {id:'client-1',nome:'Customer',doc:null,telefone:null,email:null,
  tipo:'atacadista',limite_fiado_gs:1000,saldo_fiado_gs:balance,notas:null,ativo:true,created_at:''} }
function deferred<T>() { let resolve!:(value:T)=>void; const promise=new Promise<T>(r=>{resolve=r});return {promise,resolve} }
beforeEach(()=>{setActivePinia(createPinia());localStorage.clear();sessionStorage.clear()})

describe('PDV session isolation',()=>{
  it('clears drafts, payments, receipts and cached client balances immediately on logout',()=>{
    const auth=login('Lucas','all'),pdv=usePdvStore();pdv.addItem(item)
    pdv.clienteNome='Private customer';pdv.clienteId='client-1';pdv.notas='Private note';pdv.discountGs=10
    pdv.lastSale=sale('sale-1');pdv.clients=[client(900)]
    pdv.addPayment({method:'cash_gs',currency:'GS',amount_original:100,exchange_rate:1,amount_gs:100,cambista_id:null,reference:null,label:'Cash'})
    auth.expire()
    expect(pdv.cart).toEqual([]);expect(pdv.payments).toEqual([]);expect(pdv.lastSale).toBeNull();expect(pdv.clients).toEqual([])
    expect(pdv.clienteNome).toBeNull();expect(pdv.clienteId).toBeNull();expect(pdv.notas).toBe('');expect(pdv.discountGs).toBe(0)
    login('Sol');expect(usePdvStore().cart).toEqual([])
  })

  it('clears financial data when the same user receives a new session or restricted scope',()=>{
    const auth=login('Lucas','all'),pdv=usePdvStore();pdv.addItem(item);pdv.clients=[client(900)]
    auth.token='new-session';expect(pdv.cart).toEqual([]);expect(pdv.clients).toEqual([])
    pdv.clients=[client(900)];auth.user={...auth.user!,sales_scope:'own'}
    expect(pdv.clients).toEqual([])
  })

  it('preserves a draft during ordinary permission revalidation of the same session',()=>{
    const auth=login('Sol'),pdv=usePdvStore();pdv.addItem(item)
    auth.user={...auth.user!}
    expect(pdv.cart).toHaveLength(1)
    expect(pdv.cart[0].item_name).toBe('Private draft')
  })

  it('does not overwrite a new account cart or loading state with an old completed sale',async()=>{
    const old=deferred<PdvSaleResponse>(),current=deferred<PdvSaleResponse>()
    vi.spyOn(pdvAPI,'createSale').mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise)
    const auth=login('Lucas','all'),pdv=usePdvStore();pdv.addItem(item);const first=pdv.completeSale()
    auth.expire();login('Sol');pdv.addItem({...item,item_name:'Sol draft'});const second=pdv.completeSale()
    old.resolve(sale('committed-old'));expect((await first).id).toBe('committed-old')
    expect(pdv.lastSale).toBeNull();expect(pdv.cart[0].item_name).toBe('Sol draft');expect(pdv.loading).toBe(true)
    current.resolve({...sale('committed-current'),vendedor_id:'Sol'});await second
    expect(pdv.lastSale?.id).toBe('committed-current');expect(pdv.cart).toEqual([]);expect(pdv.loading).toBe(false)
  })

  it('ignores old full-balance and out-of-order client lookups',async()=>{
    const old=deferred<PdvClienteResponse[]>(),earlier=deferred<PdvClienteResponse[]>(),latest=deferred<PdvClienteResponse[]>()
    vi.spyOn(pdvAPI,'getClients').mockReturnValueOnce(old.promise).mockReturnValueOnce(earlier.promise).mockReturnValueOnce(latest.promise)
    const auth=login('Lucas','all'),pdv=usePdvStore();const first=pdv.loadClients()
    auth.expire();login('Sol');const second=pdv.loadClients('older-search'),third=pdv.loadClients('latest-search')
    latest.resolve([client(null)]);await third;old.resolve([client(900)]);await first
    earlier.resolve([{...client(null),nome:'Older search'}]);await second
    expect(pdv.clients).toEqual([client(null)])
  })
})

const snapshot = { id: 'catalog-1', current_stock: 8, stock_loja: 3, stock_deposito: 5, is_active: true }
const catalog = { ...item, item_id: snapshot.id, is_avulso: false }
const payment = { method:'cash_gs',currency:'GS',amount_original:100,exchange_rate:1,amount_gs:100,cambista_id:null,reference:null,label:'Cash' }

function offline(auth: ReturnType<typeof useAuthStore>) {
  const user = { ...auth.user! }
  auth.offlineViewer = { id: user.id, name: user.nome, profile: user.access_profile || 'standard', verifiedAt: Date.now() }
  auth.status = 'offline'
  auth.user = null
  return user
}
function revalidated(auth: ReturnType<typeof useAuthStore>, user: User) {
  auth.user = user
  auth.offlineViewer = null
  auth.status = 'authenticated'
}

describe('PDV draft across a read-only offline interruption', () => {
  it('keeps the same-session draft, payments and adjustments only in memory until permissions are revalidated', () => {
    const auth = login('Lucas', 'all'), pdv = usePdvStore()
    pdv.addItem(catalog, snapshot); pdv.addPayment(payment)
    pdv.discountGs = 10; pdv.discountCurrency = 'USD'; pdv.allowNegativeStock = true
    pdv.clienteId = 'client-1'; pdv.clienteNome = 'Private customer'; pdv.notas = 'Private draft note'
    const before = JSON.stringify({ cart: pdv.cart, payments: pdv.payments })
    const user = offline(auth)
    expect(pdv.cart).toHaveLength(1); expect(pdv.payments).toHaveLength(1)
    expect(auth.isAuthenticated).toBe(false)
    revalidated(auth, { ...user })
    expect(JSON.stringify({ cart: pdv.cart, payments: pdv.payments })).toBe(before)
    expect(pdv.discountGs).toBe(10); expect(pdv.discountCurrency).toBe('USD')
    expect(pdv.allowNegativeStock).toBe(false); expect(pdv.clienteId).toBe('client-1')
    expect(pdv.clienteNome).toBe('Private customer'); expect(pdv.notas).toBe('Private draft note')
    expect(localStorage.length).toBe(0); expect(sessionStorage.length).toBe(0)
  })

  it('requires an online balance and review for a locally prepared draft, without resubmission', async () => {
    const auth = login('Lucas'), pdv = usePdvStore()
    const create = vi.spyOn(pdvAPI, 'createSale')
    auth.status = 'offline'
    pdv.addItem(catalog)
    pdv.updateItemQty(pdv.cart[0].id, 2)
    expect(pdv.localReview).toBe(true)
    expect(pdv.availableStock(snapshot.id, 'loja')).toBeNull()
    await expect(pdv.completeSale()).rejects.toThrow('unknownStock')
    await expect(pdv.saveOrder()).rejects.toThrow('unknownStock')
    auth.status = 'authenticated'
    const draft = pdv.draft()
    pdv.restore(draft)
    expect(pdv.localReview).toBe(true)
    expect(() => pdv.reviewDraft()).toThrow('unknownStock')
    pdv.rememberStock([snapshot])
    await expect(pdv.completeSale()).rejects.toThrow('unknownStock')
    pdv.reviewDraft()
    expect(pdv.localReview).toBe(false)
    expect(create).not.toHaveBeenCalled()
  })
  it('preserves an in-flight uncertain checkout and prevents a second sale after reconnection', async () => {
    let reject!: (error: unknown) => void
    const request = vi.spyOn(pdvAPI, 'createSale').mockReturnValueOnce(new Promise((_resolve, no) => { reject = no }))
    const auth = login('Lucas'), pdv = usePdvStore()
    pdv.addItem(catalog, snapshot); pdv.addPayment(payment)
    const checkout = pdv.completeSale(), failed = expect(checkout).rejects.toThrow('Synthetic timeout')
    const user = offline(auth)
    expect(pdv.loading).toBe(true); expect(pdv.cart).toHaveLength(1)
    reject(new Error('Synthetic timeout')); await failed
    expect(pdv.checkoutUncertain).toBe(true); expect(pdv.loading).toBe(false)
    expect(pdv.cart).toHaveLength(1); expect(pdv.payments).toHaveLength(1)
    revalidated(auth, user)
    expect(pdv.checkoutUncertain).toBe(true)
    await expect(pdv.completeSale()).rejects.toThrow('uncertain')
    expect(request).toHaveBeenCalledOnce()
  })

  it('recognizes a checkout that was committed before the connection dropped without resending it', async () => {
    const pending = deferred<PdvSaleResponse>(), request = vi.spyOn(pdvAPI, 'createSale').mockReturnValueOnce(pending.promise)
    const auth = login('Lucas'), pdv = usePdvStore()
    pdv.addItem(catalog, snapshot); pdv.addPayment(payment)
    const checkout = pdv.completeSale(), user = offline(auth)
    pending.resolve(sale('committed-during-outage')); await checkout
    expect(pdv.cart).toEqual([]); expect(pdv.payments).toEqual([])
    expect(pdv.lastSale?.id).toBe('committed-during-outage'); expect(pdv.checkoutUncertain).toBe(false)
    revalidated(auth, user)
    expect(pdv.lastSale?.id).toBe('committed-during-outage'); expect(request).toHaveBeenCalledOnce()
  })

  it.each([
    { sales_scope: 'own' }, { vendedor_id: 'other-seller' }, { sales_seller: 'other-seller' },
    { access_profile: 'reseller' }, { role: 'VENDEDOR' }, { must_change_password: true }, { ativo: false },
  ] as Partial<User>[])('discards financial data when revalidation changes financial access %j', changes => {
    const auth = login('Lucas', 'all'), pdv = usePdvStore()
    pdv.addItem(catalog, snapshot); pdv.addPayment(payment); pdv.checkoutUncertain = true
    pdv.lastSale = sale('private-receipt'); pdv.clients = [client(900)]
    const user = offline(auth)
    revalidated(auth, { ...user, ...changes })
    expect(pdv.cart).toEqual([]); expect(pdv.payments).toEqual([])
    expect(pdv.lastSale).toBeNull(); expect(pdv.clients).toEqual([])
    expect(pdv.availableStock(snapshot.id, 'loja')).toBeNull()
  })

  it.each(['logout/expiry', 'new token', 'different offline owner'] as const)('immediately clears an offline draft after %s', change => {
    const auth = login('Lucas'), pdv = usePdvStore()
    pdv.addItem(catalog, snapshot); pdv.addPayment(payment); pdv.checkoutUncertain = true
    offline(auth)
    if (change === 'logout/expiry') auth.expire()
    else if (change === 'new token') auth.token = 'new-session'
    else auth.offlineViewer = { ...auth.offlineViewer!, id: 'another-user' }
    expect(pdv.cart).toEqual([]); expect(pdv.payments).toEqual([])
    expect(pdv.checkoutUncertain).toBe(false); expect(pdv.availableStock(snapshot.id, 'loja')).toBeNull()
  })

  it('does not restore an expired offline draft when its old checkout later fails', async () => {
    let reject!: (reason: unknown) => void
    vi.spyOn(pdvAPI, 'createSale').mockReturnValueOnce(new Promise((_resolve, no) => { reject = no }))
    const auth = login('Lucas'), pdv = usePdvStore(); pdv.addItem(catalog, snapshot)
    const checkout = pdv.completeSale(), failed = expect(checkout).rejects.toThrow('Synthetic timeout')
    offline(auth); auth.expire(); login('Sol'); pdv.addItem({ ...item, item_name: 'New session draft' })
    reject(new Error('Synthetic timeout')); await failed
    expect(pdv.checkoutUncertain).toBe(false); expect(pdv.loading).toBe(false)
    expect(pdv.cart[0].item_name).toBe('New session draft')
  })

  it('retains the original request if a retry is interrupted before transport', async () => {
    login('Lucas')
    const pdv = usePdvStore()
    pdv.addItem(catalog, snapshot)
    const blocked = Object.assign(new Error('local'), { code: 'ERR_OFFLINE_READ_ONLY' })
    vi.spyOn(pdvAPI, 'createSale').mockRejectedValueOnce(new Error('timeout')).mockRejectedValueOnce(blocked)
    await expect(pdv.completeSale()).rejects.toThrow('timeout')
    const original = pdv.pendingSale
    await expect(pdv.retrySale()).rejects.toBe(blocked)
    expect(pdv.checkoutUncertain).toBe(true)
    expect(pdv.pendingSale).toBe(original)
    expect(original?.request_id).toBeTruthy()
  })

  it('does not mistake a central offline write rejection for a submitted sale', async () => {
    const blocked = Object.assign(new Error('Synthetic read-only boundary'), { code: 'ERR_OFFLINE_READ_ONLY' })
    vi.spyOn(pdvAPI, 'createSale').mockRejectedValueOnce(blocked)
    const auth = login('Lucas'), pdv = usePdvStore(); pdv.addItem(catalog, snapshot)
    // Rejection between click and transport, before the session event arrives.
    await expect(pdv.completeSale()).rejects.toBe(blocked)
    offline(auth)
    await expect(pdv.completeSale()).rejects.toThrow('unknownStock')
    expect(pdvAPI.createSale).toHaveBeenCalledTimes(1)
    expect(pdv.checkoutUncertain).toBe(false); expect(pdv.cart).toHaveLength(1)
  })
})

describe('PDV stock conservation', () => {
  it.each([0, -1, 1.5, NaN, Infinity, 10_000_000])('rejects invalid catalog quantity %s without changing a valid cart', quantity => {
    login('Lucas'); const pdv = usePdvStore(); pdv.addItem(catalog, snapshot)
    expect(() => pdv.addItem({ ...catalog, quantity }, snapshot)).toThrow('catalogQuantity')
    expect(() => pdv.updateItemQty(pdv.cart[0].id, quantity)).toThrow('catalogQuantity')
    expect(pdv.cart[0].quantity).toBe(1)
  })
  it('merges same item/price/location using requested quantity but never merges distinct locations', () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.addItem(catalog, snapshot); pdv.addItem({ ...catalog, quantity: 2 })
    pdv.addItem({ ...catalog, location: 'deposito', quantity: 4 })
    expect(pdv.cart.map(line => [line.location, line.quantity])).toEqual([['loja', 3], ['deposito', 4]])
    expect(() => pdv.addItem(catalog)).toThrow('insufficientStock')
    expect(pdv.availableStock(snapshot.id, 'loja')).toBe(0)
    expect(pdv.availableStock(snapshot.id, 'deposito')).toBe(1)
  })
  it('sums all price variants before accepting additions or updates and releases removed quantities', () => {
    login('Lucas'); const pdv = usePdvStore(); pdv.addItem(catalog, snapshot)
    pdv.addItem({ ...catalog, unit_price_gs: 120, quantity: 2 })
    expect(pdv.cart).toHaveLength(2)
    expect(() => pdv.addItem({ ...catalog, unit_price_gs: 130 })).toThrow('insufficientStock')
    expect(() => pdv.updateItemQty(pdv.cart[0].id, 2)).toThrow('insufficientStock')
    expect(pdv.cart[0].quantity).toBe(1)
    pdv.removeItem(pdv.cart[1].id); pdv.updateItemQty(pdv.cart[0].id, 3)
    expect(pdv.cart[0].quantity).toBe(3)
  })
  it.each([
    { current_stock: 0, stock_loja: 0, stock_deposito: 0 },
    { current_stock: 8, stock_loja: 0, stock_deposito: 8 },
    { current_stock: 8, stock_loja: 3, stock_deposito: null },
    { current_stock: 9, stock_loja: 3, stock_deposito: 5 },
    { current_stock: 8, stock_loja: -1, stock_deposito: 9 },
  ])('blocks zero/unavailable/invalid local stock %j', balances => {
    login('Lucas'); const pdv = usePdvStore()
    expect(() => pdv.addItem(catalog, { ...snapshot, ...balances })).toThrow()
    expect(pdv.cart).toEqual([])
  })
  it('rejects absent product, unknown snapshot, invalid local and inactive product', () => {
    login('Lucas'); const pdv = usePdvStore()
    expect(() => pdv.addItem({ ...catalog, item_id: null })).toThrow('missingProduct')
    expect(() => pdv.addItem(catalog)).toThrow('unknownStock')
    expect(() => pdv.addItem({ ...catalog, location: 'other' }, snapshot)).toThrow('invalidLocation')
    expect(() => pdv.addItem(catalog, { ...snapshot, is_active: false })).toThrow('inactiveProduct')
  })
  it('accepts positive avulso fractions exactly up to three decimals without stock movement hints', () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.addItem({ ...item, quantity: .125 }); pdv.updateItemQty(pdv.cart[0].id, .001)
    expect(pdv.cart[0].quantity).toBe(.001)
    for (const quantity of [0, -1, .0001, 1.1234, NaN, Infinity, 10_000_000]) {
      expect(() => pdv.addItem({ ...item, quantity })).toThrow('manualQuantity')
    }
    expect(pdv.cart).toHaveLength(1)
  })
  it('keeps cart and payments on 409, accepts only a manual retry and blocks concurrent checkout', async () => {
    const api = vi.spyOn(pdvAPI, 'createSale').mockRejectedValueOnce({ response: { status: 409, data: { detail: 'Saldo insuficiente' } } })
    login('Lucas'); const pdv = usePdvStore(); pdv.addItem(catalog, snapshot); pdv.addPayment(payment)
    await expect(pdv.completeSale()).rejects.toMatchObject({ response: { status: 409 } })
    expect(pdv.cart).toHaveLength(1); expect(pdv.payments).toHaveLength(1); expect(pdv.checkoutUncertain).toBe(false)
    expect(api).toHaveBeenCalledTimes(1)
    const pending = deferred<PdvSaleResponse>(); api.mockReturnValueOnce(pending.promise)
    const first = pdv.completeSale()
    await expect(pdv.completeSale()).rejects.toThrow('busy')
    expect(() => pdv.updateItemQty(pdv.cart[0].id, 2)).toThrow('busy')
    expect(api).toHaveBeenCalledTimes(2)
    pending.resolve(sale('success')); await first
    expect(pdv.cart).toEqual([]); expect(pdv.payments).toEqual([])
  })
  it.each([new Error('timeout'), { response: { status: 500 } }])('blocks retry after an uncertain result until explicit draft clearing', async error => {
    const api = vi.spyOn(pdvAPI, 'createSale').mockRejectedValueOnce(error)
    login('Lucas'); const pdv = usePdvStore(); pdv.addItem(catalog, snapshot); pdv.addPayment(payment)
    await expect(pdv.completeSale()).rejects.toBe(error)
    expect(pdv.checkoutUncertain).toBe(true); expect(pdv.cart).toHaveLength(1); expect(pdv.payments).toHaveLength(1)
    await expect(pdv.completeSale()).rejects.toThrow('uncertain')
    expect(api).toHaveBeenCalledTimes(1)
    pdv.clearCart(); expect(pdv.checkoutUncertain).toBe(false)
  })
  it('revalidates all lines against the latest read snapshot before checkout without posting invalid stock', async () => {
    const api = vi.spyOn(pdvAPI, 'createSale')
    login('Lucas'); const pdv = usePdvStore(); pdv.addItem(catalog, snapshot)
    pdv.rememberStock([{ ...snapshot, current_stock: 5, stock_loja: 0 }])
    await expect(pdv.completeSale()).rejects.toThrow('insufficientStock')
    expect(api).not.toHaveBeenCalled(); expect(pdv.cart).toHaveLength(1); expect(pdv.checkoutUncertain).toBe(false)
  })
  it('does not poison a new session with an old uncertain request or leak stock snapshots', async () => {
    let reject!: (error: unknown) => void
    vi.spyOn(pdvAPI, 'createSale').mockReturnValueOnce(new Promise((_resolve, no) => { reject = no }))
    const auth = login('Lucas'); const pdv = usePdvStore(); pdv.addItem(catalog, snapshot)
    const request = pdv.completeSale(); const failed = expect(request).rejects.toThrow('timeout')
    auth.expire(); login('Sol'); pdv.addItem(item)
    expect(pdv.availableStock(snapshot.id, 'loja')).toBeNull()
    reject(new Error('timeout')); await failed
    expect(pdv.checkoutUncertain).toBe(false); expect(pdv.cart[0].is_avulso).toBe(true)
  })
})

describe('discarding a PDV draft', () => {
  it('releases reservations and keeps known catalog stock available for another cart', () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.addItem(catalog, snapshot); pdv.addPayment(payment)
    expect(pdv.availableStock(snapshot.id, 'loja')).toBe(2)
    pdv.clearCart()
    expect(pdv.cart).toEqual([]); expect(pdv.payments).toEqual([])
    expect(pdv.availableStock(snapshot.id, 'loja')).toBe(3)
    pdv.addItem(catalog)
    expect(pdv.availableStock(snapshot.id, 'loja')).toBe(2)
  })

  it('expires balances when an uncertain checkout draft is discarded', () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.addItem(catalog, snapshot); pdv.checkoutUncertain = true
    pdv.clearCart()
    expect(pdv.checkoutUncertain).toBe(false)
    expect(pdv.availableStock(snapshot.id, 'loja')).toBeNull()
    expect(() => pdv.addItem(catalog)).toThrow('unknownStock')
  })
})

describe('rounding a payment filled with Total', () => {
  it('raises the product price by the half-cent USD residue shown in the checkout', () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.addItem({ ...item, unit_price_gs: 2571450, original_price: 395, sale_currency: 'EUR' })
    const payment = { amount_original: 428.58, exchange_rate: 6000, amount_gs: 2571480 }
    const adjustment = pdv.roundCartTotalToPayment(payment, 0)
    expect(adjustment).toMatchObject({ priorPrice: 2571450, adjustedPrice: 2571480 })
    expect(pdv.cart[0].unit_price_gs).toBe(2571480)
    expect(pdv.total).toBe(payment.amount_gs)
    expect(pdv.troco).toBe(0)
    expect(pdv.undoCartTotalRounding(adjustment!)).toBe(true)
    expect(pdv.total).toBe(2571450)
  })

  it('settles multi-unit rounding using the line discount for the residual cent', () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.addItem({ ...item, quantity: 2, unit_price_gs: 50, original_price: 50 })
    expect(pdv.roundCartTotalToPayment({ amount_original: .03, exchange_rate: 3000, amount_gs: 90 }, 0)).toMatchObject({ priorPrice: 50, adjustedPrice: 45 })
    expect(pdv.cart[0].unit_price_gs).toBe(45)
    pdv.updateItemPrice(pdv.cart[0].id, 50)
    const adjustment = pdv.roundCartTotalToPayment({ amount_original: 1, exchange_rate: 100.01, amount_gs: 100.01 }, 0)
    expect(adjustment).toMatchObject({ adjustedPrice: 50.01, adjustedDiscount: .01 })
    expect(pdv.total).toBe(100.01)
    expect(pdv.undoCartTotalRounding(adjustment!)).toBe(true)
    expect(pdv.total).toBe(100)
  })

  it('uses an existing line discount when unit pricing cannot represent a positive cent', () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.addItem({ ...item, quantity: 2, unit_price_gs: 50, discount_gs: .01 })
    expect(pdv.roundCartTotalToPayment({ amount_original: 1, exchange_rate: 100, amount_gs: 100 }, 0)).toMatchObject({ priorDiscount: .01, adjustedDiscount: 0 })
    expect(pdv.cart[0].discount_gs).toBe(0)
    expect(pdv.total).toBe(100)
  })

  it('rounds only the unpaid remainder when the sale has an earlier payment', () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.addItem({ ...item, unit_price_gs: 251 })
    const adjustment = pdv.roundCartTotalToPayment({ amount_original: .03, exchange_rate: 5000, amount_gs: 150 }, 100)
    expect(adjustment).toMatchObject({ priorPrice: 251, adjustedPrice: 250 })
    expect(pdv.total).toBe(250)
  })

  it('does not undo a rounding after a price, quantity, discount or exchange repricing change', () => {
    for (const edit of [
      (pdv: ReturnType<typeof usePdvStore>) => pdv.updateItemPrice(pdv.cart[0].id, 2571400),
      (pdv: ReturnType<typeof usePdvStore>) => pdv.updateItemQty(pdv.cart[0].id, 2),
      (pdv: ReturnType<typeof usePdvStore>) => { pdv.discountGs = 1 },
      (pdv: ReturnType<typeof usePdvStore>) => pdv.updateItemOriginalPrice(pdv.cart[0].id, 395, 6500),
    ]) {
      login('Lucas'); const pdv = usePdvStore()
      pdv.clearCart()
      pdv.addItem({ ...item, unit_price_gs: 2571450, original_price: 395, sale_currency: 'EUR' })
      const adjustment = pdv.roundCartTotalToPayment({ amount_original: 428.58, exchange_rate: 6000, amount_gs: 2571480 }, 0)
      expect(adjustment).not.toBeNull()
      edit(pdv)
      expect(pdv.undoCartTotalRounding(adjustment!)).toBe(false)
    }
  })

  it('does not absorb a cash overpayment outside currency rounding', () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.addItem({ ...item, unit_price_gs: 100 })
    expect(pdv.roundCartTotalToPayment({ amount_original: 2, exchange_rate: 100, amount_gs: 200 }, 0)).toBeNull()
    expect(pdv.total).toBe(100)
  })
})


describe('explicit stock exception', () => {
  it('allows confirmed negative balance, sends opt-in and resets it after checkout', async () => {
    login('Lucas'); const pdv = usePdvStore()
    pdv.allowNegativeStock = true
    pdv.addItem(catalog, {...snapshot,current_stock:-1,stock_loja:-1,stock_deposito:0})
    expect(pdv.availableStock(snapshot.id,'loja')).toBe(-2)
    pdv.addPayment(payment)
    const post = vi.spyOn(pdvAPI, 'createSale').mockResolvedValueOnce(sale('negative'))
    await pdv.completeSale()
    expect(post).toHaveBeenCalledWith(expect.objectContaining({allow_negative_stock:true}))
    post.mockRestore()
    expect(pdv.allowNegativeStock).toBe(false)
  })
  it('never overrides reservations, unknown balances or inconsistent totals', () => {
    login('Lucas'); const pdv = usePdvStore(); pdv.allowNegativeStock = true
    expect(() => pdv.addItem(catalog,{...snapshot,stock_loja:1,stock_deposito:0,current_stock:1,reserved_loja:1})).toThrow('insufficientStock')
    expect(() => pdv.addItem(catalog,{...snapshot,stock_loja:null})).toThrow('unknownStock')
    expect(() => pdv.addItem(catalog,{...snapshot,stock_loja:-1})).toThrow('invalidStock')
    expect(pdv.cart).toEqual([])
  })
})


it('requires the checkout exception when the other location already has a negative balance', () => {
  login('Lucas'); const pdv = usePdvStore()
  const stock = {...snapshot,current_stock:0,stock_loja:1,stock_deposito:-1}
  expect(() => pdv.addItem(catalog,stock)).toThrow('insufficientStock')
  pdv.allowNegativeStock = true
  pdv.addItem(catalog)
  expect(pdv.cart).toHaveLength(1)
})
