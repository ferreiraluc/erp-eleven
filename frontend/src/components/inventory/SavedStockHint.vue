<template>
  <small v-if="item.catalog_cached && item.catalog_saved_stock" class="saved-stock-hint">
    {{ uiText('Último saldo salvo') }}:
    {{ item.catalog_saved_stock.loja }} L | {{ item.catalog_saved_stock.deposito }} D
    · {{ formatDateTime(item.catalog_saved_stock.at, { dateStyle: 'short', timeStyle: 'short' }) }}
  </small>
</template>
<script setup lang="ts">
import type { InventoryItem } from '@/services/api'
import { uiText } from '@/i18n/uiText'
import { formatDateTime } from '@/utils/datetime'
defineProps<{ item: InventoryItem }>()
</script>
<style scoped>
.saved-stock-hint { display: block; color: #475569; font-size: 12px; line-height: 1.4; overflow-wrap: anywhere; }
</style>
