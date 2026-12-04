<template>
  <div class="modal-overlay erp-dialog-backdrop" @click.self="close">
    <div v-erp-dialog class="modal-container erp-dialog erp-dialog--md">
      <header class="modal-header erp-dialog__header">
        <h2>{{ tr('Movimentação de Estoque') }} · {{ rows.length }}</h2>
        <button
          data-dialog-close
          :aria-label="tr('Fechar')"
          :disabled="saving"
          @click="close"
          class="erp-button erp-button--secondary erp-button--icon"
        >
          ×
        </button>
      </header>
      <div class="modal-body erp-dialog__body">
        <p v-if="unknownStock" role="alert" class="stock-warning">
          {{
            tr(
              'Um ou mais saldos não foram informados. Movimentações ficam bloqueadas até a revisão dos dados do estoque.',
            )
          }}
        </p>
        <p v-if="readOnly" class="stock-warning">
          {{ tr('Acesso de consulta: nenhuma movimentação pode ser registrada.') }}
        </p>
        <p v-if="pending" role="status" class="stock-warning">
          {{
            tr('Confirmação pendente. Recupere o resultado antes de iniciar outra movimentação.')
          }}
        </p>
        <p v-if="rows.length > 100" role="alert" class="stock-warning">
          {{ tr('Selecione até 100 produtos por movimentação.') }}
        </p>
        <ul v-if="pending" class="pending-summary">
          <li v-for="entry in pending.items" :key="entry.item_id">
            {{ rows.find((row) => row.id === entry.item_id)?.name || entry.item_id }} ·
            {{ entry.quantity }} ·
            {{
              tr(movementTypes.find((type) => type.value === entry.movement_type)?.label || '')
            }}
            · {{ entry.location || entry.location_from }}
            {{ entry.location_to ? '→ ' + entry.location_to : '' }}
          </li>
        </ul>
        <fieldset
          :disabled="unknownStock || readOnly || saving || !!pending"
          class="movement-fields"
        >
          <div class="movement-type-grid">
            <button
              v-for="type in movementTypes"
              :key="type.value"
              type="button"
              class="erp-control type-btn"
              :class="[type.color, { active: kind === type.value }]"
              :aria-pressed="kind === type.value"
              @click="kind = type.value"
            >
              {{ tr(type.label) }}
            </button>
          </div>
          <div class="loc-toggle">
            <template v-if="kind === 'transfer'">
              <button
                class="erp-control loc-btn"
                :class="{ active: location === 'deposito' }"
                @click="location = 'deposito'"
              >
                {{ tr('Depósito → Loja') }}
              </button>
              <button
                class="erp-control loc-btn"
                :class="{ active: location === 'loja' }"
                @click="location = 'loja'"
              >
                {{ tr('Loja → Depósito') }}
              </button>
            </template>
            <template v-else>
              <button
                class="erp-control loc-btn"
                :class="{ active: location === 'loja' }"
                @click="location = 'loja'"
              >
                {{ tr('Loja') }}
              </button>
              <button
                class="erp-control loc-btn"
                :class="{ active: location === 'deposito' }"
                @click="location = 'deposito'"
              >
                {{ tr('Depósito') }}
              </button>
            </template>
          </div>
          <p class="stock-help">
            {{
              kind === 'adjustment'
                ? tr('Informe o saldo final de cada produto no local escolhido.')
                : tr('Informe a quantidade a movimentar de cada produto.')
            }}
          </p>
          <div v-if="rows.length > 1" class="apply-quantity">
            <StockQuantityInput
              v-model="commonQuantity"
              :min="0"
              :aria-label="tr('Quantidade para todos')"
            />
            <button class="erp-button erp-button--secondary erp-button--sm" @click="applyQuantity">
              {{ tr('Aplicar a todos') }}
            </button>
            <button
              v-if="kind === 'transfer' || kind === 'exit'"
              class="erp-button erp-button--ghost erp-button--sm"
              @click="setAllMax"
            >
              {{ tr('Máximo disponível') }}
            </button>
          </div>
          <div class="movement-products">
            <div v-for="row in rows" :key="row.id" class="movement-product item-info">
              <div class="movement-identity">
                <strong class="item-name">{{ row.name }}</strong
                ><small>{{
                  [row.color, row.size, row.inventory_code].filter(Boolean).join(' · ')
                }}</small>
                <div class="item-stock-row">
                  <span class="item-stock"
                    >{{ tr('Loja:') }} <strong>{{ displayStock(row.stock_loja) }}</strong></span
                  ><span class="item-stock"
                    >{{ tr('Depósito:') }}
                    <strong>{{ displayStock(row.stock_deposito) }}</strong></span
                  >
                </div>
                <small v-if="(row.reserved_loja || 0) + (row.reserved_deposito || 0)">{{
                  tr('{count} reservado(s)', {
                    count: (row.reserved_loja || 0) + (row.reserved_deposito || 0),
                  })
                }}</small>
              </div>
              <StockQuantityInput
                v-model="quantities[row.id]"
                :min="0"
                :max="maxQuantity(row)"
                :aria-label="tr('Quantidade') + ' · ' + row.name"
              />
            </div>
          </div>
          <label v-if="kind === 'entry'" class="form-group"
            >{{ tr('Custo Unitário')
            }}<input v-model.number="unitCost" type="number" min="0" step="0.01" class="form-input"
          /></label>
          <label class="form-group"
            >{{ tr('Motivo') }} {{ kind === 'adjustment' ? '*' : ''
            }}<input v-model="reason" class="form-input" maxlength="1000"
          /></label>
          <label class="form-group"
            >{{ tr('Observações')
            }}<textarea v-model="notes" class="form-input" rows="2" maxlength="2000" />
          </label>
          <label class="checkbox-label"
            ><input v-model="confirmed" type="checkbox" />{{
              tr('Conferi os produtos, o local e as quantidades.')
            }}</label
          >
        </fieldset>
        <p v-if="error" role="alert" class="error-msg">{{ tr(error) }}</p>
      </div>
      <footer class="modal-footer erp-dialog__footer">
        <button
          :disabled="saving"
          @click="close"
          class="btn btn-secondary erp-button erp-button--secondary"
        >
          {{ tr('Cancelar') }}
        </button>
        <button
          @click="submit"
          :disabled="
            saving ||
            readOnly ||
            recoveryInvalid ||
            (!pending && (unknownStock || !confirmed || !valid))
          "
          class="btn btn-primary erp-button erp-button--primary"
        >
          {{ saving ? tr('Salvando...') : pending ? tr('Recuperar confirmação') : tr('Registrar') }}
        </button>
      </footer>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import StockQuantityInput from './StockQuantityInput.vue'
import { vErpDialog } from '@/directives/erpDialog'
import { useInventoryI18n } from './i18n'
import { useAuthStore } from '@/stores/auth'
import { inventoryAPI, type InventoryItem, type ReviewedMovementBatch } from '@/services/api'
import { availableStock, displayStock, hasKnownStock } from '@/services/inventoryStock'
type Kind = 'entry' | 'exit' | 'adjustment' | 'transfer'
const props = defineProps<{
  item?: InventoryItem | null
  items?: InventoryItem[]
  initialType?: Kind
  readOnly?: boolean
}>()
const emit = defineEmits<{ saved: []; close: [] }>()
const { tr } = useInventoryI18n()
const auth = useAuthStore()
const rows = (props.items || (props.item ? [props.item] : [])).map((row) => ({ ...row }))
const kind = ref<Kind>(props.initialType || 'entry'),
  location = ref<'loja' | 'deposito'>(props.initialType === 'transfer' ? 'deposito' : 'loja')
const quantities = ref<Record<string, number>>({}),
  commonQuantity = ref(1)
const reason = ref(''),
  notes = ref(''),
  unitCost = ref<number | ''>(''),
  confirmed = ref(false),
  saving = ref(false),
  error = ref(''),
  recoveryInvalid = ref(false)
const storageKey = `eleven:movement:pending:${auth.user?.id || 'session'}`
const pending = ref<ReviewedMovementBatch | null>(null)
try {
  const saved = sessionStorage.getItem(storageKey)
  if (saved) {
    const value = JSON.parse(saved) as ReviewedMovementBatch
    if (
      !value.request_key ||
      value.confirmed !== true ||
      !Array.isArray(value.items) ||
      !value.items.length ||
      value.items.length > 100
    )
      throw new Error('invalid')
    pending.value = value
  }
} catch {
  recoveryInvalid.value = true
  error.value = 'Não foi possível recuperar a confirmação. Confira o estoque antes de continuar.'
}
const movementTypes: { value: Kind; label: string; color: string }[] = [
  { value: 'entry', label: 'Entrada', color: 'green' },
  { value: 'exit', label: 'Saída', color: 'red' },
  { value: 'adjustment', label: 'Ajuste', color: 'yellow' },
  { value: 'transfer', label: 'Transferência', color: 'blue' },
]
const unknownStock = computed(() => rows.some((row) => !hasKnownStock(row)))
function maxQuantity(row: InventoryItem) {
  return kind.value === 'transfer' || kind.value === 'exit'
    ? Math.max(0, availableStock(row, location.value) ?? 0)
    : 2147483647
}
watch(
  [kind, location],
  () => {
    quantities.value = Object.fromEntries(
      rows.map((row) => [
        row.id,
        kind.value === 'adjustment'
          ? Math.max(0, row[`stock_${location.value}`] ?? 0)
          : Math.min(1, maxQuantity(row)),
      ]),
    )
    confirmed.value = false
  },
  { immediate: true },
)
watch(
  [quantities, reason, notes, unitCost],
  () => {
    confirmed.value = false
  },
  { deep: true },
)
const valid = computed(
  () =>
    rows.length > 0 &&
    rows.length <= 100 &&
    rows.every(
      (row) =>
        Number.isInteger(quantities.value[row.id]) &&
        quantities.value[row.id] >= 0 &&
        quantities.value[row.id] <= maxQuantity(row),
    ) &&
    (kind.value === 'adjustment'
      ? !!reason.value.trim()
      : rows.some((row) => quantities.value[row.id] > 0)) &&
    (unitCost.value === '' || (Number.isFinite(unitCost.value) && unitCost.value >= 0)),
)
function applyQuantity() {
  if (Number.isInteger(commonQuantity.value) && commonQuantity.value >= 0)
    rows.forEach((row) => (quantities.value[row.id] = commonQuantity.value))
}
function setAllMax() {
  rows.forEach((row) => (quantities.value[row.id] = maxQuantity(row)))
}
function close() {
  if (!saving.value) emit('close')
}
async function submit() {
  if (
    saving.value ||
    props.readOnly ||
    recoveryInvalid.value ||
    (!pending.value && (!valid.value || !confirmed.value || unknownStock.value))
  )
    return
  error.value = ''
  if (!pending.value) {
    pending.value = {
      request_key: crypto.randomUUID(),
      confirmed: true,
      items: rows
        .filter((row) => kind.value === 'adjustment' || quantities.value[row.id] > 0)
        .map((row) => ({
          item_id: row.id,
          movement_type: kind.value,
          quantity: quantities.value[row.id],
          reason: reason.value || undefined,
          notes: notes.value || undefined,
          unit_cost: kind.value === 'entry' && unitCost.value !== '' ? unitCost.value : undefined,
          location: kind.value === 'transfer' ? undefined : location.value,
          location_from: kind.value === 'transfer' ? location.value : undefined,
          location_to:
            kind.value === 'transfer'
              ? location.value === 'loja'
                ? 'deposito'
                : 'loja'
              : undefined,
          expected_loja: row.stock_loja!,
          expected_deposito: row.stock_deposito!,
          expected_total: row.current_stock!,
          expected_reserved_loja: row.reserved_loja || 0,
          expected_reserved_deposito: row.reserved_deposito || 0,
        })),
    }
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(pending.value))
    } catch {
      pending.value = null
      error.value = 'Não foi possível guardar a confirmação neste aparelho. Tente novamente.'
      return
    }
  }
  saving.value = true
  try {
    await inventoryAPI.reviewedMovements(pending.value)
    try {
      sessionStorage.removeItem(storageKey)
    } catch {
      /* The receipt still prevents duplicate application. */
    }
    pending.value = null
    emit('saved')
  } catch (exc: unknown) {
    const failure = exc as { response?: { status?: number; data?: { detail?: unknown } } }
    const detail = failure.response?.data?.detail
    error.value =
      typeof detail === 'string'
        ? detail
        : 'Não foi possível confirmar. Recupere a mesma solicitação.'
    if (failure.response?.status && [400, 401, 403, 409, 422].includes(failure.response.status)) {
      try {
        sessionStorage.removeItem(storageKey)
      } catch {
        recoveryInvalid.value = true
      }
      pending.value = null
      confirmed.value = false
    }
  } finally {
    saving.value = false
  }
}
</script>
<style scoped>
.movement-fields {
  display: contents;
}
.stock-warning {
  margin: 0;
  padding: 0.75rem;
  border-radius: 8px;
  background: #fffbeb;
  color: #92400e;
  font-size: 0.85rem;
}
.stock-help {
  margin: 0;
}
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 1rem;
}
.modal-container {
  background: white;
  border-radius: 12px;
  width: 100%;
  max-width: 640px;
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 1rem 1.25rem;
  border-bottom: 1px solid #e5e7eb;
}
.modal-header h2 {
  margin: 0;
  font-size: 1.1rem;
  font-weight: 600;
}
.close-btn {
  background: none;
  border: none;
  cursor: pointer;
  color: #6b7280;
}
.modal-body {
  flex: 1;
  overflow-y: auto;
  padding: 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 1rem;
}
.item-info {
  background: #f9fafb;
  border-radius: 8px;
  padding: 0.75rem;
  display: flex;
  justify-content: space-between;
  align-items: center;
}
.item-name {
  font-weight: 600;
  color: #111827;
}
.item-stock {
  font-size: 0.85rem;
  color: #6b7280;
}
.form-group {
  display: flex;
  flex-direction: column;
  gap: 0.25rem;
}
.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1rem;
}
.form-group label {
  font-size: 0.8rem;
  font-weight: 500;
  color: #374151;
}
.form-group label.required::after {
  content: ' *';
  color: #ef4444;
}
.form-input {
  padding: 0.5rem 0.75rem;
  border: 1px solid #d1d5db;
  border-radius: 6px;
  font-size: 0.9rem;
  outline: none;
  width: 100%;
  box-sizing: border-box;
}
.form-input:focus {
  border-color: #3b82f6;
}
.form-input.error {
  border-color: #ef4444;
}
.form-input.small {
  padding: 0.5rem;
}
.error-msg {
  font-size: 0.75rem;
  color: #ef4444;
}
.movement-type-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.5rem;
}
.type-btn {
  padding: 0.6rem;
  border: 2px solid #e5e7eb;
  border-radius: 8px;
  cursor: pointer;
  background: white;
  font-size: 0.85rem;
  font-weight: 500;
  transition: all 0.15s;
}
.type-btn.active.green {
  background: #dcfce7;
  border-color: #16a34a;
  color: #15803d;
}
.type-btn.active.red {
  background: #fee2e2;
  border-color: #dc2626;
  color: #dc2626;
}
.type-btn.active.yellow {
  background: #fef9c3;
  border-color: #ca8a04;
  color: #a16207;
}
.type-btn.active.blue {
  background: #dbeafe;
  border-color: #2563eb;
  color: #1d4ed8;
}
.checkbox-label {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: 0.9rem;
  cursor: pointer;
}
.batch-list {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}
.batch-line {
  display: flex;
  gap: 0.5rem;
  align-items: center;
}
.remove-btn {
  padding: 0.4rem 0.6rem;
  background: #fee2e2;
  border: none;
  border-radius: 6px;
  cursor: pointer;
  color: #dc2626;
  font-size: 1rem;
}
.add-line-btn {
  padding: 0.5rem;
  background: #f3f4f6;
  border: 1px dashed #d1d5db;
  border-radius: 6px;
  cursor: pointer;
  color: #374151;
  font-size: 0.85rem;
}
.modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  padding: 1rem 1.25rem;
  border-top: 1px solid #e5e7eb;
}
.btn {
  padding: 0.5rem 1.25rem;
  border-radius: 6px;
  font-size: 0.9rem;
  cursor: pointer;
  border: none;
  font-weight: 500;
}
.btn-primary {
  background: #3b82f6;
  color: white;
}
.btn-primary:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
.btn-secondary {
  background: #f3f4f6;
  color: #374151;
  border: 1px solid #d1d5db;
}
.item-stock-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.item-stock-sep {
  color: #d1d5db;
}
.loc-toggle {
  display: flex;
  gap: 0.5rem;
}
.loc-btn {
  flex: 1;
  padding: 0.5rem;
  border: 2px solid #e5e7eb;
  border-radius: 8px;
  cursor: pointer;
  background: white;
  font-size: 0.85rem;
  font-weight: 500;
  transition: all 0.15s;
}
.loc-btn.active {
  background: #dbeafe;
  border-color: #3b82f6;
  color: #1d4ed8;
}
.loc-btn-wide {
  font-size: 0.8rem;
}
.movement-fields {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.movement-products {
  display: grid;
  gap: 0.5rem;
}
.movement-product {
  gap: 0.75rem;
  flex-wrap: wrap;
}
.movement-identity {
  display: grid;
  gap: 0.25rem;
  flex: 1;
  min-width: 160px;
  overflow-wrap: anywhere;
}
.movement-identity small,
.stock-help {
  font-size: 0.8rem;
  color: #64748b;
}
.movement-product :deep(.stock-stepper) {
  width: 150px;
  flex: 0 0 150px;
}
.apply-quantity {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  align-items: center;
}
.apply-quantity > :first-child {
  max-width: 150px;
  flex: 0 0 150px;
}
</style>
