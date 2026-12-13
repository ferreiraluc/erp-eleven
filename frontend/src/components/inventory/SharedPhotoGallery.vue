<template>
  <section class="shared-photos">
    <div class="photo-upload">
      <div class="photo-actions">
        <button type="button" class="erp-button erp-button--primary" :disabled="locked || staged.length >= 5" @click="emit('choose', 'photos')">
          <ImagePlus :size="18" aria-hidden="true" />{{ tr('Adicionar fotos') }}
        </button>
        <button type="button" class="erp-button erp-button--secondary" :disabled="locked || staged.length >= 5" @click="emit('choose', 'camera')">
          <Camera :size="18" aria-hidden="true" />{{ tr('Câmera') }}
        </button>
      </div>
      <p v-if="!staged.length">{{ tr('A primeira foto será a principal em todos os produtos. As fotos atuais serão mantidas.') }}</p>
      <p v-else-if="!main">{{ tr('As fotos serão adicionadas sem trocar as principais atuais.') }}</p>
      <p v-else>{{ tr('A foto com estrela será a principal. As demais ficarão na galeria.') }}</p>
    </div>
    <div v-if="staged.length" class="photo-strip staged">
      <article v-for="(key, index) in staged" :key="key" :class="{ cover: key === main }">
        <button type="button" class="preview" :aria-label="tr('Ampliar foto {number}', { number: index + 1 })" @click="emit('zoom', key)">
          <img v-if="previews[key]" :src="previews[key]" alt="" />
        </button>
        <button type="button" class="remove" :disabled="locked" :aria-label="tr('Retirar foto {number} da seleção', { number: index + 1 })" @click="emit('remove', key)">
          <X :size="16" aria-hidden="true" />
        </button>
        <button type="button" class="erp-button erp-button--sm erp-button--ghost" :aria-pressed="key === main" :disabled="locked" @click="emit('primary', key === main ? '' : key)">
          <Star :size="15" :fill="key === main ? 'currentColor' : 'none'" aria-hidden="true" />{{ tr(key === main ? 'Principal' : 'Tornar principal') }}
        </button>
        <button type="button" class="erp-button erp-button--sm erp-button--ghost" :disabled="locked" @click="emit('edit', key)">{{ tr('Editar foto') }}</button>
        <button v-if="key === main" type="button" class="erp-button erp-button--sm erp-button--ghost" :disabled="locked" @click="emit('primary', '')">{{ tr('Manter principais atuais') }}</button>
      </article>
    </div>
    <div class="source">
      <label>{{ tr('Reutilizar fotos de') }}
        <ErpDropdown :model-value="source.id" :options="products" :disabled="locked" :label="tr('Reutilizar fotos de')" @update:model-value="emit('navigate', String($event))" />
      </label>
      <div v-if="source.gallery.length" class="photo-strip">
        <article v-for="(key, index) in source.gallery" :key="key">
          <button type="button" class="preview" :aria-label="tr('Ampliar foto cadastrada {number}', { number: index + 1 })" @click="emit('zoom', key)">
            <img v-if="previews[key]" :src="previews[key]" alt="" />
          </button>
          <button type="button" class="erp-button erp-button--sm erp-button--secondary" :disabled="locked || main === key || (staged.length >= 5 && !staged.includes(key))" @click="emit('primary', key)">
            {{ tr(main === key ? 'Principal' : 'Tornar principal') }}
          </button>
          <button type="button" class="erp-button erp-button--sm erp-button--ghost" :disabled="locked || staged.includes(key) || staged.length >= 5" @click="emit('add', key)">
            {{ tr(staged.includes(key) ? 'Selecionada' : 'Como adicional') }}
          </button>
        </article>
      </div>
      <p v-else>{{ tr('Este produto está sem fotos na galeria.') }}</p>
    </div>
  </section>
</template>

<script setup lang="ts">
import { Camera, ImagePlus, Star, X } from 'lucide-vue-next'
import ErpDropdown from '@/components/ui/ErpDropdown.vue'
import type { ManagedPhotos } from '@/services/productPhotoManager'
import type { NativePhotoSource } from '@/services/nativePhotos'
import { useInventoryI18n } from './i18n'

defineProps<{
  source: ManagedPhotos
  products: { value: string; label: string; description: string }[]
  staged: string[]
  main: string
  previews: Record<string, string>
  locked: boolean
}>()
const emit = defineEmits<{
  choose: [source: NativePhotoSource]
  primary: [key: string]
  add: [key: string]
  remove: [key: string]
  edit: [key: string]
  zoom: [key: string]
  navigate: [id: string]
}>()
const { tr } = useInventoryI18n()
</script>

<style scoped>
.shared-photos, .source, .source label { display: grid; gap: 12px; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.photo-upload { background: #f1f6ff; border: 1px dashed #b5cdfc; border-radius: 14px; padding: 18px 12px; text-align: center; }
.photo-actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; margin-bottom: 10px; }
.photo-actions button { min-height: 44px; }
p { margin: 0; font-size: .82rem; line-height: 1.45; color: #475569; }
.photo-strip { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(min(135px, 47%), 1fr)); }
article { position: relative; min-width: 0; display: flex; flex-direction: column; padding: 6px; gap: 4px; border-radius: 12px; border: 1px solid #dbe3ef; }
.preview { touch-action: manipulation; cursor: zoom-in; width: 100%; aspect-ratio: 1; border: 0; background: #f8fafc; padding: 0; border-radius: 8px; overflow: hidden; }
img { display: block; width: 100%; height: 100%; object-fit: contain; }
.remove { position: absolute; top: 8px; right: 8px; display: grid; place-items: center; width: 34px; height: 34px; border-radius: 50%; border: 1px solid #e2e8f0; background: #fffffff2; color: #334155; cursor: pointer; }
.cover { border-color: #2563eb; box-shadow: 0 0 0 1px #2563eb; }
article .erp-button { font-size: .76rem; padding: 5px 3px; white-space: normal; min-height: 36px; }
.cover [aria-pressed="true"] { background: #eff6ff; color: #1d4ed8; }
.staged article:only-child { grid-column: 1/-1; display: grid; grid-template-columns: min(42%, 150px) minmax(0, 1fr); align-content: center; }
.staged article:only-child .preview { grid-row: 1/4; align-self: center; }
.staged article:only-child .remove { right: auto; left: 8px; }
.source { border-top: 1px solid #e2e8f0; padding-top: 14px; }
.source label { gap: 6px; font-size: .85rem; font-weight: 600; }
@media (max-width: 440px) { .photo-actions button { flex: 1 0 auto; padding: 8px; font-size: .85rem; } }
</style>
