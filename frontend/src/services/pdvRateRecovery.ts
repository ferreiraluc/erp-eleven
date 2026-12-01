/** New payment drafts only. Recorded payments keep their negotiated snapshots. */
export function recoverPaymentRate(draft: number | null, systemRate: number): number | null {
  // Without a valid current reference, never invent a rate or enable collection.
  if (!Number.isFinite(systemRate) || systemRate <= 0 || systemRate > 999999999) return null
  // Allow normal negotiations; a large deviation usually means a missing digit
  // or a stale draft. Restore on blur/action, never while the operator is typing.
  if (draft === null || !Number.isFinite(draft) || draft < systemRate * .8 || draft > systemRate * 1.2 || draft > 999999999) return systemRate
  return draft
}
