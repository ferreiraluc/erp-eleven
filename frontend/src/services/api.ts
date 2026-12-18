import type { CustomerSort, CustomerWithActivity } from './customerLogistics'
import type { OcrParsedLabel } from './ocr'
import axios from 'axios'
import { storedToken, clearSession } from './sessionStorage'
import { isNativeSession } from './nativeSessionVault'
import { isOfflineReadOnly } from './offlineAccess'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'

// Create axios instance
const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
})

// Request interceptor to add auth token
api.interceptors.request.use((config) => {
  const token = storedToken()
  const validation = config.url === '/api/auth/me' && config.method === 'get'
  const login = config.url === '/api/auth/login' && config.method === 'post'
  if (navigator.onLine === false || (isOfflineReadOnly(token) && !validation && !login)) {
    throw new axios.AxiosError('Consulta offline: conecte-se para realizar alterações.', 'ERR_OFFLINE_READ_ONLY', config)
  }
  if (config.url === '/api/auth/login') config.headers.delete('Authorization')
  else if (token && !config.headers.has('Authorization')) config.headers.Authorization = `Bearer ${token}`
  return config
})

// Response interceptor to handle errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    const sentToken = error.config?.headers?.Authorization
    if (sentToken && sentToken === `Bearer ${storedToken()}` && !isOfflineReadOnly(storedToken()) &&
        error.config?.url !== '/api/auth/me' && error.code === 'ERR_NETWORK') {
      window.dispatchEvent(new Event('erp:check-connection'))
    }
    if (error.response?.status === 401 && sentToken && sentToken === `Bearer ${storedToken()}`) {
      clearSession()
      window.dispatchEvent(new Event('erp:session-expired'))
    }
    if (error.response?.status === 403 && error.response?.data?.detail === 'PASSWORD_CHANGE_REQUIRED' &&
        sentToken && sentToken === `Bearer ${storedToken()}`) {
      window.dispatchEvent(new Event('erp:password-required'))
    }
    return Promise.reject(error)
  }
)

export interface HealthStatus {
  api: 'online' | 'offline'
  database: 'online' | 'offline'
  timestamp: number
}

export const healthAPI = {
  check: (): Promise<HealthStatus> =>
    api.get('/health', { timeout: 5000, validateStatus: status => status === 200 || status === 503 }).then(r => r.data),
}

export interface LoginRequest {
  email: string
  senha: string
}

export interface LoginResponse {
  access_token: string
  token_type: string
  expires_in: number
}

export interface Sale {
  id: string
  vendedor_id: string
  data_venda: string
  vendedor_nome: string
  moeda: string
  valor_bruto: number
  valor_liquido: number
  metodo_pagamento: string
  descricao_produto: string
}

export interface User {
  access_profile?: 'standard' | 'reseller'
  session_expires_at?: string
  must_change_password: boolean
  sales_scope: 'all' | 'own'
  sales_seller: string | null
  vendedor_id: string | null
  id: string
  nome: string
  email: string
  role: string
  ativo: boolean
  ultimo_login?: string
  created_at: string
  updated_at: string
}

// Capture authentication ownership before Axios schedules request interceptors.
// Explicit null prevents a guest request from adopting a later user's token.
function sessionHeaders(token: string | null) { return { Authorization: token ? `Bearer ${token}` : null } }

// Auth API
export const authAPI = {
  login: (credentials: LoginRequest): Promise<LoginResponse> => 
    api.post('/api/auth/login', credentials).then(res => res.data),
  
  changePassword: (current_password: string, new_password: string, token = storedToken()): Promise<LoginResponse> =>
    api.post('/api/auth/password', { current_password, new_password }, { headers: sessionHeaders(token) }).then(res => res.data),

  getCurrentUser: (token = storedToken()): Promise<User> =>
    api.get('/api/auth/me', { headers: sessionHeaders(token), ...(isNativeSession() ? { timeout: 8000 } : {}) }).then(res => res.data),
  
  logout: (token = storedToken()): Promise<void> =>
    api.post('/api/auth/logout', undefined, { headers: sessionHeaders(token) }).then(res => res.data),
}

// Sales API
export const salesAPI = {
  getAll: (): Promise<Sale[]> => 
    api.get('/api/vendas/').then(res => res.data),
  
  create: (sale: Partial<Sale>): Promise<Sale> => 
    api.post('/api/vendas/', sale).then(res => res.data),
}

// Vendor Types
export interface VendorCreate {
  cor_calendario?: string
  nome: string
  taxa_comissao?: number
  meta_semanal?: number
  conta_bancaria?: string
  telefone?: string
  ativo?: boolean
  usuario_id?: string
}

export interface VendorResponse {
  cor_calendario?: string
  id: string
  nome: string
  taxa_comissao: number
  meta_semanal: number
  conta_bancaria?: string
  telefone?: string
  ativo: boolean
  created_at: string
  updated_at: string
}

// Vendors API
export const vendorsAPI = {
  getAll: (skip = 0, limit = 100, ativo?: boolean): Promise<VendorResponse[]> => {
    let url = `/api/vendedores/?skip=${skip}&limit=${limit}`
    if (ativo !== undefined) {
      url += `&ativo=${ativo}`
    }
    return api.get(url).then(res => res.data)
  },
  
  getById: (id: string): Promise<VendorResponse> => 
    api.get(`/api/vendedores/${id}`).then(res => res.data),
  
  create: (vendor: VendorCreate): Promise<VendorResponse> => 
    api.post('/api/vendedores/', vendor).then(res => res.data),
  
  update: (id: string, vendor: Partial<VendorCreate>): Promise<VendorResponse> => 
    api.put(`/api/vendedores/${id}`, vendor).then(res => res.data),
  
  delete: (id: string): Promise<{message: string}> => 
    api.delete(`/api/vendedores/${id}`).then(res => res.data),

  // Folgas endpoints
  getFolgasCalendario: (ano: number, mes: number): Promise<any[]> =>
    api.get(`/api/vendedores/folgas/calendario?ano=${ano}&mes=${mes}`).then(res => res.data),

  getEstatisticasResumo: (ano: number, mes: number): Promise<{vendedores: any[]}> =>
    api.get(`/api/vendedores/estatisticas/resumo?ano=${ano}&mes=${mes}`).then(res => res.data),

  // Folgas CRUD
  createFolga: (vendedorId: string, folga: any): Promise<any> =>
    api.post(`/api/vendedores/${vendedorId}/folgas`, folga).then(res => res.data),

  updateFolga: (folgaId: string, folga: any): Promise<any> =>
    api.put(`/api/vendedores/folgas/${folgaId}`, folga).then(res => res.data),

  deleteFolga: (folgaId: string): Promise<{message: string}> =>
    api.delete(`/api/vendedores/folgas/${folgaId}`).then(res => res.data),
}

// Excel Import Types
export interface ImportPreviewRequest {
  file_path: string
  access_token: string
}

export interface ImportPreviewResponse {
  success: boolean
  total_rows: number
  valid_rows: number
  errors: string[]
  preview_data: ImportPreviewSale[]
}

export interface ImportPreviewSale {
  vendedor_nome: string
  data_venda: string
  valor_bruto: number
  moeda: string
  metodo_pagamento: string
  descricao_produto: string
  row_number: number
}

export interface ImportResultResponse {
  success: boolean
  imported_count: number
  skipped_count: number
  total_errors: number
  errors: string[]
}

// Excel Import API
export const excelImportAPI = {
  // Preview de formato personalizado (padrão para VENDASgeral.xlsx)
  previewUpload: (file: File): Promise<ImportPreviewResponse> => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post('/api/excel-import/preview-custom-format', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data)
  },

  // Importar formato personalizado (padrão para VENDASgeral.xlsx)
  importUpload: (file: File): Promise<ImportResultResponse> => {
    const formData = new FormData()
    formData.append('file', file)
    return api.post('/api/excel-import/import-custom-format', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    }).then(res => res.data)
  },

  // Obter template de planilha
  getTemplate: (): Promise<any> =>
    api.get('/api/excel-import/template').then(res => res.data),
}

// Exchange Rate Types
export interface ExchangeRateResponse {
  usd_to_pyg: number | null
  usd_to_brl: number | null
  eur_to_usd: number | null
  eur_to_brl: number | null
  last_updated: string | null
  source: string | null
}

export interface QuickRateUpdate {
  usd_to_pyg?: number
  usd_to_brl?: number
  eur_to_usd?: number
  eur_to_brl?: number
  source: string
  notes?: string
  updated_by: string
}

export interface HistoricalRateUpdate {
  rate?: number
  source?: string
  notes?: string
  updated_by?: string
}

export interface ExchangeRateHistory {
  current_rates: ExchangeRateResponse
  historical_rates: Array<{
    id: string
    currency_pair: string
    rate: number
    source: string
    is_active: boolean
    created_at: string
    updated_by: string
  }>
  total_records: number
}

// Exchange Rate API
export const exchangeRateAPI = {
  getCurrentRates: (): Promise<ExchangeRateResponse> =>
    api.get('/api/exchange-rates/current').then(res => res.data),
  
  quickUpdate: (rates: QuickRateUpdate): Promise<any> =>
    api.post('/api/exchange-rates/quick-update', rates).then(res => res.data),
  
  getHistory: (days = 30): Promise<ExchangeRateHistory> =>
    api.get(`/api/exchange-rates/history?days=${days}`).then(res => res.data),
  
  getWeeklyAverage: (currencyPair: string, weeksBack = 0): Promise<any> =>
    api.get(`/api/exchange-rates/weekly-average/${currencyPair}?weeks_back=${weeksBack}`).then(res => res.data),
    
  getSalesAverage: (currencyPair: string, daysBack = 7): Promise<any> =>
    api.get(`/api/exchange-rates/sales-average/${currencyPair}?days_back=${daysBack}`).then(res => res.data),
    
  editHistoricalRate: (rateId: string, update: HistoricalRateUpdate): Promise<any> =>
    api.put(`/api/exchange-rates/history/${rateId}`, update).then(res => res.data),
    
  deleteHistoricalRate: (rateId: string): Promise<any> =>
    api.delete(`/api/exchange-rates/history/${rateId}`).then(res => res.data)
}

// Tag Types
export interface Tag {
  id: string
  nome: string
  cor: string
  descricao?: string
  ordem: string
  ativo: boolean
  created_at: string
  updated_at: string
}

export interface TagCreate {
  nome: string
  cor?: string
  descricao?: string
  ordem?: string
  ativo?: boolean
}

// Tags API
export const tagsAPI = {
  getAll: (skip = 0, limit = 100, ativo = true): Promise<Tag[]> => {
    const url = `/api/tags/?skip=${skip}&limit=${limit}&ativo=${ativo}`
    return api.get(url).then(res => res.data)
  },

  getById: (id: string): Promise<Tag> =>
    api.get(`/api/tags/${id}`).then(res => res.data),

  create: (tag: TagCreate): Promise<Tag> =>
    api.post('/api/tags/', tag).then(res => res.data),

  update: (id: string, tag: Partial<TagCreate>): Promise<Tag> =>
    api.put(`/api/tags/${id}`, tag).then(res => res.data),

  delete: (id: string): Promise<{message: string}> =>
    api.delete(`/api/tags/${id}`).then(res => res.data),

  createDefaultTags: (): Promise<any> =>
    api.post('/api/tags/seed').then(res => res.data)
}

// Pedido Types (Simplified)
// ─── Cliente Types ─────────────────────────────────────────────────────────────

export interface ClienteDocumento {
  tipo: 'CPF' | 'CNPJ' | 'RG' | 'CI' | 'RUC'
  pais: 'BR' | 'PY'
  numero: string
  emissor?: string
}

export interface Cliente {
  id: string
  nome: string
  telefone?: string
  email?: string
  cpf?: string | null
  documentos?: ClienteDocumento[]
  endereco?: string
  ativo: boolean
  created_at: string
  updated_at: string
}

export interface ClienteCreate {
  nome: string
  telefone?: string | null
  telefone_pais?: 'BR' | 'PY'
  email?: string
  cpf?: string | null
  documentos?: ClienteDocumento[]
  endereco?: string
  ativo?: boolean
}

export interface Pedido {
  id: string
  numero_pedido: string
  descricao: string
  valor_total: number
  moeda?: string
  cliente_id?: string
  cliente_nome?: string
  cliente_telefone?: string
  cliente_email?: string
  endereco_entrega?: string
  status: 'PENDENTE' | 'PROCESSANDO' | 'ENVIADO' | 'ENTREGUE' | 'CANCELADO'
  codigo_rastreio?: string
  created_at: string
  updated_at: string
  created_by?: string
  tags: Tag[]
  cliente?: { id: string; nome: string; telefone?: string; email?: string; cpf?: string; endereco?: string }
  anexos_count?: number
  commerce_status?: 'quote' | 'reserved' | 'conditional' | 'returned' | 'completed' | 'cancelled' | null
  archived_at?: string | null
  delivered_at?: string | null
  remaining_quantity?: number | null
  vendedor_nome?: string | null
  commerce_version?: number
  sale_id?: string | null
  total_gs?: number | string | null
  paid_gs?: number | string | null
  usd_rate_gs?: number | string | null
  reserved_at?: string | null
}

export interface PedidoCreate {
  descricao: string
  valor_total: number
  moeda?: string
  cliente_id?: string | null
  cliente_nome?: string
  cliente_telefone?: string
  cliente_email?: string
  endereco_entrega?: string
  status?: 'PENDENTE' | 'PROCESSANDO' | 'ENVIADO' | 'ENTREGUE' | 'CANCELADO'
  codigo_rastreio?: string
  tag_ids?: string[]
}

// Pedidos API
export const pedidosAPI = {
  getPage: (params: {
    page: number
    page_size: number
    search?: string
    status?: string
    tag_id?: string
    commerce_status?: string
    listing?: 'current' | 'archived' | 'all'
  }): Promise<{ items: Pedido[]; total: number; page: number; page_size: number }> =>
    api.get('/api/pedidos/pagina', { params }).then(res => res.data),

  getAll: (params?: {
    skip?: number
    limit?: number
    status?: string
    cidade?: string
    transportadora?: string
    tag_id?: string
  }): Promise<Pedido[]> => {
    let url = '/api/pedidos/?'
    if (params) {
      const searchParams = new URLSearchParams()
      Object.entries(params).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.append(key, value.toString())
        }
      })
      url += searchParams.toString()
    }
    return api.get(url).then(res => res.data)
  },

  getById: (id: string): Promise<Pedido> =>
    api.get(`/api/pedidos/${id}`).then(res => res.data),

  getByNumber: (numero: string): Promise<Pedido> =>
    api.get(`/api/pedidos/numero/${numero}`).then(res => res.data),

  create: (pedido: PedidoCreate): Promise<Pedido> =>
    api.post('/api/pedidos/', pedido).then(res => res.data),

  update: (id: string, pedido: Partial<PedidoCreate & { tag_ids?: string[] }>): Promise<Pedido> =>
    api.put(`/api/pedidos/${id}`, pedido).then(res => res.data),

  delete: (id: string): Promise<{message: string}> =>
    api.delete(`/api/pedidos/${id}`).then(res => res.data),

  // Verificar rastreamento existente
  verificarRastreamento: (codigoRastreio: string): Promise<{
    exists: boolean
    rastreamento_id?: string
    status?: string
    pedido_associado?: string
  }> =>
    api.get(`/api/pedidos/rastreamento/${codigoRastreio}`).then(res => res.data)
}

// ─── Rastreamentos (quick list for autocomplete) ───────────────────────────────

export interface RastreamentoSimple {
  id: string
  codigo_rastreio: string
  status: string
  destinatario?: string
  descricao?: string
  pedido_id?: string
  cliente_id?: string | null
  numero_pedido?: string
}

export const rastreamentosAPI = {
  list: (params?: { limit?: number }): Promise<RastreamentoSimple[]> => {
    const p = new URLSearchParams()
    if (params?.limit) p.append('limit', String(params.limit))
    return api.get(`/api/rastreamento/?${p.toString()}`).then(r => r.data)
  },
}

// ─── Pedido Anexos ─────────────────────────────────────────────────────────────

export interface PedidoAnexo {
  id: string
  pedido_id: string
  nome_arquivo: string
  tipo_arquivo: string
  tamanho: number
  dados: string  // base64, no prefix
  created_at: string
  created_by?: string
}

export const pedidoAnexosAPI = {
  getAnexos: (pedidoId: string): Promise<PedidoAnexo[]> =>
    api.get(`/api/pedidos/${pedidoId}/anexos`).then(r => r.data),

  upload: (pedidoId: string, data: {
    nome_arquivo: string
    tipo_arquivo: string
    tamanho: number
    dados: string
  }): Promise<PedidoAnexo> =>
    api.post(`/api/pedidos/${pedidoId}/anexos`, data).then(r => r.data),

  delete: (pedidoId: string, anexoId: string): Promise<void> =>
    api.delete(`/api/pedidos/${pedidoId}/anexos/${anexoId}`).then(r => r.data),
}

// ─── Clientes API ──────────────────────────────────────────────────────────────

export interface ClientePage {
  items: CustomerWithActivity[]
  total: number
  page: number
  page_size: number
}

export const clientesAPI = {
  getPage: (params: { page: number; page_size?: number; search?: string; ativo?: boolean; include_inactive?: boolean; sort?: CustomerSort }): Promise<ClientePage> =>
    api.get('/api/clientes/pagina', { params }).then(r => r.data),
  getAll: (params?: { search?: string; ativo?: boolean; include_inactive?: boolean; skip?: number; limit?: number }): Promise<Cliente[]> => {
    const p = new URLSearchParams()
    if (params?.search) p.append('search', params.search)
    if (params?.ativo !== undefined) p.append('ativo', String(params.ativo))
    if (params?.include_inactive !== undefined) p.append('include_inactive', String(params.include_inactive))
    if (params?.skip !== undefined) p.append('skip', String(params.skip))
    if (params?.limit !== undefined) p.append('limit', String(params.limit))
    return api.get(`/api/clientes/?${p.toString()}`).then(r => r.data)
  },
  search: (q: string, limit = 10): Promise<Cliente[]> =>
    api.get(`/api/clientes/search?q=${encodeURIComponent(q)}&limit=${limit}`).then(r => r.data),
  getById: (id: string): Promise<Cliente> =>
    api.get(`/api/clientes/${id}`).then(r => r.data),
  create: (data: ClienteCreate): Promise<Cliente> =>
    api.post('/api/clientes/', data).then(r => r.data),
  update: (id: string, data: Partial<ClienteCreate>): Promise<Cliente> =>
    api.put(`/api/clientes/${id}`, data).then(r => r.data),
  delete: (id: string): Promise<{ message: string }> =>
    api.delete(`/api/clientes/${id}`).then(r => r.data),
  getPedidos: (id: string, params?: { skip?: number; limit?: number }): Promise<Pedido[]> => {
    const p = new URLSearchParams()
    if (params?.skip !== undefined) p.append('skip', String(params.skip))
    if (params?.limit !== undefined) p.append('limit', String(params.limit))
    return api.get(`/api/clientes/${id}/pedidos?${p.toString()}`).then(r => r.data)
  },
}

// ─── Inventory Types ──────────────────────────────────────────────────────────

export interface InventoryItem {
  /** Read-only device index: balances must be confirmed online before adding. */
  catalog_cached?: boolean
  /** Last saved physical quantities, never authoritative availability. */
  catalog_saved_stock?: { loja: number; deposito: number; at: string }
  id: string
  name: string
  description?: string
  category?: string
  size?: string
  color?: string
  unit: string
  location?: string
  barcode?: string
  sku_internal: string
  inventory_code?: string | null
  supplier_id?: string | null
  cost_price: number
  sale_price: number
  currency: string
  cost_currency: string
  sale_currency: string
  min_stock: number
  max_stock: number
  current_stock: number | null
  stock_loja: number | null
  stock_deposito: number | null
  reserved_loja?: number
  reserved_deposito?: number
  available_loja?: number | null
  available_deposito?: number | null
  available_stock?: number | null
  is_active: boolean
  alert_level?: string
  image_data?: string | null
  /** Write-only gallery draft; fetched separately from catalog/detail responses. */
  additional_images?: string[] | null
  photo_references?: string[] | null
  has_image?: boolean | null
  brand?: string | null
  group_key?: string | null
  created_at: string
  updated_at: string
  created_by?: string
}

export interface InventoryItemList {
  items: InventoryItem[]
  total: number
  page: number
  page_size: number
  total_pages: number
}

export type ProductRelation = 'family' | 'brand_category' | 'brand' | 'category'
export interface RelatedProductCursor { after_rank: number; after_id: string }
export interface RelatedProducts {
  items: { item: InventoryItem; relation: ProductRelation }[]
  next_cursor: RelatedProductCursor | null
}

export interface AlertSummary {
  unknown_stock_count: number
  low_stock_count: number
  out_of_stock_count: number
  overstocked_count: number
  total_active_items: number
  inactive_count: number
  group_count: number
  grouped_items_count: number
  loja_count: number
  deposito_count: number
}

export interface StockMovement {
  id: string
  item_id: string
  movement_type: string
  quantity: number
  quantity_before: number
  quantity_after: number
  reason?: string
  reference_type?: string
  reference_id?: string
  unit_cost?: number
  location_from?: string
  location_to?: string
  notes?: string
  created_at: string
  created_by?: string
}

export interface InventorySupplier {
  id: string
  name: string
  contact?: string
  is_active: boolean
  created_at: string
}

export interface GroupResponse {
  group_key: string
  items: InventoryItem[]
  total_stock: number | null
  matching_count?: number
}

export interface SuggestionResponse {
  name: string
  items: InventoryItem[]
}

export interface InventoryGradeDirectoryEntry {
  group_key: string
  display_name: string
  member_count: number
  match_reason?: string
}

// ─── Inventory API ────────────────────────────────────────────────────────────

export const inventoryAPI = {
  getAvailability: (ids: string[], signal?: AbortSignal): Promise<Array<Pick<InventoryItem, 'id' | 'current_stock' | 'stock_loja' | 'stock_deposito' | 'reserved_loja' | 'reserved_deposito' | 'is_active'>>> => api.get('/api/inventory/items/availability', { params: { ids }, paramsSerializer: { indexes: null }, signal }).then(result => result.data),
  getItems: (params: Record<string, any> = {}, signal?: AbortSignal): Promise<InventoryItemList> => {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') qs.append(k, String(v)) })
    return api.get(`/api/inventory/items?${qs}`, { signal }).then(res => res.data)
  },

  createItem: (item: Partial<InventoryItem>): Promise<InventoryItem> =>
    api.post('/api/inventory/items', item).then(res => res.data),

  getItem: (id: string, signal?: AbortSignal): Promise<InventoryItem> =>
    api.get(`/api/inventory/items/${id}`, { signal }).then(res => res.data),

  getItemForSale: (id: string, signal?: AbortSignal): Promise<InventoryItem> =>
    api.get(`/api/inventory/items/${id}`, {params:{include_images:false}, signal}).then(r=>r.data),

  getThumbnail: (id: string): Promise<{ image_data: string | null }> =>
    api.get(`/api/inventory/items/${id}/thumbnail`).then(res => res.data),

  getItemPhotos: (id: string, signal?: AbortSignal, includeReferences = false): Promise<{ additional_images: string[]; photo_references?: string[] }> =>
    api.get(`/api/inventory/items/${id}/photos`, { signal, ...(includeReferences ? { params: { include_references: true } } : {}) }).then(res => res.data),

  getThumbnails: (ids: string[]): Promise<{ thumbnails: Record<string, { image_data: string | null }>; retry_ids: string[] }> =>
    api.get('/api/inventory/items/thumbnails', { params: { ids }, paramsSerializer: { indexes: null } }).then(res => res.data),

  updateItem: (id: string, item: Partial<InventoryItem>): Promise<InventoryItem> =>
    api.put(`/api/inventory/items/${id}`, item).then(res => res.data),

  deleteItem: (id: string): Promise<{ message: string }> =>
    api.delete(`/api/inventory/items/${id}`).then(res => res.data),

  getByBarcode: (code: string, includeImages = true): Promise<InventoryItem[]> =>
    api.get(`/api/inventory/items/barcode/${encodeURIComponent(code)}`, { params: { include_images: includeImages } }).then(res => res.data),

  getRelated: (id: string, cursor?: RelatedProductCursor | null, signal?: AbortSignal): Promise<RelatedProducts> =>
    api.get(`/api/inventory/items/${id}/related`, { params: { limit: 12, ...cursor }, signal, timeout: 5000 }).then(res => res.data),

  quickExit: (id: string, location: string = 'loja'): Promise<{ message: string; new_stock: number; location: string }> =>
    api.post(`/api/inventory/items/${id}/quick-exit`, { location }).then(res => res.data),

  createGrade: (data: {
    name: string
    sizes: string[]
    stock_by_size?: Record<string, number>
    base_barcode?: string | null
    [key: string]: any
  }): Promise<{ group_key: string; items: InventoryItem[]; total_created: number }> =>
    api.post(data.stock_by_size ? '/api/inventory/items/grade/quantities' : '/api/inventory/items/grade', data).then(res => res.data),

  groupItems: (itemIds: string[], groupKey: string): Promise<{ message: string; count: number }> =>
    api.post('/api/inventory/items/group', { item_ids: itemIds, group_key: groupKey }).then(res => res.data),

  ungroup: (groupKey: string): Promise<{ message: string; count: number }> =>
    api.post('/api/inventory/items/ungroup', { group_key: groupKey }).then(res => res.data),

  removeFromGroup: (itemId: string, expectedGroupKey?: string): Promise<{ message: string }> =>
    api.delete(`/api/inventory/items/${encodeURIComponent(itemId)}/group`, {
      params: expectedGroupKey === undefined ? undefined : { expected_group_key: expectedGroupKey },
    }).then(res => res.data),

  renameGroup: (oldKey: string, newKey: string): Promise<{ message: string; count: number }> =>
    api.patch('/api/inventory/groups', { old_key: oldKey, new_key: newKey }).then(res => res.data),

  getGroups: (params: Record<string, any> = {}): Promise<GroupResponse[]> => {
    const qs = new URLSearchParams({ include_images: 'false' })
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') qs.append(k, String(v)) })
    const q = qs.toString()
    return api.get(`/api/inventory/groups${q ? '?' + q : ''}`).then(res => res.data)
  },

  getSuggestions: (): Promise<SuggestionResponse[]> =>
    api.get('/api/inventory/suggestions?include_images=false').then(res => res.data),

  getItemGradeSuggestions: (itemId: string): Promise<{ groups: InventoryGradeDirectoryEntry[] }> =>
    api.get(`/api/inventory/items/${encodeURIComponent(itemId)}/grade-suggestions?limit=8`).then(res => res.data),

  getGradeDirectory: (search = ''): Promise<{ groups: InventoryGradeDirectoryEntry[] }> =>
    api.get('/api/inventory/groups/directory', { params: { search, limit: 20 } }).then(res => res.data),

  getGroupItemSuggestions: (groupKey: string): Promise<{ items: InventoryItem[] }> =>
    api.get('/api/inventory/groups/suggestions', { params: { group_key: groupKey, limit: 12 } }).then(res => res.data),

  getGradeMembers: (groupKey: string, page = 1): Promise<{ items: InventoryItem[]; total: number; page: number; limit: number }> =>
    api.get('/api/inventory/groups/members', { params: { group_key: groupKey, page, limit: 100 } }).then(res => res.data),

  attachItemToGrade: (itemId: string, groupKey: string, expectedGroupKey: string | null): Promise<{ item_id: string; group_key: string; previous_group_key: string | null }> =>
    api.post(`/api/inventory/items/${encodeURIComponent(itemId)}/grade`, { group_key: groupKey, expected_group_key: expectedGroupKey }).then(res => res.data),

  batchEdit: (data: {
    item_ids: string[]
    brand?: string
    category?: string
    image_data?: string
    image_groups?: Array<{ item_ids: string[]; image_data: string; operation?: 'replace' | 'add' | 'primary' }>
    cost_price?: number | null
    sale_price?: number | null
    currency?: string
    description?: string | null
    details?: boolean
    stock_delta?: number
    stock_reason?: string
    stock_adjustments?: Array<{
      id: string
      stock_loja: number
      stock_deposito: number
      expected_loja: number
      expected_deposito: number
      expected_total: number
      reason?: string
    }>
    sizes?: Array<Partial<Pick<InventoryItem, 'description' | 'brand' | 'category' | 'unit' | 'location' | 'supplier_id' | 'group_key' | 'cost_currency' | 'sale_currency' | 'currency' | 'min_stock' | 'max_stock' | 'is_active'>> & {
      id: string
      expected_updated_at?: string
      size?: string
      name?: string
      color?: string
      barcode?: string
      cost_price?: number | null
      sale_price?: number | null
      stock_delta?: number
      stock_reason?: string
    }>
  }): Promise<{ message: string; count: number }> =>
    api.patch(data.details ? '/api/inventory/items/batch/editor' : data.image_groups?.length ? '/api/inventory/items/batch/photos' : data.stock_adjustments?.length ? '/api/inventory/items/batch/quantities' : '/api/inventory/items/batch', data).then(res => res.data),

  getDistinctValues: (): Promise<{ brands: string[]; categories: string[] }> =>
    api.get('/api/inventory/items/distinct-values').then(res => res.data),

  getAlertsSummary: (): Promise<AlertSummary> =>
    api.get('/api/inventory/alerts/summary').then(res => res.data),

  reviewedMovements: (data: ReviewedMovementBatch): Promise<{ count: number; already_applied: boolean }> =>
    api.post('/api/inventory/movements/reviewed-batch', data).then(r => r.data),

  createMovement: (data: any): Promise<StockMovement> =>
    api.post('/api/inventory/movements', data).then(res => res.data),

  createBatchMovement: (data: any): Promise<any> =>
    api.post('/api/inventory/movements/batch', data).then(res => res.data),

  getMovements: (params: Record<string, any> = {}): Promise<StockMovement[]> => {
    const qs = new URLSearchParams()
    Object.entries(params).forEach(([k, v]) => { if (v !== undefined && v !== '') qs.append(k, String(v)) })
    return api.get(`/api/inventory/movements?${qs}`).then(res => res.data)
  },

  getItemMovements: (itemId: string, skip = 0, limit = 50): Promise<StockMovement[]> =>
    api.get(`/api/inventory/movements/item/${itemId}?skip=${skip}&limit=${limit}`).then(res => res.data),

  getSuppliers: (): Promise<InventorySupplier[]> =>
    api.get('/api/inventory/suppliers').then(res => res.data),

  createSupplier: (data: Partial<InventorySupplier>): Promise<InventorySupplier> =>
    api.post('/api/inventory/suppliers', data).then(res => res.data),

  getSessions: (): Promise<any[]> =>
    api.get('/api/inventory/sessions').then(res => res.data),

  createSession: (data: { name: string; count_location: 'loja' | 'deposito'; location_filter?: string; category_filter?: string; notes?: string }): Promise<any> =>
    api.post('/api/inventory/sessions', data).then(res => res.data),

  getSession: (id: string): Promise<any> =>
    api.get(`/api/inventory/sessions/${id}`).then(res => res.data),

  updateSessionStatus: (id: string, status: string): Promise<any> =>
    api.put(`/api/inventory/sessions/${id}/status`, { status }).then(res => res.data),

  scanItem: (sessionId: string, data: { item_id: string; counted_quantity: number }): Promise<any> =>
    api.post(`/api/inventory/sessions/${sessionId}/scan`, data).then(res => res.data),

  applySession: (sessionId: string): Promise<any> =>
    api.post(`/api/inventory/sessions/${sessionId}/apply`).then(res => res.data),

  importCsv: (file: File): Promise<{ created: number; skipped: number; errors: string[] }> => {
    const fd = new FormData(); fd.append('file', file)
    return api.post('/api/inventory/import/csv', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
  },

  importNfe: (
    file: File,
    opts: { category?: string; currency?: string }
  ): Promise<{ created: number; skipped: number; errors: string[] }> => {
    const fd = new FormData()
    fd.append('file', file)
    if (opts.category) fd.append('category', opts.category)
    fd.append('currency', opts.currency ?? 'BRL')
    return api.post('/api/inventory/import/nfe', fd, { headers: { 'Content-Type': 'multipart/form-data' } }).then(r => r.data)
  },

  transferBulk: (data: {
    items: Array<{ item_id: string; quantity: number }>
    direction: 'deposito_to_loja' | 'loja_to_deposito'
    reason?: string
  }): Promise<{ message: string; count: number }> =>
    api.post('/api/inventory/items/transfer-bulk', data).then(r => r.data),
}

// ── OCR / Label Intelligence ──────────────────────────────────────────────────
export const ocrAPI = {
  parseLabel: (image: string, brand?: string, signal?: AbortSignal): Promise<OcrParsedLabel> =>
    api.post('/api/ocr/parse', { image, brand }, { signal, timeout: 35000 }).then(r => r.data),

  getBrands: (): Promise<Array<{ brand: string; count: number }>> =>
    api.get('/api/ocr/brands').then(r => r.data),

  getTemplates: (brand?: string): Promise<any[]> => {
    const qs = brand ? `?brand=${encodeURIComponent(brand)}` : ''
    return api.get(`/api/ocr/templates${qs}`).then(r => r.data)
  },

  getTemplate: (id: string): Promise<any> =>
    api.get(`/api/ocr/templates/${id}`).then(r => r.data),

  saveTemplate: (data: {
    brand: string
    notes?: string
    sample_image: string
    parsed_name?: string
    parsed_size?: string
    parsed_color?: string
    parsed_barcode?: string
    parsed_price?: string
    parsed_currency?: string
  }): Promise<{ id: string; brand: string; message: string }> =>
    api.post('/api/ocr/templates', data).then(r => r.data),

  deleteTemplate: (id: string): Promise<void> =>
    api.delete(`/api/ocr/templates/${id}`).then(r => r.data),
}

// Freight Calculator API
export const freteAPI = {
  calcular: (cep_origem: string, cep_destino: string, peso = 0.3) =>
    api.post('/api/rastreamento/calcular-frete', { cep_origem, cep_destino, peso }).then(r => r.data),
}

// ── PDV Types ─────────────────────────────────────────────────────────────────

export interface PdvSaleItemCreate {
  item_id?: string
  item_name: string
  item_sku?: string
  item_category?: string
  item_size?: string
  item_color?: string
  quantity: number
  unit_price_gs: number
  original_price_gs?: number
  discount_gs: number
  is_avulso: boolean
  location: string
}

export interface PdvPaymentCreate {
  method: string
  currency: string
  amount_original: number
  exchange_rate: number
  amount_gs: number
  card_fee_gs?: number
  card_fee_percent?: number
  cambista_id?: string
  reference?: string
}

export interface PdvSaleCreate {
  request_id?: string
  allow_negative_stock?: boolean
  usd_rate_gs?: number
  print_receipt?: boolean
  vendedor_id?: string
  cliente_id?: string
  cliente_nome?: string
  items: PdvSaleItemCreate[]
  desconto_gs: number
  payments: PdvPaymentCreate[]
  notas?: string
}

export interface PdvSaleItemResponse {
  id: string
  item_id: string | null
  item_name: string
  item_sku: string | null
  item_category: string | null
  item_size: string | null
  item_color: string | null
  quantity: number
  unit_price_gs: number
  original_price_gs: number | null
  discount_gs: number
  total_gs: number
  is_avulso: boolean
  location: string
}

export interface PdvPaymentResponse {
  id: string
  method: string
  currency: string
  amount_original: number
  exchange_rate: number
  amount_gs: number
  card_fee_gs?: number
  card_fee_percent?: number
  cambista_id: string | null
  reference: string | null
  created_at: string
}

export interface PdvSaleResponse {
  usd_rate_gs?: number | string | null
  id: string
  vendedor_id: string | null
  cliente_id: string | null
  cliente_nome: string | null
  subtotal_gs: number
  desconto_gs: number
  total_gs: number
  status: string
  stock_applied: boolean
  notas: string | null
  items: PdvSaleItemResponse[]
  payments: PdvPaymentResponse[]
  created_at: string
}

export interface PdvSaleListItem {
  id: string
  cliente_nome: string | null
  total_gs: number
  desconto_gs: number
  status: string
  items_count: number
  payment_methods: string[]
  created_at: string
}

export interface PdvClienteResponse {
  id: string
  cadastro_cliente_id?: string | null
  nome: string
  doc: string | null
  doc_tipo?: ClienteDocumento['tipo'] | null
  doc_pais?: ClienteDocumento['pais'] | null
  telefone: string | null
  email: string | null
  tipo: string
  limite_fiado_gs: number
  saldo_fiado_gs: number | null
  notas: string | null
  ativo: boolean
  created_at: string
}

export interface PdvCustomerOption {
  id: string
  source: 'pdv' | 'cadastro'
  nome: string
  doc: string | null
  doc_tipo?: string | null
  telefone: string | null
  ceps: string[]
}
export interface PdvCustomerSearch {
  items: PdvCustomerOption[]
  has_more: boolean
}

export interface PdvFiadoMovementResponse {
  id: string
  tipo: string
  valor_gs: number
  saldo_gs: number
  notas: string | null
  sale_id: string | null
  created_at: string
}

// ── PDV API ───────────────────────────────────────────────────────────────────

export const pdvAPI = {
  // Sales
  createSale: (data: PdvSaleCreate): Promise<PdvSaleResponse> =>
    api.post('/api/pdv/sales', data).then(r => r.data),
  listSales: (params?: Record<string, any>): Promise<PdvSaleListItem[]> =>
    api.get('/api/pdv/sales', { params }).then(r => r.data),
  getSale: (id: string): Promise<PdvSaleResponse> =>
    api.get(`/api/pdv/sales/${id}`).then(r => r.data),
  cancelSale: (id: string) =>
    api.post(`/api/pdv/sales/${id}/cancel`).then(r => r.data),

  // Clients / Fiado
  searchCustomers: (q: string, offset = 0): Promise<PdvCustomerSearch> =>
    api.get('/api/pdv/clients/search', { params: { q, offset } }).then(r => r.data),
  selectCustomer: (data: Pick<PdvCustomerOption, 'id' | 'source'>): Promise<PdvClienteResponse> =>
    api.post('/api/pdv/clients/select', data).then(r => r.data),
  getClients: (params?: Record<string, any>): Promise<PdvClienteResponse[]> =>
    api.get('/api/pdv/clients', { params }).then(r => r.data),
  createClient: (data: Partial<PdvClienteResponse>): Promise<PdvClienteResponse> =>
    api.post('/api/pdv/clients', data).then(r => r.data),
  updateClient: (id: string, data: Partial<PdvClienteResponse>): Promise<PdvClienteResponse> =>
    api.put(`/api/pdv/clients/${id}`, data).then(r => r.data),
  getClient: (id: string): Promise<PdvClienteResponse> =>
    api.get(`/api/pdv/clients/${id}`).then(r => r.data),
  getFiadoHistory: (id: string, params?: Record<string, any>): Promise<PdvFiadoMovementResponse[]> =>
    api.get(`/api/pdv/clients/${id}/fiado`, { params }).then(r => r.data),
  recordFiadoPayment: (id: string, data: { valor_gs: number; notas?: string }) =>
    api.post(`/api/pdv/clients/${id}/fiado/payment`, data).then(r => r.data),
}

export default api

export interface ReviewedMovementBatch {
  request_key: string
  confirmed: true
  items: { item_id: string; movement_type: 'entry' | 'exit' | 'adjustment' | 'transfer'; quantity: number;
    reason?: string; notes?: string; unit_cost?: number; location?: 'loja' | 'deposito'; location_from?: string; location_to?: string;
    expected_loja: number; expected_deposito: number; expected_total: number;
    expected_reserved_loja: number; expected_reserved_deposito: number }[]
}
