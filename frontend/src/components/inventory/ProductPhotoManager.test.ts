import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { createI18n } from 'vue-i18n'
import { webcrypto } from 'node:crypto'
import ProductPhotoManager from './ProductPhotoManager.vue'
import type { InventoryItem } from '@/services/api'
import { chooseDropdown } from '@/test/dropdown'
import type { ManagedPhotos, PhotoPlan } from '@/services/productPhotoManager'
const mock = vi.hoisted(() => ({ load: vi.fn(), preview: vi.fn(), apply: vi.fn(), file: vi.fn(), select: vi.fn(), native: false }))
vi.mock('@/services/productPhotoManager', async importOriginal => ({ ...await importOriginal<object>(), photoManager: mock }))
vi.mock('@/services/productGallery', () => ({ galleryPreview: async (photo: string) => photo, prepareGalleryFile: mock.file }))
vi.mock('@/services/nativePhotos', () => ({ usesNativePhotos: () => mock.native, selectNativePhotos: mock.select, nativePhotoSession: (f: () => boolean) => f, nativePhotoErrorText: () => 'Não foi possível abrir a câmera.' }))
vi.mock('./ProductPhotoAssistant.vue', () => ({ default: { template: '<div>Editor</div>' } }))
const items = [{ id: 'one', name: 'Camiseta S', color: 'Branco', size: 'S' }, { id: 'two', name: 'Camiseta M', color: 'White', size: 'M' }, { id: 'three', name: 'Camiseta preta', color: 'Preto', size: 'L' }] as InventoryItem[]
const source = (id = 'one'): ManagedPhotos => ({ ...items.find(i => i.id === id)!, color: items.find(i => i.id === id)!.color || null, size: items.find(i => i.id === id)!.size || null, inventory_code: 'INV-TEST', version: 'v1', gallery: ['a', 'b'], references: ['a', 'detail'], assets: { a: 'data:image/jpeg;base64,original', b: 'data:image/jpeg;base64,additional', detail: 'data:image/jpeg;base64,detail' } })
let app: App, root: HTMLDivElement
const saved = vi.fn(), closed = vi.fn()
async function flush() { for (let i = 0; i < 15; i++) { await Promise.resolve(); await nextTick() } }
const button = (text: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.trim().startsWith(text))!
const aria = (text: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${text}"]`)!
beforeEach(async () => {
  vi.resetAllMocks(); mock.native = false; vi.stubGlobal('crypto', webcrypto)
  mock.load.mockImplementation(async id => source(id))
  mock.preview.mockImplementation(async (plan: PhotoPlan) => ({ preview_token: 'receipt', can_apply: true, items: plan.item_ids.map(id => ({ ...items.find(i => i.id === id), gallery_count: plan.gallery.length, reference_count: plan.references.length, removed_count: 0, full: false })) }))
  mock.apply.mockImplementation(async (plan: PhotoPlan) => ({ item_ids: plan.item_ids }))
  mock.file.mockResolvedValue('data:image/jpeg;base64,new')
  mock.select.mockResolvedValue([new File(['x'], 'detail.jpg', { type: 'image/jpeg' })])
  root = document.createElement('div'); document.body.append(root)
  app = createApp(ProductPhotoManager, { items, onSaved: saved, onClose: closed }).use(createI18n({ legacy: false, locale: 'pt', messages: { pt: {} } }))
  app.mount(root); await flush()
})
afterEach(() => { app.unmount(); root.remove(); vi.unstubAllGlobals() })
it('loads only the active product; deleting cover removes its generation reference and promotes the next', async () => {
  expect(mock.load).toHaveBeenCalledTimes(1)
  aria('Excluir foto 1').click(); await flush()
  expect(document.querySelectorAll('.manager-photo')).toHaveLength(1)
  button('Salvar fotos deste produto').click(); await flush()
  expect(mock.apply).toHaveBeenCalledWith(expect.objectContaining({ source_id: 'one', gallery: ['b'], references: ['detail'], item_ids: ['one'], uploads: [] }), 'receipt')
  expect(saved).toHaveBeenCalledWith(['one']); expect(closed).not.toHaveBeenCalled()
})
it('allows removing every gallery photo and every reference', async () => {
  aria('Excluir foto 1').click(); await flush(); aria('Excluir foto 1').click(); await flush()
  aria('Remover referência 1').click(); await flush()
  expect(document.body.textContent).toContain('Sem referências: a geração ficará bloqueada')
  button('Salvar fotos deste produto').click(); await flush()
  expect(mock.apply).toHaveBeenCalledWith(expect.objectContaining({ gallery: [], references: [] }), 'receipt')
})
it('keeps draft when switching products and discards only on explicit action', async () => {
  aria('Excluir foto 1').click(); await flush()
  await chooseDropdown(document.querySelector('.manager-products'), 'two'); await flush()
  expect(mock.load).toHaveBeenCalledTimes(1)
  expect(document.body.textContent).toContain('Há fotos alteradas neste produto')
  button('Descartar alterações').click(); await flush()
  expect(mock.load).toHaveBeenLastCalledWith('two', expect.any(AbortSignal))
  expect(mock.apply).not.toHaveBeenCalled()
})
it('captures details with native camera and persists them outside the gallery', async () => {
  mock.native = true
  button('Fotografar detalhe').click(); await flush()
  await new Promise(resolve => setTimeout(resolve, 20)); await flush()
  expect(mock.select).toHaveBeenCalledWith('camera', expect.objectContaining({ limit: 1 }))
  button('Salvar fotos deste produto').click(); await flush()
  expect(mock.apply).toHaveBeenCalledWith(expect.objectContaining({ gallery: ['a', 'b'], uploads: ['data:image/jpeg;base64,new'], references: ['a', 'detail', expect.any(String)] }), 'receipt')
})
it('opens a real capture input for web camera and allows image enlargement without leaving manager', async () => {
  const camera = document.querySelector<HTMLInputElement>('input[capture="environment"]')!
  const click = vi.spyOn(camera, 'click')
  button('Fotografar detalhe').click(); expect(click).toHaveBeenCalled()
  aria('Ampliar foto 1').click(); await flush()
  expect(document.querySelector('.detail-dialog img')?.getAttribute('src')).toBe(source().assets.a)
  document.querySelector<HTMLButtonElement>('.detail-dialog [data-dialog-close]')!.click(); await flush()
  expect(document.querySelector('.photo-manager')).not.toBeNull()
})
it('previews equivalent-color destinations and copies only after confirmation', async () => {
  button('Conferir aplicação').click(); await flush()
  expect(mock.preview).toHaveBeenCalledWith(expect.objectContaining({ item_ids: ['two'], mode: 'primary', gallery: ['a'] }))
  expect(mock.apply).not.toHaveBeenCalled()
  button('Confirmar aplicação').click(); await flush()
  expect(mock.apply).toHaveBeenCalledWith(expect.objectContaining({ item_ids: ['two'], mode: 'primary', uploads: [] }), 'receipt')
})
it('retains the same request after an ambiguous network error and prevents editing until resolved', async () => {
  mock.apply.mockRejectedValueOnce(new Error('network'))
  aria('Excluir foto 1').click(); await flush(); button('Salvar fotos deste produto').click(); await flush()
  const first = mock.apply.mock.calls[0]
  expect(button('Conferir salvamento')).toBeTruthy()
  expect(aria('Excluir foto 1').disabled).toBe(true)
  button('Conferir salvamento').click(); await flush()
  expect(mock.apply.mock.calls[1]).toEqual(first)
  expect(saved).toHaveBeenCalledTimes(1)
})
it('rejects copying a full preview and invalidates a preview when selected photo changes', async () => {
  mock.preview.mockResolvedValue({ preview_token: 'receipt', can_apply: false, items: [] })
  button('Conferir aplicação').click(); await flush()
  expect(button('Confirmar aplicação').disabled).toBe(true)
  document.querySelectorAll<HTMLInputElement>('input[name="managed-photo"]')[1].click(); await flush()
  expect(button('Confirmar aplicação')).toBeUndefined()
  expect(mock.apply).not.toHaveBeenCalled()
})

it('removes matching gallery and detail photos from all selected items only after reviewing', async () => {
  const checks = document.querySelectorAll<HTMLInputElement>('.manager-remove-options input')
  checks[0].click(); await flush(); checks[2].click(); await flush()
  button('Conferir exclusão em lote').click(); await flush()
  expect(mock.preview).toHaveBeenCalledWith(expect.objectContaining({ mode: 'remove', item_ids: ['one', 'two', 'three'], gallery: ['a'], references: ['detail'], uploads: [] }))
  expect(mock.apply).not.toHaveBeenCalled()
  // The server supplies the actual affected counts; a no-op must not be confirmable.
  mock.preview.mockResolvedValueOnce({ preview_token: 'receipt', can_apply: true, items: [{ ...items[0], changed: true, removed_count: 1, removed_reference_count: 1 }] })
  button('Conferir exclusão em lote').click(); await flush()
  button('Confirmar exclusão das fotos').click(); await flush()
  expect(mock.apply).toHaveBeenCalledWith(expect.objectContaining({ mode: 'remove' }), 'receipt')
})
it('remembers only the previous saved reference identity and preserves the next product gallery', async () => {
  await chooseDropdown(document.querySelector('.manager-products'), 'three'); await flush()
  button('Usar referência anterior para outra cor').click(); await flush()
  expect(mock.preview).toHaveBeenCalledWith({ source_id: 'one', source_version: 'v1', item_ids: ['three'], mode: 'references', uploads: [], gallery: [], references: ['a', 'detail'] })
  expect(mock.apply).not.toHaveBeenCalled()
})
