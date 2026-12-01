import { uiText } from '@/i18n/uiText'

// Work from the same decimal representation sent in JSON, including exponent
// notation. Multiplying binary floats first can turn 3 × 3.025 into 9.074999…
function decimal(value: number): { units: bigint; scale: number } {
  const [coefficient, exponent = '0'] = String(value).toLowerCase().split('e')
  const scale = (coefficient.split('.')[1]?.length || 0) - Number(exponent)
  const units = BigInt(coefficient.replace('.', ''))
  return scale < 0 ? { units: units * 10n ** BigInt(-scale), scale: 0 } : { units, scale }
}
function roundedCents(units: bigint, scale: number): number {
  if (scale <= 2) return Number(units * 10n ** BigInt(2 - scale))
  const divisor = 10n ** BigInt(scale - 2), absolute = units < 0n ? -units : units
  // Decimal ROUND_HALF_UP, as used by the backend for each line.
  return Number((absolute + divisor / 2n) / divisor) * (units < 0n ? -1 : 1)
}
export function moneyCents(value: number): number {
  if (!Number.isFinite(value)) return NaN
  const { units, scale } = decimal(value)
  return roundedCents(units, scale)
}
export function lineMoneyCents(quantity: number, price: number, discount = 0): number {
  if (![quantity, price, discount].every(Number.isFinite)) return NaN
  const q = decimal(quantity), p = decimal(price), d = decimal(discount)
  const scale = Math.max(q.scale + p.scale, d.scale)
  return roundedCents(q.units * p.units * 10n ** BigInt(scale - q.scale - p.scale)
    - d.units * 10n ** BigInt(scale - d.scale), scale)
}
export function sumMoney(values: number[]): number {
  return values.reduce((sum, value) => sum + moneyCents(value), 0) / 100
}

export type PaymentCurrency = 'GS' | 'USD' | 'BRL' | 'EUR' | 'USDT'
export const paymentMethods = [
  { value: 'cash_usd', label: 'Dinheiro U$', currency: 'USD' },
  { value: 'cash_brl', label: 'Dinheiro R$', currency: 'BRL' },
  { value: 'cash_gs', label: 'Dinheiro G$', currency: 'GS' },
  { value: 'cash_eur', label: 'Dinheiro EUR', currency: 'EUR' },
  { value: 'card_credit_py', label: 'Cartão Crédito PY', currency: 'GS' },
  { value: 'card_debit_py', label: 'Cartão Débito PY', currency: 'GS' },
  { value: 'qr_py', label: 'QR Máquina PY Débito', currency: 'GS' },
  { value: 'pix_personal', label: 'PIX (pessoal)', currency: 'BRL' },
  { value: 'pix_thais', label: 'PIX (Thais)', currency: 'BRL' },
  { value: 'maquina_thais', label: 'MaquinaThais', currency: 'BRL' },
  { value: 'transfer_py', label: 'TransferenciaPY', currency: 'GS' },
  { value: 'usdt', label: 'USDT', currency: 'USDT' },
  { value: 'mercadopago', label: 'MercadoPago (link)', currency: 'BRL' },
  { value: 'fiado', label: 'Anotar (fiado)', currency: 'GS' },
] as const

// Historical labels remain readable; these methods are not offered for new payments.
const legacyLabels: Record<string, string> = {
  card: 'Cartão (antigo)', pix: 'PIX (antigo)', transfer_br: 'Transf. Brasil',
  pix_cambista: 'PIX Cambista', tigo_money: 'Tigo Money',
}
export const allPaymentFilters = [...paymentMethods.map(m => m.value), ...Object.keys(legacyLabels)]
export function paymentLabel(method: string) {
  return uiText(paymentMethods.find(m => m.value === method)?.label || legacyLabels[method] || method)
}
export function isCardPayment(method: string) {
  return method === 'card_credit_py' || method === 'card_debit_py'
}
/** Whole-guarani charge that leaves the requested merchandise amount after 6%. */
export function cardCharge(netGs: number, applyFee = true) {
  return applyFee ? Math.ceil(Math.round(netGs * 100) / 94) : Math.round(netGs * 100) / 100
}
export function cardPaymentAmounts(grossGs: number, remainingGs?: number, applyFee = true) {
  if (!applyFee) return { amount_gs: Math.round(grossGs * 100) / 100, card_fee_gs: 0, card_fee_percent: 0 }
  let net = Math.round(grossGs * 94) / 100
  // The Total button's rounding must not change a product's price or create change.
  if (remainingGs !== undefined && remainingGs > 0 && cardCharge(remainingGs) === grossGs)
    net = Math.round(remainingGs * 100) / 100
  return { amount_gs: net, card_fee_gs: Math.round((grossGs - net) * 100) / 100, card_fee_percent: 6 }
}

/** Set the accumulated discount so already-added payments settle the goods only. */
export function discountToCoverShortfall(subtotalGs: number, discountGs: number, paidGs: number): number | null {
  if (![subtotalGs, discountGs, paidGs].every(Number.isFinite) || subtotalGs <= 0 || discountGs < 0 || paidGs <= 0) return null
  const subtotal = Math.round(subtotalGs * 100), discount = Math.round(discountGs * 100), paid = Math.round(paidGs * 100)
  if (subtotal - discount <= paid || paid > subtotal) return null
  return (subtotal - paid) / 100
}
export function paymentCurrency(method: string): PaymentCurrency | undefined {
  return paymentMethods.find(m => m.value === method)?.currency
}
export function paymentSymbol(currency: string) {
  return ({ GS: 'G$', PYG: 'G$', USD: 'U$', BRL: 'R$', EUR: 'EUR', USDT: 'USDT' } as Record<string, string>)[currency] || currency
}
export function paymentRate(currency: string, rates: Record<string, number>): number {
  if (currency === 'GS' || currency === 'PYG') return 1
  const usd = rates['G$']
  const divisor = currency === 'BRL' ? rates['R$'] : currency === 'EUR' ? rates.EUR : 1
  const rate = usd / divisor
  return Number.isFinite(rate) && rate > 0 ? Math.round(rate * 1e6) / 1e6 : 0
}
export function validPaymentAmount(amount: number, rate: number) {
  return Number.isFinite(amount) && amount > 0 && Number.isFinite(rate) && rate > 0 &&
    Math.abs(amount * 100 - Math.round(amount * 100)) < .0001 &&
    rate <= 999999999 && amount <= 9999999999999.99 && amount * rate <= 9999999999999.99
}

/** A "Total" amount can differ from the remaining G$ by at most half a cent of its currency. */
export function totalPaymentRoundingDelta(remainingGs: number, amountOriginal: number, rate: number, amountGs: number): number | null {
  if (!Number.isFinite(remainingGs) || remainingGs <= 0 || !validPaymentAmount(amountOriginal, rate) || !Number.isFinite(amountGs)) return null
  const converted = lineMoneyCents(amountOriginal, rate) / 100
  if (Math.abs(converted - amountGs) > .000001) return null
  const delta = (Math.round(amountGs * 100) - Math.round(remainingGs * 100)) / 100
  // Conversion is itself rounded to a G$ cent by the ledger.
  return Math.abs(delta) <= rate * .005 + .005 + .000001 ? delta : null
}
