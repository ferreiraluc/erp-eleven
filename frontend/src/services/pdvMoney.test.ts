import { describe, expect, it } from 'vitest'
import { lineMoneyCents, moneyCents, sumMoney } from './pdvPayments'

describe('PDV decimal ledger parity', () => {
  it.each([[10.075, 1008], [1.005, 101], [-1.005, -101], [1e-7, 0], [1e12, 100000000000000]])(
    'rounds %s with the server half-up rule', (value, cents) => expect(moneyCents(value)).toBe(cents),
  )
  it('rounds after multiplying decimal quantity and price, then subtracting discount', () => {
    // Expected values from Decimal ROUND_HALF_UP, including fractional avulsos.
    expect(lineMoneyCents(3, 3.025)).toBe(908)
    expect(lineMoneyCents(.5, 20.15)).toBe(1008)
    expect(lineMoneyCents(3, 3.025, .01)).toBe(907)
    expect(lineMoneyCents(100, .10075)).toBe(1008)
    expect(lineMoneyCents(283.34, 1176.470588)).toBe(33334118)
  })
  it('sums rounded lines without a binary remainder and propagates invalid drafts', () => {
    expect(sumMoney([10076.47, 10076.47])).toBe(20152.94)
    expect(moneyCents(NaN)).toBeNaN()
    expect(lineMoneyCents(1, Infinity)).toBeNaN()
  })
})
