import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => { vi.unstubAllGlobals() })

it('restores QR and text pages from the same saved generation and releases both on close', async () => {
  const products = Array.from({ length: 4 }, (_, i) => ({
    row: { id: String(i), name: 'Camiseta ' + i, inventory_code: 'INV-ABC234', is_active: i !== 0 },
  }))
  function request(result: unknown) {
    const pending = { result, onsuccess: () => {} }
    queueMicrotask(() => pending.onsuccess())
    return pending
  }
  const store = {
    get: () => request({ generation: 'saved' }),
    index: () => ({ getAll: (batch: string) => request(batch === 'saved' ? products : []) }),
  }
  const db = { transaction: () => ({ objectStore: () => store }), close: vi.fn() }
  const worker = { postMessage: vi.fn(), onmessage: vi.fn() }
  vi.stubGlobal('indexedDB', { open: () => request(db) })
  vi.stubGlobal('self', worker)
  await import('./catalogIndex.worker')
  async function rpc(type: string, data = {}) {
    worker.postMessage.mockClear()
    await worker.onmessage(new MessageEvent('message', { data: { id: 1, type, data } }))
    return worker.postMessage.mock.calls[0][0].result
  }
  await rpc('init', { scope: 'test' })
  const page = { filters: { status: 'active' }, limit: 1, offset: 1 }
  for (const query of ['INV-ABC234', 'camiseta']) {
    expect(await rpc('search', { ...page, query })).toEqual([products[2].row])
    expect(await rpc('search', { ...page, query, offset: 3 })).toEqual([])
  }
  await rpc('close')
  expect(db.close).toHaveBeenCalledOnce()
  for (const query of ['INV-ABC234', 'camiseta']) {
    expect(await rpc('search', { ...page, query })).toEqual([])
  }
})
