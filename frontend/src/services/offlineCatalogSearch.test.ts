import { expect, it } from 'vitest'
import { offlineIndex, offlineSearch, offlineFacets, normalizeOfflineItem, validOfflineThumbnail, type OfflineCatalogItem } from './offlineCatalogSearch'

const item = (i: number, changes: Partial<OfflineCatalogItem> = {}): OfflineCatalogItem => ({
  id: String(i), name: `Camiseta modelo ${i}`, sku_internal: `SKU-${i}`, inventory_code: `INV-${String(i).padStart(6, '0')}`,
  sale_price: 80, sale_currency: 'USD', is_active: true, created_at: '2026-11-01', updated_at: '2026-11-01',
  unit: 'un', min_stock: 1, max_stock: 10, current_stock: 5, stock_loja: 2, stock_deposito: 3,
  reserved_loja: 1, reserved_deposito: 0, available_loja: 1, available_deposito: 3, available_stock: 4,
  stock_confirmed: true, snapshot_at: '2026-11-01T12:00:00Z', ...changes,
})
it('paginates all 50,000 synthetic products and resolves an exact identity beyond the first page', () => {
  const index = offlineIndex(Array.from({ length: 50000 }, (_, i) => item(i)))
  const first = offlineSearch(index, '', {}, 50, 0), next = offlineSearch(index, '', {}, 50, 50)
  expect(first.total).toBe(50000); expect(first.items).toHaveLength(50); expect(next.items).toHaveLength(50)
  expect(new Set([...first.items, ...next.items].map(row => row.id)).size).toBe(100)
  expect(offlineSearch(index, 'INV-049999', {}).items[0]?.id).toBe('49999')
})
it('keeps QR pages, review and local availability filters scoped to the saved generation', () => {
  const code = 'INV-ABC234'
  const available = item(1, { inventory_code: code })
  const unknown = item(2, { inventory_code: code, stock_confirmed: false, available_stock: null })
  const held = item(3, { inventory_code: code, available_loja: 0, reserved_loja: 2 })
  const index = offlineIndex([available, unknown, held])
  expect(offlineSearch(index, ' inv-abc234 ', {}, 1, 1)).toEqual({ items: [unknown], total: 3 })
  expect(offlineSearch(index, code, { location_stock: 'loja' })).toEqual({ items: [available], total: 1 })
  expect(offlineSearch(index, code, { status: 'review' })).toEqual({ items: [unknown], total: 1 })
  expect(offlineSearch(index, code, { receiving_lot_id: 'lot' })).toEqual({ items: [], total: 0 })
  expect(offlineSearch(offlineIndex([item(4)]), code, {})).toEqual({ items: [], total: 0 })
})
it('keeps physical/reserved/available quantities distinct and never treats unknown stock as zero', () => {
  const known = item(1, { brand: 'Boss', category: 'Roupas' }), unknown = item(2, { stock_confirmed: false, available_stock: null, stock_loja: null })
  const out = item(3, { current_stock: -1, stock_loja: -1, available_stock: -1, available_loja: -1 })
  const index = offlineIndex([known, unknown, out])
  expect(offlineSearch(index, '', { status: 'out' }).items.map(row => row.id)).toEqual(['3'])
  expect(offlineSearch(index, '', { status: 'review' }).items.map(row => row.id)).toEqual(['2'])
  expect(offlineSearch(index, '', { location_stock: 'loja' }).items.map(row => row.id)).toEqual(['1'])
  expect(offlineSearch(index, '', { receiving_lot_id: 'unavailable' }).items).toEqual([])
  expect(offlineFacets([known, unknown])).toMatchObject({ brands: ['Boss'], categories: ['Roupas'] })
})
it('preserves the stock screen filters across an outage', () => {
  const index = offlineIndex([item(1, { min_stock: 6, available_stock: 0 }), item(2, { max_stock: 3 }),
    item(3, { stock_confirmed: false }), item(4, { current_stock: 0 }), item(5, { current_stock: 0, is_active: false })])
  for (const [i, status] of ['low_stock', 'overstocked', 'unknown_stock', 'out_of_stock'].entries()) {
    expect(offlineSearch(index, '', { status }).items.map(row => row.id)).toEqual([String(i + 1)])
  }
})
it('accepts only bounded JPEG preview data, never arbitrary URLs, SVG or full originals', () => {
  expect(validOfflineThumbnail('data:image/jpeg;base64,/9j/AA==')).toBe(true)
  for (const value of ['https://example.com/photo.jpg', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,/9j/AA==', 'data:image/jpeg;base64,/9j/' + 'A'.repeat(48 * 1024)]) expect(validOfflineThumbnail(value)).toBe(false)
})
it('normalizes legacy dates and removes unexpected fields before a generation can be indexed', () => {
  const legacy = normalizeOfflineItem({ ...item(1), created_at: null, updated_at: null, brand: null, cost_price: 999, image_data: 'private', sale_price: null })
  expect(legacy.created_at).toBe(''); expect(legacy.updated_at).toBe(''); expect(legacy.sale_price).toBeNull()
  expect(legacy).not.toHaveProperty('cost_price'); expect(legacy).not.toHaveProperty('image_data')
  expect(offlineSearch(offlineIndex([legacy]), '', {}).items).toHaveLength(1)
  expect(() => normalizeOfflineItem({ ...item(1), snapshot_at: 'invalid' })).toThrow()
})
