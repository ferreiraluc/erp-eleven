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
async function individual() { button('Por produto').click(); await flush() }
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
it('opens a single product directly without a scope choice', async () => {
  app.unmount()
  app = createApp(ProductPhotoManager, { items: [items[2]] }).use(createI18n({ legacy: false, locale: 'pt', messages: { pt: {} } }))
  app.mount(root); await flush()
  expect(document.querySelector('.manager-modes')).toBeNull()
  expect(document.querySelector('.shared-photos')).toBeNull()
  expect(document.querySelector('.manager-heading')?.textContent).toContain('Camiseta preta')
  expect(button('Salvar fotos deste produto').disabled).toBe(true)
})
it('loads only the active product; deleting cover removes its generation reference and promotes the next', async () => {
  await individual()
  expect(mock.load).toHaveBeenCalledTimes(1)
  aria('Excluir foto 1').click(); await flush()
  expect(document.querySelectorAll('.manager-photo')).toHaveLength(1)
  button('Salvar fotos deste produto').click(); await flush()
  expect(mock.apply).toHaveBeenCalledWith(expect.objectContaining({ source_id: 'one', gallery: ['b'], references: ['detail'], item_ids: ['one'], uploads: [] }), 'receipt')
  expect(saved).toHaveBeenCalledWith(['one']); expect(closed).not.toHaveBeenCalled()
})
it('allows removing every gallery photo and every reference', async () => {
  await individual()
  aria('Excluir foto 1').click(); await flush(); aria('Excluir foto 1').click(); await flush()
  aria('Remover referência 1').click(); await flush()
  expect(document.body.textContent).toContain('Sem referências: a geração ficará bloqueada')
  button('Salvar fotos deste produto').click(); await flush()
  expect(mock.apply).toHaveBeenCalledWith(expect.objectContaining({ gallery: [], references: [] }), 'receipt')
})
it('keeps draft when switching products and discards only on explicit action', async () => {
  await individual()
  aria('Excluir foto 1').click(); await flush()
  await chooseDropdown(document.querySelector('.manager-products'), 'two'); await flush()
  expect(mock.load).toHaveBeenCalledTimes(1)
  expect(document.body.textContent).toContain('Há fotos alteradas neste produto')
  button('Descartar alterações').click(); await flush()
  expect(mock.load).toHaveBeenLastCalledWith('two', expect.any(AbortSignal))
  expect(mock.apply).not.toHaveBeenCalled()
})
it('captures details with native camera and persists them outside the gallery', async () => {
  await individual()
  mock.native = true
  button('Fotografar detalhe').click(); await flush()
  await new Promise(resolve => setTimeout(resolve, 20)); await flush()
  expect(mock.select).toHaveBeenCalledWith('camera', expect.objectContaining({ limit: 1 }))
  button('Salvar fotos deste produto').click(); await flush()
  expect(mock.apply).toHaveBeenCalledWith(expect.objectContaining({ gallery: ['a', 'b'], uploads: ['data:image/jpeg;base64,new'], references: ['a', 'detail', expect.any(String)] }), 'receipt')
})
it('opens a real capture input for web camera and allows image enlargement without leaving manager', async () => {
  await individual()
  const camera = document.querySelector<HTMLInputElement>('input[capture="environment"]')!
  const click = vi.spyOn(camera, 'click')
  button('Fotografar detalhe').click(); expect(click).toHaveBeenCalled()
  aria('Ampliar foto 1').click(); await flush()
  expect(document.querySelector('.detail-dialog img')?.getAttribute('src')).toBe(source().assets.a)
  document.querySelector<HTMLButtonElement>('.detail-dialog [data-dialog-close]')!.click(); await flush()
  expect(document.querySelector('.photo-manager')).not.toBeNull()
})
it('starts shared across colors and saves a native camera photo to the entire selection with one action', async () => {
  expect(button('Todos (3)').getAttribute('aria-pressed')).toBe('true')
  expect(button('Conferir aplicação')).toBeUndefined()
  expect(button('Confirmar aplicação')).toBeUndefined()
  expect(button('Salvar em 3 produtos').disabled).toBe(true)
  mock.native = true
  button('Câmera').click()
  await vi.waitFor(() => expect(button('Salvar em 3 produtos').disabled).toBe(false))
  expect(mock.select).toHaveBeenCalledWith('camera', expect.objectContaining({ limit: 1 }))
  expect(mock.load).toHaveBeenCalledTimes(1)
  expect(mock.preview).not.toHaveBeenCalled()
  button('Salvar em 3 produtos').click(); await flush()
  const plan = mock.preview.mock.calls[0][0] as PhotoPlan
  expect(plan).toMatchObject({ item_ids: ['one', 'two', 'three'], mode: 'primary', uploads: ['data:image/jpeg;base64,new'], gallery: [expect.stringMatching(/^[a-f0-9]{64}$/)] })
  expect(plan.references).toEqual(plan.gallery)
  expect(mock.apply).toHaveBeenCalledExactlyOnceWith(plan, 'receipt')
  expect(saved).toHaveBeenCalledWith(plan.item_ids)
  expect(button('Salvar em 3 produtos').disabled).toBe(true)
})
it('stages web uploads once, changes the cover, and leaves source-only gallery photos out', async () => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]:not([capture])')!
  const click = vi.spyOn(input, 'click').mockImplementation(() => {})
  button('Adicionar fotos').click()
  expect(click).toHaveBeenCalledOnce()
  const uploads = ['data:image/jpeg;base64,new1', 'data:image/jpeg;base64,new2']
  mock.file.mockResolvedValueOnce(uploads[0]).mockResolvedValueOnce(uploads[1]).mockResolvedValueOnce(uploads[1])
  Object.defineProperty(input, 'files', { value: ['a', 'b', 'b'].map(name => new File([name], name + '.jpg')) })
  input.dispatchEvent(new Event('change'))
  await vi.waitFor(() => expect(aria('Retirar foto 2 da seleção')).toBeTruthy())
  expect(aria('Retirar foto 3 da seleção')).toBeNull()
  button('Tornar principal').click(); await flush()
  button('Salvar em 3 produtos').click(); await flush()
  expect(mock.apply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ item_ids: ['one', 'two', 'three'], mode: 'primary', uploads: [...uploads].reverse(), gallery: [expect.any(String), expect.any(String)] }), 'receipt')
})
it('can reuse an existing cover including the source and all other colors by default', async () => {
  mock.apply.mockResolvedValueOnce({ item_ids: ['two', 'three'] })
  button('Tornar principal').click(); await flush()
  button('Salvar em 3 produtos').click(); await flush()
  expect(mock.apply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ item_ids: ['one', 'two', 'three'], mode: 'primary', gallery: ['a'], references: ['a'], uploads: [] }), 'receipt')
  expect(saved).toHaveBeenCalledWith(['two', 'three'])
  expect(document.querySelector('.manager-notice')?.textContent).toContain('seleção de 3 produtos')
})
it('does not leak shared uploads into a single product after discarding', async () => {
  button('Tornar principal').click(); await flush()
  await individual()
  expect(document.body.textContent).toContain('Há fotos na seleção')
  button('Descartar alterações').click(); await flush()
  expect(button('Salvar fotos deste produto').disabled).toBe(true)
  expect(mock.apply).not.toHaveBeenCalled()
  button('Todos (3)').click(); await flush()
  expect(button('Salvar em 3 produtos').disabled).toBe(true)
})
it('can opt into additional photos and equivalent colors only', async () => {
  button('Tornar principal').click(); await flush()
  button('Manter principais atuais').click(); await flush()
  button('Mesma cor').click(); await flush()
  button('Salvar em 2 produtos').click(); await flush()
  expect(mock.apply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ item_ids: ['one', 'two'], mode: 'add', gallery: ['a'], uploads: [] }), 'receipt')
})
it('still previews destructive full-gallery replacement separately from shared additions', async () => {
  await individual()
  mock.preview.mockResolvedValueOnce({ preview_token: 'receipt', can_apply: true, items: [{ ...items[1], changed: true }] })
  button('Conferir substituição').click(); await flush()
  expect(mock.preview).toHaveBeenCalledWith(expect.objectContaining({ item_ids: ['two'], mode: 'replace', gallery: ['a', 'b'] }))
  expect(mock.apply).not.toHaveBeenCalled()
  button('Confirmar substituição').click(); await flush()
  expect(mock.apply).toHaveBeenCalledWith(expect.objectContaining({ item_ids: ['two'], mode: 'replace', uploads: [] }), 'receipt')
})
it('retains the same request after an ambiguous network error and prevents editing until resolved', async () => {
  mock.apply.mockRejectedValueOnce(new Error('network'))
  button('Tornar principal').click(); await flush(); button('Salvar em 3 produtos').click(); await flush()
  const first = mock.apply.mock.calls[0]
  expect(button('Conferir salvamento')).toBeTruthy()
  expect(aria('Retirar foto 1 da seleção').disabled).toBe(true)
  button('Conferir salvamento').click(); await flush()
  expect(mock.apply.mock.calls[1]).toEqual(first)
  expect(saved).toHaveBeenCalledTimes(1)
})
it('identifies a full gallery without partially saving and keeps the staged photo for correction', async () => {
  mock.preview.mockResolvedValue({ preview_token: 'receipt', can_apply: false, items: [{ ...items[2], full: true }] })
  button('Como adicional').click(); await flush()
  button('Salvar em 3 produtos').click(); await flush()
  expect(document.querySelector('.manager-error')?.textContent).toContain('Camiseta preta')
  expect(button('Salvar em 3 produtos').disabled).toBe(false)
  aria('Retirar foto 1 da seleção').click(); await flush()
  expect(button('Salvar em 3 produtos').disabled).toBe(true)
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
  await individual()
  await chooseDropdown(document.querySelector('.manager-products'), 'three'); await flush()
  button('Usar referência anterior para outra cor').click(); await flush()
  expect(mock.preview).toHaveBeenCalledWith({ source_id: 'one', source_version: 'v1', item_ids: ['three'], mode: 'references', uploads: [], gallery: [], references: ['a', 'detail'] })
  expect(mock.apply).not.toHaveBeenCalled()
})
