<template>
  <div class="inventory-view">
    <div class="sticky-toolbar">
      <div class="mobile-toolbar-bar">
        <button type="button" class="erp-button erp-button--ghost erp-button--icon" :aria-label="tr('Voltar ao dashboard')" @click="$router.replace('/dashboard')">←</button>
        <div class="mobile-toolbar-title"><strong>{{ tr('Estoque') }}</strong></div>
        <button type="button" class="erp-button erp-button--primary erp-button--sm mobile-new-item" :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="openCreate" :aria-label="tr('Novo item')">+ {{ tr('Novo') }}</button>
        <InventoryActionsMenu compact :read-only="readOnly" :is-owner="auth.isOwner" :diagnostics-open="showDiagnostics"
          @open-deleted="!readOnly && (showDeletedHistory = true)" @toggle-diagnostics="!readOnly && (showDiagnostics = !showDiagnostics)"
          @open-labels="!readOnly && (showLabelTemplates = true)" @open-import="!readOnly && (showImport = true)" @open-receiving="openReceiving(false)" />
      </div>
      <div class="inventory-toolbar-panel">
    <InventoryHeaderActions
      :read-only="readOnly"
      :is-owner="auth.isOwner"
      :diagnostics-open="showDiagnostics"
      @create="openCreate"
      @open-deleted="!readOnly && (showDeletedHistory = true)"
      @toggle-diagnostics="!readOnly && (showDiagnostics = !showDiagnostics)"
      @open-labels="!readOnly && (showLabelTemplates = true)"
      @open-import="!readOnly && (showImport = true)" @open-receiving="openReceiving(false)"
    />

    <!-- Search + Camera -->
    <div class="search-section">
      <InventorySearchBar v-model="searchQuery" @clear="clearSearch" @scan="showScanner = true">
        <template #actions>
          <button ref="filtersTrigger" type="button" class="inventory-filters-trigger erp-control" :class="{ active: filtersOpen || activeFilterCount > 0 }"
            :aria-expanded="filtersOpen" aria-controls="inventory-filter-panel" @click="filtersOpen = !filtersOpen">
            <SlidersHorizontal aria-hidden="true" /><span>{{ tr('Filtros') }}</span>
            <span v-if="activeFilterCount" class="filter-count">{{ activeFilterCount }}</span>
            <ChevronDown class="filter-chevron" :class="{ expanded: filtersOpen }" aria-hidden="true" />
          </button>
        </template>
      </InventorySearchBar>
      <div v-if="activeFilterCount || groupMode || inventoryStore.filters.sort_by" class="active-filter-summary">
        <span :title="activeFilterDescription">{{ activeFilterDescription }}</span>
        <button v-if="activeFilterCount" type="button" class="erp-button erp-button--ghost erp-button--sm" @click="clearItemFilters">{{ tr('Limpar filtros') }}</button>
      </div>

      <!-- Filter chips (status + marca + categoria + ver grupos) -->
      <div v-show="filtersOpen" id="inventory-filter-panel" class="inventory-filter-panel" @keydown.esc.stop.prevent="closeFilters">
      <InventoryFilters
        :status-chips="statusChips"
        :status="activeStatus"
        :brands="distinctBrands"
        :brand="filterBrand"
        :categories="distinctCategories"
        :category="filterCategory"
        :location="filterLocation"
        :has-groups="hasGroups"
        :sort-by="inventoryStore.filters.sort_by"
        @sort="setProductOrder"
        :group-mode="groupMode"
        :ungrouped-only="filterUngroupedOnly"
        :counts="inventoryStore.alerts"
        @status="setStatusFilter"
        @brand="setFilter('brand', $event)"
        @category="setFilter('category', $event)"
        @location="setLocationFilter"
        @toggle-groups="toggleGroupMode"
        @toggle-ungrouped="toggleUngroupedFilter"
      />

      <!-- Sugestões de agrupamento (visível no modo seleção) -->
      <InventoryGroupingSuggestions
        v-if="selectionMode && canManageGrades && suggestedGroups.length"
        :suggestions="suggestedGroups"
        @select="selectSuggestedGroup"
      />

      <!-- Inventory summary stats -->
      <InventorySummaryStats
        v-if="inventoryStore.alerts"
        :summary="inventoryStore.alerts"
        :ungrouped-only="filterUngroupedOnly"
        @toggle-ungrouped="toggleUngroupedFilter"
      />
      </div>

      <!-- View mode switcher -->
      <InventoryViewControls
        :mode="viewMode"
        v-model:grid-zoom="mobileGridZoom"
        zoom-enabled
        :overlay-open="selectionDialogOpen"
        :selection-mode="selectionMode"
        :busy="searchBusy"
        :ready="resultsReady"
        :result-text="resultCountText"
        @mode="setView"
        @toggle-selection="toggleSelectionMode"
      />
    </div>
      </div><!-- /inventory-toolbar-panel -->
      <div class="mobile-search-progress" role="status" aria-live="polite" aria-atomic="true">
        <span v-if="searchBusy || inventoryStore.loadingMore" class="spinner-sm" aria-hidden="true"></span>
        <span>{{ searchProgressText }}</span>
      </div>
    </div><!-- /sticky-toolbar -->

    <div v-if="inventoryStore.filters.receiving_lot_id" class="receiving-filter-bar"><span>{{ tr('Lote de recebimento') }}: <strong>{{ receivingFilterName || tr('Selecionado') }}</strong></span><button type="button" class="erp-button erp-button--ghost erp-button--sm" @click="clearReceiving">{{ tr('Limpar filtro') }} ×</button></div>
    <ReceivingLotsModal v-if="showReceiving" :selection="receivingSelection" :can-manage="!readOnly && ['ADMIN','GERENTE'].includes(auth.userRole)" @close="showReceiving=false" @filter="filterReceiving" />
    <InventoryDiagnosticsPanel
      v-if="showDiagnostics && !readOnly"
      :revision="diagnosticsRevision"
      :opening-id="diagnosticsOpeningId"
      :open-error="diagnosticsOpenError"
      @close="showDiagnostics = false"
      @open-item="openDiagnosticItem"
    />

    <div v-if="searchError && !showDeviceResults" class="list-load-error" role="alert">
      <div>
        <strong>{{ tr('Não foi possível carregar a lista de produtos.') }}</strong>
        <p>{{ tr('Os dados do estoque não foram confirmados. Tente novamente ou abra a conferência de estoque.') }}</p>
      </div>
      <button @click="retrySearch" class="btn btn-secondary erp-button erp-button--secondary" :disabled="searchBusy">{{ tr('Tentar novamente') }}</button>
    </div>

    <p v-if="showDeviceResults" class="local-search-notice" role="status">{{ tr('Consulta local · saldos e alterações aguardam confirmação online.') }}</p>
    <!-- Loading -->
    <div v-if="searchBusy && flatList.length === 0" class="loading-state">
      <ErpLoadingState :label="tr('Carregando itens...')" />
    </div>

    <!-- Empty state -->
    <div v-else-if="resultsReady && flatList.length === 0" class="empty-state">
      <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="48" height="48">
        <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
      </svg>
      <p>{{ tr('Nenhum item encontrado') }}</p>
      <button v-if="hasActiveFilters" @click="clearItemFilters" class="btn btn-secondary erp-button erp-button--secondary" style="margin-top:1rem;">{{ tr('Limpar Filtros') }}</button>
      <button v-else :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="openCreate" class="btn btn-primary erp-button erp-button--primary" style="margin-top:1rem;">{{ tr('Novo item') }}</button>
    </div>

    <!-- Items list -->
    <div v-else-if="flatList.length > 0 && (!searchError || showDeviceResults)" ref="itemsContainer" class="items-container" :aria-busy="searchBusy || inventoryStore.loadingMore" :class="[`view-${viewMode}`, `grid-zoom-${mobileGridZoom}`, { 'drag-selecting': isDragSelecting }]">
      <svg v-if="inlineProducts && gradeConnections.length" class="grade-connections" aria-hidden="true">
        <path v-for="connection in gradeConnections" :key="connection.id" :d="connection.path" />
      </svg>
      <template v-for="entry in flatList" :key="entry.type === 'group' ? 'g-' + entry.group.group_key : entry.item.id">

        <!-- ── CARD DE GRUPO ── -->
        <div v-if="entry.type === 'group'" class="group-card" :data-grade-key="entry.group.group_key" :class="['alert-' + groupAlertLevel(entry.group.items), { 'card-selected': groupSelectionComplete(entry.group), 'group-expanded': expandedGroups.includes(entry.group.group_key) }]" @click="selectionMode ? toggleGroupSelection(entry.group) : toggleExpand(entry.group.group_key)">
          <div class="group-header">
            <!-- Imagem do grupo (primeira imagem disponível) -->
            <button
              type="button"
              class="group-thumb-wrap"
              :aria-label="tr('Ver foto de {name}', { name: groupTitle(entry.group.group_key) })"
              :disabled="!entry.group.items.some(hasProductImage)"
              @click.stop="openProductImage(entry.group.items.find(hasProductImage))"
              :class="{ 'thumb-clickable': entry.group.items.some(hasProductImage) }"
            >
              <ProductThumbnail
                v-if="entry.group.items.find(hasProductImage)"
                :item="entry.group.items.find(hasProductImage)!"
                alt=""
                class="group-thumb"
              />
              <div v-else class="group-thumb-placeholder">
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="14" height="14"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>
              </div>
            </button>
            <div class="group-title-area">
              <input
                v-if="canManageGrades && editingGroupKey === entry.group.group_key"
                v-model="editingGroupName"
                class="group-name-input"
                @keydown.enter.prevent="saveGroupName(entry.group.group_key)"
                @keydown.escape="editingGroupKey = null"
                @blur="saveGroupName(entry.group.group_key)"
                @click.stop
              />
              <span
                v-else-if="canManageGrades"
                class="group-name group-name-editable"
                @click.stop="startEditGroupName(entry.group.group_key)"
                :title="groupTitle(entry.group.group_key) + ' · ' + tr('Clique para renomear o grupo')"
              >{{ groupTitle(entry.group.group_key) }} <svg class="edit-pencil" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="11" height="11"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"/></svg></span>
              <span v-else class="group-name" :title="groupTitle(entry.group.group_key)">{{ groupTitle(entry.group.group_key) }}</span>
              <InventoryStockBalances class="group-stock-balances" :loja="entry.group.stock_loja" :deposito="entry.group.stock_deposito" :reserved-loja="entry.group.reserved_loja" :reserved-deposito="entry.group.reserved_deposito" />
              <span class="group-total-stock" :title="entry.group.total_stock === null ? tr('Não informado') : undefined">{{ tr(entry.group.reserved_loja || entry.group.reserved_deposito ? 'Total físico:' : 'Total:') }} {{ displayStock(entry.group.total_stock) }}</span>
              <span v-if="entry.group.matching_count < entry.group.items.length" class="group-context-note">{{ tr('{matching} de {count} variações correspondem aos filtros', { matching: entry.group.matching_count, count: entry.group.items.length }) }}</span>
              <span v-if="groupAlertLevel(entry.group.items) === 'unknown'" class="alert-badge badge-unknown">{{ tr('Revisar estoque') }}</span>
              <template v-if="expandedGroups.includes(entry.group.group_key)">
                <span
                  v-if="groupLocationBadge(entry.group.items) === 'deposito'"
                  class="group-loc-badge badge-deposito"
                >{{ tr('Depósito') }}</span>
                <span
                  v-else-if="groupLocationBadge(entry.group.items) === 'mixed'"
                  class="group-loc-badge badge-mixed"
                >{{ tr('Loja + Dep.') }}</span>
                <span v-if="entry.group.items.find(i => i.barcode)" class="group-barcode">
                  <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="9" height="9"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 9V5a2 2 0 012-2h2M3 15v4a2 2 0 002 2h2m10-18h2a2 2 0 012 2v4m0 10v4a2 2 0 01-2 2h-2M9 3h6M9 21h6" /></svg>
                  {{ entry.group.items.find(i => i.barcode)!.barcode }}
                </span>
              </template>
            </div>
            <div class="group-btns">
              <button v-if="selectionMode" type="button" class="action-btn group-select-btn erp-button erp-button--secondary erp-button--sm"
                :aria-label="tr('Selecionar grade {name}', { name: groupTitle(entry.group.group_key) })"
                :aria-pressed="groupSelectionComplete(entry.group)" @click.stop="toggleGroupSelection(entry.group)">
                {{ groupSelectionComplete(entry.group) ? '☑' : '☐' }}
              </button>
              <button v-if="(canManageGrades || readOnly) && expandedGroups.includes(entry.group.group_key)" :disabled="readOnly" type="button" @click.stop="openGradeManagerForGroup(entry.group)" class="action-btn group-manage-btn erp-button erp-button--secondary erp-button--sm" :aria-label="tr('Gerenciar grade {name}', { name: groupTitle(entry.group.group_key) })" :title="tr('Adicionar ou remover peças da grade')"><span class="group-manage-full">{{ tr('+ Grades') }}</span><span class="group-manage-short" aria-hidden="true">+</span></button>
              <button type="button" @click.stop="toggleExpand(entry.group.group_key)" class="action-btn expand-btn erp-button erp-button--ghost erp-button--icon" :aria-expanded="expandedGroups.includes(entry.group.group_key)" :aria-label="tr(expandedGroups.includes(entry.group.group_key) ? 'Recolher grade {name}' : 'Expandir grade {name}', { name: groupTitle(entry.group.group_key) })" :title="expandedGroups.includes(entry.group.group_key) ? tr('Recolher') : tr('Expandir')">
                <svg class="expand-chevron" :class="{ 'chevron-open': expandedGroups.includes(entry.group.group_key) }" width="13" height="13" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M19 9l-7 7-7-7"/>
                </svg>
              </button>
            </div>
          </div>
          <div v-if="expandedGroups.includes(entry.group.group_key)" class="size-chips" @click.stop>
            <div
              v-for="v in sortedByColorThenSize(entry.group.items)"
              :key="v.id"
              class="size-chip"
              :class="'chip-alert-' + stockAlertLevel(v)"
              :title="v.name + ' · ' + (v.inventory_code || v.sku_internal)"
            >
              <button type="button" class="chip-label erp-button erp-button--ghost" :aria-label="tr('Editar {name}', { name: v.name })" @click.stop="openEdit(v)">
                <span class="chip-identity">{{ v.size || v.name }}<template v-if="groupHasMultipleColors(entry.group.items) && v.color"> · {{ v.color }}</template></span>
                <InventoryStockBalances :loja="v.stock_loja" :deposito="v.stock_deposito" :reserved-loja="v.reserved_loja" :reserved-deposito="v.reserved_deposito" />
                <span v-if="!hasKnownStock(v)" class="chip-unknown" :title="tr('Revisar estoque')" :aria-label="tr('Revisar estoque')">?</span>
              </button>
              <div v-if="canManageGrades" class="chip-remove-wrap">
                <button
                  class="chip-remove erp-button erp-button--danger erp-button--icon"
                  :title="tr('Remover do grupo')"
                  @click.stop="confirmRemoveChip = v.id"
                >×</button>
                <div v-if="confirmRemoveChip === v.id" class="chip-remove-confirm">
                  <span>{{ tr('Remover?') }}</span>
                  <button class="erp-button erp-button--danger" @click.stop="doRemoveFromGroup(v.id, entry.group.group_key)">{{ tr('Sim') }}</button>
                  <button class="erp-button erp-button--secondary" @click.stop="confirmRemoveChip = null">{{ tr('Não') }}</button>
                </div>
              </div>
            </div>
          </div>

          <!-- ── Itens expandidos (dentro do card, nunca invadem colunas adjacentes) ── -->
          <div v-if="expandedGroups.includes(entry.group.group_key)" class="group-exp-section" @click.stop>
            <div
              v-for="item in sortedByColorThenSize(entry.group.items)"
              :key="item.id"
              class="group-exp-row"
              :class="'exp-alert-' + stockAlertLevel(item)"
            >
              <div class="exp-left">
                <span class="exp-size">{{ item.size || item.name }}</span>
                <span v-if="item.color" class="exp-color">{{ item.color }}</span>
              </div>
              <div class="exp-stock-info">
                <InventoryStockBalances class="exp-stock-val" :loja="item.stock_loja" :deposito="item.stock_deposito" :reserved-loja="item.reserved_loja" :reserved-deposito="item.reserved_deposito" :order-query="readOnly ? undefined : item.inventory_code || item.name" />
                <span v-if="!hasKnownStock(item)" class="stock-unknown">{{ tr('Revisar estoque') }}</span>
              </div>
              <span v-if="Number(item.sale_price) > 0" class="exp-price">
                {{ currencySymbol(item.sale_currency || item.currency) }}&nbsp;{{ Number(item.sale_price).toLocaleString(numberLocale(), { minimumFractionDigits: 0 }) }}
              </span>
              <div class="exp-actions">
                <button type="button" @click.stop="openMovement(item)" :disabled="!hasKnownStock(item)" class="exp-btn exp-move erp-button erp-button--ghost erp-button--icon" :aria-label="tr('Movimentar {name}', { name: item.name })" :title="tr('Movimentar')">⇅</button>
                <button type="button" @click.stop="openEdit(item)" class="exp-btn exp-edit erp-button erp-button--ghost erp-button--icon" :aria-label="tr('Editar {name}', { name: item.name })" :title="tr('Editar')">✏</button>
              </div>
            </div>
          </div>
        </div>

        <!-- ── CARD INDIVIDUAL ── -->
        <div
          v-else
          class="item-card"
          :data-item-id="entry.item.id"
          :data-grade-key="entry.item.group_key || undefined"
          :class="['alert-' + stockAlertLevel(entry.item), { 'sub-item': !inlineProducts && entry.item.group_key, 'card-selected': selectedIds.includes(entry.item.id), 'card-expanded': expandedCardIds.includes(entry.item.id), 'card-scanned': qrProduct?.id === entry.item.id, 'card-cached': entry.item.catalog_cached }]"
          @click.capture="entry.item.catalog_cached && guardCached($event,entry.item)"
          @keydown.capture="entry.item.catalog_cached && ['Enter',' '].includes($event.key) && guardCached($event,entry.item)"
          @click="onCardClick(entry.item.id, $event)"
          @pointerdown="!entry.item.catalog_cached && onItemPointerDown(entry.item.id, $event)"
        >
          <div v-if="inlineProducts && entry.item.group_key" class="card-grade-label" :title="groupTitle(entry.item.group_key)">
            <span aria-hidden="true">↔</span><span class="grade-label-full">{{ tr('Grade {number}', { number: visibleGradeNumbers.get(entry.item.group_key)! }) }}</span><span class="grade-label-short" aria-hidden="true">{{ visibleGradeNumbers.get(entry.item.group_key)! }}</span>
          </div>
          <!-- Checkbox de seleção -->
          <button v-if="selectionMode" type="button" class="card-check" :aria-label="tr('Selecionar {name}', { name: entry.item.name })" :aria-pressed="selectedIds.includes(entry.item.id)" @click.stop="toggleSelection(entry.item.id)">
            <span :class="['check-box', { checked: selectedIds.includes(entry.item.id), 'check-grouped': !!entry.item.group_key }]">
              <svg v-if="selectedIds.includes(entry.item.id)" fill="none" viewBox="0 0 24 24" stroke="currentColor" width="12" height="12"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="3" d="M5 13l4 4L19 7"/></svg>
            </span>
            <span v-if="groupMode && entry.item.group_key" class="in-group-badge" :title="tr('Já pertence ao grupo: {group}', { group: groupTitle(entry.item.group_key) })">{{ tr('grade') }}</span>
          </button>
          <!-- Imagem topo (grid view) -->
          <div class="item-grid-image" @click.stop="openProductImage(entry.item)" :class="{ 'thumb-clickable': hasProductImage(entry.item) }">
            <ProductThumbnail v-if="hasProductImage(entry.item)" :item="entry.item" alt="" class="item-grid-img" />
            <div v-else class="item-grid-placeholder">
              <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="28" height="28"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="1.5" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg>
            </div>
          </div>

          <!-- ── MODO LISTA: linha única ── -->
          <div v-if="viewMode === 'list'" class="item-list-row" :style="selectionMode ? 'padding-left:1.85rem' : ''">
            <button type="button" class="list-thumbnail erp-control" :disabled="!hasProductImage(entry.item)"
              :aria-label="tr('Ampliar foto de {name}', { name: entry.item.name })" @click.stop="openProductImage(entry.item)">
              <ProductThumbnail v-if="hasProductImage(entry.item)" :item="entry.item" alt="" />
              <Package v-else aria-hidden="true" />
            </button>
            <div class="list-left">
              <span class="list-name" :class="'stock-' + stockAlertLevel(entry.item)" :title="entry.item.name">{{ entry.item.name }}</span>
              <template v-if="entry.item.color">
                <span class="list-sep">·</span><span class="list-attr">{{ entry.item.color }}</span>
              </template>
              <template v-if="entry.item.size">
                <span class="list-sep">·</span><span class="list-size-badge">{{ entry.item.size }}</span>
              </template>
              <template v-if="entry.item.brand">
                <span class="list-sep">·</span><span class="list-brand-tag">{{ entry.item.brand }}</span>
              </template>
              <template v-if="entry.item.category">
                <span class="list-sep">·</span><span class="list-attr list-cat-tag">{{ formatCategory(entry.item.category) }}</span>
              </template>
              <span class="list-sep list-sep-spaced">·</span>
              <span class="list-stock" :class="'stock-' + stockAlertLevel(entry.item)">
                <InventoryStockBalances :loja="entry.item.stock_loja" :deposito="entry.item.stock_deposito" :reserved-loja="entry.item.reserved_loja" :reserved-deposito="entry.item.reserved_deposito" :order-query="readOnly ? undefined : entry.item.inventory_code || entry.item.name" />
                <span v-if="!hasKnownStock(entry.item)" class="stock-unknown"> · {{ tr('Revisar estoque') }}</span>
              </span>
              <template v-if="Number(entry.item.sale_price) > 0">
                <span class="list-sep">·</span>
                <span class="list-price">{{ currencySymbol(entry.item.sale_currency || entry.item.currency) }}&nbsp;{{ Number(entry.item.sale_price).toLocaleString(numberLocale(), { minimumFractionDigits: 2 }) }}</span>
              </template>
              <template v-if="entry.item.barcode">
                <span class="list-sep list-sep-subtle">·</span>
                <span class="list-barcode">{{ [entry.item.inventory_code, entry.item.barcode].filter(Boolean).join(' · ') }}</span>
              </template>
            </div>
            <div class="list-actions">
              <button @click.stop="openMovement(entry.item)" :disabled="!hasKnownStock(entry.item)" class="action-btn move-btn list-btn erp-button erp-button--secondary erp-button--sm" :aria-label="tr('Movimentar {name}', { name: entry.item.name })" :title="tr('Movimentar')"><ArrowUpDown class="list-action-icon" aria-hidden="true" /><span class="action-label">{{ tr('Movimentar') }}</span></button>
              <button @click.stop="openEdit(entry.item)" class="action-btn edit-btn list-btn erp-button erp-button--secondary erp-button--sm" :aria-label="tr('Editar {name}', { name: entry.item.name })" :title="tr('Editar')"><Pencil class="list-action-icon" aria-hidden="true" /><span class="action-label">{{ tr('Editar') }}</span></button>
            </div>
          </div>

          <div class="item-row-main" v-show="viewMode !== 'list'">
            <!-- Thumb -->
            <div class="item-thumb-wrap" @click="openProductImage(entry.item)" :class="{ 'thumb-clickable': hasProductImage(entry.item) }">
              <ProductThumbnail v-if="hasProductImage(entry.item)" :item="entry.item" alt="" class="item-thumb" />
              <div v-else class="item-thumb-placeholder"><svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="14" height="14"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" /></svg></div>
            </div>

            <div class="item-info">
              <div class="item-name-row">
                <span class="item-name" :title="entry.item.name">{{ entry.item.name }}</span>
                <span v-if="entry.item.color" class="item-color-tag" :title="entry.item.color">{{ entry.item.color }}</span>
              </div>
              <div class="item-sub">
                <span v-if="entry.item.brand" class="item-brand">{{ entry.item.brand }}</span>
                <template v-if="entry.item.category">
                  <span class="item-sub-sep" v-if="entry.item.brand"> · </span>
                  <span>{{ formatCategory(entry.item.category) }}</span>
                </template>
                <template v-if="entry.item.sale_price">
                  <span class="item-sub-sep"> · </span>
                  <span class="item-price">{{ currencySymbol(entry.item.sale_currency || entry.item.currency) }} {{ Number(entry.item.sale_price).toLocaleString(numberLocale(), { minimumFractionDigits: 2 }) }}</span>
                </template>
              </div>
              <div v-if="entry.item.inventory_code || entry.item.barcode" class="item-barcode-row">
                <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="10" height="10" style="flex-shrink:0"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 9V5a2 2 0 012-2h2M3 15v4a2 2 0 002 2h2m10-18h2a2 2 0 012 2v4m0 10v4a2 2 0 01-2 2h-2M9 3h6M9 21h6" /></svg>
                <span class="item-barcode">{{ [entry.item.inventory_code, entry.item.barcode].filter(Boolean).join(' · ') }}</span>
              </div>
              <div class="item-bottom-row">
                <div class="item-left-info">
                  <span class="stock-number" :class="'stock-' + stockAlertLevel(entry.item)">
                    <InventoryStockBalances :loja="entry.item.stock_loja" :deposito="entry.item.stock_deposito" :reserved-loja="entry.item.reserved_loja" :reserved-deposito="entry.item.reserved_deposito" :order-query="readOnly ? undefined : entry.item.inventory_code || entry.item.name" />
                  </span>
                  <span v-if="entry.item.size" class="item-size-inline">{{ entry.item.size }}</span>
                  <span v-if="entry.item.location" class="item-location-inline">· {{ entry.item.location }}</span>
                  <span v-if="stockAlertLevel(entry.item) !== 'ok'" class="alert-badge" :class="'badge-' + stockAlertLevel(entry.item)">{{ alertLabel(stockAlertLevel(entry.item)) }}</span>
                </div>
                <div class="item-actions">
                  <button @click.stop="openMovement(entry.item)" :disabled="!hasKnownStock(entry.item)" class="action-btn move-btn erp-button erp-button--secondary erp-button--sm" :aria-label="tr('Movimentar {name}', { name: entry.item.name })" :title="tr('Movimentar')"><ArrowUpDown class="dense-action-icon" aria-hidden="true" /><span class="action-label">{{ tr('Movimentar') }}</span></button>
                  <button @click.stop="openEdit(entry.item)" class="action-btn edit-btn erp-button erp-button--secondary erp-button--sm" :aria-label="tr('Editar {name}', { name: entry.item.name })" :title="tr('Editar')"><Pencil class="dense-action-icon" aria-hidden="true" /><span class="action-label">{{ tr('Editar') }}</span></button>
                </div>
              </div>
            </div>
          </div><!-- /item-row-main -->
          <SavedStockHint :item="entry.item" />

          <!-- Expanded detail section -->
          <div v-if="expandedCardIds.includes(entry.item.id)" class="item-extra" @click.stop>
            <button v-if="canManageGrades || readOnly" :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" type="button" class="item-grade-action erp-button erp-button--secondary erp-button--sm" @click.stop="openGradeManagerForItem(entry.item)">{{ entry.item.group_key ? tr('Gerenciar grade') : tr('Vincular à grade') }}</button>
            <div class="item-extra-row">
              <span class="item-extra-label">{{ tr('SKU anterior') }}</span>
              <span class="item-extra-val mono">{{ entry.item.sku_internal }}</span>
            </div>
            <div v-if="entry.item.min_stock || entry.item.max_stock" class="item-extra-row">
              <span class="item-extra-label">{{ tr('Limites') }}</span>
              <span class="item-extra-val">{{ tr('mín') }} {{ entry.item.min_stock }} {{ tr('· máx') }} {{ entry.item.max_stock }}</span>
            </div>
            <div v-if="Number(entry.item.cost_price) > 0" class="item-extra-row">
              <span class="item-extra-label">{{ tr('Custo') }}</span>
              <span class="item-extra-val">{{ currencySymbol(entry.item.cost_currency || entry.item.currency) }} {{ Number(entry.item.cost_price).toLocaleString(numberLocale(), { minimumFractionDigits: 2 }) }}</span>
            </div>
            <div v-if="entry.item.description" class="item-extra-row">
              <span class="item-extra-label">{{ tr('Descrição') }}</span>
              <span class="item-extra-val item-extra-desc">{{ entry.item.description }}</span>
            </div>
          </div>
        </div>

      </template>
    </div>

    <!-- Pagination feedback remains visible when the mobile toolbar is collapsed. -->
    <div ref="scrollSentinel" class="scroll-sentinel">
      <div v-if="searchBusy || inventoryStore.loadingMore" class="loading-more" role="status" aria-live="polite">
        <div class="spinner-sm" aria-hidden="true"></div>
        <span>{{ tr(inventoryStore.loadingMore ? 'Carregando mais itens...' : 'Buscando...') }}</span>
      </div>
      <template v-else-if="resultsReady && resultTotal > 0">
        <p class="loaded-result-count">{{ loadedCountText }}</p>
        <div v-if="inventoryStore.loadMoreError" class="load-more-error" role="alert">
          <span>{{ tr('Não foi possível carregar mais itens. Os resultados já carregados foram mantidos.') }}</span>
          <button type="button" class="erp-button erp-button--secondary erp-button--sm" @click="loadMore">{{ tr('Tentar novamente') }}</button>
        </div>
        <div v-else-if="hasMoreResults" class="more-results">
          <span>{{ tr('Role para ver mais resultados.') }}</span>
          <button type="button" class="erp-button erp-button--secondary erp-button--sm" @click="loadMore">{{ tr('Carregar mais') }}</button>
        </div>
        <p v-else class="results-complete" role="status">{{ tr('Fim dos resultados desta busca.') }}</p>
      </template>
    </div>

    <div v-if="qrProduct && (relatedLoading || relatedError || relatedCursor)" class="related-inline-status">
      <span v-if="relatedLoading" role="status">{{ tr('Buscando relacionados...') }}</span>
      <span v-if="relatedError" role="alert">{{ tr('Não foi possível buscar os relacionados. O produto encontrado continua disponível.') }}</span>
      <button v-if="relatedError || relatedCursor" type="button" class="erp-button erp-button--secondary erp-button--sm" :disabled="relatedLoading" @click="loadRelatedItems">{{ tr(relatedError ? 'Tentar novamente' : 'Ver mais relacionados') }}</button>
    </div>

    <!-- Image modal -->
    <ProductGalleryModal v-if="imageModalItem" :item="imageModalItem" @close="imageModalItem = null" />
    <InventoryProductLink v-if="Object.hasOwn(route.query, 'item_id')" />

    <!-- Toast -->
    <div v-if="toast" class="toast" :class="'toast-' + toast.type">{{ tr(toast.message, toast.params) }}</div>

    <!-- Modals -->
    <BarcodeScanner v-if="showScanner" @barcode-detected="onBarcodeDetected" @close="showScanner = false" />

    <DeletedProductsModal v-if="showDeletedHistory && !readOnly" @close="showDeletedHistory = false" />
    <ItemFormModal
      v-if="showItemForm"
      :item="editingItem"
      :read-only="readOnly"
      :suppliers="suppliers"
      :existing-group-keys="existingGroupKeys"
      :existing-brands="existingBrands"
      :can-delete-permanently="auth.isOwner"
      :can-create-variants="readOnly || ['ADMIN', 'GERENTE'].includes(auth.userRole)"
      @variants-created="onVariantsCreated"
      @deleted="onItemDeleted"
      @saved="onItemSaved"
      @partial="onItemPartiallySaved"
      @close="showItemForm = false"
    />

    <MovementModal
      v-if="showMovementModal"
      :item="movementItem"
      :read-only="readOnly"
      @saved="onMovementSaved"
      @close="showMovementModal = false"
    />

    <ImportModal
      v-if="showImport && !readOnly"
      @imported="() => { diagnosticsRevision++; void refreshVisibleInventory() }"
      @close="showImport = false"
    />

    <BulkEditModal
      v-if="showBulkEdit && !readOnly"
      :items="selectedItemsForBulkEdit"
      :distinct-brands="distinctBrands"
      :distinct-categories="distinctCategories"
      @close="showBulkEdit = false"
      @saved="onBulkEditSaved"
    />

    <BulkTransferModal
      v-if="showBulkTransfer && !readOnly"
      :items="selectedItemsForTransfer"
      @saved="onBulkTransferSaved"
      @close="showBulkTransfer = false"
    />
    <InventoryCountListModal v-if="showCountList && !readOnly" :item-ids="countListSelection" @close="showCountList = false" />

    <GroupingSuggestionModal
      v-if="showSuggestionModal && canManageGrades"
      :items="suggestionModalItems"
      :suggested-name="suggestionModalName"
      :existing-group-keys="existingGroupKeys"
      @close="showSuggestionModal = false"
      @grouped="onSuggestionGrouped"
    />

    <LabelTemplatesModal
      v-if="showLabelTemplates && !readOnly"
      @close="showLabelTemplates = false"
    />

    <BulkDeleteModal v-if="showBulkDelete && auth.isOwner && !readOnly" :items="itemsForDeletion"
      @close="closeBulkDelete" @deleted="forgetDeletedItem" @settled="refreshAfterDeletion" />

    <!-- Barra flutuante de seleção -->
    <transition name="sel-bar">
      <div v-if="selectionMode && selectedIds.length > 0 && !selectionDialogOpen" class="selection-bar">
        <div class="sel-summary"><span class="sel-count">{{ tr('Itens selecionados: {count}', { count: selectedIds.length }) }}</span>
          <span class="sel-stock-summary">{{ tr('{grades} grades · {pieces} peças na seleção', { grades: selectedStockSummary.grades ?? tr('Não informado'), pieces: selectedStockSummary.pieces ?? tr('Não informado') }) }}</span>
          <span v-if="selectedOutsideViewCount" class="sel-outside-view">{{ tr('{count} fora da lista atual', { count: selectedOutsideViewCount }) }}</span>
        </div>
        <div class="sel-actions">
          <button v-if="readOnly || ['ADMIN','GERENTE'].includes(auth.userRole)" type="button" class="sel-btn erp-button erp-button--secondary erp-button--sm" :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="!readOnly && ($router.push({ path: '/inventory/labels', state: { labelItemIds: [...selectedIds] } }))">{{ tr('Imprimir etiquetas') }}</button>
          <button v-if="readOnly || ['ADMIN','GERENTE'].includes(auth.userRole)" type="button" class="sel-btn erp-button erp-button--secondary erp-button--sm" :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="if (!readOnly) { countListSelection = [...selectedIds]; showCountList = true }">{{ tr('Imprimir lista') }}</button>
          <button v-if="readOnly || ['ADMIN','GERENTE'].includes(auth.userRole)" type="button" class="sel-btn erp-button erp-button--secondary erp-button--sm" :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="!readOnly && (openReceiving(true))">{{ tr('Vincular a lote') }}</button>
          <button v-if="readOnly || canManageGrades" type="button" class="sel-btn erp-button erp-button--secondary erp-button--sm" :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="!readOnly && openGradeAi()">{{ gradeAiText('title') }}</button>
          <button v-if="readOnly || canManageGrades" type="button" :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="!readOnly && openSelectionGradeAction()" class="sel-btn sel-btn-primary erp-button erp-button--primary erp-button--sm">{{ tr('+ Grades') }}</button>
          <button :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="!readOnly && openBulkEdit()" class="sel-btn sel-btn-primary erp-button erp-button--primary erp-button--sm">
            <span class="sel-label-full">{{ tr('Editar massivo') }}</span>
            <span class="sel-label-short">{{ tr('Editar') }}</span>
          </button>
          <button :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="!readOnly && openBulkTransfer()" class="sel-btn sel-btn-transfer erp-button erp-button--primary erp-button--sm">
            <span class="sel-label-full">{{ tr('Transferir') }}</span>
            <span class="sel-label-short">{{ tr('Transf.') }}</span>
          </button>
          <button v-if="readOnly || ['ADMIN','GERENTE'].includes(auth.userRole)" class="sel-btn erp-button erp-button--secondary erp-button--sm" :disabled="readOnly" @click="!readOnly && $router.push({ path: '/inventory/studio', state: { studioItemIds: [...selectedIds] } })">{{ tr('Gerar fotos') }}</button>
          <button v-if="auth.isOwner" :disabled="readOnly" :title="readOnly ? tr(READ_ONLY_MESSAGE) : undefined" @click="!readOnly && openBulkDelete()" class="sel-btn sel-btn-delete erp-button erp-button--danger erp-button--sm">{{ tr('Excluir') }}</button>
          <button @click="selectAll" class="sel-btn erp-button erp-button--secondary erp-button--sm">
            <span class="sel-label-full">{{ tr('Sel. todos') }}</span>
            <span class="sel-label-short">{{ tr('Todos') }}</span>
          </button>
          <button @click="selectedIds = []" class="sel-btn erp-button erp-button--secondary erp-button--sm">{{ tr('Limpar') }}</button>
        </div>
      </div>
    </transition>

    <GradeAiModal v-if="showGradeAi && canManageGrades" :item-ids="gradeAiSelection" :existing-group-keys="existingGroupKeys" @close="showGradeAi = false" @applied="onGradeAiApplied" />

    <GradeMembershipModal
      v-if="!readOnly && (gradeManagerItem || gradeManagerKey)"
      :item="gradeManagerItem"
      :group-key="gradeManagerKey"
      :group-name="gradeManagerName"
      :members="gradeManagerMembers"
      @close="closeGradeManager"
      @changed="onGradeMembershipChanged"
    />

    <!-- Modal de nome do grupo -->
    <div v-if="showGroupModal && !readOnly" class="gmodal-overlay erp-dialog-backdrop" @click.self="showGroupModal = false">
      <div v-erp-dialog class="gmodal erp-dialog erp-dialog--sm">
        <h3 class="gmodal-title erp-dialog__header">{{ tr('Adicionar peças à grade') }}</h3>
        <div class="erp-dialog__body"><p class="gmodal-sub">
          {{ tr('Escolha uma grade existente ou crie uma nova para {count} peças avulsas.', { count: selectedUngrouped.length }) }}
        </p>
        <!-- Warning: some selected items are already in a group -->
        <div v-if="selectedAlreadyGrouped.length > 0" class="gmodal-warn">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="14" height="14" style="flex-shrink:0"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>
          {{ tr('Itens já agrupados que serão ignorados: {count}.', { count: selectedAlreadyGrouped.length }) }}
        </div>
        <div v-if="selectedUngrouped.length < (selectedExistingGroup ? 1 : 2)" class="gmodal-error">
          <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="14" height="14" style="flex-shrink:0"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M6 18L18 6M6 6l12 12"/></svg>
          {{ selectedExistingGroup ? tr('Selecione ao menos um produto avulso.') : tr('Selecione pelo menos 2 itens sem grupo para poder agrupar.') }}
        </div>
        <label class="gmodal-search-label" for="bulk-grade-search">{{ tr('Buscar grade existente') }}</label>
        <input id="bulk-grade-search" v-model="bulkGroupSearch" type="search" class="gmodal-input" :placeholder="tr('Nome ou referência da grade')" :disabled="grouping || selectedUngrouped.length < 1" />
        <p v-if="bulkDirectoryLoading" class="gmodal-hint" role="status">{{ tr('Buscando grades...') }}</p>
        <p v-if="bulkDirectoryError" class="gmodal-error" role="alert">{{ tr('Não foi possível buscar grades. Tente novamente.') }}</p>
        <ErpSelect v-if="bulkGroupChoices.length" v-model="selectedExistingGroup" class="gmodal-input"
          :aria-label="tr('Grade de destino')" :disabled="grouping || selectedUngrouped.length < 1">
          <option value="">{{ tr('Criar uma nova grade') }}</option>
          <option v-for="grade in bulkGroupChoices" :key="grade.group_key" :value="grade.group_key">{{ bulkGroupOptionLabel(grade) }}</option>
        </ErpSelect>
        <input v-if="!selectedExistingGroup"
          v-model="groupNameInput"
          type="text"
          class="gmodal-input"
          :placeholder="tr('Ex: DKR003, FLC009 LUTT/NAPA...')"
          ref="groupNameInputRef"
          @keydown.enter="confirmGroup"
          :disabled="selectedUngrouped.length < 2"
        />
        <p v-if="!selectedExistingGroup" class="gmodal-hint">{{ tr('Sugestão baseada nos nomes:') }} <strong>{{ groupNameSuggestion }}</strong></p></div>
        <div class="gmodal-footer erp-dialog__footer">
          <button @click="showGroupModal = false" class="sel-btn erp-button erp-button--secondary erp-button--sm">{{ tr('Cancelar') }}</button>
          <button @click="confirmGroup" class="sel-btn sel-btn-primary erp-button erp-button--primary erp-button--sm"
            :disabled="(!selectedExistingGroup && !groupNameInput.trim()) || grouping || selectedUngrouped.length < (selectedExistingGroup ? 1 : 2)">
            {{ grouping ? tr('Agrupando...') : tr('Agrupar {count}', { count: selectedUngrouped.length }) }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import ErpSelect from '@/components/ui/ErpSelect.vue'
import { uniqueLabels } from '@/services/inventoryTaxonomy'
import { vErpDialog } from '@/directives/erpDialog'
import { startInventoryDrag } from '@/services/inventoryDragSelection'
import { displayStock, hasKnownStock, stockAlertLevel, sumStock, UNKNOWN_STOCK_MESSAGE } from '@/services/inventoryStock'
import { useInventoryI18n } from '@/components/inventory/i18n'
const { tr, numberLocale } = useInventoryI18n()
import ErpLoadingState from '@/components/ui/ErpLoadingState.vue'
import { ref, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useRoute } from 'vue-router'
import ReceivingLotsModal from '@/components/inventory/ReceivingLotsModal.vue'
import type { ReceivingCandidate, ReceivingLot } from '@/services/inventoryReceiving'
import { useInventoryStore } from '@/stores/inventory'
import { useAuthStore } from '@/stores/auth'
import { prepareCatalogIndex, searchDeviceCatalog } from '@/services/catalogIndex'
import SavedStockHint from '@/components/inventory/SavedStockHint.vue'
import ProductThumbnail from '@/components/inventory/ProductThumbnail.vue'
import InventoryStockBalances from '@/components/inventory/InventoryStockBalances.vue'
import { type RelatedProductCursor } from '@/services/api'
import ProductGalleryModal from '@/components/inventory/ProductGalleryModal.vue'
import InventoryProductLink from '@/components/inventory/InventoryProductLink.vue'
import { ArrowUpDown, Pencil, Package, SlidersHorizontal, ChevronDown } from 'lucide-vue-next'
import { readPreference, savePreference } from '@/services/inventoryGradeOptions'
import { inventoryAPI, type InventoryGradeDirectoryEntry, type InventoryItem, type GroupResponse, type SuggestionResponse } from '@/services/api'
import BarcodeScanner from '@/components/inventory/BarcodeScanner.vue'
import ItemFormModal from '@/components/inventory/ItemFormModal.vue'
import DeletedProductsModal from '@/components/inventory/DeletedProductsModal.vue'
import MovementModal from '@/components/inventory/MovementModal.vue'
import ImportModal from '@/components/inventory/ImportModal.vue'
import BulkDeleteModal from '@/components/inventory/BulkDeleteModal.vue'
import { useInventoryGradeLinks } from '@/composables/useInventoryGradeLinks'
import { inventoryGroupName } from '@/services/inventoryGroupNames'
import BulkEditModal from '@/components/inventory/BulkEditModal.vue'
import BulkTransferModal from '@/components/inventory/BulkTransferModal.vue'
import InventoryCountListModal from '@/components/inventory/InventoryCountListModal.vue'
import GroupingSuggestionModal from '@/components/inventory/GroupingSuggestionModal.vue'
import GradeAiModal from '@/components/inventory/GradeAiModal.vue'
import { useGradeAiText } from '@/components/inventory/gradeAiMessages'
import GradeMembershipModal from '@/components/inventory/GradeMembershipModal.vue'
import LabelTemplatesModal from '@/components/inventory/LabelTemplatesModal.vue'
import InventoryDiagnosticsPanel from '@/components/inventory/InventoryDiagnosticsPanel.vue'
import InventoryFilters from '@/components/inventory/InventoryFilters.vue'
import InventoryActionsMenu from '@/components/inventory/InventoryActionsMenu.vue'
import InventoryHeaderActions from '@/components/inventory/InventoryHeaderActions.vue'
import InventorySearchBar from '@/components/inventory/InventorySearchBar.vue'
import InventoryViewControls from '@/components/inventory/InventoryViewControls.vue'
import InventoryGroupingSuggestions from '@/components/inventory/InventoryGroupingSuggestions.vue'
import InventorySummaryStats from '@/components/inventory/InventorySummaryStats.vue'

const showDiagnostics = ref(false), diagnosticsRevision = ref(0)
const diagnosticsOpeningId = ref<string | null>(null)
const diagnosticsOpenError = ref<'openError' | 'inactive' | null>(null)
let diagnosticOpenGeneration = 0
watch(showDiagnostics, () => {
  diagnosticOpenGeneration++
  diagnosticsOpeningId.value = null
  diagnosticsOpenError.value = null
})

const filtersOpen = ref(false)
const filtersTrigger = ref<HTMLButtonElement>()
function closeFilters() { filtersOpen.value = false; filtersTrigger.value?.focus({ preventScroll: true }) }

const route = useRoute()
const inventoryStore = useInventoryStore()
const showReceiving=ref(false), receivingSelection=ref<ReceivingCandidate[]>([]), receivingFilterName=ref('')
function openReceiving(manual:boolean) {
  if (manual && readOnly.value) return
  receivingSelection.value=manual ? selectedIds.value.map(id => ({ id, name:allVisibleItems.value.get(id)?.name || id, size:allVisibleItems.value.get(id)?.size, color:allVisibleItems.value.get(id)?.color })) : []
  showReceiving.value=true
}
function filterReceiving(lot:ReceivingLot) {
  receivingFilterName.value=lot.name; inventoryStore.filters.receiving_lot_id=lot.id
  showReceiving.value=false
  reloadItems(); if(groupMode.value) loadGroupsFiltered()
}
function clearReceiving() { receivingFilterName.value=''; inventoryStore.filters.receiving_lot_id=''; reloadItems(); if(groupMode.value) loadGroupsFiltered() }

const auth = useAuthStore()
const readOnly = computed(() => !!auth.isReseller)
const READ_ONLY_MESSAGE = 'Acesso de consulta: alterações, impressões e histórico não estão disponíveis.'
const gradeAiText = useGradeAiText()
const showGradeAi = ref(false), gradeAiSelection = ref<string[]>([])
function openGradeAi() { if (canManageGrades.value) { gradeAiSelection.value = [...selectedIds.value]; showGradeAi.value = true } }
async function onGradeAiApplied() { showGradeAi.value = false; await onGradeMembershipChanged() }
const canManageGrades = computed(() => !readOnly.value && ['ADMIN', 'GERENTE'].includes(auth.userRole))
watch(canManageGrades, allowed => { if (!allowed) showGradeAi.value = false })

const searchQuery = ref(inventoryStore.filters.search || '')
const activeStatus = ref((route.query.status as string) || inventoryStore.filters.status || '')
const showScanner = ref(false)
const showItemForm = ref(false)
const showDeletedHistory = ref(false)
const showMovementModal = ref(false)
const showImport = ref(false)
const showLabelTemplates = ref(false)
const editingItem = ref<InventoryItem | null>(null)
const movementItem = ref<InventoryItem | null>(null)
const suppliers = ref<Array<{ id: string; name: string }>>([])
const toast = ref<{ message: string; type: string; params?: Record<string, string | number> } | null>(null)
const distinctBrands = ref<string[]>([])
const distinctCategories = ref<string[]>([])
const filterBrand = ref(inventoryStore.filters.brand || '')
const filterCategory = ref(inventoryStore.filters.category || '')
const expandedCardIds = ref<string[]>([])
const confirmRemoveChip = ref<string | null>(null)
const gradeManagerItem = ref<InventoryItem | null>(null)
const gradeManagerKey = ref<string | null>(null)
const gradeManagerName = ref('')
const gradeManagerMembers = ref<InventoryItem[]>([])

function openGradeManagerForItem(item: InventoryItem) {
  if (readOnly.value) return
  gradeManagerItem.value = item
  gradeManagerKey.value = null
  gradeManagerName.value = item.group_key ? groupTitle(item.group_key) : ''
  gradeManagerMembers.value = []
}

function openGradeManagerForGroup(group: GroupResponse) {
  if (readOnly.value) return
  gradeManagerItem.value = null
  gradeManagerKey.value = group.group_key
  gradeManagerName.value = groupTitle(group.group_key)
  gradeManagerMembers.value = group.items
}

function openSelectionGradeAction() {
  if (!canManageGrades.value) return
  const selected = selectedItemsInView()
  if (!selected) return
  if (selected.length === 1) {
    openGradeManagerForItem(selected[0])
    return
  }
  const sharedKey = selected[0]?.group_key
  if (selected.length > 1 && sharedKey && selected.every(item => item.group_key === sharedKey)) {
    const group = backendGroups.value.find(entry => entry.group_key === sharedKey)
    if (group) openGradeManagerForGroup(group)
    else {
      gradeManagerItem.value = null
      gradeManagerKey.value = sharedKey
      gradeManagerName.value = groupTitle(sharedKey)
      gradeManagerMembers.value = []
    }
    return
  }
  showGroupModal.value = true
}

function closeGradeManager() {
  gradeManagerItem.value = null
  gradeManagerKey.value = null
  gradeManagerName.value = ''
  gradeManagerMembers.value = []
}

async function onGradeMembershipChanged() {
  closeGradeManager()
  showToast('Vínculo da grade atualizado', 'success')
  await Promise.all([reloadItems(), loadGroupsFiltered(), inventoryStore.loadAlerts()])
}

const backendGroups = ref<GroupResponse[]>([])
const backendSuggestions = ref<SuggestionResponse[]>([])
const groupsLoading = ref(false), groupsLoaded = ref(false), groupsError = ref(false)
let groupLoadGeneration = 0, suggestionLoadGeneration = 0
const hasGroups = computed(() => (inventoryStore.alerts?.group_count || 0) > 0 || backendGroups.value.length > 0 || inventoryStore.items.some(i => i.group_key))

// All items visible in the current view — combines ungrouped store items + items from expanded groups.
// Needed so BulkEditModal can find grouped items (which are NOT in inventoryStore.items in group mode).
const allVisibleItems = computed(() => {
  const map = new Map<string, InventoryItem>()
  for (const item of inventoryStore.items) map.set(item.id, item)
  for (const g of backendGroups.value) {
    for (const item of g.items as InventoryItem[]) map.set(item.id, item)
  }
  return map
})
const imageModalItem = ref<InventoryItem | null>(null)
const viewMode = ref<'list' | 'compact' | 'grid'>(
  (localStorage.getItem('inv_view') as any) || 'compact'
)
const savedZoom = readPreference('inv_mobile_grid_zoom')
const mobileGridZoom = ref(savedZoom !== null && ['0', '1', '2'].includes(savedZoom) ? Number(savedZoom) : 2)
watch(mobileGridZoom, value => { savePreference('inv_mobile_grid_zoom', String(value)) })
const groupMode = ref(localStorage.getItem('inv_group_mode') === 'true')
const expandedGroups = ref<string[]>([])
const selectionMode = ref(false)
const selectedIds = ref<string[]>([])
const showGroupModal = ref(false)
const groupNameInput = ref('')
const selectedExistingGroup = ref('')
const bulkGroupSearch = ref('')
const bulkGroupChoices = ref<InventoryGradeDirectoryEntry[]>([])
const bulkDirectoryLoading = ref(false)
const bulkDirectoryError = ref(false)
let bulkDirectoryGeneration = 0
let bulkSearchTimer: ReturnType<typeof setTimeout> | null = null
const groupNameInputRef = ref<HTMLInputElement | null>(null)
const editingGroupKey = ref<string | null>(null)
const editingGroupName = ref('')
const grouping = ref(false)
const showBulkEdit = ref(false)
const showBulkTransfer = ref(false)
const showCountList = ref(false)
const countListSelection = ref<string[]>([])
const filterLocation = ref(inventoryStore.filters.location_stock || '')
const isDragSelecting = ref(false)
const showSuggestionModal = ref(false)
const suggestionModalItems = ref<InventoryItem[]>([])
const selectionDialogOpen = computed(() =>
  showReceiving.value || showDiagnostics.value || showScanner.value || showDeletedHistory.value ||
  showItemForm.value || showMovementModal.value || showImport.value || showBulkEdit.value ||
  showGradeAi.value || showBulkTransfer.value || showCountList.value || showBulkDelete.value || showSuggestionModal.value ||
  showLabelTemplates.value || showGroupModal.value || !!gradeManagerItem.value ||
  !!gradeManagerKey.value || !!imageModalItem.value || Object.hasOwn(route.query, 'item_id')
)
const suggestionModalName = ref('')
const scrollSentinel = ref<HTMLElement | null>(null)
let scrollObserver: IntersectionObserver | null = null
const sentinelVisible = ref(false)

function setView(mode: 'list' | 'compact' | 'grid') {
  viewMode.value = mode
  localStorage.setItem('inv_view', mode)
}

function toggleGroupMode() {
  groupMode.value = !groupMode.value
  localStorage.setItem('inv_group_mode', String(groupMode.value))
  reloadItems()
  if (groupMode.value) loadGroupsFiltered()
}

function toggleExpand(groupKey: string) {
  confirmRemoveChip.value = null
  const idx = expandedGroups.value.indexOf(groupKey)
  if (idx === -1) expandedGroups.value.push(groupKey)
  else expandedGroups.value.splice(idx, 1)
}

const filterUngroupedOnly = ref(false)
const hasActiveFilters = computed(() => !!searchQuery.value.trim() || filterUngroupedOnly.value ||
  Object.entries(inventoryStore.filters).some(([key, value]) => key !== 'sort_by' && !!value))
const activeFilterCount = computed(() => Number(filterUngroupedOnly.value) +
  Object.entries(inventoryStore.filters).filter(([key, value]) => !['search', 'sort_by'].includes(key) && !!value).length)
const activeFilterDescription = computed(() => {
  const values = [
    activeStatus.value ? tr(statusChips.value.find(chip => chip.value === activeStatus.value)?.label || activeStatus.value) : '',
    filterBrand.value,
    filterCategory.value === '__uncategorized__' ? tr('Sem categoria') : filterCategory.value.replaceAll('>', ' › '),
    filterLocation.value ? tr(filterLocation.value === 'loja' ? 'Loja' : 'Depósito') : '',
    inventoryStore.filters.location, inventoryStore.filters.size, inventoryStore.filters.color,
    inventoryStore.filters.receiving_lot_id ? receivingFilterName.value || tr('Lote de recebimento') : '',
    filterUngroupedOnly.value ? tr('Sem grade') : '', groupMode.value ? tr('Ver grades') : '',
    inventoryStore.filters.sort_by === 'created_at' ? tr('Mais recentes') : '',
  ]
  return values.filter(Boolean).join(' · ')
})

function clearItemFilters() {
  searchQuery.value = ''
  activeStatus.value = ''
  filterBrand.value = ''
  filterCategory.value = ''
  filterLocation.value = ''
  filterUngroupedOnly.value = false
  Object.assign(inventoryStore.filters, {
    search: '', status: '', category: '', brand: '', location: '', size: '', color: '', location_stock: '', receiving_lot_id: '',
  })
  if (searchTimer) { clearTimeout(searchTimer); searchTimer = null }
  reloadItems()
  if (groupMode.value) loadGroupsFiltered()
}

/** Reloads items always respecting the current groupMode (ungrouped_only when in group mode or when filterUngroupedOnly is active) */
function reloadItems(page = 1, append = false) {
  return inventoryStore.loadItems(page, append, groupMode.value || filterUngroupedOnly.value)
}

function toggleUngroupedFilter() {
  filterUngroupedOnly.value = !filterUngroupedOnly.value
  if (filterUngroupedOnly.value) {
    // Clear status filter so they don't stack
    activeStatus.value = ''
    inventoryStore.filters.status = ''
  }
  reloadItems()
}

async function loadGroups(params: Record<string, any> = {}) {
  const generation = ++groupLoadGeneration
  groupsLoading.value = true; groupsLoaded.value = false; groupsError.value = false
  try {
    const groups = await inventoryAPI.getGroups(params)
    if (generation === groupLoadGeneration) { backendGroups.value = groups; groupsLoaded.value = true }
  } catch {
    if (generation === groupLoadGeneration) groupsError.value = true
  } finally {
    if (generation === groupLoadGeneration) groupsLoading.value = false
  }
}

function groupFilterParams(): Record<string, any> {
  const p: Record<string, any> = {}
  if (inventoryStore.filters.search) p.search = inventoryStore.filters.search
  if (filterBrand.value) p.brand = filterBrand.value
  if (filterCategory.value) p.category = filterCategory.value
  if (activeStatus.value) p.status = activeStatus.value
  if (inventoryStore.filters.receiving_lot_id) p.receiving_lot_id = inventoryStore.filters.receiving_lot_id
  if (filterLocation.value) p.location_stock = filterLocation.value
  return p
}

function loadGroupsFiltered() {
  return loadGroups(groupFilterParams())
}

function refreshVisibleInventory() {
  return Promise.all([
    reloadItems(),
    groupMode.value ? loadGroupsFiltered() : Promise.resolve(),
    inventoryStore.loadAlerts(),
  ])
}

async function loadSuggestions() {
  const generation = ++suggestionLoadGeneration
  try {
    const suggestions = await inventoryAPI.getSuggestions()
    if (generation === suggestionLoadGeneration) backendSuggestions.value = suggestions
  } catch {}
}

function toggleSelectionMode() {
  selectionMode.value = !selectionMode.value
  if (!selectionMode.value) {
    selectedIds.value = []
    showGroupModal.value = false
  } else {
    if (!groupsLoaded.value) void loadGroups()
    if (canManageGrades.value) loadSuggestions()
  }
}

let stopDragSelection = () => {}
function onItemPointerDown(itemId: string, event: PointerEvent) {
  stopDragSelection()
  if (!selectionMode.value || !itemsContainer.value) return
  stopDragSelection = startInventoryDrag(event, itemsContainer.value, itemId,
    id => { if (!selectedIds.value.includes(id)) selectedIds.value.push(id) },
    active => { isDragSelecting.value = active })
}
watch(selectionMode, () => stopDragSelection())

function selectableGroupItems(group: GroupEntry) {
  return filterCategory.value === '__uncategorized__'
    ? group.items.filter(item => !item.category?.trim())
    : group.items
}

function groupSelectionComplete(group: GroupEntry) {
  const items = selectableGroupItems(group)
  return items.length > 0 && items.every(item => selectedIds.value.includes(item.id))
}

function toggleGroupSelection(group: GroupEntry) {
  const items = selectableGroupItems(group)
  if (groupSelectionComplete(group)) {
    const groupIds = new Set(items.map(item => item.id))
    selectedIds.value = selectedIds.value.filter(id => !groupIds.has(id))
  } else {
    selectedIds.value = [...new Set([...selectedIds.value, ...items.map(item => item.id)])]
  }
}

function selectAll() {
  const all = new Set<string>()
  for (const entry of flatList.value) {
    if (entry.type === 'item') {
      if (filterCategory.value !== '__uncategorized__' || !entry.item.category?.trim()) all.add(entry.item.id)
    }
    else for (const item of selectableGroupItems(entry.group)) all.add(item.id)
  }
  selectedIds.value = [...all]
}

const selectedStockSummary = computed(() => {
  const rows = selectedIds.value.map(id => itemsInCurrentList.value.get(id))
  const known = rows.every(item => item && hasKnownStock(item))
  return { grades: rows.every(Boolean) ? new Set(rows.map(item => item?.group_key).filter(Boolean)).size : null,
    pieces: known ? rows.reduce((total, item) => total + (item?.current_stock || 0), 0) : null }
})
const selectedOutsideViewCount = computed(() => selectedIds.value.filter(id => !itemsInCurrentList.value.has(id)).length)
function selectedItemsInView(): InventoryItem[] | null {
  const items = selectedIds.value.map(id => itemsInCurrentList.value.get(id))
  if (!items.length || items.some(item => !item)) {
    showToast('Há itens selecionados fora da lista atual. Ajuste os filtros para usar ações em lote.', 'warning')
    return null
  }
  return items as InventoryItem[]
}
const selectedItemsForBulkEdit = ref<InventoryItem[]>([])
const showBulkDelete = ref(false), itemsForDeletion = ref<Array<{ id: string; name: string }>>([])
function openBulkDelete() {
  if (readOnly.value) return
  if (!auth.isOwner) return
  itemsForDeletion.value = selectedIds.value.map(id => ({ id, name: allVisibleItems.value.get(id)?.name || id }))
  if (itemsForDeletion.value.length) showBulkDelete.value = true
}
function closeBulkDelete() { showBulkDelete.value = false; refreshAfterDeletion() }
function refreshAfterDeletion() { return Promise.all([reloadItems(), loadGroupsFiltered(), inventoryStore.loadAlerts()]) }


function openBulkEdit() {
  if (readOnly.value) return
  // Capture items eagerly at click time to avoid reactivity timing issues.
  // backendGroups may reload while the modal is open, so we snapshot now.
  const items = selectedItemsInView()
  if (!items) return
  selectedItemsForBulkEdit.value = items
  showBulkEdit.value = true
}

const selectedItemsForTransfer = ref<InventoryItem[]>([])

function openBulkTransfer() {
  if (readOnly.value) return
  const items = selectedItemsInView()
  if (!items) return
  selectedItemsForTransfer.value = items
  showBulkTransfer.value = true
}

function setLocationFilter(loc: string) {
  // Toggle off if already active
  filterLocation.value = filterLocation.value === loc ? '' : loc
  inventoryStore.filters.location_stock = filterLocation.value
  inventoryStore.loadItems(1, false, groupMode.value)
  if (groupMode.value) loadGroupsFiltered()
}

function toggleCardExpand(id: string) {
  const idx = expandedCardIds.value.indexOf(id)
  if (idx === -1) expandedCardIds.value.push(id)
  else expandedCardIds.value.splice(idx, 1)
}

function onCardClick(itemId: string, e: MouseEvent) {
  const target = e.target as HTMLElement
  // Don't expand when clicking interactive elements or images
  if (target.closest('button, a, .item-thumb-wrap, .item-grid-image, .card-check')) return
  if (selectionMode.value) {
    if (!isDragSelecting.value) toggleSelection(itemId)
  } else {
    toggleCardExpand(itemId)
  }
}

async function doRemoveFromGroup(itemId: string, groupKey: string) {
  confirmRemoveChip.value = null
  await removeItemFromGroup(itemId, groupKey)
}

function toggleSelection(id: string) {
  const idx = selectedIds.value.indexOf(id)
  if (idx === -1) selectedIds.value.push(id)
  else selectedIds.value.splice(idx, 1)
}

// Items selected that are NOT already in a group — only these can be grouped
const selectedUngrouped = computed(() =>
  selectedIds.value.map(id => allVisibleItems.value.get(id)).filter((item): item is InventoryItem => !!item && !item.group_key)
)
// Items selected that ARE already in a group — will be excluded from grouping
const selectedAlreadyGrouped = computed(() =>
  selectedIds.value.map(id => allVisibleItems.value.get(id)).filter((item): item is InventoryItem => !!item?.group_key)
)

const groupNameSuggestion = computed(() => {
  if (selectedIds.value.length < 2) return ''
  const selected = inventoryStore.items.filter(i => selectedIds.value.includes(i.id))
  if (!selected.length) return ''
  const names = selected.map(i => i.name)
  let prefix = names[0]
  for (const name of names.slice(1)) {
    let i = 0
    while (i < prefix.length && i < name.length && prefix[i] === name[i]) i++
    prefix = prefix.slice(0, i)
  }
  return prefix.trim().replace(/[-_\s]+$/, '')
})

watch(showItemForm, (open) => {
  if (open && !groupsLoaded.value) void loadGroups()
})

watch(showGroupModal, (val) => {
  if (val) {
    selectedExistingGroup.value = ''
    bulkGroupSearch.value = ''
    groupNameInput.value = groupNameSuggestion.value
    void loadBulkGroupDirectory('')
    nextTick(() => groupNameInputRef.value?.focus())
  } else {
    ++bulkDirectoryGeneration
    if (bulkSearchTimer) clearTimeout(bulkSearchTimer)
  }
})

watch(bulkGroupSearch, term => {
  if (!showGroupModal.value) return
  selectedExistingGroup.value = ''
  if (bulkSearchTimer) clearTimeout(bulkSearchTimer)
  bulkSearchTimer = setTimeout(() => { void loadBulkGroupDirectory(term) }, 250)
})

async function loadBulkGroupDirectory(term: string) {
  const generation = ++bulkDirectoryGeneration
  bulkDirectoryLoading.value = true
  bulkDirectoryError.value = false
  try {
    const response = await inventoryAPI.getGradeDirectory(term)
    if (generation === bulkDirectoryGeneration) bulkGroupChoices.value = response.groups
  } catch {
    if (generation === bulkDirectoryGeneration) bulkDirectoryError.value = true
  } finally {
    if (generation === bulkDirectoryGeneration) bulkDirectoryLoading.value = false
  }
}

function bulkGroupOptionLabel(entry: InventoryGradeDirectoryEntry): string {
  const sameTitle = bulkGroupChoices.value.filter(candidate => candidate.display_name === entry.display_name).length > 1
  const count = entry.member_count === 1 ? tr('1 item') : tr('{count} itens', { count: entry.member_count })
  return [entry.display_name, count, sameTitle ? `#${entry.group_key.slice(-6)}` : ''].filter(Boolean).join(' · ')
}

async function confirmGroup() {
  if (readOnly.value) return
  const key = selectedExistingGroup.value || groupNameInput.value.trim()
  const name = selectedExistingGroup.value ? bulkGroupChoices.value.find(entry => entry.group_key === key)?.display_name || groupTitle(key) : key
  if (!key || grouping.value) return
  const idsToGroup = selectedUngrouped.value.map(i => i.id)
  if (idsToGroup.length < (selectedExistingGroup.value ? 1 : 2)) return
  grouping.value = true
  try {
    if (selectedExistingGroup.value && idsToGroup.length === 1) await inventoryAPI.attachItemToGrade(idsToGroup[0], key, null)
    else await inventoryAPI.groupItems(idsToGroup, key)
    showToast('{count} itens agrupados como "{name}"', 'success', { count: idsToGroup.length, name })
    showGroupModal.value = false
    groupNameInput.value = ''
    groupMode.value = true
    localStorage.setItem('inv_group_mode', 'true')
    await Promise.all([reloadItems(), loadGroups()])
  } catch (e: any) {
    showToast(e.response?.data?.detail || 'Erro ao agrupar', 'error')
  } finally {
    grouping.value = false
  }
}

function currencySymbol(c: string): string {
  const map: Record<string, string> = { PYG: 'G$', BRL: 'R$', USD: 'U$', EUR: '€' }
  return map[c] || c
}

function formatCategory(cat: string): string {
  return cat ? cat.replace('>', ' › ') : ''
}

interface GroupEntry {
  _isGroup: true
  group_key: string
  items: InventoryItem[]
  total_stock: number | null
  stock_loja: number | null
  stock_deposito: number | null
  reserved_loja: number
  reserved_deposito: number
  matching_count: number
}

type FlatEntry = { type: 'group'; group: GroupEntry } | { type: 'item'; item: InventoryItem }

// Exact scan first; related products use the same cards and explicit selection.
const qrProduct = computed(() => {
  const query = searchQuery.value.trim().toUpperCase()
  if (!/^INV-[A-Z0-9]{6}$/.test(query) || searchBusy.value || searchError.value || !resultsReady.value) return null
  const candidates = [...inventoryStore.items, ...backendGroups.value.flatMap(group => group.items)]
  return candidates.find(item => item.inventory_code === query && item.is_active) || null
})

const relatedItems = ref<InventoryItem[]>([])
const relatedCursor = ref<RelatedProductCursor | null>(null)
const relatedLoading = ref(false), relatedError = ref(false)
let relatedController: AbortController | undefined, relatedGeneration = 0
watch(() => qrProduct.value?.id + ':' + qrProduct.value?.updated_at, () => {
  deviceGeneration++; relatedGeneration++; relatedController?.abort(); relatedItems.value = []; relatedCursor.value = null
  relatedLoading.value = false; relatedError.value = false
  if (qrProduct.value) void loadRelatedItems()
})
async function loadRelatedItems() {
  const source = qrProduct.value
  if (!source || relatedLoading.value) return
  const generation = relatedGeneration
  relatedController = new AbortController(); relatedLoading.value = true; relatedError.value = false
  try {
    const result = await inventoryAPI.getRelated(source.id, relatedCursor.value, relatedController.signal)
    if (generation !== relatedGeneration || qrProduct.value?.id !== source.id) return
    const seen = new Set([source.id, ...relatedItems.value.map(item => item.id)])
    relatedItems.value.push(...result.items.map(row => row.item).filter(item => !seen.has(item.id)))
    relatedCursor.value = result.next_cursor
  } catch { if (generation === relatedGeneration) relatedError.value = true }
  finally { if (generation === relatedGeneration) relatedLoading.value = false }
}

const deviceItems = ref<InventoryItem[]>([])
let deviceGeneration=0
const showDeviceResults = computed(() => deviceItems.value.length>0 && !!(searchBusy.value || searchError.value))
async function searchLocalProducts(value:string) {
  const generation=++deviceGeneration
  deviceItems.value=[]
  await prepareCatalogIndex(auth.user?.id)
  const rows=await searchDeviceCatalog(value,{...inventoryStore.filters})
  if(generation===deviceGeneration)deviceItems.value=rows
}
function guardCached(event:Event,item:InventoryItem) {
  if(!item.catalog_cached)return
  event.preventDefault();event.stopImmediatePropagation()
}
const inlineProducts=computed(()=>!groupMode.value || !!qrProduct.value || !!showDeviceResults.value)
const flatList = computed<FlatEntry[]>(() => {
  if(showDeviceResults.value)return deviceItems.value.map(item=>({type:'item' as const,item}))
  if (qrProduct.value) return [qrProduct.value, ...relatedItems.value].map(item => ({type:'item' as const,item}))
  if (!groupMode.value) {
    return inventoryStore.items.map(item => ({ type: 'item' as const, item }))
  }

  // Em modo grupo: backendGroups já vem filtrado pelo backend quando há busca
  const groupedItemIds = new Set<string>()
  const result: FlatEntry[] = []

  for (const g of backendGroups.value) {
    const visibleItems = g.items as InventoryItem[]
    for (const item of visibleItems) groupedItemIds.add(item.id)

    result.push({ type: 'group', group: {
      _isGroup: true,
      group_key: g.group_key,
      items: visibleItems,
      total_stock: g.total_stock,
      stock_loja: sumStock(visibleItems, 'stock_loja'),
      stock_deposito: sumStock(visibleItems, 'stock_deposito'),
      reserved_loja: visibleItems.reduce((total, item) => total + (item.reserved_loja || 0), 0),
      reserved_deposito: visibleItems.reduce((total, item) => total + (item.reserved_deposito || 0), 0),
      matching_count: g.matching_count ?? visibleItems.length,
    }})
    // Itens expandidos são renderizados DENTRO do card de grupo (não como vizinhos no grid)
  }

  // Itens soltos da página atual (já filtrados pelo backend via API)
  for (const item of inventoryStore.items) {
    if (!item.group_key && !groupedItemIds.has(item.id)) {
      result.push({ type: 'item', item })
    }
  }

  if (inventoryStore.filters.sort_by === 'created_at') {
    const newest = (entry: FlatEntry) => entry.type === 'item' ? Date.parse(entry.item.created_at) || 0 :
      Math.max(0, ...entry.group.items.map(item => Date.parse(item.created_at) || 0))
    result.sort((a, b) => newest(b) - newest(a) ||
      (a.type === 'item' ? a.item.id : a.group.group_key).localeCompare(b.type === 'item' ? b.item.id : b.group.group_key))
  }
  return result
})

const itemsInCurrentList = computed(() => {
  const items = new Map<string, InventoryItem>()
  for (const entry of flatList.value) {
    if (entry.type === 'item') items.set(entry.item.id, entry.item)
    else for (const item of selectableGroupItems(entry.group)) items.set(item.id, item)
  }
  return items
})

const itemsContainer = ref<HTMLElement>()
const visibleGradeNumbers = computed(() => {
  const groups = new Map<string, number>()
  for (const entry of flatList.value) {
    if (entry.type === 'item' && entry.item.group_key && !groups.has(entry.item.group_key)) groups.set(entry.item.group_key, groups.size + 1)
  }
  return groups
})
const gradeConnections = useInventoryGradeLinks(itemsContainer, computed(() => [flatList.value, viewMode.value, mobileGridZoom.value]), inlineProducts)

function groupAlertLevel(items: InventoryItem[]): string {
  if (items.some(item => !hasKnownStock(item))) return 'unknown'
  if (items.some(i => i.alert_level === 'out')) return 'out'
  if (items.some(i => i.alert_level === 'low')) return 'low'
  if (items.some(i => i.alert_level === 'high')) return 'high'
  return 'ok'
}

/** Returns 'deposito' if ALL stock is in depósito, 'loja' if all in loja, 'mixed' otherwise. */
function groupLocationBadge(items: InventoryItem[]): 'deposito' | 'loja' | 'mixed' | null {
  if (items.some(item => !hasKnownStock(item))) return null
  const hasStock = items.some(i => hasKnownStock(i) && i.current_stock > 0)
  if (!hasStock) return null
  if (items.every(i => i.stock_loja === 0)) return 'deposito'
  if (items.every(i => i.stock_deposito === 0)) return 'loja'
  return 'mixed'
}

const groupDisplayNames = computed(() => {
  const names = new Map<string, string>()
  for (const group of backendGroups.value) {
    names.set(group.group_key, inventoryGroupName(group.group_key, group.items, tr('Grade')))
  }
  // A filtered or not-yet-loaded group list may omit a visible card's grade.
  const members = new Map<string, InventoryItem[]>()
  for (const item of inventoryStore.items) {
    if (!item.group_key || names.has(item.group_key)) continue
    const rows = members.get(item.group_key) || []
    rows.push(item); members.set(item.group_key, rows)
  }
  for (const [key, items] of members) names.set(key, inventoryGroupName(key, items, tr('Grade')))
  return names
})
function groupTitle(key: string): string {
  return groupDisplayNames.value.get(key) || inventoryGroupName(key, [], tr('Grade'))
}
function groupHasMultipleColors(items: readonly InventoryItem[]): boolean {
  return new Set(items.map(item => item.color?.trim().toLocaleLowerCase()).filter(Boolean)).size > 1
}
const existingGroupKeys = computed<string[]>(() =>
  backendGroups.value.map(g => g.group_key).sort((a, b) => groupTitle(a).localeCompare(groupTitle(b)))
)

const existingBrands = computed<string[]>(() => {
  const s = new Set<string>()
  for (const item of inventoryStore.items) {
    if (item.brand) s.add(item.brand)
  }
  return uniqueLabels([...distinctBrands.value, ...s])
})

// ── Size ordering ────────────────────────────────────────────────────────────
// Comprehensive clothing size order — covers international and Brazilian/Portuguese
const KNOWN_SIZE_ORDER: Record<string, number> = {
  // International
  XXS: 0, XS: 1, S: 2, M: 3, L: 4, XL: 5,
  '2XL': 6, XXL: 6, '3XL': 7, XXXL: 7,
  '4XL': 8, XXXXL: 8, '5XL': 9, XXXXXL: 9,
  // Brazilian/Portuguese
  PP: 10, P: 11, G: 12, GG: 13, XG: 14, XGG: 15, XXG: 16, XXXG: 17,
  // Universal
  U: 99, UN: 99,
}
function sizeSortKey(size?: string | null): [number, number, string] {
  if (!size) return [3, 0, '']
  const s = size.trim().toUpperCase()
  if (s in KNOWN_SIZE_ORDER) return [1, KNOWN_SIZE_ORDER[s], s]
  // Pure numeric only (shoe sizes: 36, 37, 38...) — strict regex avoids "2XL" → 2
  if (/^\d+(\.\d+)?$/.test(s)) return [0, parseFloat(s), s]
  return [2, 0, s]
}
function sortedByColorThenSize<T extends { size?: string | null; color?: string | null }>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const ca = (a.color || '').toLowerCase()
    const cb = (b.color || '').toLowerCase()
    if (ca !== cb) return ca.localeCompare(cb)
    const [at, an, as_] = sizeSortKey(a.size)
    const [bt, bn, bs] = sizeSortKey(b.size)
    if (at !== bt) return at - bt
    if (an !== bn) return an - bn
    return as_.localeCompare(bs)
  })
}

function startEditGroupName(groupKey: string) {
  if (!canManageGrades.value) return
  editingGroupKey.value = groupKey
  editingGroupName.value = groupTitle(groupKey)
  nextTick(() => {
    const input = document.querySelector<HTMLInputElement>('.group-name-input')
    input?.focus()
    input?.select()
  })
}

async function saveGroupName(oldKey: string) {
  if (readOnly.value) return
  if (editingGroupKey.value !== oldKey) return
  const newKey = editingGroupName.value.trim()
  editingGroupKey.value = null
  if (!newKey || newKey === groupTitle(oldKey)) return
  try {
    await inventoryAPI.renameGroup(oldKey, newKey)
    showToast('Grupo renomeado para "{name}"', 'success', { name: newKey })
    await Promise.all([reloadItems(), loadGroupsFiltered()])
  } catch (e: any) {
    showToast(e.response?.data?.detail || 'Erro ao renomear grupo', 'error')
  }
}

async function removeItemFromGroup(itemId: string, groupKey: string) {
  if (readOnly.value) return
  const name = groupTitle(groupKey)
  try {
    await inventoryAPI.removeFromGroup(itemId, groupKey)
    showToast('Item removido do grupo "{name}"', 'success', { name })
    await Promise.all([reloadItems(), loadGroupsFiltered()])
  } catch (e: any) {
    showToast(e.response?.data?.detail || 'Erro ao remover do grupo', 'error')
  }
}

const statusChips = computed(() => [
  { value: '', label: 'Todos', count: inventoryStore.alerts?.total_active_items },
  { value: 'low_stock', label: 'Baixo', count: inventoryStore.alerts?.low_stock_count },
  { value: 'out_of_stock', label: 'Sem estoque', count: inventoryStore.alerts?.out_of_stock_count },
  { value: 'overstocked', label: 'Excesso', count: inventoryStore.alerts?.overstocked_count },
  { value: 'inactive', label: 'Inativos', count: inventoryStore.alerts?.inactive_count },
  { value: 'unknown_stock', label: 'Revisar estoque', count: inventoryStore.alerts?.unknown_stock_count },
])

let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(searchQuery, (val) => {
  void searchLocalProducts(val)
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    const trimmed = val.trim()
    if (trimmed === inventoryStore.filters.search) return
    inventoryStore.filters.search = trimmed
    if (groupMode.value) {
      Promise.all([loadGroupsFiltered(), inventoryStore.loadItems(1, false, true)])
    } else {
      reloadItems()
    }
  }, 300)
})

// The input already searches locally; updating its debounced server value must
// not clear/repeat that preview. Other filters still trigger a fresh lookup.
watch(() => JSON.stringify({ ...inventoryStore.filters, search: undefined }), () => {void searchLocalProducts(searchQuery.value)})

function clearSearch() {
  if (searchTimer) { clearTimeout(searchTimer); searchTimer = null }
  searchQuery.value = ''
  inventoryStore.filters.search = ''
  if (groupMode.value) {
    Promise.all([loadGroupsFiltered(), inventoryStore.loadItems(1, false, true)])
  } else {
    reloadItems()
  }
}

function setProductOrder(value: string) {
  inventoryStore.filters.sort_by = value === 'created_at' ? value : ''
  reloadItems()
}

function setStatusFilter(status: string) {
  activeStatus.value = status
  inventoryStore.filters.status = status
  filterUngroupedOnly.value = false
  inventoryStore.loadItems(1, false, groupMode.value)
  if (groupMode.value) loadGroupsFiltered()
}

function setFilter(key: 'brand' | 'category', value: string) {
  if (key === 'brand') filterBrand.value = value
  else {
    filterCategory.value = value
    if (value === '__uncategorized__') {
      selectedIds.value = selectedIds.value.filter(id => {
        const item = allVisibleItems.value.get(id)
        return !!item && !item.category?.trim()
      })
    }
  }
  inventoryStore.filters.brand = filterBrand.value
  inventoryStore.filters.category = filterCategory.value
  inventoryStore.loadItems(1, false, groupMode.value)
  if (groupMode.value) loadGroupsFiltered()
}

// Backend-driven suggestions (works across ALL items, not just loaded page)
const suggestedGroups = computed(() => backendSuggestions.value)

function selectSuggestedGroup(sg: SuggestionResponse) {
  if (!canManageGrades.value) return
  suggestionModalItems.value = sg.items as InventoryItem[]
  suggestionModalName.value = sg.name
  showSuggestionModal.value = true
}

async function onSuggestionGrouped(groupKey: string, count: number) {
  showSuggestionModal.value = false
  showToast('{count} itens agrupados como "{name}"', 'success', { count, name: groupKey })
  groupMode.value = true
  localStorage.setItem('inv_group_mode', 'true')
  await Promise.all([reloadItems(), loadGroups()])
}

// Counts describe matching product records, not stock units or only this page.
const searchPending = computed(() => searchQuery.value.trim() !== (inventoryStore.filters.search || ''))
const searchBusy = computed(() => searchPending.value || (inventoryStore.loading && !inventoryStore.loadingMore) || (groupMode.value && groupsLoading.value))
const searchError = computed(() => inventoryStore.error || (groupMode.value && groupsError.value))
const resultsReady = computed(() => inventoryStore.hasLoaded && !searchBusy.value && !searchError.value && (!groupMode.value || groupsLoaded.value))
const matchingGroupItems = computed(() => groupMode.value
  ? backendGroups.value.reduce((total, group) => total + (group.matching_count ?? group.items.length), 0) : 0)
const resultTotal = computed(() => inventoryStore.pagination.total + matchingGroupItems.value)
const loadedResultCount = computed(() => inventoryStore.items.length + matchingGroupItems.value)
const resultCountText = computed(() => qrProduct.value && relatedItems.value.length ? tr('{count} itens exibidos · QR e relacionados',{count:1+relatedItems.value.length}) : resultTotal.value === 1 ? tr('1 item') : tr('{count} itens', { count: resultTotal.value.toLocaleString(numberLocale()) }))
const loadedCountText = computed(() => tr('{loaded} de {total} itens carregados', {
  loaded: loadedResultCount.value.toLocaleString(numberLocale()), total: resultTotal.value.toLocaleString(numberLocale()),
}))
const hasMoreResults = computed(() => resultsReady.value && inventoryStore.pagination.page < inventoryStore.pagination.total_pages)
const searchProgressText = computed(() => {
  if(showDeviceResults.value)return tr('Consulta local · {count} produtos. Saldos a confirmar.',{count:deviceItems.value.length})
  if (searchBusy.value) return tr('Buscando...')
  if (inventoryStore.loadingMore) return tr('Carregando mais itens...')
  if (!resultsReady.value) return tr('Busca não concluída. Tente novamente.')
  if (inventoryStore.loadMoreError) return tr('Carregamento interrompido. Tente novamente no fim da lista.')
  if (hasMoreResults.value) return loadedCountText.value + ' · ' + tr('Mais resultados abaixo')
  return resultCountText.value + ' · ' + tr('Busca concluída')
})
function retrySearch() {
  reloadItems()
  if (groupMode.value) loadGroupsFiltered()
}
// Continue if a short page leaves the sentinel visible; never retry an error in a loop.
watch([hasMoreResults, () => inventoryStore.loadingMore, loadedResultCount], () => {
  // The observer can still report the OLD position after a page is appended.
  // Check the rendered position to avoid downloading every remaining page.
  const sentinel = scrollSentinel.value
  if (sentinelVisible.value && sentinel && sentinel.getBoundingClientRect().top <= window.innerHeight + 300 &&
      !inventoryStore.loadMoreError) loadMore()
}, { flush: 'post' })

function loadMore() {
  if (!hasMoreResults.value || inventoryStore.loading || searchBusy.value) return
  const nextPage = inventoryStore.pagination.page + 1
  reloadItems(nextPage, true)
}

function openCreate() {
  if (readOnly.value) return
  editOpenGeneration++
  editingItem.value = null
  showItemForm.value = true
}

let editOpenGeneration = 0
let imageOpenGeneration = 0
function hasProductImage(item: InventoryItem) { return !!(item.image_data || item.has_image) }
async function openEdit(item: InventoryItem) {
  const request = ++editOpenGeneration
  try {
    // Never open an editable form with an omitted original: saving would erase the photo.
    if (item.has_image && !item.image_data) {
      showToast('Carregando produto...', 'info')
      item = await inventoryAPI.getItem(item.id)
    }
    if (request !== editOpenGeneration) return
    editingItem.value = item
    showItemForm.value = true
  } catch {
    if (request === editOpenGeneration) showToast('Não foi possível abrir o produto. Tente novamente.', 'error')
  }
}
async function openProductImage(item?: InventoryItem) {
  if (!item || !hasProductImage(item)) return
  const request = ++imageOpenGeneration
  try {
    const full = item.image_data ? item : await inventoryAPI.getItem(item.id)
    if (request === imageOpenGeneration) imageModalItem.value = full
  } catch {
    if (request === imageOpenGeneration) showToast('Não foi possível abrir a foto. Tente novamente.', 'error')
  }
}

async function openDiagnosticItem(id: string) {
  const request = ++diagnosticOpenGeneration
  diagnosticsOpeningId.value = id
  diagnosticsOpenError.value = null
  try {
    const item = await inventoryAPI.getItem(id)
    if (request !== diagnosticOpenGeneration || !showDiagnostics.value || showItemForm.value) return
    if (!item.is_active) { diagnosticsOpenError.value = 'inactive'; return }
    openEdit(item)
  } catch {
    if (request === diagnosticOpenGeneration) diagnosticsOpenError.value = 'openError'
  } finally {
    if (request === diagnosticOpenGeneration) diagnosticsOpeningId.value = null
  }
}

function openMovement(item: InventoryItem) {
  if (!hasKnownStock(item)) { showToast(UNKNOWN_STOCK_MESSAGE, 'warning'); return }
  movementItem.value = item
  showMovementModal.value = true
}

function onBarcodeDetected(code: string) {
  showScanner.value = false
  searchQuery.value = code
}

function forgetDeletedItem(id: string) {
  selectedIds.value = selectedIds.value.filter(value => value !== id)
  inventoryStore.forgetDeletedItem(id)
  groupLoadGeneration++; suggestionLoadGeneration++
  backendGroups.value = backendGroups.value.map(group => {
    const items = group.items.filter(item => item.id !== id)
    return { ...group, items, total_stock: items.some(item => item.current_stock == null) ? null : items.reduce((sum, item) => sum + item.current_stock!, 0) }
  }).filter(group => group.items.length)
  backendSuggestions.value = backendSuggestions.value.map(group => ({ ...group, items: group.items.filter(item => item.id !== id) })).filter(group => group.items.length > 1)
  diagnosticsRevision.value++
}

async function onItemDeleted(id: string) {
  showItemForm.value = false
  editingItem.value = null
  forgetDeletedItem(id)
  showToast('Produto excluído definitivamente.', 'success')
  await refreshAfterDeletion()
}

async function onVariantsCreated(result: { created: unknown[] }) {
  diagnosticsRevision.value++
  showItemForm.value = false
  showToast('Novos tamanhos: {count}', 'success', { count: result.created.length })
  await Promise.all([reloadItems(), loadGroupsFiltered(), inventoryStore.loadAlerts()])
}

function onItemSaved(item: InventoryItem) {
  diagnosticsRevision.value++
  showItemForm.value = false
  showToast('Item "{name}" salvo com sucesso', 'success', { name: item.name })
  void refreshVisibleInventory()
}

function onItemPartiallySaved() {
  diagnosticsRevision.value++
  // The form remains open with the exact completed steps and prevents a duplicate retry.
  reloadItems()
  inventoryStore.loadAlerts()
  if (groupMode.value) loadGroupsFiltered()
}

function onMovementSaved() {
  diagnosticsRevision.value++
  showMovementModal.value = false
  showToast('Movimentação registrada', 'success')
  void refreshVisibleInventory()
}

async function onBulkEditSaved() {
  diagnosticsRevision.value++
  showBulkEdit.value = false
  showToast('Itens atualizados com sucesso', 'success')
  await refreshVisibleInventory()
}

async function onBulkTransferSaved() {
  diagnosticsRevision.value++
  showBulkTransfer.value = false
  showToast('Transferência realizada com sucesso', 'success')
  await refreshVisibleInventory()
}

function alertLabel(level: string | undefined) {
  const labels: Record<string, string> = {
    out: 'Sem estoque', low: 'Baixo', high: 'Excesso', ok: 'OK', inactive: 'Inativo', unknown: 'Revisar estoque'
  }
  return tr(labels[level || 'ok'] || 'OK')
}

function showToast(message: string, type: string, params?: Record<string, string | number>) {
  toast.value = { message, type, params }
  setTimeout(() => { toast.value = null }, 3000)
}

function onDocClick(e: MouseEvent) {
  const target = e.target as HTMLElement
  if (!target.closest('.chip-remove-wrap')) {
    confirmRemoveChip.value = null
  }
}

onUnmounted(() => {
  deviceGeneration++; relatedGeneration++; relatedController?.abort()
  editOpenGeneration++
  imageOpenGeneration++
  stopDragSelection()
  diagnosticOpenGeneration++
  if (searchTimer) clearTimeout(searchTimer)
  scrollObserver?.disconnect()
  document.removeEventListener('click', onDocClick)
})

watch(selectionDialogOpen, open => { if (open) filtersOpen.value = false })
onMounted(async () => {
  void searchLocalProducts(searchQuery.value)
  if (route.query.status) {
    inventoryStore.filters.status = route.query.status as string
    activeStatus.value = route.query.status as string
  }
  await Promise.all([
    inventoryStore.loadItems(1, false, groupMode.value),
    inventoryStore.loadAlerts(),
    groupMode.value ? loadGroupsFiltered() : Promise.resolve(),
  ])
  if (!readOnly.value && route.query.new === '1') {
    showItemForm.value = true
  }
  try {
    const supplierList = await inventoryAPI.getSuppliers()
    suppliers.value = supplierList
  } catch {}
  try {
    const dv = await inventoryAPI.getDistinctValues()
    distinctBrands.value = uniqueLabels(dv.brands)
    distinctCategories.value = uniqueLabels(dv.categories)
  } catch {}

  document.addEventListener('click', onDocClick)

  nextTick(() => {
    if (scrollSentinel.value) {
      scrollObserver = new IntersectionObserver(([entry]) => {
        sentinelVisible.value = entry.isIntersecting
        if (entry.isIntersecting && !inventoryStore.loadMoreError) loadMore()
      }, { rootMargin: '300px' })
      scrollObserver.observe(scrollSentinel.value)
    }
  })
})
</script>

<style scoped>
.local-search-notice{margin:8px 16px;color:#475569;font-size:12px}.card-cached .action-btn,.card-cached .card-check{opacity:.4}.card-scanned{outline:2px solid #2563eb;outline-offset:-2px}.related-inline-status{display:flex;gap:12px;align-items:center;justify-content:center;padding:12px;font-size:12px;color:#64748b}
.receiving-filter-bar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:12px 0;padding:10px 14px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:12px;font-size:.85rem}
.stock-unknown { color: #92400e; }
.badge-unknown, .chip-alert-unknown { background: #fffbeb; color: #92400e; border-color: #f59e0b; }
.alert-unknown, .exp-alert-unknown { border-left-color: #f59e0b; }
.action-btn:disabled, .exp-btn:disabled { opacity: .4; cursor: not-allowed; }
.inventory-view { min-height: 100vh; background: #f9fafb; }
.list-load-error { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .75rem; margin: 1rem; padding: 1rem; border: 1px solid #fecaca; border-radius: 10px; background: #fef2f2; color: #991b1b; font-size: .85rem; }
.list-load-error p { margin: .35rem 0 0; font-size: .8rem; }
.list-load-error .btn:disabled { opacity: .5; cursor: not-allowed; }
.mobile-toolbar-bar, .mobile-search-progress { display:none; }
.inventory-filters-trigger{display:inline-flex;align-items:center;justify-content:center;gap:5px;flex:none;min-height:44px;padding:8px 12px;border:1px solid #cbd5e1;border-radius:12px;background:white;color:#475569;font:inherit;font-size:.8rem;font-weight:600;cursor:pointer}
.inventory-filters-trigger.active{background:#eff6ff;border-color:#93c5fd;color:#1d4ed8}
.inventory-filters-trigger svg{width:16px;height:16px;flex:none}
.inventory-filters-trigger .filter-chevron{width:12px;height:12px;transition:transform var(--motion-fast)}
.inventory-filters-trigger .expanded{transform:rotate(180deg)}
.filter-count{min-width:18px;padding:1px 4px;border-radius:999px;background:#2563eb;color:white;font-size:.68rem;text-align:center;line-height:1.3}
.inventory-filter-panel{max-height:min(360px,45vh);overflow:auto;overscroll-behavior:contain;margin:2px 0 10px;padding:12px;border:1px solid #e2e8f0;border-radius:14px;background:#f8fafc;box-shadow:0 4px 12px #0f172a06}
.active-filter-summary{display:flex;align-items:center;gap:6px;min-width:0;margin:-4px 0 4px;font-size:.72rem;color:#475569}
.active-filter-summary>span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.active-filter-summary>button{flex:none;min-height:32px;padding:4px 8px;font-size:.72rem}
.mobile-search-progress .spinner-sm { width:12px; height:12px; flex-shrink:0; }
@media (prefers-reduced-motion: reduce) { .spinner-sm { animation:none !important; } }
.sticky-toolbar { position: sticky; top: 0; z-index: 30; background: white; box-shadow: 0 2px 8px rgba(0,0,0,0.06); }
.btn { display: flex; align-items: center; gap: 0.5rem; padding: 0.5rem 1rem; border-radius: 8px; font-size: 0.875rem; cursor: pointer; border: none; font-weight: 500; }
.btn-primary { background: #3b82f6; color: white; }
.btn-secondary { background: white; color: #374151; border: 1px solid #d1d5db; }
@media (max-width: 600px) {
  .mobile-search-progress { display:flex; align-items:center; gap:.4rem; padding:.3rem .75rem; min-height:26px; box-sizing:border-box; font-size:.72rem; line-height:1.3; color:#1d4ed8; background:#eff6ff; }
  .mobile-toolbar-bar { display:flex; align-items:center; gap:6px; min-height:44px; padding:.25rem .75rem; box-sizing:border-box; }
  .mobile-toolbar-title { display:flex; flex-direction:column; flex:1; min-width:0; color:#111827; font-size:.95rem; }
  .mobile-toolbar-title span { color:#2563eb; font-size:.65rem; line-height:1.2; }
  .mobile-new-item { flex-shrink:0; min-height:36px!important; height:36px; padding:5px 12px!important; border-radius:999px!important; font-size:.75rem!important; gap:4px!important; }
  .inventory-filters-trigger{padding:8px;font-size:.72rem;gap:4px}
  .inventory-filters-trigger>svg:first-child{display:none}
  .inventory-filter-panel{padding:10px;margin-bottom:8px}
  .inventory-toolbar-panel { overflow:visible; }
  .inventory-toolbar-panel :deep(.erp-module-header__heading) { display:none; }
  .inventory-toolbar-panel :deep(.erp-module-header) { padding:2px 10px 4px; margin:0; }
  .inventory-toolbar-panel :deep(.erp-module-header__actions) { width:100%; justify-content:flex-start; gap:6px; }
  .mobile-search-progress{display:none}
  .inventory-toolbar-panel :deep(.inventory-stats) { display:none; }
  .inventory-toolbar-panel .search-section { padding:4px 10px 8px; }
  .inventory-toolbar-panel :deep(.inventory-search) { margin-bottom:6px; }
  .btn { padding: 0.35rem 0.65rem; font-size: 0.75rem; gap: 0.25rem; }
  .btn svg { width: 13px !important; height: 13px !important; }
}
.search-section { padding: 0.6rem 1rem 0.75rem; position: relative; border-bottom: 1px solid #f3f4f6; }
.loading-state { display: flex; flex-direction: column; align-items: center; padding: 3rem; color: #6b7280; gap: 1rem; }
.spinner { width: 32px; height: 32px; border: 3px solid #e5e7eb; border-top-color: #3b82f6; border-radius: 50%; animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.empty-state { display: flex; flex-direction: column; align-items: center; padding: 3rem 1rem; color: #6b7280; gap: 0.5rem; }
/* ── View container ──────────────────────────────────────────────────────────── */
.items-container {
  position: relative;
  padding: 0 1rem 1rem;
}

/* --- COMPACT view (default, 2 cols) --- */
.view-compact {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0.3rem;
}
.view-compact .item-grid-image { display: none; }

/* --- LIST view (1 col, linha única por item) --- */
.view-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.view-list .item-card { padding: 0.18rem 0.65rem; border-radius: 5px; }
.view-list .item-grid-image { display: none; }
.view-list .item-thumb-wrap { display: none; }

/* ── List single-line row ──────────────────────────────────────────────────── */
.item-list-row { display: flex; align-items: center; width: 100%; min-width: 0; gap: 0; min-height: 32px; }
.list-thumbnail { flex:0 0 26px; width:26px; height:26px; margin-right:6px; padding:0; border:1px solid #e2e8f0; border-radius:5px; background:#f8fafc; overflow:hidden; display:flex; align-items:center; justify-content:center; color:#94a3b8; cursor:zoom-in; }
.list-thumbnail img { width:100%; height:100%; object-fit:contain; }
.list-thumbnail svg { width:16px; height:16px; }
.list-left { display: flex; align-items: center; flex: 1; min-width: 0; overflow: hidden; }
.list-name { font-weight: 600; font-size: 0.8rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; flex-shrink: 1; min-width: 40px; }
.list-sep { color: #d1d5db; margin: 0 0.18rem; font-size: 0.72rem; flex-shrink: 0; }
.list-sep-subtle { opacity: 0.5; }
.list-sep-spaced { margin: 0 0.3rem; }
.list-attr { font-size: 0.72rem; color: #6b7280; white-space: nowrap; flex-shrink: 0; }
.list-brand-tag { font-size: 0.72rem; font-weight: 600; color: #374151; white-space: nowrap; flex-shrink: 0; }
.list-size-badge { font-size: 0.62rem; font-weight: 700; color: #374151; background: #f3f4f6; border-radius: 3px; padding: 0.05rem 0.28rem; white-space: nowrap; flex-shrink: 0; }
.list-cat-tag { flex-shrink: 1; overflow: hidden; text-overflow: ellipsis; min-width: 20px; }
.list-stock { font-size: 0.72rem; font-weight: 700; white-space: nowrap; flex-shrink: 0; }
.list-price { font-size: 0.72rem; color: #059669; font-weight: 600; white-space: nowrap; flex-shrink: 0; }
.list-barcode { font-family: monospace; font-size: 0.66rem; color: #111827; white-space: nowrap; flex-shrink: 0; }
.list-actions { display: flex; gap: 0.35rem; margin-left: 0.75rem; flex-shrink: 0; }
.list-btn { padding: 0.25rem 0.65rem !important; font-size: 0.72rem !important; }

/* --- GRID view (imagem em destaque, infos em linhas) --- */
.view-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 0.5rem;
}
.view-grid .item-card { padding: 0; overflow: hidden; }
.view-grid .item-grid-image {
  display: flex;
  width: 100%;
  height: 110px;
  overflow: hidden;
  background: #f3f4f6;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}
.view-grid .item-grid-img { width: 100%; height: 100%; object-fit: cover; }
.view-grid .item-grid-placeholder { color: #d1d5db; }
.view-grid .item-thumb-wrap { display: none; }
.view-grid .item-row-main { padding: 0.5rem 0.6rem; }
.view-grid .item-info { gap: 0.25rem; }
.view-grid .item-name { font-size: 0.78rem; white-space: normal; line-height: 1.3; }
.view-grid .item-name-row { flex-direction: column; align-items: flex-start; gap: 0.2rem; }
.view-grid .item-color-tag { max-width: none; }
.view-grid .item-sub { flex-wrap: wrap; }
.view-grid .item-bottom-row { flex-direction: column; align-items: flex-start; gap: 0.35rem; margin-top: 0.25rem; }
.view-grid .item-actions { width: 100%; gap: 0.25rem; }
/* Keep both labels on one row even in the narrowest square cards. */
:is(#app, body) .view-grid .item-actions > .action-btn {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0.25rem;
  font-size: 0.6875rem;
  white-space: nowrap;
}

@media (max-width: 600px) {
  .view-compact { grid-template-columns: minmax(0, 1fr); }
  .view-grid { grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); }
  .item-color-tag { max-width: 60px; overflow: hidden; text-overflow: ellipsis; }
}

/* ── Item grid image (hidden by default, shown in grid view) ─── */
.item-grid-image { display: none; }
.item-grid-img { width: 100%; height: 100%; object-fit: cover; display: block; }
.item-grid-placeholder { color: #d1d5db; display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
.item-grid-image.thumb-clickable { cursor: zoom-in; }

/* ── Infinite scroll sentinel ──────────────────────────────────── */
.scroll-sentinel { min-height: 64px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: .5rem; padding: 1rem; text-align: center; color: #475569; font-size: .8rem; }
.scroll-sentinel p { margin: 0; }
.loading-more, .more-results, .load-more-error { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: .65rem; }
.load-more-error { color: #9a3412; }
.results-complete { color: #15803d; }
.loading-more { padding: .5rem; }
.spinner-sm { width: 20px; height: 20px; border: 2px solid #e5e7eb; border-top-color: #3b82f6; border-radius: 50%; animation: spin 0.8s linear infinite; }

/* ── Group card ───────────────────────────────────────────────── */
.group-card {
  display: grid;
  grid-template-columns: 56px minmax(0, 1fr);
  gap: 7px 10px;
  min-width: 0;
  align-content: start;
  background: white;
  border-radius: 7px;
  border: 1px solid #e5e7eb;
  padding: 0.5rem 0.75rem;
  cursor: pointer;
  transition: box-shadow 0.15s;
  user-select: none;
}
.group-card:hover { box-shadow: 0 2px 8px rgba(0,0,0,0.07); }
.group-card.alert-out  { border-left: 3px solid #ef4444; }
.group-card.alert-low  { border-left: 3px solid #f59e0b; }
.group-card.alert-high { border-left: 3px solid #8b5cf6; }
.group-card.alert-ok   { border-left: 3px solid #10b981; }

/* Lista: card compacto como linha de lista */
.view-list .group-card {
  grid-template-columns: 32px minmax(0, 1fr) auto;
  border-radius: 5px;
  padding: 0.35rem 0.65rem;
  border-left-width: 3px;
}

/* Grade (grid): fundo levemente diferente para distinguir das tiles de item */
.view-grid .group-card {
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  padding: 0;
  background: #f8fafc;
  border-style: solid;
  border-color: #e2e8f0;
}

/* Chevron animado do botão expandir */
.expand-chevron { transition: transform 0.2s ease; display: block; }
.chevron-open { transform: rotate(180deg); }
.expand-btn { display: flex; align-items: center; justify-content: center; padding: 0.25rem 0.4rem !important; }
.ungroup-btn { display: flex; align-items: center; justify-content: center; padding: 0.25rem 0.4rem !important; }

/* ── Itens expandidos dentro do card ─────────────────────────────── */
.group-exp-section {
  margin-top: 0.5rem;
  border-top: 1px solid #f0f0f0;
  padding-top: 0.35rem;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}
.group-exp-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding: 0.28rem 0.5rem;
  border-radius: 5px;
  border-left: 2px solid transparent;
  background: #fafafa;
  transition: background 0.12s;
}
.group-exp-row:hover { background: #f3f4f6; }
.exp-alert-out  { border-left-color: #ef4444; }
.exp-alert-low  { border-left-color: #f59e0b; }
.exp-alert-high { border-left-color: #8b5cf6; }
.exp-alert-ok   { border-left-color: #d1d5db; }
.exp-left { display: flex; align-items: center; flex-wrap: wrap; gap: 0.35rem; flex: 1 1 72px; min-width: 0; }
.exp-size { font-size: 0.75rem; font-weight: 700; color: #111827; white-space: nowrap; }
.exp-color { font-size: 0.7rem; color: #6b7280; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.exp-stock-info { display: flex; align-items: center; flex-wrap: wrap; gap: 0.2rem; min-width: 0; }
.exp-stock-val { font-size: 0.7rem; font-weight: 600; color: #374151; }
.exp-price { font-size: 0.7rem; font-weight: 600; color: #059669; white-space: nowrap; flex-shrink: 0; }
.exp-actions { display: flex; gap: 0.2rem; flex-shrink: 0; }
.exp-btn {
  padding: 0.15rem 0.4rem;
  border-radius: 4px;
  border: none;
  cursor: pointer;
  font-size: 0.7rem;
  font-weight: 600;
  line-height: 1.4;
  transition: opacity 0.12s;
}
.exp-btn:hover { opacity: 0.8; }
.exp-move { background: #e0f2fe; color: #0369a1; }
.exp-edit { background: #eff6ff; color: #2563eb; }

.group-header { display: contents; }
.group-thumb-wrap { grid-column: 1; grid-row: 1; align-self: start; width: 56px; height: 56px; padding: 0; border-radius: 7px; overflow: hidden; background: #fff; display: flex; align-items: center; justify-content: center; border: 1px solid #e2e8f0; }
.group-thumb { width: 100%; height: 100%; object-fit: contain; }
.group-thumb-wrap:focus-visible { outline: 2px solid #2563eb; outline-offset: 3px; }
.group-title-area { grid-column: 2; grid-row: 1; align-self: center; }
.group-title-area .group-name { max-width: 100%; white-space: normal; overflow-wrap: anywhere; }
.group-btns { grid-column: 1 / -1; grid-row: 3; align-self: start; justify-content: flex-end; }
.group-card > .size-chips { grid-column: 1 / -1; grid-row: 2; align-content: start; }
.group-card > .group-exp-section { grid-column: 1 / -1; grid-row: 4; min-width: 0; }
.view-compact .group-card:not(.group-expanded) { grid-template-columns: 56px minmax(0, 1fr) auto; }
.view-compact .group-card:not(.group-expanded) .group-btns { grid-column: 3; grid-row: 1; align-self: center; }
.view-list .group-thumb-wrap { width: 32px; height: 32px; }
.view-list .group-btns { grid-column: 3; grid-row: 1; }
.view-list .group-card > .size-chips { grid-column: 2 / -1; }
.view-grid .group-thumb-wrap { grid-column: 1; grid-row: 1; width: 100%; height: 110px; border: 0; border-bottom: 1px solid #e2e8f0; border-radius: 6px 6px 0 0; }
.view-grid .group-title-area { grid-column: 1; grid-row: 2; padding: 0 .5rem; }
.view-grid .group-card > .size-chips { grid-row: 3; padding: 0 .5rem; }
.view-grid .group-btns { grid-row: 4; padding: 0 .5rem .5rem; }
.view-grid .group-card:not(.group-expanded) .group-btns { grid-row: 3; }
.view-grid .group-card > .group-exp-section { grid-row: 5; margin: 0 .5rem .5rem; }
.group-thumb-placeholder { color: #9ca3af; display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; }
.thumb-clickable { cursor: zoom-in; }
.group-title-area { display: flex; align-items: center; gap: 0.5rem; min-width: 0; flex: 1; flex-wrap: wrap; }
.group-name { font-weight: 700; font-size: 0.85rem; color: #111827; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.group-name-editable { cursor: pointer; display: inline-flex; align-items: center; gap: 0.2rem; border-radius: 4px; padding: 0.05rem 0.25rem; transition: background 0.15s; }
.group-name-editable:hover { background: #eff6ff; color: #2563eb; }
.edit-pencil { opacity: 0; flex-shrink: 0; transition: opacity 0.15s; }
.group-name-editable:hover .edit-pencil { opacity: 1; }
.group-name-input { font-weight: 700; font-size: 0.85rem; color: #111827; border: 1.5px solid #3b82f6; border-radius: 5px; padding: 0.05rem 0.35rem; outline: none; background: #eff6ff; min-width: 0; width: 100%; max-width: 200px; box-sizing: border-box; }
.group-stock-balances { font-size: .72rem; font-weight: 700; color: #334155; }
.group-total-stock { font-size: 0.68rem; color: #6b7280; white-space: nowrap; }
.group-context-note { flex-basis: 100%; font-size: .65rem; color: #64748b; }
.group-loc-badge { font-size: 0.65rem; font-weight: 600; padding: 0.1rem 0.4rem; border-radius: 10px; white-space: nowrap; }
.badge-deposito { background: #ede9fe; color: #7c3aed; }
.badge-mixed { background: #e0f2fe; color: #0369a1; }
.group-barcode { font-family: monospace; font-size: 0.68rem; color: #9ca3af; display: flex; align-items: center; gap: 0.2rem; white-space: nowrap; }
.group-btns { display: flex; gap: 0.3rem; flex-shrink: 0; }
.group-manage-short { display: none; }
.group-select-btn { min-width: 32px; padding-inline: .35rem; font-size: 1rem; }
.group-select-btn[aria-pressed='true'] { background: #dbeafe; color: #1d4ed8; border-color: #93c5fd; }
.size-chips { display: flex; flex-wrap: wrap; gap: 0.3rem; }
.size-chip { display: inline-flex; align-items: center; gap: 0.2rem; min-width: 0; max-width: 100%; font-size: 0.68rem; font-weight: 600; padding: 0.18rem 0.35rem 0.18rem 0.55rem; border-radius: 9px; border: 1px solid transparent; }
:is(#app, body) .size-chip .chip-label { display:flex; flex-wrap:wrap; align-items:baseline; justify-content:flex-start; gap:3px 5px; min-width:0; min-height:0; height:auto; padding:0; border:0; border-radius:0; background:none; color:inherit; font:inherit; text-align:left; }
.chip-identity { overflow-wrap: anywhere; }
.chip-unknown { font-weight: 700; }
.chip-remove { background: none; border: none; cursor: pointer; font-size: 0.75rem; line-height: 1; padding: 0 0.1rem; opacity: 0.45; font-weight: 700; }
.chip-remove:hover { opacity: 1; }
.chip-alert-out      { background: #fee2e2; color: #dc2626; border-color: #fca5a5; }
.chip-alert-low      { background: #fef3c7; color: #d97706; border-color: #fcd34d; }
.chip-alert-high     { background: #ede9fe; color: #7c3aed; border-color: #c4b5fd; }
.chip-alert-ok       { background: #d1fae5; color: #059669; border-color: #6ee7b7; }
.chip-alert-inactive { background: #f3f4f6; color: #9ca3af; border-color: #e5e7eb; }
.expand-btn  { background: #f0f9ff; color: #0369a1; }
.ungroup-btn { background: #fff7ed; color: #c2410c; }
.sub-item { margin-left: 0.5rem; border-left: 2px solid #e5e7eb; }

/* ── Brand ─────────────────────────────────────────────────────── */
.item-brand { font-weight: 600; color: #374151; }

.item-card {
  min-width: 0;
  background: white;
  border-radius: 7px;
  padding: 0.45rem 0.6rem;
  border: 1px solid #e5e7eb;
}
.item-card.alert-out    { border-left: 3px solid #ef4444; }
.item-card.alert-low    { border-left: 3px solid #f59e0b; }
.item-card.alert-high   { border-left: 3px solid #8b5cf6; }
.item-card.alert-ok     { border-left: 3px solid #10b981; }
.item-card.alert-inactive { border-left: 3px solid #9ca3af; opacity: 0.7; }

/* Main row: thumb + info side by side */
.item-row-main { display: flex; align-items: center; gap: 0.5rem; }

/* Thumbnail */
.item-thumb-wrap {
  flex-shrink: 0;
  width: 38px;
  height: 38px;
  border-radius: 5px;
  overflow: hidden;
  border: 1px solid #e5e7eb;
  background: #f9fafb;
  display: flex;
  align-items: center;
  justify-content: center;
}
.item-thumb-wrap.thumb-clickable { cursor: zoom-in; }
.item-thumb-wrap.thumb-clickable:hover { border-color: #3b82f6; }
.item-thumb { width: 100%; height: 100%; object-fit: cover; display: block; }
.item-thumb-placeholder { color: #d1d5db; }

/* Info column */
.item-info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.15rem; }

/* Row 1: Name + Color */
.item-name-row { display: flex; align-items: center; justify-content: space-between; gap: 0.4rem; min-width: 0; }
.item-name { font-weight: 600; font-size: 0.82rem; color: #111827; flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.item-color-tag { font-size: 0.65rem; font-weight: 500; color: #6b7280; background: #f3f4f6; border-radius: 3px; padding: 0.1rem 0.35rem; white-space: nowrap; flex-shrink: 0; }

/* Row 2: barcode · category · price */
.item-sub { font-size: 0.68rem; color: #9ca3af; display: flex; align-items: center; flex-wrap: wrap; gap: 0; line-height: 1.3; }
.item-barcode-row { display: flex; align-items: center; gap: 0.25rem; margin-top: 0.1rem; }
.item-barcode { font-family: monospace; letter-spacing: 0.03em; font-size: 0.67rem; color: #9ca3af; }
.item-sub-sep { margin: 0 0.15rem; color: #d1d5db; }
.item-price { color: #059669; font-weight: 600; }

/* Row 3: stock + location + badge + actions */
.item-bottom-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.4rem; margin-top: 0.1rem; }
.item-left-info { display: flex; align-items: center; gap: 0.3rem; flex-wrap: wrap; }
.stock-number { font-size: 0.72rem; font-weight: 700; }
.stock-out      { color: #dc2626; }
.stock-low      { color: #d97706; }
.stock-high     { color: #7c3aed; }
.stock-ok       { color: #059669; }
.stock-inactive { color: #6b7280; }
.item-size-inline { font-size: 0.65rem; font-weight: 600; color: #374151; background: #f3f4f6; border-radius: 3px; padding: 0.05rem 0.3rem; }
.item-location-inline { font-size: 0.65rem; color: #9ca3af; }

/* Alert badge */
.alert-badge { font-size: 0.6rem; font-weight: 600; padding: 0.1rem 0.35rem; border-radius: 3px; white-space: nowrap; }
.badge-out      { background: #fee2e2; color: #dc2626; }
.badge-low      { background: #fef3c7; color: #d97706; }
.badge-high     { background: #ede9fe; color: #7c3aed; }
.badge-ok       { background: #d1fae5; color: #059669; }
.badge-inactive { background: #f3f4f6; color: #6b7280; }

/* Action buttons */
.item-actions { display: flex; flex-direction: row; flex-wrap: nowrap; gap: 0.3rem; flex-shrink: 0; }
.action-btn { padding: 0.25rem 0.5rem; border-radius: 4px; font-size: 0.7rem; cursor: pointer; border: none; font-weight: 600; white-space: nowrap; }
.move-btn  { background: #dbeafe; color: #1d4ed8; }
.edit-btn  { background: #f3f4f6; color: #374151; }

/* ── Selection mode ──────────────────────────────────────────────────────────── */
.btn-warning { background: #fef3c7; color: #92400e; border: 1px solid #fcd34d; }
.card-selected { outline: 2px solid #3b82f6; outline-offset: -2px; }
.card-check { padding:0; border:0; background:none; cursor:pointer; position: absolute; top: 0.35rem; left: 0.35rem; z-index: 2; }
.item-card { position: relative; }
.check-box {
  width: 20px; height: 20px; border-radius: 4px; border: 2px solid #d1d5db;
  background: white; display: flex; align-items: center; justify-content: center;
  cursor: pointer; transition: all 0.15s;
}
.check-box.checked { background: #3b82f6; border-color: #3b82f6; color: white; }

/* ── Selection floating bar ─────────────────────────────────────────────────── */
.selection-bar {
  position: fixed; bottom: 1.5rem; left: 50%; transform: translateX(-50%);
  background: #1e293b; color: white; border-radius: 12px;
  padding: 0.65rem 1rem; display: flex; align-items: center; gap: 0.75rem;
  box-shadow: 0 4px 20px rgba(0,0,0,0.3); z-index: 1000;
  max-width: calc(100vw - 2rem);
}
.sel-summary { display:flex; flex-direction:column; gap:3px; min-width:0; }
.sel-stock-summary { font-size:.75rem; color:#cbd5e1; }
.sel-outside-view { font-size:.75rem; color:#fcd34d; }
.sel-count { font-size: 0.82rem; font-weight: 600; white-space: nowrap; flex-shrink: 0; }
.sel-actions { display: flex; gap: 0.4rem; flex-wrap: wrap; }
.sel-btn { padding: 0.38rem 0.75rem; border-radius: 6px; border: none; cursor: pointer; font-size: 0.78rem; font-weight: 600; background: rgba(255,255,255,0.15); color: white; white-space: nowrap; }
.sel-btn:hover { background: rgba(255,255,255,0.25); }
.sel-btn-primary { background: #3b82f6; }
.sel-btn-primary:hover { background: #2563eb; }
.sel-btn-transfer { background: #7c3aed; }
.sel-btn-transfer:hover { background: #6d28d9; }
.sel-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.sel-label-short { display: none; }
.sel-bar-enter-active { transition: all 0.25s ease; }
.sel-bar-leave-active { pointer-events: none; }
.sel-bar-enter-from, .sel-bar-leave-to { opacity: 0; transform: translateX(-50%) translateY(1rem); }
@media (max-width: 500px) {
  .selection-bar {
    left: 0.75rem; right: 0.75rem; bottom: 0.75rem;
    transform: none; max-width: none;
    flex-wrap: wrap; gap: 0.4rem;
  }
  .sel-bar-enter-from, .sel-bar-leave-to { opacity: 0; transform: translateY(1rem); }
  .sel-actions { gap: 0.35rem; }
  .sel-btn { padding: 0.35rem 0.55rem; font-size: 0.72rem; }
  .sel-label-full { display: none; }
  .sel-label-short { display: inline; }
}

/* ── Group modal ─────────────────────────────────────────────────────────────── */
.gmodal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.5); z-index: 2000; display: flex; align-items: center; justify-content: center; padding: 1rem; }
.gmodal { background: white; border-radius: 12px; padding: 1.5rem; width: 100%; max-width: 400px; }
.gmodal-title { font-size: 1.05rem; font-weight: 700; color: #111827; margin: 0 0 0.4rem; }
.gmodal-sub { font-size: 0.82rem; color: #6b7280; margin: 0 0 1rem; }
.gmodal-input { width: 100%; padding: 0.6rem 0.75rem; border: 1px solid #d1d5db; border-radius: 8px; font-size: 0.95rem; outline: none; box-sizing: border-box; margin-bottom: 0.5rem; }
.gmodal-input:focus { border-color: #3b82f6; }
.gmodal-hint { font-size: 0.75rem; color: #9ca3af; margin: 0 0 1.25rem; }
.gmodal-hint strong { color: #374151; }
.gmodal-search-label { display: block; font-size: .78rem; font-weight: 650; color: #374151; margin: .35rem 0; }
.gmodal-footer { display: flex; justify-content: flex-end; gap: 0.75rem; }
.gmodal-footer .sel-btn { background: #f3f4f6; color: #374151; }
.gmodal-footer .sel-btn-primary { background: #3b82f6; color: white; }

/* ── Misc ────────────────────────────────────────────────────────────────────── */
.toast { position: fixed; bottom: 1.5rem; left: 50%; transform: translateX(-50%); padding: 0.75rem 1.5rem; border-radius: 8px; font-size: 0.9rem; font-weight: 500; z-index: 9999; max-width: calc(100vw - 2rem); text-align: center; }
.toast-info { background: #1d4ed8; color: white; }
.toast-success { background: #065f46; color: white; }
.toast-error   { background: #7f1d1d; color: white; }
.toast-warning { background: #78350f; color: white; }

/* ── Already-grouped badge in selection mode ─────────────────────────────────── */
.check-grouped { border-color: #9ca3af; background: #f3f4f6; }
.check-grouped.checked { background: #9ca3af; border-color: #9ca3af; }
.in-group-badge {
  font-size: 0.55rem; font-weight: 700; letter-spacing: 0.04em;
  background: #e0e7ff; color: #4338ca;
  border-radius: 3px; padding: 0.1rem 0.3rem;
  margin-top: 0.15rem; text-transform: uppercase;
  white-space: nowrap;
}
.gmodal-warn {
  display: flex; align-items: flex-start; gap: 0.4rem;
  background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px;
  padding: 0.5rem 0.75rem; font-size: 0.8rem; color: #92400e; margin-bottom: 0.5rem;
}
.gmodal-error {
  display: flex; align-items: flex-start; gap: 0.4rem;
  background: #fef2f2; border: 1px solid #fecaca; border-radius: 6px;
  padding: 0.5rem 0.75rem; font-size: 0.8rem; color: #991b1b; margin-bottom: 0.5rem;
}

.chip-check { margin-left: 0.2rem; font-size: 0.7rem; }

/* ── Drag-to-select ──────────────────────────────────────────────────────────── */
.items-container.drag-selecting { user-select: none; }
.items-container.drag-selecting .item-card { cursor: crosshair; }
.items-container.drag-selecting .item-card .item-actions { pointer-events: none; opacity: 0.4; }

/* ── Card expand ─────────────────────────────────────────────────────────────── */
.item-extra {
  margin-top: 0.4rem;
  padding-top: 0.35rem;
  border-top: 1px dashed #e5e7eb;
  display: flex;
  flex-direction: column;
  gap: 0.18rem;
}
.item-grade-action { align-self: flex-start; }
.view-list .item-extra { margin-top: 0.25rem; padding: 0.25rem 0 0.1rem; }
.item-extra-row { display: flex; align-items: baseline; gap: 0.5rem; font-size: 0.68rem; }
.item-extra-label { color: #9ca3af; min-width: 52px; flex-shrink: 0; }
.item-extra-val { color: #374151; font-weight: 500; }
.item-extra-val.mono { font-family: monospace; letter-spacing: 0.03em; }
.item-extra-desc { color: #6b7280; font-weight: 400; white-space: pre-wrap; word-break: break-word; }

/* ── Chip remove confirm popover ──────────────────────────────────────────────── */
.chip-remove-wrap { position: relative; display: inline-flex; align-items: center; }
.chip-remove-confirm {
  position: absolute;
  bottom: calc(100% + 5px);
  right: 0;
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: 7px;
  padding: 0.3rem 0.45rem;
  box-shadow: 0 4px 14px rgba(0,0,0,0.13);
  z-index: 100;
  display: flex;
  align-items: center;
  gap: 0.3rem;
  white-space: nowrap;
}
.chip-remove-confirm span { font-size: 0.65rem; color: #374151; }
.chip-remove-confirm button { font-size: 0.65rem; padding: 0.15rem 0.4rem; border-radius: 4px; border: none; cursor: pointer; font-weight: 600; }
.chip-remove-confirm button:first-of-type { background: #ef4444; color: white; }
.chip-remove-confirm button:first-of-type:hover { background: #dc2626; }
.chip-remove-confirm button:last-of-type { background: #f3f4f6; color: #6b7280; }
.chip-remove-confirm button:last-of-type:hover { background: #e5e7eb; }

.grade-connections { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; overflow:visible; z-index:1; }
.grade-connections path { fill:none; stroke:#818cf8; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
.card-grade-label { display:flex; align-items:center; gap:.25rem; font-size:.64rem; line-height:1.2; color:#4f46e5; padding:.2rem .35rem; background:#eef2ff; border-radius:4px; width:fit-content; margin-bottom:.3rem; }
.item-card:has(.card-check) .card-grade-label { margin-left:2rem; }
.view-grid .card-grade-label { margin:.35rem .5rem; }
.view-list .card-grade-label { margin-bottom:.1rem; }
.sel-btn-delete { background:#dc2626; } .sel-btn-delete:hover { background:#b91c1c; }
.items-container:has(.grade-connections) { gap:.6rem; }

/* Only the photo-square view becomes denser; compact, list and desktop retain their sizing. */
.dense-action-icon, .grade-label-short, .list-action-icon { display:none; }
@media (max-width:600px) {
  .chip-remove-confirm { position:fixed; bottom:12px; bottom:calc(12px + env(safe-area-inset-bottom, 0px)); left:12px; right:12px; z-index:1001; justify-content:center; flex-wrap:wrap; white-space:normal; padding:10px; }
  .view-list .list-left { gap:5px; }
  .view-list .list-name { flex:1; min-width:0; }
  .view-list :is(.list-sep,.list-attr,.list-brand-tag,.list-price,.list-barcode,.list-actions .action-label) { display:none; }
  .view-list .list-actions { margin-left:6px; gap:4px; }
  .view-list .list-action-icon { display:block; width:14px; height:14px; }
  :is(#app,body) .view-list .list-btn { width:28px; height:28px; min-height:28px; padding:3px!important; gap:0; border-radius:6px; }
  .view-grid { grid-template-columns:repeat(2,minmax(0,1fr)); }
  .view-grid.grid-zoom-1 { grid-template-columns:repeat(3,minmax(0,1fr)); }
  .view-grid.grid-zoom-0 { grid-template-columns:repeat(4,minmax(0,1fr)); }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) { padding-inline:10px; gap:6px; align-items:start; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-card { border-radius:8px; border-left-width:2px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-grid-image { height:clamp(68px,22vw,110px); background:#f8fafc; }
  .view-grid.grid-zoom-0 .item-grid-image { height:clamp(50px,15vw,78px); }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-grid-img { object-fit:contain; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-row-main { padding:5px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-info { gap:3px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-name { display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:2; line-clamp:2; font-size:.72rem; line-height:1.2; height:2.4em; flex:none; width:100%; overflow:hidden; }
  .view-grid.grid-zoom-0 .item-name { font-size:.6875rem; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-color-tag { padding:0; max-width:100%; background:none; font-size:.625rem; line-height:1.2; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-name-row { gap:2px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) :is(.item-barcode-row,.item-sub,.item-location-inline,.alert-badge) { display:none; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-bottom-row { margin:0; gap:4px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-left-info { width:100%; justify-content:space-between; gap:3px; min-width:0; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .stock-number { display:block; font-size:.625rem; min-width:0; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-size-inline { font-size:.625rem; padding:1px 3px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; max-width:100%; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .action-label { display:none; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .dense-action-icon { display:block; }
  :is(#app,body) .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-actions > .action-btn { flex:1 1 0; min-height:28px; height:28px; padding:3px; border-radius:6px; gap:0; }
  :is(#app,body) .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-actions > .action-btn svg { width:14px; height:14px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .card-grade-label { position:absolute; top:3px; right:3px; z-index:2; margin:0; padding:2px 3px; font-size:.6rem; pointer-events:none; gap:2px; background:#eef2fff0; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .grade-label-full { display:none; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .grade-label-short { display:inline; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .card-check { top:3px; left:3px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-extra { padding:5px; overflow-wrap:anywhere; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .item-extra-row { flex-wrap:wrap; gap:2px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-card { border-radius:8px; border-left-width:2px; gap:5px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-thumb-wrap { height:clamp(68px,22vw,110px); }
  .view-grid.grid-zoom-0 .group-thumb-wrap { height:clamp(50px,15vw,78px); }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-title-area { padding:0 4px; gap:3px 5px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-name { font-size:.6875rem; line-height:1.2; display:-webkit-box; -webkit-box-orient:vertical; -webkit-line-clamp:3; overflow:hidden; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) :is(.group-stock-balances,.group-total-stock,.group-context-note) { font-size:.6rem; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-barcode { display:none; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-card > .size-chips { padding:0 3px; gap:3px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .size-chip { width:100%; padding:2px 3px; gap:1px; font-size:.6rem; border-radius:5px; }
  :is(#app,body) .view-grid:is(.grid-zoom-0,.grid-zoom-1) .chip-label { flex:1; gap:1px 3px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .chip-remove-wrap { align-self:flex-start; }
  :is(#app,body) .view-grid:is(.grid-zoom-0,.grid-zoom-1) .chip-remove { width:16px; min-height:22px; height:22px; padding:0; font-size:.8rem; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-btns { padding:0 3px 4px; gap:3px; }
  :is(#app,body) .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-btns > button { flex:1 1 0; min-width:0; width:auto; min-height:28px; height:28px; padding:2px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-manage-full { display:none; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-manage-short { display:inline; font-size:1rem; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-card > .group-exp-section { margin:0 3px 4px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .group-exp-row { padding:3px; gap:3px; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .exp-left { flex-basis:100%; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) :is(.exp-size,.exp-color,.exp-price) { white-space:normal; overflow-wrap:anywhere; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) :is(.exp-stock-val,.exp-size,.exp-color,.exp-price,.stock-unknown) { font-size:.6rem; }
  .view-grid:is(.grid-zoom-0,.grid-zoom-1) .exp-actions { width:100%; }
  :is(#app,body) .view-grid:is(.grid-zoom-0,.grid-zoom-1) .exp-actions > button { flex:1 1 0; min-width:0; width:auto; min-height:28px; height:28px; padding:2px; }
}
</style>
