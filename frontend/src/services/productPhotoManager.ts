import api from './api'
import type { StudioPhotoTarget } from './productStudio'

export interface ManagedPhotos extends StudioPhotoTarget {
  version: string
  gallery: string[]
  references: string[]
  assets: Record<string, string>
  generated?: string[]
}
export interface PhotoPlan {
  source_id: string
  source_version: string
  item_ids: string[]
  mode: 'replace' | 'add' | 'primary' | 'remove' | 'references'
  gallery: string[]
  references: string[]
  uploads: string[]
}
export interface PhotoPreview {
  preview_token: string
  can_apply: boolean
  items: (StudioPhotoTarget & { gallery_count: number; reference_count: number; removed_count: number; removed_reference_count: number; changed: boolean; full: boolean })[]
}
export const photoManager = {
  load: async (id: string, signal?: AbortSignal) => (await api.get<ManagedPhotos>(`/api/product-studio/products/${id}/photos`, { signal })).data,
  preview: async (plan: PhotoPlan) => (await api.post<PhotoPreview>('/api/product-studio/product-photos/preview', plan)).data,
  apply: async (plan: PhotoPlan, token: string) => (await api.post<{ item_ids: string[] }>('/api/product-studio/product-photos/apply', { ...plan, preview_token: token, confirmed: true })).data,
}
export async function photoKey(image: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(image))
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')
}
export function removePhoto(photos: ManagedPhotos, key: string): ManagedPhotos {
  return { ...photos, gallery: photos.gallery.filter(p => p !== key), references: photos.references.filter(p => p !== key) }
}
export function planFor(photos: ManagedPhotos, original: ManagedPhotos, ids = [photos.id]): PhotoPlan {
  const gallery = [...photos.gallery], references = [...photos.references]
  return { source_id: photos.id, source_version: original.version, item_ids: [...ids], mode: 'replace', gallery, references,
    uploads: [...new Set([...gallery, ...references])].filter(k => !original.assets[k]).map(k => photos.assets[k]) }
}

export function sharedPlan(photos: ManagedPhotos, original: ManagedPhotos, ids: string[], keys: string[], main: string): PhotoPlan {
  const gallery = main ? [main, ...keys.filter(key => key !== main)] : [...keys]
  const uploads = gallery.filter(key => !original.assets[key])
  return {
    source_id: original.id, source_version: original.version, item_ids: [...ids],
    mode: main ? 'primary' : 'add', gallery,
    references: gallery.filter(key => !photos.generated?.includes(key) &&
      (uploads.includes(key) || original.references.includes(key))),
    uploads: uploads.map(key => photos.assets[key]),
  }
}
