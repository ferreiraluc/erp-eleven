<template>
  <Teleport to="body">
    <div class="erp-dialog-backdrop grades-backdrop" @click.self="close">
      <section v-erp-dialog class="erp-dialog erp-dialog--lg grades-dialog">
        <header class="erp-dialog__header">
          <h2>{{ tr('Editar grades') }}</h2>
          <button
            data-dialog-close
            :disabled="busy"
            class="erp-button erp-button--secondary erp-button--icon"
            :aria-label="tr('Fechar')"
            @click="close"
          >
            ×
          </button>
        </header>
        <div class="erp-dialog__body grades-body">
          <p v-if="error" role="alert" class="grades-error">{{ error }}</p>
          <template v-if="preview">
            <h3>{{ tr('Conferir vínculos') }} · {{ preview.target_group_key }}</h3>
            <p>{{ tr('Estoque, fotos e histórico dos produtos são preservados.') }}</p>
            <ul>
              <li v-for="item in preview.items" :key="item.id">
                {{ item.name }} · {{ item.color }} · {{ item.size }}
              </li>
            </ul>
            <p v-for="group in preview.source_groups" :key="group.group_key">
              {{ group.group_key }}: {{ group.moving_count }} {{ tr('itens') }} →
              {{ preview.target_group_key }} · {{ group.remaining_count }} {{ tr('permanecem') }}
            </p>
            <p v-for="warning in preview.warnings" :key="warning" class="grades-error">
              {{ warning }}
            </p>
            <label v-if="!pending"
              ><input type="checkbox" v-model="confirmed" :disabled="busy" />
              {{ tr('Conferi os produtos e os vínculos da grade.') }}</label
            >
          </template>
          <template v-else>
            <nav class="grades-tabs">
              <button class="erp-control" :aria-pressed="tab === 'groups'" @click="tab = 'groups'">
                {{ tr('Grades cadastradas') }}</button
              ><button
                class="erp-control"
                :aria-pressed="tab === 'products'"
                @click="tab = 'products'"
              >
                {{ tr('Organizar produtos') }} · {{ selected.size }}
              </button>
            </nav>
            <form class="grades-search" @submit.prevent="load">
              <input
                v-model="search"
                type="search"
                :aria-label="tr('Buscar')"
                :placeholder="tr('Nome, modelo ou código')"
              /><button type="submit" class="erp-button erp-button--secondary" :disabled="loading">
                {{ tr('Buscar') }}
              </button>
            </form>
            <p v-if="loading" role="status">{{ tr('Carregando...') }}</p>
            <template v-if="tab === 'groups'">
              <p class="muted">
                {{
                  tr(
                    'Abra uma grade para conferir peças, adicionar semelhantes ou remover vínculos. Busque pelo modelo para encontrar outras grades.',
                  )
                }}
              </p>
              <button
                v-for="group in groups"
                :key="group.group_key"
                class="grade-row erp-control"
                @click="activeGroup = group"
              >
                <span
                  ><strong>{{ group.display_name }}</strong
                  ><small
                    >{{ group.member_count }} {{ tr('itens') }} · #{{
                      group.group_key.slice(-6)
                    }}</small
                  ></span
                ><span>›</span>
              </button>
              <p v-if="!loading && !groups.length">
                {{ tr('Nenhuma grade encontrada para esta busca.') }}
              </p>
            </template>
            <template v-else>
              <button
                v-if="selected.size === 1"
                class="erp-button erp-button--secondary edit-selected-link"
                @click="activeItem = [...selected.values()][0]"
              >
                {{ tr('Editar vínculo do produto') }}
              </button>
              <button
                v-if="sharedGroup"
                class="erp-button erp-button--secondary open-selected-grade"
                @click="
                  activeGroup = {
                    group_key: sharedGroup,
                    display_name:
                      groups.find((g) => g.group_key === sharedGroup)?.display_name || sharedGroup,
                    member_count: selected.size,
                  }
                "
              >
                {{ tr('Abrir grade selecionada') }}
              </button>
              <p class="muted">
                {{
                  tr(
                    'Selecione de 2 a 24 peças. Compare nomes, cores e tamanhos antes de unir grades ou organizar itens avulsos.',
                  )
                }}
              </p>
              <div class="selected-chips">
                <button
                  v-for="item in selected.values()"
                  :key="item.id"
                  class="erp-button erp-button--secondary erp-button--sm"
                  @click="selected.delete(item.id)"
                >
                  {{ item.name }} ×
                </button>
              </div>
              <label v-for="item in products" :key="item.id" class="grade-row"
                ><input
                  type="checkbox"
                  :checked="selected.has(item.id)"
                  :disabled="!selected.has(item.id) && selected.size >= 24"
                  @change="toggle(item)"
                /><ProductThumbnail :item="item" alt="" /><span
                  ><strong>{{ item.name }}</strong
                  ><small
                    >{{ item.color }} · {{ item.size }} · {{ item.inventory_code }}</small
                  ></span
                ></label
              >
              <p v-if="!loading && !products.length">{{ tr('Nenhum produto encontrado') }}</p>
              <label class="grade-destination"
                >{{ tr('Grade de destino')
                }}<ErpDropdown
                  v-model="destination"
                  editable
                  :label="tr('Grade de destino')"
                  :options="destinations"
                  :placeholder="tr('Escolha uma grade ou escreva um nome novo')"
              /></label>
              <p class="muted">
                {{
                  tr(
                    'A análise por IA é opcional: compara fotos e características e apresenta sugestões para revisão.',
                  )
                }}
              </p>
              <button
                class="erp-button erp-button--secondary"
                :disabled="selected.size < 2 || selected.size > 24 || recoveryInvalid"
                @click="showAi = true"
              >
                {{ tr('Analisar semelhanças com IA') }}
              </button>
            </template>
          </template>
        </div>
        <footer class="erp-dialog__footer">
          <button
            class="erp-button erp-button--secondary"
            :disabled="busy || pending"
            @click="preview ? (preview = null) : close()"
          >
            {{ preview ? tr('Voltar') : tr('Fechar') }}
          </button>
          <button
            v-if="preview"
            class="erp-button erp-button--primary"
            :disabled="busy || (!pending && !confirmed)"
            @click="apply"
          >
            {{ pending ? tr('Recuperar confirmação') : tr('Confirmar vínculos') }}
          </button>
          <button
            v-else-if="tab === 'products'"
            class="erp-button erp-button--primary"
            :disabled="
              busy ||
              selected.size < 2 ||
              selected.size > 24 ||
              recoveryInvalid ||
              !destination.trim()
            "
            @click="prepare"
          >
            {{ tr('Conferir vínculos') }}
          </button>
        </footer>
      </section>
    </div>
    <GradeMembershipModal
      v-if="activeItem"
      :item="activeItem"
      @close="activeItem = null"
      @changed="memberChanged"
    />
    <GradeMembershipModal
      v-if="activeGroup"
      :group-key="activeGroup.group_key"
      :group-name="activeGroup.display_name"
      @close="activeGroup = null"
      @changed="memberChanged"
    />
    <GradeAiModal
      v-if="showAi"
      :item-ids="[...selected.keys()]"
      :existing-group-keys="groups.map((g) => g.group_key)"
      @close="showAi = false"
      @applied="aiApplied"
    />
  </Teleport>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { vErpDialog } from '@/directives/erpDialog'
import { useAuthStore } from '@/stores/auth'
import { inventoryAPI, type InventoryItem, type InventoryGradeDirectoryEntry } from '@/services/api'
import {
  inventoryGradeAi,
  gradeError,
  gradeFamilyName,
  saveGradePreview,
  restoreGradePreview,
  clearGradePreview,
  type GradePreview,
} from '@/services/inventoryGradeAi'
import ErpDropdown from '@/components/ui/ErpDropdown.vue'
import GradeMembershipModal from './GradeMembershipModal.vue'
import GradeAiModal from './GradeAiModal.vue'
import ProductThumbnail from './ProductThumbnail.vue'
import { useInventoryI18n } from './i18n'
const props = defineProps<{ items: InventoryItem[] }>()
const emit = defineEmits<{ close: []; changed: [] }>()
const { tr } = useInventoryI18n(),
  auth = useAuthStore()
const selected = ref(new Map(props.items.map((item) => [item.id, item])))
const tab = ref(props.items.length ? 'products' : 'groups'),
  search = ref(''),
  groups = ref<InventoryGradeDirectoryEntry[]>([]),
  products = ref<InventoryItem[]>([])
const activeItem = ref<InventoryItem | null>(null)
const sharedGroup = computed(() => {
  const rows = [...selected.value.values()]
  return rows.length &&
    rows[0].group_key &&
    rows.every((item) => item.group_key === rows[0].group_key)
    ? rows[0].group_key
    : null
})
const activeGroup = ref<InventoryGradeDirectoryEntry | null>(null),
  showAi = ref(false),
  loading = ref(false),
  busy = ref(false),
  error = ref(''),
  destination = ref('')
const preview = ref<GradePreview | null>(null),
  pending = ref(false),
  confirmed = ref(false),
  recoveryInvalid = ref(false)
let generation = 0,
  alive = true,
  destinationGeneration = 0
let destinationTimer: ReturnType<typeof setTimeout> | undefined
// A later directory search must not turn a selected existing grade into a new one.
const knownGroupKeys = new Set<string>()
function setDirectory(entries: InventoryGradeDirectoryEntry[]) {
  entries.forEach(group => knownGroupKeys.add(group.group_key))
  groups.value = entries
}
const destinations = computed(() =>
  groups.value.map((g) => ({
    value: g.group_key,
    label: g.display_name + ' · ' + g.member_count + ' · #' + g.group_key.slice(-6),
  })),
)
function close() {
  if (!busy.value) emit('close')
}
function toggle(item: InventoryItem) {
  if (selected.value.has(item.id)) selected.value.delete(item.id)
  else if (selected.value.size < 24) selected.value.set(item.id, item)
  if (!destination.value)
    destination.value = gradeFamilyName({
      name: item.name,
      size: item.size || null,
      color: item.color || null,
    })
}
async function load() {
  const request = ++generation
  loading.value = true
  error.value = ''
  try {
    const [directory, result] = await Promise.all([
      inventoryAPI.getGradeDirectory(tab.value === 'groups' ? search.value : destination.value),
      tab.value === 'products'
        ? inventoryAPI.getItems({ search: search.value, page_size: 24, include_images: false })
        : Promise.resolve(null),
    ])
    if (alive && request === generation) {
      setDirectory(directory.groups)
      products.value = result?.items || []
    }
  } catch (e) {
    if (alive && request === generation)
      error.value = gradeError(e, tr('Não foi possível carregar. Tente novamente.'))
  } finally {
    if (alive && request === generation) loading.value = false
  }
}
watch(destination, (value) => {
  if (destinationTimer) clearTimeout(destinationTimer)
  const request = ++destinationGeneration
  if (knownGroupKeys.has(value)) return
  destinationTimer = setTimeout(async () => {
    try {
      const result = await inventoryAPI.getGradeDirectory(value)
      if (alive && request === destinationGeneration) setDirectory(result.groups)
    } catch {
      if (alive && request === destinationGeneration)
        error.value = tr('Não foi possível buscar grades. Tente novamente.')
    }
  }, 250)
})
watch(tab, () => {
  search.value = ''
  void load()
})
async function prepare() {
  if (recoveryInvalid.value || busy.value || selected.value.size < 2 || selected.value.size > 24)
    return
  busy.value = true
  error.value = ''
  try {
    preview.value = await inventoryGradeAi.preview({
      item_ids: [...selected.value.keys()],
      ...(knownGroupKeys.has(destination.value)
        ? { target_group_key: destination.value }
        : { new_group_name: destination.value.trim() }),
    })
    confirmed.value = false
  } catch (e) {
    error.value = gradeError(e, tr('Não foi possível preparar os vínculos.'))
  } finally {
    busy.value = false
  }
}
async function apply() {
  if (!preview.value || busy.value || (!pending.value && !confirmed.value)) return
  busy.value = true
  error.value = ''
  try {
    saveGradePreview(auth.user!.id, preview.value)
    pending.value = true
    await inventoryGradeAi.apply(preview.value.preview_token)
    try {
      clearGradePreview(auth.user!.id)
    } catch {
      /* The committed result is still successful. */
    }
    pending.value = false
    preview.value = null
    selected.value.clear()
    emit('changed')
    await load()
  } catch (e) {
    const status = (e as { response?: { status?: number } }).response?.status
    if (status && [400, 403, 404, 409, 410, 422].includes(status)) {
      pending.value = false
      confirmed.value = false
      try {
        clearGradePreview(auth.user!.id)
      } catch {
        /* Preserve the error for review. */
      }
    }
    error.value = gradeError(e, tr('Não foi possível confirmar. Recupere a mesma solicitação.'))
  } finally {
    busy.value = false
  }
}
async function memberChanged() {
  activeGroup.value = null
  activeItem.value = null
  emit('changed')
  await load()
}
async function aiApplied() {
  showAi.value = false
  selected.value.clear()
  emit('changed')
  await load()
}
onMounted(() => {
  try {
    preview.value = restoreGradePreview(auth.user!.id)
    pending.value = !!preview.value
  } catch {
    recoveryInvalid.value = true
    error.value = tr(
      'Não foi possível recuperar a confirmação. Confira os vínculos antes de continuar.',
    )
  }
  if (!recoveryInvalid.value) void load()
})
onUnmounted(() => {
  alive = false
  generation++
  if (destinationTimer) clearTimeout(destinationTimer)
})
</script>
<style scoped>
.grades-backdrop {
  display: grid;
  place-items: center;
  padding: 1rem;
}
.grades-dialog {
  width: min(900px, 100%);
  max-height: 92dvh;
  background: white;
  border-radius: 18px;
  display: flex;
  flex-direction: column;
}
.erp-dialog__header,
.erp-dialog__footer {
  display: flex;
  justify-content: space-between;
  gap: 0.7rem;
  padding: 1rem;
}
.erp-dialog__header h2 {
  font-size: 1.15rem;
  margin: 0;
}
.grades-body {
  padding: 1rem;
  overflow: auto;
}
.grades-tabs,
.grades-search,
.selected-chips {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
  margin-bottom: 1rem;
}
.grades-tabs button {
  background: white;
  border: 1px solid #d6deeb;
  padding: 0.65rem;
  border-radius: 10px;
}
.grades-tabs [aria-pressed='true'] {
  background: #eff6ff;
  color: #2563eb;
}
.grades-search input {
  flex: 1;
  min-width: 130px;
  border: 1px solid #cbd5e1;
  border-radius: 10px;
  padding: 0.7rem;
}
.grade-row {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  width: 100%;
  padding: 0.75rem;
  text-align: left;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  margin-bottom: 0.5rem;
  background: white;
}
.grade-row span {
  display: grid;
  gap: 0.2rem;
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}
.grade-row :deep(img) {
  width: 48px;
  height: 48px;
  object-fit: contain;
}
.grade-row small,
.muted {
  color: #64748b;
  font-size: 0.8rem;
}
.grade-destination {
  display: grid;
  gap: 0.5rem;
  margin-top: 1rem;
}
.grades-error {
  color: #b91c1c;
}
.selected-chips button {
  white-space: normal;
  text-align: left;
}
</style>
