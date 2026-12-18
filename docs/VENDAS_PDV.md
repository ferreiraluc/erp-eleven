# Gestor de Vendas do PDV

## Atendimentos, orçamentos e pedidos no mesmo PDV

O botão **+**, identificado como **Novo atendimento** para acessibilidade, abre outro
carrinho independente (até 12 por aparelho). Cada balão tem seu próprio **×**,
inclusive para fechar um atendimento em segundo plano sem trocar o carrinho ativo.
As abas mostram o cliente e a quantidade; alternar preserva produtos, desconto,
cliente, pagamentos digitados e o formulário em andamento. Fechar uma aba com
itens pede confirmação; operações sem resposta confirmada não podem ser fechadas.
A conclusão do atendimento A não limpa o carrinho B.

Rascunhos são guardados em `sessionStorage`, por usuário/perfil e aba do navegador,
sem fotos nem cópia de saldo operacional. Recarregar recupera o rascunho, mas
confirma os saldos em uma consulta limitada a 200 produtos. Logout, mudança de
conta/permissão ou token novo limpa o estado em uso. Expiração da sessão às 21h
continua valendo. Não é sincronização entre aparelhos nem venda offline: use
**Salvar orçamento / pedido** para guardar o trabalho no servidor. Falha no
armazenamento local exibe um aviso; nesse caso não feche o app antes de salvar.

O seletor **Tipo do atendimento** fica entre o título/contador do carrinho e a
lixeira, com rótulo compacto e opções completas no dropdown, também no celular:


- **Venda no PDV:** mantém a conclusão com pagamento e ticket automático.
- **Orçamento · sem reserva:** salva o resumo com preços, desconto, observações
  e cliente opcional; não recebe pagamentos, não reserva nem baixa estoque.
  Pagamentos apenas digitados são descartados da gravação após confirmação.
- **Pedido · reservar peças:** exige cliente cadastrado e reserva os produtos por
  local ao salvar. Pode gravar sinais/recebimentos parciais efetivos, sem concluir
  a venda. A quantidade física só muda na conclusão ou entrega em condicional.

**Pedidos → Separar produtos**, **Editar no PDV** e **Receber no PDV** usam o mesmo
componente de produtos/carrinho, com câmera, avulsos, quantidades, moedas, preços,
desconto e pagamentos. Itens de catálogo mantêm quantidade inteira; avulsos
admitem até três casas decimais e não movimentam inventário. Pedidos e orçamentos
aceitam até 200 linhas. O cadastro logístico antigo permanece separado.

Depois de salvar, **PDF e detalhes salvos** oferece baixar/compartilhar o ticket
ou confirmar sua impressão na fila de tickets existente. O orçamento vem marcado
como tal, sem declaração de pagamento/reserva, com preços e total em dólares.
O PDF é um ticket de 80 mm; o limite de comprimento de 991 mm continua valendo.
Pedido e orçamento usam o mesmo renderizador da nota de venda: logo, fontes,
margens, divisórias, itens e totais. Mudam a identificação e o bloco de pagamentos,
que distingue orçamento sem recebimento, antecipações líquidas e saldo pendente.
O QR continua abrindo o pedido; não se apresenta como código de uma venda concluída.
Salvar não imprime automaticamente e não dispara uma venda.

Um orçamento pode virar reserva pelo seletor ou venda pela confirmação de
pagamento. Reserva existente não volta silenciosamente a orçamento. Pedidos
pagos parcialmente não podem trocar de cliente nem ficar abaixo do recebido.
Os pagamentos anteriores aparecem separados dos novos, preservam moeda/câmbio/
data e são aproveitados uma única vez. Fiado não quita pedidos. Devoluções de
pagamento continuam no histórico, com confirmação de Lucas.

A cotação em dólares do pedido fica congelada. Itens, preços e desconto continuam
editáveis no próprio PDV antes da conclusão. Os novos recebimentos usam o mesmo
formulário, conversões e ajuste limitado de centavos do PDV; a diferença exata fica
registrada no preço/desconto do item. Não existe tolerância geral para vender sem
cobrir o total. Cartão opcional segue `valor / 0,94`; troco só pode vir de dinheiro
na conclusão, e um recebimento parcial salvo não pode exceder o saldo.

`POST /api/pedidos/atendimento` grava carrinho e recebimentos ou conclui a venda
em uma única transação, com versão esperada, confirmação e chave idempotente.
O aparelho conserva a solicitação exata quando a resposta se perde; **Conferir
solicitação** recupera a operação sem repetir efeitos. Conflito de versão oferece
recarregar o pedido, com confirmação de descarte das alterações locais.

A venda comum também aceita `request_id` em `POST /api/pdv/sales`: chave única,
fingerprint e lock transacional impedem duplicação em retries ou abas copiadas.
**Conferir venda** repete apenas o payload congelado da confirmação anterior.
Clientes antigos sem chave permanecem compatíveis. Nenhuma dessas recuperações
é enviada automaticamente, e outra identidade/payload não pode reutilizar a chave.

A migração aditiva `e3n4o5p6q7r8` conserva pedidos/vendas existentes e acrescenta
orçamentos, avulsos, desconto por linha, quantidade decimal para avulsos e a chave
da confirmação da venda. Testes PostgreSQL cobrem migração, reservas/pagamentos
concorrentes e duas confirmações do mesmo pedido/atendimento. Testes de frontend
cobrem troca de carrinho, refresh, logout, parâmetros financeiros congelados e
resposta perdida. Não foram usados pagamentos ou impressões de produção em QA.
Veja também [Pedidos, reservas e pagamentos](CLIENTES_PEDIDOS_RASTREIOS.md).

## Entrega em condicional

Em um pedido separado, **Entregar em condicional** confirma a saída física das
peças sem criar uma venda. O ticket de controle identifica cliente, vendedor,
data/hora e saldo pendente. **Receber peças de volta** registra as quantidades
devolvidas no local original e recalcula o total com o desconto proporcional
congelado na entrega. Somente as peças mantidas seguem para a venda no PDV, sem
uma segunda baixa de estoque. A condicional não é fiado.

É possível registrar sinais ou pagamentos parciais enquanto o cliente escolhe.
Se uma devolução deixar crédito para o cliente, a venda fica bloqueada até Lucas
conferir e registrar o reembolso externo. A prévia informa o valor na moeda
original, incluindo a parcela correspondente da taxa de cartão. O ERP não executa
estornos na operadora. A devolução de todas as peças e valores encerra o pedido
como **Devolvida**, sem criar venda.

## Ticket automático no caixa

Lucas configura **Configurações → Impressora de tickets** para o agente Windows/Zebra ou prepara a
**3nStar RPT006W no iMac**, com agente nativo e bobina contínua de 80 mm.
A troca exige teste físico confirmado e fila antiga concluída; preparar o Mac
não desativa a Zebra. Instalação e recuperação: [Tickets macOS](IMPRESSAO_MACOS.md).
Ao ativar, **Confirmar e imprimir** grava a venda e uma solicitação de ticket na
mesma transação, inclusive em vendas pelo celular. Sem ativação, o recibo continua
disponível para impressão neste aparelho/PDF. Não depende de IA nem de AirPrint.

O recibo mostra fila, processamento, envio ou resultado incerto. Atualizar estado
não imprime; outra cópia exige confirmação e respeita a identidade da venda, o
escopo do vendedor e a chave de repetição. Vendas estornadas, anuladas ou devolvidas
exibem essa situação e as quantidades/valores devolvidos no comprovante. Não são
apresentadas como uma venda normal. O ticket conserva o snapshot da revisão enviada.
Alterações posteriores não reimprimem automaticamente.

O botão **Outra cópia** permanece visível enquanto há um ticket na fila ou em
processamento, mas fica desabilitado com explicação para evitar duplicação. Com
o modal visível e conexão disponível, o estado pendente é consultado
automaticamente; voltar ao aplicativo também permite atualizar a consulta. Isso
somente lê a fila: não cria nem repete uma impressão. Ao concluir o envio, o botão
é habilitado para a confirmação habitual. Sem confirmação de estado atual, a
interface pede atualização antes de permitir nova cópia. O aceite da conexão
da impressora continua sem comprovar a saída física do papel.
Se a resposta de uma solicitação de cópia se perder, o modal conserva a chave
da tentativa e oferece **Retomar solicitação anterior**, com confirmação
explícita. Consultar o estado ou cancelar a confirmação não gera uma nova chave.
Uma tentativa já aceita não imprime novamente; uma tentativa que não chegou ao
servidor ainda pode ser aceita ao retomá-la. Não há reenvio automático.

Filas A4 e tickets permanecem separadas. Para bobina contínua de 80 mm, selecione
**Bobina contínua** em Configurações → Impressora de tickets: uma página com altura calculada (até 991 mm),
sem separação em etiquetas. Requer agente Windows 2026.10.14.3. Etiquetas fixas
continuam disponíveis; trocar formato exige fila vazia. Instalação,
limites e migração futura ao Mac: [Impressão](IMPRESSAO_WINDOWS.md#tickets-do-pdv--zebra-zd220-14102026).

A página **Vendas** (`/vendas-pdv`) fica nas ações rápidas do dashboard, ao lado de
Nova Venda. Consulta exclusivamente `PdvSale`. `/vendas` conserva os lançamentos
operacionais antigos; `/bi-vendas` conserva as planilhas. Nenhuma destas operações
altera Excel, cria conciliações automáticas ou soma receitas entre fontes.

Lucas pode usar **Notificar vendedor** na listagem ou nos detalhes de uma venda.
O código e o vendedor são preenchidos no formulário de aviso, com prévia antes
do envio. **Notificar sobre produto** nos itens vinculados sugere a ficha daquele
produto como destino; **Ver produto** abre essa consulta diretamente. Para uma
venda com avulsos, o formulário permite escolher um produto de referência do
catálogo, sem vincular nem alterar a venda. Respostas e motivos desses avisos
ficam na notificação; correções financeiras continuam no fluxo confirmado da
venda. Detalhes e permissões: [Notificações](NOTIFICACOES.md).

**Ver venda** no histórico do cliente abre os detalhes no gestor por um vínculo
`/vendas-pdv?sale_id=…`, inclusive para vendas fora da página atual. Fechar o modal
remove apenas esse parâmetro; voltar/avançar no navegador acompanha a seleção.
A API de detalhes continua conferindo o acesso do vendedor. O atalho não concede
edição, estorno ou exclusão: essas operações continuam exclusivas do Lucas, com
prévia, confirmação e idempotência.

## Busca e listagem no celular e iPad

A listagem começa com um resumo compacto e o botão **Buscar e filtrar**. O botão
abre os campos em um painel abaixo dele; **Ler ticket** continua acessível na mesma
barra. Em paisagem ou com teclado aberto, o painel se reposiciona dentro da área
visível, com rolagem própria e ações no rodapé. Digitar ou escolher filtros prepara
uma consulta: **Filtrar** aplica os valores, volta à primeira página e recolhe o
painel. Fechar por Escape, pelo botão, ao tocar fora ou ao sair com Tab preserva
o rascunho; **Atualizar** e a paginação usam os filtros
efetivamente aplicados. Esses filtros permanecem visíveis em etiquetas removíveis,
inclusive com o painel fechado. Ler um ticket limpa os demais filtros como antes.

Em telas até 1199px, as vendas usam cards separados, com cliente e valor líquido
em destaque, vendedor, data/código, miniaturas, pagamento e situação próximos.
No iPad há duas colunas quando a largura permite; no celular há uma coluna.
**Ver venda** e **Notificar vendedor** conservam seus controles e permissões; em
telas maiores a tabela continua disponível. Nenhuma leitura dispara impressão
ou alteração financeira.

## Consultar, baixar e reimprimir tickets

Em **Vendas → Ver venda → Ticket / PDF**, o operador autorizado a consultar a venda
pode baixar o PDF ou enviar uma cópia para a mesma fila de tickets do caixa. Abrir
a prévia e **Salvar PDF** são leituras: não criam venda, movimentação ou impressão.
Vendas excluídas permanecem no histórico administrativo, sem emissão de ticket.
**Salvar PDF** voltou a ser a ação principal, como no fluxo anterior à mudança de
compartilhamento. O botão baixa `eleven-ticket-CODIGO.pdf`; o ERP não chama mais
`navigator.share`, que continuou retornando `NotAllowedError` no Samsung mesmo com
arquivo preparado, gesto válido e política de compartilhamento liberada.

Para enviar somente o PDF, salve e selecione o arquivo em **Downloads/Arquivos →
Compartilhar**. O ERP não acrescenta mensagem, título, link do sistema ou URL `blob:`
ao envio. O endereço `blob:` existe apenas em memória para iniciar o download.
O menu de compartilhar a **página/visualizador do navegador** pode acrescentar o
endereço por conta própria; o ERP não controla esse comportamento. O compartilhamento
automático em um toque não está disponível neste fluxo: o envio do arquivo salvo
é uma ação do usuário no aparelho. Não afirmar que o download ou o envio terminou;
a interface indica somente **Download solicitado**.

O PDF é preparado ao abrir o ticket: resposta autenticada como `ArrayBuffer`,
validação de `%PDF-` e `%%EOF`, nome `.pdf` e MIME `application/pdf`. Se falhar,
**Preparar PDF** permite nova tentativa. Um link real, pronto antes do toque,
inicia o download sem busca assíncrona durante o clique, popup ou impressão.
A URL local é liberada 10 segundos após fechar o modal. Não há links públicos,
tokens na URL, envio automático a clientes nem alteração da fila da Zebra.
Esse fluxo é o mesmo no recibo após concluir o PDV e em **Vendas → Ticket / PDF**.
Testes automatizados verificam o download e a recuperação de falhas; a seleção
de aplicativos e a entrega ao destinatário precisam ser conferidas no aparelho real.

No piloto Android/iOS instalado com Capacitor, o mesmo recibo oferece **Opções
do PDF**. Depois do toque, grava uma cópia no cache privado e abre o seletor
nativo com somente o arquivo, sem texto, link ou URL `blob:`. A opção de salvar
ou imprimir depende dos aplicativos e serviços disponíveis no aparelho; abrir
esse seletor não confirma envio nem impressão física. Cancelar permite nova
tentativa sem refazer a venda ou criar um trabalho de impressão. O navegador
continua usando o fluxo de download descrito acima.

O caminho nativo valida PDF completo e limita cada arquivo a 20 MB, usa nomes
seguros e recusa resultados de uma sessão anterior ou de modal já fechado.
Cópias oferecidas ao seletor permanecem temporariamente para a leitura pelo app
destinatário; o próximo compartilhamento remove cópias com mais de 24 horas.
Inicialização, logout e troca de conta limpam o cache privado desse recurso,
sem apagar documentos que o usuário exportou para Arquivos/Downloads. Pedidos,
condicionais, conferência de estoque e PDFs de endereços/envios usam a mesma
adaptação nativa, preservando suas confirmações e filas de impressão da loja.
Os testes usam pontes nativas simuladas; câmera, salvamento e destinatários reais
precisam ser homologados em Android e iPhone/iPad antes da distribuição pública.

O botão **Ler ticket** usa a câmera; leitores USB podem preencher a busca textual.
A leitura limpa os demais filtros para localizar o ticket, mantendo o escopo de
acesso imposto pelo backend. Não abre nem seleciona automaticamente a primeira venda.

O comprovante é sempre em espanhol, inclusive com o ERP em português/inglês:
ELEVEN, Shopping Paris - PY, contato@elevenparispy.com, data/hora local, produtos,
subtotal, descontos, total, pagamentos na moeda original, vendedor e cliente.
Não inventa dados de cartão, autorização, impostos ou condições de garantia.
A prévia HTML, o PDF baixado e o arquivo da Zebra usam a mesma apresentação no
backend (`pdv_receipt_layout`). O PDF conserva as dimensões configuradas na fila;
sem configuração, usa 80 × 200 mm. A paginação continua necessária em etiquetas curtas.
Não é necessária atualização do agente Windows para esse layout.

O Code 128 contém os primeiros **10 caracteres hexadecimais do UUID**, em caixa alta.
Esse código legível e o UUID completo também aparecem no papel. A busca aceita
ambos; o prefixo é consultado por intervalo no índice UUID. Ele é um localizador,
não uma nova identidade única: se houver colisão, todos os resultados autorizados
são exibidos para conferência. O ID real e as chaves de idempotência não mudam.

O snapshot da revisão já enviada é reutilizado mesmo após a remoção do PDF
temporário. Uma venda editada/devolvida usa a revisão atual; cópias são identificadas
como **COPIA**. Nenhuma consulta dispara impressão ou refaz lançamentos financeiros.

## Cliente e moeda na nova venda

Em `/pdv`, busque o cliente por **nome, telefone, documento (CPF/CNPJ/RG/CI/RUC) ou CEP**.
A busca desconsidera acentos, espaços e pontuação. Retorna até 20 opções e pede
refinamento quando há mais; CEP compartilhado não escolhe uma pessoa sozinho.
São consultados cadastros ativos do PDV, do diretório Clientes (incluindo CEP de
8 dígitos no endereço textual antigo) e endereços ativos com vínculo confirmado.
Endereços sinalizados para revisão não atribuem dados
a um cliente. A busca não cria registros e não retorna saldos financeiros.

Selecione o resultado para associá-lo à venda. Um cliente do diretório recebe um
vínculo explícito em `pdv_clientes.cadastro_cliente_id` (migração `c5d6e7f8a9b0`).
Se já existir cadastro PDV único com documento/telefone e nome completo compatíveis,
ele é reaproveitado; conflitos pedem seleção do cadastro PDV existente. Seleções
simultâneas do mesmo cliente são serializadas. Nenhum saldo ou venda anterior é
fundido. A consolidação de clientes move apenas esse vínculo, preservando contas
PDV distintas; nesse caso o operador escolhe qual conta utilizar. Criar/editar contas
em Fiado também confere a identidade antes de salvar: um cadastro reconhecido é
reaproveitado sem redefinir limite, saldo ou contatos; conflitos exigem revisão.
Os campos novos de tipo/país não classificam documentos genéricos antigos por suposição.

O cliente pode ser removido/trocado antes de concluir. **Usar somente o nome, sem
cadastro** é uma opção explícita para visitantes; digitar uma busca não grava esse
texto como nome. Ao concluir, o backend valida novamente o cliente e salva seu
nome cadastrado como snapshot da venda. Checkout fica bloqueado durante a seleção.

O botão **+** ao lado da busca e da câmera abre diretamente o modal de produto
avulso, sem precisar pesquisar um item inexistente primeiro.
No modal de **produto avulso**, escolha **G$, R$, U$ ou EUR** e informe o preço
nessa moeda. A prévia mostra o câmbio do PDV e o equivalente unitário em G$;
cotação inválida bloqueia a inclusão. O carrinho conserva moeda/preço digitados e
calcula o total em guaranis com a mesma conversão dos produtos de catálogo. Como
nos demais itens do PDV, as linhas da venda persistem em G$; os pagamentos têm
seu próprio registro de moeda e cotação. Incluir um avulso não cadastra produto
nem movimenta estoque.

## Uso rápido no celular

O botão **+** junto à busca abre o cadastro compacto de cliente: nome, telefone e
documentos com tipo e país (CPF/CNPJ/RG no Brasil, CI/RUC no Paraguai); endereço
fica em uma seção opcional. Usa o diretório Clientes e a mesma comparação de identidade.
Uma identidade corroborada reaproveita o cadastro; nome compatível sem evidência
suficiente pede revisão. RG sem emissor não confirma identidade pelo número sozinho. Após salvar, o vínculo PDV existente é selecionado
ou criado pelo fluxo de associação. Se a seleção falhar depois do cadastro, o botão
**Associar cliente cadastrado** repete só o vínculo, sem cadastrar outra pessoa.

A aba Produtos começa com os **8 produtos ativos mais recentes por criação**.
Busca retorna até 20 resultados, cancela a consulta anterior e descarta respostas
atrasadas. A prévia local começa ao digitar, antes dos 280 ms de espera da
consulta online. Uma resposta local atrasada não substitui uma confirmação
online nem outra pesquisa. Exibe o último saldo salvo por local com data/hora,
sem tratá-lo como disponibilidade atual. Usa listagem sem imagens originais e a fila/cache de miniaturas sob demanda.
Se a rede cair durante uma sessão válida, o operador pode consultar produtos
salvos e preparar um carrinho. O leitor local só adiciona um código exato
sem ambiguidade. Ao reconectar, atualize os saldos e use **Conferi os valores**
antes de concluir. A confirmação de estoque negativo deve ser refeita quando
aplicável. Uma venda já enviada com retorno incerto conserva o identificador
original em **Conferir venda**. Não há repetição automática.

Adicionar um produto mantém a aba **Produtos**, o texto buscado e os resultados;
o aviso e o contador do carrinho confirmam a inclusão. Itens avulsos também
mantêm a aba atual. Abrir o carrinho é uma ação explícita do operador.

O ícone de câmera abre o leitor de códigos de barras/QR. Uma leitura com um único
cadastro inclui esse item imediatamente e o mantém no topo da lista. Abaixo,
**relacionados** chegam em uma consulta separada: mesma grade/família explícita,
mesma marca e categoria, mesma marca, depois mesma categoria. São sugestões,
não uma fusão de produtos nem garantia de mesmo modelo. Códigos compartilhados
continuam exigindo a escolha do item antes da inclusão e das sugestões.

A API `/api/inventory/items/{id}/related` traz 12 itens por vez (máximo 24),
com continuação por prioridade/ID, sem contagem geral, fotos originais ou varredura
textual por semelhança. **Ver mais relacionados** permite consultar as páginas
seguintes, incluindo outras cores/tamanhos vinculados. Campos canônicos e os
índices existentes de grade/marca/categoria são reutilizados, sem nova migração.
As miniaturas continuam sob demanda. A consulta tem timeout de cinco segundos;
falha exibe repetição sem bloquear o item lido, o carrinho ou o checkout. Outra
busca/leitura, limpar carrinho ou sair da tela cancela e descarta respostas atrasadas.
Essa leitura e o aviso de código já cadastrado também consultam produtos sem
transportar as fotos originais (`include_images=false`). Miniaturas continuam
carregadas sob demanda; todos os produtos ativos com o mesmo código são oferecidos
para escolha, sem selecionar uma peça arbitrariamente. O endpoint mantém a opção
legada de incluir imagens para outros consumidores.
Enquanto o produto desse código está sendo consultado, o checkout aguarda: o
resultado ainda pode alterar o carrinho. Limpar o carrinho ou iniciar outra busca
descarta essa resposta pendente, sem adicionar produtos à venda seguinte. Limpar
a busca recupera os produtos recentes mesmo quando o carregamento inicial foi
interrompido. Os cartões recentes usam o último saldo consultado para validar a
inclusão; uma cópia antiga do cartão não substitui esse saldo.
Limpar um carrinho ainda não enviado libera as reservas locais e conserva os saldos
consultados, permitindo iniciar outro carrinho sem recarregar a página. Após uma
venda concluída, ou ao descartar um checkout de resultado incerto, a lista é
reconsultada: saldos antigos não são oferecidos durante essa atualização.
Preços Decimal enviados como texto pela API são interpretados como números;
preço ausente/inválido continua desconhecido e bloqueia a inclusão, sem virar zero.

A lista se adapta à largura do painel de produtos, inclusive no iPad com carrinho
lado a lado. Nome e SKU têm espaço próprio; avisos de estoque podem quebrar linha
sem comprimir o nome nem deslocar o botão de adicionar.
**Total**, **Adicionar**, **Concluir** e as demais ações não focam campos de texto.
Ao tocar em um botão, um teclado aberto é dispensado. Campos continuam editáveis
ao toque, e os atalhos explícitos F2/F5 e Enter permanecem disponíveis. Abrir um
produto avulso ou remover o cliente também não abre o teclado automaticamente.

Quantidade, preço e remoção ficam na mesma linha. O símbolo do preço abre um seletor
**U$, R$, G$ ou EUR**: troca a moeda da linha, convertendo o valor pelo câmbio vigente
com arredondamento a centavos. Não altera o preço/moeda do catálogo. O preço continua
editável; conversões e total respondem a cada digitação, aceitando ponto ou vírgula
decimal. Campos vazios/inválidos não confirmam uma venda com o preço anterior.

### Uma fonte de câmbio

Dashboard, PDV e gestão de câmbio usam `stores/currency` e
`GET /api/exchange-rates/current`, com os mesmos pares da tabela `exchange_rates`.
Valores Decimal vindos como texto são convertidos para número nessa fronteira.
O cache único `erp_rates` é apenas uma prévia; o antigo `erp_exchange_rates` é migrado
e deixa de ser escrito. Abrir diretamente o PDV também busca as taxas atuais.

O editor compartilhado `ExchangeRateModal` é exibido em `body`, fora da rolagem
do carrinho. Carrega os valores persistidos, mostra erro/repetição e não substitui
as taxas de EUR por constantes. Salvar altera só os campos editados e recarrega o
estado compartilhado. Perfis e validação do servidor continuam vigentes; pagamentos
já adicionados guardam suas cotações negociadas. A gestão de histórico continua
separada das taxas atuais. Não altera valores históricos do PDV/BI.

## Métodos e moeda do pagamento

Novos pagamentos possuem moeda obrigatória, conferida na tela e na API:

| Método | Moeda de lançamento |
| --- | --- |
| Dinheiro U$ | USD |
| Dinheiro R$ | BRL |
| Dinheiro G$ | GS |
| Dinheiro EUR | EUR |
| Cartão Crédito PY, Cartão Débito PY, QR Máquina PY Débito | GS |
| PIX (pessoal), PIX (Thais), MaquinaThais, MercadoPago (link) | BRL |
| TransferenciaPY | GS |
| USDT | USDT |
| Anotar (fiado) | GS, com cliente cadastrado selecionado |

O dropdown de **método** (laranja claro) também define a moeda; o seletor de moeda
redundante ao lado foi removido. O símbolo permanece no campo de valor. Para trocar
a moeda do dinheiro, escolha o método Dinheiro correspondente. PIX, cartão e os
outros métodos conservam suas moedas obrigatórias. **Total** tem destaque violeta
claro. O desconto fica abaixo da taxa e antes de **Pago**, em uma linha neutra com
valor verde; **Faltando** mantém o destaque de pendência.

O botão **Total** preenche o restante na moeda do método. Trocar o método limpa
o valor ainda não adicionado, para não reinterpretar dólares como reais/guaranis.
Quando **Total** precisa arredondar a centavos na moeda escolhida, o fechamento
ajusta o preço em G$ de uma linha do carrinho pela diferença de conversão, limitada
a meio centavo dessa moeda pela taxa do pagamento. Assim o total da venda e o
equivalente pago permanecem iguais no registro e no ticket. Quantidades múltiplas
só recebem o ajuste quando o preço unitário ou desconto da linha consegue
representá-lo exatamente a G$ 0,01; caso contrário a diferença continua visível
para conferência. Pagamentos não feitos em dinheiro recebem o mesmo ajuste de
conversão quando o valor final é digitado manualmente e cabe nesse limite;
pagamento em dinheiro digitado acima do total continua mostrando o troco real.
Se o restante for menor que um centavo da moeda estrangeira, **Total** preenche o
centavo mínimo; em dinheiro, a diferença é mostrada como troco. Rascunhos de
pagamento e seus ajustes acompanham o carrinho ao sair e voltar ao PDV; removê-los
restaura o preço anterior, desde que o carrinho não tenha sido alterado.
No servidor, pagamentos abaixo do total são recusados; excesso só é aceito quando
há dinheiro suficiente para entregar o troco. Cartão, PIX, transferência, USDT e
fiado não criam troco sozinhos, e o PDV avisa antes de confirmar.
O operador pode alterar o câmbio para G$ de um pagamento em moeda estrangeira;
guaranis usam sempre taxa 1. USDT começa com a mesma cotação de USD (1 USDT = 1 U$),
por convenção confirmada pela loja, podendo ser ajustado. Não há cotação de cripto
nem cobrança/transferência automática em provedores.

O rascunho do câmbio é conferido ao sair do campo, tocar **Total** ou adicionar o
pagamento (inclusive por Enter). Vazio, zero, texto inválido ou desvio **superior a
20%** da referência atual da moeda restaura a cotação do sistema e exibe um aviso
discreto; por exemplo, `625` volta para `6250`. Ajustes negociados dentro da faixa
são preservados. Não interfere nos dígitos enquanto se escreve. Se não houver
cotação válida carregada, não inventa um valor nem permite adicionar o pagamento.
A recuperação só altera o formulário de um novo recebimento: pagamentos já
adicionados, cotação congelada de pedidos e solicitações pendentes permanecem
inalterados. Uma diferença real superior a 20% requer conferir/atualizar a cotação
no gestor de câmbio antes de cobrar.

Busca de produtos, itens do carrinho e total mostram G$, U$ e R$ pelo câmbio vigente;
produtos em EUR conservam também o valor original. O modal de câmbio continua
disponível aos perfis autorizados. Uma alteração recalcula os itens do carrinho
aberto a partir do preço original. Pagamentos já adicionados mantêm a taxa acordada;
remova e adicione novamente para renegociá-los. A razão BRL/EUR usa seis casas de
precisão, sem arredondar previamente a cotação para guaranis inteiros.

O livro financeiro interno e os saldos de fiado permanecem em G$. Cada pagamento
guarda unidade, valor original, taxa para G$ e equivalente convertido. São validados
moeda/método, valores finitos, até duas casas no valor e consistência da conversão
(tolerância de 1 G$ para arredondamentos históricos). A migração `f8a9b0c1d2e3`
amplia `pdv_payments.currency` para quatro caracteres, preservando todos os registros.

Recibos, filtros e gestor compartilham os nomes atuais. Métodos genéricos antigos
(como Cartão/PIX) continuam legíveis e filtráveis, sem supor se eram crédito/débito
ou Pix pessoal/Thais. Uma correção do Lucas pode conservar o pagamento antigo
integralmente; para alterá-lo, selecione um método atual e confira valor e moeda.

## Consulta e acesso

A listagem mostra até três miniaturas dos produtos por venda; **Ver venda** mostra
a miniatura ao lado de cada item. São imagens atuais do catálogo, não fotografias
históricas da venda. Nome, tamanho, cor e valores continuam sendo os snapshots
registrados na operação. Produtos removidos/avulsos não recebem uma associação
inferida por nome ou código de barras. Metadados são consultados em um único lote
após o filtro de acesso; as fotos usam a fila/cache de miniaturas do estoque,
carregando somente perto da área visível. Fotos originais e galerias não são
incluídas nas respostas de vendas.

Filtros por período inclusivo em Brasília, vendedor, pagamento, situação e busca
por cliente, produto, SKU ou UUID. Paginação no servidor, totais do filtro completo
e exportação CSV da página visível. As datas originais de criação são preservadas.
Lucas e Wissam consultam o geral; os usuários com escopo pessoal consultam apenas
suas próprias vendas. O filtro financeiro precede paginação e agregação.

**Somente Lucas** (`is_owner`) pode editar, devolver, estornar ou excluir, inclusive
pela API antiga de cancelamento. Os demais usuários continuam criando vendas.
Esconder botões no frontend não é a autorização efetiva: preview e commit exigem
`require_owner`, e o serviço também confere a identidade.

## Correção

Lucas pode trocar/adicionar/remover itens, quantidades, local, preço, desconto,
cliente, vendedor, observações e pagamentos. O vínculo de catálogo usa ID; o nome,
SKU, cor e tamanho vêm do produto selecionado. Código de barras repetido não
resolve identidade. Itens avulsos não movimentam estoque.

Os pagamentos corrigidos representam o valor aplicado à venda, **sem troco**,
e devem somar exatamente seu total. Moeda original, conversão para guaranis,
valor convertido e referências ficam registrados. A prévia valida limites,
valores finitos, descontos, produtos ativos e saldos suficientes.

A correção aplica apenas a diferença de estoque por produto/local e a diferença
de fiado por cliente. Preserva uma revisão completa antes/depois em
`pdv_sale_events`, antes de substituir as linhas/pagamentos da representação atual.
Não apaga movimentos anteriores nem recebimentos de fiado.
Vendas que já tiveram devolução/cancelamento não são reescritas: a revisão anterior
continua disponível, e outra operação comercial deve ser uma nova venda.

## Devolução e estorno

- **Devolução parcial:** selecionar linha e quantidade restante, com ou sem
  reposição ao local original. Aceita quantidades fracionárias apenas em avulsos.
- **Estorno integral:** estorna todas as quantidades ainda não devolvidas, com
  escolha explícita de repor ou não o estoque.
- Desconto geral distribuído proporcionalmente, com arredondamento cumulativo
  determinístico. Devolver tudo em etapas chega exatamente ao total da venda.
- Fiado é abatido primeiro, limitado ao valor estornado e ao débito efetivamente
  lançado para a venda. A diferença é mostrada como valor a devolver fora do ERP.
  Se o cliente já pagou o fiado, a reversão pode gerar saldo negativo, identificado
  como crédito a favor dele; pagamentos recebidos não são apagados.
- **Nenhum reembolso bancário, Pix ou cartão é executado pela API.** O gestor
  registra o estorno administrativo. O operador realiza e confere a devolução
  financeira no meio original, evitando pagar novamente um crédito já concedido.
- Pagamentos antigos insuficientes, fiado divergente ou totais inconsistentes
  exigem conferência/correção; o sistema não presume dinheiro recebido.
- Produtos retirados do catálogo não são reativados. Uma devolução sem reposição
  pode ser registrada; reposição exige produto válido e saldo consistente.

Situações: `completed`, `partially_refunded`, `refunded`, `cancelled`. Quantidades
acumuladas ficam nas linhas; valores acumulados na venda. Consultas do bot usam o
valor líquido e desconsideram canceladas/excluídas. O histórico de pagamentos da
venda mostra os registros originais; estornos são eventos separados.

## Exclusão preservando auditoria

Excluir uma venda ativa estorna o restante conforme a prévia e marca `deleted_at`.
Uma venda já cancelada/estornada apenas sai da listagem. Nunca remove fisicamente
venda, movimentos, pagamentos, revisões ou recebimentos. Lucas pode consultar
**Histórico de excluídas** no filtro Listagem; não há reativação nesta versão.
Registros cancelados antes deste módulo são preservados sem tentar reconstruir
estornos financeiros que não foram gravados.

## Confirmação, concorrência e histórico

Todas as novas ações passam por motivo → prévia do efeito → checkbox → confirmação.
O plano inclui estado da venda, estoque e fiado. Se algo mudar, retorna 409 e exige
nova revisão. Locks seguem venda, produtos ordenados e clientes ordenados. Falhas
revertem estoque, fiado, venda e auditoria juntos.

`request_id` único e fingerprint vinculam a confirmação à operação exata. Repetir a
mesma requisição retorna o evento existente; outra operação com a mesma chave é
rejeitada. Falha de rede no frontend conserva a chave e permite repetir a mesma
confirmação. Não há integração com provedores de pagamento neste processo.

Lucas vê até as 100 revisões mais recentes na ficha, incluindo itens antes/depois;
as revisões anteriores permanecem no banco. Eventos da auditoria geral:
`pdv_edit`, `pdv_return`, `pdv_cancel`, `pdv_delete`. Consultas não geram auditoria.
A conciliação com o caderno/BI continua planejada em `CONCILIACAO_VENDAS.md`.

## Implementação e validação

- Serviço: `app/services/pdv_management.py`.
- Contratos: `app/schemas/pdv_management.py`.
- API: `GET /api/pdv/management`, `/options`, `/{sale_id}`;
  `POST /{sale_id}/preview` e `/{sale_id}/commit`.
- Frontend: `SalesManagementView.vue`, componentes `pdv/management/`.
- Migração `a3b4c5d6e7f8`: valores iniciais neutros para vendas antigas, devoluções
  por linha e tabela de revisões. Downgrade destrutivo não é automático.
- Testes isolados de cálculo, permissões, devoluções consecutivas, idempotência,
  troca de produto/cliente, fiado, rollback e revisão obsoleta. PostgreSQL valida
  migração e concorrência real; UI validada com dados sintéticos, sem emitir
  pagamentos, estornos externos ou impressões reais.


### Política de compartilhamento do site

O frontend no Render deve enviar `Permissions-Policy: web-share=(self), camera=(self), microphone=(), geolocation=()`
para `/*`, conforme `render.yaml`. Essa configuração pertence à resposta HTML;
um cabeçalho na API sozinho não libera o compartilhamento do documento frontend.
Em serviços não geridos pelo Blueprint, aplicar também em **Headers** no Render.
`web-share=(self)` permite compartilhar por toque no próprio ERP, sem habilitar
origens externas. Não modifica CSP, autenticação ou o envio exclusivo do arquivo.
Os detalhes agora distinguem política reconhecida e bloqueada de uma API de políticas
incompleta (`policySupported=false`, política desconhecida). `NotAllowedError`
também pode ser uma recusa nativa do aparelho; cabeçalho correto não garante suporte
em todas as versões do navegador. Validar o compartilhamento final no Samsung/iOS.
Referência: [Web Share API — Permissions Policy](https://www.w3.org/TR/web-share/#permissions-policy).

## Totais em dólares e referência Bonanza

O PDV destaca subtotal, desconto e total em **US$**, com o equivalente em G$/R$
abaixo. A listagem Vendas do PDV, seus totais, exportação e detalhes também usam
US$ como apresentação principal. Pagamentos continuam na moeda efetivamente
recebida; os registros financeiros e de estoque em G$ preservam seu contrato.
O ticket espanhol (prévia, PDF e fila do caixa) converte valores pela cotação
congelada em `pdv_sales.usd_rate_gs`, inclusive em reimpressões/devoluções.
Uma alteração de cotação durante o checkout pede atualização e nova conferência;
não conclui a venda com uma cotação diferente da que foi apresentada.

A migração preenche a cotação das vendas anteriores com o último registro de
câmbio existente **até a data da venda**; na ausência dele, usa a cotação de seus
pagamentos USD/USDT somente se forem consistentes. Não aplica a cotação atual a
uma venda antiga. Sem evidência histórica, mostra **US$ —**; resumos com registros
sem cotação ficam sinalizados em vez de somar um total parcial como completo.
Revisões, pagamentos, saldos, valores em G$ e snapshots de impressão já enviados
não são reescritos. A cotação congelada não muda ao corrigir/reimprimir uma venda.
Os snapshots antigos de fila continuam imutáveis; a prévia/download incorpora a
cotação histórica recuperada sem alterar o job original. Cópias novas usam o formato
em dólares. Nenhuma dessas consultas imprime ou simula pagamento.

Em **Configurações → Câmbio automático · Bonanza**, Lucas ativa a referência fixa
**Jebai (unidade 2), coluna Venta** para dólar/guarani e dólar/real. O conector lê
o mesmo JSON público usado pelo site (`https://www.bonanzacambios.com.py/api/board`),
sem navegador automatizado nem IA. O par USD/BRL vem do arbitragem direto do dólar
com real; não é calculado dividindo as duas cotações em guaranis. Os demais pares
não são derivados por suposição.

Ao ativar faz uma consulta; o agendador confere a configuração a cada 5 minutos e
solicita outra cotação somente após 6 horas da última tentativa. Consultar dashboard
ou abrir PDV não dispara consulta à Bonanza. Resposta incompleta, unidade inesperada,
valores inválidos, publicação com mais de 7 dias ou anterior à última aceita não
substituem as taxas. Limite de 256 KiB, timeout e HTTPS fixo mantêm a leitura limitada.
A tela mostra última consulta concluída, publicação do provedor e falhas; o horário
de consulta não é apresentado como se fosse atualização da própria casa de câmbio.

Mudanças preservam o histórico de cotações; valores idênticos não criam novos
registros. O operador pode pausar a automação e usar o editor manual existente.
Se editar manualmente com a automação ativa, a próxima sincronização válida aplica
novamente Jebai/Venta. Ativação e pausa são auditadas. Migração e deploy não ativam
consumo ou mudança de câmbio automaticamente.

### Cartão PY: recuperação opcional dos 6%

Crédito e débito PY oferecem **Repassar taxa de 6% do cartão**, inicialmente marcado.
Ao desmarcar, a cobrança é isenta do acréscimo; o total na máquina coincide com a
parcela aplicada à venda. A escolha vale para o pagamento que será adicionado e
não modifica parcelas já lançadas. A prévia mostra valor aplicado, acréscimo e total.
Com a opção marcada, cobram a parte paga no cartão dividida por **0,94**,
arredondando para cima ao guarani inteiro. Não se aplica a dinheiro, QR, PIX,
transferência ou fiado. Exemplo: US$80 × G$5.850 = G$468.000 de mercadorias;
**G$497.873 na máquina**, acréscimo de G$29.873. A cotação geral e os preços do
catálogo são preservados. Em pagamento dividido, somente a parcela do cartão
recebe o acréscimo. Escolher o método mostra o câmbio efetivo e o total restante
na máquina; **Total** preenche esse valor. Uma quantia parcial digitada representa
o bruto na máquina e aplica 94% às mercadorias. Cartão não gera troco.

`amount_original` registra o bruto; `amount_gs` continua sendo o valor aplicado às
mercadorias. `card_fee_gs` e `card_fee_percent` registram o acréscimo e seus 6%.
G$ mantém `exchange_rate=1`. O backend exige a relação bruto=ceil(líquido/0,94),
acréscimo=bruto−líquido e percentual 6 quando há repasse; rejeita valores fracionários
na máquina para esse cálculo e métodos indevidos. Na isenção exige percentual zero,
acréscimo zero e bruto igual ao líquido, com até duas casas decimais. O arredondamento
do repasse pode reter menos de G$1 adicional. Pagamentos antigos são preservados.

O ticket em espanhol discrimina **Recargo tarjeta (6%)**, total bruto em dólares
e a cobrança original em guaranis. Vendas/relatórios continuam contabilizando
mercadorias, sem tratar o ressarcimento da operadora como receita de produtos.
Estornos existentes continuam sobre mercadorias; a prévia alerta que uma eventual
devolução da taxa precisa ser conferida com a operadora. O ERP não executa
estorno bancário nem decide automaticamente a devolução dessa taxa.

### Desconto rápido para saldo negociado

Depois de adicionar pelo menos um pagamento positivo, clicar em **Desconto**
preenche o desconto geral para quitar o valor que ainda falta. O campo continua
editável e a venda só é lançada pela confirmação existente. Exemplo: mercadorias
de US$576, dólar a G$6.000 e real a R$5,10/U$: R$2.800 correspondem a G$3.294.117,65;
o desconto acumulado fica em G$161.882,35, deixando o total igual ao valor pago.
Descontos anteriores são considerados, sem somar novamente o mesmo saldo. O botão
fica indisponível sem pagamento, com saldo já quitado ou troco. A taxa de cartão
não entra como desconto; a base são os valores líquidos aplicados às mercadorias.
O backend rejeita desconto negativo, não finito ou maior que o subtotal.


### Desconto por moeda no PDV

O prefixo do valor de desconto abre o seletor de G$, U$, R$ e EUR. O valor
informado é convertido pelo câmbio atual para o desconto canônico em guaranis,
com duas casas decimais. Trocar apenas a moeda de visualização preserva exatamente
o desconto negociado; o câmbio posterior não altera um desconto já informado.
O atalho **Desconto** continua quitando o saldo negociado sem resíduos de conversão.
Valores inválidos ou acima do subtotal impedem a confirmação. A moeda escolhida
acompanha o carrinho ao navegar e volta a G$ ao limpar/concluir a venda.

### Venda confirmada sem saldo

Produtos ativos com saldos conhecidos e consistentes podem ser adicionados mesmo
zerados ou negativos. Ao ultrapassar o disponível, o PDV pede confirmação com
produto, local e saldo projetado, e identifica a exceção no carrinho. A confirmação
vale apenas para esse carrinho e envia `allow_negative_stock=true`; sem ela, a API
continua recusando saldo insuficiente. A venda baixa normalmente (por exemplo,
Loja0 → -1) e grava `pdv_sale_negative_stock` na movimentação/auditoria para
conferência. Não há alteração automática do cadastro para esconder a diferença.

O backend bloqueia a exceção no local com reservas de pedidos, assim como produtos
inativos, removidos, saldos desconhecidos ou divergentes. Confere novamente sob
lock ao concluir. Devoluções/cancelamentos repõem a quantidade no local original,
mesmo quando o saldo ainda fica negativo. O opt-in não altera reservas, pedidos,
condicionais ou edição de vendas existentes. Resultado de checkout incerto mantém
a proteção existente contra reenvio automático; não há promessa de impressão física
nem de idempotência nova para checkout comum.

### Precisão do fechamento em moeda estrangeira (30/11/2026)

Subtotal e pagamentos somam centavos inteiros; cada linha usa a mesma aritmética
decimal e arredondamento `ROUND_HALF_UP` do servidor, inclusive avulsos fracionários.
Ao usar **Total**, o resíduo de conversão (até meio centavo da moeda mais meio
centavo do livro em G$) pode ser distribuído entre preço unitário e desconto da
linha para que várias unidades fechem exatamente. Remover esse pagamento restaura
o ajuste se a linha não foi modificada depois. Valores digitados fora desse limite
continuam exigindo pagamento/desconto explícito. MaquinaThais conserva BRL e não
recebe a taxa opcional dos cartões PY. Não foram ampliadas tolerâncias no backend.
