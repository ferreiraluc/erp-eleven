import api from './api'

export type StudioStyle = 'hanger' | 'ghost' | 'wall'
export interface StudioJob {
  id: string
  item_id: string
  status: string
  style: StudioStyle
  source_version: string
  product: {
    name: string
    brand: string
    color: string
    category: string
    size: string
    inventory_code: string
    instructions?: string
    targets?: StudioPhotoTarget[]
  }
  reference_count: number
  estimated_usd: number
  actual_usd: number | null
  error_code: string | null
  byte_size: number
  thumbnail?: string | null
}
export interface StudioBatch {
  id: string
  status: string
  model: string
  quality: string
  styles: StudioStyle[]
  budget_usd: number
  estimated_usd: number
  actual_usd: number
  unmeasured_calls: number
  jobs: StudioJob[]
}
export interface StudioStatus {
  available: boolean
  model: string
  quality: string
  reserve_per_image_usd: number
  max_budget_usd: number
  archive_enabled: boolean
  archive_errors: number
  remaining_products: number
  storage_bytes: number
  storage_limit_bytes: number
}
export interface StudioDraft {
  request_key: string
  item_ids: string[]
  next_missing: boolean
  styles: StudioStyle[]
  budget_usd: number
  references: string[]
  regenerate: boolean
  group_variants?: boolean
  instructions?: string
}
export interface StudioBatchSummary {
  id: string
  status: string
  styles: StudioStyle[]
  created_at: string
  estimated_usd: number
  mine: boolean
}
export interface StudioPhotoTarget {
  id: string
  name: string
  color: string | null
  size: string | null
  inventory_code: string
  group_key?: string | null
  same_color?: boolean
}
export interface StudioPhotoPreview {
  preview_token: string
  placement: 'primary' | 'additional'
  ready_count: number
  skipped_count: number
  items: (StudioPhotoTarget & { status: string; different_color: boolean })[]
}
export const productStudio = {
  photoTargets: async (id: string) =>
    (
      await api.get<{
        group_key: string | null
        total: number
        limit: number
        items: StudioPhotoTarget[]
      }>(`/api/product-studio/jobs/${id}/photo-targets`)
    ).data,
  photoPreview: async (id: string, itemIds: string[], placement: 'primary' | 'additional') =>
    (
      await api.post<StudioPhotoPreview>(`/api/product-studio/jobs/${id}/photo-preview`, {
        item_ids: itemIds,
        placement,
      })
    ).data,
  applyPhoto: async (id: string, previewToken: string) =>
    (
      await api.post<{
        applied_count: number
        already_applied: boolean
        skipped: { id: string; status: string }[]
      }>(`/api/product-studio/jobs/${id}/apply-photo`, {
        preview_token: previewToken,
        confirmed: true,
      })
    ).data,
  status: async () => (await api.get<StudioStatus>('/api/product-studio/status')).data,
  prepare: async (draft: StudioDraft) =>
    (await api.post<StudioBatch>('/api/product-studio/prepare', draft)).data,
  batches: async () =>
    (await api.get<{ batches: StudioBatchSummary[] }>('/api/product-studio/batches')).data.batches,
  batch: async (id: string) =>
    (await api.get<StudioBatch>(`/api/product-studio/batches/${id}`)).data,
  start: async (id: string) =>
    (await api.post<StudioBatch>(`/api/product-studio/batches/${id}/start`, { confirmed: true }))
      .data,
  cancel: async (id: string) =>
    (await api.post<StudioBatch>(`/api/product-studio/batches/${id}/cancel`, { confirmed: true }))
      .data,
  jobs: async (status: string, page: number, itemId?: string) =>
    (
      await api.get<{ total: number; jobs: StudioJob[] }>('/api/product-studio/jobs', {
        params: { status, page, item_id: itemId },
      })
    ).data,
  image: async (id: string, signal?: AbortSignal) =>
    (await api.get<Blob>(`/api/product-studio/jobs/${id}/image`, { responseType: 'blob', signal }))
      .data,
  references: async (id: string, signal?: AbortSignal) =>
    (
      await api.get<{ photos: string[]; current: boolean }>(
        `/api/product-studio/jobs/${id}/references`,
        { signal },
      )
    ).data,
  review: async (job: StudioJob, decision: 'approve' | 'reject') =>
    (
      await api.post<StudioJob>(`/api/product-studio/jobs/${job.id}/review`, {
        confirmed: true,
        details_checked: decision === 'approve',
        decision,
        source_version: job.source_version,
      })
    ).data,
}

const errors: Record<string, string> = {
  photo_export_limit: 'Selecione um lote menor: até 50 fotos diferentes e 40 MB por compartilhamento.',
  photo_manager_changed: 'As fotos ou os dados de um produto mudaram. Recarregue as fotos antes de salvar; nenhuma alteração deste pedido foi aplicada.',
  photo_manager_unknown_image: 'Uma foto não está mais disponível. Recarregue o produto e tente novamente.',
  photo_manager_full: 'Um produto ultrapassa 5 fotos ou 5 referências. Libere espaço ou escolha substituir a galeria. Nenhuma alteração foi salva.',
  photo_manager_generated_reference: 'Use fotos originais como referência. Imagens aprovadas no estúdio ficam na galeria para preservar os detalhes da peça nas próximas gerações.',
  photo_approval_required: 'Aprove a imagem antes de aplicá-la a outros produtos.',
  photo_targets_changed: 'As fotos ou os produtos selecionados mudaram. Confira uma nova prévia.',
  photo_preview_expired: 'A prévia expirou. Confira os destinos novamente antes de aplicar.',
  archive_unavailable:
    'O OneDrive está indisponível. A foto compacta continua no produto; tente baixar a original mais tarde.',
  details_required: 'Confira os detalhes da imagem antes de aprovar.',
  edit_unavailable:
    'O gerador não está disponível. Confira o modelo e o acesso à OpenAI nas configurações do servidor.',
  studio_disabled: 'O estúdio está temporariamente desativado.',
  budget_exceeded: 'Este lote ultrapassa o orçamento. Selecione menos produtos ou estilos.',
  no_eligible_products: 'Não há produtos com foto aguardando uma geração neste catálogo.',
  product_without_photo: 'Um produto selecionado não tem foto de referência.',
  already_generated:
    'Os estilos selecionados já têm imagens ou gerações em andamento. Marque gerar nova versão para refazer.',
  product_in_progress: 'Um produto já está em uma fila de geração. Aguarde esse lote.',
  source_changed:
    'As fotos ou os dados do produto mudaram. Prepare uma nova geração com as referências atuais.',
  product_unavailable: 'O produto ou o acesso responsável pelo lote não está mais disponível.',
  preview_expired: 'A prévia expirou. Cancele este rascunho e prepare o lote novamente.',
  too_many_drafts: 'Cancele um dos rascunhos anteriores antes de preparar outro lote.',
  gallery_full:
    'A galeria já tem 5 fotos. A imagem gerada continua salva no estúdio; baixe ou libere uma foto adicional antes de aprovar.',
  storage_limit:
    'O espaço reservado ao estúdio chegou ao limite. Exporte e organize as imagens antes de iniciar outro lote.',
  request_conflict: 'Esta solicitação já foi usada para outro lote. Atualize o estúdio.',
  batch_owner_required: 'O responsável que preparou o lote precisa confirmar a geração.',
  invalid_image: 'Uma referência não é uma foto válida. Use JPEG, PNG ou WebP.',
  generation_interrupted:
    'A geração foi interrompida e pode ter sido cobrada. Não foi repetida automaticamente.',
  edit_uncertain:
    'A resposta não chegou e a geração pode ter sido cobrada. Não foi repetida automaticamente.',
  provider_rejected:
    'A OpenAI recusou a solicitação. Confira o acesso, saldo e as referências antes de preparar outra.',
  image_not_reviewable: 'Esta imagem já foi revisada. Atualize a lista.',
}
export function studioError(error: unknown): string {
  const code =
    typeof error === 'string'
      ? error
      : (error as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof code === 'string' && errors[code]
    ? errors[code]
    : 'Não foi possível concluir. Atualize para conferir o estado antes de repetir.'
}
