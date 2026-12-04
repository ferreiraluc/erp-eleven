<template>
  <Teleport to="body">
    <div class="detail-backdrop erp-dialog-backdrop" @click.self="$emit('close')">
      <section v-erp-dialog="true" class="erp-dialog erp-dialog--media detail-dialog" role="dialog" aria-modal="true" :aria-label="label" tabindex="-1">
        <header class="erp-dialog__header"><strong>{{ label }}</strong><button type="button" data-dialog-close class="erp-button erp-button--ghost erp-button--icon" :aria-label="tr('Fechar')" @click="$emit('close')">×</button></header>
        <div class="erp-dialog__body"><img :src="image" :alt="label" /></div>
      </section>
    </div>
  </Teleport>
</template>
<script setup lang="ts">
import { vErpDialog } from '@/directives/erpDialog'
import { useInventoryI18n } from './i18n'
defineProps<{ image: string; label: string }>()
defineEmits<{ (event: 'close'): void }>()
const { tr } = useInventoryI18n()
</script>
<style scoped>
.detail-backdrop{position:fixed;inset:0;z-index:14000;display:flex;align-items:center;justify-content:center;padding:12px;background:#0f172ab3}
.detail-dialog{width:min(900px,100%);max-height:94dvh;background:white;border-radius:16px;overflow:hidden}
header{display:flex;align-items:center;justify-content:space-between;gap:12px}
img{display:block;width:100%;height:min(75dvh,800px);object-fit:contain}
</style>
