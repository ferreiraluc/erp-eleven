<template>
  <div class="studio-page">
    <ModuleHeader :title="tr('Estúdio de produtos')">
      <button
        class="erp-button erp-button--secondary erp-button--sm"
        @click="$router.push('/inventory')"
      >
        {{ tr('Estoque') }}
      </button>
      <button
        class="erp-button erp-button--secondary erp-button--sm"
        :disabled="busy"
        @click="refresh"
      >
        {{ tr('Atualizar') }}
      </button>
    </ModuleHeader>
    <main>
      <div class="studio-intro">
        <div>
          <span class="eyebrow">ELEVEN · STUDIO</span>
          <h1>{{ tr('Seu produto, em cada detalhe') }}</h1>
          <p>
            {{
              tr(
                'Use as fotos reais como referência. Revise a imagem e escolha em quais produtos aplicá-la.',
              )
            }}
          </p>
        </div>
        <Sparkles :size="30" aria-hidden="true" />
      </div>
      <p v-if="error" class="studio-error" role="alert">{{ tr(error) }}</p>
      <p v-if="notice" class="studio-notice" role="status">{{ tr(notice) }}</p>
      <nav class="studio-tabs" :aria-label="tr('Estúdio de produtos')">
        <button
          v-for="option in tabs"
          :key="option.value"
          class="erp-control"
          :aria-pressed="tab === option.value"
          @click="changeTab(option.value)"
        >
          {{ tr(option.label) }}
        </button>
      </nav>
      <div v-if="tab === 'create'" class="studio-layout">
        <section class="studio-panel studio-settings">
          <h2>{{ tr('Como apresentar o produto') }}</h2>
          <div class="style-options">
            <label
              v-for="style in styleOptions"
              :key="style.value"
              :class="{ chosen: styles.includes(style.value) }"
              ><input
                v-model="styles"
                type="checkbox"
                :value="style.value"
                :disabled="busy"
              /><component :is="style.icon" :size="22" aria-hidden="true" /><span
                ><strong>{{ tr(style.label) }}</strong
                ><small>{{ tr(style.description) }}</small></span
              ></label
            >
          </div>
          <label class="studio-brief">{{ tr('Orientações para a imagem') }}<textarea v-model="instructions" rows="3" maxlength="1000" :disabled="busy" :placeholder="tr('Ex.: destacar o logo e a textura; fundo claro. Para outra cor, descreva a variação desejada.')" /></label>
          <p class="muted">{{ tr('Variações de cor são simulações. Confira a peça real antes de aplicar a foto ao catálogo.') }}</p>
          <label class="check-line"><input v-model="groupVariants" type="checkbox" :disabled="busy" />{{ tr('Uma geração por modelo e cor da mesma grade, para replicar nos tamanhos selecionados.') }}</label>
          <label class="budget-label"
            >{{ tr('Orçamento do lote · US$')
            }}<input
              v-model.number="budget"
              type="number"
              min="2"
              max="50"
              step="1"
              :disabled="busy"
          /></label>
          <p class="muted">
            {{
              tr(
                'Até US$ 50 por lote. A prévia usa uma reserva conservadora de US$ 2 por imagem; o custo medido aparece após a geração.',
              )
            }}
          </p>
          <p class="muted">
            {{
              tr(
                'Um produto com dois estilos gera duas imagens. A cobrança final é da OpenAI; o processamento para antes da próxima imagem se o orçamento não comportar a reserva.',
              )
            }}
          </p>
          <label class="check-line"
            ><input v-model="regenerate" type="checkbox" :disabled="busy" />{{
              tr('Gerar nova versão mesmo quando já houver uma imagem desse estilo')
            }}</label
          >
          <p v-if="status && !status.available" class="studio-error">
            {{ tr(studioError('edit_unavailable')) }}
          </p>
          <p v-if="status" class="muted">
            {{ status.model }} · {{ status.quality }} · {{ tr('Aguardando imagens') }}:
            {{ status.remaining_products }}
          </p>
          <button
            class="erp-button erp-button--secondary"
            :disabled="!canPrepare"
            @click="prepare(true)"
          >
            {{ tr('Preparar próximo lote do catálogo') }}
          </button>
          <small>{{
            tr('Completa os estilos que faltam nos produtos com foto, respeitando o orçamento.')
          }}</small>
          <p class="muted">
            {{
              tr(
                status?.archive_enabled
                  ? 'OneDrive conectado: imagens aprovadas serão arquivadas após verificação.'
                  : 'Armazenamento local do estúdio ativo. OneDrive ainda não configurado.',
              )
            }}
          </p>
          <p v-if="status?.archive_errors" class="studio-error">
            {{
              tr(
                'Algumas cópias no OneDrive falharam. As imagens continuam preservadas no servidor.',
              )
            }}
          </p>
        </section>
        <section class="studio-panel">
          <div class="panel-heading">
            <h2>
              {{ tr('Produtos selecionados') }} <small>{{ selected.size }}</small>
            </h2>
            <button
              class="erp-button erp-button--ghost erp-button--sm"
              :disabled="busy"
              @click="clearSelection"
            >
              {{ tr('Limpar') }}
            </button>
          </div>
          <form class="studio-search" @submit.prevent="searchProducts(1)">
            <input
              v-model="search"
              :placeholder="tr('Produto, marca ou código interno')"
              :aria-label="tr('Buscar produtos')"
            /><button type="submit" class="erp-button erp-button--secondary" :disabled="searching">
              {{ tr('Buscar') }}
            </button>
          </form>
          <p v-if="searching" role="status">{{ tr('Carregando itens...') }}</p>
          <div class="product-choices">
            <label v-for="item in products" :key="item.id"
              ><input
                type="checkbox"
                :checked="selected.has(item.id)"
                :disabled="busy"
                @change="toggleItem(item)"
              /><span
                ><strong>{{ item.name }}</strong
                ><small
                  >{{ item.color }} · {{ item.size }} ·
                  {{ item.inventory_code || item.sku_internal }}</small
                ></span
              ></label
            >
          </div>
          <div class="pager">
            <button
              class="erp-button erp-button--ghost erp-button--sm"
              :disabled="page <= 1 || searching"
              @click="searchProducts(page - 1)"
            >
              {{ tr('Anterior') }}</button
            ><span>{{ page }}</span
            ><button
              class="erp-button erp-button--ghost erp-button--sm"
              :disabled="page * 12 >= totalProducts || searching"
              @click="searchProducts(page + 1)"
            >
              {{ tr('Próxima') }}
            </button>
          </div>
          <details v-if="selected.size" class="selected-summary">
            <summary>{{ tr('Conferir selecionados') }} · {{ selected.size }}</summary>
            <p v-for="item in selected.values()" :key="item.id">
              {{ item.name }} <small>{{ item.color }} · {{ item.size }}</small
              ><button
                :aria-label="tr('Remover') + ' ' + item.name"
                class="erp-button erp-button--ghost erp-button--sm"
                :disabled="busy"
                @click="toggleItem(item)"
              >
                ×
              </button>
            </p>
          </details>
          <button class="erp-button erp-button--secondary" :disabled="busy || !selected.size || selected.size > 100" @click="managePhotos">{{ tr('Editar e unificar fotos selecionadas') }}</button>
          <section v-if="selected.size === 1" class="references-panel">
            <h3>{{ tr('Mais detalhes deste produto') }}</h3>
            <p class="muted">
              {{
                tr(
                  'As fotos cadastradas já serão usadas. Adicione até 4 closes de logos, tecido e acabamento do mesmo produto e da mesma cor.',
                )
              }}
            </p>
            <div class="reference-strip">
              <figure v-for="(photo, index) in references" :key="index">
                <img :src="photo" :alt="tr('Foto de referência')" /><button
                  :disabled="busy"
                  :aria-label="tr('Remover foto')"
                  @click="references.splice(index, 1)"
                >
                  ×
                </button>
              </figure>
            </div>
            <div class="button-row">
              <button
                class="erp-button erp-button--secondary erp-button--sm"
                :disabled="busy || references.length >= 4"
                @click="chooseReferences('photos')"
              >
                {{ tr('Adicionar fotos') }}</button
              ><button
                class="erp-button erp-button--secondary erp-button--sm"
                :disabled="busy || references.length >= 4"
                @click="chooseReferences('camera')"
              >
                {{ tr('Câmera') }}
              </button>
            </div>
          </section>
          <button
            class="erp-button erp-button--primary prepare-selected"
            :disabled="!canPrepare || !selected.size"
            @click="prepare(false)"
          >
            {{ tr('Conferir lote selecionado') }}
          </button>
        </section>
      </div>
      <section v-if="batch" class="studio-panel batch-panel">
        <div class="panel-heading">
          <h2>{{ tr('Lote de imagens') }} · {{ stateLabel(batch.status) }}</h2>
          <button
            class="erp-button erp-button--ghost erp-button--sm"
            :disabled="busy"
            @click="batch = null"
          >
            {{ tr('Fechar') }}
          </button>
        </div>
        <div class="batch-totals">
          <span>{{ batch.jobs.length }} {{ tr('imagens') }}</span
          ><span>{{ tr('Reserva') }}: {{ usd(batch.estimated_usd) }}</span
          ><span
            >{{ tr('Custo medido') }}: {{ usd(batch.actual_usd)
            }}<small v-if="batch.unmeasured_calls">
              · {{ batch.unmeasured_calls }} {{ tr('sem medição confirmada') }}</small
            ></span
          >
        </div>
        <div class="batch-jobs">
          <div v-for="job in batch.jobs" :key="job.id">
            <span
              >{{ job.product.name
              }}<small
                >{{ job.product.color }} · {{ styleLabel(job.style) }} · {{ job.reference_count }}
                {{ tr('referências') }} · {{ job.product.targets?.length || 1 }} {{ tr('produtos para aplicar após revisão') }}</small
              ></span
            ><span>{{ stateLabel(job.status) }}</span>
            <p v-if="job.error_code" class="studio-error">{{ tr(studioError(job.error_code)) }}</p>
          </div>
        </div>
        <template v-if="batch.status === 'draft'"
          ><label class="check-line"
            ><input v-model="confirmed" type="checkbox" :disabled="busy" />{{
              tr(
                'Conferi os produtos e autorizo estas gerações pagas dentro do orçamento informado.',
              )
            }}</label
          >
          <p class="muted">
            {{
              tr(
                'A IA pode alterar detalhes. Nenhuma imagem será aplicada ao produto antes da sua revisão.',
              )
            }}
          </p>
          <button
            class="erp-button erp-button--primary"
            :disabled="busy || !confirmed"
            @click="startBatch"
          >
            {{ tr('Iniciar lote') }}
          </button></template
        >
        <p v-if="batch.status === 'running'" role="status">
          {{ tr('A fila continua no servidor. Você pode sair desta tela e voltar para revisar.') }}
        </p>
        <button
          v-if="['draft', 'running', 'paused'].includes(batch.status)"
          class="erp-button erp-button--ghost"
          :disabled="busy"
          @click="cancelBatch"
        >
          {{ tr('Cancelar imagens ainda não iniciadas') }}
        </button>
      </section>
      <section v-if="tab !== 'create'" class="studio-panel">
        <div class="panel-heading">
          <h2>
            {{
              tr(
                tab === 'approved'
                  ? 'Banco de imagens aprovadas'
                  : tab === 'all'
                    ? 'Histórico de gerações'
                    : 'Compare antes de aprovar',
              )
            }}
          </h2>
          <span>{{ totalJobs }}</span>
        </div>
        <p v-if="!jobs.length" class="empty-state">{{ tr('Nenhuma imagem nesta lista.') }}</p>
        <div class="studio-results">
          <article v-for="job in jobs" :key="job.id">
            <button
              class="result-image"
              :disabled="!['review', 'approved'].includes(job.status)"
              @click="openReview(job)"
            >
              <img
                v-if="job.thumbnail"
                :src="job.thumbnail"
                :alt="job.product.name"
                loading="lazy"
              /><ImageIcon v-else :size="32" aria-hidden="true" /><span>{{
                styleLabel(job.style)
              }}</span></button
            ><strong>{{ job.product.name }}</strong
            ><small>{{ job.product.color }} · {{ job.product.inventory_code }}</small>
            <div class="result-meta">
              <span>{{ stateLabel(job.status) }}</span
              ><span>{{
                job.actual_usd === null ? tr('Custo não confirmado') : usd(job.actual_usd)
              }}</span>
            </div>
            <p v-if="job.error_code" class="studio-error">{{ tr(studioError(job.error_code)) }}</p>
            <button
              v-if="['review', 'approved'].includes(job.status)"
              class="erp-button erp-button--secondary erp-button--sm"
              @click="openReview(job)"
            >
              {{ tr(job.status === 'review' ? 'Comparar e revisar' : 'Ver e baixar') }}
            </button>
          </article>
        </div>
        <div class="pager">
          <button
            class="erp-button erp-button--ghost erp-button--sm"
            :disabled="jobPage <= 1 || busy"
            @click="loadJobs(jobPage - 1)"
          >
            {{ tr('Anterior') }}</button
          ><span>{{ jobPage }}</span
          ><button
            class="erp-button erp-button--ghost erp-button--sm"
            :disabled="jobPage * 12 >= totalJobs || busy"
            @click="loadJobs(jobPage + 1)"
          >
            {{ tr('Próxima') }}
          </button>
        </div>
      </section>
      <details class="studio-panel history-panel">
        <summary>{{ tr('Lotes recentes') }}</summary>
        <button
          v-for="entry in history"
          :key="entry.id"
          class="history-row"
          @click="loadBatch(entry.id)"
        >
          <span>{{ formatDateTime(entry.created_at) }}</span
          ><span>{{ stateLabel(entry.status) }} · {{ usd(entry.estimated_usd) }}</span>
        </button>
      </details>
    </main>
    <input
      ref="fileInput"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      multiple
      hidden
      @change="addFiles"
    />
    <input
      ref="cameraInput"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      capture="environment"
      hidden
      @change="addFiles"
    />
    <BulkEditModal v-if="editingPhotos" :items="photoItems" initial-field="photo" @close="editingPhotos = false" @saved="photosSaved" />
    <Teleport to="body"
      ><div v-if="reviewJob" class="studio-overlay erp-dialog-backdrop" @click.self="closeReview">
        <section
          v-erp-dialog
          class="erp-dialog studio-review"
          role="dialog"
          aria-modal="true"
          :aria-label="reviewJob.product.name"
        >
          <header class="erp-dialog__header">
            <div>
              <h2>{{ reviewJob.product.name }}</h2>
              <small>{{ styleLabel(reviewJob.style) }} · {{ reviewJob.product.color }}</small>
            </div>
            <button
              data-dialog-close
              class="erp-button erp-button--ghost erp-button--icon"
              :disabled="busy"
              :aria-label="tr('Fechar')"
              @click="closeReview"
            >
              ×
            </button>
          </header>
          <div class="erp-dialog__body">
            <p v-if="reviewLoading" role="status">{{ tr('Carregando fotos...') }}</p>
            <p v-if="reviewError" class="studio-error" role="alert">{{ tr(reviewError) }}</p>
            <div class="review-comparison">
              <figure>
                <img
                  v-if="originals[originalIndex]"
                  :src="originals[originalIndex]"
                  :alt="tr('Original')"
                />
                <figcaption>{{ tr('Original') }}</figcaption>
                <div class="reference-strip">
                  <button
                    v-for="(photo, index) in originals"
                    :key="index"
                    :aria-label="tr('Foto de referência') + ' ' + (index + 1)"
                    :aria-pressed="originalIndex === index"
                    @click="originalIndex = index"
                  >
                    <img :src="photo" alt="" />
                  </button>
                </div>
              </figure>
              <figure>
                <img v-if="reviewUrl" :src="reviewUrl" :alt="tr('Imagem gerada por IA')" />
                <figcaption>{{ tr('Imagem gerada por IA') }}</figcaption>
                <button
                  class="erp-button erp-button--secondary erp-button--sm"
                  :disabled="!reviewUrl"
                  @click="downloadReview"
                >
                  {{ tr('Baixar imagem') }}
                </button>
              </figure>
            </div>
            <p class="muted">
              {{
                tr(
                  'Confira letras do logo, estampa, cor, costuras, botões e proporções. Detalhes invisíveis nas referências não podem ser garantidos.',
                )
              }}
            </p>
            <label v-if="reviewJob.status === 'review'" class="check-line"
              ><input
                v-model="reviewed"
                type="checkbox"
                :disabled="busy || reviewLoading || !!reviewError"
              />{{
                tr('Comparei com as fotos reais e esta imagem representa corretamente o produto.')
              }}</label
            >
            <StudioPhotoApply
              v-if="reviewJob.status === 'approved'"
              :key="reviewJob.id"
              :job="reviewJob"
              @busy="busy = $event"
              @applied="refresh"
            />
          </div>
          <footer v-if="reviewJob.status === 'review'" class="erp-dialog__footer">
            <button
              class="erp-button erp-button--ghost"
              :disabled="busy || reviewLoading"
              @click="decide('reject')"
            >
              {{ tr('Descartar geração') }}</button
            ><button
              class="erp-button erp-button--primary"
              :disabled="busy || reviewLoading || !reviewed || !!reviewError"
              @click="decide('approve')"
            >
              {{ tr('Adicionar como foto secundária') }}
            </button>
          </footer>
        </section>
      </div></Teleport
    >
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { Sparkles, Shirt, Frame, Image as ImageIcon } from 'lucide-vue-next'
import { shareNativeImage, usesNativeFiles } from '@/services/nativeFiles'
import { formatDateTime } from '@/utils/datetime'
import ModuleHeader from '@/components/ModuleHeader.vue'
import BulkEditModal from '@/components/inventory/BulkEditModal.vue'
import StudioPhotoApply from '@/components/inventory/StudioPhotoApply.vue'
import { vErpDialog } from '@/directives/erpDialog'
import { useInventoryI18n } from '@/components/inventory/i18n'
import { inventoryAPI, type InventoryItem } from '@/services/api'
import { prepareGalleryFile } from '@/services/productGallery'
import {
  nativePhotoSession,
  selectNativePhotos,
  usesNativePhotos,
  type NativePhotoSource,
} from '@/services/nativePhotos'
import {
  productStudio,
  studioError,
  type StudioStyle,
  type StudioStatus,
  type StudioBatch,
  type StudioJob,
  type StudioBatchSummary,
} from '@/services/productStudio'

const { tr } = useInventoryI18n()
const tabs = [
  { value: 'create', label: 'Criar imagens' },
  { value: 'review', label: 'Revisar' },
  { value: 'approved', label: 'Aprovadas' },
  { value: 'all', label: 'Histórico' },
]
const styleOptions: {
  value: StudioStyle
  label: string
  description: string
  icon: typeof Shirt
}[] = [
  {
    value: 'hanger',
    label: 'No cabide',
    description: 'Produto inteiro · fundo branco',
    icon: Shirt,
  },
  {
    value: 'ghost',
    label: 'Manequim invisível',
    description: 'Volume natural · fundo branco',
    icon: Shirt,
  },
  {
    value: 'wall',
    label: 'Boiserie',
    description: 'Cabide · parede neutra com molduras',
    icon: Frame,
  },
]
const tab = ref('create'),
  styles = ref<StudioStyle[]>(['hanger']),
  budget = ref(50),
  regenerate = ref(false)
const instructions = ref(''), groupVariants = ref(true), editingPhotos = ref(false), photoItems = ref<InventoryItem[]>([])
const status = ref<StudioStatus>(),
  batch = ref<StudioBatch | null>(null),
  history = ref<StudioBatchSummary[]>([])
const selected = ref(new Map<string, InventoryItem>()),
  products = ref<InventoryItem[]>([]),
  search = ref(''),
  page = ref(1),
  totalProducts = ref(0)
const jobs = ref<StudioJob[]>([]),
  totalJobs = ref(0),
  jobPage = ref(1),
  busy = ref(false),
  searching = ref(false),
  confirmed = ref(false)
const error = ref(''),
  notice = ref(''),
  references = ref<string[]>([]),
  fileInput = ref<HTMLInputElement>(),
  cameraInput = ref<HTMLInputElement>()
const reviewJob = ref<StudioJob | null>(null),
  reviewUrl = ref(''),
  originals = ref<string[]>([]),
  originalIndex = ref(0),
  reviewed = ref(false),
  reviewLoading = ref(false),
  reviewError = ref('')
let disposed = false,
  poll: ReturnType<typeof setTimeout> | undefined,
  searchTimer: ReturnType<typeof setTimeout> | undefined
let searchController: AbortController | undefined,
  reviewController: AbortController | undefined,
  jobRevision = 0
let preparation: { signature: string; key: string } | undefined
const canPrepare = computed(
  () =>
    !busy.value &&
    !!status.value?.available &&
    styles.value.length > 0 &&
    Number.isFinite(budget.value) &&
    budget.value >= 2 &&
    budget.value <= 50,
)
const usd = (value: number) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(value)
const styleLabel = (value: string) =>
  tr(styleOptions.find((s) => s.value === value)?.label || value)
function stateLabel(value: string) {
  return tr(
    (
      {
        draft: 'Prévia',
        queued: 'Na fila',
        generating: 'Gerando',
        review: 'Revisar',
        approved: 'Aprovada',
        rejected: 'Descartada',
        failed: 'Não gerada',
        uncertain: 'Resultado não confirmado',
        cancelled: 'Cancelado',
        running: 'Processando',
        completed: 'Concluído',
        paused: 'Pausado',
      } as Record<string, string>
    )[value] || value,
  )
}
function toggleItem(item: InventoryItem) {
  if (busy.value) return
  const next = new Map(selected.value)
  if (next.has(item.id)) next.delete(item.id)
  else if (next.size < 100) next.set(item.id, item)
  selected.value = next
  references.value = []
}
function clearSelection() {
  selected.value = new Map()
  references.value = []
}
async function searchProducts(nextPage = 1) {
  searchController?.abort()
  const controller = (searchController = new AbortController())
  searching.value = true
  try {
    const result = await inventoryAPI.getItems(
      {
        search: search.value,
        page: nextPage,
        page_size: 12,
        include_images: false,
        sort_by: 'created_at',
      },
      controller.signal,
    )
    if (!disposed && !controller.signal.aborted) {
      products.value = result.items
      totalProducts.value = result.total
      page.value = nextPage
    }
  } catch (e) {
    if (!disposed && !controller.signal.aborted) error.value = studioError(e)
  } finally {
    if (!disposed && searchController === controller) searching.value = false
  }
}
watch(search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => searchProducts(1), 350)
})
async function loadJobs(nextPage = 1) {
  const revision = ++jobRevision
  try {
    const result = await productStudio.jobs(tab.value === 'create' ? 'review' : tab.value, nextPage)
    if (!disposed && revision === jobRevision) {
      jobs.value = result.jobs
      totalJobs.value = result.total
      jobPage.value = nextPage
    }
  } catch (e) {
    if (!disposed && revision === jobRevision) error.value = studioError(e)
  }
}
function changeTab(value: string) {
  tab.value = value
  if (value !== 'create') void loadJobs(1)
}
async function refresh() {
  try {
    const [state, batches] = await Promise.all([productStudio.status(), productStudio.batches()])
    if (disposed) return
    status.value = state
    history.value = batches
    if (batch.value) batch.value = await productStudio.batch(batch.value.id)
    if (tab.value !== 'create') await loadJobs(jobPage.value)
  } catch (e) {
    if (!disposed) error.value = studioError(e)
  }
}
async function loadBatch(id: string) {
  try {
    const value = await productStudio.batch(id)
    if (!disposed) {
      batch.value = value
      confirmed.value = false
    }
  } catch (e) {
    error.value = studioError(e)
  }
}
async function managePhotos() {
  if (busy.value || !selected.value.size || selected.value.size > 100) return
  busy.value = true; error.value = ''
  try {
    const values: InventoryItem[] = []
    // Full originals are fetched only by the photo editor when needed.
    for (const item of selected.value.values()) values.push(item)
    photoItems.value = values; editingPhotos.value = true
  } finally { busy.value = false }
}
async function photosSaved() { editingPhotos.value = false; await searchProducts(page.value); await refresh() }
async function prepare(nextMissing: boolean) {
  if (!canPrepare.value) return
  busy.value = true
  error.value = ''
  notice.value = ''
  const payload = {
    item_ids: nextMissing ? [] : [...selected.value.keys()],
    next_missing: nextMissing,
    styles: [...styles.value],
    budget_usd: budget.value,
    references: nextMissing ? [] : references.value,
    regenerate: regenerate.value,
    instructions: instructions.value,
    group_variants: groupVariants.value,
  }
  const signature = JSON.stringify(payload)
  if (preparation?.signature !== signature) preparation = { signature, key: crypto.randomUUID() }
  try {
    const result = await productStudio.prepare({ ...payload, request_key: preparation.key })
    if (!disposed) {
      batch.value = result
      confirmed.value = false
      preparation = undefined
      await refresh()
    }
  } catch (e) {
    if (!disposed) error.value = studioError(e)
  } finally {
    if (!disposed) busy.value = false
  }
}
async function startBatch() {
  if (!batch.value || busy.value || !confirmed.value) return
  busy.value = true
  error.value = ''
  try {
    batch.value = await productStudio.start(batch.value.id)
    await refresh()
  } catch (e) {
    error.value = studioError(e)
  } finally {
    busy.value = false
  }
}
async function cancelBatch() {
  if (!batch.value || busy.value) return
  busy.value = true
  try {
    batch.value = await productStudio.cancel(batch.value.id)
    await refresh()
  } catch (e) {
    error.value = studioError(e)
  } finally {
    busy.value = false
  }
}
async function chooseReferences(source: NativePhotoSource) {
  if (busy.value) return
  if (!usesNativePhotos()) {
    ;(source === 'camera' ? cameraInput : fileInput).value?.click()
    return
  }
  const selectionKey = [...selected.value.keys()].join()
  busy.value = true
  try {
    const currentSession = nativePhotoSession(() => !disposed)
    const files = await selectNativePhotos(source, {
      limit: 4 - references.value.length,
      isCurrent: () =>
        !disposed && currentSession() && selectionKey === [...selected.value.keys()].join(),
    })
    for (const file of files) {
      const photo = await prepareGalleryFile(file)
      if (
        !disposed &&
        selectionKey === [...selected.value.keys()].join() &&
        references.value.length < 4
      )
        references.value.push(photo)
    }
  } catch (e) {
    error.value = studioError(e)
  } finally {
    busy.value = false
  }
}
async function addFiles(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || []).slice(0, 4 - references.value.length)
  input.value = ''
  busy.value = true
  try {
    for (const file of files) {
      const photo = await prepareGalleryFile(file)
      if (!disposed) references.value.push(photo)
    }
  } catch {
    error.value = studioError('invalid_image')
  } finally {
    busy.value = false
  }
}
let reviewBlob: Blob | null = null
async function openReview(job: StudioJob) {
  if (busy.value) return
  closeReview()
  reviewJob.value = job
  reviewLoading.value = true
  reviewError.value = ''
  reviewed.value = false
  originalIndex.value = 0
  const controller = (reviewController = new AbortController())
  try {
    const [image, sources] = await Promise.all([
      productStudio.image(job.id, controller.signal),
      productStudio.references(job.id, controller.signal),
    ])
    if (disposed || controller.signal.aborted) return
    reviewBlob = image
    reviewUrl.value = URL.createObjectURL(image)
    originals.value = sources.photos
    if (!sources.current && job.status === 'review')
      reviewError.value = studioError('source_changed')
  } catch (e) {
    if (!disposed && !controller.signal.aborted) reviewError.value = studioError(e)
  } finally {
    if (!disposed && reviewController === controller) reviewLoading.value = false
  }
}
function closeReview() {
  if (busy.value) return
  reviewController?.abort()
  if (reviewUrl.value) URL.revokeObjectURL(reviewUrl.value)
  reviewUrl.value = ''
  reviewBlob = null
  reviewJob.value = null
  originals.value = []
}
async function downloadReview() {
  if (!reviewJob.value || !reviewUrl.value || !reviewBlob || busy.value) return
  const name = `eleven-${reviewJob.value.product.inventory_code}-${reviewJob.value.style}.jpg`
  if (usesNativeFiles()) {
    const id = reviewJob.value.id
    busy.value = true
    try {
      await shareNativeImage(
        new File([reviewBlob], name, { type: 'image/jpeg' }),
        () => !disposed && reviewJob.value?.id === id,
      )
    } catch {
      reviewError.value = tr('Não foi possível exportar a imagem. Tente novamente.')
    } finally {
      busy.value = false
    }
  } else {
    const link = document.createElement('a')
    link.href = reviewUrl.value
    link.download = name
    link.click()
  }
}
async function decide(decision: 'approve' | 'reject') {
  if (!reviewJob.value || busy.value || (decision === 'approve' && !reviewed.value)) return
  busy.value = true
  reviewError.value = ''
  try {
    const result = await productStudio.review(reviewJob.value, decision)
    busy.value = false
    if (decision === 'approve') reviewJob.value = result
    else closeReview()
    notice.value =
      decision === 'approve'
        ? 'Foto secundária adicionada. A principal foi preservada.'
        : 'Geração descartada. As originais foram preservadas.'
    await refresh()
  } catch (e) {
    reviewError.value = studioError(e)
  } finally {
    busy.value = false
  }
}
function schedulePoll() {
  poll = setTimeout(async () => {
    if (!disposed && !document.hidden && !busy.value && !reviewJob.value) await refresh()
    if (!disposed) schedulePoll()
  }, 10000)
}
onMounted(async () => {
  const ids = Array.isArray(window.history.state?.studioItemIds)
    ? window.history.state.studioItemIds.filter((v: unknown) => typeof v === 'string').slice(0, 100)
    : []
  if (ids.length) {
    try {
      for (let offset = 0; offset < ids.length && !disposed; offset += 4) {
        const items = await Promise.all(
          ids.slice(offset, offset + 4).map((id: string) => inventoryAPI.getItemForSale(id)),
        )
        if (!disposed) for (const item of items) selected.value.set(item.id, item)
      }
    } catch (e) {
      error.value = studioError(e)
    }
  }
  if (!disposed) {
    await Promise.all([refresh(), searchProducts()])
    schedulePoll()
  }
})
onUnmounted(() => {
  disposed = true
  clearTimeout(poll)
  clearTimeout(searchTimer)
  searchController?.abort()
  reviewController?.abort()
  if (reviewUrl.value) URL.revokeObjectURL(reviewUrl.value)
})
</script>

<style scoped>
.studio-brief { display: grid; gap: .4rem; margin: 1rem 0; }
.studio-brief textarea { width: 100%; box-sizing: border-box; padding: .7rem; border: 1px solid #cbd5e1; border-radius: 10px; }
.studio-page {
  background: #f7f9fc;
  min-height: 100dvh;
  color: #172033;
}
.studio-page main {
  max-width: 1180px;
  margin: auto;
  padding: 22px;
  display: grid;
  gap: 18px;
}
.studio-intro {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 18px;
  padding: 12px 4px;
}
.eyebrow {
  font-size: 11px;
  letter-spacing: 0.2em;
  font-weight: 700;
  color: #6466bd;
}
h1 {
  font-size: clamp(23px, 3vw, 32px);
  letter-spacing: -0.03em;
  margin: 7px 0;
}
h2 {
  font-size: 17px;
  margin: 0 0 14px;
}
h3 {
  font-size: 14px;
}
.studio-intro p,
.muted,
small {
  color: #64748b;
  font-size: 12px;
  line-height: 1.6;
}
.studio-tabs {
  display: flex;
  gap: 6px;
  overflow: auto;
}
.studio-tabs button {
  border: 1px solid #d6deeb;
  border-radius: 999px;
  padding: 9px 17px;
  background: #fff;
  white-space: nowrap;
}
.studio-tabs [aria-pressed='true'] {
  background: #e9edff;
  border-color: #99a9f7;
  color: #3047ad;
}
.studio-layout {
  display: grid;
  grid-template-columns: minmax(270px, 0.8fr) minmax(0, 1.2fr);
  gap: 18px;
}
.studio-panel {
  border: 1px solid #e0e7f0;
  border-radius: 18px;
  padding: 20px;
  background: #fff;
}
.studio-settings {
  display: flex;
  flex-direction: column;
  gap: 13px;
  align-self: start;
}
.studio-settings > p { margin: 0; }
.studio-brief textarea { font: inherit; }
.style-options {
  display: grid;
  gap: 8px;
}
.style-options label {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px;
  border: 1px solid #dce3ed;
  border-radius: 13px;
  cursor: pointer;
}
.style-options label.chosen {
  background: #f0f4ff;
  border-color: #a4b7f5;
}
.style-options strong,
.style-options small {
  display: block;
}
.style-options strong {
  font-size: 14px;
}
.budget-label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
  font-weight: 600;
}
.budget-label input {
  max-width: 100px;
}
.studio-page input:not([type='checkbox']) {
  border: 1px solid #cdd7e6;
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 16px;
  min-width: 0;
  background: white;
}
.check-line {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12px;
  line-height: 1.5;
  margin: 10px 0;
}
.check-line input,
.style-options input,
.product-choices input {
  accent-color: #315fda;
  flex-shrink: 0;
}
.panel-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.panel-heading h2 {
  margin: 0;
}
.studio-search {
  display: flex;
  gap: 8px;
  margin: 15px 0;
}
.studio-search input {
  flex: 1;
}
.product-choices {
  display: grid;
}
.product-choices label {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 2px;
  border-bottom: 1px solid #eef1f6;
  cursor: pointer;
}
.product-choices strong {
  display: block;
  font-size: 13px;
}
.product-choices small {
  display: block;
}
.pager {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  margin: 12px 0;
  font-size: 12px;
}
.selected-summary {
  font-size: 12px;
  border-radius: 10px;
  padding: 10px;
  background: #f8fafc;
  margin: 10px 0;
}
.selected-summary p {
  display: flex;
  align-items: center;
  gap: 8px;
}
.prepare-selected {
  width: 100%;
  margin-top: 14px;
}
.references-panel {
  padding-top: 8px;
}
.reference-strip {
  display: flex;
  gap: 6px;
  overflow: auto;
  margin: 10px 0;
}
.reference-strip figure {
  margin: 0;
  position: relative;
  flex-shrink: 0;
}
.reference-strip img {
  width: 64px;
  height: 64px;
  object-fit: contain;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
}
.reference-strip figure button {
  position: absolute;
  right: 1px;
  top: 1px;
  background: white;
  border-radius: 50%;
  width: 24px;
  height: 24px;
}
.reference-strip button {
  background: white;
  border-radius: 8px;
}
.reference-strip button[aria-pressed='true'] {
  outline: 2px solid #6387eb;
}
.button-row {
  display: flex;
  gap: 8px;
}
.batch-totals {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin: 15px 0;
  font-size: 13px;
}
.batch-jobs {
  max-height: 260px;
  overflow: auto;
  margin: 12px 0;
}
.batch-jobs > div {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 10px;
  padding: 10px;
  border-bottom: 1px solid #eef1f6;
  font-size: 12px;
}
.batch-jobs small {
  display: block;
}
.batch-jobs p {
  width: 100%;
  margin: 0;
}
.studio-error {
  padding: 10px 12px;
  background: #fff3f3;
  color: #a62e3b;
  border-radius: 10px;
  font-size: 13px;
  overflow-wrap: anywhere;
}
.studio-notice {
  background: #eaf8f0;
  color: #1c7254;
  padding: 12px;
  border-radius: 12px;
  font-size: 13px;
}
.studio-results {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  margin: 18px 0;
}
.studio-results article {
  display: flex;
  flex-direction: column;
  gap: 7px;
  border: 1px solid #e5eaf2;
  border-radius: 14px;
  padding: 10px;
  min-width: 0;
}
.studio-results article > strong {
  font-size: 13px;
  overflow-wrap: anywhere;
}
.result-image {
  position: relative;
  border-radius: 10px;
  background: #f5f7fa;
  aspect-ratio: 1;
  display: grid;
  place-items: center;
  width: 100%;
}
.result-image img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  border-radius: 10px;
}
.result-image span {
  position: absolute;
  bottom: 7px;
  left: 7px;
  background: #fffffff0;
  border: 1px solid #e2e8f0;
  padding: 4px 8px;
  border-radius: 999px;
  font-size: 10px;
}
.result-meta {
  display: flex;
  justify-content: space-between;
  gap: 7px;
  font-size: 11px;
  color: #64748b;
}
.history-panel summary {
  cursor: pointer;
  font-size: 13px;
  font-weight: 600;
}
.history-row {
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  width: 100%;
  padding: 13px 0;
  border-bottom: 1px solid #edf1f7;
  font-size: 12px;
  background: white;
}
.empty-state {
  text-align: center;
  color: #64748b;
  padding: 36px;
}
.studio-overlay {
  position: fixed;
  inset: 0;
  z-index: 12000;
  display: grid;
  place-items: center;
  padding: 16px;
  background: #0f172a80;
}
.studio-review {
  width: min(1000px, 100%);
  max-height: 94dvh;
}
.review-comparison {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 14px;
}
.review-comparison figure {
  margin: 0;
  min-width: 0;
}
.review-comparison figure > img {
  width: 100%;
  max-height: 55dvh;
  object-fit: contain;
  border-radius: 10px;
  border: 1px solid #e3e9f2;
}
.review-comparison figcaption {
  font-size: 12px;
  color: #64748b;
  margin: 8px 0;
}
.studio-review footer {
  gap: 10px;
  flex-wrap: wrap;
}
@media (max-width: 760px) {
  .studio-page main {
    padding: 12px;
    gap: 12px;
  }
  .studio-layout {
    grid-template-columns: 1fr;
  }
  .studio-panel {
    padding: 15px;
    border-radius: 14px;
  }
  .studio-results {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .studio-tabs button {
    padding: 8px 12px;
    font-size: 12px;
  }
  .studio-overlay {
    padding: 8px;
  }
  .review-comparison {
    gap: 8px;
  }
  .studio-review .erp-dialog__header h2 {
    font-size: 16px;
  }
  .studio-review footer .erp-button {
    flex: 1;
    font-size: 12px;
  }
  .studio-intro p {
    font-size: 13px;
  }
  .batch-totals {
    font-size: 12px;
  }
  .reference-strip img {
    width: 48px;
    height: 48px;
  }
}
</style>
