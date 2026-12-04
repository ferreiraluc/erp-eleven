<template>
  <Teleport to="body">
    <div v-show="open" class="photo-overlay erp-dialog-backdrop">
      <section v-erp-dialog="open" class="photo-dialog erp-dialog erp-dialog--media" role="dialog" aria-modal="true" aria-labelledby="product-photo-title" tabindex="-1">
        <header class="erp-dialog__header"><div><h2 id="product-photo-title">{{ t(photoOnly ? 'photoTitle' : 'title') }}</h2><p>{{ t(photoOnly ? 'photoIntro' : 'intro') }}</p></div>
          <button data-dialog-close type="button" class="erp-button erp-button--ghost erp-button--icon" :aria-label="t('close')" :disabled="busy === 'generating'" @click="close">✕</button>
        </header>
        <div ref="photoBody" class="photo-body erp-dialog__body">
          <div class="photo-actions">
            <button type="button" class="erp-button erp-button--secondary erp-button--sm" :disabled="!!busy" @click="choosePhoto('photos')">{{ t('choose') }}</button>
            <button type="button" class="erp-button erp-button--secondary erp-button--sm" :disabled="!!busy" @click="choosePhoto('camera')">{{ t('camera') }}</button>
            <input ref="fileInput" hidden type="file" accept="image/jpeg,image/png,image/webp" @change="upload" />
            <input ref="cameraInput" hidden type="file" accept="image/jpeg,image/png,image/webp" capture="environment" @change="upload" />
            <small>{{ t('formats') }}</small>
          </div>
          <p v-if="busy" class="photo-status" role="status" aria-live="polite">{{ t(busy) }}</p>
          <p v-if="error || nativeError" class="photo-error" role="alert">{{ nativeError || t(error) }}</p>
          <section class="photo-tools" :aria-label="t('generate')">
            <label class="photo-brief">{{ tr('Orientações para a imagem') }}<textarea v-model="instructions" rows="3" maxlength="1000" :disabled="!!busy || editAttempted" :placeholder="tr('Ex.: destacar o logo e a textura; fundo claro. Para outra cor, descreva a variação desejada.')" /></label>
            <p class="photo-hint">{{ tr('Variações de cor são simulações. Confira a peça real antes de aplicar a foto ao catálogo.') }}</p>
            <p v-if="!original" class="photo-hint">{{ t('chooseForHanger') }}</p>
            <div class="photo-actions">
              <button type="button" class="erp-button erp-button--primary erp-button--sm" :disabled="!original || !!busy || editAttempted || !editingAvailable" @click="confirmPaid = true">{{ t('generate') }}</button>
              <button type="button" class="erp-button erp-button--secondary erp-button--sm" :disabled="!original || !!busy || !!cutout" @click="removeBackground">{{ t('remove') }}</button>
            </div>
            <div v-if="confirmPaid" class="photo-paid">
              <p>{{ t('paid') }}</p><small>{{ model }}</small>
              <div class="photo-actions"><button type="button" class="erp-button erp-button--primary erp-button--sm" :disabled="!!busy || !editingAvailable" @click="generate">{{ t('paidConfirm') }}</button>
              <button type="button" class="erp-button erp-button--ghost erp-button--sm" :disabled="!!busy" @click="confirmPaid = false">{{ t('back') }}</button></div>
            </div>
            <div v-if="original" class="photo-references">
              <p class="photo-hint">{{ t('referencesHint') }}</p>
              <div class="photo-actions"><figure v-for="(reference, index) in references" :key="index"><img :src="reference" :alt="t('original')" /><button type="button" :aria-label="t('removeReference')" :disabled="!!busy || editAttempted" @click="references.splice(index, 1)">×</button></figure>
                <button type="button" class="erp-button erp-button--secondary erp-button--sm" :disabled="!!busy || editAttempted || references.length >= 4" @click="chooseReferences">{{ t('addReferences') }}</button></div>
              <input ref="referenceInput" hidden type="file" accept="image/jpeg,image/png,image/webp" multiple @change="uploadReferences" />
            </div>
            <p v-if="original && !editingAvailable" class="photo-hint">{{ t('edit_unavailable') }}</p>
          </section>
          <div v-if="original" class="photo-workspace" :class="{ 'photo-workspace--only': photoOnly }">
            <div class="photo-preview">
              <div class="photo-comparison">
                <figure><img :src="original" :alt="t('original')" /><figcaption>{{ t('original') }}</figcaption></figure>
                <figure><img :src="selectedImage" :alt="t(selected)" /><figcaption>{{ t(selected) }}</figcaption></figure>
              </div>
              <div class="photo-options" role="group" :aria-label="t('choose')">
                <button v-for="option in options" :key="option" type="button" class="erp-control" :aria-pressed="selected === option" :disabled="!!busy" @click="selected = option">{{ t(option) }}</button>
              </div>
              <p v-if="hanger" class="photo-hint">{{ t('generatedWarning') }}</p>
              <p v-if="cost !== null" class="photo-hint">{{ t('cost', { amount: cost.toFixed(5) }) }}</p>
              <a :href="selectedImage" download="eleven-produto.jpg" class="photo-download">{{ t('download') }}</a>
            </div>
            <div v-if="!photoOnly" class="photo-fields">
              <button type="button" class="erp-button erp-button--primary erp-button--sm" :disabled="!!busy || analyzed" @click="analyze">{{ t('analyze') }}</button>
              <p class="photo-hint">{{ t('reviewHint') }}</p>
              <p v-if="noProduct" class="photo-hint" role="status">{{ t('noProduct') }}</p>
              <label v-for="field in fieldNames" :key="field">{{ t(field) }}
                <input v-model="fields[field]" :name="'photo-' + field" :maxlength="field === 'name' ? 200 : field === 'description' ? 1000 : field === 'color' || field === 'size' ? 50 : 100" :disabled="!!busy" />
                <small v-if="(field === 'brand' && brandEvidence) || (field === 'size' && sizeEvidence)">{{ t('evidence') }}: {{ field === 'brand' ? brandEvidence : sizeEvidence }}</small>
              </label>
              <p class="photo-hint">{{ t('manual') }}</p>
            </div>
          </div>
        </div>
        <footer class="erp-dialog__footer" v-if="original"><label v-if="selected === 'hanger' || (!draft && !photoOnly)" class="photo-reviewed"><input v-model="reviewed" type="checkbox" :disabled="!!busy" />{{ t('reviewed') }}</label>
          <p>{{ applyHint || t(photoOnly ? 'photoNext' : draft ? 'draftNext' : 'next') }}</p><button type="button" class="erp-button erp-button--primary" :disabled="(selected === 'hanger' && !reviewed) || (!draft && !photoOnly && (!reviewed || !fields.name.trim())) || !!busy" @click="apply">{{ t(photoOnly ? 'photoUse' : draft ? 'draftUse' : 'use') }}</button></footer>
      </section>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { vErpDialog } from '@/directives/erpDialog'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { productPhotoMessages } from './productPhotoMessages'
import { prepareGalleryFile } from '@/services/productGallery'
import { nativePhotoErrorText, nativePhotoSession, selectNativePhotos, usesNativePhotos, type NativePhotoSource } from '@/services/nativePhotos'
import { analyzePhoto, catalogForStorage, cutoutPhoto, generateCatalog, photoError, photoStatus, preparePhoto,
  type ProductPhotoFields, type ProductPhotoResult } from '@/services/productPhoto'
import { useInventoryI18n } from './i18n'
const { tr } = useInventoryI18n()
const instructions = ref('')
const { t } = useI18n({ useScope: 'local', messages: productPhotoMessages })
const props = withDefaults(defineProps<{ draft?: boolean; photoOnly?: boolean; applyHint?: string; open?: boolean; startWithHanger?: boolean; initialImage?: string }>(), { draft: false, photoOnly: false, open: true, startWithHanger: false })
const emit = defineEmits<{ (event: 'close'): void; (event: 'result', value: ProductPhotoResult): void }>()
const fieldNames: (keyof ProductPhotoFields)[] = ['name', 'brand', 'category', 'color', 'size', 'description']
const blank = (): ProductPhotoFields => ({ name: '', brand: '', category: '', color: '', size: '', description: '' })
const fields = reactive(blank())
const fileInput = ref<HTMLInputElement>(), cameraInput = ref<HTMLInputElement>()
const photoBody = ref<HTMLElement>()
const references = ref<string[]>([]), referenceInput = ref<HTMLInputElement>()
const original = ref(''), cutout = ref(''), hanger = ref('')
const selected = ref<'original' | 'cutout' | 'hanger'>('original')
const selectedImage = computed(() => selected.value === 'cutout' ? cutout.value : selected.value === 'hanger' ? hanger.value : original.value)
const options = computed(() => (['original', ...(cutout.value ? ['cutout'] : []), ...(hanger.value ? ['hanger'] : [])]) as ('original' | 'cutout' | 'hanger')[])
const reviewed = ref(false), analyzed = ref(false), noProduct = ref(false), confirmPaid = ref(false), editAttempted = ref(false)
const busy = ref(''), error = ref(''), editingAvailable = ref(false), model = ref(''), cost = ref<number | null>(null)
const nativeError = ref('')
const brandEvidence = ref(''), sizeEvidence = ref('')
const controller = new AbortController()
let alive = true
let selectionGeneration = 0
let appliedImage = ''
let seededImage: string | undefined
function seedImage() {
  const image = props.initialImage || ''
  if (props.initialImage === undefined || image === seededImage || busy.value) return
  seededImage = image
  if (image && (image === appliedImage || image === original.value)) return
  original.value = image; cutout.value = ''; hanger.value = ''; selected.value = 'original'
  Object.assign(fields, blank()); analyzed.value = false; reviewed.value = false; noProduct.value = false
  confirmPaid.value = false; editAttempted.value = false; cost.value = null; error.value = ''; nativeError.value = ''
  brandEvidence.value = ''; sizeEvidence.value = ''
}
watch([() => props.open, () => props.initialImage], () => { if (props.open) seedImage() }, { immediate: true })
watch(() => props.open, async open => {
  if (!open) selectionGeneration++
  if (open) { await nextTick(); if (photoBody.value) photoBody.value.scrollTop = 0 }
})
watch(original, () => { references.value = [] })
watch([fields, selected], () => { reviewed.value = false }, { deep: true, flush: 'sync' })
watch([() => props.open, () => props.startWithHanger, original, editingAvailable], () => {
  // The shortcut opens the cost confirmation; only its explicit button calls the paid API.
  if (props.open && props.startWithHanger && original.value && editingAvailable.value && !editAttempted.value) confirmPaid.value = true
})
onMounted(async () => {
  try { const status = await photoStatus(); if (alive) { editingAvailable.value = status.editing_available; model.value = status.model } } catch { /* Original and free cutout remain available. */ }
})
onUnmounted(() => { alive = false; selectionGeneration++; controller.abort() })
function close() { if (busy.value !== 'generating') { selectionGeneration++; emit('close') } }
function replacePhoto(image: string) {
  nativeError.value = ''
  original.value = image; cutout.value = ''; hanger.value = ''; selected.value = 'original'
  Object.assign(fields, blank()); analyzed.value = false; reviewed.value = false; noProduct.value = false
  confirmPaid.value = false; editAttempted.value = false; cost.value = null; brandEvidence.value = ''; sizeEvidence.value = ''
}
async function choosePhoto(source: NativePhotoSource) {
  if (busy.value || !props.open) return
  nativeError.value = ''
  if (!usesNativePhotos()) { (source === 'camera' ? cameraInput : fileInput).value?.click(); return }
  const generation = ++selectionGeneration
  const current = nativePhotoSession(() => alive && props.open && selectionGeneration === generation)
  busy.value = 'preparing'; error.value = ''
  try {
    const [file] = await selectNativePhotos(source, { isCurrent: current })
    if (!file || !current()) return
    const image = await preparePhoto(file)
    if (current()) replacePhoto(image)
  } catch (e) { if (alive && props.open && selectionGeneration === generation) nativeError.value = nativePhotoErrorText(e) }
  finally { if (alive) busy.value = '' }
}
async function upload(event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  busy.value = 'preparing'; error.value = ''; nativeError.value = ''
  try {
    const image = await preparePhoto(file)
    if (!alive) return
    replacePhoto(image)
  } catch { if (alive) error.value = 'invalid_image' } finally { if (alive) busy.value = '' }
}
async function analyze() {
  if (busy.value || analyzed.value || !original.value) return
  busy.value = 'analyzing'; error.value = ''; nativeError.value = ''; reviewed.value = false
  try {
    const result = await analyzePhoto(original.value, controller.signal)
    if (!alive) return
    for (const field of fieldNames) if (result[field]) fields[field] = result[field]
    noProduct.value = !result.single_product; brandEvidence.value = result.brand_evidence; sizeEvidence.value = result.size_evidence
    analyzed.value = true
  } catch (e) { if (alive) error.value = photoError(e) } finally { if (alive) busy.value = '' }
}
async function removeBackground() {
  if (busy.value || cutout.value || !original.value) return
  busy.value = 'removing'; error.value = ''; nativeError.value = ''; reviewed.value = false
  try { const result = await cutoutPhoto(original.value, controller.signal); if (alive) { cutout.value = result; selected.value = 'cutout' } }
  catch { if (alive) error.value = 'cutout_failed' } finally { if (alive) busy.value = '' }
}
async function addReferenceFiles(files: File[]) {
  if (busy.value || editAttempted.value) return
  const epoch = selectionGeneration, source = original.value
  busy.value = 'preparing'
  try { for (const file of files.slice(0, 4 - references.value.length)) { const photo = await prepareGalleryFile(file); if (!alive || !props.open || epoch !== selectionGeneration || source !== original.value) break; references.value.push(photo) } }
  catch { if (alive) error.value = 'invalid_image' }
  finally { if (alive) busy.value = '' }
}
async function uploadReferences(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files || []); input.value = ''
  await addReferenceFiles(files)
}
async function chooseReferences() {
  if (!usesNativePhotos()) { referenceInput.value?.click(); return }
  const epoch = selectionGeneration, source = original.value
  const current = nativePhotoSession(() => alive && props.open && !busy.value && epoch === selectionGeneration && source === original.value)
  try { const files = await selectNativePhotos('photos', { limit: 4 - references.value.length, isCurrent: current }); if (current()) await addReferenceFiles(files) }
  catch (e) { if (alive) nativeError.value = nativePhotoErrorText(e) }
}
async function generate() {
  if (busy.value || editAttempted.value || !confirmPaid.value || !original.value || !editingAvailable.value) return
  busy.value = 'generating'; error.value = ''; nativeError.value = ''; reviewed.value = false; editAttempted.value = true; confirmPaid.value = false
  try {
    const result = await generateCatalog(original.value, controller.signal, references.value, instructions.value)
    if (alive) { hanger.value = result.image; selected.value = 'hanger'; cost.value = result.estimated_cost_usd }
  } catch (e) { if (alive) error.value = photoError(e) } finally { if (alive) busy.value = '' }
}
async function apply() {
  if (busy.value || (selected.value === 'hanger' && !reviewed.value) || (!props.draft && !props.photoOnly && (!reviewed.value || !fields.name.trim()))) return
  busy.value = 'preparing'; error.value = ''; nativeError.value = ''
  try {
    const image_data = await catalogForStorage(selectedImage.value)
    const preserveOriginal = props.draft && selected.value === 'hanger'
    const primary = preserveOriginal ? await catalogForStorage(original.value) : image_data
    if (alive) { appliedImage = primary; emit('result', { ...fields, name: fields.name.trim(), image_data: primary, ...(preserveOriginal ? { generated_image: image_data } : {}), ...(props.draft && selected.value !== 'original' ? { original_image: original.value } : {}) }) }
  } catch { if (alive) error.value = 'invalid_image' } finally { if (alive) busy.value = '' }
}
</script>

<style scoped>
.photo-brief { display: grid; gap: .4rem; font-size: .85rem; }
.photo-brief textarea { width: 100%; box-sizing: border-box; padding: .7rem; border: 1px solid #cbd5e1; border-radius: 10px; }
.photo-references figure{position:relative;margin:0}.photo-references figure img{width:64px;height:64px;object-fit:contain;border:1px solid #e2e8f0;border-radius:8px}.photo-references figure button{position:absolute;top:0;right:0;background:white;border-radius:50%;width:24px;height:24px}
.photo-overlay{position:fixed;inset:0;background:#0f172a99;z-index:12000;display:flex;align-items:center;justify-content:center;padding:20px}
.photo-workspace.photo-workspace--only{grid-template-columns:minmax(0,1fr)}
.photo-dialog{width:min(960px,100%);max-height:92dvh;background:#fff;border-radius:18px;display:flex;flex-direction:column;overflow:hidden;color:#1e293b;box-shadow:0 20px 70px #0f172a40}
.photo-tools{margin-top:16px}.photo-dialog>header,.photo-dialog>footer{flex-shrink:0}.photo-body{overscroll-behavior:contain}.photo-tools .erp-button{max-width:100%;white-space:normal;height:auto}
header{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:20px 24px;border-bottom:1px solid #e2e8f0}h2{font-size:21px;margin:0 0 6px}p{margin:0;font-size:13px;line-height:1.5;color:#64748b}.photo-body{overflow:auto;padding:20px 24px;min-height:0}.photo-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px}small{font-size:11px;color:#64748b}.photo-workspace{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:24px;margin-top:20px}.photo-comparison{display:grid;grid-template-columns:1fr 1fr;gap:10px}figure{margin:0;min-width:0}figure img{width:100%;aspect-ratio:1;object-fit:contain;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc}figcaption{text-align:center;font-size:12px;margin-top:6px;color:#64748b}.photo-options{display:flex;flex-wrap:wrap;gap:6px;margin:16px 0}.photo-options button{font-size:12px;padding:7px 10px;border:1px solid #dbe3ef;border-radius:8px;background:white;color:#475569}.photo-options button[aria-pressed=true]{background:#eff6ff;border-color:#3b82f6;color:#1d4ed8}.photo-fields{display:flex;flex-direction:column;gap:12px}.photo-fields>button{align-self:flex-start}.photo-fields label{display:flex;flex-direction:column;gap:5px;font-size:12px;font-weight:600}.photo-fields input{border:1px solid #cbd5e1;border-radius:8px;padding:9px 10px;min-width:0;font-size:14px;color:#1e293b;background:white}.photo-fields input:focus{outline:2px solid #93c5fd;outline-offset:1px}.photo-hint{font-size:12px;margin:10px 0}.photo-paid,.photo-status{background:#eff6ff;padding:12px;border-radius:10px;margin-top:12px}.photo-paid p{margin-bottom:10px;color:#334155}.photo-error{margin-top:12px;background:#fff1f2;color:#9f1239;padding:10px;border-radius:8px}.photo-download{font-size:12px;color:#2563eb;display:inline-block;margin-top:12px}footer{padding:16px 24px;border-top:1px solid #e2e8f0;background:#f8fafc}footer p{font-size:11px;margin:8px 0 12px}.photo-reviewed{display:flex;align-items:flex-start;gap:8px;font-size:13px}.photo-reviewed input{accent-color:#2563eb;margin-top:3px}
@media(max-width:600px){.photo-overlay{padding:8px}.photo-dialog{max-height:96dvh;border-radius:14px}header,.photo-body,footer{padding:14px}h2{font-size:18px}.photo-workspace{grid-template-columns:1fr;gap:18px}.photo-comparison img{max-height:210px}.photo-actions small{width:100%}.photo-fields input{font-size:16px}footer .erp-button{width:100%}}
</style>
