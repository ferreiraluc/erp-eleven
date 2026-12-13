<template>
  <Teleport to="body">
    <div class="photo-manager-backdrop erp-dialog-backdrop" @click.self="navigate('close')">
      <section v-erp-dialog class="erp-dialog erp-dialog--xl photo-manager" :class="{ 'is-shared': shared }" role="dialog" aria-modal="true" :aria-label="tr('Editar Fotos')" :aria-busy="busy">
        <header class="erp-dialog__header">
          <div><h2>{{ tr('Editar Fotos') }}</h2><small>{{ items.length }} {{ tr('itens selecionados') }}</small></div>
          <button type="button" data-dialog-close class="erp-button erp-button--ghost erp-button--icon" :disabled="busy || !!editor || !!attempt" :aria-label="tr('Fechar')" @click="navigate('close')">×</button>
        </header>
        <div v-if="items.length > 1" class="manager-modes">
          <button type="button" :aria-pressed="mode === 'all'" :disabled="locked" @click="switchMode('all')">{{ tr('Todos') }} ({{ items.length }})</button>
          <button v-if="mode === 'same' || (sameItems.length > 1 && sameItems.length < items.length)" type="button" :aria-pressed="mode === 'same'" :disabled="locked" @click="switchMode('same')">{{ tr('Mesma cor') }} ({{ sameItems.length }})</button>
          <button type="button" :aria-pressed="!shared" :disabled="locked" @click="switchMode('single')">{{ tr('Por produto') }}</button>
        </div>
        <div ref="body" class="erp-dialog__body manager-body">
          <aside v-if="!shared" class="manager-products">
            <label>{{ tr('Produto para editar') }}<ErpDropdown :model-value="activeId" :options="productOptions" :label="tr('Produto para editar')" :disabled="locked" @update:model-value="navigate(String($event))" /></label>
            <p>{{ tr('As fotos são carregadas ao abrir cada produto.') }}</p>
            <button class="erp-button erp-button--secondary erp-button--sm" :disabled="locked || dirty" @click="sharePhoto = undefined; sharingPhotos = true">{{ tr('Compartilhar fotos dos selecionados') }}</button>
            <p v-if="dirty">{{ tr('Salve as alterações antes de compartilhar ou editar em lote.') }}</p>
            <button class="erp-button erp-button--ghost erp-button--sm" :disabled="locked" @click="reload">{{ tr('Recarregar fotos') }}</button>
          </aside>
          <main class="manager-workspace">
            <div v-if="pendingNavigation" class="manager-warning" role="alert">
              <p>{{ tr(shared ? 'Há fotos na seleção. Salve ou descarte antes de continuar.' : 'Há fotos alteradas neste produto. Salve ou descarte antes de continuar.') }}</p>
              <div class="manager-actions"><button class="erp-button erp-button--primary" :disabled="locked" @click="save">{{ tr('Salvar e continuar') }}</button><button class="erp-button erp-button--secondary" :disabled="locked" @click="discardAndContinue">{{ tr('Descartar alterações') }}</button><button class="erp-button erp-button--ghost" @click="pendingNavigation = ''">{{ tr('Continuar editando') }}</button></div>
            </div>
            <p v-if="error" class="manager-error" role="alert">{{ tr(error) }} {{ fullProducts }}</p>
            <div v-if="attempt && !busy" class="manager-warning"><p>{{ tr('A resposta do salvamento não foi confirmada. Confira o resultado repetindo a mesma solicitação com segurança.') }}</p><button class="erp-button erp-button--primary" :disabled="busy" @click="commitAttempt">{{ tr('Conferir salvamento') }}</button></div>
            <p v-if="notice" class="manager-notice" role="status">{{ notice }}</p>
            <p v-if="loading" role="status">{{ tr('Carregando fotos...') }}</p>
            <button v-if="!draft && !loading" class="erp-button erp-button--secondary" :disabled="busy" @click="load(activeId)">{{ tr('Tentar novamente') }}</button>
            <template v-if="draft">
              <SharedPhotoGallery v-if="shared" :source="draft" :products="productOptions" :staged="stagedKeys"
                :main="mainKey" :previews="previews" :locked="locked" @choose="choose($event, 'shared')"
                @primary="setSharedMain" @add="stageExisting" @remove="unstage" @edit="openEditor"
                @zoom="zoom = $event" @navigate="navigate" />
              <template v-else>
              <div class="manager-heading"><div><h3>{{ draft.name }}</h3><p>{{ draft.color }} · {{ draft.size }} · {{ draft.inventory_code }}</p></div><span>{{ draft.gallery.length }}/5 {{ tr('fotos') }}</span></div>
              <p class="manager-hint">{{ tr('A principal aparece no estoque. Marque as fotos que a IA deve usar; excluir também remove a referência da geração.') }}</p>
              <div class="manager-gallery">
                <article v-for="(key, index) in draft.gallery" :key="key" class="manager-photo" :class="{ 'is-selected': chosen === key }">
                  <button type="button" class="manager-thumbnail" :aria-label="tr('Ampliar foto {number}', { number: index + 1 })" @click="zoom = key"><img v-if="previews[key]" :src="previews[key]" :alt="tr('Foto {number}', { number: index + 1 })" /><span v-else>{{ tr('Foto {number}', { number: index + 1 }) }}</span><small v-if="index === 0">{{ tr('Principal') }}</small></button>
                  <label class="manager-check"><input type="radio" name="managed-photo" :checked="chosen === key" :disabled="locked" @change="chosen = key" />{{ tr('Selecionar foto') }}</label>
                  <small v-if="draft.generated?.includes(key)">{{ tr('Imagem gerada · use a original como referência') }}</small>
                  <label v-else class="manager-check"><input type="checkbox" :checked="draft.references.includes(key)" :disabled="locked || (!draft.references.includes(key) && draft.references.length >= 5)" @change="toggleReference(key)" />{{ tr('Usar na geração') }}</label>
                  <div class="manager-photo-actions">
                    <button v-if="index !== 0" type="button" class="erp-button erp-button--secondary erp-button--sm" :disabled="locked" @click="promote(key)">{{ tr('Tornar principal') }}</button>
                    <button type="button" class="erp-button erp-button--ghost erp-button--sm" :disabled="locked" @click="openEditor(key)">{{ tr('Editar foto') }}</button>
                    <button type="button" class="erp-button erp-button--ghost erp-button--sm" :disabled="locked || dirty" @click="shareOne(key)">{{ tr('Baixar / compartilhar') }}</button>
                    <button type="button" class="erp-button erp-button--ghost erp-button--sm manager-delete" :disabled="locked" :aria-label="tr('Excluir foto {number}', { number: index + 1 })" @click="remove(key)">{{ tr('Excluir') }}</button>
                  </div>
                </article>
              </div>
              <p v-if="!draft.gallery.length" class="manager-empty">{{ tr('Este produto está sem fotos na galeria.') }}</p>
              <div class="manager-actions">
                <button type="button" class="erp-button erp-button--secondary" :disabled="locked || draft.gallery.length >= 5" @click="choose('photos', 'gallery')">＋ {{ tr('Adicionar fotos') }}</button>
                <button type="button" class="erp-button erp-button--secondary" :disabled="locked || draft.gallery.length >= 5" @click="choose('camera', 'gallery')">{{ tr('Câmera') }}</button>
                <button v-if="chosen" type="button" class="erp-button erp-button--ghost" :disabled="locked" @click="choose('photos', 'replace')">{{ tr('Substituir foto selecionada') }}</button>
              </div>
              <section class="manager-references">
                <div v-if="previousProduct && previousProduct.id !== activeId && previousProduct.references.length" class="manager-warning">
                  <p>{{ tr('Reutilizar as referências do produto anterior') }}: <strong>{{ previousProduct.name }} · {{ previousProduct.color }}</strong></p>
                  <button class="erp-button erp-button--secondary erp-button--sm" :disabled="locked || dirty" @click="previewReferences">{{ tr('Usar referência anterior para outra cor') }}</button>
                </div>
                <div class="manager-heading"><h3>{{ tr('Referências para a IA') }}</h3><span>{{ draft.references.length }}/5</span></div>
                <p>{{ tr('Detalhes ficam salvos para as próximas gerações, sem ocupar a galeria. A primeira referência será a foto base.') }}</p>
                <div class="manager-reference-list">
                  <article v-for="(key, index) in draft.references" :key="key">
                    <button class="manager-thumbnail" :aria-label="tr('Ampliar referência {number}', { number: index + 1 })" @click="zoom = key"><img v-if="previews[key]" :src="previews[key]" alt="" /><small>{{ tr(index === 0 ? 'Foto base' : 'Detalhe') }}</small></button>
                    <button v-if="index > 0" class="erp-button erp-button--ghost erp-button--sm" :disabled="locked" @click="makeBase(key)">{{ tr('Usar como base') }}</button>
                    <button v-if="!draft.gallery.includes(key)" class="erp-button erp-button--ghost erp-button--sm" :disabled="locked || draft.gallery.length >= 5" @click="addToGallery(key)">{{ tr('Exibir na galeria') }}</button>
                    <button class="erp-button erp-button--ghost erp-button--sm manager-delete" :disabled="locked" :aria-label="tr('Remover referência {number}', { number: index + 1 })" @click="toggleReference(key)">{{ tr('Não usar na IA') }}</button>
                  </article>
                </div>
                <button v-if="draft.references.length" class="erp-button erp-button--primary erp-button--sm" :disabled="locked || draft.gallery.length >= 5" @click="openGenerator">{{ tr('Gerar foto com estas referências') }}</button>
                <p v-if="draft.gallery.length >= 5">{{ tr('Libere uma posição na galeria para gerar outra foto.') }}</p>
                <p v-if="!draft.references.length" class="manager-warning">{{ tr('Sem referências: a geração ficará bloqueada para este produto até escolher uma foto.') }}</p>
                <div class="manager-actions"><button class="erp-button erp-button--secondary erp-button--sm" :disabled="locked || draft.references.length >= 5" @click="choose('photos', 'reference')">{{ tr('Adicionar detalhes') }}</button><button class="erp-button erp-button--secondary erp-button--sm" :disabled="locked || draft.references.length >= 5" @click="choose('camera', 'reference')">{{ tr('Fotografar detalhe') }}</button></div>
              </section>
              <details v-if="items.length > 1" class="manager-copy">
                <summary>{{ tr('Substituir galeria e referências') }}</summary>
                <p>{{ tr('Substitui todas as fotos e referências dos destinos pela galeria deste produto.') }}</p>
                <p v-if="dirty">{{ tr('Salve este produto antes de copiar suas fotos.') }}</p>
                <div class="manager-copy-controls">
                  <label>{{ tr('Aplicar a') }}<ErpDropdown v-model="scope" :options="scopeOptions" :label="tr('Aplicar a')" :disabled="locked || dirty" /></label>
                  <button class="erp-button erp-button--secondary" :disabled="locked || dirty || !targets.length" @click="previewCopy">{{ tr('Conferir substituição') }} · {{ targets.length }}</button>
                </div>
              </details>
              </template>
              <details v-if="items.length > 1 && mode !== 'same'" class="manager-copy manager-bulk-delete">
                <summary>{{ tr('Excluir fotos em vários produtos') }}</summary>
                <p>{{ tr('Marque as fotos deste produto para remover as mesmas imagens da galeria e dos detalhes em todos os selecionados. Outras fotos serão preservadas.') }}</p>
                <p v-if="dirty">{{ tr('Salve as alterações antes de compartilhar ou editar em lote.') }}</p>
                <div class="manager-remove-options">
                  <label v-for="key in allKeys" :key="key"><input v-model="removeKeys" type="checkbox" :value="key" :disabled="locked || dirty" /><img :src="previews[key]" alt="" /><span>{{ tr(draft.gallery.includes(key) ? 'Foto da galeria' : 'Detalhe da IA') }}</span></label>
                </div>
                <button class="erp-button erp-button--danger erp-button--sm" :disabled="locked || dirty || !removeKeys.length" @click="previewRemoval">{{ tr('Conferir exclusão em lote') }}</button>
              </details>
              <section v-if="batchPreview" class="manager-copy-preview manager-warning" ref="batchPanel">
                <h3>{{ tr(batchPlan?.mode === 'remove' ? 'Conferir exclusão em lote' : batchPlan?.mode === 'replace' ? 'Conferir substituição' : 'Conferir referências') }}</h3>
                <p v-if="batchPlan?.mode === 'remove'">{{ tr('A exclusão só acontece ao confirmar. Se a principal for removida, a próxima foto passa a ser principal.') }}</p>
                <p v-else-if="batchPlan?.mode === 'replace'">{{ tr('Substitui todas as fotos e referências dos destinos pela galeria deste produto.') }}</p>
                <p v-else>{{ tr('Somente as referências da IA serão substituídas; a galeria e a cor cadastrada serão preservadas.') }}</p>
                <ul><li v-for="item in batchPreview.items" :key="item.id"><strong>{{ item.name }} · {{ item.color }} · {{ item.size }}</strong><span v-if="batchPlan?.mode !== 'references'">{{ tr('{photos} fotos e {references} referências serão removidas', { photos: item.removed_count, references: item.removed_reference_count }) }}</span><span v-else>{{ item.reference_count }}/5 {{ tr('referências') }}</span><small v-if="!item.changed">{{ tr('Sem alterações') }}</small></li></ul>
                <button class="erp-button" :class="batchPlan?.mode === 'references' ? 'erp-button--primary' : 'erp-button--danger'" :disabled="locked || !batchPreview.can_apply || !batchPreview.items.some(i => i.changed)" @click="applyBatch">{{ tr(batchPlan?.mode === 'remove' ? 'Confirmar exclusão das fotos' : batchPlan?.mode === 'replace' ? 'Confirmar substituição' : 'Confirmar referências') }}</button>
                <button class="erp-button erp-button--ghost" :disabled="locked" @click="batchPreview = undefined; batchPlan = undefined">{{ tr('Cancelar') }}</button>
              </section>
              <div v-if="shared || showStudio" class="manager-actions">
                <button v-if="showStudio" class="erp-button erp-button--ghost erp-button--sm" :disabled="locked" @click="navigate('studio')">{{ tr('Abrir Estúdio') }}</button>
                <button v-if="shared" class="erp-button erp-button--ghost erp-button--sm" :disabled="locked || dirty" @click="sharePhoto = undefined; sharingPhotos = true">{{ tr('Compartilhar fotos dos selecionados') }}</button>
              </div>
            </template>
          </main>
        </div>
        <footer class="erp-dialog__footer manager-footer">
          <span v-if="!shared">{{ tr(dirty ? 'Alterações ainda não salvas' : 'Fotos salvas no produto') }}</span>
          <button type="button" class="erp-button erp-button--secondary" :disabled="locked" @click="navigate('close')">{{ tr(dirty ? 'Cancelar' : 'Concluir') }}</button>
          <button type="button" class="erp-button erp-button--primary" :disabled="locked || !dirty" @click="save">{{ shared ? tr('Salvar em {count} produtos', { count: destinations.length }) : tr('Salvar fotos deste produto') }}</button>
        </footer>
      </section>
    </div>
  </Teleport>
  <input ref="fileInput" type="file" accept="image/jpeg,image/png,image/webp" :multiple="uploadTarget !== 'replace'" hidden @change="addFiles" />
  <input ref="cameraInput" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden @change="addFiles" />
  <PhotoDetailPreview v-if="zoom && draft?.assets[zoom]" :image="draft.assets[zoom]" :label="draft.name" @close="zoom = ''" />
  <ProductPhotoAssistant v-if="editor && draft" photo-only :draft="!shared" :initial-image="draft.assets[editor]"
    :initial-color="shared ? '' : draft.color || ''" :initial-target-color="shared ? '' : draft.color || ''"
    :initial-color-references="shared ? [] : draft.gallery.filter(k => !draft!.generated?.includes(k)).slice(0, 4).map(k => draft!.assets[k])"
    :initial-references="shared ? [] : draft.references.filter(k => k !== editor).slice(0, 4).map(k => draft!.assets[k])"
    :apply-hint="shared ? tr('Salvar em {count} produtos', { count: destinations.length }) : tr('Confira e salve as fotos deste produto ao voltar ao gerenciador.')"
    @close="editor = ''; generating = false" @result="applyEdited" />
  <ProductPhotoShare v-if="sharingPhotos" :item-ids="items.map(i => i.id)" :photo="sharePhoto" @close="sharingPhotos = false" />
</template>

<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import ErpDropdown from '@/components/ui/ErpDropdown.vue'
import { vErpDialog } from '@/directives/erpDialog'
import type { InventoryItem } from '@/services/api'
import { colorKey } from '@/services/inventoryColors'
import { photoManager, photoKey, planFor, sharedPlan, removePhoto, type ManagedPhotos, type PhotoPlan, type PhotoPreview } from '@/services/productPhotoManager'
import { studioError } from '@/services/productStudio'
import { galleryPreview, prepareGalleryFile } from '@/services/productGallery'
import { catalogForStorage, type ProductPhotoResult } from '@/services/productPhoto'
import { nativePhotoErrorText, nativePhotoSession, selectNativePhotos, usesNativePhotos, type NativePhotoSource } from '@/services/nativePhotos'
import ProductPhotoAssistant from './ProductPhotoAssistant.vue'
import PhotoDetailPreview from './PhotoDetailPreview.vue'
import ProductPhotoShare from './ProductPhotoShare.vue'
import SharedPhotoGallery from './SharedPhotoGallery.vue'
import type { ExportPhoto } from '@/services/productPhotoExport'
import { useInventoryI18n } from './i18n'

const props = defineProps<{ items: InventoryItem[]; showStudio?: boolean }>()
const emit = defineEmits<{ close: []; saved: [ids: string[]]; studio: [] }>()
const { tr } = useInventoryI18n()
const activeId = ref(props.items[0]?.id || ''), draft = ref<ManagedPhotos>(), original = ref<ManagedPhotos>()
const loading = ref(false), busy = ref(false), error = ref(''), notice = ref(''), chosen = ref(''), zoom = ref(''), editor = ref('')
const sharingPhotos = ref(false), sharePhoto = ref<ExportPhoto>(), generating = ref(false)
const previousProduct = ref<Pick<ManagedPhotos, 'id' | 'version' | 'name' | 'color' | 'references'>>()
const batchPanel = ref<HTMLElement>()
const removeKeys = ref<string[]>([]), batchPreview = ref<PhotoPreview>(), batchPlan = ref<PhotoPlan>()
const allKeys = computed(() => draft.value ? [...new Set([...draft.value.gallery, ...draft.value.references])] : [])
const pendingNavigation = ref(''), previews = ref<Record<string, string>>({})
type Mode = 'all' | 'same' | 'single'
const mode = ref<Mode>(props.items.length > 1 ? 'all' : 'single')
const shared = computed(() => mode.value !== 'single')
const stagedKeys = ref<string[]>([]), mainKey = ref(''), scope = ref('same')
const body = ref<HTMLElement>(), fullProducts = ref('')
const sameItems = computed(() => {
  const color = colorKey(draft.value?.color || props.items.find(i => i.id === activeId.value)?.color || '')
  return props.items.filter(i => i.id === activeId.value || (color && colorKey(i.color || '') === color))
})
const destinations = computed(() => mode.value === 'same' ? sameItems.value : props.items)
const attempt = ref<{ plan: PhotoPlan; token: string; own: boolean }>()
const fileInput = ref<HTMLInputElement>(), cameraInput = ref<HTMLInputElement>(), uploadTarget = ref<'gallery' | 'reference' | 'replace' | 'shared'>('gallery')
let disposed = false, loadNumber = 0, previewNumber = 0, controller: AbortController | undefined
const shape = (p?: ManagedPhotos) => JSON.stringify([p?.gallery, p?.references])
watch([removeKeys, mode, stagedKeys, scope, () => shape(draft.value)], () => { batchPreview.value = undefined; batchPlan.value = undefined }, { deep: true })
watch([error, notice, pendingNavigation], () => {
  if (body.value && (error.value || notice.value || pendingNavigation.value)) body.value.scrollTop = 0
})
const dirty = computed(() => shared.value ? stagedKeys.value.length > 0 : !!draft.value && shape(draft.value) !== shape(original.value))
const locked = computed(() => busy.value || loading.value || !!editor.value || !!attempt.value || sharingPhotos.value)
const productOptions = computed(() => props.items.map(i => ({ value: i.id, label: i.name, description: [i.color, i.size, i.inventory_code].filter(Boolean).join(' · ') })))
const targets = computed(() => (scope.value === 'all' ? props.items : sameItems.value).filter(i => i.id !== activeId.value))
const scopeOptions = computed(() => [{ value: 'same', label: tr('Mesma cor') }, { value: 'all', label: tr('Todos os demais selecionados') }])
watch(() => [...new Set([...stagedKeys.value, ...allKeys.value])], async keys => {
  const generation = ++previewNumber
  if (draft.value) draft.value.assets = Object.fromEntries(Object.entries(draft.value.assets).filter(([key]) => keys.includes(key)))
  previews.value = Object.fromEntries(Object.entries(previews.value).filter(([key]) => keys.includes(key)))
  for (const key of keys) {
    if (previews.value[key]) continue
    try {
      const thumbnail = await galleryPreview(draft.value!.assets[key])
      if (disposed || generation !== previewNumber) return
      previews.value[key] = thumbnail
    } catch { /* Legacy broken images remain removable. */ }
  }
})
onUnmounted(() => { disposed = true; loadNumber++; previewNumber++; controller?.abort() })
async function load(id: string) {
  controller?.abort(); controller = new AbortController()
  const request = ++loadNumber
  if (original.value && original.value.id !== id) {
    const old = original.value
    previousProduct.value = { id: old.id, version: old.version, name: old.name, color: old.color, references: [...old.references] }
  }
  removeKeys.value = []; batchPreview.value = undefined; batchPlan.value = undefined
  stagedKeys.value = []; mainKey.value = ''; fullProducts.value = ''
  loading.value = true; error.value = ''; draft.value = undefined; original.value = undefined; zoom.value = ''
  try {
    const data = await photoManager.load(id, controller.signal)
    if (disposed || request !== loadNumber) return
    original.value = data; draft.value = { ...data, gallery: [...data.gallery], references: [...data.references], assets: { ...data.assets } }
    chosen.value = data.gallery[0] || ''
  } catch (e) { if (!disposed && request === loadNumber) error.value = studioError(e) }
  finally { if (!disposed && request === loadNumber) loading.value = false }
}
void load(activeId.value)
function switchMode(next: Mode) {
  if (locked.value || mode.value === next) return
  if (shared.value && next !== 'single') {
    mode.value = next
    clearFeedback()
  } else navigate(next)
}
function clearFeedback() {
  pendingNavigation.value = ''; notice.value = ''; error.value = ''; fullProducts.value = ''
}
function stageExisting(key: string) {
  if (locked.value || !draft.value?.assets[key] || stagedKeys.value.length >= 5 || stagedKeys.value.includes(key)) return
  clearFeedback()
  stagedKeys.value.push(key)
}
function setSharedMain(key: string) {
  if (locked.value) return
  clearFeedback()
  if (key && !stagedKeys.value.includes(key)) stageExisting(key)
  if (!key || stagedKeys.value.includes(key)) mainKey.value = key
}
function unstage(key: string) {
  if (locked.value) return
  clearFeedback()
  stagedKeys.value = stagedKeys.value.filter(k => k !== key)
  if (mainKey.value === key) mainKey.value = stagedKeys.value[0] || ''
}
function navigate(id: string) {
  if (locked.value || (id === activeId.value && id !== 'close')) return
  if (dirty.value) { pendingNavigation.value = id; return }
  proceed(id)
}
function proceed(id: string) {
  clearFeedback()
  if (id === 'close') return emit('close')
  if (id === 'studio') return emit('studio')
  if (id === 'single' || id === 'same' || id === 'all') {
    mode.value = id
    removeKeys.value = []
    if (body.value) body.value.scrollTop = 0
    if (!draft.value || stagedKeys.value.length || shape(draft.value) !== shape(original.value)) void load(activeId.value)
    return
  }
  activeId.value = id
  void load(id)
}
function discardAndContinue() { if (!locked.value) proceed(pendingNavigation.value) }
function reload() {
  if (locked.value) return
  if (dirty.value) pendingNavigation.value = activeId.value
  else void load(activeId.value)
}
function remove(key: string) {
  if (locked.value || !draft.value) return
  draft.value = removePhoto(draft.value, key)
  if (chosen.value === key) chosen.value = draft.value.gallery[0] || ''
}
function promote(key: string) { if (!locked.value && draft.value) draft.value.gallery = [key, ...draft.value.gallery.filter(p => p !== key)] }
function makeBase(key: string) { if (!locked.value && draft.value) draft.value.references = [key, ...draft.value.references.filter(p => p !== key)] }
function addToGallery(key: string) { if (!locked.value && draft.value && draft.value.gallery.length < 5) draft.value.gallery.push(key) }
function toggleReference(key: string) {
  if (locked.value || !draft.value) return
  draft.value.references = draft.value.references.includes(key) ? draft.value.references.filter(p => p !== key) : [...draft.value.references, key].slice(0, 5)
}
function openEditor(key: string) { if (!locked.value) { generating.value = false; editor.value = key } }
function openGenerator() {
  if (locked.value || !draft.value?.references.length || draft.value.gallery.length >= 5) return
  generating.value = true; editor.value = draft.value.references[0]
}
function shareOne(key: string) {
  if (locked.value || dirty.value || !draft.value) return
  sharePhoto.value = { item_id: draft.value.id, key, name: `${draft.value.inventory_code || 'eleven'}-${key.slice(0, 8)}.jpg` }
  sharingPhotos.value = true
}
async function previewBatch(plan: PhotoPlan) {
  if (locked.value || dirty.value) return
  busy.value = true; clearFeedback(); batchPreview.value = undefined
  try { const preview = await photoManager.preview(plan); if (!disposed) { batchPlan.value = plan; batchPreview.value = preview; await nextTick(); batchPanel.value?.scrollIntoView?.({ block: 'nearest' }) } }
  catch (e) { if (!disposed) error.value = studioError(e) }
  finally { if (!disposed) busy.value = false }
}
async function previewRemoval() {
  if (!original.value || !draft.value || !removeKeys.value.length) return
  const plan: PhotoPlan = { source_id: original.value.id, source_version: original.value.version,
    item_ids: props.items.map(i => i.id), mode: 'remove', uploads: [],
    gallery: removeKeys.value.filter(k => draft.value!.gallery.includes(k)),
    references: removeKeys.value.filter(k => !draft.value!.gallery.includes(k)) }
  await previewBatch(plan)
}
async function previewReferences() {
  const previous = previousProduct.value
  if (!previous?.references.length) return
  await previewBatch({ source_id: previous.id, source_version: previous.version, item_ids: [activeId.value], mode: 'references',
    uploads: [], gallery: [], references: [...previous.references] })
}
async function applyBatch() {
  if (locked.value || !batchPlan.value || !batchPreview.value?.can_apply) return
  attempt.value = { plan: batchPlan.value, token: batchPreview.value.preview_token, own: batchPlan.value.mode !== 'replace' }
  await commitAttempt()
}
function availableSlots(target: typeof uploadTarget.value, data: ManagedPhotos) {
  if (target === 'replace') return 1
  if (target === 'shared') return 5 - stagedKeys.value.length
  return 5 - (target === 'reference' ? data.references.length : data.gallery.length)
}
async function choose(source: NativePhotoSource, target: typeof uploadTarget.value) {
  if (locked.value || !draft.value) return
  uploadTarget.value = target
  if (!usesNativePhotos()) { (source === 'camera' ? cameraInput : fileInput).value?.click(); return }
  busy.value = true; clearFeedback()
  const id = activeId.value, current = nativePhotoSession(() => !disposed && activeId.value === id)
  try {
    const limit = source === 'camera' ? 1 : availableSlots(target, draft.value)
    const files = await selectNativePhotos(source, { limit, isCurrent: current })
    if (files.length && current()) await stageFiles(files, current)
  } catch (e) { if (!disposed) error.value = nativePhotoErrorText(e) }
  finally { if (!disposed) busy.value = false }
}
async function addFiles(event: Event) {
  const input = event.target as HTMLInputElement, files = Array.from(input.files || []); input.value = ''
  if (locked.value || !files.length) return
  busy.value = true; clearFeedback()
  try { await stageFiles(files, () => !disposed) }
  catch (e) { if (!disposed) error.value = nativePhotoErrorText(e) }
  finally { if (!disposed) busy.value = false }
}
async function stageFiles(files: File[], current: () => boolean) {
  const data = draft.value!, target = uploadTarget.value, selected = chosen.value
  const available = availableSlots(target, data)
  if (files.length > available) { error.value = 'Selecione apenas as fotos que cabem no limite de 5.'; return }
  const assets = { ...data.assets }, gallery = [...data.gallery], references = [...data.references], staged = [...stagedKeys.value]
  for (const file of files) {
    const photo = await prepareGalleryFile(file), key = await photoKey(photo)
    if (!current()) return
    assets[key] = photo
    if (target === 'shared') { if (!staged.includes(key)) staged.push(key) }
    else if (target === 'reference') { if (!references.includes(key)) references.push(key) }
    else if (target === 'replace') {
      const index = gallery.indexOf(selected)
      if (index < 0) return
      gallery.splice(index, 1, key)
      const refIndex = references.indexOf(selected)
      if (refIndex >= 0) references.splice(refIndex, 1, key)
    } else if (!gallery.includes(key)) {
      gallery.push(key)
      if (references.length < 5 && !references.includes(key)) references.push(key)
    }
  }
  if (current()) {
    if (target === 'shared') {
      if (!stagedKeys.value.length) mainKey.value = staged[0] || ''
      stagedKeys.value = staged
      data.assets = assets
      return
    }
    draft.value = { ...data, assets, gallery: [...new Set(gallery)], references: [...new Set(references)] }
    chosen.value = target === 'replace' ? gallery[data.gallery.indexOf(selected)] : chosen.value || gallery[0] || ''
  }
}
async function applyEdited(result: ProductPhotoResult) {
  if (!draft.value || !editor.value || busy.value) return
  const key = editor.value, data = draft.value
  busy.value = true; error.value = ''
  try {
    const image = await catalogForStorage(result.image_data), hash = await photoKey(image), assets = { ...data.assets, [hash]: image }
    if (disposed) return
    if (shared.value) {
      clearFeedback()
      data.assets = assets
      if (result.generated_image || data.generated?.includes(key)) data.generated = [...new Set([...(data.generated || []), hash])]
      stagedKeys.value = [...new Set(stagedKeys.value.map(k => k === key ? hash : k))]
      if (mainKey.value === key) mainKey.value = hash
      editor.value = ''
      return
    }
    const references = [] as string[]
    for (const photo of result.photo_references || data.references.map(p => data.assets[p])) {
      const source = await photoKey(photo); assets[source] = photo
      if (!references.includes(source)) references.push(source)
    }
    const gallery = generating.value ? [...data.gallery] : data.gallery.map(p => p === key ? hash : p)
    if (result.generated_image || generating.value) {
      const index = gallery.indexOf(hash); if (index >= 0) gallery.splice(index, 1)
      gallery.unshift(hash)
    }
    if (gallery.length > 5) throw new Error('photo_manager_full')
    if (!disposed) { draft.value = { ...data, gallery: [...new Set(gallery)], references, assets }; chosen.value = hash; editor.value = ''; generating.value = false }
  } catch (e) { if (!disposed) error.value = nativePhotoErrorText(e) }
  finally { if (!disposed) busy.value = false }
}
async function save() {
  if (locked.value || !dirty.value || !draft.value || !original.value) return
  busy.value = true; error.value = ''; notice.value = ''; fullProducts.value = ''
  try {
    const plan = shared.value
      ? sharedPlan(draft.value, original.value, destinations.value.map(i => i.id), stagedKeys.value, mainKey.value)
      : planFor(draft.value, original.value)
    const preview = await photoManager.preview(plan)
    if (disposed) return
    if (!preview.can_apply) {
      error.value = studioError('photo_manager_full')
      fullProducts.value = preview.items.filter(i => i.full).map(i => [i.name, i.color, i.size, i.inventory_code].filter(Boolean).join(' · ')).join(', ')
      return
    }
    attempt.value = { plan, token: preview.preview_token, own: true }
    await commitAttempt()
  } catch (e) { if (!disposed) error.value = studioError(e) }
  finally { if (!disposed) busy.value = false }
}
async function previewCopy() {
  if (!draft.value || !original.value || !targets.value.length) return
  await previewBatch(planFor(draft.value, original.value, targets.value.map(i => i.id)))
}
async function commitAttempt() {
  const request = attempt.value
  if (!request) return
  busy.value = true; error.value = ''
  try {
    const result = await photoManager.apply(request.plan, request.token)
    if (disposed) return
    attempt.value = undefined; batchPreview.value = undefined; batchPlan.value = undefined
    if (result.item_ids.length) emit('saved', result.item_ids)
    if (request.plan.mode === 'primary' || request.plan.mode === 'add') {
      notice.value = result.item_ids.length
        ? tr('Fotos salvas na seleção de {count} produtos.', { count: request.plan.item_ids.length })
        : tr('Todos os produtos já estavam com essas fotos.')
    } else {
      notice.value = result.item_ids.length === 1 ? tr('Fotos salvas no produto') : tr('Fotos salvas em {count} produtos.', { count: result.item_ids.length })
    }
    if (request.own) {
      if (pendingNavigation.value) proceed(pendingNavigation.value)
      else await load(activeId.value)
    }
  } catch (e) {
    if (disposed) return
    const status = (e as { response?: { status?: number } })?.response?.status
    // Keep the exact receipt on timeouts/5xx; do not submit a second operation.
    if (status && status >= 400 && status < 500) attempt.value = undefined
    error.value = studioError(e)
  } finally { if (!disposed) busy.value = false }
}
</script>

<style scoped>
.photo-manager.is-shared { width: min(740px, 100%); }
.is-shared .manager-body { grid-template-columns: minmax(0, 1fr); }
.manager-modes { display: flex; flex: none; margin: 12px 16px 0; border-radius: 12px; background: #f1f5f9; padding: 4px; gap: 4px; }
.manager-modes button { flex: 1; border: none; border-radius: 9px; min-height: 38px; padding: 5px; background: transparent; font: inherit; font-size: .84rem; font-weight: 600; color: #475569; cursor: pointer; }
.manager-modes [aria-pressed="true"] { background: #fff; color: #1d4ed8; box-shadow: 0 1px 4px #0f172a20; }
.is-shared .manager-footer button { flex: 0 1 auto; }
.is-shared .manager-footer .erp-button--primary { flex: 1 1 auto; }
.manager-remove-options{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}.manager-remove-options label{width:100px;display:grid;gap:5px}.manager-remove-options img{width:85px;height:85px;object-fit:contain}.manager-remove-options input{width:18px;height:18px}.manager-products>.erp-button{margin-top:12px}

.photo-manager-backdrop{position:fixed;inset:0;z-index:10000;background:#0f172a80;display:flex;align-items:center;justify-content:center;padding:16px}
.photo-manager{width:min(1120px,100%);max-height:94dvh;background:#fff;border-radius:20px;overflow:hidden;display:flex;flex-direction:column}
h2,h3,p{margin:0}h2{font-size:1.2rem}h3{font-size:.95rem}header{display:flex;align-items:center;justify-content:space-between}small,p{color:#64748b;line-height:1.5}p{font-size:.83rem}button{touch-action:manipulation}label{font-size:.85rem}
.manager-body{display:grid;grid-template-columns:240px minmax(0,1fr);gap:24px;overflow-y:auto}.manager-products{min-width:0}.manager-products label{display:grid;gap:8px}.manager-products p{margin-top:10px}.manager-workspace{display:grid;align-content:start;gap:16px;min-width:0}.manager-heading{display:flex;justify-content:space-between;align-items:center;gap:12px}.manager-heading span{white-space:nowrap;font-size:.8rem;color:#64748b}
.manager-gallery{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}.manager-photo{border:1px solid #e2e8f0;border-radius:14px;padding:8px;min-width:0;background:#fff}.manager-photo.is-selected{border-color:#2563eb;box-shadow:0 0 0 1px #2563eb}.manager-thumbnail{position:relative;width:100%;aspect-ratio:1;background:#f8fafc;border-radius:10px;border:0;overflow:hidden;display:flex;align-items:center;justify-content:center}.manager-thumbnail img{width:100%;height:100%;object-fit:contain}.manager-thumbnail small{position:absolute;bottom:0;left:0;right:0;background:#eff6fff2;color:#1d4ed8;font-size:.75rem;padding:2px}
.manager-check{display:flex;align-items:center;gap:6px;font-size:.75rem;margin:8px 0}.manager-check input{width:16px;height:16px;accent-color:#2563eb}.manager-photo-actions{display:flex;flex-wrap:wrap;gap:4px}.manager-photo-actions button{font-size:.7rem;padding:5px 7px;min-height:32px}.manager-delete{color:#b91c1c}.manager-actions{display:flex;flex-wrap:wrap;gap:8px}.manager-empty{padding:22px;border:1px dashed #cbd5e1;border-radius:12px;text-align:center}.manager-references{display:grid;gap:12px;padding:14px;border:1px solid #dbe3ef;border-radius:14px;background:#f8fafc}.manager-reference-list{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:8px}.manager-reference-list article{min-width:0;display:flex;flex-direction:column;gap:4px}.manager-reference-list button:not(.manager-thumbnail){font-size:.65rem;padding:3px;min-height:32px}.manager-copy{border-top:1px solid #e2e8f0;padding-top:16px}.manager-copy summary{font-weight:600;font-size:.9rem;cursor:pointer}.manager-copy p{margin:12px 0}.manager-copy-controls{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}.manager-copy-controls label{min-width:0;display:grid;gap:6px}.manager-copy-preview ul{list-style:none;padding:0;max-height:200px;overflow:auto;font-size:.8rem}.manager-copy-preview li{display:grid;gap:3px;padding:8px 0;border-bottom:1px solid #e2e8f0}.manager-copy-preview span{color:#64748b}.manager-error{color:#b91c1c}.manager-notice{color:#047857}.manager-warning{padding:12px;background:#fffbeb;border:1px solid #fde68a;border-radius:12px}.manager-warning p{margin-bottom:10px;color:#92400e}.manager-footer{display:flex;justify-content:flex-end;align-items:center;gap:10px;flex-wrap:wrap}.manager-footer span{margin-right:auto;font-size:.8rem;color:#64748b}
@media(max-width:720px){.photo-manager-backdrop{padding:8px}.photo-manager{max-height:96dvh;border-radius:16px}.manager-body{grid-template-columns:1fr;gap:16px;padding:14px}.manager-products p{display:none}.manager-gallery{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.manager-copy-controls{grid-template-columns:1fr}.manager-reference-list{grid-template-columns:repeat(3,minmax(0,1fr))}.manager-footer{padding:12px}.manager-footer span{width:100%}.manager-footer button{flex:1}.manager-heading{align-items:start}}
</style>
