import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { createI18n } from 'vue-i18n'
import StudioPhotoApply from './StudioPhotoApply.vue'
import type { StudioJob } from '@/services/productStudio'
const mocks = vi.hoisted(() => ({
  photoTargets: vi.fn(),
  photoPreview: vi.fn(),
  applyPhoto: vi.fn(),
  getItems: vi.fn(),
}))
vi.mock('@/services/productStudio', () => ({
  productStudio: mocks,
  studioError: () => 'Dados mudaram',
}))
vi.mock('@/services/api', () => ({ inventoryAPI: mocks }))
vi.mock('@/components/ui/ErpSelect.vue', async () => {
  const { defineComponent } = await import('vue')
  return {
    default: defineComponent({
      props: ['modelValue', 'disabled'],
      emits: ['update:modelValue'],
      template:
        '<select :value="modelValue" :disabled="disabled" @change="$emit(\'update:modelValue\', $event.target.value)"><slot /></select>',
    }),
  }
})
const items = [
  {
    id: 'a',
    name: 'Camisa S',
    color: 'Azul',
    size: 'S',
    inventory_code: 'INV-A',
    same_color: true,
  },
  {
    id: 'b',
    name: 'Camisa M',
    color: 'Blue',
    size: 'M',
    inventory_code: 'INV-B',
    same_color: true,
  },
  {
    id: 'c',
    name: 'Camisa L',
    color: 'Preto',
    size: 'L',
    inventory_code: 'INV-C',
    same_color: false,
  },
]
let app: App, root: HTMLDivElement
const flush = async () => {
  for (let i = 0; i < 12; i++) {
    await Promise.resolve()
    await nextTick()
  }
}
const button = (text: string) =>
  Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
    b.textContent?.trim().startsWith(text),
  )!
beforeEach(async () => {
  vi.resetAllMocks()
  mocks.photoTargets.mockResolvedValue({ group_key: 'Modelo', total: 3, limit: 100, items })
  mocks.photoPreview.mockImplementation(async (_, ids, placement) => ({
    preview_token: 'signed',
    placement,
    ready_count: ids.length,
    skipped_count: 0,
    items: items
      .filter((i) => ids.includes(i.id))
      .map((i) => ({ ...i, status: 'ready', different_color: !i.same_color })),
  }))
  mocks.applyPhoto.mockResolvedValue({ applied_count: 3, skipped: [], already_applied: false })
  mocks.getItems.mockImplementation(async ({ page }) => ({
    total: 24,
    items: [
      {
        id: `page-${page}`,
        name: `Produto ${page}`,
        color: 'Azul',
        size: 'M',
        inventory_code: 'INV-TEST',
      },
    ],
  }))
  root = document.createElement('div')
  document.body.append(root)
  app = createApp(StudioPhotoApply, {
    job: { id: 'job', item_id: 'a', status: 'approved', product: { ...items[0], targets: items.slice(0, 2) } } as unknown as StudioJob,
  }).use(createI18n({ legacy: false, locale: 'pt', messages: { pt: {} } }))
  app.mount(root)
  await flush()
  button('Aplicar foto em produtos').click()
  await flush()
})
afterEach(() => {
  app.unmount()
  root.remove()
  vi.restoreAllMocks()
})
it('previews every member, warns about colors, and requires confirmation for a single apply', async () => {
  button('Toda a grade').click()
  await flush()
  button('Conferir aplicação').click()
  await flush()
  expect(mocks.photoPreview).toHaveBeenCalledWith('job', ['a', 'b', 'c'], 'additional')
  expect(root.textContent).toContain('Há produtos de outra cor')
  expect(root.querySelector<HTMLButtonElement>('.photo-apply__preview button')!.disabled).toBe(true)
  root.querySelector<HTMLInputElement>('.photo-apply__confirm input')!.click()
  await flush()
  const apply = root.querySelector<HTMLButtonElement>('.photo-apply__preview button')!
  apply.click()
  apply.click()
  await flush()
  expect(mocks.applyPhoto).toHaveBeenCalledExactlyOnceWith('job', 'signed')
  expect(root.textContent).toContain('Foto aplicada em 3 produtos.')
})
it('supports same-color members and invalidates preview when placement or selection changes', async () => {
  button('Mesma cor da grade').click()
  await flush()
  button('Conferir aplicação').click()
  await flush()
  expect(mocks.photoPreview).toHaveBeenLastCalledWith('job', ['a', 'b'], 'additional')
  const mode = root.querySelector('select')!
  mode.value = 'primary'
  mode.dispatchEvent(new Event('change'))
  await flush()
  expect(root.querySelector('.photo-apply__preview')).toBeNull()
  button('Conferir aplicação').click()
  await flush()
  expect(mocks.photoPreview).toHaveBeenLastCalledWith('job', ['a', 'b'], 'primary')
  button('Este produto').click()
  await flush()
  expect(root.querySelector('.photo-apply__preview')).toBeNull()
  expect(mocks.applyPhoto).not.toHaveBeenCalled()
})
it('retains manually selected products across search pages and reports preview failures', async () => {
  button('Buscar').click()
  await flush()
  root.querySelector<HTMLInputElement>('.photo-apply__results input')!.click()
  await flush()
  button('Próxima').click()
  await flush()
  root.querySelector<HTMLInputElement>('.photo-apply__results input')!.click()
  await flush()
  mocks.photoPreview.mockRejectedValue(new Error('conflict'))
  button('Conferir aplicação').click()
  await flush()
  expect(mocks.photoPreview).toHaveBeenLastCalledWith(
    'job',
    ['a', 'b', 'page-1', 'page-2'],
    'additional',
  )
  expect(root.querySelector('[role=alert]')?.textContent).toContain('Dados mudaram')
  expect(mocks.applyPhoto).not.toHaveBeenCalled()
})

it('prefills the reviewed same-model/color targets without writing before confirmation', async () => {
  button('Conferir aplicação').click(); await flush()
  expect(mocks.photoPreview).toHaveBeenCalledWith('job', ['a', 'b'], 'additional')
  expect(mocks.applyPhoto).not.toHaveBeenCalled()
})
