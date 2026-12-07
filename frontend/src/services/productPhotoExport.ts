import api from './api'

export interface ExportPhoto { item_id: string; key: string; name: string }
export interface PhotoExportManifest { files: ExportPhoto[]; without_photos: { id: string; name: string }[] }
export const MAX_EXPORT_BYTES = 40 * 1024 * 1024
export const photoExport = {
  manifest: async (itemIds: string[], scope: 'primary' | 'gallery', signal?: AbortSignal) =>
    (await api.post<PhotoExportManifest>('/api/product-studio/product-photos/export', { item_ids: itemIds, scope }, { signal })).data,
  file: async (photo: ExportPhoto, signal?: AbortSignal) => {
    const blob = (await api.get<Blob>(`/api/product-studio/products/${encodeURIComponent(photo.item_id)}/photos/${encodeURIComponent(photo.key)}/file`, { responseType: 'blob', signal })).data
    const extension = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as Record<string, string>)[blob.type]
    if (!extension || !blob.size) throw new Error('invalid_image')
    return new File([blob], photo.name.replace(/\.jpg$/i, `.${extension}`), { type: blob.type })
  },
}

/** Stored ZIP: preserve image bytes; no decoding, resizing or extra dependency. */
export async function photoZip(files: File[]): Promise<Blob> {
  if (!files.length || files.length > 50 || files.reduce((n, f) => n + f.size, 0) > MAX_EXPORT_BYTES) throw new Error('photo_export_limit')
  const entries: BlobPart[] = [], directory: Uint8Array<ArrayBuffer>[] = []
  let offset = 0
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; table[n] = c }
  for (const [index, file] of files.entries()) {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const name = new TextEncoder().encode(`${index + 1}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`)
    let crc = 0xffffffff
    for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8)
    crc = (crc ^ 0xffffffff) >>> 0
    const local = new Uint8Array(30 + name.length), l = new DataView(local.buffer)
    l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint32(14, crc, true)
    l.setUint32(18, bytes.length, true); l.setUint32(22, bytes.length, true); l.setUint16(26, name.length, true); local.set(name, 30)
    const central = new Uint8Array(46 + name.length), c = new DataView(central.buffer)
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true)
    c.setUint32(20, bytes.length, true); c.setUint32(24, bytes.length, true); c.setUint16(28, name.length, true); c.setUint32(42, offset, true); central.set(name, 46)
    entries.push(local, bytes); directory.push(central); offset += local.length + bytes.length
  }
  const end = new Uint8Array(22), e = new DataView(end.buffer)
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true)
  e.setUint32(12, directory.reduce((n, d) => n + d.length, 0), true); e.setUint32(16, offset, true)
  return new Blob([...entries, ...directory, end], { type: 'application/zip' })
}
