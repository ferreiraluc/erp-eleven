import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { createI18n } from 'vue-i18n'
import ProductStudioView from './ProductStudioView.vue'
const mocks = vi.hoisted(() => ({
  status: vi.fn(),
  prepare: vi.fn(),
  batches: vi.fn(),
  batch: vi.fn(),
  start: vi.fn(),
  cancel: vi.fn(),
  jobs: vi.fn(),
  image: vi.fn(),
  references: vi.fn(),
  review: vi.fn(),
  getItems: vi.fn(),
}))
vi.mock('@/services/productStudio', () => ({
  productStudio: mocks,
  studioError: () => 'Falha de teste',
}))
vi.mock('@/services/api', () => ({ inventoryAPI: mocks }))
vi.mock('@/components/ModuleHeader.vue', async () => {
  const { defineComponent } = await import('vue')
  return { default: defineComponent({ template: '<header><slot /></header>' }) }
})
let app: App, root: HTMLDivElement
const flush = async () => {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
const button = (text: string, parent: ParentNode = document) =>
  Array.from(parent.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.trim().startsWith(text),
  )!
const job = {
  id: 'job',
  item_id: 'item-1',
  status: 'review',
  style: 'hanger',
  source_version: 'a'.repeat(64),
  product: { name: 'Camisa azul', color: 'Azul', inventory_code: 'INV-TEST' },
  reference_count: 2,
  estimated_usd: 2,
  actual_usd: 0.13,
  error_code: null,
  byte_size: 100,
  thumbnail: 'data:image/jpeg;base64,thumb',
}
const batch = {
  id: 'batch',
  status: 'draft',
  model: 'fixture',
  quality: 'high',
  styles: ['hanger', 'ghost'],
  budget_usd: 50,
  estimated_usd: 4,
  actual_usd: 0,
  unmeasured_calls: 0,
  jobs: [job],
}
beforeEach(async () => {
  vi.resetAllMocks()
  history.replaceState({}, '')
  mocks.status.mockResolvedValue({
    available: true,
    model: 'fixture',
    quality: 'high',
    remaining_products: 30,
  })
  mocks.batches.mockResolvedValue([])
  mocks.prepare.mockResolvedValue(batch)
  mocks.batch.mockResolvedValue(batch)
  mocks.start.mockResolvedValue({ ...batch, status: 'running' })
  mocks.review.mockResolvedValue({ ...job, status: 'approved' })
  mocks.jobs.mockResolvedValue({ total: 1, jobs: [job] })
  mocks.getItems.mockImplementation(async ({ page }) => ({
    total: 24,
    items: [
      {
        id: `item-${page}`,
        name: `Produto ${page}`,
        color: 'Azul',
        size: 'M',
        inventory_code: `INV-${page}`,
      },
    ],
  }))
  mocks.image.mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }))
  mocks.references.mockResolvedValue({ photos: ['data:image/jpeg;base64,original'], current: true })
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn(() => 'blob:studio')
      static revokeObjectURL = vi.fn()
    },
  )
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(ProductStudioView).use(
    createI18n({ legacy: false, locale: 'pt', messages: { pt: {} } }),
  )
  app.mount(root)
  await flush()
})
afterEach(() => {
  app.unmount()
  root.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
it('keeps selection across pages and requires a reviewed paid preview before starting', async () => {
  expect(mocks.prepare).not.toHaveBeenCalled()
  expect(mocks.start).not.toHaveBeenCalled()
  root.querySelector<HTMLInputElement>('.product-choices input')!.click()
  await flush()
  button('Próxima').click()
  await flush()
  root.querySelector<HTMLInputElement>('.product-choices input')!.click()
  await flush()
  button('Conferir lote selecionado').click()
  await flush()
  expect(mocks.prepare).toHaveBeenCalledWith(
    expect.objectContaining({
      item_ids: ['item-1', 'item-2'],
      styles: ['hanger', 'ghost'],
      budget_usd: 50,
    }),
  )
  expect(button('Iniciar lote').disabled).toBe(true)
  expect(mocks.start).not.toHaveBeenCalled()
  root.querySelector<HTMLInputElement>('.batch-panel input[type=checkbox]')!.click()
  await flush()
  button('Iniciar lote').click()
  await flush()
  expect(mocks.start).toHaveBeenCalledExactlyOnceWith('batch')
  expect(mocks.getItems).toHaveBeenCalledWith(
    expect.objectContaining({ page_size: 12, sort_by: 'created_at', include_images: false }),
    expect.any(AbortSignal),
  )
})
it('compares references and requires fidelity review before appending a secondary image', async () => {
  button('Revisar').click()
  await flush()
  button('Comparar e revisar').click()
  await flush()
  expect(document.querySelector('.review-comparison img')?.getAttribute('src')).toBe(
    'data:image/jpeg;base64,original',
  )
  expect(button('Adicionar como foto secundária').disabled).toBe(true)
  document.querySelector<HTMLInputElement>('.studio-review .check-line input')!.click()
  await flush()
  button('Adicionar como foto secundária').click()
  await flush()
  expect(mocks.review).toHaveBeenCalledExactlyOnceWith(job, 'approve')
  expect(root.textContent).toContain('A principal foi preservada')
  expect(button('Aplicar foto em produtos ou grade')).toBeTruthy()
})
it('does not approve against changed originals', async () => {
  mocks.references.mockResolvedValue({ photos: ['data:image/jpeg;base64,changed'], current: false })
  button('Revisar').click()
  await flush()
  button('Comparar e revisar').click()
  await flush()
  expect(button('Adicionar como foto secundária').disabled).toBe(true)
  expect(
    document.querySelector<HTMLInputElement>('.studio-review .check-line input')!.disabled,
  ).toBe(true)
  expect(mocks.review).not.toHaveBeenCalled()
})
