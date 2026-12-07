import { expect, it } from 'vitest'
import { photoZip } from './productPhotoExport'
it('packs unchanged image bytes into a valid stored ZIP with unique safe names and offsets', async () => {
  const raw = new TextEncoder().encode('123456789')
  const zip = await photoZip([new File([raw], '../photo.jpg'), new File([raw], '../photo.jpg')])
  const bytes = new Uint8Array(await zip.arrayBuffer()), view = new DataView(bytes.buffer)
  expect(view.getUint32(0, true)).toBe(0x04034b50)
  expect(view.getUint32(14, true)).toBe(0xcbf43926) // Known CRC-32 of 123456789.
  const nameLength = view.getUint16(26, true)
  expect(Array.from(bytes.slice(30 + nameLength, 30 + nameLength + 9))).toEqual(Array.from(raw))
  const end = bytes.length - 22, directory = view.getUint32(end + 16, true)
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  expect(view.getUint16(end + 10, true)).toBe(2)
  expect(view.getUint32(directory, true)).toBe(0x02014b50)
  expect(view.getUint32(directory + 42, true)).toBe(0)
  expect(new TextDecoder().decode(bytes)).not.toContain('../')
})
it('rejects oversized or empty bundles before allocating them', async () => {
  await expect(photoZip([])).rejects.toThrow('photo_export_limit')
  const file = new File(['x'], 'large.jpg'); Object.defineProperty(file, 'size', { value: 41 * 1024 * 1024 })
  await expect(photoZip([file])).rejects.toThrow('photo_export_limit')
})
