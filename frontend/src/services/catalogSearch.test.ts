import { expect, it } from 'vitest'
import { buildCatalogIndex, searchable, searchCatalog, cachedItem, type CatalogRow } from './catalogSearch'
const row = (id: string, name: string, extra: Partial<CatalogRow> = {}): CatalogRow => ({
  id,
  name,
  sku_internal: id,
  brand: 'Emporio Armani',
  size: 'L',
  color: 'Black',
  category: 'Camisetas',
  sale_price: 80,
  sale_currency: 'USD',
  is_active: true,
  created_at: '2026-10-28',
  updated_at: '2026-10-28',
  ...extra,
})
it('matches model-letter typos after literals, aliases, descriptions and brand typos', () => {
  const index = [
    row('a', 'Camiseta 1JRGZ', { description: 'Placa de metal' }),
    row('b', 'Camiseta 1HRGZ'),
    row('c', 'Calça DN0281', { category: 'Calças' }),
    row('d', 'Camiseta 2JRGZ'),
  ].map(searchable)
  expect(searchCatalog(index, '1HRGZ').map((r) => r.id)).toEqual(['b', 'a'])
  expect(searchCatalog(index, 'tsirt Emprio armani G').map((r) => r.id)).toEqual(['b', 'a', 'd'])
  expect(searchCatalog(index, 'placa').map((r) => r.id)).toEqual(['a'])
  expect(searchCatalog(index, 'DN0282')).toEqual([])
  expect(searchCatalog(index, 'calsa').map((r) => r.id)).toEqual(['c'])
  expect(searchCatalog(index, '1HRGZ', { color: 'Preto' })).toHaveLength(2)
  expect(searchCatalog(index, '1HRGZ', { status: 'low_stock' })).toEqual([])
})
it('keeps internal QR identity exact and cached quantities explicitly unknown', () => {
  const value = row('a', 'Camiseta', { inventory_code: 'INV-ABC234' })
  expect(searchCatalog([searchable(value)], 'INV-ABC235')).toEqual([])
  expect(searchCatalog([searchable(value)], 'INV-ABC234')).toHaveLength(1)
  expect(cachedItem(value)).toMatchObject({
    catalog_cached: true,
    current_stock: null,
    stock_loja: null,
    stock_deposito: null,
    image_data: null,
  })
})
it('uses the published QR lookup without inspecting unrelated rows or guessing by SKU', () => {
  const product = row('a', 'Camiseta', { inventory_code: 'INV-AB1234' })
  const unrelated = row('b', 'INV-ABC234', { sku_internal: 'INV-ABC234' })
  const index = buildCatalogIndex([unrelated, product])
  Object.defineProperty(unrelated, 'is_active', { get: () => { throw new Error('scanned unrelated row') } })
  expect(searchCatalog(index, ' inv-Ab1234 ', { status: 'active', size: 'G', color: 'Preto' })).toEqual([product])
  expect(searchCatalog(index, 'INV-ABC234', { status: 'active' })).toEqual([])
  expect(searchCatalog(index, 'INV-AB1234', { receiving_lot_id: 'lot' })).toEqual([])
  expect(searchCatalog(index, 'INV-AB1234', { location_stock: 'loja' })).toEqual([])
  expect(searchCatalog(index, 'INV-AB1234', { status: 'inactive' })).toEqual([])
})
it('keeps duplicate QR codes sorted and filtered and isolates successive generations', () => {
  const code = 'INV-ABC234'
  const rows = [
    row('a', 'Camiseta B', { inventory_code: code, group_key: 'group' }),
    row('b', 'Camiseta A', { inventory_code: code.toLowerCase(), created_at: '2026-10-01' }),
    row('c', 'Camiseta C', { inventory_code: code, is_active: false }),
  ]
  const index = buildCatalogIndex(rows), next = buildCatalogIndex([row('d', 'Outro', { inventory_code: code })])
  expect(searchCatalog(index, code)).toEqual([rows[1], rows[0], rows[2]])
  expect(searchCatalog(index, code, { status: 'active', sort_by: 'created_at' }, 1)).toEqual([rows[0]])
  expect(searchCatalog(index, code, { status: 'active', ungrouped_only: true })).toEqual([rows[1]])
  expect(searchCatalog(index, code, { brand: 'Outra' })).toEqual([])
  expect(searchCatalog(index, 'tsirt G')).toHaveLength(3)
  expect(searchCatalog(next, code).map(r => r.id)).toEqual(['d'])
  expect(searchCatalog(buildCatalogIndex([]), code)).toEqual([])
})
it('bounds UI results for a synthetic catalog of 50,000 products', () => {
  const index = Array.from({ length: 50000 }, (_, i) =>
    searchable(row(String(i), 'Camiseta modelo X' + String(i).padStart(6, '0'))),
  )
  expect(searchCatalog(index, 'camiseta')).toHaveLength(50)
  expect(searchCatalog(index, 'X049999').map((r) => r.id)).toEqual(['49999'])
})

it('keeps category descendants, partial locations and newest sorting aligned with the server', () => {
  const index = [row('a', 'Camiseta A', { category: 'Roupas > Camisetas', location: 'Arara 12', created_at: '2026-10-01' }),
    row('b', 'Camiseta B', { category: 'Roupas > Camisetas', location: 'Arara 12', created_at: '2026-11-01' }),
    row('c', 'Outro', { category: 'Roupas íntimas', location: 'Arara 12' })].map(searchable)
  expect(searchCatalog(index, 'camiseta', { category: 'Roupas', location: 'Arara', sort_by: 'created_at' }).map(r => r.id)).toEqual(['b', 'a'])
  expect(searchCatalog(index, '', { category: 'Roupas', sort_by: '' }).map(r => r.id)).toEqual(['a', 'b'])
})

it('exposes only timestamped consistent saved stock separately from live quantities', () => {
  const value = row('a', 'Camiseta', { stock_confirmed: true, stock_loja: 2, stock_deposito: 3, current_stock: 5, snapshot_at: '2026-11-30T18:00:00Z' })
  expect(cachedItem(value)).toMatchObject({ stock_loja: null, current_stock: null, catalog_saved_stock: { loja: 2, deposito: 3, at: value.snapshot_at } })
  expect(cachedItem({ ...value, current_stock: 10 }).catalog_saved_stock).toBeUndefined()
  expect(cachedItem({ ...value, snapshot_at: '' }).catalog_saved_stock).toBeUndefined()
})
