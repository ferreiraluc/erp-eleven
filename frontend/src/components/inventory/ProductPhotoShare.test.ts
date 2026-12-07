import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { createI18n } from 'vue-i18n'
import ProductPhotoShare from './ProductPhotoShare.vue'
const mock = vi.hoisted(() => ({ manifest: vi.fn(), file: vi.fn(), nativeShare: vi.fn(), share: vi.fn(), native: false, valid: true }))
vi.mock('@/services/productPhotoExport', async original => ({ ...await original<object>(), photoExport: mock }))
vi.mock('@/services/nativeFiles', () => ({ usesNativeFiles: () => mock.native, shareNativeImages: mock.nativeShare }))
vi.mock('@/services/sessionStorage', () => ({ storedToken: () => 'token', tokenIsCurrent: () => mock.valid }))
let app: App, root: HTMLDivElement
const button = (text: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent?.startsWith(text))!
async function flush() { for (let i = 0; i < 15; i++) { await Promise.resolve(); await nextTick() } }
beforeEach(async () => {
  vi.resetAllMocks(); mock.valid = true; mock.native = false
  Object.defineProperty(navigator, 'canShare', { value: () => true, configurable: true })
  Object.defineProperty(navigator, 'share', { value: mock.share, configurable: true })
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:preview'); vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  mock.manifest.mockResolvedValue({ files: [{ item_id: 'a', key: 'hash', name: 'one.jpg' }], without_photos: [{ id: 'b', name: 'Sem foto' }] })
  mock.file.mockResolvedValue(new File(['photo'], 'one.jpg', { type: 'image/jpeg' }))
  root = document.createElement('div'); document.body.append(root)
  app = createApp(ProductPhotoShare, { itemIds: ['a', 'b'] }).use(createI18n({ legacy: false, locale: 'pt', messages: { pt: {} } })); app.mount(root); await flush()
})
afterEach(() => { app.unmount(); root.remove(); vi.restoreAllMocks() })
it('prepares before a separate share click so browser user activation is preserved, sending only files', async () => {
  button('Preparar fotos').click(); await flush()
  expect(mock.manifest).toHaveBeenCalledWith(['a', 'b'], 'primary', expect.any(AbortSignal))
  expect(mock.share).not.toHaveBeenCalled(); expect(document.body.textContent).toContain('Sem foto')
  button('Compartilhar no WhatsApp').click()
  expect(mock.share).toHaveBeenCalledExactlyOnceWith({ files: [expect.any(File)] })
  await flush()
})
it('does not export prepared media after session expiration', async () => {
  button('Preparar fotos').click(); await flush(); mock.valid = false
  button('Compartilhar no WhatsApp').click(); await flush()
  expect(mock.share).not.toHaveBeenCalled()
})
it('discards partial files after a download error instead of silently sharing an incomplete bundle', async () => {
  mock.manifest.mockResolvedValue({ files: [{ item_id: 'a', key: 'first' }, { item_id: 'b', key: 'second' }], without_photos: [] })
  mock.file.mockResolvedValueOnce(new File(['photo'], 'first.jpg')).mockRejectedValueOnce(new Error('offline'))
  button('Preparar fotos').click(); await flush()
  expect(button('Compartilhar no WhatsApp')).toBeUndefined()
  expect(mock.share).not.toHaveBeenCalled()
})
