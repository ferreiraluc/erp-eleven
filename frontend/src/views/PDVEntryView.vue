<template>
  <OrderCheckout v-if="conditionalId" :key="conditionalId" :pedido-id="conditionalId" />
  <div v-else-if="loading || error" class="workspace-status" role="status">
    {{ error || uiText('Carregando pedido…') }}
    <button v-if="error" class="erp-button" @click="openRoute">{{ uiText('Tentar novamente') }}</button>
    <button class="erp-button" @click="router.push('/pdv')">{{ uiText('Voltar ao PDV') }}</button>
  </div>
  <PDVView v-else-if="workspaces.active" :key="workspaces.active.id" :workspace="workspaces.active.store">
    <template #workspaces>
      <nav class="pdv-workspaces" :aria-label="uiText('Atendimentos do PDV')">
        <div class="workspace-tabs" role="tablist">
          <div v-for="tab in workspaces.tabs" :key="tab.id" role="presentation"
            class="workspace-tab" :class="{ active: tab.id === workspaces.activeId }">
            <button role="tab" :aria-selected="tab.id === workspaces.activeId" class="workspace-tab-select" @click="switchTab(tab.id)">
              <span>{{ tab.store.clienteNome || tab.label }}</span><small>{{ tab.store.cartCount }} {{ uiText('itens') }}{{ tab.store.order ? ' · ' + reservationStatusLabel(tab.store.order.commerce_status) : '' }}</small>
            </button>
            <button type="button" class="workspace-tab-close" :disabled="tab.store.loading || !!tab.store.pendingOrder || tab.store.checkoutUncertain"
              :aria-label="uiText('Fechar atendimento') + ': ' + (tab.store.clienteNome || tab.label)" @click="closeTab(tab.id)">×</button>
          </div>
        </div>
        <button type="button" class="workspace-add erp-button erp-button--secondary erp-button--icon" :aria-label="uiText('Novo atendimento')" :title="uiText('Novo atendimento')" :disabled="workspaces.tabs.length >= workspaces.limit" @click="newTab">+</button>
      </nav>
      <p v-if="workspaces.storageError" class="workspace-warning" role="alert">{{ uiText('O aparelho não conseguiu guardar os rascunhos. Salve os pedidos antes de fechar o app.') }}</p>
    </template>
  </PDVView>
</template>

<script setup lang="ts">
import { ref, watch, onUnmounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PDVView from './PDVView.vue'
import OrderCheckout from '@/components/pdv/OrderCheckout.vue'
import { usePdvWorkspaces } from '@/stores/pdvWorkspaces'
import { useAuthStore } from '@/stores/auth'
import { orderReservations, reservationError, reservationStatusLabel } from '@/services/orderReservations'
import { uiText } from '@/i18n/uiText'

const route = useRoute()
const router = useRouter(), workspaces = usePdvWorkspaces(), auth = useAuthStore()
const loading = ref(false), error = ref(''), conditionalId = ref('')
let generation = 0
async function openRoute() {
  const request = ++generation, token = auth.token
  error.value = ''; loading.value = false; conditionalId.value = ''
  const id = typeof route.query.pedido_id === 'string' ? route.query.pedido_id : ''
  if (!id) {
    if (route.query.novo_pedido) {
      const tab = workspaces.create(uiText('Novo pedido'))
      if (tab) tab.store.mode = 'reserved'
      else error.value = uiText('Feche um atendimento antes de abrir outro.')
      void router.replace('/pdv')
    }
    return
  }
  const existing = workspaces.tabs.find(tab => tab.store.order?.id === id)
  if (existing) { workspaces.select(existing.id); return }
  loading.value = true
  try {
    const order = await orderReservations.detail(id)
    if (request !== generation || token !== auth.token) return
    if (!['quote', 'reserved'].includes(order.commerce_status)) { conditionalId.value = id; return }
    const tab = workspaces.create(order.numero_pedido)
    if (!tab) throw new Error('limit')
    tab.store.loadOrder(order)
  } catch (cause) { if (request === generation) error.value = cause instanceof Error && cause.message === 'limit' ? uiText('Feche um atendimento antes de abrir outro.') : reservationError(cause) }
  finally { if (request === generation) loading.value = false }
}
function switchTab(id: string) { workspaces.select(id); if (route.query.pedido_id) void router.replace('/pdv') }
function newTab() { workspaces.create(); if (route.query.pedido_id) void router.replace('/pdv') }
function closeTab(id: string) {
  const tab = workspaces.tabs.find(tab => tab.id === id)
  if (!tab || tab.store.loading || tab.store.pendingOrder || tab.store.checkoutUncertain) return
  if ((tab.store.cart.length || tab.store.payments.length) && !confirm(uiText('Fechar este atendimento e descartar as alterações ainda não salvas? Pedidos já salvos serão preservados.'))) return
  const wasActive = tab.id === workspaces.activeId
  workspaces.close(tab.id)
  if (wasActive && route.query.pedido_id) void router.replace('/pdv')
}
watch(() => [route.query.pedido_id, route.query.novo_pedido], openRoute, { immediate: true })
onUnmounted(() => generation++)
</script>

<style scoped>
.pdv-workspaces{display:flex;align-items:center;gap:6px;padding:6px 10px;background:#fff;border-bottom:1px solid #e2e8f0;flex-shrink:0}
.workspace-tabs{display:flex;gap:6px;overflow-x:auto;flex:1;min-width:0;scrollbar-width:thin}
.workspace-tab{display:flex;align-items:center;flex-shrink:0;max-width:230px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;text-align:left;color:#475569}
.workspace-tab-select{display:flex;flex-direction:column;gap:2px;min-width:0;min-height:44px;padding:7px 8px 7px 10px;border:0;border-radius:10px;background:none;color:inherit;text-align:left;cursor:pointer}
.workspace-tab-close{flex:0 0 44px;align-self:stretch;min-height:44px;padding:0;border:0;border-radius:0 10px 10px 0;background:none;color:#64748b;font-size:20px;cursor:pointer}
.workspace-tab-close:hover{background:#e2e8f0}.workspace-tab-close:disabled{opacity:.35;cursor:default}.workspace-add{flex-shrink:0;min-width:44px;min-height:44px;font-size:22px}
.workspace-tab-select:focus-visible,.workspace-tab-close:focus-visible{outline:2px solid #2563eb;outline-offset:-2px}
.workspace-tab span{max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:12px;font-weight:650}.workspace-tab small{font-size:10px;color:#64748b}.workspace-tab.active{background:#eff6ff;border-color:#93c5fd;color:#1d4ed8}
.workspace-warning{margin:0;padding:7px 12px;font-size:12px;background:#fffbeb;color:#92400e}.workspace-status{padding:24px;display:flex;gap:12px;flex-wrap:wrap}
</style>
