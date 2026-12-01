import { expect, it } from 'vitest'
import { recoverPaymentRate } from './pdvRateRecovery'

it.each([null, 0, -1, NaN, Infinity, 625, 62500, 62.5, 4000, 8000])('restores unsafe draft %s to the current system reference', draft => {
  expect(recoverPaymentRate(draft, 6250)).toBe(6250)
})
it.each([5000, 6000, 6250, 6500, 7500])('preserves negotiated rate %s within twenty percent', draft => {
  expect(recoverPaymentRate(draft, 6250)).toBe(draft)
})
it('handles fractional currency rates and refuses an absent system reference', () => {
  expect(recoverPaymentRate(1234.567891, 1250)).toBe(1234.567891)
  expect(recoverPaymentRate(125, 1250)).toBe(1250)
  for (const rate of [0, -1, Infinity, NaN, 1e10]) expect(recoverPaymentRate(6250, rate)).toBeNull()
})
