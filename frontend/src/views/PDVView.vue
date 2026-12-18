<template>
  <div class="pdv-root" v-pdv-action-keyboard>

    <!-- PDV Header -->
    <ModuleHeader :title="pdv.mode === 'sale' ? 'PDV' : uiText(pdv.mode === 'quote' ? 'Orçamento' : 'Pedido')">
      <button
        :disabled="pdv.loading || pdv.checkoutUncertain"
        class="pdv-rate-btn erp-button erp-button--secondary erp-button--sm"
        @click="openRateModal"
        :title="canEditRates ? uiText(`Editar taxas de câmbio`) : uiText(`Taxas de câmbio`)"
      >
        <span class="pdv-rate-pill"><span class="pdv-rate-label-full">🇺🇸 U$→G$</span><span class="pdv-rate-label-short">🇺🇸→🇵🇾</span> {{ uiNumber(rateUsd, 0) }}</span>
        <span class="pdv-rate-pill"><span class="pdv-rate-label-full">🇧🇷 U$→R$</span><span class="pdv-rate-label-short">🇺🇸→🇧🇷</span> {{ uiNumber(currencyStore.exchangeRates["R$"], 2) }}</span>
        <svg
          v-if="canEditRates"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          width="13"
          height="13"
          class="pdv-rate-edit-icon"
        >
          <path
            stroke-linecap="round"
            stroke-linejoin="round"
            stroke-width="2"
            d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
          />
        </svg>
      </button>
    </ModuleHeader>
    <slot name="workspaces" />
    <div v-if="pdv.pendingOrder" class="pdv-order-recovery" role="alert">
      {{ uiText('A confirmação do pedido está pendente. Confira a mesma solicitação antes de editar.') }}
      <button class="erp-button erp-button--secondary erp-button--sm" :disabled="pdv.loading || auth.workingLocally" @click="submitOrder()">{{ uiText('Conferir solicitação') }}</button>
    </div>
    <div v-if="pdv.checkoutUncertain && pdv.pendingSale" class="pdv-order-recovery" role="alert">
      {{ uiText('A venda ainda não foi confirmada neste aparelho. Recupere a mesma solicitação sem duplicar.') }}
      <button class="erp-button erp-button--secondary erp-button--sm" :disabled="pdv.loading || auth.workingLocally" @click="retrySale">{{ uiText('Conferir venda') }}</button>
    </div>
    <div v-if="pdv.localReview && !auth.workingLocally" class="pdv-order-recovery" role="status">
      <span>{{ uiText(checkingStock ? 'Conferindo estoque…' : 'Confira os preços e os saldos do rascunho antes de finalizar.') }}</span>
      <button class="erp-button erp-button--secondary erp-button--sm" :disabled="checkingStock || !ratesReady" @click="reviewLocalDraft">{{ uiText('Conferi os valores') }}</button>
    </div>
    <div v-if="!ratesReady" class="pdv-rates-status" role="status">
      {{ uiText(currencyStore.error ? 'Erro ao carregar taxas de câmbio' : currencyStore.currentRates ? 'Câmbio incompleto. Confira as taxas.' : 'Carregando taxas…') }}
      <button v-if="currencyStore.error" class="erp-button erp-button--sm" @click="currencyStore.loadCurrentRates()">{{ uiText('Tentar novamente') }}</button>
    </div>

    <!-- Mobile tab bar -->
    <div class="pdv-tab-bar mobile-only">
      <button class="erp-control" :class="['pdv-tab', { active: mobileTab === 'products' }]" @click="mobileTab = 'products'">
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="18" height="18"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
        {{ $tr("Produtos") }}
      </button>
      <button class="erp-control" :class="['pdv-tab', { active: mobileTab === 'cart' }]" @click="mobileTab = 'cart'">
        <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="18" height="18"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/></svg>
        {{ $tr("Carrinho") }}
        <span v-if="pdv.cartCount > 0" class="pdv-tab-badge">{{ pdv.cartCount }}</span>
      </button>
    </div>

    <!-- Main layout -->
    <div class="pdv-layout">
      <fieldset class="pdv-checkout-lock" :disabled="pdv.loading || !!pdv.pendingOrder || pdv.checkoutUncertain">

      <!-- LEFT: Product search panel -->
      <div class="pdv-panel-products" :class="{ 'mobile-hidden': mobileTab !== 'products' }">
        <div class="pdv-search-bar">
          <div class="pdv-search-input-wrap">
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" class="pdv-search-icon"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"/></svg>
            <input ref="searchInput" v-model="searchQuery" type="text"
              :placeholder='$tr("Buscar produto, SKU ou código de barras… (F2)")'
              class="pdv-search-input" @keydown.enter="onSearchEnter" @input="onSearchInput" />
            <button v-if="searchQuery" class="pdv-search-clear erp-button erp-button--ghost erp-button--icon" @click="clearSearch" :aria-label="uiText('Limpar busca')">×</button>
          </div>
          <button type="button" class="pdv-quick-avulso erp-button erp-button--secondary erp-button--icon" @click="openAvulso()" :title="uiText('Adicionar item avulso')" :aria-label="uiText('Adicionar item avulso')">+</button>
          <button class="pdv-scan-btn erp-button erp-button--primary erp-button--icon" @click="showScanner = true" :title='$tr("Escanear código")' :aria-label='$tr("Escanear código com a câmera")'>
            <svg fill="none" viewBox="0 0 24 24" stroke="currentColor" width="20" height="20"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7h4l2-3h6l2 3h4v13H3V7zm13 6a4 4 0 11-8 0 4 4 0 018 0z"/></svg>
          </button>
        </div>

        <p v-if="!scannedProduct && !searchQuery.trim() && !loadingSearch && !searchError" class="pdv-results-label">{{ uiText('Produtos recentes') }}</p>
        <p v-if="scannedProduct" class="pdv-results-label">{{ cartText('scanContext') }}</p>
        <ErpLoadingState v-if="loadingSearch && !visibleProducts.length" class="pdv-search-loading" :label="uiText('Carregando produtos…')" :rows="2" />
        <p v-if="loadingSearch && visibleProducts.length" class="pdv-search-loading" role="status">{{ uiText('Carregando produtos…') }}</p>
        <div v-if="visibleProducts.length" class="pdv-results" :aria-busy="loadingSearch">
          <div v-for="item in visibleProducts" :key="item.id" class="pdv-result-row" :class="{ 'is-unavailable': !canAddProduct(item) }" @click="addToCart(item)">
            <div class="pdv-result-thumb">
              <ProductThumbnail v-if="item.image_data || item.has_image" :item="item" :alt="item.name" class="pdv-result-img" />
              <div v-else class="pdv-result-no-img">{{ item.name.charAt(0).toUpperCase() }}</div>
            </div>
            <div class="pdv-result-left">
              <div v-if="scannedProduct" class="pdv-result-relation">{{ cartText(item.id === scannedProduct.id ? 'scanned' : 'related_' + relatedRelations[item.id]) }}</div>
              <div class="pdv-result-name">{{ item.name }}</div>
              <div class="pdv-result-meta">{{ [item.category, item.size, item.color].filter(Boolean).join(' · ') }}</div>
              <div class="pdv-result-sku">{{ item.inventory_code || item.sku_internal }}</div>
            </div>
            <div class="pdv-result-right">
              <div class="pdv-result-stock" :class="productAvailable(item) === null ? 'stock-unknown' : productAvailable(item) !== null && productAvailable(item)! <= 0 ? 'stock-out' : 'stock-ok'">
                {{ cartText('available', { quantity: displayStock(productAvailable(item)) }) }} {{ $tr("un") }}
                <span v-if="item.catalog_cached"> · {{ uiText(auth.workingLocally ? 'Rascunho · confira o estoque ao reconectar' : 'Consulta local · conferir saldo online') }}</span><span v-else-if="productAvailable(item) === null"> · {{ inventoryText('Revisar estoque') }}</span>
                <SavedStockHint :item="item" />
              </div>
              <label class="pdv-stock-location" @click.stop>
                {{ cartText('location') }}
                <ErpSelect compact :label="(cartText('location'))" :value="productLocation(item)" @change="selectedLocations[item.id] = $event as StockLocation">
                  <option value="loja">{{ cartText('loja') }}: {{ displayStock(availableStock(item, 'loja')) }}</option>
                  <option value="deposito">{{ cartText('deposito') }}: {{ displayStock(availableStock(item, 'deposito')) }}</option>
                </ErpSelect>
              </label>
              <span v-if="(item.reserved_loja || 0) + (item.reserved_deposito || 0) > 0" class="pdv-result-meta">{{ uiText('Reservado em pedidos') }}: {{ (item.reserved_loja || 0) + (item.reserved_deposito || 0) }}</span>
              <div class="pdv-result-price">
                <span class="pdv-price-orig">{{ currencyLabel(item.sale_currency) }} {{ fmtNum(catalogPrice(item.sale_price)) }}</span>
                <span v-for="price in productEquivalents(catalogPrice(item.sale_price), item.sale_currency)" :key="price.currency" class="pdv-price-gs">≈ {{ currencyLabel(price.currency) }} {{ fmtNum(price.amount) }}</span>
              </div>
              <button class="pdv-result-add erp-button erp-button--primary erp-button--icon" :disabled="item.catalog_cached && !auth.workingLocally ? barcodePending || pdv.loading : !canAddProduct(item)">{{ item.catalog_cached && !auth.workingLocally ? '↻' : '+' }}</button>
            </div>
          </div>
          <div v-if="scannedProduct" class="pdv-related-footer">
            <p v-if="loadingRelated" role="status">{{ cartText('loadingRelated') }}</p>
            <p v-else-if="relatedError" role="status">{{ cartText('relatedFailed') }}</p>
            <button v-if="relatedError || relatedCursor" type="button" class="erp-button erp-button--secondary erp-button--sm" :disabled="loadingRelated" @click="loadRelatedProducts">{{ cartText(relatedError ? 'retryRelated' : 'moreRelated') }}</button>
          </div>
          <div v-if="!scannedProduct && searchQuery && !loadingSearch && !searchError" class="pdv-result-avulso" @click="openAvulso()">
            <span>⚠</span> {{ $tr("Produto não encontrado? Adicionar manualmente") }}
          </div>
        </div>

        <p v-else-if="auth.workingLocally && !loadingSearch" class="pdv-search-hint">{{ uiText('Sem resultados na cópia local. Confira os filtros ou reconecte.') }}</p>
        <div v-else-if="!searchQuery && !loadingSearch && !searchError" class="pdv-search-hint">
          <div class="pdv-search-hint-icon">🔍</div>
          <p>{{ $tr("Digite o nome, SKU ou escaneie o código de barras para adicionar produtos") }}</p>
          <p class="pdv-shortcut-hint">{{ $tr("Atalho:") }} <kbd>F2</kbd> {{ $tr("busca ·") }} <kbd>F5</kbd> {{ $tr("pagar ·") }} <kbd>Esc</kbd> {{ $tr("voltar") }}</p>
        </div>
        <div v-else-if="loadingSearch"></div>
        <div v-else-if="searchError" class="pdv-search-error" role="alert">{{ cartText('searchFailed') }} <button class="erp-button erp-button--sm" @click="doSearch()">{{ uiText('Tentar novamente') }}</button></div>
        <div v-else class="pdv-no-results">
          <p>{{ $tr("Nenhum produto encontrado para \"") }}{{ searchQuery }}"</p>
          <button class="pdv-btn-avulso erp-button erp-button--primary" @click="openAvulso(searchQuery)">{{ $tr("+ Adicionar como item avulso") }}</button>
        </div>
      </div>

      <!-- RIGHT: Cart + Payment (unified panel) -->
      <div class="pdv-panel-cart" :class="{ 'mobile-hidden': mobileTab !== 'cart' }">

        <!-- Fixed header -->
        <div class="pdv-cart-header">
          <div class="pdv-cart-heading">
            <span class="pdv-cart-title">{{ $tr("Carrinho") }}</span>
            <span class="pdv-cart-count">{{ pdv.cartCount }} {{ $tr("item") }}{{ pdv.cartCount !== 1 ? 's' : '' }}</span>
          </div>
          <ErpSelect v-model="pdv.mode" class="pdv-mode-select" compact :display-label="uiText(pdv.mode === 'quote' ? 'Orçamento' : pdv.mode === 'reserved' ? 'Pedido' : 'Venda no PDV')" :label="uiText('Tipo do atendimento')" :disabled="pdv.checkoutUncertain">
            <option v-if="!pdv.order" value="sale">{{ uiText('Venda no PDV') }}</option>
            <option v-if="pdv.order?.commerce_status !== 'reserved'" value="quote">{{ uiText('Orçamento · sem reserva') }}</option>
            <option value="reserved">{{ uiText('Pedido · reservar peças') }}</option>
          </ErpSelect>
          <button class="pdv-cart-clear erp-button erp-button--danger erp-button--icon" :aria-label="uiText('Limpar carrinho')" :disabled="customerBusy || !pdv.cart.length" @click="confirmClear">🗑</button>
        </div>

        <!-- Scrollable body -->
        <div class="pdv-cart-scroll">

          <!-- Client -->
          <PDVCustomerPicker v-model:customer-id="pdv.clienteId" v-model:customer-name="pdv.clienteNome"
            :required="pdv.mode === 'reserved'"
            :disabled="pdv.loading || pdv.checkoutUncertain || !!pdv.order?.paid_gs" @busy="customerBusy = $event" />

          <div v-if="pdv.mode !== 'sale' || pdv.order" class="pdv-order-mode">
            <small v-if="pdv.mode === 'quote'">{{ uiText('Salve e baixe o orçamento sem pagamento e sem reservar estoque.') }}</small>
            <small v-else-if="pdv.mode === 'reserved'">{{ uiText('As peças serão reservadas ao salvar. Você pode receber um sinal e concluir a venda depois.') }}</small>
            <button v-if="pdv.order" type="button" class="erp-button erp-button--ghost erp-button--sm" @click="showOrderDetails = true">{{ pdv.order.numero_pedido }} · {{ uiText('PDF e detalhes salvos') }}</button>
          </div>

          <p v-if="pdv.checkoutUncertain" role="alert" class="pdv-checkout-error">{{ cartText('uncertain') }}</p>
          <p v-else-if="checkoutError" role="alert" class="pdv-checkout-error">{{ cartErrorText(checkoutError) }}
            <button v-if="pdv.order && !pdv.pendingOrder" type="button" class="erp-button erp-button--secondary erp-button--sm" @click="confirmReloadOrder">{{ uiText('Atualizar pedido') }}</button>
          </p>
          <!-- Cart items -->
          <p v-if="pdv.allowNegativeStock && pdv.cart.length" class="pdv-negative-stock-note" role="status">{{ cartText('negativeStockConfirmed') }}</p>
          <div v-if="pdv.cart.length" class="pdv-cart-items">
            <div v-for="item in pdv.cart" :key="item.id" class="pdv-cart-item" :class="{ 'item-avulso': item.is_avulso }">
              <div class="pdv-ci-thumb">
                <ProductThumbnail v-if="item.image_data || item.has_image" :item="{ id: item.item_id || item.id, image_data: item.image_data, has_image: item.has_image, updated_at: item.updated_at || '' }" :alt="item.item_name" class="pdv-ci-img" />
                <div v-else class="pdv-ci-no-img">{{ item.item_name.charAt(0).toUpperCase() }}</div>
              </div>
              <div class="pdv-ci-body">
                <div class="pdv-ci-info">
                  <div class="pdv-ci-name">
                    <span v-if="item.is_avulso" class="ci-avulso-badge">{{ $tr("avulso") }}</span>
                    {{ item.item_name }}
                  </div>
                  <div v-if="!item.is_avulso" class="pdv-ci-stock">
                    {{ cartText(item.location) }} · {{ cartText('available', { quantity: displayStock(pdv.availableStock(item.item_id!, item.location)) }) }}
                  </div>
                  <div class="pdv-ci-meta">
                    <span v-if="item.item_size || item.item_color">{{ [item.item_size, item.item_color].filter(Boolean).join(' · ') }}</span>
                    <span class="ci-gs-equiv">{{ fmtGs(item.unit_price_gs) }} · U$ {{ fmtNum(item.unit_price_gs / rateUsd) }} · R$ {{ fmtNum(item.unit_price_gs / rateBrl) }}</span>
                  </div>
                </div>
                <div class="pdv-ci-controls">
                  <div class="pdv-qty-stepper">
                    <button class="qty-btn erp-control" :aria-label="uiText('Diminuir quantidade')" @click="changeQuantity(item, item.quantity - 1)" :disabled="item.quantity <= 1">−</button>
                    <input type="number" :value="quantityDrafts[item.id] ?? item.quantity" :min="item.is_avulso ? 0.001 : 1" :step="item.is_avulso ? 0.001 : 1" class="qty-input" :aria-label="uiText('Quantidade')" inputmode="numeric" @focus="($event.target as HTMLInputElement).select()"
                      :aria-invalid="!!quantityErrors[item.id]"
                      @input="quantityDrafts[item.id] = ($event.target as HTMLInputElement).value"
                      @change="changeQuantity(item, Number(($event.target as HTMLInputElement).value))" />
                    <button class="qty-btn erp-control" :aria-label="uiText('Aumentar quantidade')" @click="changeQuantity(item, item.quantity + 1)" :disabled="!canIncrease(item)">+</button>
                  </div>
                  <div class="pdv-ci-price-wrap">
                    <ErpSelect compact class="pdv-ci-currency" :value="item.sale_currency === 'GS' ? 'PYG' : item.sale_currency" :aria-label="uiText('Moeda do item')" @change="changeItemCurrency(item, $event)">
                      <option v-for="currency in itemCurrencies" :key="currency" :value="currency">{{ currencyLabel(currency) }}</option>
                    </ErpSelect>
                    <DecimalInput :model-value="item.original_price" class="pdv-ci-price" :aria-label="uiText('Preço unitário')" :aria-invalid="!!priceErrors[item.id]"
                      @update:model-value="changeItemPrice(item, $event)" />
                  </div>
                  <button class="pdv-ci-remove erp-button erp-button--danger erp-button--icon" :aria-label="uiText('Remover item')" @click="removeCartItem(item.id)">×</button>
                </div>
                <div class="pdv-ci-line-summary">
                  <span v-if="quantityErrors[item.id]" class="pdv-quantity-error" role="alert">{{ cartErrorText(quantityErrors[item.id]) }}</span>
                  <span v-if="priceErrors[item.id]" class="pdv-quantity-error" role="alert">{{ uiText('Informe um preço válido.') }}</span>
                  <span class="pdv-ci-total" aria-live="polite">{{ fmtGs(lineMoneyCents(item.quantity, item.unit_price_gs, item.discount_gs) / 100) }}</span>
                </div>
              </div>
            </div>
          </div>
          <div v-else class="pdv-cart-empty">
            <div class="pdv-cart-empty-icon">🛒</div>
            <p>{{ $tr("Carrinho vazio") }}</p>
          </div>

          <!-- Totals -->
          <div class="pdv-totals" v-if="pdv.cart.length">
            <div class="pdv-total-row"><span>{{ $tr("Subtotal") }}</span><span>{{ saleUsd(pdv.subtotal, rateUsd) }}</span></div>
            <div v-if="pdv.discountGs > 0" class="pdv-total-row pdv-discount-row">
              <span>{{ $tr("Desconto") }}</span><span>-{{ saleUsd(pdv.discountGs, rateUsd) }}</span>
            </div>
            <div class="pdv-total-row pdv-grand-total">
              <span>{{ $tr("TOTAL") }}</span><span>{{ saleUsd(pdv.total, rateUsd) }}</span>
            </div>
            <div class="pdv-total-usd">≈ {{ fmtGs(pdv.total) }} · R$ {{ fmtNum(pdv.total / rateBrl) }}</div>
          </div>

          <!-- ── Payment section ── -->
          <div class="pdv-payment-section" v-if="pdv.cart.length">

            <div class="pdv-payment-divider">{{ $tr("💳 Pagamento") }}</div>
            <div v-if="pdv.order?.paid_gs" class="pdv-order-paid">
              <strong>{{ uiText('Já recebido no pedido') }}: {{ saleUsd(pdv.order.paid_gs, rateUsd) }}</strong>
              <details><summary>{{ uiText('Pagamentos registrados') }}</summary><p v-for="payment in pdv.order.payments" :key="payment.id">{{ methodLabel(payment.method) }} · {{ paymentSymbol(payment.currency) }} {{ fmtNum(payment.amount_original) }}<small v-if="payment.reversed_at"> · {{ uiText('Estornado') }}</small><small v-else-if="payment.refunded_original"> · {{ uiText('Devolvido ao cliente') }}: {{ fmtNum(payment.refunded_original) }}</small></p></details>
            </div>

            <!-- Payments added -->
            <div class="pay-entries-inline">
              <div v-for="p in localPayments" :key="p.id" class="pay-entry">
                <div class="pay-entry-method">
                  <span class="pay-method-badge" :class="`method-${p.method}`">{{ methodLabel(p.method) }}</span>
                  <span v-if="p.reference" class="pay-entry-ref">{{ p.reference }}</span>
                </div>
                <div class="pay-entry-amounts">
                  <span class="pay-gs-amount">{{ paymentSymbol(p.currency) }} {{ fmtNum(p.amount_original) }}</span>
                  <span v-if="p.card_fee_gs" class="pay-orig-amount">{{ uiText('Acréscimo cartão') }}: {{ fmtGs(p.card_fee_gs) }} · {{ uiText('Aplicado à venda') }}: {{ fmtGs(p.amount_gs) }}</span>
                  <span v-else-if="isCardPayment(p.method)" class="pay-orig-amount">{{ uiText('Sem acréscimo de cartão') }}</span>
                  <span v-if="p.currency !== 'GS'" class="pay-orig-amount">≈ {{ fmtGs(p.amount_gs) }}</span>
                </div>
                <button class="pay-entry-remove erp-button erp-button--danger erp-button--icon" @click="removePayment(p.id)" :aria-label="uiText('Remover pagamento')">×</button>
              </div>
              <div v-if="!localPayments.length" class="pay-empty">{{ $tr("Nenhum pagamento adicionado") }}</div>
            </div>

            <!-- Add payment form -->
            <div class="pay-add-section">
              <div class="pay-add-row">
                <ErpSelect v-model="newMethod" class="pay-select" :aria-label="uiText('Método de pagamento')">
                  <option v-for="m in PAYMENT_METHODS" :key="m.value" :value="m.value">{{ m.label }}</option>
                </ErpSelect>
              </div>
              <div class="pay-add-row">
                <div class="pay-input-wrap">
                  <span class="pay-currency-prefix">{{ currencySymbol }}</span>
                  <DecimalInput v-model="newAmount" ref="amountInput" :aria-label="cardSelected ? uiText('Valor na máquina (G$)') : uiText('Valor em {0}', {0: currencySymbol})"
                    @update:model-value="totalIntent = null"
                    class="pay-amount-input" @keydown.enter="addPayment" />
                </div>
                <button class="pay-btn-total erp-button erp-button--secondary erp-button--sm" style="--button-bg: #f5f3ff; --button-fg: #6d28d9; --button-border: #ddd6fe; --button-hover: #ede9fe" :disabled="!recoverableRate" @click="fillTotal" :title='$tr("Preencher valor restante")'>{{ $tr("Total") }}</button>
                <input v-if="showReference" v-model="newReference" type="text" class="pay-ref-input" :placeholder="referencePlaceholder" />
                <button class="pay-btn-add erp-button erp-button--primary erp-button--sm" @click="addPayment" :disabled="!canAddPayment">{{ $tr("+ Add") }}</button>
              </div>
              <label v-if="cardSelected" class="pay-card-fee-choice">
                <input v-model="cardFeeEnabled" type="checkbox" />
                <span>{{ uiText('Repassar taxa de 6% do cartão') }}</span>
              </label>
              <div v-if="cardSelected" class="pay-card-preview" role="status">
                <strong>{{ uiText('Valor na máquina') }}: G$ {{ fmtNum(cardPreview.gross) }}</strong>
                <span>{{ uiText('Aplicado à venda') }}: G$ {{ fmtNum(cardPreview.net) }} · {{ uiText('Acréscimo cartão') }}: G$ {{ fmtNum(cardPreview.fee) }}</span>
                <span>{{ uiText('Câmbio cartão') }}: {{ fmtNum(cardFeeEnabled ? rateUsd / 0.94 : rateUsd) }} G$ / U$</span>
                <small>{{ uiText(cardFeeEnabled ? 'Operação 6%: valor ÷ 0,94. Acréscimo somente na parte paga no cartão.' : 'Sem acréscimo de cartão') }}</small>
              </div>
              <div v-if="newCurrency !== 'GS'" class="pay-rate-row">
                <span>{{ $tr("Taxa:") }}</span>
                <DecimalInput v-model="newRate" class="pay-rate-input" :aria-label="uiText('Câmbio para G$')" @update:model-value="totalIntent = null; rateRestored = false" @blur="restorePaymentRate" />
                <span>G$ / {{ currencySymbol }}</span>
                <span class="pay-converted" aria-live="polite">= {{ fmtGs(Number(newAmount) * Number(newRate)) }}</span>
              </div>
            </div>
            <p v-if="!validRate" class="pay-validation" role="alert">{{ uiText('Informe um câmbio válido para este pagamento.') }}</p>
            <p v-if="rateRestored" class="pay-rate-restored" role="status">{{ uiText('Câmbio restaurado para a cotação do sistema') }}: {{ fmtNum(Number(newRate)) }} G$ / {{ currencySymbol }}</p>
            <p v-if="newMethod === 'fiado' && !pdv.clienteId" class="pay-validation" role="status">{{ uiText('Selecione o cliente para lançar fiado.') }}</p>
            <p v-if="invalidNoncashChange" class="pay-validation" role="alert">{{ uiText('O valor acima do total precisa estar em dinheiro para gerar troco. Confira os pagamentos.') }}</p>

            <div v-if="cardFees" class="pay-card-summary" role="status">
              <span>{{ uiText('Acréscimo cartão') }}: {{ saleUsd(cardFees, rateUsd) }}</span>
              <strong>{{ uiText('Total a cobrar') }}: {{ saleUsd(pdv.total + cardFees, rateUsd) }}</strong>
            </div>
            <!-- Discount -->
            <div class="pay-discount-row">
              <button type="button" class="pay-discount-label erp-button erp-button--secondary erp-button--sm" :disabled="!canCoverShortfall" :title="uiText('Usar o valor faltante como desconto')" @click="coverShortfallWithDiscount">{{ $tr("Desconto") }}</button>
              <div class="pay-discount-input-wrap">
                <ErpSelect compact class="pay-discount-currency" :value="pdv.discountCurrency" :label="cartText('discountCurrency')" :disabled="pdv.loading || pdv.checkoutUncertain" @change="changeDiscountCurrency(String($event))">
                  <option v-for="currency in itemCurrencies" :key="currency" :value="currency">{{ currencyLabel(currency) }}</option>
                </ErpSelect>
                <DecimalInput :key="pdv.discountCurrency" id="pdv-discount" :model-value="discountAmount" @update:model-value="changeGlobalDiscount" class="pay-discount-input" :aria-label="cartText('discountAmount')" :aria-invalid="invalidDiscount" :disabled="pdv.loading || pdv.checkoutUncertain" />
              </div>
            </div>

            <p v-if="invalidDiscount" role="alert" class="pdv-checkout-error">{{ cartText('invalidDiscount') }}</p>

            <!-- Payment summary -->
            <div class="pay-summary-inline">
              <div class="pay-sum-row">
                <span>{{ $tr("Pago") }}</span>
                <span class="pay-ok">{{ fmtGs(payTotalPaid) }}</span>
              </div>
              <div v-if="payTroco > 0 && !invalidNoncashChange" class="pay-sum-row pay-troco-row">
                <span>{{ $tr("Troco") }}</span><span class="pay-troco">{{ fmtGs(payTroco) }}</span>
              </div>
              <div v-if="payRemaining > 0" class="pay-sum-row pay-remaining-row">
                <span>{{ $tr("Faltando") }}</span><span class="pay-remaining">{{ fmtGs(payRemaining) }}</span>
              </div>
            </div>

          </div>

          <label v-if="pdv.cart.length" class="pdv-order-notes">{{ uiText('Observações') }}<textarea v-model="pdv.notas" rows="2" maxlength="4000" /></label>

        </div><!-- end pdv-cart-scroll -->

        <!-- Sticky confirm button -->
        <div class="pdv-pay-area">
          <button v-if="pdv.cart.length" class="erp-button pdv-save-order" :class="pdv.mode === 'sale' ? 'erp-button--secondary' : 'erp-button--primary'" :disabled="!canSaveOrder" @click="confirmSaveOrder">
            {{ uiText(pdv.mode === 'reserved' ? localPayments.length ? 'Salvar pedido e registrar recebimento' : 'Salvar pedido separado' : 'Salvar orçamento / pedido') }}
          </button>
          <button v-if="pdv.mode === 'sale' || canConfirmPayment" class="pay-confirm-btn erp-button erp-button--primary"
            :aria-busy="pdv.loading"
            :disabled="!canConfirmPayment || pdv.loading || pdv.checkoutUncertain || invalidQuantityDraft || invalidPriceDraft || !ratesReady || !pdv.cart.length"
            @click="confirmPayment">
            <span v-if="pdv.loading">{{ $tr("Processando…") }}</span>
            <span v-else-if="!pdv.cart.length">{{ $tr("Carrinho vazio") }}</span>
            <span v-else-if="payRemaining > 0">{{ $tr("Faltando") }} {{ fmtGs(payRemaining) }}</span>
            <span v-else>{{ $tr("✓ Confirmar e imprimir") }}</span>
          </button>
        </div>

      </div>
      </fieldset>
    </div>

    <!-- Modals -->
    <BarcodeScanner v-if="showScanner" @barcode-detected="onBarcodeDetected" @close="showScanner = false" />
    <PDVAvulsoModal v-if="showAvulso" :scanned-code="avulsoCode" :rates="{ PYG: 1, USD: rateUsd, BRL: rateBrl, EUR: rateEur }" @add="onAvulsoAdd" @close="showAvulso = false" />
    <PDVReceiptModal v-if="showReceipt && pdv.lastSale" :sale="pdv.lastSale" @close="closeReceipt" />
    <OrderReservationDetails v-if="showOrderDetails && pdv.order" :order-id="pdv.order.id" @close="showOrderDetails = false" @edit="showOrderDetails = false" @updated="refreshOrderHistory" />

    <ExchangeRateModal v-if="showRateModal" @close="showRateModal = false" @saved="showToast(uiText('Taxas atualizadas'))" />

    <!-- Toast -->
    <transition name="toast-fade">
      <div v-if="toast" class="pdv-toast" :class="`toast-${toast.type}`">{{ toast.msg }}</div>
    </transition>
  </div>
</template>

<script setup lang="ts">
import ErpLoadingState from '@/components/ui/ErpLoadingState.vue'
import ErpSelect from '@/components/ui/ErpSelect.vue'
import ExchangeRateModal from '@/components/currency/ExchangeRateModal.vue'
import DecimalInput from '@/components/forms/DecimalInput.vue'
import { recoverPaymentRate } from '@/services/pdvRateRecovery'
import ProductThumbnail from '@/components/inventory/ProductThumbnail.vue'
import ModuleHeader from '@/components/ModuleHeader.vue'
import { uiText, uiLocale, uiNumber } from '@/i18n/uiText'
import { ref, reactive, computed, watch, onMounted, onUnmounted, nextTick } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { usePdvStore, type PdvStore } from '@/stores/pdv'
import { orderReservations, reservationError, type OrderComposition } from '@/services/orderReservations'
import OrderReservationDetails from '@/components/orders/OrderReservationDetails.vue'
import { useCurrencyStore } from '@/stores/currency'
import { prepareCatalogIndex, searchDeviceCatalog } from '@/services/catalogIndex'
import { saleUsd } from '@/services/saleUsd'
import { inventoryAPI, type InventoryItem, type ProductRelation, type RelatedProductCursor } from '@/services/api'
import { displayStock, availableStock } from '@/services/inventoryStock'
import { paymentMethods, paymentCurrency, paymentLabel, paymentSymbol, paymentRate, isCardPayment, cardCharge, cardPaymentAmounts, validPaymentAmount, discountToCoverShortfall, moneyCents, lineMoneyCents, sumMoney } from '@/services/pdvPayments'
import SavedStockHint from '@/components/inventory/SavedStockHint.vue'
import { useInventoryI18n } from '@/components/inventory/i18n'
const { tr: inventoryText } = useInventoryI18n()
import BarcodeScanner from '@/components/inventory/BarcodeScanner.vue'
import PDVAvulsoModal from '@/components/pdv/PDVAvulsoModal.vue'
import PDVCustomerPicker from '@/components/pdv/PDVCustomerPicker.vue'
import PDVReceiptModal from '@/components/pdv/PDVReceiptModal.vue'
import type { CartItem, CartPayment, CartRoundingSnapshot } from '@/stores/pdv'
import { catalogPrice, PdvCartError, type StockLocation } from '@/services/pdvCart'
import { vPdvActionKeyboard } from '@/directives/pdvKeyboard'
import { usePdvCartText } from '@/components/pdv/cartMessages'
const { cartText, cartErrorText } = usePdvCartText()

const auth = useAuthStore()
const props = defineProps<{ workspace?: PdvStore }>()
const pdv = props.workspace || usePdvStore()
const currencyStore = useCurrencyStore()

// ── Panel / tab state ─────────────────────────────────────────────────────────
const mobileTab = ref<'products' | 'cart'>(pdv.uiDraft.mobileTab === 'cart' ? 'cart' : 'products')

// ── Search ────────────────────────────────────────────────────────────────────
const searchQuery = ref('')
const searchResults = ref<InventoryItem[]>([])
const recentProducts = ref<InventoryItem[]>([])
const scannedProduct = ref<InventoryItem | null>(null)
const relatedProducts = ref<InventoryItem[]>([])
const relatedRelations = ref<Record<string, ProductRelation>>({})
const relatedCursor = ref<RelatedProductCursor | null>(null)
const loadingRelated = ref(false)
const relatedError = ref(false)
let relatedController: AbortController | undefined
let choosingBarcodeMatch = false
const visibleProducts = computed(() => scannedProduct.value
  ? [scannedProduct.value, ...relatedProducts.value]
  : searchQuery.value.trim() ? searchResults.value : recentProducts.value)
let searchGeneration = 0, disposed = false
let searchController: AbortController | undefined
const loadingSearch = ref(false)
const barcodePending = ref(false)
const searchError = ref(false)
const selectedLocations = reactive<Record<string, StockLocation>>({})
const quantityDrafts = reactive<Record<string, string>>({ ...(pdv.uiDraft.quantityDrafts as Record<string, string> || {}) })
const priceErrors = reactive<Record<string, boolean>>({ ...(pdv.uiDraft.priceErrors as Record<string, boolean> || {}) })
const invalidPriceDraft = computed(() => pdv.cart.some(item => priceErrors[item.id]))
const quantityErrors = reactive<Record<string, unknown>>({})
const checkoutError = ref<unknown>(null)
const invalidQuantityDraft = computed(() => pdv.cart.some(item => quantityErrors[item.id] ||
  (quantityDrafts[item.id] !== undefined && Number(quantityDrafts[item.id]) !== item.quantity)))
const showScanner = ref(false)
const showAvulso = ref(false)
const showReceipt = ref(!!pdv.lastSale)
function closeReceipt() { showReceipt.value = false; pdv.lastSale = null }
const showOrderDetails = ref(false)
const avulsoCode = ref<string | null>(null)
const searchInput = ref<HTMLInputElement>()
const customerBusy = ref(false)

// ── Exchange rates (from shared currency store) ───────────────────────────────
// G$ per 1 USD
const rateUsd = computed(() => pdv.order?.usd_rate_gs || currencyStore.exchangeRates['G$'])
// G$ per 1 BRL
const rateBrl = computed(() => paymentRate('BRL', currencyStore.exchangeRates))
// G$ per 1 EUR  (store['EUR'] = EUR per USD, so G$/EUR = G$/USD / EUR/USD)
const rateEur = computed(() => paymentRate('EUR', currencyStore.exchangeRates))

// ── Exchange rate modal ───────────────────────────────────────────────────────
const showRateModal = ref(false)
const canEditRates = computed(() => currencyStore.canEdit)
const ratesReady = computed(() => !!currencyStore.currentRates && !currencyStore.error && rateUsd.value > 0 && rateBrl.value > 0)
function openRateModal() { showRateModal.value = true }

// ── Payment state ────────────────────────────────────────────────────────────
const localPayments = ref<CartPayment[]>(pdv.payments.map(payment => ({ ...payment })))
const newMethod = ref(typeof pdv.uiDraft.newMethod === 'string' ? pdv.uiDraft.newMethod : 'cash_usd')
const newCurrency = computed(() => paymentCurrency(newMethod.value) || 'USD')
const newAmount = ref<number | null>(typeof pdv.uiDraft.newAmount === 'number' ? pdv.uiDraft.newAmount : null)
const newRate = ref<number | null>(typeof pdv.uiDraft.newRate === 'number' ? pdv.uiDraft.newRate : 0)
const rateRestored = ref(false)
const newReference = ref(typeof pdv.uiDraft.newReference === 'string' ? pdv.uiDraft.newReference : '')
const cardFeeEnabled = ref(pdv.uiDraft.cardFeeEnabled !== false)
const amountInput = ref<InstanceType<typeof DecimalInput>>()
const totalIntent = ref<{ method: string; amount: number; rate: number; total: number; paid: number } | null>(null)
const roundingSnapshots = new Map<string, CartRoundingSnapshot>(localPayments.value
  .filter((payment): payment is CartPayment & { rounding_snapshot: CartRoundingSnapshot } => !!payment.rounding_snapshot)
  .map(payment => [payment.id, payment.rounding_snapshot]))
let ratesChangedDuringCheckout = false

function persistPayments() {
  // Keep draft payments with the Pinia cart when navigating away from the PDV.
  pdv.payments.splice(0, pdv.payments.length, ...localPayments.value)
}

function undoPaymentRounding() {
  if (pdv.loading || pdv.checkoutUncertain) return
  // A new product, negotiated price or edited discount starts from the original
  // cart value; no old payment may silently change a later basket.
  for (const snapshot of [...roundingSnapshots.values()].reverse()) pdv.undoCartTotalRounding(snapshot)
  if (roundingSnapshots.size) {
    localPayments.value = localPayments.value.map(payment => payment.rounding_snapshot
      ? { ...payment, rounding_snapshot: undefined } : payment)
    persistPayments()
  }
  roundingSnapshots.clear()
  totalIntent.value = null
}
const invalidDiscountDraft = ref(!!pdv.uiDraft.invalidDiscountDraft)
const discountAmount = computed(() => pdv.discountGs / (getRate(pdv.discountCurrency) || 1))
const invalidDiscount = computed(() => invalidDiscountDraft.value || !Number.isFinite(pdv.discountGs) || pdv.discountGs < 0 || pdv.discountGs > pdv.subtotal || getRate(pdv.discountCurrency) <= 0)
function changeDiscountCurrency(currency: string) {
  if (!itemCurrencies.includes(currency) || pdv.loading || pdv.checkoutUncertain || getRate(currency) <= 0) return
  // Changing the display currency preserves the negotiated discount exactly.
  pdv.discountCurrency = currency
  invalidDiscountDraft.value = false
}
function changeGlobalDiscount(value: number | null) {
  if (pdv.loading || pdv.checkoutUncertain) return
  const rate = getRate(pdv.discountCurrency)
  const converted = value === null ? NaN : Math.round(value * rate * 100) / 100
  invalidDiscountDraft.value = !Number.isFinite(converted) || value === null || value < 0 || rate <= 0 || converted > 999999999999.99
  if (invalidDiscountDraft.value) return
  undoPaymentRounding()
  pdv.discountGs = converted
}

const PAYMENT_METHODS = computed(() => paymentMethods.filter(m => pdv.mode === 'sale' || m.value !== 'fiado').map(m => ({ ...m, label: paymentLabel(m.value) })))
const defaultRate = (currency: string) => paymentRate(currency, currencyStore.exchangeRates)
const methodLabel = paymentLabel

watch(newMethod, () => {
  rateRestored.value = false
  totalIntent.value = null
  newRate.value = defaultRate(newCurrency.value)
  newAmount.value = null
  newReference.value = ''
  cardFeeEnabled.value = true
})
watch(cardFeeEnabled, () => { newAmount.value = null; totalIntent.value = null })
watch([rateUsd, rateBrl, rateEur], () => {
  if (pdv.order || pdv.pendingOrder) return
  if (pdv.loading || pdv.checkoutUncertain) {
    ratesChangedDuringCheckout = true
    return
  }
  undoPaymentRounding()
  newRate.value = defaultRate(newCurrency.value)
  // Reprice the open cart using its original amounts; saved payments keep their agreed rate.
  for (const item of pdv.cart) {
    const rate = getRate(item.sale_currency)
    if (rate > 0) pdv.updateItemOriginalPrice(item.id, item.original_price, rate)
  }
})
watch(() => pdv.loading, loading => {
  if (!loading && ratesChangedDuringCheckout && !pdv.checkoutUncertain && !pdv.order && !pdv.pendingOrder) {
    ratesChangedDuringCheckout = false
    undoPaymentRounding()
    newRate.value = defaultRate(newCurrency.value)
    for (const item of pdv.cart) {
      const rate = getRate(item.sale_currency)
      if (rate > 0) pdv.updateItemOriginalPrice(item.id, item.original_price, rate)
    }
  }
})
watch(() => pdv.cart.length, (len) => { if (len === 0) { invalidDiscountDraft.value = false; roundingSnapshots.clear(); ratesChangedDuringCheckout = false; totalIntent.value = null; resetPayment(); checkoutError.value = null; Object.keys(quantityDrafts).forEach(key => delete quantityDrafts[key]); Object.keys(quantityErrors).forEach(key => delete quantityErrors[key]) } })

const currencySymbol = computed(() => paymentSymbol(newCurrency.value))
const cardSelected = computed(() => isCardPayment(newMethod.value))
const cardFees = computed(() => localPayments.value.reduce((sum, p) => sum + (p.card_fee_gs || 0), 0))
const cardTerminalTotal = computed(() => cardCharge(payRemaining.value, cardFeeEnabled.value))
const cardPreview = computed(() => {
  const amount = Number(newAmount.value)
  const gross = Number.isFinite(amount) && amount > 0 ? amount : cardTerminalTotal.value
  const values = cardPaymentAmounts(gross, payRemaining.value, cardFeeEnabled.value)
  return { gross, net: values.amount_gs, fee: values.card_fee_gs }
})
const showReference = computed(() => !newMethod.value.startsWith('cash_') && newMethod.value !== 'fiado')
const referencePlaceholder = computed(() => newMethod.value.startsWith('card_') ? uiText('Últimos 4 dígitos') : uiText('Referência'))
const recoverableRate = computed(() => ratesReady.value ? recoverPaymentRate(newRate.value, defaultRate(newCurrency.value)) : null)
const validRate = computed(() => recoverableRate.value !== null && newRate.value === recoverableRate.value)
const canAddPayment = computed(() => recoverableRate.value !== null && validPaymentAmount(Number(newAmount.value), recoverableRate.value) && (!cardSelected.value || !cardFeeEnabled.value || Number.isInteger(newAmount.value)) && (newMethod.value !== 'fiado' || !!pdv.clienteId))

function restorePaymentRate() {
  if (pdv.loading || pdv.checkoutUncertain || pdv.pendingOrder || recoverableRate.value === null) return false
  if (newRate.value !== recoverableRate.value) {
    newRate.value = recoverableRate.value
    totalIntent.value = null
    rateRestored.value = true
  }
  return true
}

const payTotalPaid = computed(() => sumMoney([pdv.order?.paid_gs || 0, ...localPayments.value.map(p => p.amount_gs)]))
const payRemaining = computed(() => Math.max(0, moneyCents(pdv.total) - moneyCents(payTotalPaid.value)) / 100)
const canCoverShortfall = computed(() => !pdv.loading && !pdv.checkoutUncertain && !customerBusy.value && !barcodePending.value &&
  !invalidQuantityDraft.value && !invalidPriceDraft.value && discountToCoverShortfall(pdv.subtotal, pdv.discountGs, payTotalPaid.value) !== null)
function coverShortfallWithDiscount() {
  if (!canCoverShortfall.value) return
  undoPaymentRounding()
  const discount = discountToCoverShortfall(pdv.subtotal, pdv.discountGs, payTotalPaid.value)
  if (discount !== null) { pdv.discountGs = discount; invalidDiscountDraft.value = false }
}
const payTroco = computed(() => Math.max(0, moneyCents(payTotalPaid.value) - moneyCents(pdv.total)) / 100)
const cashPaid = computed(() => sumMoney(localPayments.value.map(payment =>
  payment.method.startsWith('cash_') ? payment.amount_gs : 0)))
const invalidNoncashChange = computed(() => payTroco.value > cashPaid.value + 0.001)
const remainingInCurrency = computed(() =>
  validRate.value ? payRemaining.value / Number(newRate.value) : 0
)
const checkingStock = ref(false)
const blockedDraft = computed(() => auth.workingLocally || pdv.localReview || checkingStock.value)
const canConfirmPayment = computed(() => !blockedDraft.value && !invalidDiscount.value && !customerBusy.value && !barcodePending.value && !invalidNoncashChange.value && payTotalPaid.value >= pdv.total && (localPayments.value.length > 0 || !!pdv.order?.paid_gs) && (!localPayments.value.some(p => p.method === 'fiado') || pdv.mode === 'sale' && !!pdv.clienteId))

function fillTotal() {
  if (!restorePaymentRate()) return
  const rounded = cardSelected.value ? cardTerminalTotal.value : remainingInCurrency.value > 0 ? Math.max(0.01, Math.round(remainingInCurrency.value * 100) / 100) : 0
  newAmount.value = rounded
  totalIntent.value = { method: newMethod.value, amount: rounded, rate: Number(newRate.value), total: pdv.total, paid: payTotalPaid.value }
}

function addPayment() {
  if (!restorePaymentRate() || !canAddPayment.value) return
  const rate = newCurrency.value === 'GS' ? 1 : Math.round(Number(newRate.value) * 1e6) / 1e6
  const amountGs = lineMoneyCents(Number(newAmount.value), rate) / 100
  const payment: CartPayment = {
    id: crypto.randomUUID(),
    method: newMethod.value,
    currency: newCurrency.value,
    amount_original: Number(newAmount.value),
    exchange_rate: rate,
    amount_gs: amountGs,
    cambista_id: null,
    reference: newReference.value || null,
    label: methodLabel(newMethod.value),
  }
  if (cardSelected.value) Object.assign(payment, cardPaymentAmounts(payment.amount_original, payRemaining.value, cardFeeEnabled.value))
  const intent = totalIntent.value
  const matchedTotal = intent && intent.method === payment.method && intent.amount === payment.amount_original &&
    intent.rate === payment.exchange_rate && intent.total === pdv.total && intent.paid === payTotalPaid.value
  if ((!cardSelected.value || !cardFeeEnabled.value) && (matchedTotal || !payment.method.startsWith('cash_'))) {
    const snapshot = pdv.roundCartTotalToPayment(payment, payTotalPaid.value)
    if (snapshot) {
      payment.rounding_snapshot = snapshot
      roundingSnapshots.set(payment.id, snapshot)
    }
  }
  localPayments.value.push(payment)
  persistPayments()
  totalIntent.value = null
  newAmount.value = null
  newReference.value = ''
}

function removePayment(id: string) {
  undoPaymentRounding()
  localPayments.value = localPayments.value.filter(p => p.id !== id)
  persistPayments()
}

// ── Toast ─────────────────────────────────────────────────────────────────────
interface Toast { msg: string; type: 'success' | 'error' }
const toast = ref<Toast | null>(null)
let toastTimer: ReturnType<typeof setTimeout>
let searchTimer: ReturnType<typeof setTimeout>

function showToast(msg: string, type: Toast['type'] = 'success') {
  clearTimeout(toastTimer)
  toast.value = { msg, type }
  toastTimer = setTimeout(() => { toast.value = null }, 2500)
}

// ── Currency helpers ──────────────────────────────────────────────────────────
function getRate(currency: string): number {
  const c = (currency || 'PYG').toUpperCase()
  if (c === 'USD') return rateUsd.value
  if (c === 'BRL') return rateBrl.value
  if (c === 'EUR') return rateEur.value
  return 1
}
function currencyLabel(currency: string): string { return paymentSymbol((currency || 'PYG').toUpperCase()) }
function productEquivalents(value: number | null | undefined, currency: string) {
  const native = (currency || 'PYG').toUpperCase()
  const gs = convertKnownPrice(value, getRate(native))
  return ['GS', 'USD', 'BRL'].filter(c => c !== (native === 'PYG' ? 'GS' : native)).map(c => ({
    currency: c, amount: gs !== null && defaultRate(c) > 0 ? gs / defaultRate(c) : null,
  }))
}
function fmtGs(v: number | null | undefined) { return typeof v === 'number' && Number.isFinite(v) ? 'G$ ' + Math.round(v).toLocaleString(uiLocale()) : '—' }
function fmtNum(v: number | null | undefined) { return typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString(uiLocale(), { minimumFractionDigits: 0, maximumFractionDigits: 2 }) : '—' }
function convertKnownPrice(value: number | null | undefined, rate: number): number | null {
  return typeof value === 'number' && Number.isFinite(value) && Number.isFinite(rate) ? Math.round(value * rate) : null
}

// ── Search ────────────────────────────────────────────────────────────────────
function invalidateProductSearch() {
  searchGeneration++; searchController?.abort(); clearTimeout(searchTimer)
  loadingSearch.value = false; barcodePending.value = false
  relatedController?.abort()
  scannedProduct.value = null; relatedProducts.value = []; relatedRelations.value = {}
  relatedCursor.value = null; loadingRelated.value = false; relatedError.value = false
  choosingBarcodeMatch = false
}
function onSearchInput() {
  invalidateProductSearch()
  searchResults.value = []; searchError.value = false
  if (!searchQuery.value.trim()) { loadingSearch.value = false; if (!recentProducts.value.length) void doSearch(); return }
  loadingSearch.value = true
  const request = searchGeneration
  if (auth.workingLocally) { void doSearch(request); return }
  previewDeviceSearch(request, searchQuery.value.trim())
  searchTimer = setTimeout(() => doSearch(request), 280)
}
let serverSearchGeneration = -1
function previewDeviceSearch(request: number, query: string) {
  void prepareCatalogIndex(auth.user?.id).then(()=>searchDeviceCatalog(query,{status:'active', ...(query ? {} : {sort_by:'created_at'})})).then(rows=>{
    if(disposed || request!==searchGeneration || serverSearchGeneration===request || !rows.length)return
    if(query)searchResults.value=rows;else recentProducts.value=rows.slice(0,8)
  }).catch(() => {})
}
async function doSearch(preparedRequest?: number) {
  if (preparedRequest === undefined) invalidateProductSearch()
  else if (preparedRequest !== searchGeneration) return
  const request = searchGeneration, query = searchQuery.value.trim()
  loadingSearch.value = true; searchError.value = false
  if (auth.workingLocally) {
    try {
      await prepareCatalogIndex(auth.user?.id)
      const rows = await searchDeviceCatalog(query, { status: 'active', sort_by: query ? undefined : 'created_at' })
      if (disposed || request !== searchGeneration || !auth.workingLocally) return
      if (query) searchResults.value = rows
      else recentProducts.value = rows.slice(0, 8)
    } catch { if (request === searchGeneration) searchError.value = true }
    finally { if (request === searchGeneration) loadingSearch.value = false }
    return
  }
  searchController = new AbortController()
  if (preparedRequest === undefined) previewDeviceSearch(request, query)
  try {
    const res = await inventoryAPI.getItems({ search: query || undefined, page_size: query ? 20 : 8, status: 'active', sort_by: query ? undefined : 'created_at', include_images: false }, searchController.signal)
    if (disposed || request !== searchGeneration) return
    serverSearchGeneration = request
    pdv.rememberStock(res.items)
    if (query) searchResults.value = res.items
    else recentProducts.value = res.items
  } catch {
    if (!disposed && request === searchGeneration) { if(!searchResults.value.some(item=>item.catalog_cached))searchResults.value = []; searchError.value = true }
  } finally { if (!disposed && request === searchGeneration) loadingSearch.value = false }
}
function onSearchEnter() {
  if (!loadingSearch.value && searchQuery.value.trim() && searchResults.value.length === 1) addToCart(searchResults.value[0])
}
function clearSearch() {
  invalidateProductSearch()
  searchQuery.value = ''; searchResults.value = []; searchError.value = false; loadingSearch.value = false
  if (!recentProducts.value.length) void doSearch()
}

// ── Cart ──────────────────────────────────────────────────────────────────────
function productLocation(item: InventoryItem): StockLocation {
  if (!selectedLocations[item.id] && item.catalog_saved_stock && auth.workingLocally) {
    const { loja, deposito } = item.catalog_saved_stock
    return loja <= 0 && deposito > 0 ? 'deposito' : 'loja'
  }
  return selectedLocations[item.id] || ((availableStock(item, 'loja') ?? 0) > 0 ? 'loja' : (availableStock(item, 'deposito') ?? 0) > 0 ? 'deposito' : 'loja')
}
function productAvailable(item: InventoryItem) { if(item.catalog_cached)return null; return pdv.availableStock(item.id, productLocation(item)) }
function canAddProduct(item: InventoryItem) {
  if (catalogPrice(item.sale_price) === null || !ratesReady.value || !(getRate(item.sale_currency) > 0) || pdv.loading || pdv.checkoutUncertain) return false
  if (auth.workingLocally) return item.is_active
  const available = productAvailable(item)
  return available !== null && (available >= 1 || pdv.canSellWithoutStock(item.id, productLocation(item)))
}
function canIncrease(item: CartItem) {
  if (item.is_avulso) return item.quantity + 1 <= 9_999_999.999
  if (auth.workingLocally) return item.quantity + 1 <= 9_999_999
  const available = item.item_id ? pdv.availableStock(item.item_id, item.location, item.id) : null
  return available !== null && item.quantity + 1 <= 9_999_999 && (item.quantity + 1 <= available || !!item.item_id && pdv.canSellWithoutStock(item.item_id, item.location))
}
function confirmStockException(itemId: string, name: string, location: string, quantity: number, excludeId?: string) {
  if (pdv.mode !== 'sale') return true
  const available = pdv.availableStock(itemId, location, excludeId)
  if (available === null || (quantity <= available && !pdv.hasNegativeBalance(itemId)) || pdv.allowNegativeStock || (quantity > available && !pdv.canSellWithoutStock(itemId, location))) return true
  if (!confirm(cartText('confirmNegativeStock', { name, location: cartText(location), balance: available - quantity }))) return false
  pdv.allowNegativeStock = true
  return true
}
function changeQuantity(item: CartItem, quantity: number) {
  if (pdv.loading || pdv.checkoutUncertain) return
  try {
    if (!item.is_avulso && item.item_id && Number.isInteger(quantity) && quantity > 0 && quantity <= 9_999_999 && !confirmStockException(item.item_id, item.item_name, item.location, quantity, item.id)) { delete quantityDrafts[item.id]; delete quantityErrors[item.id]; return }
    undoPaymentRounding()
    pdv.updateItemQty(item.id, quantity)
    delete quantityDrafts[item.id]; delete quantityErrors[item.id]
  } catch (error) { quantityErrors[item.id] = error }
}
const itemCurrencies = ['USD', 'BRL', 'PYG', 'EUR']
function changeItemPrice(item: CartItem, value: number | null) {
  const valid = value !== null && Number.isFinite(value) && value >= 0 && value <= 999999999 && Number.isFinite(getRate(item.sale_currency)) && getRate(item.sale_currency) > 0
  priceErrors[item.id] = !valid
  if (valid) { undoPaymentRounding(); pdv.updateItemOriginalPrice(item.id, value!, getRate(item.sale_currency)) }
}
function changeItemCurrency(item: CartItem, currency: string) {
  if (!itemCurrencies.includes(currency) || pdv.loading || pdv.checkoutUncertain || getRate(currency) <= 0) return
  undoPaymentRounding()
  // Preserve the negotiated total when changing its display unit; do not edit the catalog.
  const price = Math.round(item.unit_price_gs / getRate(currency) * 100) / 100
  item.sale_currency = currency
  changeItemPrice(item, price)
}
function removeCartItem(id: string) {
  undoPaymentRounding()
  delete priceErrors[id]
  pdv.removeItem(id); delete quantityDrafts[id]; delete quantityErrors[id]
}
async function addToCart(item: InventoryItem) {
  if (auth.workingLocally && !canAddProduct(item)) return
  if(item.catalog_cached && !auth.workingLocally) {
    if(barcodePending.value || pdv.loading || pdv.checkoutUncertain)return
    const request=searchGeneration
    barcodePending.value=true
    try {
      const fresh=await inventoryAPI.getItemForSale(item.id)
      if(disposed || request!==searchGeneration)return
      if(!fresh.is_active){showToast(uiText('Produto indisponível no catálogo.'),'error');return}
      pdv.rememberStock([fresh])
      searchResults.value=searchResults.value.map(row=>row.id===fresh.id ? fresh : row)
      recentProducts.value=recentProducts.value.map(row=>row.id===fresh.id ? fresh : row)
      await addToCart(fresh)
    }catch {if(!disposed && request===searchGeneration)showToast(uiText('Não foi possível confirmar o saldo. Tente novamente online.'),'error')}
    finally{if(!disposed && request===searchGeneration)barcodePending.value=false}
    return
  }
  if (!ratesReady.value || pdv.loading || pdv.checkoutUncertain) return
  try {
    undoPaymentRounding()
    const price = catalogPrice(item.sale_price)
    if (price === null) throw new PdvCartError('invalidPrice')
    const saleCurrency = item.sale_currency || 'PYG'
    const rate = getRate(saleCurrency)
    if (!(rate > 0) || !Number.isFinite(rate)) throw new PdvCartError('invalidPrice')
    const priceGs = Math.round(price * rate)
    if (!auth.workingLocally && !confirmStockException(item.id, item.name, productLocation(item), 1)) return
    // Lookups already stored the latest stock. A cached recent card must not replace it.
    pdv.addItem({
      item_id: item.id,
      item_name: item.name,
      item_sku: item.sku_internal || null,
      item_category: item.category || null,
      item_size: item.size || null,
      item_color: item.color || null,
      quantity: 1,
      unit_price_gs: priceGs,
      original_price_gs: priceGs,
      original_price: price,
      sale_currency: saleCurrency,
      image_data: item.image_data || null,
      has_image: item.has_image, updated_at: item.updated_at,
      discount_gs: 0,
      is_avulso: false,
      location: productLocation(item),
    })
    showToast(uiText(`{0} adicionado`,{0:item.name}))
    if (choosingBarcodeMatch && !auth.workingLocally) showScannedProduct(item)
  } catch (error) { checkoutError.value = error; showToast(cartErrorText(error), 'error') }
}
function openAvulso(prefill?: string) { avulsoCode.value = prefill || null; showAvulso.value = true }
function onAvulsoAdd(item: Omit<CartItem, 'id'>) {
  try { undoPaymentRounding(); pdv.addItem(item) } catch (error) { checkoutError.value = error; showToast(cartErrorText(error), 'error'); return }
  showAvulso.value = false
  showToast(uiText(`{0} adicionado`,{0:item.item_name}))
}
function refreshProductsAfterCheckout() {
  // A sale may have changed stock: never reuse the visible list's old snapshots.
  recentProducts.value = []
  clearSearch()
}
function confirmClear() {
  if (!confirm(uiText(`Limpar o carrinho?`))) return
  const uncertain = pdv.checkoutUncertain
  pdv.clearCart()
  if (uncertain) refreshProductsAfterCheckout()
  else clearSearch()
}

// ── Barcode ───────────────────────────────────────────────────────────────────
async function onBarcodeDetected(code: string) {
  showScanner.value = false
  if (pdv.loading || pdv.checkoutUncertain) return
  invalidateProductSearch()
  const request = searchGeneration
  searchQuery.value = code; searchResults.value = []; searchError.value = false
  loadingSearch.value = true; barcodePending.value = true
  try {
    if (auth.workingLocally) {
      await doSearch(request)
      if (disposed || request !== searchGeneration || !auth.workingLocally) return
      const normalized = code.trim().toUpperCase()
      const [match] = searchResults.value
      if (/^INV-[A-Z0-9]{6}$/.test(normalized) && searchResults.value.length === 1 &&
          match.inventory_code?.toUpperCase() === normalized) await addToCart(match)
      return
    }
    const results = await inventoryAPI.getByBarcode(code, false)
    if (disposed || request !== searchGeneration) return
    pdv.rememberStock(results)
    searchError.value = false
    if (results.length === 1) {
      showScannedProduct(results[0])
      addToCart(results[0])
    } else if (results.length > 1) { choosingBarcodeMatch = true; searchQuery.value = code; searchResults.value = results }
    else if (/^INV-[A-Z0-9]{6}$/i.test(code.trim())) showToast(cartText('internalCodeMissing'), 'error')
    else openAvulso(code)
  } catch { if (disposed || request !== searchGeneration) return; searchQuery.value = code; searchResults.value = []; searchError.value = true; showToast(cartText('searchFailed'), 'error') }
  finally { if (!disposed && request === searchGeneration) { loadingSearch.value = false; barcodePending.value = false } }
}

// Suggestions never block adding the scanned item or checkout. A new search,
// scan, cleared cart or unmount invalidates them before they can replace the list.
function showScannedProduct(item: InventoryItem) {
  choosingBarcodeMatch = false
  scannedProduct.value = item
  relatedProducts.value = []; relatedRelations.value = {}; relatedCursor.value = null
  void loadRelatedProducts()
}
async function loadRelatedProducts() {
  const source = scannedProduct.value
  if (!source || loadingRelated.value) return
  const request = searchGeneration
  const controller = new AbortController()
  relatedController = controller
  loadingRelated.value = true; relatedError.value = false
  try {
    const result = await inventoryAPI.getRelated(source.id, relatedCursor.value, controller.signal)
    if (disposed || request !== searchGeneration || scannedProduct.value?.id !== source.id) return
    const seen = new Set([source.id, ...relatedProducts.value.map(item => item.id)])
    const additions = result.items.filter(({ item }) => !seen.has(item.id))
    pdv.rememberStock(additions.map(({ item }) => item))
    relatedProducts.value.push(...additions.map(({ item }) => item))
    for (const { item, relation } of additions) relatedRelations.value[item.id] = relation
    relatedCursor.value = result.next_cursor
  } catch {
    if (!disposed && request === searchGeneration) relatedError.value = true
  } finally {
    if (!disposed && request === searchGeneration) loadingRelated.value = false
  }
}

// ── Payment ───────────────────────────────────────────────────────────────────
function resetPayment() {
  localPayments.value = []
  newAmount.value = null
  newReference.value = ''
  cardFeeEnabled.value = true
}

async function confirmPayment() {
  if (pdv.loading || pdv.checkoutUncertain || invalidQuantityDraft.value || invalidPriceDraft.value || !ratesReady.value || !canConfirmPayment.value) return
  checkoutError.value = null
  if (pdv.mode !== 'sale' || pdv.order) { await submitOrder('checkout'); return }
  pdv.payments.splice(0, pdv.payments.length, ...localPayments.value)
  try {
    const sale = await pdv.completeSale(undefined, rateUsd.value)
    if (disposed || pdv.lastSale?.id !== sale.id) return
    refreshProductsAfterCheckout()
    resetPayment()
    showReceipt.value = true
    showToast(uiText(`Venda concluída!`), 'success')
  } catch (e) {
    checkoutError.value = e
    const response = (e as { response?: { status?: number; data?: { detail?: unknown } } })?.response
    if (response?.status === 409 && String(response?.data?.detail || '').includes('câmbio mudou')) void currencyStore.loadCurrentRates()
  }
}

const canSaveOrder = computed(() => !blockedDraft.value && pdv.cart.length > 0 && pdv.cart.length <= 200 && !pdv.loading && !pdv.pendingOrder && !pdv.checkoutUncertain &&
  !invalidQuantityDraft.value && !invalidPriceDraft.value && !invalidDiscount.value && !customerBusy.value && !barcodePending.value && ratesReady.value &&
  (pdv.mode !== 'reserved' || !!pdv.clienteId && payTotalPaid.value <= pdv.total && localPayments.value.every(payment => payment.method !== 'fiado')) && pdv.total >= (pdv.order?.paid_gs || 0))

function confirmSaveOrder() {
  if (!canSaveOrder.value) return
  const text = pdv.mode === 'reserved'
    ? uiText('Salvar o pedido e reservar as peças? Confirme somente pagamentos que já foram recebidos.')
    : uiText('Salvar como orçamento, sem reservar estoque nem registrar os pagamentos digitados?')
  if (confirm(text)) void submitOrder('save')
}

// Keep unfinished input validation and the payment form with its own tab, too.
watch([mobileTab, newMethod, newAmount, newRate, newReference, cardFeeEnabled, invalidDiscountDraft,
  () => ({ ...quantityDrafts }), () => ({ ...priceErrors })], () => {
  pdv.uiDraft = { mobileTab: mobileTab.value, newMethod: newMethod.value, newAmount: newAmount.value,
    newRate: newRate.value, newReference: newReference.value, cardFeeEnabled: cardFeeEnabled.value,
    invalidDiscountDraft: invalidDiscountDraft.value, quantityDrafts: { ...quantityDrafts }, priceErrors: { ...priceErrors } }
}, { flush: 'sync' })
async function submitOrder(action?: 'save' | 'checkout') {
  if (auth.workingLocally || pdv.loading || pdv.checkoutUncertain) return
  if (!pdv.pendingOrder && (!action || action === 'save' && !canSaveOrder.value || action === 'checkout' && !canConfirmPayment.value)) return
  const mode = pdv.mode === 'reserved' ? 'reserved' : 'quote'
  const payload: OrderComposition | undefined = action ? {
    request_id: pdv.order ? crypto.randomUUID() : pdv.checkoutRequestId, confirm: true, expected_version: pdv.order?.commerce_version,
    order_id: pdv.order?.id, mode, action, print_receipt: action === 'checkout',
    pdv_cliente_id: pdv.clienteId, cliente_nome: pdv.clienteNome || undefined, usd_rate_gs: rateUsd.value, desconto_gs: pdv.discountGs, notas: pdv.notas,
    items: pdv.cart.map(item => ({ item_id: item.item_id, is_avulso: item.is_avulso, item_name: item.item_name,
      item_sku: item.item_sku, item_size: item.item_size, item_color: item.item_color, item_category: item.item_category,
      location: item.location as 'loja' | 'deposito', quantity: item.quantity, unit_price_gs: item.unit_price_gs, discount_gs: item.discount_gs })),
    payments: action === 'save' && mode === 'quote' ? [] : localPayments.value.map(payment => ({
      method: payment.method, currency: payment.currency, amount_original: payment.amount_original,
      exchange_rate: payment.exchange_rate, amount_gs: payment.amount_gs, card_fee_gs: payment.card_fee_gs,
      card_fee_percent: payment.card_fee_percent, cambista_id: payment.cambista_id || undefined, reference: payment.reference || undefined })),
  } : undefined
  checkoutError.value = null
  try {
    const result = await pdv.saveOrder(payload)
    if (disposed || (result.sale ? pdv.lastSale?.id !== result.sale.id : pdv.order?.id !== result.order.id)) return
    resetPayment(); roundingSnapshots.clear(); totalIntent.value = null
    refreshProductsAfterCheckout()
    if (result.sale) { showReceipt.value = true; showToast(uiText('Venda concluída!'), 'success') }
    else { showOrderDetails.value = true; showToast(uiText('Pedido salvo.'), 'success') }
  } catch (error) { checkoutError.value = error; showToast(reservationError(error), 'error') }
}
async function reloadSavedOrder() {
  if (!pdv.order || pdv.loading || pdv.pendingOrder) return
  const id = pdv.order.id
  try {
    const result = await orderReservations.detail(id)
    if (!disposed && pdv.order?.id === id) {
      if (['quote', 'reserved'].includes(result.commerce_status)) pdv.loadOrder(result)
      else { pdv.clearCart(); showOrderDetails.value = false }
      resetPayment(); checkoutError.value = null
    }
  } catch (error) { showToast(reservationError(error), 'error') }
}
async function refreshOrderHistory() {
  if (!pdv.order || pdv.loading || pdv.pendingOrder) return
  const id = pdv.order.id
  try {
    const result = await orderReservations.detail(id)
    if (disposed || pdv.order?.id !== id) return
    if (['quote', 'reserved'].includes(result.commerce_status)) pdv.order = result
    else { pdv.clearCart(); resetPayment(); showOrderDetails.value = false }
  } catch (error) { showToast(reservationError(error), 'error') }
}
function confirmReloadOrder() {
  if (confirm(uiText('Carregar o pedido salvo e descartar as alterações deste atendimento?'))) void reloadSavedOrder()
}
async function retrySale() {
  if (auth.workingLocally) return
  try {
    const sale = await pdv.retrySale()
    if (disposed || pdv.lastSale?.id !== sale.id) return
    resetPayment(); refreshProductsAfterCheckout(); showReceipt.value = true; checkoutError.value = null
  } catch (error) { if (!disposed) checkoutError.value = error }
}

// ── Keyboard ──────────────────────────────────────────────────────────────────
function onKeydown(e: KeyboardEvent) {
  if (document.querySelector('[aria-modal="true"]')) return
  if (e.key === 'F2' || (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as Element).tagName))) {
    e.preventDefault(); searchInput.value?.focus(); mobileTab.value = 'products'
  }
  if (e.key === 'F5') { e.preventDefault(); nextTick(() => amountInput.value?.focus()); mobileTab.value = 'cart' }
  if (e.key === 'Escape') { if (showRateModal.value) showRateModal.value = false }
}

// ── Init ──────────────────────────────────────────────────────────────────────
onMounted(() => {
  void prepareCatalogIndex(auth.user?.id)
  document.addEventListener('keydown', onKeydown)
  void currencyStore.loadCurrentRates()
  void doSearch()
  // Read the shared rates; network completion updates the reactive defaults.
  if (typeof pdv.uiDraft.newRate !== 'number') newRate.value = defaultRate(newCurrency.value)
  else restorePaymentRate()
  void refreshCartStock()
})
let stockRequest = 0
async function refreshCartStock() {
  const request = ++stockRequest
  const ids = [...new Set(pdv.cart.map(line => line.item_id).filter((id): id is string => !!id))]
  checkingStock.value = false
  if (auth.workingLocally || !ids.length || pdv.pendingOrder || pdv.checkoutUncertain) return
  pdv.forgetStock()
  checkingStock.value = true
  try {
    const items = await inventoryAPI.getAvailability(ids)
    if (!disposed && request === stockRequest && !auth.workingLocally) pdv.rememberStock(items)
  } catch {
    if (!disposed && request === stockRequest) showToast(uiText('Não foi possível confirmar o saldo. Tente novamente online.'), 'error')
  } finally { if (request === stockRequest) checkingStock.value = false }
}
function reviewLocalDraft() {
  if (auth.workingLocally || checkingStock.value || !pdv.localReview) return
  try {
    for (const line of pdv.cart) {
      if (line.item_id && pdv.mode !== 'quote' && !confirmStockException(line.item_id, line.item_name, line.location, line.quantity, line.id)) return
    }
    pdv.reviewDraft()
  } catch (error) { showToast(cartErrorText(error), 'error'); void refreshCartStock() }
}
watch(() => auth.workingLocally, () => {
  recentProducts.value = []; searchResults.value = []
  void doSearch()
  void refreshCartStock()
})
onUnmounted(() => { disposed = true; searchGeneration++; searchController?.abort(); relatedController?.abort(); document.removeEventListener('keydown', onKeydown); clearTimeout(toastTimer); clearTimeout(searchTimer) })
</script>

<style scoped>
.pdv-order-mode{display:grid;gap:6px;padding:8px 14px}.pdv-order-mode small{color:#64748b;font-size:11px;line-height:1.4}.pdv-order-paid{margin:8px 14px;padding:10px;background:#ecfdf5;color:#047857;border-radius:10px;font-size:12px}.pdv-order-paid summary{cursor:pointer;margin-top:6px}.pdv-order-paid p{margin:5px 0}.pdv-save-order{width:100%;margin-bottom:6px}.pdv-order-notes{display:grid;gap:5px;padding:10px 14px;color:#64748b;font-size:12px}.pdv-order-notes textarea{width:100%;box-sizing:border-box;padding:8px;border:1px solid #dbe3ee;border-radius:9px;font:inherit;resize:vertical}.pdv-order-recovery{padding:10px;background:#fffbeb;color:#92400e;font-size:12px;display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.pay-card-preview,.pay-card-summary{display:grid;gap:5px;padding:10px 12px;background:#f5f3ff;color:#5b21b6;border-radius:10px;font-size:13px;overflow-wrap:anywhere}.pay-card-preview small{font-size:11px}.pay-card-summary{margin:8px 12px}
.pay-card-fee-choice { display: flex; align-items: center; gap: 8px; margin: 10px 0; font-size: 13px; color: #475569; }
.pay-card-fee-choice input { width: 18px; height: 18px; accent-color: #6d28d9; flex-shrink: 0; }
.pdv-quick-avulso { flex: 0 0 44px; }
:is(#app, body) .pdv-search-bar :is(.pdv-quick-avulso, .pdv-scan-btn) { width: 44px; min-width: 44px; height: 44px; min-height: 44px; }
:is(#app, body) .pdv-search-bar .pdv-quick-avulso { font-size: 22px; }
.pdv-checkout-lock { display: contents; }
.pdv-stock-location { min-width: 0; display: flex; flex-direction: column; gap: .15rem; font-size: .65rem; color: #6b7280; }
.pdv-stock-location .erp-dropdown { max-width: 140px; }
.pdv-stock-note, .pdv-ci-stock { font-size: .72rem; color: #6b7280; padding: .3rem 0; }
.pdv-checkout-error, .pdv-search-error { margin: .5rem; padding: .75rem; border-radius: 8px; background: #fff7ed; color: #9a3412; font-size: .8rem; }
.pdv-quantity-error { color: #b91c1c; font-size: .7rem; }
.qty-input[aria-invalid="true"] { border-color: #b91c1c; }

/* ── Root ─────────────────────────────────────────────────────────────────── */
.pdv-root { display: flex; flex-direction: column; height: 100vh; height: 100dvh; background: #f3f4f6; overflow: hidden; }

/* ── Header ───────────────────────────────────────────────────────────────── */

/* Exchange rate button */
.pdv-rate-btn { min-width: 0; white-space: nowrap; }
.pdv-rate-pill { font-size: 0.72rem; color: #475569; font-family: monospace; white-space: nowrap; }
.pdv-rate-label-short { display: none; }
.pdv-rate-edit-icon { color: #9ca3af; flex-shrink: 0; }

/* ── Mobile tabs ──────────────────────────────────────────────────────────── */
.pdv-tab-bar { display: flex; background: white; border-bottom: 2px solid #e5e7eb; flex-shrink: 0; }
.pdv-tab { flex: 1; display: flex; align-items: center; justify-content: center; gap: 0.4rem; padding: 0.75rem 0.5rem; border: none; background: none; font-size: 0.85rem; font-weight: 600; color: #6b7280; cursor: pointer; position: relative; transition: color 0.15s; }
.pdv-tab.active { color: #f97316; border-bottom: 2px solid #f97316; margin-bottom: -2px; }
.pdv-tab-badge { position: absolute; top: 6px; right: calc(50% - 28px); background: #f97316; color: white; border-radius: 9999px; font-size: 0.6rem; font-weight: 800; min-width: 16px; height: 16px; display: flex; align-items: center; justify-content: center; padding: 0 3px; }
.mobile-only { display: none; }

/* ── Layout ───────────────────────────────────────────────────────────────── */
.pdv-layout { display: grid; grid-template-columns: minmax(0, 60fr) minmax(0, 40fr); flex: 1; min-height: 0; overflow: hidden; }

/* ── Products panel ───────────────────────────────────────────────────────── */
.pdv-panel-products { display: flex; flex-direction: column; overflow: hidden; border-right: 1px solid #e5e7eb; background: white; }
.pdv-search-bar { display: flex; gap: 0.5rem; padding: 0.75rem; border-bottom: 1px solid #f3f4f6; background: white; flex-shrink: 0; }
.pdv-search-input-wrap { flex: 1; min-width: 0; display: flex; align-items: center; border: 2px solid #e5e7eb; border-radius: 0.625rem; overflow: hidden; transition: border-color 0.15s; background: #f9fafb; }
.pdv-search-input-wrap:focus-within { border-color: #f97316; background: white; }
.pdv-search-icon { width: 18px; height: 18px; color: #9ca3af; margin: 0 0.5rem; flex-shrink: 0; }
.pdv-search-input { flex: 1; min-width: 0; border: none; outline: none; padding: 0.625rem 0.5rem 0.625rem 0; font-size: 0.9rem; background: transparent; }
.pdv-search-clear { background: none; border: none; color: #9ca3af; cursor: pointer; padding: 0 0.5rem; font-size: 1.2rem; }
.pdv-scan-btn { width: 44px; height: 44px; border-radius: 0.625rem; border: 2px solid #e5e7eb; background: white; cursor: pointer; display: flex; align-items: center; justify-content: center; color: #374151; flex-shrink: 0; }
.pdv-scan-btn:hover { border-color: #f97316; color: #f97316; }

.pdv-results { flex: 1; overflow-y: auto; }
.pdv-result-relation { font-size: .65rem; color: #7c3aed; margin-bottom: .15rem; }
.pdv-related-footer { padding: .5rem .75rem; color: #64748b; font-size: .75rem; }
.pdv-related-footer p { margin: .25rem 0; }
.pdv-result-row { display: grid; grid-template-columns: 46px minmax(0, 1fr); align-items: center; gap: 0.625rem; padding: 0.5rem 0.75rem; border-bottom: 1px solid #f3f4f6; cursor: pointer; transition: background 0.1s; }
.pdv-result-row:hover { background: #fff7ed; }
.pdv-result-thumb { width: 46px; height: 46px; border-radius: 0.375rem; overflow: hidden; flex-shrink: 0; background: #f3f4f6; border: 1px solid #e5e7eb; }
.pdv-result-img { width: 100%; height: 100%; object-fit: cover; }
.pdv-result-no-img { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-size: 1.1rem; font-weight: 800; color: #9ca3af; }
.pdv-result-left { flex: 1; min-width: 0; }
.pdv-result-name { font-weight: 600; font-size: 0.85rem; color: #111827; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pdv-result-meta { overflow-wrap: anywhere; font-size: 0.72rem; color: #9ca3af; }
.pdv-result-sku { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.65rem; color: #d1d5db; font-family: monospace; }
.pdv-result-right { grid-column: 1 / -1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr) auto 36px; align-items: center; gap: 0.5rem; }
.pdv-result-stock { min-width: 0; overflow-wrap: anywhere; font-size: 0.72rem; font-weight: 700; padding: 0.15rem 0.375rem; border-radius: 0.3rem; }
.stock-ok  { background: #d1fae5; color: #065f46; }
.stock-low { background: #fef3c7; color: #92400e; }
.stock-unknown { background: #fffbeb; color: #92400e; }
.pdv-result-row.is-unavailable { cursor: not-allowed; }
.pdv-result-add:disabled { opacity: .4; cursor: not-allowed; }
.stock-out { background: #fee2e2; color: #991b1b; }
.pdv-result-price { text-align: right; }
.pdv-price-orig { display: block; font-size: 0.82rem; font-weight: 700; color: #1d4ed8; white-space: nowrap; }
.pdv-price-gs { display: block; font-size: 0.68rem; color: #9ca3af; white-space: nowrap; }
.pdv-result-add { width: 28px; height: 28px; border-radius: 50%; border: none; background: #f97316; color: white; font-size: 1.1rem; cursor: pointer; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
.pdv-result-avulso { padding: 0.75rem; font-size: 0.8rem; color: #d97706; border-top: 1px dashed #fcd34d; cursor: pointer; text-align: center; }
.pdv-result-avulso:hover { background: #fffbeb; }
.pdv-search-hint { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 2rem; text-align: center; }
.pdv-search-hint-icon { font-size: 3rem; margin-bottom: 0.75rem; }
.pdv-search-hint p { color: #9ca3af; font-size: 0.88rem; margin: 0.25rem 0; }
.pdv-shortcut-hint { font-size: 0.75rem !important; color: #d1d5db !important; }
kbd { background: #f3f4f6; border: 1px solid #d1d5db; border-radius: 0.25rem; padding: 0.1rem 0.3rem; font-family: monospace; font-size: 0.75rem; }
.pdv-search-loading { padding: 1.5rem; text-align: center; color: #9ca3af; font-size: 0.85rem; }
.pdv-no-results { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 2rem; gap: 1rem; }
.pdv-no-results p { color: #9ca3af; font-size: 0.88rem; margin: 0; }
.pdv-btn-avulso { padding: 0.5rem 1.25rem; background: #fef3c7; color: #92400e; border: 1.5px solid #fcd34d; border-radius: 0.5rem; font-weight: 600; cursor: pointer; }

/* Keep a full-width identity row on phones and split-screen tablets. */
@media (max-width: 420px) {
  .pdv-result-right { grid-template-columns: minmax(0, 1fr) auto 36px; gap: .375rem .5rem; }
  .pdv-result-stock { grid-column: 1; grid-row: 1; justify-self: start; }
  .pdv-stock-location { grid-column: 1; grid-row: 2; }
  .pdv-result-price { grid-column: 2; grid-row: 1 / 3; }
  .pdv-result-add { grid-column: 3; grid-row: 1 / 3; }
}
@media (min-width: 1240px) {
  .pdv-result-row { grid-template-columns: 46px minmax(0, 1fr) auto; }
  .pdv-result-right { grid-column: auto; grid-template-columns: minmax(0, 140px) 110px auto 36px; }
}

/* ── Cart panel (unified) ─────────────────────────────────────────────────── */
.pdv-panel-cart { display: flex; flex-direction: column; overflow: hidden; background: white; }
.pdv-cart-header { display: flex; align-items: center; gap: 0.5rem; padding: 0.75rem 0.875rem; border-bottom: 2px solid #f3f4f6; flex-shrink: 0; }
.pdv-cart-title { font-size: 0.95rem; font-weight: 700; color: #111827; }
.pdv-cart-heading { display: flex; flex-direction: column; flex-shrink: 0; gap: 2px; }
.pdv-cart-count { font-size: 0.75rem; color: #9ca3af; }
.pdv-mode-select { flex: 1; min-width: 0; max-width: 180px; margin-inline: auto; }
.pdv-mode-select :deep(.erp-dropdown__value) { font-size: .8rem; }
.pay-rate-restored { margin: 6px 12px; font-size: .72rem; color: #475569; }
.pdv-cart-clear { background: none; border: none; cursor: pointer; color: #dc2626; font-size: 1rem; padding: 0.2rem; }

/* Scrollable body */
.pdv-cart-scroll { flex: 1; overflow-y: auto; display: flex; flex-direction: column; }


.pdv-cart-items { }
.pdv-cart-item { display: flex; gap: 0.5rem; padding: 0.5rem 0.75rem; border-bottom: 1px solid #f3f4f6; align-items: flex-start; }
.pdv-cart-item.item-avulso { background: #fffbeb; }
.pdv-ci-thumb { width: 40px; height: 40px; border-radius: 0.3rem; overflow: hidden; flex-shrink: 0; background: #f3f4f6; border: 1px solid #e5e7eb; margin-top: 2px; }
.pdv-ci-img { width: 100%; height: 100%; object-fit: cover; }
.pdv-ci-no-img { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; font-size: 0.9rem; font-weight: 800; color: #9ca3af; }
.pdv-ci-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.3rem; }
.pdv-ci-info { display: flex; flex-direction: column; }
.pdv-ci-name { font-size: 0.83rem; font-weight: 600; color: #111827; display: flex; align-items: center; gap: 0.3rem; flex-wrap: wrap; }
.ci-avulso-badge { background: #fef3c7; color: #92400e; font-size: 0.6rem; font-weight: 700; padding: 0.1rem 0.3rem; border-radius: 0.2rem; }
.pdv-ci-meta { font-size: 0.68rem; color: #9ca3af; display: flex; gap: 0.4rem; align-items: center; flex-wrap: wrap; }
.ci-gs-equiv { color: #6b7280; font-style: italic; }
.pdv-ci-controls { display: grid; grid-template-columns: 94px minmax(0,1fr) 32px; align-items: center; gap: 6px; }
.pdv-qty-stepper { display: flex; align-items: center; border: 1.5px solid #e5e7eb; border-radius: 0.4rem; overflow: hidden; }
.qty-btn { width: 30px; min-width: 30px; height: 36px; padding: 0; border: none; background: #f9fafb; cursor: pointer; font-size: 1rem; color: #374151; }
.qty-btn:hover:not(:disabled) { background: #f3f4f6; }
.qty-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.qty-input { width: 32px; min-width: 0; border: none; outline: none; text-align: center; font-size: 0.85rem; font-weight: 600; padding: 0; height: 36px; }
.pdv-ci-price-wrap { display: flex; align-items: center; border: 1.5px solid #e5e7eb; border-radius: 0.4rem; overflow: hidden; min-width: 0; height: 36px; }
.pdv-ci-currency { padding: 0 0.3rem; font-size: 0.68rem; color: #9ca3af; background: #f9fafb; border: 0; border-right: 1px solid #e5e7eb; white-space: nowrap; width: 62px; min-width: 0; height: 36px; font-size: 13px; }
.pdv-ci-price { border: none; outline: none; flex: 1; padding: 0.25rem 0.3rem; font-size: 0.83rem; min-width: 0; }
.pdv-ci-price:focus { background: #fff7ed; }
.pdv-ci-total { font-size: 0.85rem; font-weight: 700; color: #111827; white-space: nowrap; margin-left: auto; }
.pdv-ci-remove { background: none; border: none; color: #dc2626; cursor: pointer; font-size: 1.1rem; padding: 0; }
.pdv-cart-empty { padding: 2rem 1rem; display: flex; flex-direction: column; align-items: center; gap: 0.5rem; color: #9ca3af; }
.pdv-cart-empty-icon { font-size: 2.5rem; }
.pdv-cart-empty p { margin: 0; font-size: 0.88rem; }

.pdv-totals { padding: 0.5rem 0.875rem; background: #f9fafb; border-top: 2px solid #f3f4f6; }
.pdv-total-row { display: flex; justify-content: space-between; font-size: 0.85rem; color: #374151; padding: 0.12rem 0; }
.pdv-discount-row { color: #dc2626; }
.pdv-grand-total { font-size: 1rem; font-weight: 800; color: #111827; border-top: 1px solid #e5e7eb; margin-top: 0.2rem; padding-top: 0.3rem; }
.pdv-total-usd { font-size: 0.7rem; color: #9ca3af; text-align: right; margin-top: 0.1rem; }

/* ── Payment section (inline below cart) ──────────────────────────────────── */
.pdv-payment-section { border-top: 2px solid #e5e7eb; margin-top: auto; }
.pdv-payment-divider { padding: 0.5rem 0.875rem; font-size: 0.78rem; font-weight: 700; color: #374151; background: #f9fafb; border-bottom: 1px solid #f3f4f6; letter-spacing: 0.03em; }

.pay-discount-row { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; padding: 0.5rem 0.875rem; background: #fff; }
.pay-discount-label { font-size: 0.78rem; color: #64748b; white-space: nowrap; }
.pay-discount-currency { width: 78px; flex-shrink: 0; }
.pdv-negative-stock-note { margin: 0.5rem 0.875rem; padding: 0.5rem; border-radius: 0.5rem; background: #fff7ed; color: #9a3412; font-size: 0.78rem; }
.pay-discount-input-wrap { display: flex; align-items: center; border: 1px solid #e2e8f0; border-radius: 0.5rem; overflow: hidden; background: white; }
.pay-validation { margin:4px 14px 8px; color:#b45309; font-size:.75rem; }
.pay-currency-prefix { padding: 0.2rem 0.3rem; font-size: 0.7rem; color: #9ca3af; background: #f9fafb; border-right: 1px solid #e5e7eb; }
.pay-discount-input { color: #047857; font-weight: 600; text-align: right; border: none; outline: none; width: 80px; padding: 0.2rem 0.35rem; font-size: 0.85rem; }

.pay-entries-inline { padding: 0.375rem 0.875rem; }
.pay-entry { display: flex; align-items: center; gap: 0.4rem; padding: 0.3rem 0.4rem; border-radius: 0.4rem; margin-bottom: 0.25rem; background: #f9fafb; }
.pay-entry-method { flex: 1; display: flex; align-items: center; gap: 0.35rem; min-width: 0; }
.pay-method-badge { font-size: 0.68rem; font-weight: 700; padding: 0.1rem 0.3rem; border-radius: 0.25rem; background: #e5e7eb; color: #374151; white-space: nowrap; }
.method-cash_gs  { background: #d1fae5; color: #065f46; }
.method-cash_brl { background: #dbeafe; color: #1e40af; }
.method-cash_usd { background: #fef9c3; color: #713f12; }
.method-cash_eur { background: #ede9fe; color: #4c1d95; }
.method-card     { background: #f0fdf4; color: #166534; }
.method-pix      { background: #ecfdf5; color: #065f46; }
.method-fiado    { background: #fef3c7; color: #92400e; }
.pay-entry-ref { font-size: 0.65rem; color: #9ca3af; overflow: hidden; text-overflow: ellipsis; max-width: 55px; }
.pay-entry-amounts { display: flex; flex-direction: column; align-items: flex-end; }
.pay-orig-amount { font-size: 0.65rem; color: #9ca3af; }
.pay-gs-amount { font-size: 0.8rem; font-weight: 700; color: #111827; }
.pay-entry-remove { background: none; border: none; color: #dc2626; cursor: pointer; font-size: 1.1rem; padding: 0; flex-shrink: 0; }
.pay-empty { font-size: 0.75rem; color: #d1d5db; text-align: center; padding: 0.4rem 0; }

.pay-add-section { padding: 0.5rem 0.875rem; background: #f9fafb; border-top: 1px solid #f3f4f6; }
.pay-add-row { display: flex; gap: 0.3rem; margin-bottom: 0.3rem; align-items: center; }
.pay-select { flex: 1; min-width: 0; }
.pay-select :deep(.erp-dropdown__control) { background: #fff7ed; border-color: #fed7aa; color: #9a3412; }
.pay-select :deep(.erp-dropdown__value) { color: #9a3412; font-weight: 600; }
.pay-input-wrap { flex: 1; min-width: 0; display: flex; align-items: center; border: 1.5px solid #e5e7eb; border-radius: 0.4rem; overflow: hidden; background: white; }
.pay-amount-input { flex: 1; border: none; outline: none; padding: 0.35rem; font-size: 0.85rem; min-width: 0; }
.pay-btn-total { white-space: nowrap; flex-shrink: 0; }
.pay-ref-input { flex: 1; border: 1.5px solid #e5e7eb; border-radius: 0.4rem; padding: 0.35rem; font-size: 0.78rem; outline: none; min-width: 0; }
.pay-btn-add { background: #111827; color: white; border: none; border-radius: 0.4rem; padding: 0.35rem 0.55rem; font-weight: 700; cursor: pointer; font-size: 0.78rem; white-space: nowrap; }
.pay-btn-add:disabled { opacity: 0.5; cursor: not-allowed; }
.pay-rate-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.35rem; font-size: 0.7rem; color: #6b7280; margin-top: 0.2rem; }
.pay-rate-input { width: 95px; min-width: 0; border: 1px solid #e5e7eb; border-radius: 0.3rem; padding: 0.15rem 0.3rem; font-size: 0.75rem; outline: none; }
.pay-converted { font-weight: 700; color: #059669; }

.pay-summary-inline { padding: 0.375rem 0.875rem 0.5rem; border-top: 1px solid #f3f4f6; }
.pay-sum-row { display: flex; justify-content: space-between; font-size: 0.85rem; padding: 0.1rem 0; color: #374151; }
.pay-ok { color: #059669; font-weight: 700; }
.pay-short { color: #dc2626; font-weight: 700; }
.pay-troco-row { font-weight: 700; color: #059669; border-top: 1px solid #e5e7eb; margin-top: 0.15rem; padding-top: 0.25rem; }
.pay-troco { color: #059669; }
.pay-remaining-row { font-weight: 700; color: #dc2626; border-top: 1px solid #e5e7eb; margin-top: 0.15rem; padding-top: 0.25rem; }
.pay-remaining { color: #dc2626; }

/* Sticky confirm button */
.pdv-pay-area { padding: 0.625rem 0.75rem; flex-shrink: 0; border-top: 2px solid #e5e7eb; background: white; }
.pay-confirm-btn { width: 100%; padding: 0.8rem; border: none; border-radius: 0.75rem; background: linear-gradient(135deg, #16a34a, #15803d); color: white; font-size: 0.95rem; font-weight: 800; cursor: pointer; transition: opacity 0.15s; }
.pay-confirm-btn:hover:not(:disabled) { opacity: 0.9; }
.pay-confirm-btn:disabled { opacity: 0.45; cursor: not-allowed; background: #6b7280; }

/* ── Toast ────────────────────────────────────────────────────────────────── */
.pdv-toast { position: fixed; bottom: 1.5rem; left: 50%; transform: translateX(-50%); padding: 0.6rem 1.25rem; border-radius: 2rem; font-size: 0.85rem; font-weight: 600; z-index: 9999; pointer-events: none; white-space: nowrap; box-shadow: 0 4px 16px rgba(0,0,0,0.15); }
.toast-success { background: #111827; color: white; }
.toast-error   { background: #dc2626; color: white; }
.toast-fade-enter-active, .toast-fade-leave-active { transition: all 0.25s; }
.toast-fade-enter-from, .toast-fade-leave-to { opacity: 0; transform: translateX(-50%) translateY(8px); }

/* ── Mobile ───────────────────────────────────────────────────────────────── */
@media (max-width: 768px) {
  .mobile-only { display: flex; }
  .pdv-layout { grid-template-columns: minmax(0,1fr); grid-template-rows: minmax(0,1fr); }
  .pdv-panel-products, .pdv-panel-cart { min-height: 0; }
  .mobile-hidden { display: none !important; }
  .pdv-panel-products, .pdv-panel-cart { border-right: none; }
  .pdv-result-stock { white-space: normal; }
  .pdv-stock-location { cursor: pointer; }
  .pdv-rate-btn { padding: 0.25rem 0.4rem; }
  .pdv-rate-pill { font-size: 0.72rem; }
}
@media (max-width: 600px) {
  /* A single action stays next to "< PDV" even on narrow phones. */
  .pdv-root :deep(.erp-module-header) { flex-wrap: nowrap; gap: 8px; padding: 10px 12px; margin-bottom: 0; }
  .pdv-root :deep(.erp-module-header__heading) { flex: 0 0 auto; gap: 4px; }
  .pdv-root :deep(.erp-module-header__actions) { flex: 1 1 auto; min-width: 0; margin-left: 0; flex-wrap: nowrap; justify-content: flex-start; }
  :is(#app, body) .pdv-root .pdv-rate-btn { flex: 0 1 auto; min-width: 0; gap: 4px; white-space: nowrap; padding-inline: 6px; }
}
@media (max-width: 380px) {
  .pdv-rate-label-full { display: none; }
  .pdv-rate-label-short { display: inline; }
  .pdv-root :deep(.erp-module-header) { gap: 4px; padding-inline: 8px; }
  .pdv-rate-pill { font-size: 0.64rem; }
  :is(#app, body) .pdv-root .pdv-rate-btn { gap: 2px; padding-inline: 4px; }
}
.pdv-ci-line-summary { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.pdv-ci-line-summary .pdv-ci-total { font-size: .78rem; }
.pdv-ci-price { width: 100%; height: 36px; box-sizing: border-box; }
.pdv-qty-stepper input::-webkit-inner-spin-button { -webkit-appearance: none; }
.pdv-qty-stepper input { appearance: textfield; -moz-appearance: textfield; }
.pdv-results-label { font-size: .75rem; color: #64748b; margin: 0; padding: 10px 12px 4px; }
.pay-add-row { flex-wrap: wrap; }
.pay-ref-input { flex-basis: 100%; order: 2; }
.pdv-ci-controls .pdv-ci-remove { align-self: center; }
@media (max-width: 380px) {
  .pdv-ci-thumb { width: 30px; height: 30px; }
  .pdv-cart-item { padding-inline: 8px; gap: 6px; }
  .pdv-ci-controls { grid-template-columns: 86px minmax(0,1fr) 32px; gap: 4px; }
  .qty-btn { width: 28px; min-width: 28px; }
  .qty-input { width: 28px; }
  .pdv-ci-currency { width: 57px; }
}
.pdv-rates-status { padding: 6px 12px; font-size: 12px; color: #92400e; background: #fffbeb; display: flex; align-items: center; gap: 8px; }
</style>
