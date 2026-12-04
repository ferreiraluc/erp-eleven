<template>
  <section class="photo-apply">
    <button
      class="erp-button erp-button--secondary"
      :aria-expanded="opened"
      :disabled="working"
      @click="toggleOpen"
    >
      {{ tr('Aplicar foto em produtos ou grade') }}
    </button>
    <div v-if="opened" class="photo-apply__content">
      <p>{{ tr('Reutilize esta imagem aprovada, sem nova geração ou cobrança de IA.') }}</p>
      <p v-if="error" role="alert" class="photo-apply__error">{{ tr(error) }}</p>
      <p v-if="notice" role="status" class="photo-apply__notice">{{ notice }}</p>
      <p v-if="loading" role="status">{{ tr('Carregando itens...') }}</p>
      <template v-else>
        <label class="photo-apply__placement"
          >{{ tr('Usar como') }}
          <ErpSelect v-model="placement" :disabled="working" :label="tr('Usar como')">
            <option value="additional">{{ tr('Foto adicional') }}</option>
            <option value="primary">{{ tr('Foto principal') }}</option>
          </ErpSelect>
        </label>
        <p class="photo-apply__hint">
          {{
            tr(
              'Ao definir como principal, a foto anterior vai para as adicionais. Nenhuma foto será apagada.',
            )
          }}
        </p>
        <div class="photo-apply__actions">
          <button
            class="erp-button erp-button--secondary erp-button--sm"
            :disabled="working"
            @click="chooseSource"
          >
            {{ tr('Este produto') }}
          </button>
          <button
            v-if="gradeKey"
            class="erp-button erp-button--secondary erp-button--sm"
            :disabled="working || gradeTotal > 100"
            @click="chooseGrade(false)"
          >
            {{ tr('Toda a grade') }} · {{ gradeTotal }}
          </button>
          <button
            v-if="gradeKey"
            class="erp-button erp-button--secondary erp-button--sm"
            :disabled="working || gradeTotal > 100"
            @click="chooseGrade(true)"
          >
            {{ tr('Mesma cor da grade') }}
          </button>
        </div>
        <p v-if="gradeTotal > 100" class="photo-apply__hint">
          {{
            tr(
              'Esta grade ultrapassa 100 itens. Busque e selecione até 100 produtos por aplicação.',
            )
          }}
        </p>
        <form class="photo-apply__search" @submit.prevent="searchProducts(1)">
          <input
            v-model="search"
            :disabled="working"
            :placeholder="tr('Produto, marca ou código interno')"
            :aria-label="tr('Buscar outros produtos')"
          />
          <button
            type="submit"
            class="erp-button erp-button--secondary erp-button--sm"
            :disabled="working || searching"
          >
            {{ tr('Buscar') }}
          </button>
        </form>
        <p v-if="searching" role="status">{{ tr('Carregando itens...') }}</p>
        <div v-if="results.length" class="photo-apply__results">
          <label v-for="item in results" :key="item.id">
            <input
              type="checkbox"
              :checked="selected.has(item.id)"
              :disabled="working"
              @change="toggle(item)"
            />
            <span
              ><strong>{{ item.name }}</strong
              ><small>{{ item.color }} · {{ item.size }} · {{ item.inventory_code }}</small></span
            >
          </label>
        </div>
        <div v-if="total > 12" class="photo-apply__actions">
          <button
            class="erp-button erp-button--ghost erp-button--sm"
            :disabled="working || searching || page <= 1"
            @click="searchProducts(page - 1)"
          >
            {{ tr('Anterior') }}
          </button>
          <span>{{ page }}</span>
          <button
            class="erp-button erp-button--ghost erp-button--sm"
            :disabled="working || searching || page * 12 >= total"
            @click="searchProducts(page + 1)"
          >
            {{ tr('Próxima') }}
          </button>
        </div>
        <details class="photo-apply__selected" open>
          <summary>{{ tr('Conferir selecionados') }} · {{ selected.size }}</summary>
          <div v-for="item in selected.values()" :key="item.id">
            <span
              >{{ item.name
              }}<small>{{ item.color }} · {{ item.size }} · {{ item.inventory_code }}</small></span
            >
            <button
              class="erp-button erp-button--ghost erp-button--icon erp-button--sm"
              :disabled="working"
              :aria-label="tr('Remover') + ' ' + item.name"
              @click="toggle(item)"
            >
              ×
            </button>
          </div>
        </details>
        <button
          class="erp-button erp-button--secondary"
          :disabled="working || !selected.size"
          @click="prepare"
        >
          {{ tr('Conferir aplicação') }}
        </button>
        <section v-if="preview" class="photo-apply__preview">
          <strong>{{ tr('Produtos que receberão a foto') }}: {{ preview.ready_count }}</strong>
          <p
            v-if="preview.items.some((item) => item.status === 'ready' && item.different_color)"
            class="photo-apply__warning"
          >
            {{
              tr(
                'Há produtos de outra cor. Confira se esta mesma imagem representa todos os selecionados.',
              )
            }}
          </p>
          <ul>
            <li v-for="item in preview.items" :key="item.id">
              {{ item.name }} · {{ item.color }} · {{ item.size }}
              <strong>{{ statusLabel(item.status) }}</strong>
            </li>
          </ul>
          <p v-if="preview.skipped_count">
            {{ tr('Itens sem espaço ou que já possuem a foto serão preservados.') }}
          </p>
          <label class="photo-apply__confirm"
            ><input v-model="confirmed" type="checkbox" :disabled="working" />{{
              tr('Conferi os destinos e esta foto representa os produtos selecionados.')
            }}</label
          >
          <button
            class="erp-button erp-button--primary"
            :disabled="working || !confirmed || !preview.ready_count"
            @click="apply"
          >
            {{ tr('Aplicar foto') }} · {{ preview.ready_count }}
          </button>
        </section>
      </template>
    </div>
  </section>
</template>

<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import ErpSelect from '@/components/ui/ErpSelect.vue'
import { inventoryAPI } from '@/services/api'
import {
  productStudio,
  studioError,
  type StudioJob,
  type StudioPhotoTarget,
  type StudioPhotoPreview,
} from '@/services/productStudio'
import { useInventoryI18n } from './i18n'
const props = defineProps<{ job: StudioJob }>()
const emit = defineEmits<{ busy: [value: boolean]; applied: [] }>()
const { tr } = useInventoryI18n()
const opened = ref(false),
  loading = ref(false),
  working = ref(false),
  searching = ref(false)
const error = ref(''),
  notice = ref(''),
  gradeKey = ref<string | null>(null),
  gradeTotal = ref(0)
const gradeItems = ref<StudioPhotoTarget[]>([]),
  results = ref<StudioPhotoTarget[]>([])
const selected = ref(new Map<string, StudioPhotoTarget>()),
  search = ref(''),
  page = ref(1),
  total = ref(0)
const placement = ref<'primary' | 'additional'>('additional'),
  preview = ref<StudioPhotoPreview | null>(null),
  confirmed = ref(false)
let disposed = false,
  searchController: AbortController | undefined
function invalidate() {
  preview.value = null
  confirmed.value = false
  notice.value = ''
}
watch(placement, invalidate)
function select(items: StudioPhotoTarget[]) {
  selected.value = new Map(items.map((item) => [item.id, item]))
  invalidate()
}
function chooseSource() {
  select(gradeItems.value.filter((item) => item.id === props.job.item_id))
}
function chooseGrade(sameColor: boolean) {
  select(gradeItems.value.filter((item) => !sameColor || item.same_color))
}
function toggle(item: StudioPhotoTarget) {
  const next = new Map(selected.value)
  if (next.has(item.id)) next.delete(item.id)
  else if (next.size < 100) next.set(item.id, item)
  else {
    error.value = 'Selecione até 100 produtos por aplicação.'
    return
  }
  selected.value = next
  invalidate()
}
async function toggleOpen() {
  opened.value = !opened.value
  if (!opened.value || gradeItems.value.length) return
  loading.value = true
  error.value = ''
  try {
    const data = await productStudio.photoTargets(props.job.id)
    if (disposed) return
    gradeItems.value = data.items
    gradeKey.value = data.group_key
    gradeTotal.value = data.total
    // The source can be beyond the first 100 members of a large grade.
    if (!data.items.some((item) => item.id === props.job.item_id))
      gradeItems.value.push({ id: props.job.item_id, ...props.job.product })
    select(props.job.product.targets?.length ? props.job.product.targets : data.items.filter(item => item.id === props.job.item_id))
  } catch (e) {
    if (!disposed) error.value = studioError(e)
  } finally {
    loading.value = false
  }
}
async function searchProducts(nextPage = 1) {
  searchController?.abort()
  const controller = (searchController = new AbortController())
  searching.value = true
  error.value = ''
  try {
    const data = await inventoryAPI.getItems(
      {
        search: search.value,
        page: nextPage,
        page_size: 12,
        include_images: false,
        sort_by: 'created_at',
      },
      controller.signal,
    )
    if (disposed || controller.signal.aborted) return
    results.value = data.items.map((item) => ({
      id: item.id,
      name: item.name,
      color: item.color || null,
      size: item.size || null,
      inventory_code: item.inventory_code || item.sku_internal,
    }))
    total.value = data.total
    page.value = nextPage
  } catch (e) {
    if (!disposed && !controller.signal.aborted) error.value = studioError(e)
  } finally {
    if (searchController === controller) searching.value = false
  }
}
function setBusy(value: boolean) {
  working.value = value
  emit('busy', value)
}
async function prepare() {
  if (working.value || !selected.value.size) return
  setBusy(true)
  invalidate()
  error.value = ''
  try {
    const result = await productStudio.photoPreview(
      props.job.id,
      [...selected.value.keys()],
      placement.value,
    )
    if (!disposed) preview.value = result
  } catch (e) {
    if (!disposed) error.value = studioError(e)
  } finally {
    setBusy(false)
  }
}
async function apply() {
  if (!preview.value || !confirmed.value || working.value) return
  setBusy(true)
  error.value = ''
  try {
    const result = await productStudio.applyPhoto(props.job.id, preview.value.preview_token)
    if (disposed) return
    preview.value = null
    confirmed.value = false
    notice.value = tr('Foto aplicada em {count} produtos.', { count: result.applied_count })
    emit('applied')
  } catch (e) {
    if (!disposed) error.value = studioError(e)
  } finally {
    setBusy(false)
  }
}
function statusLabel(status: string) {
  return tr(
    (
      {
        ready: 'Receberá a foto',
        unchanged: 'Já possui a foto',
        full: 'Galeria cheia · preservado',
        needs_primary: 'Sem foto principal · preservado',
      } as Record<string, string>
    )[status] || status,
  )
}
onUnmounted(() => {
  disposed = true
  searchController?.abort()
})
</script>

<style scoped>
.photo-apply {
  margin-top: 1rem;
  border-top: 1px solid #e2e8f0;
  padding-top: 1rem;
}
.photo-apply__content {
  display: grid;
  gap: 0.8rem;
  margin-top: 1rem;
}
.photo-apply__content p {
  margin: 0;
}
.photo-apply__placement {
  display: grid;
  gap: 0.4rem;
}
.photo-apply__hint,
small {
  color: #64748b;
  font-size: 0.85rem;
}
small {
  display: block;
}
.photo-apply__actions,
.photo-apply__search {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  flex-wrap: wrap;
}
.photo-apply__search input {
  flex: 1;
  min-width: 140px;
  padding: 0.65rem;
  border: 1px solid #cbd5e1;
  border-radius: 0.7rem;
}
.photo-apply__results,
.photo-apply__selected {
  max-height: 230px;
  overflow: auto;
  border: 1px solid #e2e8f0;
  border-radius: 0.8rem;
}
.photo-apply__results label,
.photo-apply__selected div {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  padding: 0.6rem;
  border-bottom: 1px solid #eef2f7;
}
.photo-apply__results span,
.photo-apply__selected span {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.photo-apply__selected summary {
  padding: 0.6rem;
  cursor: pointer;
}
.photo-apply__preview {
  background: #f0f7ff;
  padding: 1rem;
  border-radius: 0.9rem;
  display: grid;
  gap: 0.8rem;
}
.photo-apply__preview ul {
  max-height: 210px;
  overflow: auto;
  padding-left: 1.2rem;
  margin: 0;
}
.photo-apply__preview li {
  padding: 0.3rem 0;
  overflow-wrap: anywhere;
}
.photo-apply__preview li strong {
  display: block;
  font-size: 0.8rem;
}
.photo-apply__confirm {
  display: flex;
  align-items: flex-start;
  gap: 0.6rem;
}
.photo-apply__error {
  color: #b91c1c;
}
.photo-apply__notice {
  color: #047857;
}
.photo-apply__warning {
  color: #92400e;
}
</style>
