/** Provisional device search; the server still owns filters, identity and balances. */
import type { InventoryItem } from './api'
import { taxonomyKey, canonicalSize } from './inventoryTaxonomy'
import { colorKey } from './inventoryColors'
export type CatalogRow = Pick<
  InventoryItem,
  | 'id'
  | 'name'
  | 'inventory_code'
  | 'sku_internal'
  | 'barcode'
  | 'brand'
  | 'category'
  | 'size'
  | 'color'
  | 'group_key'
  | 'location'
  | 'sale_price'
  | 'sale_currency'
  | 'is_active'
  | 'has_image'
  | 'created_at'
  | 'updated_at'
  | 'description'
> & { snapshot_at?: string; stock_confirmed?: boolean; stock_loja?: number | null; stock_deposito?: number | null; current_stock?: number | null }
export type CatalogFilters = Record<string, string | boolean | undefined>
const compact = (value: string) => value.replace(/[-_./\s]/g, '')
const key = (value: string) =>
  taxonomyKey(value)
    .replace(/\b(?:t-?shirts?|t shirts?|tsirt|tshrit|camsetas?|camisetas?)\b/g, 'camiseta')
    .replace(/\bcalsas?\b/g, 'calca')
export function oneLetterTypo(a: string, b: string) {
  if (a.length !== b.length) return false
  let count = 0
  for (let i = 0; i < a.length; i++)
    if (a[i] !== b[i]) {
      // A mistyped model letter is a suggestion. Numbers are never substituted.
      if (/\d/.test(a[i] + b[i])) return false
      if (++count > 1) return false
    }
  return count === 1
}
export function nearWord(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1 || a.length < 4) return false
  if (a.length === b.length)
    return (
      oneLetterTypo(a, b) ||
      [...a].some((_, i) => a.slice(0, i) + a[i + 1] + a[i] + a.slice(i + 2) === b)
    )
  const [short, long] = a.length < b.length ? [a, b] : [b, a]
  return [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short)
}
export function searchable(row: CatalogRow) {
  const text = key(
    [
      row.name,
      row.description,
      row.inventory_code,
      row.sku_internal,
      row.barcode,
      row.brand,
      row.category,
      row.color,
      row.group_key,
    ]
      .filter(Boolean)
      .join(' '),
  )
  return { row, text, words: text.split(/[^a-z0-9]+/).filter(Boolean), compact: compact(text) }
}
export type Searchable = ReturnType<typeof searchable>
const internalQr = /^INV-[A-Z0-9]{6}$/i
export type CatalogSearchIndex = {
  entries: Searchable[]
  byCode: ReadonlyMap<string, Searchable | Searchable[]>
}

/** One in-memory lookup per generation. Only duplicate codes need a bucket. */
export function buildCatalogIndex(rows: CatalogRow[]): CatalogSearchIndex {
  const byCode = new Map<string, Searchable | Searchable[]>()
  const entries = rows.map(row => {
    const entry = searchable(row)
    if (row.inventory_code && internalQr.test(row.inventory_code)) {
      const code = row.inventory_code.toUpperCase()
      const previous = byCode.get(code)
      if (!previous) byCode.set(code, entry)
      else if (Array.isArray(previous)) previous.push(entry)
      else byCode.set(code, [previous, entry])
    }
    return entry
  })
  return { entries, byCode }
}

function candidates(index: CatalogSearchIndex | Searchable[], code: string) {
  if (Array.isArray(index)) return index
  if (!code) return index.entries
  const hit = index.byCode.get(code)
  return hit ? (Array.isArray(hit) ? hit : [hit]) : []
}

export function searchCatalog(
  index: CatalogSearchIndex | Searchable[],
  query: string,
  filters: CatalogFilters = {},
  limit = 50,
) {
  // Do not guess filters which require fresh quantities or receiving-lot membership.
  if (
    filters.receiving_lot_id ||
    filters.location_stock ||
    (filters.status && !['active', 'inactive'].includes(String(filters.status)))
  )
    return []
  const trimmed = query.trim()
  const exactQr = internalQr.test(trimmed) ? trimmed.toUpperCase() : ''
  const terms = exactQr ? [] : key(trimmed)
      .replace(/\b([a-z]{1,3})[\s-]+(\d{2,})\b/g, '$1$2')
      .split(/\s+/)
      .filter(Boolean)
  const matches: { entry: Searchable; rank: number }[] = []
  for (const entry of candidates(index, exactQr)) {
    const r = entry.row
    if (
      (filters.status === 'active' && !r.is_active) ||
      (filters.status === 'inactive' && r.is_active)
    )
      continue
    if (filters.ungrouped_only && r.group_key) continue
    if (
      filters.category === '__uncategorized__'
        ? !!r.category?.trim()
        : filters.category && key(r.category || '') !== key(String(filters.category)) &&
          !key(r.category || '').startsWith(key(String(filters.category)) + ' > ')
    )
      continue
    if (filters.brand && key(r.brand || '') !== key(String(filters.brand))) continue
    if (filters.color && colorKey(r.color || '') !== colorKey(String(filters.color))) continue
    if (filters.size && canonicalSize(r.size || '') !== canonicalSize(String(filters.size)))
      continue
    if (filters.location && !key(r.location || '').includes(key(String(filters.location)))) continue
    let rank = 0
    if (exactQr) {
      if (r.inventory_code?.toUpperCase() !== exactQr) continue
      rank = -10
    } else {
      let found = true
      for (const term of terms) {
        if (/^(p|s|m|g|l|gg|xl|xxl|2xl)$/i.test(term)) {
          if (canonicalSize(r.size || '') !== canonicalSize(term)) {
            found = false
            break
          }
        } else if (entry.text.includes(term) || entry.compact.includes(compact(term))) continue
        else if (/\d/.test(term)) {
          if (
            term.length < 5 ||
            !/[a-z]/.test(term) ||
            !entry.words.some((word) => oneLetterTypo(term, word))
          ) {
            found = false
            break
          }
          rank += 3
        } else if (entry.words.some((word) => nearWord(term, word))) rank += 2
        else {
          found = false
          break
        }
      }
      if (!found) continue
      if (
        [r.inventory_code, r.sku_internal, r.barcode].some(
          (value) => value?.toLowerCase() === query.trim().toLowerCase(),
        )
      )
        rank = -10
    }
    matches.push({ entry, rank })
  }
  const dateSort = filters.sort_by === 'created_at' || filters.sort_by === 'updated_at'
    ? filters.sort_by : !query && filters.sort_by === undefined ? 'created_at' : null
  matches.sort(
    (a, b) =>
      (dateSort ? String(b.entry.row[dateSort] || '').localeCompare(String(a.entry.row[dateSort] || ''))
        : a.rank - b.rank || a.entry.row.name.localeCompare(b.entry.row.name) ||
          String(a.entry.row.color || '').localeCompare(String(b.entry.row.color || '')) ||
          String(a.entry.row.size || '').localeCompare(String(b.entry.row.size || ''))) ||
      (dateSort ? b.entry.row.id.localeCompare(a.entry.row.id) : a.entry.row.id.localeCompare(b.entry.row.id)),
  )
  return matches.slice(0, limit).map(({ entry }) => entry.row)
}
export function cachedItem(row: CatalogRow): InventoryItem {
  const saved = row.stock_confirmed === true && !!row.snapshot_at && Number.isFinite(Date.parse(row.snapshot_at)) &&
    Number.isInteger(row.stock_loja) && Number.isInteger(row.stock_deposito) &&
    row.current_stock === row.stock_loja! + row.stock_deposito!
      ? { loja: row.stock_loja!, deposito: row.stock_deposito!, at: row.snapshot_at } : undefined
  return {
    ...row,
    unit: 'un',
    currency: row.sale_currency,
    cost_currency: '',
    cost_price: 0,
    min_stock: 0,
    max_stock: 0,
    current_stock: null,
    stock_loja: null,
    stock_deposito: null,
    reserved_loja: 0,
    reserved_deposito: 0,
    available_loja: null,
    available_deposito: null,
    available_stock: null,
    catalog_saved_stock: saved,
    image_data: null,
    alert_level: 'unknown',
    catalog_cached: true,
  }
}
