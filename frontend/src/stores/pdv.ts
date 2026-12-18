import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { PdvCartError, stockAt, validateLocation, validateQuantity, type CatalogStockSnapshot } from '@/services/pdvCart'
import { moneyCents, lineMoneyCents, sumMoney, totalPaymentRoundingDelta } from '@/services/pdvPayments'
import { pdvAPI, type PdvSaleCreate, type PdvSaleResponse, type PdvClienteResponse } from '@/services/api'
import { orderReservations, type ReservationDetail, type OrderComposition } from '@/services/orderReservations'

export interface CartItem {
  id: string                    // temp id para o carrinho
  item_id: string | null
  item_name: string
  item_sku: string | null
  item_category: string | null
  item_size: string | null
  item_color: string | null
  quantity: number
  unit_price_gs: number
  original_price_gs: number | null
  original_price: number        // price in native currency (e.g. 259 USD)
  sale_currency: string         // native currency: 'USD', 'BRL', 'PYG', etc.
  image_data: string | null     // base64 thumbnail for display
  has_image?: boolean | null
  updated_at?: string
  discount_gs: number
  is_avulso: boolean
  location: string
}

export interface CartPayment {
  id: string
  method: string
  currency: string
  amount_original: number
  exchange_rate: number
  amount_gs: number
  card_fee_gs?: number
  card_fee_percent?: number
  cambista_id: string | null
  reference: string | null
  label: string                 // display label
  rounding_snapshot?: CartRoundingSnapshot | null // local draft only; not sent to the API
}

export interface CartRoundingSnapshot {
  itemId: string
  priorPrice: number
  priorDiscount: number
  adjustedPrice: number
  adjustedDiscount: number
  financialSignature: string
}

export const createPdvStore = (id: string) => defineStore(id, () => {
  const auth = useAuthStore()
  let sessionGeneration = 0
  let clientsRequest = 0
  // Cart state
  const cart = ref<CartItem[]>([])
  const stockSnapshots = ref<Record<string, CatalogStockSnapshot>>({})
  const payments = ref<CartPayment[]>([])
  const discountGs = ref(0)
  const discountCurrency = ref('PYG')
  const allowNegativeStock = ref(false)
  const clienteId = ref<string | null>(null)
  const clienteNome = ref<string | null>(null)
  const notas = ref('')
  const mode = ref<'sale' | 'quote' | 'reserved'>('sale')
  const order = ref<ReservationDetail | null>(null)
  const pendingOrder = ref<OrderComposition | null>(null)
  const pendingSale = ref<PdvSaleCreate | null>(null)
  const checkoutRequestId = ref(crypto.randomUUID())
  const uiDraft = ref<Record<string, unknown>>({})

  // UI state
  const loading = ref(false)
  const checkoutUncertain = ref(false)
  const localReview = ref(false)
  function requireConnection() {
    if (auth.status === 'offline' || navigator.onLine === false || localReview.value) {
      throw new PdvCartError('unknownStock')
    }
  }
  function reviewDraft() {
    if (auth.status === 'offline' || loading.value || pendingOrder.value || checkoutUncertain.value) return
    for (const line of cart.value) validateLine(line, line.id)
    localReview.value = false
  }
  const lastSale = ref<PdvSaleResponse | null>(null)
  const clients = ref<PdvClienteResponse[]>([])

  // Computed
  const subtotal = computed(() =>
    cart.value.reduce((sum, i) => sum + lineMoneyCents(i.quantity, i.unit_price_gs, i.discount_gs), 0) / 100
  )
  const total = computed(() => Math.max(0, moneyCents(subtotal.value) - moneyCents(discountGs.value)) / 100)
  const totalPaid = computed(() => sumMoney(payments.value.map(p => p.amount_gs)))
  const troco = computed(() => Math.max(0, moneyCents(totalPaid.value) - moneyCents(total.value)) / 100)
  const remaining = computed(() => Math.max(0, moneyCents(total.value) - moneyCents(totalPaid.value)) / 100)
  const cartCount = computed(() => cart.value.reduce((s, i) => s + i.quantity, 0))

  function ensureEditable() {
    if (loading.value || pendingOrder.value) throw new PdvCartError('busy')
  }

  function rememberStock(items: CatalogStockSnapshot[]) {
    for (const item of items) stockSnapshots.value[item.id] = { id: item.id, current_stock: item.current_stock,
      stock_loja: item.stock_loja, stock_deposito: item.stock_deposito, is_active: item.is_active,
      reserved_loja: item.reserved_loja, reserved_deposito: item.reserved_deposito }
  }

  function forgetStock() { stockSnapshots.value = {} }

  function reservedStock(itemId: string, location: string, excludeId?: string) {
    return cart.value.filter(line => !line.is_avulso && line.item_id === itemId && line.location === location && line.id !== excludeId)
      .reduce((sum, line) => sum + line.quantity, 0)
  }

  function availableStock(itemId: string, location: string, excludeId?: string): number | null {
    try { return stockAt(stockSnapshots.value[itemId], location) + ownReservation(itemId, location) - reservedStock(itemId, location, excludeId) }
    catch { return null }
  }

  function canSellWithoutStock(itemId: string, location: string): boolean {
    if (auth.workingLocally || mode.value === 'quote') return true
    if (mode.value === 'reserved') return false
    try {
      stockAt(stockSnapshots.value[itemId], location)
      return (stockSnapshots.value[itemId][location === 'loja' ? 'reserved_loja' : 'reserved_deposito'] ?? 0) === 0
    } catch { return false }
  }

  function hasNegativeBalance(itemId: string): boolean {
    const snapshot = stockSnapshots.value[itemId]
    return !!snapshot && ((snapshot.stock_loja ?? 0) < 0 || (snapshot.stock_deposito ?? 0) < 0)
  }

  function validateLine(item: Omit<CartItem, 'id'>, excludeId?: string) {
    validateQuantity(item.quantity, !item.is_avulso)
    validateLocation(item.location)
    if (item.is_avulso) return
    if (!item.item_id) throw new PdvCartError('missingProduct')
    if (auth.workingLocally || mode.value === 'quote') return
    const available = stockAt(stockSnapshots.value[item.item_id], item.location) + ownReservation(item.item_id, item.location)
    const requested = reservedStock(item.item_id, item.location, excludeId) + item.quantity
    const needsException = requested > available || hasNegativeBalance(item.item_id)
    if (!Number.isFinite(requested) || (needsException &&
        !(allowNegativeStock.value && (requested <= available || canSellWithoutStock(item.item_id, item.location))))) {
      throw new PdvCartError('insufficientStock', { available, requested })
    }
  }

  function addItem(item: Omit<CartItem, 'id'>, snapshot?: CatalogStockSnapshot) {
    ensureEditable()
    if (snapshot) rememberStock([snapshot])
    validateLine(item)
    // Price variants share availability; only identical local/price lines merge.
    const existing = !item.is_avulso && item.item_id ? cart.value.find(c => !c.is_avulso &&
      c.item_id === item.item_id && c.unit_price_gs === item.unit_price_gs && c.location === item.location) : undefined
    if (existing) {
      validateQuantity(existing.quantity + item.quantity, true)
      existing.quantity += item.quantity
    } else cart.value.push({ ...item, id: crypto.randomUUID() })
  }

  function removeItem(id: string) {
    ensureEditable()
    const idx = cart.value.findIndex(i => i.id === id)
    if (idx !== -1) cart.value.splice(idx, 1)
    if (!cart.value.length) localReview.value = false
  }

  function updateItemQty(id: string, qty: number) {
    ensureEditable()
    const item = cart.value.find(i => i.id === id)
    if (!item) return
    validateLine({ ...item, quantity: qty }, id)
    item.quantity = qty
  }

  function updateItemPrice(id: string, price: number) {
    ensureEditable()
    const item = cart.value.find(i => i.id === id)
    if (item) item.unit_price_gs = Math.max(0, price)
  }

  function updateItemDiscount(id: string, discount: number) {
    ensureEditable()
    const item = cart.value.find(i => i.id === id)
    if (item) item.discount_gs = Math.max(0, discount)
  }

  // Update price in native currency and recalculate G$ equivalent
  function updateItemOriginalPrice(id: string, originalPrice: number, rateToGs: number) {
    ensureEditable()
    const item = cart.value.find(i => i.id === id)
    if (!item) return
    item.original_price = Math.max(0, originalPrice)
    item.unit_price_gs = Math.round(originalPrice * rateToGs)
  }

  function financialSignature() {
    return JSON.stringify([discountGs.value, cart.value.map(item =>
      [item.id, item.quantity, item.unit_price_gs, item.discount_gs, item.original_price, item.sale_currency])])
  }

  // Use only for an amount explicitly filled by "Total". The returned snapshot
  // lets the view undo the adjustment if the associated payment is removed.
  function roundCartTotalToPayment(payment: Pick<CartPayment, 'amount_original' | 'exchange_rate' | 'amount_gs'>, paidBeforeGs: number): CartRoundingSnapshot | null {
    ensureEditable()
    if (!Number.isFinite(paidBeforeGs) || paidBeforeGs < 0 || !cart.value.length) return null
    const delta = totalPaymentRoundingDelta(total.value - paidBeforeGs, payment.amount_original, payment.exchange_rate, payment.amount_gs)
    if (delta === null || delta === 0) return null
    const targetCents = Math.round((paidBeforeGs + payment.amount_gs) * 100)
    const totalWith = (item: CartItem, price: number, discount: number) =>
      moneyCents(subtotal.value) - lineMoneyCents(item.quantity, item.unit_price_gs, item.discount_gs)
        + lineMoneyCents(item.quantity, price, discount) - moneyCents(discountGs.value)
    const apply = (item: CartItem, price: number, discount: number): CartRoundingSnapshot => {
      const priorPrice = item.unit_price_gs, priorDiscount = item.discount_gs
      item.unit_price_gs = price
      item.discount_gs = discount
      return { itemId: item.id, priorPrice, priorDiscount, adjustedPrice: price,
        adjustedDiscount: discount, financialSignature: financialSignature() }
    }

    // A one-unit line can absorb any G$0.01 delta without changing quantity or stock.
    // Other quantities work only when their two-decimal unit price reaches the exact target.
    const lines = [...cart.value].reverse().sort((a, b) => Number(b.quantity === 1) - Number(a.quantity === 1))
    for (const item of lines) {
      const newPriceCents = Math.round((item.unit_price_gs + delta / item.quantity) * 100)
      for (const candidate of [newPriceCents, newPriceCents - 1, newPriceCents + 1]) {
        if (candidate < 0 || candidate > 999999999999999) continue
        const price = candidate / 100
        if (totalWith(item, price, item.discount_gs) === targetCents) {
          return apply(item, price, item.discount_gs)
        }
      }
    }
    // A line discount is already stored as an amount rather than a unit price.
    for (const item of lines) {
      const discount = Math.round((item.discount_gs - delta) * 100) / 100
      if (discount >= 0 && discount <= item.quantity * item.unit_price_gs && totalWith(item, item.unit_price_gs, discount) === targetCents) {
        return apply(item, item.unit_price_gs, discount)
      }
    }
    // With several units a unit-price cent can exceed the target. Keep that
    // residual in the existing line discount, so its NET value is exact.
    // This remains bounded by the currency-rounding check above, never a
    // blanket tolerance for an underpaid sale; the snapshot restores both.
    for (const item of lines) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) continue
      const price = Math.ceil((item.unit_price_gs + delta / item.quantity) * 100) / 100
      if (price < 0 || price > 9999999999999.99) continue
      const excess = totalWith(item, price, item.discount_gs) - targetCents
      const discount = (moneyCents(item.discount_gs) + excess) / 100
      if (discount >= 0 && discount <= item.quantity * price && totalWith(item, price, discount) === targetCents)
        return apply(item, price, discount)
    }
    return null
  }

  function undoCartTotalRounding(snapshot: CartRoundingSnapshot): boolean {
    ensureEditable()
    if (financialSignature() !== snapshot.financialSignature) return false
    const item = cart.value.find(line => line.id === snapshot.itemId)
    if (!item || item.unit_price_gs !== snapshot.adjustedPrice || item.discount_gs !== snapshot.adjustedDiscount) return false
    item.unit_price_gs = snapshot.priorPrice
    item.discount_gs = snapshot.priorDiscount
    return true
  }

  function addPayment(payment: Omit<CartPayment, 'id'>) {
    ensureEditable()
    payments.value.push({ ...payment, id: crypto.randomUUID() })
  }

  function removePayment(id: string) {
    ensureEditable()
    const idx = payments.value.findIndex(p => p.id === id)
    if (idx !== -1) payments.value.splice(idx, 1)
  }

  function clearCart() {
    ensureEditable()
    // Discarding a draft releases reservations, but does not change catalog stock.
    // An uncertain checkout may already have committed: its snapshot must expire.
    resetCart({ preserveStock: !checkoutUncertain.value })
  }

  function resetCart({ preserveStock = false } = {}) {
    checkoutUncertain.value = false
    localReview.value = false
    if (!preserveStock) stockSnapshots.value = {}
    cart.value = []
    payments.value = []
    discountGs.value = 0
    discountCurrency.value = 'PYG'
    allowNegativeStock.value = false
    clienteId.value = null
    clienteNome.value = null
    notas.value = ''
    order.value = null
    pendingOrder.value = null
    pendingSale.value = null
    checkoutRequestId.value = crypto.randomUUID()
    mode.value = 'sale'
    uiDraft.value = {}
  }

  function ownReservation(itemId: string, location: string) {
    return order.value?.commerce_status === 'reserved' ? order.value.items.filter(line => line.item_id === itemId && line.location === location).reduce((sum, line) => sum + line.quantity, 0) : 0
  }

  function loadOrder(value: ReservationDetail) {
    ensureEditable()
    resetCart()
    order.value = value
    mode.value = value.commerce_status === 'quote' ? 'quote' : 'reserved'
    clienteId.value = value.pdv_cliente_id
    clienteNome.value = value.cliente_nome
    notas.value = value.notas || ''
    discountGs.value = value.desconto_gs
    cart.value = value.items.map(line => ({
      id: line.id, item_id: line.item_id, item_name: line.item_name, item_sku: line.item_sku,
      item_size: line.item_size, item_color: line.item_color, item_category: line.item_category || null,
      quantity: line.quantity, unit_price_gs: line.unit_price_gs, discount_gs: line.discount_gs || 0,
      original_price_gs: line.unit_price_gs, original_price: line.unit_price_gs, sale_currency: 'PYG',
      image_data: null, has_image: line.has_image, updated_at: line.updated_at || undefined,
      is_avulso: !!line.is_avulso, location: line.location,
    }))
    for (const line of value.items) {
      if (!line.item_id || line.available_loja == null || line.available_deposito == null) continue
      rememberStock([{ id: line.item_id, stock_loja: line.available_loja, stock_deposito: line.available_deposito,
        current_stock: line.available_loja + line.available_deposito, is_active: true, reserved_loja: 0, reserved_deposito: 0 }])
    }
  }

  // Drafts are scoped to the signed-in operator and this browser tab by the
  // workspace store. Never restore a stock snapshot as current availability.
  function draft() {
    return { cart: cart.value.map(line => ({ ...line, image_data: null })), payments: payments.value,
      discountGs: discountGs.value, discountCurrency: discountCurrency.value, allowNegativeStock: allowNegativeStock.value,
      clienteId: clienteId.value, clienteNome: clienteNome.value, notas: notas.value, mode: mode.value,
      order: order.value, pendingOrder: pendingOrder.value, pendingSale: pendingSale.value,
      checkoutRequestId: checkoutRequestId.value, uiDraft: uiDraft.value, localReview: localReview.value,
      checkoutUncertain: checkoutUncertain.value || loading.value && !pendingOrder.value }
  }

  function restore(value: ReturnType<typeof draft>) {
    if (!Array.isArray(value?.cart) || !Array.isArray(value?.payments) || value.cart.length > 200) return
    resetCart()
    cart.value = value.cart
    payments.value = value.payments
    discountGs.value = value.discountGs || 0
    discountCurrency.value = value.discountCurrency || 'PYG'
    allowNegativeStock.value = !!value.allowNegativeStock
    clienteId.value = value.clienteId || null
    clienteNome.value = value.clienteNome || null
    notas.value = value.notas || ''
    mode.value = value.mode || 'sale'
    order.value = value.order || null
    pendingOrder.value = value.pendingOrder || null
    pendingSale.value = value.pendingSale || null
    checkoutRequestId.value = value.checkoutRequestId || crypto.randomUUID()
    uiDraft.value = value.uiDraft || {}
    checkoutUncertain.value = !!value.checkoutUncertain
    localReview.value = !!(auth.workingLocally || value.localReview) && !!cart.value.length && !pendingOrder.value && !checkoutUncertain.value
  }

  // A disconnected draft can be edited but never submitted or retried on its own.
  watch([() => auth.workingLocally, () => cart.value.length, loading, checkoutUncertain, pendingOrder], () => {
    if (auth.workingLocally && !loading.value && !checkoutUncertain.value && !pendingOrder.value && cart.value.length) {
      localReview.value = true
      allowNegativeStock.value = false
      forgetStock()
    }
  }, { flush: 'sync' })

  async function saveOrder(payload?: OrderComposition) {
    requireConnection()
    if (loading.value || checkoutUncertain.value) throw new PdvCartError('busy')
    const retry = !!pendingOrder.value
    if (!pendingOrder.value) {
      if (!payload) throw new PdvCartError('emptyCart')
      pendingOrder.value = payload
    }
    const generation = sessionGeneration
    loading.value = true
    try {
      const result = await orderReservations.compose(pendingOrder.value)
      if (generation === sessionGeneration) {
        loading.value = false
        pendingOrder.value = null
        if (result.sale) { resetCart(); lastSale.value = result.sale }
        else loadOrder(result.order)
      }
      return result
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status
      if (generation === sessionGeneration && ((status && status < 500) ||
          (!retry && (error as { code?: string })?.code === 'ERR_OFFLINE_READ_ONLY'))) pendingOrder.value = null
      throw error
    } finally { if (generation === sessionGeneration) loading.value = false }
  }

  function resetSessionState() {
    sessionGeneration++
    clientsRequest++
    resetCart()
    lastSale.value = null
    clients.value = []
    loading.value = false
  }

  function financialContext() {
    const user = auth.user, token = auth.token
    if (!user || !token) return null
    return { token, userId: user.id, profile: user.access_profile || 'standard',
      signature: JSON.stringify([token, user.id, user.sales_scope, user.vendedor_id,
        user.sales_seller, user.access_profile || 'standard', user.role, user.ativo, user.must_change_password]) }
  }
  // A network outage preserves the same operator’s open draft.
  // Keep the draft and an in-flight checkout's outcome only in this store's
  // memory. A verified /me with different scope, logout or a new token still
  // destroys it synchronously; the offline viewer never grants write access.
  let draftContext = financialContext()
  watch([() => auth.user?.id, () => auth.token, () => auth.user?.sales_scope,
         () => auth.user?.vendedor_id, () => auth.user?.sales_seller,
         () => auth.user?.access_profile, () => auth.user?.role, () => auth.user?.ativo,
         () => auth.user?.must_change_password, () => auth.status,
         () => auth.offlineViewer?.id, () => auth.offlineViewer?.profile], () => {
    const next = financialContext()
    if (next) {
      if (next.signature !== draftContext?.signature) resetSessionState()
      draftContext = next
      return
    }
    if (auth.status === 'offline' && draftContext && auth.token === draftContext.token &&
        auth.offlineViewer?.id === draftContext.userId && auth.offlineViewer.profile === draftContext.profile) return
    resetSessionState()
    draftContext = null
  }, { flush: 'sync' })

  async function completeSale(vendedorId?: string, usdRateGs?: number): Promise<PdvSaleResponse> {
    requireConnection()
    ensureEditable()
    if (checkoutUncertain.value) throw new PdvCartError('uncertain')
    if (!cart.value.length) throw new PdvCartError('emptyCart')
    const retry = !!pendingSale.value
    if (!retry) for (const item of cart.value) validateLine(item, item.id)
    const generation = sessionGeneration
    loading.value = true
    try {
      const body: PdvSaleCreate = pendingSale.value || {
        request_id: checkoutRequestId.value,
        print_receipt: true,
        allow_negative_stock: allowNegativeStock.value,
        usd_rate_gs: usdRateGs,
        vendedor_id: vendedorId || undefined,
        cliente_id: clienteId.value || undefined,
        cliente_nome: clienteNome.value || undefined,
        items: cart.value.map(i => ({
          item_id: i.item_id || undefined,
          item_name: i.item_name,
          item_sku: i.item_sku || undefined,
          item_category: i.item_category || undefined,
          item_size: i.item_size || undefined,
          item_color: i.item_color || undefined,
          quantity: i.quantity,
          unit_price_gs: i.unit_price_gs,
          original_price_gs: i.original_price_gs || undefined,
          discount_gs: i.discount_gs,
          is_avulso: i.is_avulso,
          location: i.location,
        })),
        desconto_gs: discountGs.value,
        payments: payments.value.map(p => ({
          method: p.method,
          currency: p.currency,
          amount_original: p.amount_original,
          exchange_rate: p.exchange_rate,
          amount_gs: p.amount_gs,
          card_fee_gs: p.card_fee_gs || 0, card_fee_percent: p.card_fee_percent || 0,
          cambista_id: p.cambista_id || undefined,
          reference: p.reference || undefined,
        })),
        notas: notas.value || undefined,
      }
      pendingSale.value = body
      const sale = await pdvAPI.createSale(body)
      if (generation === sessionGeneration) {
        lastSale.value = sale
        resetCart()
      }
      // A committed sale remains successful, even if its original view closed.
      // Only the stale UI mutation is suppressed.
      return sale
    } catch (error) {
      const status = (error as { response?: { status?: number } })?.response?.status
      const blockedBeforeSend = (error as { code?: string })?.code === 'ERR_OFFLINE_READ_ONLY'
      if (generation === sessionGeneration && (retry || !blockedBeforeSend) && (!status || status >= 500)) checkoutUncertain.value = true
      else if (generation === sessionGeneration) pendingSale.value = null
      throw error
    } finally {
      if (generation === sessionGeneration) loading.value = false
    }
  }

  async function retrySale() {
    requireConnection()
    if (!checkoutUncertain.value || !pendingSale.value || loading.value) throw new PdvCartError('uncertain')
    checkoutUncertain.value = false
    return completeSale()
  }

  async function loadClients(search?: string) {
    const generation = sessionGeneration, request = ++clientsRequest
    const result = await pdvAPI.getClients({ search, tipo: 'atacadista' })
    if (generation === sessionGeneration && request === clientsRequest) clients.value = result
  }

  return {
    mode, order, pendingOrder, pendingSale, checkoutRequestId, uiDraft, loadOrder, draft, restore, saveOrder, retrySale, localReview, reviewDraft,
    cart, payments, discountGs, discountCurrency, allowNegativeStock, clienteId, clienteNome, notas,
    loading, checkoutUncertain, lastSale, clients,
    subtotal, total, totalPaid, troco, remaining, cartCount,
    forgetStock, rememberStock, availableStock, canSellWithoutStock, hasNegativeBalance, addItem, removeItem, updateItemQty, updateItemPrice, updateItemDiscount, updateItemOriginalPrice,
    roundCartTotalToPayment, undoCartTotalRounding, addPayment, removePayment, clearCart, completeSale, loadClients,
  }
})

export const usePdvStore = createPdvStore('pdv')
export type PdvStore = ReturnType<typeof usePdvStore>
