# Arquitetura e mapa do código

## Organização

Monólito modular: Vue 3/TypeScript/Pinia no frontend, FastAPI/Pydantic/SQLAlchemy no
backend e PostgreSQL como estado persistente. Os endpoints usam serviços e/ou sessões
SQLAlchemy diretamente; não há uma camada universal de repositórios, Redis ou Celery.

- `frontend/src/main.ts` inicia Vue, Pinia, router e i18n; `App.vue` contém as telas e notificações.
- O frontend usa Node 22 e Vue I18n 11 em Composition API (`legacy: false`).
  A atualização pontual da tradução corrige os avisos
  [GHSA-83rm-6c8r-g728](https://github.com/advisories/GHSA-83rm-6c8r-g728) e
  [GHSA-8rc2-428q-7ww3](https://github.com/advisories/GHSA-8rc2-428q-7ww3),
  sem desativar a auditoria de dependências nem migrar os demais componentes Vue.
- `frontend/src/components/ModuleHeader.vue` padroniza os cabeçalhos dos módulos:
  voltar, título e ações compactas que se reorganizam no celular. As ações e suas
  permissões continuam nas telas. Dashboard e login mantêm composição própria;
  textos de orientação operacional ficam no conteúdo, fora do cabeçalho.
- `frontend/src/assets/buttons.css` define os botões de ação: `erp-button` com
  variantes `--primary`, `--secondary`, `--danger` e `--ghost`; `--sm` para ações
  compactas e `--icon` para ícones. Cor, tipografia, foco e desabilitado são centrais,
  inclusive em modais teleportados. Layout e visibilidade responsiva pertencem à tela.
  Abas, opções, filtros e cards clicáveis usam `erp-control`, conservando indicação
  de seleção e formato próprios. A navegação de conta e os dropdowns têm estilo próprio.
- `frontend/src/router/index.ts` declara rotas, autenticação e restrições de ADMIN/GERENTE na navegação.
- `/configuracoes` reúne os controles de tickets de impressão para Lucas; o link fica no rodapé do dashboard e a rota exige o perfil proprietário.
- `frontend/src/assets/dialogs.css` e `directives/erpDialog.ts` padronizam as janelas:
  tamanhos, cabeçalho/rodapé, corpo rolável, foco e empilhamento. Os handlers de negócio
  pertencem ao módulo; ver [Modais e formulários](UI_MODAIS.md).
- `frontend/src/stores/currency.ts` centraliza as taxas atuais e normaliza decimais
  da API. Dashboard/PDV compartilham `components/currency/ExchangeRateModal.vue`;
  o gestor de câmbio atualiza o mesmo estado. Taxas negociadas em pagamentos são snapshots.
- `frontend/src/services/api.ts` centraliza Axios e os contratos dos módulos; `salesBi.ts` isola o BI.
- `backend/app/main.py` registra routers, CORS, tratamento de erros, migrações e processos de fundo.
- `backend/app/config.py` lê ambiente/`.env`; `database.py` configura engine, Base e sessões.
- `backend/app/dependencies.py` verifica JWT, sessão persistida, versão de acesso e usuário ativo; fornece as permissões aos endpoints.
- `backend/app/models/`, `schemas/`, `api/endpoints/`, `services/` representam persistência, contratos, transporte e regras.

## Onde alterar cada módulo

| Módulo | Frontend | API (prefixo `/api`) | Serviços/modelos principais |
| --- | --- | --- | --- |
| Login | `LoginView`, `stores/auth` | `auth` | `models/usuario`, `dependencies` |
| Acesso/auditoria | `AccountView`, `UserManagementView`, `AuditView`, `services/activity` | `auth`, `access` | `access_policy`, `user_sessions`, `user_audit`, `models/access`, CLI `user_access_setup` |
| Notificações | `NotificationsView`, `components/notifications`, `stores/notificationCenter`, `notifications-sw.js` | `notifications`, `notifications/push` | `notifications`, `notification_events`, `notification_push`, `notification_worker`, modelos de caixa/fila |
| Estúdio de produtos | `ProductStudioView`, `ProductPhotoAssistant` | `product-studio`, `product-photo` | `product_studio`, `product_photo`, arquivo OneDrive opcional e tabelas de lotes/imagens |
| Conferência diária | `QualityPanel`, `QualityReport`, `services/systemQuality` na Auditoria | `quality` | `quality_checks`, `quality_summary`, `system_quality`, `quality_worker`, modelos próprios |
| Dashboard | `DashboardView`, `components/dashboard/*` | Resumos dos módulos | API de cada card; BI usa snapshots |
| Estoque | `views/inventory/`, `components/inventory/`, `stores/inventory` | `inventory`, `ocr`, `product-photo` | `product_photo`, `inventory_service`, `inventory_history`, `inventory_deletion`, `inventory_diagnostics`, `ocr_service`, `models/inventory`, `label_template` |
| Etiquetas internas | `ProductLabelsView`, `services/productLabels` | `inventory-labels`, agente `printing` | `product_labels`, `PrintDevice`/`PrintJob`, `AgenteEtiquetas.ps1` RAW/ZPL |
| Reposição da loja | `InventoryReplenishmentView`, `services/inventoryReplenishment` | `inventory-replenishment` | `inventory_replenishment`, `inventory_service`, `product_labels`, movimentos e fila existentes |
| Análise de grades por IA | `GradeAiModal`, `services/inventoryGradeAi` | `inventory/grades` | `inventory_grade_analysis`, `vision_provider`; prévia assinada e recibo em `AuditEvent` |
| Pedidos/clientes | `PedidosView`, `ClientesView`, componentes de pedidos/clientes | `pedidos`, `clientes`, `tags` | `models/pedido`, `cliente`, `pedido_tag`, `pedido_anexo` |
| Rastreio | `RastreamentoView`, `RastreamentoCard`, `stores/rastreamento` | `rastreamento` | `wonca_service`, `rastreamento_sync`, `models/rastreamento` |
| Equipe/folgas | `VendorManagement`, `FolgasCard`, `FolgasCalendarAdvanced` | `vendedores` | `models/vendedor`, `funcionario`, `folga`, `assistant_schedule` |
| Vendas operacionais | `VendasView`, `VendasImportCard` | `vendas`, `excel-import`, `dashboard` | `excel_import_service`, `models/venda` |
| Câmbio/transferências | `ExchangeRateManagement`, `stores/currency` | `exchange-rates`, `money-transfers`, `cambistas` | `thais_transfer_service`, modelos financeiros |
| PDV/fiado | `PDVView`, `SalesManagementView`, `FiadoView`, `components/pdv/`, `stores/pdv` | `pdv` | `models/pdv`, `pdv_management`, `inventory_service` para baixas/devoluções |
| Endereços/impressão | `AddressesView`, `components/addresses/` | `address-manager`, `printing` | `address_book`, `address_identity`, `address_usage`, `address_manager`, `assistant_printing`, `postal_codes`, modelos `address_book`/`printing` |
| Etiquetas | Aba SuperFrete em `AddressesView` | `freight` | `superfrete`, `superfrete_errors`, `assistant_freight`, `freight_recovery`, `freight_labels`, `freight_webhook` |
| Assistente | `AssistantView` | `assistant` | `assistant_*`, `models/assistant` |
| BI OneDrive | `SalesBiView`, `services/salesBi` | `sales-bi` | `sales_bi`, `sales_bi_parser`, `sales_bi_onedrive`, `sales_bi_sync`, `sales_bi_schedule` |

Nomes da tabela referem-se a arquivos em `frontend/src` e `backend/app`. O contrato
completo e atualizado é `/openapi.json`, gerado a partir dos routers, não uma lista
copiada manualmente para o README. Endpoints históricos continuam disponíveis enquanto
não houver uma migração explícita de seus consumidores.

## Processos e horários

| Processo | Entrada | Execução |
| --- | --- | --- |
| API | `uvicorn app.main:app` | Requisições HTTP e ciclo `lifespan` |
| Assistente | `assistant_worker.main` | Thread quando `ASSISTANT_EMBEDDED_WORKER=true`, ou CLI separada |
| WhatsApp da equipe | `tools/eleven-whatsapp-agent/src/main.mjs` | Worker Node separado; sessão em disco, pull HTTPS autenticado, sem porta de entrada |
| Recuperação de etiquetas | `services.freight_labels.main` | Thread da API, independente do assistente |
| BI | `services.sales_bi_sync.main` | Thread da API; leitura às 18h Brasília ou pedido manual no banco |
| Atualização de rastreios | `_job_atualizar_rastreamentos` | APScheduler, às 19h Brasília |
| Notificações | `services.notification_worker.main` | Thread com agendamentos Brasília e fila persistida de Web Push |
| Estúdio de produtos | `services.product_studio.main` | Thread opcional, fila persistida, uma geração global por vez, sem chamadas pagas ao consultar |
| Conferência do sistema | `services.quality_worker.main` | Thread com leitura limitada às 08h30 Brasília e pedidos de Lucas |
| Impressão | `tools/eleven-print-agent/Agente.ps1` | PowerShell na sessão do Windows da loja |
| Tickets macOS | `tools/eleven-ticket-agent-macos/main.swift` | LaunchAgent na sessão do iMac; HTTPS → TCP local ESC/POS |

Use uma instância/processo Uvicorn no arranjo atual. As filas do assistente/frete/BI
têm mecanismos de concorrência no PostgreSQL. O agendamento local de rastreios
usa uma trava consultiva no PostgreSQL e registra o dia concluído em `scheduled_runs`,
evitando uma segunda execução durante deploys sobrepostos. Falha antes de registrar
a conclusão pode repetir consultas ao provedor, sem autorizar pagamentos ou impressões.
Isso não torna toda a aplicação pronta para escala horizontal: arquivos temporários,
capacidade do banco, migrações e processos embutidos ainda precisam ser avaliados.
O ciclo de desligamento sinaliza as threads e aguarda sua conclusão por prazo limitado.

## Caminhos de dados

**Conversa:** webhook validado → identidade ERP → mensagem persistida → worker →
DeepSeek/ferramentas → resposta ou prévia → confirmação humana → execução → fila de
entrega. `assistant_channels` isola os provedores; `assistant_tools` declara e despacha
ferramentas; `assistant_controls` vincula botões e confirmações às ações corretas.
`assistant_events` é importado por efeito de registro do evento transacional; não removê-lo
porque a variável importada não é referenciada diretamente.

**WhatsApp Web:** Baileys → ponte HTTPS autenticada → `AssistantMessage` no canal
`whatsapp_web` → mesmo núcleo do assistente. Respostas saem de `AssistantDelivery`
por retirada e autorização antes do envio. Autores, conversas, grupos e permissões
são revalidados; Twilio e Telegram conservam suas filas e contextos. QR temporário
é exclusivo do administrador. Sessão/diário SQLite ficam no disco do worker;
nenhum endpoint público controla o WhatsApp. Ver [guia](WHATSAPP_EQUIPE.md).

**Endereço:** `address_identity` normaliza a identidade; `address_book` reutiliza ou
cria cadastro; `address_usage` reúne utilizações. `merged_into_id` preserva IDs antigos.
Snapshots de frete/impressão mantêm os dados usados na ocasião, mesmo após editar a agenda.

**Impressão:** `print_devices` identifica agentes; `print_jobs` mantém estado/idempotência;
`print_senders` e `print_layouts` definem remetentes/modelos. O agente consulta trabalhos,
baixa o PDF por autorização própria, chama Sumatra e comunica resultado. Estado incerto
não provoca reimpressão automática. Documentos avulsos têm um caminho temporário distinto
em `assistant_documents`, sem guardar conteúdo no banco.

**Conferência impressa de estoque:** `inventory_count_list` consulta somente os
metadados dos IDs selecionados e assina uma prévia dos saldos por local. A
confirmação cria `print_jobs.source=inventory_list` para dispositivos A4
`documents/windows`, com chave idempotente e snapshot imutável. O PDF pode ser
regerado após a limpeza dos bytes pelo agente; não entra no histórico de
Endereços e não modifica o estoque. Ver [fluxo e limites](ESTOQUE_OCR.md#lista-impressa-para-conferência-física).

**Tickets PDV:** `services.pdv_receipts` persiste snapshot/solicitação na transação
da venda e gera PDF ao recolher. `print_devices.purpose` separa `documents` de
`tickets`; índice parcial admite um destino automático. A revisão da venda define
a chave do original; cópias têm chave própria e referência ao original. O agente
Windows possui pastas/credenciais independentes e confere mídia antes de imprimir.
Endpoints de recibo aplicam `sales_query`; configuração/credencial exigem Lucas.
`print_devices.driver` separa Windows de `escpos_tcp`; a preparação macOS cria um
destino inativo para vendas, testado antes da troca atômica. `print_jobs.claim_key`
permite recuperar respostas perdidas sem recolher outro trabalho. O agente nativo
guarda token no Chaves e diário durável antes do envio; usa o mesmo PDF em espanhol.
Ver [instalação, reconexão e limites macOS](IMPRESSAO_MACOS.md).

**Pedidos com reserva:** `order_reservations` mantém linhas de catálogo por local,
recebimentos e operações idempotentes em `pedido_items`, `pedido_payments` e
`pedido_operations`. Os contadores `Item.reserved_loja/deposito` são atualizados
com a reserva sob locks ordenados, preservando os saldos físicos. Propriedades
`available_*` são expressões SQL, sem consulta individual por produto. Movimentações
compartilhadas impedem consumir a reserva de outro pedido. A conclusão libera a
própria reserva e usa `create_sale_record` na mesma transação, ligando um único PDV.
O estado comercial é separado de `Pedido.status`, usado por rastreios/logística.

Condicionais liberam a reserva e registram a saída física na entrega; as linhas
mantêm quantidade original e devolvida. O acerto usa apenas as peças retidas e
créditos líquidos do ledger bloqueado, sem outra saída física. Reembolsos parciais
imutáveis em `pedido_payment_refunds` preservam valores originais e arredondamento
por moeda. A confirmação exige versão; duplicatas de entrega/devolução/acerto
retornam a mesma operação. Arquivamento usa prévia com fingerprint e recibo
durável em `pedido_archive_operations`; não altera vínculos, pagamentos ou estoque.

**Ticket de separação:** `order_tickets` cria `print_jobs.source=order_reservation`
somente após confirmação, com snapshot imutável e chave de solicitação. A fila
`tickets`, o agente macOS e sua saída ESC/POS de 80 mm são reutilizados; A4 e
Zebra de etiquetas continuam em seus próprios perfis. O PDF é uma página contínua
com cliente, vendedor, data/hora de Brasília, peças, recebido/saldo e QR do pedido.
Não comprova venda nem provoca recebimento. Uma cópia pendente/buscada bloqueia
outra cópia do mesmo pedido. Não há impressão física em testes automatizados.

**Etiquetas de produtos:** `/inventory/labels` resolve seleção de itens/grades/lotes com
projeção de metadados sem fotos; confirmação cria jobs/snapshots por variação.
`purpose=product_labels` isola a Zebra de tickets e A4. Coleta usa chave persistente,
ZPL 60 × 30 mm gerado no servidor e envio RAW USB pelo agente Windows, sem Sumatra.
Falhas incertas não são reenviadas. Ver [guia](ETIQUETAS_PRODUTOS.md).
O editor visual usa desenhos validados em `print_layouts` (`product-<id>`), com
revisão concorrente e snapshot completo por job v5. Rascunhos/prévias não enfileiram
impressões. Papel, área branca do QR e identidade são validados no backend;
gráficos continuam limitados aos mesmos 480 × 240 pontos do agente existente.

**Frete:** `freight_orders` registra cotação/compra/etiqueta. Webhooks assinados apenas
agendam consulta autenticada. `freight_labels` recupera PDFs atrasados, persiste o documento,
enfileira impressão única e notificação; não repete pagamentos. `freight_recovery`
retenta cotações e criações comprovadamente recusadas, concilia criações incertas
pela identificação do pedido e devolve a confirmação do preço ao usuário.

**BI:** links configurados → OneDrive somente leitura → resultados XLSX salvos → parser →
`SalesBIWorkbook.snapshot` → agregação → frontend. Uma escolha por mês elimina sobreposição
entre atual/arquivo. `SalesBIConfig` contém fontes, agendamento, pedido manual e concessão
temporária de execução. Não passa pelo cadastro `Venda` ou pelo PDV.
`sales_bi_entry_parser` extrai linhas e `sales_bi_entries` agrega lançamentos/horários.
O filtro financeiro pessoal é aplicado antes de agregações ou paginação.

**Comprovante:** imagem Telegram autorizada → validação em memória → visão DeepSeek/Anthropic →
prévia com códigos/verificação → confirmação → rastreios e vínculos explícitos.
`receipt_vision` e `receipt_tracking` isolam leitura e gravação. Cadastro web e bot
compartilham locks por código normalizado; uma corrida não gera outro rastreio.

**Auditoria:** identidade autenticada → contexto da sessão SQLAlchemy → eventos das
mutações na mesma transação, além dos eventos de autenticação. Consultas/requisições
genéricas não geram eventos e o acompanhamento de navegação está desativado.
`AuthSession` controla revogação; `ActivitySpan` conserva somente os dados históricos.
`audit_groups` agrega por venda ou ID exato da operação, com paginação dos detalhes
sem apagar eventos. Novas mutações conservam somente contexto estrutural da venda
ou produto/saldos para descrever as movimentações. `business_time` e o formatador
frontend `utils/datetime` convertem instantes UTC para Brasília; dias de calendário
e horários locais dos provedores têm contratos distintos, sem reescrever históricos.

O assistente usa `assistant_name_search` como alternativa limitada a um erro de
letra em nomes, apenas depois da busca exata. Rastreios e endereços consultam dados
atuais, preservam filtros/permissões e indicam candidatos em vez de inferir identidade.


## Entidades que não são intercambiáveis

- `Usuario`: autenticação e perfil; `Vendedor`: vendas, identidade BI (`sales_seller`), apelidos e agenda; `Funcionario`: dados funcionais.
- `Cliente` e `PdvCliente`: cadastros separados, com IDs e relações próprios.
- `Venda`, `PdvSale` e `SalesBIWorkbook`: lançamento operacional, caixa/estoque e visão de planilha.
- `AssistantNote`: ocorrência confirmada; `AssistantAction`: autorização/execução de uma ação real.
- `AssistantKnowledge`: catálogo de capacidades e apelidos; não é cache de saldos ou rastreios.
- `SavedAddress`: endereço reutilizável; `PrintJob` e `FreightOrder`: utilizações independentes.

## Permissões e segredos

O frontend restringe navegação, mas a autorização efetiva deve estar no backend.
Somente Lucas tem ADMIN. Escopo financeiro pessoal é independente da permissão
operacional GERENTE; não é suficiente esconder filtros no frontend. Veja
[Acesso e auditoria](ACESSO_AUDITORIA.md).
Endereços e BI exigem ADMIN/GERENTE; administração do assistente, dispositivos e fontes
exige ADMIN. Cada identidade do bot se vincula a um usuário ERP e pode registrar apenas
se habilitada. Nem todo usuário com acesso ao grupo pode executar uma ação.

Chaves externas ficam no backend. Variáveis `VITE_*` são incorporadas ao JavaScript público
no build e nunca devem conter tokens. Credenciais do agente são protegidas no Windows e
armazenadas como hash no servidor. Segredo de webhook SuperFrete persistido usa cifra ligada
à `SECRET_KEY`; não rotacionar essa chave sem plano para os dados dependentes.

### Identidade entre módulos

`customer_identity` compartilha a resolução de clientes, endereços e contas PDV,
com documentos tipados de `customer_documents`, nomes e contatos/endereço corroborados.
Identidades ambíguas ficam para revisão, sem criar outra pessoa definitiva; nomes e
documentos dos aliases confirmados reconhecem o principal. Não reescreve snapshots. `customer_reconciliation` associa registros históricos sob locks;
rastreios desconhecidos não geram clientes. `address_usage.history_for_ids` serve a
agenda e a ficha do cliente com as mesmas operações originais. `vendor_activity` reúne
BI e calendário por identidade persistida, aplicando a autorização financeira antes de
agregar. A CLI `app.customer_reconciliation` é uma entrada operacional ativa.
`customer_maintenance` permite consolidar uma seleção de 2 a 20 clientes, com principal,
prévia única e confirmação adicional de divergências. Preserva as origens como aliases e
transfere apenas vínculos; contas PDV e saldos continuam separados. A busca SQL de
`customer_search` inclui documentos e aliases sem trazer o diretório inteiro à memória. A CLI
`app.customer_maintenance` exige simulação e token do plano antes de aplicar; não
participa do deploy nem realiza fusão automática por nomes semelhantes.

O worker `wonca` mantém uma inbox durável de webhooks assinados e reconcilia somente
as inscrições próprias no provedor, com pausa noturna e prazo de 30 dias. É separado
do job diário de rastreio, que ignora esses códigos. A ativação é exclusiva de Lucas
em Configurações; migração e inicialização não geram consumo. Veja
[Monitoramento Wonca](RASTREAMENTO_WONCA.md).

## Padrão da interface

### Aplicativos móveis

O piloto Capacitor incorpora o mesmo Vue em `frontend/android` e `frontend/ios`.
`mobile:sync` usa `dist-mobile`, separado do build web; não carrega uma URL remota
com acesso à ponte nativa. `nativeSessionVault`, `nativeRuntime`, `nativeScanner`,
`nativeFiles` e `nativePush` isolam os recursos do aparelho. O backend aceita as
origens locais previstas e continua validando cada operação. Transporte APNs/FCM
é aditivo e nasce desabilitado. Não existe réplica offline do banco neste piloto.
Veja [aplicativos móveis](APLICATIVOS_MOBILE.md) para assinatura, distribuição e
limitações reais; plugins/credenciais não alteram as filas de impressão existentes.

### Componentes web

Tokens, controles, modais, carregamentos, referências e contratos de evolução estão
no [guia de design e interação](DESIGN_SYSTEM.md). O frontend verifica todos os
templates com `npm run audit:ui`, além dos testes, tipos e build.
