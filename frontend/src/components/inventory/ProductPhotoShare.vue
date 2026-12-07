<template>
  <Teleport to="body">
    <div class="erp-dialog-backdrop share-overlay" @click.self="!sharing && emit('close')">
      <section v-erp-dialog class="erp-dialog erp-dialog--md share-dialog" role="dialog" aria-modal="true" :aria-label="tr('Compartilhar fotos')">
        <header class="erp-dialog__header"><h2>{{ tr('Compartilhar fotos') }}</h2><button data-dialog-close class="erp-button erp-button--ghost erp-button--icon" :disabled="sharing" :aria-label="tr('Fechar')" @click="emit('close')">×</button></header>
        <main class="erp-dialog__body share-body">
          <p>{{ tr('Arquivos na qualidade disponível, sem nova compressão. Fotos repetidas são enviadas uma só vez; detalhes da IA não entram no lote.') }}</p>
          <label v-if="!photo">{{ tr('Fotos para compartilhar') }}<ErpDropdown v-model="scope" :options="options" :disabled="busy || sharing" :label="tr('Fotos para compartilhar')" /></label>
          <button v-if="!files.length" class="erp-button erp-button--primary" :disabled="busy" @click="prepare">{{ tr(busy ? 'Preparando fotos...' : 'Preparar fotos') }}<span v-if="busy && total"> · {{ progress }}/{{ total }}</span></button>
          <p v-if="error" role="alert">{{ tr(error) }}</p>
          <p v-if="missing.length">{{ tr('Produtos sem fotos') }}: {{ missing.join(', ') }}</p>
          <template v-if="files.length">
            <p>{{ files.length }} {{ tr('fotos prontas') }} · {{ (bytes / 1048576).toFixed(1) }} MB</p>
            <div class="share-preview"><figure v-for="(url, index) in urls" :key="url"><img loading="lazy" decoding="async" :src="url" :alt="files[index].name" /><figcaption>{{ files[index].name }}</figcaption></figure></div>
            <button v-if="canShare" class="erp-button erp-button--primary" :disabled="sharing" @click="share">{{ tr(native ? 'Compartilhar / salvar no aparelho' : 'Compartilhar no WhatsApp ou outro app') }}</button>
            <button v-if="!native" class="erp-button erp-button--secondary" :disabled="sharing" @click="download">{{ tr(files.length === 1 ? 'Baixar foto' : 'Baixar todas em ZIP') }}</button>
            <p>{{ tr('Escolha o WhatsApp e a conversa no menu do aparelho. O envio só acontece após sua confirmação no aplicativo.') }}</p>
          </template>
        </main>
      </section>
    </div>
  </Teleport>
</template>
<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { vErpDialog } from '@/directives/erpDialog'
import ErpDropdown from '@/components/ui/ErpDropdown.vue'
import { photoExport, photoZip, MAX_EXPORT_BYTES, type ExportPhoto } from '@/services/productPhotoExport'
import { shareNativeImages, usesNativeFiles } from '@/services/nativeFiles'
import { storedToken, tokenIsCurrent } from '@/services/sessionStorage'
import { studioError } from '@/services/productStudio'
import { useInventoryI18n } from './i18n'
const props = defineProps<{ itemIds: string[]; photo?: ExportPhoto }>()
const emit = defineEmits<{ close: [] }>(), { tr } = useInventoryI18n()
const scope = ref<'primary' | 'gallery'>('primary'), busy = ref(false), sharing = ref(false), error = ref('')
const files = ref<File[]>([]), urls = ref<string[]>([]), missing = ref<string[]>([]), progress = ref(0), total = ref(0)
const native = usesNativeFiles(), token = storedToken(), controller = new AbortController()
let alive = true
const current = () => alive && token !== null && storedToken() === token && tokenIsCurrent(token)
const options = computed(() => [{ value: 'primary', label: tr('Só a principal de cada produto') }, { value: 'gallery', label: tr('Todas as fotos da galeria') }])
const bytes = computed(() => files.value.reduce((n, f) => n + f.size, 0))
const canShare = computed(() => {
  if (native) return true
  try { return !!navigator.canShare && navigator.canShare({ files: files.value }) } catch { return false }
})
function clear() { urls.value.forEach(url => URL.revokeObjectURL(url)); urls.value = []; files.value = []; missing.value = [] }
watch(scope, clear)
onUnmounted(() => { alive = false; controller.abort(); clear() })
async function prepare() {
  if (busy.value || !current()) return
  busy.value = true; error.value = ''; clear(); total.value = 0; progress.value = 0
  if (props.itemIds.length > 100) { error.value = 'Selecione até 100 produtos por operação de fotos.'; busy.value = false; return }
  try {
    const manifest = props.photo ? { files: [props.photo], without_photos: [] } : await photoExport.manifest(props.itemIds, scope.value, controller.signal)
    const ready: File[] = []; let size = 0
    if (!current()) return
    missing.value = manifest.without_photos.map(i => i.name); total.value = manifest.files.length
    for (const descriptor of manifest.files) {
      const file = await photoExport.file(descriptor, controller.signal)
      if (!current()) return
      size += file.size
      if (size > MAX_EXPORT_BYTES) throw new Error('photo_export_limit')
      ready.push(file); progress.value = ready.length
    }
    files.value = ready; urls.value = ready.map(file => URL.createObjectURL(file))
    if (!ready.length) error.value = 'Nenhuma foto disponível nos produtos selecionados.'
  } catch (e) { if (current()) { clear(); error.value = studioError(e instanceof Error && e.message === 'photo_export_limit' ? e.message : e) } }
  finally { if (alive) busy.value = false }
}
async function share() {
  if (sharing.value || !files.value.length || !current()) return
  sharing.value = true; error.value = ''
  try {
    // Browser share starts directly in this click, after network preparation.
    if (native) await shareNativeImages(files.value, current)
    else await navigator.share({ files: files.value })
  } catch (e) {
    if (current() && (e as Error).name !== 'AbortError') error.value = 'O aparelho não conseguiu compartilhar. Tente novamente ou baixe as fotos.'
  } finally { if (alive) sharing.value = false }
}
async function download() {
  if (!current() || sharing.value || !files.value.length) return
  sharing.value = true
  try {
    const blob = files.value.length === 1 ? files.value[0] : await photoZip(files.value)
    if (!current()) return
    const url = URL.createObjectURL(blob), link = document.createElement('a')
    link.href = url; link.download = files.value.length === 1 ? files.value[0].name : 'eleven-fotos.zip'; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch { if (current()) error.value = 'Não foi possível exportar a imagem. Tente novamente.' }
  finally { if (alive) sharing.value = false }
}
</script>
<style scoped>
.share-overlay{position:fixed;inset:0;z-index:11000;background:#0f172a80;display:flex;align-items:center;justify-content:center;padding:12px}.share-dialog{background:white;width:min(620px,100%);max-height:92dvh;display:flex;flex-direction:column;border-radius:18px;overflow:hidden}.share-body{display:grid;gap:14px;overflow:auto}.share-dialog header{display:flex;align-items:center;justify-content:space-between}.share-dialog h2{font-size:1.15rem;margin:0}.share-body p{font-size:.85rem;color:#64748b;margin:0}.share-body [role=alert]{color:#b91c1c}.share-body label{display:grid;gap:8px}.share-preview{display:flex;gap:10px;overflow-x:auto}.share-preview figure{flex:0 0 110px;margin:0}.share-preview img{width:110px;height:110px;object-fit:contain}.share-preview figcaption{font-size:.65rem;overflow-wrap:anywhere}
</style>
