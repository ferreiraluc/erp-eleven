<template><MovementModal :items="items" initial-type="transfer" @saved="$emit('saved')" @close="$emit('close')" /></template>
<script setup lang="ts">
import MovementModal from './MovementModal.vue'
import type { InventoryItem } from '@/services/api'
defineProps<{ items: InventoryItem[] }>()
defineEmits<{ saved: []; close: [] }>()
</script>
