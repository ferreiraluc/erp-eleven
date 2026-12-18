# Estoque e leitura de etiquetas

## Reposição da loja

**Estoque → Mais ações → Reposição** abre `/inventory/replenishment` para
ADMIN/GERENTE. A lista consulta os produtos ativos, não excluídos, com **zero na
loja e pelo menos uma unidade no depósito**. Cada cor/tamanho continua sendo seu
próprio cadastro. Não agrupa saldos de peças semelhantes nem presume que um saldo
desconhecido seja zero.

A lista forma um percurso de separação por **marca (A–Z) → modelo → baixa recente**,
antes da paginação. Variações do mesmo modelo ficam juntas mesmo quando pertencem
a grades distintas. O modelo ignora apenas sufixos de tamanho/cor confirmados no
cadastro; códigos diferentes continuam separados. Categoria/unidade também separam
modelos homônimos. Marcas sem nome vêm por último; os aliases DG/Dolce & Gabbana
são tratados como a mesma marca. Cabeçalhos discretos identificam cada grupo.

Dentro da marca, o modelo com a baixa mais recente vem primeiro, seguido dos
modelos com passagem pela loja e dos sem histórico. Dentro do modelo, a recência
ordena as variações. Assim, uma variação antiga pode acompanhar outra recente do
mesmo modelo, evitando voltar à mesma prateleira. Não unifica cadastros ou saldos.
A linha conserva **Última baixa na loja**, **Já esteve na loja** ou **Sem histórico
na loja**. Entradas no depósito e alterações cadastrais não promovem a prioridade.
A busca prioriza os grupos com correspondência exata, sem espalhar suas variantes.
Ordenação, agregados e paginação são feitos em SQL com metadados; fotos e o catálogo
completo não são baixados para o navegador. Seleção entre páginas é preservada.
No PostgreSQL, as etapas de normalização do modelo são materializadas apenas com
metadados. Isso impede que o otimizador multiplique as expressões de tamanho/cor
nos agrupamentos e esgote a memória ao consultar a reposição. A regressão é coberta
por limite do plano expandido e paginação em base isolada com 50 mil produtos;
nenhum saldo, histórico ou vínculo de grade é alterado por essa consulta.

A data considera saídas, transferências da loja e ajustes que efetivamente zeraram
seu saldo. Os saldos antes/depois do movimento representam o total, por isso não
são interpretados como saldo da loja. Novos movimentos também registram os saldos
da loja antes/depois, para distinguir um ajuste que realmente zerou a loja de uma
correção do total quando ela já estava zerada. Ajustes antigos para zero sem essa
evidência não recebem uma data de baixa presumida. Registros antigos sem local identificado
permanecem **sem histórico na loja**, exceto entradas das importações CSV/NF-e que
comprovadamente inicializavam estoque na loja. Ausência de histórico não comprova
que a peça nunca esteve fisicamente na loja. Não há reconstrução nem alteração
retroativa do estoque ou de movimentos.

Confira a peça pela miniatura, nome, código interno, cor e tamanho. Toque ou clique
na miniatura para abrir a galeria ampliada, com a foto principal e as adicionais.
O botão também funciona pelo teclado; fechar pelo ×, pelo fundo ou por Esc retorna
à lista com seleção, quantidades e rolagem preservadas. Produtos sem foto mantêm
o espaço da miniatura sem ação de abertura. Abrir a foto não transfere estoque,
não inicia a conferência de reposição e não solicita impressão. As fotos originais
são buscadas apenas ao abrir; falhas permitem tentar novamente pela miniatura.
A quantidade
inicial é **1**, editável até o saldo do depósito e o limite de 100 unidades por
produto. Use **Reposto** em uma linha ou selecione vários produtos da página. A
confirmação reúne a transferência **Depósito → Loja**, a quantidade de peças e a
mesma quantidade de etiquetas Zebra. Confira o modelo, a prévia e os dados antes
de confirmar. Limites por confirmação: 100 produtos e 2.000 etiquetas.

Transferências e trabalhos de impressão são registrados **na mesma transação**.
O estoque total é preservado e o histórico identifica a reposição, seu responsável
e o lote de etiquetas. O produto deixa a lista assim que a loja passa a ter saldo.
Se outro operador ou uma venda alterar os saldos após a conferência, a confirmação
antiga é recusada e nenhum item daquele lote é transferido ou enfileirado.
Cadastros com saldo total desconhecido/divergente aparecem bloqueados para
conferência; a reposição não corrige esses valores silenciosamente.

A Zebra deve estar configurada para etiquetas de produtos. Não é necessário novo
agente nem alterar tickets/A4. Se o Windows ou o agente estiver desligado, os
trabalhos permanecem na fila existente para reconexão. **Reposição registrada**
confirma os saldos; **enviado à impressora** indica aceitação pelo spooler e não
comprova a saída física do papel. Confira falhas/estado incerto na fila de etiquetas;
uma nova cópia deve usar o componente de etiquetas, sem refazer a transferência.

Se a internet cair durante a confirmação, use **Recuperar confirmação**. O
navegador conserva a mesma solicitação por usuário durante a sessão, inclusive
ao recarregar a página. O servidor devolve o resultado original sem movimentar ou
imprimir novamente, mesmo que o cadastro/modelo/impressora tenha mudado depois.
Não crie outra solicitação para resolver uma resposta perdida.

A lista usa paginação no servidor e miniaturas carregadas sob demanda, sem baixar
fotos originais nem todo o catálogo. Não utiliza o índice offline para autorizar
movimentações: saldos e identidade são conferidos online no momento de confirmar.

## Lista impressa para conferência física

Selecione os produtos e use **Imprimir lista** na barra flutuante do estoque.
O modal consulta os IDs selecionados no servidor, inclusive os que ficaram fora
da visualização atual, e mostra uma prévia com o saldo de **Loja** e **Depósito**
separados. A seleção permanece marcada ao fechar. **Sel. todos** conserva o
escopo da seleção existente: os produtos carregados na listagem atual.

A lista A4 contém código interno, nome, cor/tamanho, localização, saldos por local
e campos em branco para anotar a contagem física de cada local. Inclui data/hora,
totais e cabeçalho repetido nas páginas. Saldo não informado é identificado;
não vira zero nem é incluído como quantidade conhecida nos totais. A lista não
contém fotos, preços ou custos. Limite: 5.000 produtos por documento, sem omissão
silenciosa dos itens selecionados. Produtos excluídos ou inexistentes exigem
atualizar a seleção antes de gerar a prévia.

**Baixar PDF** funciona sem impressora configurada. Para imprimir, escolha uma
impressora A4 cadastrada e confirme uma cópia. A HP é sugerida quando há uma única
HP ativa; senão, uma única impressora A4 pode ser sugerida. Com vários destinos
compatíveis, a escolha é explícita. Tickets da 3nStar e etiquetas da Zebra mantêm
suas próprias filas. Não é necessária uma atualização do agente A4 existente.

O documento usa um snapshot assinado dos saldos consultados, identificado pela
data/hora da prévia; não afirma representar movimentações posteriores. A prévia
vale por 60 minutos para gerar o PDF ou iniciar uma impressão. A confirmação preserva esse snapshot
na fila e vincula a solicitação ao usuário e dispositivo. Falha de conexão deve
ser recuperada com a mesma solicitação, sem criar outra cópia. O estado da fila
não comprova a saída física do papel. Downloads e impressões não zeram nem
movimentam estoque: depois da contagem, use os ajustes existentes para corrigir
os itens conferidos, mantendo o histórico operacional.

O acesso é de ADMIN/GERENTE no frontend e no backend. Prévias e downloads não
enfileiram trabalhos; a confirmação explícita envia somente a impressora A4
escolhida. O PDF pode ser reconstituído a partir do snapshot do trabalho original.

## Movimentações nos cards

Os cards, a lista e as peças de uma grade não oferecem mais a saída rápida
**−1**. Use **Movimentar** para registrar entrada, saída ou ajuste, com as
validações e o histórico existentes. A remoção do atalho não altera saldos nem
apaga movimentos anteriores. **Movimentar** e **Editar** ficam lado a lado nos
cards, inclusive em Quadrados no celular e no desktop, com espaçamento compacto.
Com **Ver grades** ativo, salvar uma edição de produto, movimentação ou transferência
reconsulta as grades exibidas; o total do card e a quantidade de cada tamanho
acompanham o saldo confirmado pelo servidor. O botão **+ Grades** abre o gerenciamento
das peças de uma grade ou dos itens selecionados.

Ao abrir um modal com itens selecionados, a barra flutuante de ações sai da frente
dos controles. Cancelar ou concluir uma edição, transferência, vínculo a lote ou
agrupamento devolve a barra com os mesmos itens marcados, para conferência; **Limpar**
ou desligar **Selecionar** encerra a seleção. Na exclusão, apenas os produtos
efetivamente excluídos deixam de estar marcados. Se uma edição tirar um item da
lista filtrada, a seleção ainda o conta e avisa que está fora da lista atual.
Ajuste os filtros antes de editar, transferir ou gerenciar a grade em lote; essas
ações não abrem com apenas parte dos itens selecionados.

## Busca no catálogo

O atalho `/inventory?item_id=UUID`, usado pelas notificações e pelos detalhes de
venda, abre uma ficha de consulta do produto com fotos, descrição, atributos,
preço de venda e saldos. Busca somente aquele cadastro, independentemente da
paginação e dos filtros ativos; fechar preserva esses filtros e a seleção.
Não abre edição nem altera o estoque. Produto indisponível ou erro de conexão
aparece com uma mensagem e tentativa manual. Navegar para outro item ou trocar
de conta descarta respostas pendentes; saldo desconhecido não é exibido como zero.

Ao consultar um QR interno `INV-XXXXXX`, o produto exato aparece primeiro,
destacado com contorno azul, e os relacionados ocupam **os mesmos cards da
listagem**, lado a lado, sem uma seção adicional. Mesma grade e cor vêm primeiro,
seguidas das outras cores, marca/categoria e demais relações existentes. O contador
indica os itens exibidos (QR e relacionados), não o total de produtos daquela marca.
**Ver mais relacionados** mantém a paginação limitada. A identidade do QR permanece
exata; relacionados são contexto e podem estar fora dos filtros do resultado
original. Podem ser selecionados explicitamente na mesma listagem; isto não
vincula nem agrupa cadastros automaticamente. Alterar/limpar a busca, editar ou
sair cancela as consultas anteriores. Não há IA no caminho de busca.

Cores equivalentes em português, inglês e espanhol participam da busca, filtro
da API e seleções por cor de foto/dados/quantidades: `Black/Preto/Negro`,
`White/Branco/Blanco`, `Grey/Cinza/Gris`, `Brown/Marrom/Marrón`,
`Navy/Azul marinho/Azul marino`, entre outras regras explícitas. Combinações
como `Black + White` e `Branco e Preto` usam o mesmo escopo; azul comum, marinho
e off-white continuam distinguíveis nos filtros exatos. Buscar uma cor ampla
pode incluir tons cujo alias contém aquela palavra. Não há tradução automática
de nomes, marcas ou modelos (`Black Label` permanece pesquisável).
Valores gravados, IDs, saldos e grades existentes permanecem intactos. Repetir uma
cor equivalente no novo cadastro reutiliza a escolha, evitando variações duplicadas.

Na edição massiva, marca e categoria ficam somente em **Dados do produto em lote**,
com aplicação por grupo e revisão individual. Código de barras fica no editor
dedicado, incluindo leitura por item; foi retirado o segundo campo repetido no
card. A conferência individual dos dados começa recolhida e abre ao preparar uma
alteração, deixando os controles de estoque mais próximos no celular.
Preços/cor compartilhados e individuais têm escopos distintos e permanecem.
Ao ativar a grade de um novo produto, a quantidade inicial já digitada passa a ser
o padrão das variações, preservando os ajustes individuais posteriores.

Ao lado de **Selecionar**, a linha **Visualização** mostra o total de produtos
que correspondem à busca e aos filtros, mesmo antes de terminar a paginação.
**Ver grades** conta somente as peças correspondentes; os outros tamanhos
exibidos para contexto não aumentam esse total. Cada SKU/variante conta como um
item, independentemente da quantidade física disponível.

Durante a busca aparece **Buscando...**; durante a rolagem, **Carregando mais
itens...**, quantidade carregada/total e, ao terminar, **Fim dos resultados desta
busca**. O celular mantém um resumo visível mesmo com os filtros recolhidos.
Falha de uma página preserva os resultados já carregados e oferece nova tentativa,
sem afirmar que a busca terminou nem disparar tentativas contínuas. A listagem
não baixa todas as páginas em segundo plano: usa a rolagem ou **Carregar mais**.
Se uma nova busca falhar, a tela mostra o erro sem exibir como resultado os cards
guardados da busca anterior. O QR `INV-XXXXXX` usa a identidade exata do produto;
a ordenação dessa busca é uma expressão compatível com PostgreSQL, inclusive na
listagem de estoque e na visualização por grades.

### Fotos e consumo de memória

O catálogo pede `include_images=false` nas rotas de itens, grades e sugestões.
Essas respostas contêm `has_image` e omitem o conteúdo da foto original na consulta
SQL. Miniaturas autenticadas são pedidas em lotes de até 12 IDs em
`GET /api/inventory/items/thumbnails`, com no máximo dois lotes simultâneos.
A rota individual continua disponível. Só entram na fila fotos próximas da área
visível; componentes removidos são descartados e IDs repetidos compartilham a
mesma consulta. O navegador mantém no máximo 128 prévias por cinco minutos,
separadas por sessão e versão do item (até ~6 MiB); trocar visualização reutiliza
esse cache. Uma miniatura ocupada pode ser tentada novamente uma vez após 2 s.

O servidor produz JPEG de até 256px/48 KiB, serializa a conversão dos originais e
mantém um cache em memória limitado a 64 prévias. As miniaturas prontas também
ficam persistidas em `thumbnail_data`/`thumbnail_ready`: um lote já preparado usa
uma única consulta leve, sem reabrir as fotos originais, inclusive após deploy.
A primeira abertura de uma foto antiga ainda precisa prepará-la. A sessão de
leitura é fechada antes de esperar/converter. Mudanças na foto invalidam a prévia
por listener ORM e trigger PostgreSQL; alterações de nome/saldo não exigem nova
conversão. A escrita técnica da prévia não muda a data do produto nem gera auditoria
de alteração do cadastro. Fotos inválidas recebem placeholder.

A migração `e7f8a9b0c1d2` cria índices GIN com `pg_trgm` nas expressões usadas
pela busca e índices parciais para facetas/ordenação, somente nos itens não
excluídos. Os índices são construídos de forma concorrente; construções inválidas
interrompidas são recuperadas ao repetir a migração. Buscas antigas são canceladas
no navegador quando substituídas por outra; isso não garante cancelar uma query
que o PostgreSQL já começou. Grades completas deixam de ser buscadas na abertura
do modo comum; são carregadas ao usar grades, seleção ou cadastro.

Ampliar ou editar busca a foto original pela ficha individual. O editor só abre
depois dessa leitura, evitando apagar ou substituir a foto por uma miniatura ao
salvar/duplicar. Nenhuma imagem armazenada é regravada e não há consumo de IA.
A galeria ampliada abre em uma camada fixa sobre a listagem, tanto no celular
quanto no desktop. Fechar pelo ×, pelo fundo ou por Esc devolve a rolagem da
lista; a janela continua podendo ser fechada durante carregamento ou erro das fotos.
As APIs preservam o modo completo por padrão para consumidores existentes;
grades continuam retornando todos os metadados correspondentes, sem paginação.
Os contadores do dashboard são agregações SQL, sem carregar fotos ou cadastros
inteiros em memória.

A busca combina nome/categoria, descrição, marca, cor e **tamanho** no mesmo produto:
`Tênis tamanho 11`, `Armani 7`, `Boss 40`, `Tênis Boss 41`, `Camiseta tamanho S`
e `T-shirt tamanho M`. Aceita maiúsculas/minúsculas, acentos, `tam.`, `tamanho`,
`size` e `talle`. Camiseta e T-shirt são sinônimos na busca; tênis e sneakers também.
Tamanhos de roupas reconhecem as equivalências `P=S`, `G=L`, `GG=XL` e `XXL=2XL`.
Numeração de roupas continua exata: `40` não inclui `40.5`.
SKU/código completo continuam encontráveis, inclusive identificadores curtos.

### Detalhes e palavras-chave na descrição

Em **Novo item/Editar → Organização e limites → Descrição**, registre detalhes
visuais, material, acabamento e outras palavras úteis. Não é necessário repetir
essas informações no nome, SKU ou código de barras. Por exemplo, a descrição
“Camiseta de placa de metal, com logo emborrachado” permite buscar `placa`,
`metal emborrachado` ou `Boss placa tamanho S`, se a marca/tamanho corresponderem.
A ordem das palavras não importa; palavras comuns precisam corresponder ao mesmo
produto, podendo estar em campos diferentes. A busca ignora caixa e acentos,
inclui fragmentos e mantém os sinônimos de tipo de peça e as regras de tamanhos.

Descrições já salvas também participam, sem recadastrar nem sincronizar. Alterar
ou remover a descrição passa a valer na próxima consulta. Vale para itens,
grades e consultas de estoque do bot, com os mesmos filtros, permissões,
contadores e paginação. Nas grades, outros tamanhos exibidos como contexto não
somam como correspondências se não atenderem à consulta. A tolerância a erros
ortográficos continua restrita ao vocabulário descrito abaixo; não há correção
genérica de qualquer palavra da descrição nem interpretação de imagem nesta etapa.

A migração `l4a5b6c7d8e9` adiciona um GIN parcial `pg_trgm` na descrição normalizada,
construído com `CONCURRENTLY`, sem regravar produtos/fotos. O índice combina com
os índices existentes e se atualiza nas gravações normais; não há custo de IA,
varredura de descrições em Python nem carregamento das 50 mil peças no navegador.
O teste PostgreSQL isolado usa 50 mil itens sintéticos e verifica o índice na
listagem paginada e na contagem. Em uma execução local, consultas seletivas de
descrição levaram aproximadamente 0,1–1,4 ms de execução SQL (sem planejamento,
rede, serialização ou renderização). Isso não é SLA de produção: termos muito
curtos ou comuns, volume das descrições e recursos do banco alteram o custo.

### Escrita aproximada e referências de modelo

A mesma interpretação vale para itens, grades e consultas do assistente, antes da
contagem e paginação. Os filtros explícitos de marca, cor, local e tamanho continuam
obrigatórios. Exemplos:

| Busca | Correspondência |
| --- | --- |
| `Y 26`, `Y-26`, `Y26` | Modelo `Y-26-09`, sem interpretar 26 como tamanho |
| `8UB102`, `UB102`, `UB 102` | Referência `UB102` ou `8UB102`, mesmo com outros códigos no nome |
| `AF16548 UB102` | Primeiro os itens com ambas as referências; depois os que compartilham uma delas |
| `calsa` | Calça/calças, sem incluir calçados por essa palavra |
| `tsirt`, `camseta` | Camisetas/T-shirts; `tsirt G` mantém o filtro L/G |
| `Emprio Armani`, `Emporio Armnai` | Emporio Armani |

Erros de uma letra (inserção, remoção, substituição ou troca adjacente) são
comparados com tipos conhecidos e o vocabulário de marcas, categorias e cores
cadastradas. Palavras válidas/fragmentos existentes mantêm seu significado. A
expansão é limitada a oito alternativas por termo e não aplica similaridade a
números, tamanhos ou códigos de barras. Códigos de modelo aceitam separadores e
um único dígito inicial antes de duas ou mais letras e dois ou mais dígitos:
`8UB102/UB102`. Não corrigimos `DN0282` para `DN0281` por distância textual.

Resultados literais precedem aproximações na ordem padrão. A ordenação explícita
por data continua sendo respeitada. São relações **apenas para consulta**: não
fundem produtos, grades ou saldos e não modificam os nomes/SKUs. Números isolados
continuam podendo representar tamanhos; use o modelo completo para desambiguar.

Não há chamadas de IA nem carregamento de fotos/produtos em memória
para filtrar. O vocabulário pequeno é reaproveitado na requisição; as expressões
SQL preservam os índices existentes. Termos muito curtos podem não aproveitar
trigramas, e uma busca sem relação reconhecida ainda pode retornar vazia.

### Equivalências de calçados

A busca aplica a **tabela operacional definida pela loja**, sem substituir a
numeração do produto ou afirmar que fabricantes têm modelagem idêntica:

| US | BR | Boss | EU/IT (D&G) |
| --- | --- | --- | --- |
| 6 | 38 | 39 | 40 |
| 7 | 39 | 40 | 41 |
| 8 | 40 | 41 | 42 |
| 9 | 41 | 42 | 43 |
| 10 | 42 | 43 | 44 |
| 11 | 43 | 44 | 45 |
| 12 | 44 | 45 | 46 |
| 13 | 45 | 46 | 47 |

Cada linha inclui também os meios tamanhos: `chinelo 11` encontra 11/11.5 US,
43/43.5 BR, 44/44.5 Boss e 45/45.5 EU/IT. O tamanho exato na escala buscada vem
primeiro, seguido dos equivalentes, depois dos meios tamanhos. Buscar `11.5`
prioriza os meios tamanhos da mesma linha e também permite conferir os inteiros.
Aceita ponto/vírgula e escala antes/depois do número (`US 11`, `11US`, `43 BR`,
`44BOSS`, `45 EU/IT`). A ordenação por relevância ocorre antes da paginação;
se o consumidor pedir explicitamente ordenação por data, ela é respeitada.

- Indicação de escala no campo tamanho prevalece sobre a marca.
- Sem indicação: 6 a 13 (e seus meios tamanhos) são US. Números maiores usam BR;
  produtos da marca Boss/Hugo Boss usam a coluna Boss, e D&G/DG/Dolce & Gabbana usam EU/IT.
- Na consulta sem escala, aplicam-se as mesmas regras. `Tênis Boss 44` restringe
  a marca e usa sua escala; `Tênis 44BOSS` procura equivalentes entre marcas.
  O filtro separado de marca também orienta a interpretação.
- Expansão apenas em produtos cujo nome ou categoria identifiquem calçados
  (tênis, chinelos, sapatos, sandálias etc.). Roupas e itens sem essa identificação
  mantêm comparação literal, sem conversões. Não extrapola outras tabelas/faixas.
- A consulta preserva tamanho, SKU, código, grade e saldo originais. Não converte
  os cadastros nem sugere que peças aproximadas tenham ajuste garantido.

As rotas de itens e grades usam a mesma interpretação, aplicada antes da contagem
ou paginação. **Ver grades** mostra a grade completa quando uma de suas peças
satisfaz todos os termos e filtros, preservando o contexto dos outros tamanhos;
as grades correspondentes ao tamanho exato aparecem primeiro.
O assistente usa a mesma busca, inclusive quando recebe tamanho como campo
separado, e deve informar a numeração original de cada resultado. A consulta
não faz chamadas a provedores de IA.

A busca, a câmera e os modos de visualização ficam sempre acessíveis, inclusive
no celular. O botão **Filtros**, ao lado da câmera, abre somente as opções de
filtragem; o painel inicia recolhido em todas as larguras. Uma contagem no botão
e o resumo logo abaixo da busca indicam os filtros ativos mesmo com o painel
fechado. Recolher não limpa filtros, busca nem seleção. Escape fecha o painel e
retorna o foco ao botão; abrir um modal operacional também recolhe os filtros.

As opções mantêm os dropdowns do ERP e o painel tem rolagem própria limitada à
altura da tela. O cabeçalho compacto reúne voltar, **Estoque**, **Novo** e **Mais
ações**. Importação, etiquetas, conferência e histórico continuam no menu,
respeitando o perfil. A busca textual não conta como filtro oculto, pois seu
campo permanece visível; ordenação e modo de grades conservam suas preferências.
O filtro de situação usa um único menu com Todos, Baixo, Sem estoque, Excesso,
Inativos e Revisar estoque no celular e no desktop; os números do resumo não
duplicam esses botões. O filtro de categoria inclui **Sem categoria** mesmo quando
nenhuma categoria foi cadastrada, para localizar e classificar itens antigos;
categorias vazias ou só com espaços também entram nessa escolha.
Em **Ver grades**, a grade mostra outras peças como contexto, mas selecionar a
grade com **Sem categoria** ativo inclui apenas as peças sem categoria na edição
em massa. **Inativos** mostra somente os membros inativos da grade.

Uma busca ou filtro sem correspondências oferece **Limpar Filtros**, removendo
texto, status, marca, categoria, local e seleção de itens sem grade. O modo de
visualização e agrupamento é preservado. Uma lista vazia sem filtros permite
**Novo item**, sem afirmar que não existem outros produtos fora da seleção.

## Lotes de recebimento

**Estoque → Mais ações → Lotes de recebimento** organiza chegadas com nome livre,
data de recebimento e descrição. Por exemplo, “Leva 1” e “1ª leva do container”.
Em **Novo lote**, escolha o intervalo de **cadastro** e use **Buscar produtos**;
confira a lista, retire os itens indesejados e confirme. A consulta inclui todos
os cadastros do período, inclusive inativos, sem depender da página do estoque
carregada. Limites: 93 dias e 1000 produtos por seleção; períodos maiores pedem
um intervalo menor. As datas são dias inteiros em Brasília. No PostgreSQL, os
limites são convertidos para os timestamps UTC legados antes de consultar o índice.

Para escolher manualmente, use **Selecionar** nos produtos e **Vincular a lote**.
Pode criar um lote ou usar **Vincular seleção** em um já existente. **Conferir**
permite editar nome/data/descrição, adicionar produtos por outro período/seleção
e retirar um vínculo. **Ver no estoque** aplica o lote junto dos demais filtros;
**Limpar filtro** sai dele. Em **Ver grades**, aparecem somente membros daquele
lote, sem misturar tamanhos recebidos em outra chegada. A busca e os contadores
continuam no servidor, antes da paginação.

Um produto pode estar em várias chegadas, mas só uma vez em cada lote. A operação
não modifica família, fotos, SKU, data de cadastro, saldo ou movimentos. Este é
um agrupamento de cadastros: **não representa quantidades recebidas por lote nem
rastreabilidade física de unidades**. Entradas de reposição continuam em Movimentar.
Excluir um produto mantém a identificação histórica no lote; retirar do lote
remove apenas o vínculo. Consultas exigem login; alterações seguem ADMIN/GERENTE,
com auditoria de modificações. Repetir uma confirmação após falha de rede não
repete o lote nem seus membros. O servidor valida todos os IDs na mesma transação.

Migração `j2e3f4a5b6c7`: tabelas de lotes e vínculos, índices e FK que preserva o
nome/SKU histórico quando um produto sem vínculos operacionais é excluído de vez.
Nenhum produto existente é agrupado automaticamente durante o deploy.

## Exclusão definitiva de produto

Somente Lucas (`lucas@eleven.com`, ADMIN) vê **Excluir definitivamente** ao editar
um produto. O backend aplica a mesma autorização nas rotas
`GET /api/inventory/items/{id}/deletion-preview` e
`DELETE /api/inventory/items/{id}/permanent`. A desativação existente continua
separada; a seleção múltipla usa as mesmas rotas individuais. Não há ferramenta de exclusão no bot.

A prévia mostra nome, tamanho, cor, SKU, saldos e quantidade de movimentações a
remover. Após marcar a conferência e confirmar, apaga o item, a imagem armazenada
nele e suas movimentações sem vínculo operacional, inclusive a entrada inicial
de um cadastro de teste. Não exige zerar um estoque de teste. As demais variações
da grade permanecem. Auditoria conserva ator, identificação do produto, saldos e
quantidade removidos; não guarda a imagem nem recria o cadastro excluído.

Vendas PDV (inclusive canceladas), referências históricas pelo SKU, contagens de
inventário e movimentações com referências a pedidos/vendas/outras operações
impedem a exclusão. Referências de entrada pelo assistente são permitidas; suas
ações e mensagens históricas continuam preservadas. O bloqueio verifica vínculos
registrados, não infere relações por nomes iguais ou códigos de barras repetidos.
Pedidos em texto livre e linhas financeiras do Excel não possuem relação
estruturada com itens de estoque; esta regra não comprova ausência de menções a
um produto nesses textos.

A confirmação contém o SKU e o token da prévia. Alteração do produto ou de suas
movimentações exige nova conferência. A remoção é transacional e usa bloqueio da
linha e FKs PostgreSQL para impedir vínculos órfãos em operações simultâneas.
Falha de rede não provoca retentativa automática. Os testes de exclusão usam
somente produtos locais descartáveis; não se remove estoque real para validar UI.

## Histórico por produto e retirada do catálogo

Em **Estoque → Editar → Histórico**, a ficha apresenta criação, responsável,
última atualização, SKU/variante e saldos. As seções paginadas mostram:

- **Movimentações**: entradas, saídas, ajustes, transferências, responsável, motivo,
  local e saldo total antes/depois. No ajuste, a quantidade é o valor definido no
  local; não uma quantidade vendida. Transferência conserva o total.
- **Vendas**: vendas PDV distintas, inclusive canceladas, com suas linhas deste
  produto, data, vendedor, cliente, valores em G$, ID e estado da baixa de estoque.
  O total da linha e o total da venda inteira são identificados separadamente.
  ID do produto é vínculo direto; SKU exato em linha antiga sem ID é referência
  histórica. Mesmo nome/código de barras nunca cria vínculo.
- **Contagens**: sessão, local, saldo de referência, quantidade contada e aplicação.
- **Alterações**: auditoria de campos do produto, exclusiva de Lucas. Nomes antigos
  e valores não registrados não são reconstruídos; campos apenas sinalizados como
  alterados são apresentados dessa forma. Consultas não geram novos eventos.

`GET /api/inventory/items/{id}/history` exige autenticação e aplica o escopo de
vendas pessoais antes das contagens e da paginação. Movimentações de estoque são
operacionais; para venda fora do acesso, omite referência, notas, motivo livre e
autor, mantendo quantidades e saldos. Vendas excluídas aparecem somente para
Lucas, inclusive nos totais e detalhes financeiros deste histórico; os demais
perfis conservam o movimento de estoque sem os dados privados da venda.
As listagens `GET /api/inventory/movements` e `/movements/item/{id}` usam a mesma
permissão por página: movimentos PDV fora do acesso retornam `reference_id`,
`reason`, `notes`, `created_by` e `unit_cost` vazios. Quantidade, saldos, locais,
datas e identificação do produto continuam presentes; movimentos manuais mantêm
seus dados. Referências antigas UUID em hexadecimal ou maiúsculas são comparadas
sem reescrever o identificador histórico. A ocultação ocorre somente na resposta.
Dados ausentes não viram zero. Não há backfill nem inferência de lançamentos.
O histórico ainda não associa vendas operacionais/planilhas a itens, pois essas
fontes não possuem vínculo estruturado de produto.

Para produto com vínculos, o modal de exclusão oferece **Excluir e manter histórico**,
exclusivo de Lucas, em `POST /api/inventory/items/{id}/delete-from-catalog`.
Exige revisão e token do estado do produto; o atalho **Ver histórico e vínculos**
abre a seção que explica o bloqueio. A contagem do aviso é de vendas distintas,
e não de linhas de itens dentro da mesma venda.

Essa modalidade marca `deleted_at`/`deleted_by`, inativa e remove a foto. O registro
interno e seu SKU permanecem reservados para preservar FKs, nomes originais, saldos,
vendas, contagens e movimentações. Nas respostas históricas aparece **Produto
excluído — nome original**. Não é exclusão física da linha do banco nem simples
inativação reversível. Não há reativação pelo formulário, ajustes ou pelo bot.
As listas de estoque, inclusive inativos, grupos, opções, OCR, PDV, diagnósticos e
bot excluem esses registros. Lucas os encontra em **Histórico de excluídos**,
cuja consulta é paginada e não carrega fotos.

A retirada do catálogo não cancela vendas, não devolve dinheiro, não remove
faturamento histórico nem registra saída física fictícia. Saldos preservados não
entram no disponível. Uma venda com produto excluído que precise de devolução de
estoque exige revisão: a reposição é recusada atomicamente, sem reativar o
produto. No gestor de Vendas, Lucas pode escolher estorno sem reposição, com
prévia dos efeitos financeiros. A exclusão física para itens sem vínculos
continua disponível pelo fluxo anterior.

Migração: `f2a3b4c5d6e7`, sem alterar registros existentes. Testes de histórico,
permissões, exclusão do catálogo e concorrência usam bases isoladas. O teste
PostgreSQL comprova migração preservando linhas e movimentação concorrente
bloqueada após a retirada do catálogo. Nenhum produto real é removido no deploy.

## Cadastro unificado: foto, etiqueta e estoque

O cadastro segue o [padrão compacto de modais](UI_MODAIS.md), com ações persistentes
e organização/limites opcionais em seção expansível. Na listagem, a visualização
em cards se chama **Quadrados**; **Ver grades** continua sendo o agrupamento de variantes.

**Estoque → Novo item** e o atalho **Novo produto** do dashboard abrem o mesmo
cadastro, em três etapas:

1. **Foto e etiqueta**: duas fontes opcionais, em qualquer ordem. Pode usar só uma,
   ambas ou continuar sem imagens. Cada assistente adiciona sugestões à mesma
   conferência; não cria produtos nem lança estoque. Os provedores continuam
   independentes, sem uma terceira chamada paga para combinar os resultados.
2. **Conferência**: foto escolhida e dados em um formulário. Campos vazios recebem
   as sugestões; valores diferentes aparecem como escolhas **Manter formulário**,
   **Usar foto** ou **Usar etiqueta**. Preço e moeda são tratados juntos. Reabrir uma
   leitura já aplicada não desfaz correções manuais. As diferenças devem ser
   resolvidas e a revisão marcada; mudar os dados/foto reinicia a revisão.
3. **Estoque**: escolha loja/depósito e quantidade. O resumo informa produtos e
   unidades antes de criar. Quantidades não vêm da IA; zero cria somente o cadastro.

**Criar grade deste modelo** habilita a grade apenas por escolha do operador.
Em **Modelo de grade**, o **+** abre nome e tamanhos: por exemplo, nome **M ao 3XL**
e tamanhos **M, L, XL, 2XL, 3XL**. A prévia normaliza e remove tamanhos repetidos;
**Adicionar modelo** ou **Enter** salva todos os tamanhos digitados e aplica o
modelo, incluindo a peça base. Não é necessário confirmar cada tamanho antes.
O nome é apenas um rótulo: intervalos devem ser informados como lista de tamanhos.
Nomes de modelos repetidos geram orientação, sem sobrescrever a opção anterior.
Em **Cores**, o **+** abre um campo compacto na própria linha. Digite a nova cor e
clique em **Adicionar** ou pressione **Enter**. A cor vira um botão reutilizável e
é selecionada para a grade atual. **Esc** ou cancelar recolhe o editor; selecionar
uma cor já existente a reaproveita, sem duplicação.
Modelos e cores personalizados ficam salvos **neste navegador**, não no servidor:
reabrir o cadastro conserva os botões, mas outro dispositivo ou limpeza do navegador
não os conserva. Falha de armazenamento mantém o editor aberto com orientação.
O **×** das cores selecionadas retira apenas a seleção atual; o botão salvo permanece.
Para apagar qualquer botão, use **Editar opções**, ao lado do título da
grade. Aparece um **×** em todos os modelos e cores, inclusive os padrões; **Concluir edição**
recolhe os controles. Remover uma cor também retira sua seleção da grade em edição,
mas não altera a cor da peça base nem tamanhos. Remover um modelo apaga o atalho,
preservando os tamanhos já escolhidos no formulário. Padrões removidos ficam ocultos
por uma preferência local e não reaparecem ao reabrir o cadastro. Opções personalizadas
anteriores são preservadas. Pelo **+**, é possível adicionar a cor padrão novamente
ou cadastrar um novo modelo com o mesmo nome e os tamanhos desejados.
A remoção é salva no mesmo navegador e pode ser revertida cadastrando a opção
novamente. Se o armazenamento falhar, o botão e a seleção permanecem, com aviso.
Nenhum produto salvo ou histórico é alterado por essa organização de atalhos.
Salvar modelo/cor não cria produtos nem movimenta estoque: isso ocorre na confirmação
final do cadastro, após a conferência obrigatória.
Ao selecionar **S → 2XL**, por exemplo, a peça branca S (ou P) origina S, M, L, XL e 2XL
no mesmo grupo, com foto, marca, descrição e preços compartilhados. O tamanho da
peça base é preservado se estiver fora do modelo escolhido. Sem outras cores
selecionadas, todas as variações usam a cor da peça. É possível cancelar a grade
sem perder os dados e cadastrar somente a peça. O estoque informado na grade é
**por variação**, com total visível antes da confirmação.

Essa opção monta uma grade no novo cadastro. Para produtos já salvos, use as ações
descritas abaixo. Códigos de barras iguais não provam identidade. O cadastro
unificado mantém a regra de negócio da grade: **código de barras base + tamanho**
(por exemplo, `789123S`, `789123M`, `789123XL`), além de um SKU independente por
variação. A prévia mostra cada código resultante, inclusive na matriz de cores e
tamanhos. No produto avulso o código permanece como informado. Os tamanhos de uma
solicitação são normalizados e
deduplicados no backend. Cada chamada de criação de grade confirma produtos e
movimentações iniciais na mesma transação, com rollback se uma movimentação falhar.

O aviso de código de barras compartilhado no cadastro acompanha apenas o código
atual: trocar ou limpar o campo descarta respostas anteriores, inclusive ao voltar
ao mesmo código. Fechar a janela encerra essa verificação. Na edição, o próprio
produto é desconsiderado; o aviso continua informativo e não impede salvar um
código compartilhado após conferência.

**Nome das grades automáticas:** a tela mostra o nome do modelo a partir do membro
mais antigo disponível na grade, retirando somente o sufixo que corresponde ao seu
tamanho. Por exemplo, `Tênis Givenchy DN0281 11` aparece como `Tênis Givenchy DN0281`.
A grafia e os códigos do modelo são preservados; nomes personalizados continuam
como definidos. Isso vale também para grades antigas com identificadores UUID,
sem migração, alteração de produtos ou fusão por semelhança de nomes. O `group_key`
continua sendo a identidade interna para vínculos, expansão, linhas e operações.
Títulos, edição e avisos usam o nome legível. Ao agrupar produtos selecionados,
o seletor **Grade de destino** lista as grades pelo nome e envia a chave da opção
escolhida; **Criar uma nova grade** permite digitar um novo nome.

### Duplicar produto e adicionar cores/tamanhos a uma grade existente

Em **Estoque → editar produto**, os perfis ADMIN/GERENTE podem escolher **Duplicar
produto** (cadastro completo preenchido) ou **Adicionar grade** (mesmo editor de tamanhos, cores, modelos salvos e quantidades do novo cadastro). Exemplo: abrir o tênis 9 e criar o 8 sem reenviar a foto.
A operação usa os **dados já salvos**; cancelar retorna ao formulário e preserva
as edições locais. Foto, marca, cor, descrição, fornecedor, preços/moedas e limites
são copiados; SKU, vendas, movimentos e saldos não são copiados.

**Duplicar produto** abre o mesmo cadastro unificado, diretamente na conferência.
Todos os campos cadastrais ficam editáveis, incluindo nome, marca, cor, categoria,
preços/moedas, fornecedor, localização, limites, tamanho, código e foto. **Editar foto**
abre a imagem copiada no assistente atual: é possível trocar o arquivo, remover o
fundo localmente ou gerar no cabide com a confirmação de créditos já existente.
A imagem original e seus dados não são sobrescritos. Ao trocar só o tamanho, um
sufixo de tamanho no nome acompanha a alteração; o código é copiado exatamente e
pode ser conferido/editado, sem tentar adivinhar quais dígitos pertencem ao tamanho.

O seletor **Vínculo com o produto original** oferece **Adicionar à grade do produto original**
ou **Criar um modelo independente**, conservando a escolha explícita de família. Na mesma grade, tamanho+cor já existentes
são recusados. Quantidade inicial começa em zero. O novo endpoint
`POST /api/inventory/items/{id}/duplicate` exige ADMIN/GERENTE, versão da origem e
conferência, cria identidade própria e grava o item/grade/movimento atomicamente.
A identidade da operação e a impressão digital dos dados confirmados permitem
recuperar a mesma criação após perda da resposta, sem repetir estoque. Reutilizar
essa identidade com outros dados é recusado. O botão **Conferir resultado do cadastro**
reenvia exatamente a operação original. SKU, saldos e vínculos não são aceitos no
objeto de dados editáveis. Para vários novos tamanhos de um produto salvo, continua
existindo a ação separada **Adicionar grade**.

Em **Adicionar grade**, a mesma tela de grade do cadastro novo recebe os dados da
matriz já salva. Escolha modelos de tamanhos, adicione/remova cores e tamanhos,
remova combinações pelo × e ajuste quantidades por cor, tamanho ou linha. A prévia
mostra só as combinações novas; as existentes (inclusive inativas) aparecem como
**estoque preservado** e não recebem nova entrada. Quantidades começam em zero.
Fotos, marca, descrição, preços e demais dados vêm da matriz; o nome do modelo e
o código base são conferidos antes de criar. Para alterar os dados da própria
matriz, salve a edição antes de abrir Adicionar grade.

O código base é informado explicitamente, sem tamanho: não retiramos dígitos do
código original, pois podem fazer parte do código real. Cada código novo recebe o
tamanho ao final; campo vazio cria variantes sem código. O código original permanece
intacto. O endpoint aceita até 250 combinações tamanho/cor, com até 1.000.000 unidades
por combinação. Tamanhos e cores equivalentes são comparados antes de criar.

`GET /api/inventory/items/{id}/variants?all_colors=true` retorna o contexto de todas
as cores da família explícita. `POST` aceita uma matriz de `variants` com `size`,
`color`, `quantity`; o contrato anterior `sizes` permanece compatível na cor da
origem. Matriz, vínculo e movimentos são criados atomicamente. Repetir a chamada
não repete entradas de combinações existentes. Uma resposta incerta bloqueia a
edição até **Conferir tamanhos cadastrados**, que relê a matriz antes de nova revisão.

A leitura da prévia carrega a foto original somente do produto escolhido, junto
dos dados usados na conferência e no token de versão. As demais peças da grade
são consultadas apenas pelos campos do resumo de variantes, sem carregar fotos,
preços ou saldos e sem uma consulta adicional por peça. A identidade, ordem e
inclusão de tamanhos inativos permanecem iguais.

Na confirmação de novos tamanhos ou de uma duplicação, as mesmas linhas da grade
continuam bloqueadas na mesma ordem, inclusive outras cores e itens inativos.
A consulta não carrega as fotos dos demais membros: relê a foto original da
origem depois dos locks, preservando a verificação de versão. Uma foto alterada
durante a espera exige nova prévia. A resposta de novos tamanhos é preparada
antes do commit para não recarregar cada produto durante a serialização;
os campos e a confirmação transacional permanecem iguais. A duplicação continua
retornando o cadastro completo criado e respeitando sua identidade de operação.
`test_inventory_write_reads.py` verifica essas leituras e os contratos em SQLite
e PostgreSQL isolado, incluindo alteração concorrente da foto da origem.

No PostgreSQL, lock transacional por grade e locks dos itens serializam criações
concorrentes. Produtos, agrupamento e estoque inicial são uma transação; falhas
revertem tudo. Repetir tamanhos já criados não repete movimentações. Mudança dos dados
salvos desde a prévia retorna 409 e exige nova conferência. Se a conexão falhar, a
interface bloqueia o envio até reler os tamanhos cadastrados. Auditoria e histórico
usam os listeners normais de produtos e movimentações. As operações não fazem
alterações em vendas ou no histórico do produto de origem.

As prévias e leituras ficam em memória enquanto o cadastro está aberto. Reabrir
**Rever foto/etiqueta** conserva a leitura e a edição já feitas, sem disparar IA.
Falhar ou cancelar uma fonte não apaga os dados aplicados pela outra. A original
é exibida junto da imagem recortada/gerada para comparação, mas não é enviada no
cadastro do produto. Na edição de um item, as mesmas sugestões podem ser usadas
com revisão, sem alterar saldos por isso.

### Seletores no cadastro e na etiqueta

Marca e marca de referência da etiqueta usam `ErpDropdown`, compartilhado com
categoria, subcategoria, unidade, moedas, vínculo de duplicação, destino de
quantidades e seleção de recebimento. O estilo segue os seletores do cabeçalho:
contorno arredondado, seta e lista com opção ativa. Campos editáveis aceitam marca
nova; escolher uma sugestão aplica seu valor imediatamente. IDs são únicos por
instância, inclusive com o cadastro original e sua cópia abertos. A lista permanece
no modal, respeita o foco e fecha por escolha, toque externo ou Escape; perder foco
sem destino em um toque não descarta a escolha. Setas/Home/End e Enter permitem
uso por teclado. Marca de referência orienta os exemplos, mas não é preenchida
como marca detectada pela IA sem evidência da etiqueta.

No cadastro, edição, duplicação e criação de grade, **Categoria** e **Subcategoria**
são campos editáveis: escolha uma opção ou escreva um novo nome no próprio campo.
As sugestões vêm das categorias reais do catálogo inteiro, incluindo produtos
inativos e excluindo os retirados do catálogo; não dependem da página do estoque.
A consulta é feita ao abrir o formulário, sem carregar produtos ou fotos.
Não há opções artificiais **Outros** ou **Outra...**, nem uma segunda caixa para
digitar a categoria. Valores antigos continuam preservados ao editar.

Subcategorias são sugeridas dentro da categoria escolhida e ficam gravadas como
**Categoria > Subcategoria**. Caminhos antigos com mais níveis são conservados.
Trocar a categoria principal limpa a subcategoria anterior para não mover uma
classificação sem intenção; depois é possível escolher ou escrever a nova.
A escrita permanece no campo durante a edição; ao salvar, continuam valendo as
regras existentes do vocabulário de categorias. A nova opção passa a fazer parte
do catálogo quando o produto é salvo. Em caso de falha ao consultar sugestões,
o formulário informa o problema e permite tentar novamente ou continuar digitando.
O bloco **Grade de tamanhos e cores** mantém seus controles e prévia, sem o texto
de orientação “Escolha um modelo de tamanhos…”.

## Leitura revisável com IA

Em **Foto e etiqueta → Ler etiqueta**, o leitor aceita câmera ou arquivo
JPEG, PNG ou WebP estático. O serviço compartilhado de visão usa
`VISION_PROVIDER=auto`: prefere `DEEPSEEK_API_KEY` com
`DEEPSEEK_VISION_MODEL=deepseek-flash`; sem essa chave, usa `ANTHROPIC_API_KEY`
com `claude-haiku-4-5`. O ambiente também pode selecionar explicitamente
`deepseek` ou `anthropic`. Não há chave no frontend nem troca de provedor
após erro de uma leitura.

O backend valida os bytes, o formato real, a correspondência com o MIME informado,
o número de quadros e as dimensões. Limites do ERP: 5 MB, pelo menos 64 px por lado,
até 4096 px por lado e 16 megapixels. A imagem é decodificada, orientada, reduzida a
até 1600 px e reencodificada em JPEG sem metadados, somente em memória. Não se salva
a imagem do pedido de leitura em arquivo, cadastro ou banco de dados.

O contrato retorna nome/modelo, marca, tamanho, cor, GTIN, preço, moeda, transcrição,
qualidade de leitura e evidências textuais. Campos sem evidência permanecem nulos.
Códigos GTIN de 8/12/13/14 dígitos passam por conferência do dígito verificador;
um código inválido é removido da prévia, sem tentar corrigir seus dígitos.
Um preço sem moeda identificada também fica vazio: `$` sozinho não identifica a moeda.
A marca escolhida para localizar exemplos não é tratada como marca detectada.

A prévia exibe os campos revisáveis, trechos que sustentam a leitura e possíveis
cadastros com o mesmo código. **Adicionar à conferência** envia os rascunhos para
revisão conjunta no cadastro. O componente também preserva seu modo independente,
que exige revisão antes de **Usar no formulário**. Salvar um exemplo sempre exige
revisão explícita, mesmo no modo integrado. Nenhuma dessas ações cria o produto. A foto
não estabelece SKU, quantidade disponível, entrada, saída ou transferência.

**Salvar exemplo revisado** é uma ação separada. A tela avisa que ela guarda a imagem
sanitizada e os campos corrigidos no ERP para serem enviados como exemplos em
leituras futuras. Não é treinamento de um modelo novo. Exemplos antigos inválidos
são ignorados na leitura; não são apagados automaticamente.

A marca já informada no cadastro inicia a referência do leitor; uma escolha manual
no leitor tem prioridade, inclusive ao reabrir a conferência. As referências usam
os mesmos aliases de marca do estoque: por exemplo, **DG** e **Dolce & Gabbana**
localizam os mesmos exemplos, sem regravar o histórico. A leitura verifica até
12 candidatos recentes da marca e envia no máximo **3 exemplos válidos**; um exemplo
inválido não ocupa a vaga de outro válido dentro desse limite. Sem marca selecionada,
nenhum exemplo de outra marca é escolhido por suposição. O resultado informa quantos
exemplos foram realmente usados, sem preencher valores da etiqueta por cópia.

Na galeria **Exemplos de etiquetas salvos**, as marcas equivalentes compartilham a
mesma contagem. **Ver foto do exemplo** carrega somente a foto escolhida, sob demanda;
a listagem não carrega os originais no aplicativo. Isso permite conferir os padrões antes de guardar
novas referências. A conferência de precisão com etiquetas reais continua necessária:
os testes automatizados verificam seleção, contexto enviado e preservação dos exemplos,
sem medir acurácia do provedor nem treinar um modelo.

A IA pode errar mesmo quando fornece uma evidência. O GTIN válido não comprova
que os dígitos correspondem à foto, nem a autenticidade do produto. Não há contagem
automática de peças por foto, identificação de falsificações ou associação visual
com o catálogo. O fluxo aqui é de etiquetas; comprovantes dos Correios enviados ao
Telegram usam outro contrato.

Referências: [visão da DeepSeek](https://api-docs.deepseek.com/guides/vision/) e
[visão da Anthropic](https://platform.claude.com/docs/en/build-with-claude/vision).
Os limites acima são os limites locais do ERP, independentemente de limites maiores
disponíveis no provedor.

## Cadastro por foto do produto

**Foto e etiqueta → Adicionar foto** prepara a imagem e as sugestões para o mesmo
cadastro que recebe a etiqueta. Fotografe uma peça estendida inteira. A importação
aceita JPEG/PNG/WebP de até 15 MB/48 MP e reduz a imagem para 1600 px, sem EXIF.
O servidor valida novamente o formato real e os limites de imagem do ERP.

No app Android/iOS, **Tirar foto/Câmera** abre diretamente a câmera nativa e
**Escolher foto/Adicionar fotos/Enviar foto** abre a galeria, inclusive na edição
massiva. A câmera não grava automaticamente no álbum do aparelho. Cancelar mantém
a imagem anterior; resultados de um formulário fechado ou sessão encerrada não
são aplicados. Na galeria iOS, fotos HEIC são convertidas pelo seletor nativo para
JPEG antes da importação; o ERP continua validando o formato real da imagem.
No navegador, são preservados os seletores de arquivos existentes;
o suporte à captura direta depende do navegador. A correção nativa exige instalar
o APK atualizado e não é entregue apenas pelo deploy do site.

- **Sugerir dados** usa o provedor de visão já configurado, uma foto e até 650 tokens
  de saída. Sugere nome, descrição visual, categoria e cor. Marca e tamanho precisam
  de evidência textual legível; ficam vazios sem ela. A análise não prova autenticidade.
- **Remover fundo · grátis** executa U2NetP (Apache 2.0) em um Web Worker no navegador,
  usando ONNX Runtime Web. Modelo e runtime são carregados sob demanda do próprio
  ERP (aproximadamente 19 MB na primeira utilização). Não existe custo de API por
  recorte nem upload para segmentação. A foto mantém a pose original, centralizada
  em fundo branco. Bordas finas ou fundos semelhantes à roupa podem falhar.
- **Gerar no cabide** é opcional e exige um segundo clique que informa o uso de
  créditos OpenAI. Backend envia até cinco referências, prompt de preservação de detalhes, `n=1`,
  `quality=high`, saída JPEG 1536×1536; sem retries nem troca automática de modelo.
  A geração pode alterar estampas, logos ou o corte: a comparação com a original
  e a revisão humana são obrigatórias antes de aplicar. Original/recorte/gerada
  podem ser escolhidas e baixadas sem executar novamente a IA.

O atalho **Gerar foto no cabide** aparece em **Foto e etiqueta** e junto à foto na
**Conferência**, inclusive no celular. Ele reabre a foto já escolhida e a confirmação
de custo; sem foto, pede a seleção ou captura primeiro. Os controles de edição
ficam antes das prévias, no início do modal. Reabrir preserva a geração e o bloqueio
contra repetição de uma tentativa paga. **Adicionar à conferência** usa a geração
aprovada como principal e mantém a original nas adicionais. Recorte sem geração mantém
o fluxo de seleção anterior.

**Outras cores para gerar** aceita cores separadas por vírgulas. A cor original entra
sempre: bege + preto gera duas fotografias separadas do mesmo produto. Sinônimos
(ex.: Preto/Black) não duplicam gerações. Cada cor exige uma chamada paga confirmada;
a prévia informa a quantidade e reserva estimada de US$ 2 por imagem. O limite é o
espaço disponível na galeria de cinco fotos, preservando as existentes e a original.
A primeira geração vira principal; pode-se escolher outra geração como capa. Na
criação de grades, cada cor recebe a geração correspondente quando disponível.
As chamadas são sequenciais: a primeira falha interrompe o restante, conserva os
resultados concluídos e não repete automaticamente uma cobrança incerta.

Fotos de detalhes têm botões separados **Tirar foto** (câmera nativa no app) e
**Galeria de detalhes**. Toque numa miniatura para ampliá-la. Ao aplicar e salvar o
produto, a original e até quatro detalhes ficam em `photo_references`, separados
dos cinco espaços da galeria comercial. Reabrir o editor recupera essas referências;
duplicação e criação de grades também as preservam. A coluna JSON é nullable e
carregada sob demanda pelo endpoint de fotos com `include_references=true`, nunca
na listagem ou cache de consulta. O estúdio reutiliza essas referências reais quando
presentes, em vez da capa gerada. Fotos antigas não ganham referências retroativamente.

`OPENAI_API_KEY` existe somente no backend, via ambiente ou `/etc/secrets/openai.env`
no Render. Desde 03/12/2026, `PRODUCT_PHOTO_IMAGE_MODEL` padrão é
`gpt-image-2.6-sunburst`, com `PRODUCT_PHOTO_QUALITY=high`. O Mini foi retirado.
O custo é calculado quando a API informa todos os tokens: texto US$ 5/M,
imagem de entrada US$ 8/M e saída US$ 30/M. Ausência de uso aparece como custo
não confirmado; não equivale a custo zero. Não há fallback pago silencioso.
Para lotes persistentes, revisão e exportação, ver [Estúdio de produtos](ESTUDIO_PRODUTOS.md).

Os endpoints `/api/product-photo/status`, `/analyze` e `/catalog` exigem ADMIN ou
GERENTE. Não criam produtos, vínculos, códigos ou movimentações. Há limite inicial
por processo de 20 solicitações por usuário/operação/hora e 32 prévias simultâneas.
O cache em memória reutiliza a mesma foto/operação/usuário durante 10 minutos e
bloqueia solicitações sobrepostas ou repetidas após erro; reinícios e múltiplos
processos não compartilham esse cache. Não é idempotência de cobrança durável.
Falha/timeout não causa retentativa automática, e a interface bloqueia nova edição
paga da foto na sessão. Memória de prévias é descartada em novas solicitações após
o prazo, ou no reinício; não há histórico de arquivos de origem no banco.

No cadastro unificado, **Adicionar à conferência** aceita também apenas a foto,
sem nome e sem análise; a revisão é obrigatória no formulário conjunto. No modo
independente do componente, **Usar no cadastro** ainda requer nome e revisão.
Alterar dados ou escolher outra foto reinicia a conferência.
Preço, estoque, código de barras, SKU e variantes nunca são inferidos pela imagem.
O SKU continua sendo gerado pelo cadastro; códigos repetidos não mesclam produtos.
O botão normal de salvar continua responsável por persistir e movimentar o estoque.

Cada produto pode ter **até cinco fotos**: uma principal e quatro adicionais.
No cadastro novo, a galeria aparece em **Foto e etiqueta/Conferência**; nos produtos
salvos, também na aba **Foto**. É possível selecionar vários arquivos, fotografar,
remover uma foto e escolher a principal. A remoção da principal promove a seguinte.
Clicar na foto do estoque abre a galeria; só uma imagem ampliada é renderizada por vez.
A edição/geração por IA continua sendo uma ação opcional sobre a foto principal,
com as confirmações e limites existentes; adicionar fotos não chama provedores de IA.

A principal continua em `Item.image_data`. As adicionais ficam na coluna JSON
**deferred** `additional_images`, fora das respostas de catálogo, PDV e ficha comum.
`GET /api/inventory/items/{id}/photos` busca as adicionais somente ao abrir a galeria
ou o editor, com autenticação e bloqueio de produtos excluídos. JPEG/PNG/WebP novos
são comprimidos no navegador (até 1200 px e 340.000 caracteres de data URL por foto,
aproximadamente 250 KB de arquivo). O backend confere formato real, dimensões,
quantidade e tamanho. Processamento e miniaturas de 128 px são sequenciais.
A galeria não mantém um cache global de originais no navegador ou no servidor.

Falha ao buscar as fotos bloqueia o salvamento do editor até tentar novamente;
edições comuns e clientes antigos preservam as adicionais. Fotos inalteradas não
são reenviadas ao atualizar nome/preço. Duplicação e grades herdam a galeria da matriz;
a conferência de versão detecta mudança nas fotos. Grades usam uma escrita da
coleção com um único parâmetro de imagens, evitando um buffer grande por variante.
A exclusão do catálogo limpa a galeria e preserva o histórico existente.

### Fotos por cor na edição em lote

Em **Selecionar → Editar Massivo → Dados do produto em lote**, escolha
**Fotos por cor** e o grupo em **Aplicar dados a** (todos, cor ou tamanho).
Use **Enviar foto** ou **Câmera**. **Substituir foto principal** conserva as fotos
adicionais; **Adicionar à galeria** conserva a principal e acrescenta uma foto,
respeitando cinco imagens por produto. Se não houver principal, a imagem enviada
passa a ser a principal. Cada envio prepara uma foto por item; outro envio para
os mesmos IDs substitui a preparação anterior. Para adicionar várias fotos ao
mesmo produto, salve uma por vez ou use a galeria do editor individual.

**Editar foto** abre o mesmo editor de imagem do cadastro, sem campos de nome ou
descrição. Em **Foto de referência**, escolha um dos produtos do grupo; apenas a
foto original desse produto é carregada ao abrir o editor. Também é possível
editar uma foto recém-enviada pelo botão junto à prévia preparada. Sem referência,
o editor permite escolher ou fotografar uma imagem. **Remover fundo · grátis**
recorta uma única imagem no dispositivo, para reaproveitar em todos os destinatários
do grupo (todos, cor ou tamanho). Compare a prévia e clique em **Usar foto**; a
gravação só acontece no **Salvar** do editar massivo. O atalho junto à foto
preparada mantém os mesmos destinatários e a operação de substituir/adicionar.
Cancelar ou falhar conserva as fotos já preparadas. IDs e operação são congelados
ao abrir, e Salvar fica bloqueado enquanto o editor estiver aberto ou processando.
A edição opcional no cabide mantém a confirmação explícita de créditos existente;
abrir o editor e remover fundo não disparam geração paga.

É possível preparar fotos para várias cores antes de **Salvar**. A lista única
mostra a imagem preparada e se será uma substituição ou adição. Desfazer uma foto
preparada conserva o cadastro salvo. As fotos ficam vinculadas aos IDs no momento
do envio: editar a cor ou trocar o campo durante o processamento não muda os
destinatários nem interrompe a preparação. Salvar e fechar aguardam o processamento.

São até 20 fotos/operações diferentes por edição, cada uma para até 2.000 IDs.
Os arquivos seguem os limites da galeria, sem IA. A nova UI usa
`PATCH /api/inventory/items/batch/editor`, na mesma transação dos metadados e
quantidades. A rota nova evita que um backend antigo ignore a operação de adição
em um deploy. Rotas antigas são preservadas para os clientes anteriores.
Substituir não lê originais; adicionar consulta somente presença da principal e
contagem das adicionais e faz append no banco, sem carregar galerias em memória.
Os locks e a contagem atual impedem ultrapassar cinco fotos em envios concorrentes.
Uma galeria cheia recusa o lote inteiro, incluindo preços e estoque. A auditoria
registra os IDs e o campo alterado, sem o arquivo. O armazenamento continua por produto.

A migração `k3f4a5b6c7d8` acrescenta uma coluna nullable, sem regravar as imagens
anteriores. Não existe armazenamento separado da foto original em alta resolução;
use **Baixar foto escolhida** para conservar a prévia da IA. Cada variante possui
sua própria galeria no banco; imagens adicionais de grades não têm deduplicação de
armazenamento. Para um marketplace com muitas imagens, migrar mídia para object
storage é uma evolução separada. Veja [medição de desempenho da galeria](DESEMPENHO_GALERIA.md).

Código: `ItemFormModal.vue`, `services/productIntake.ts`, `ProductPhotoAssistant.vue`, `services/productPhoto.ts`, worker de recorte,
`api/endpoints/product_photo.py`, `services/product_photo.py` e contrato correspondente.
Testes usam fornecedores simulados, nunca imagens ou estoque da produção.

Referências: [preço do Mini](https://developers.openai.com/api/docs/models/gpt-image-1-mini),
[edição](https://developers.openai.com/api/reference/resources/images/methods/edit),
[retirada anunciada](https://developers.openai.com/api/docs/deprecations),
[U-2-Net](https://github.com/xuebinqin/U-2-Net) e
[ONNX Runtime Web](https://onnxruntime.ai/docs/get-started/with-javascript/web.html).

## Integridade das movimentações

O serviço de estoque bloqueia a linha do item e relê seus saldos por local antes de
movimentar. Isso evita usar um saldo antigo carregado na sessão antes de outra
transação terminar. As regras são compartilhadas pela API e pelas entradas do bot:

- Entrada/saída/transferência exigem quantidade inteira positiva; ajuste aceita zero.
- Saída exige saldo no local indicado, salvo confirmação de venda sem saldo no
  PDV comum descrita abaixo. Saldo disponível no depósito não é consumido
  implicitamente por uma saída da loja.
- Transferência exige locais válidos e diferentes, com saldo suficiente na origem;
  a soma de loja e depósito permanece igual. Não se zera a origem artificialmente
  para adicionar uma quantidade maior ao destino.
- Total divergente dos locais exige conferência e ajuste explícito. Saldos
  negativos seguem bloqueados nas movimentações comuns; a exceção restrita do
  PDV permite a venda confirmada e a restituição da venda ao local original.
  A movimentação não corrige silenciosamente os dados históricos.
- Qualquer saldo ausente (total, loja ou depósito) bloqueia entrada, saída,
  transferência e ajuste com conflito recuperável, sem registrar movimentação.
  O PDV também recusa baixar ou devolver estoque desconhecido, preservando a venda
  e seu estado quando a operação falha. Um zero cadastrado continua sendo zero.
- Lotes de transferências e edições com alteração de estoque são atômicos: se um item
  falhar, nenhum saldo ou metadado do lote é confirmado.
- Novas importações CSV/NF-e colocam o estoque inicial na loja e mantêm depósito zero,
  total coerente e movimento inicial. Dados já existentes não são reclassificados.

Não há migração ou correção automática de saldos históricos nesta atualização.
A conferência dos locais deve usar a contagem real, evitando transferir para uma
localização arbitrária apenas para fazer o total fechar.

O formulário de movimentação permite selecionar loja/depósito também no ajuste
físico, inclusive ajustar a zero quando não houver reserva naquele local. A criação de item avulso e de lotes com várias cores ainda usa
etapas distintas; uma chamada de grade de tamanhos é atômica. Se um item/parte da grade foi criado e a próxima etapa falhar,
o formulário mostra os nomes e SKUs já persistidos, atualiza a lista e bloqueia
repetir aquele cadastro. O operador deve conferir os saldos e movimentar somente
o que faltar. Uma interrupção de rede sem resposta de criação também pede essa
conferência: não se supõe que houve rollback no servidor.

### Peças separadas para pedidos

Reservar um pedido conserva o saldo físico da peça em Loja ou Depósito e separa a
quantidade indisponível para outras vendas. `stock_loja`, `stock_deposito` e
`current_stock` continuam representando o físico; `reserved_loja` e
`reserved_deposito` registram as reservas ativas. O disponível é a diferença e
acompanha cada resposta de catálogo, sem uma consulta adicional por produto.

Nos cards, listas e resumos de grades, os números **L | D** mostram o disponível;
quando há reserva, uma indicação discreta informa a quantidade reservada. O texto
acessível detalha ambos os locais. Na peça individual, tocar nessa indicação abre
Pedidos buscando seu código interno para localizar o cliente e a sacola. Contagens e ajustes continuam tratando o saldo
físico: não se deve zerar uma peça só porque ela está numa sacola separada.

Saídas comuns, transferências e reposição não consomem peças reservadas. Ajustes
não podem deixar o saldo físico abaixo das reservas; inativação e retirada do
catálogo exigem liberar ou concluir as reservas primeiro. A mesma validação é
aplicada no servidor após reler os contadores sob lock, inclusive quando o operador
está com uma listagem antiga. Finalizar o pedido libera sua reserva e baixa a
venda na mesma transação; cancelar a reserva não cria uma entrada física.

A reposição permanece limitada a itens com saldo físico **zero na loja**, mas
considera apenas o disponível no depósito. Um produto inteiramente reservado na
loja não é tratado como fisicamente zerado. A consulta local do navegador conserva
somente metadados e nunca usa reservas/saldos armazenados para autorizar uma operação.

## Conferência dos cadastros e saldos

O botão **Conferir estoque** abre um diagnóstico sob demanda dos itens ativos.
A consulta sinaliza total diferente de loja + depósito, saldos negativos, campos
de saldo ausentes e códigos de barras compartilhados por mais de um cadastro.
Não lê fotos, preços ou dados de clientes para produzir o diagnóstico.

Os contadores abrangem todos os itens ativos, antes da busca e paginação. Um item
pode ter mais de um alerta; a soma dos tipos não equivale à quantidade de produtos
afetados. A tabela contém apenas os produtos com alertas e permite abrir o cadastro
para revisão. Atualizar o painel apenas consulta novamente, sem ajustes automáticos.

Códigos são comparados removendo espaços, tabulações, quebras e espaço não separável.
Zeros à esquerda, pontuação e caixa são preservados, pois códigos alfanuméricos
podem ter significado diferente. Um código repetido é evidência para conferir a
etiqueta e a variante: não é prova de cadastro duplicado e não provoca fusão.

A coluna diferença corresponde ao total cadastrado menos a soma dos locais.
Quando falta algum saldo, a soma/diferença permanece indisponível, sem substituir
o valor ausente por zero. Saldos podem mudar durante a consulta; atualize antes de
decidir o ajuste e faça a contagem física pelo fluxo apropriado.

`GET /api/inventory/diagnostics` exige sessão autenticada e suporta filtros por
tipo, busca literal e paginação limitada. `services/inventory_diagnostics.py`
executa agregações SQL antes da paginação, sem carregar imagens do catálogo.
`test_inventory_diagnostics.py` cobre grupos normalizados, ausência de dados,
paginação, isolamento de inativos, ausência de gravação e somas grandes no PostgreSQL.

### Cadastros com saldo não informado

A lista, o cadastro e as consultas por código/grade aceitam saldos legados nulos.
O ERP exibe **— / Não informado**, mantém os valores originais e permite revisar
metadados do produto. Esses itens têm alerta próprio (`unknown`) e filtro
`status=unknown_stock`; não são classificados como estoque zerado, baixo ou alto.
O resumo acrescenta `unknown_stock_count` sem ocultá-los da quantidade de itens ativos.
Se alguma variante não tem total cadastrado, o total da grade também fica ausente,
em vez de mostrar a soma parcial como saldo completo.

No bot, a consulta preserva saldos ausentes por local, informa quantos cadastros
estão incompletos e separa o subtotal dos valores conhecidos. `nao_informado`
procura o saldo ausente no local solicitado. A agregação considera todos os
produtos filtrados antes da paginação; nenhum resultado ou horário é inventado.

Esta compatibilidade de leitura não é um reparo de dados: não há backfill nem
migração. A restauração de saldos desconhecidos exige conferência física e um
procedimento explícito que preserve o valor anterior ausente. O ajuste comum
continua bloqueado nesses casos, pois seu histórico exige saldo anterior conhecido.


## Idiomas

Lista, filtros, importação, leitor de código, edição individual/em lote, grupos,
transferência, movimentação e exemplos têm interface reativa em português, espanhol
e inglês. `components/inventory/i18n.ts`/`messages.json` guardam o vocabulário local e
reutilizam mensagens comuns do ERP. Números acompanham o idioma selecionado.

Trocar idioma não altera `loja`, `deposito`, tipos de movimento, moedas, códigos,
nomes de produtos/clientes, categorias já armazenadas ou modelos criados pelo usuário.
Mensagens conhecidas do serviço de estoque são traduzidas; detalhes inéditos vindos
do servidor/importação preservam o texto original para permitir diagnóstico.

## Código e testes

- `services/ocr_images.py`: validação e sanitização em memória.
- `services/ocr_service.py`, `schemas/ocr.py`, `api/endpoints/ocr.py`: leitura e contrato.
- `components/inventory/OcrScanner.vue`: câmera, arquivo, revisão e exemplos separados.
- `services/inventory_service.py`: conservação dos saldos, custos e movimentações.
- `tests/test_inventory_ocr.py`: imagens inválidas, evidências, moeda, GTIN, leitura sem
  escrita, exemplos explícitos, conservação e rollback de lotes.
- `OcrScanner.test.ts`: revisão obrigatória, marca não inventada, moeda e idiomas.
- `InventoryFlow.test.ts`: troca de idioma com modal aberto, validação reativa,
  parâmetros intactos, ajuste zero no depósito, cadastro parcial e timeout incerto.
- `tests/test_inventory_postgres.py`: duas saídas simultâneas de oito unidades contra
  saldo dez, com instâncias ORM previamente carregadas: uma saída aceita, outra
  rejeitada por saldo insuficiente, saldo final dois e uma única movimentação.
- `tests/test_inventory_unknown_stock.py`: leitura, filtros, edição de metadados,
  zero conhecido e bloqueio/rollback de movimentações com qualquer saldo ausente.
- `tests/test_assistant_unknown_stock.py`: totais incompletos antes da paginação,
  subtotais conhecidos e distinção entre consulta vazia, zero e saldo ausente.
- `tests/test_pdv_unknown_stock.py` e `test_pdv_unknown_stock_postgres.py`: criação
  e cancelamento sem efeitos parciais; releitura após espera real por lock.
- `tests/test_pdv_stock.py`, `test_pdv_stock_postgres.py` e `test_pdv_stock_audit.py`:
  quantidades exatas, conservação por local, concorrência e auditoria transacional do PDV.

As verificações locais usam imagens sintéticas e respostas simuladas do provedor.
SQLite testa regras e estado. O teste de concorrência foi executado em PostgreSQL
local com schema descartável e remoção ao terminar, usando `ACCESS_TEST_DATABASE_URL`.
Esses testes não comprovam qualidade visual real da IA; ela exige conferência de
resultados reais com revisão humana.

## Estoque no PDV

As baixas de vendas e as entradas de cancelamento usam o mesmo serviço de estoque
das movimentações. Uma venda de catálogo exige produto existente e ativo,
quantidade inteira positiva e, por padrão, saldo suficiente no local informado. O limite por
linha é 9.999.999 unidades, compatível com a coluna de quantidade do PDV.
Itens avulsos não movimentam o catálogo; admitem quantidades positivas com até três
casas decimais, no máximo 9.999.999,999. Nenhuma quantidade é truncada para concluir
a operação. Avulsos não alteram estoque mesmo quando um registro antigo contém um
vínculo de produto.

O servidor bloqueia os produtos por UUID em ordem estável e relê os saldos após
adquirir os locks. Linhas repetidas do mesmo produto consomem o saldo acumulado;
o saldo do depósito não completa uma saída da loja. Saldo ausente, divergente ou
acima do limite numérico recusa toda a operação; saldo insuficiente/negativo exige
a confirmação excepcional descrita abaixo.
Se o segundo item falha, o primeiro não fica baixado: venda, itens, pagamentos,
movimentos, débito de fiado e eventos de auditoria das mutações são revertidos juntos.

A venda comum aceita `allow_negative_stock: true` somente após confirmação
explícita no carrinho. A opção vale apenas para aquela venda e não fica ativada
globalmente. Com saldo conhecido e total coerente, o local pode passar de `0` para
`-1`, ou acumular novas saídas negativas para conferência posterior. Se houver
reserva no local, a venda continua limitada ao saldo livre; nenhuma reserva é
consumida pela exceção. Produtos inativos/excluídos continuam bloqueados. Pedidos
reservados e condicionais não aceitam essa exceção durante o acerto no PDV.
Saídas que resultam em saldo negativo registram `pdv_sale_negative_stock`, usuário,
venda, local e saldos antes/depois. Ajustar o inventário exige a conferência física
habitual. Transferências, bot e demais saídas não ganham permissão de negativar.

O cancelamento bloqueia a venda antes dos produtos e devolve a quantidade ao local
original uma única vez. É possível devolver estoque de um produto que ficou
inativo após a venda. Uma restituição parcial pode corrigir o saldo de `-2` para
`-1` e depois para `0`; não exige inventar uma entrada prévia. Correções da venda
que retiram mais estoque mantêm a validação de saldo suficiente. Dados legados sem produto/local ou com quantidade de catálogo
fracionária exigem revisão; o sistema não inventa o local nem arredonda a devolução.
O histórico original é preservado. A permissão de vendas pessoais continua sendo
verificada na leitura. Cancelamentos e demais alterações são exclusivos de Lucas.

Na tela, a busca indica o saldo por loja/depósito e permite escolher o local.
Linhas de locais diferentes permanecem separadas. O carrinho considera todas as
linhas do produto/local, mesmo com preços diferentes, ao limitar a quantidade.
Esses valores são uma referência da consulta, não uma reserva: o servidor
confere o estoque novamente ao concluir. Erros de consulta não são tratados como
produto inexistente nem abrem automaticamente o cadastro avulso.

Conflitos conhecidos preservam o carrinho e os pagamentos para correção. Uma
resposta de rede ausente ou erro de servidor deixa o resultado da conclusão
incerto e bloqueia novo envio daquele rascunho. Confira o histórico antes de limpar
o carrinho e tentar de novo. O POST de criação ainda não tem chave de idempotência;
a trava na tela não garante execução única entre dispositivos ou chamadas diretas.

O gestor documentado em [VENDAS_PDV.md](VENDAS_PDV.md) permite correção, devolução
parcial, estorno integral e exclusão com histórico. Estoque e fiado são ajustados
atomicamente; a prévia identifica o valor a devolver por fora do ERP. Nenhum
reembolso bancário é automatizado. O BI Excel não cria vendas ou baixas no PDV.


## Contagem física por local

Novas sessões de inventário exigem `count_location` explícito: `loja` ou
`deposito`. `location_filter` continua sendo metadado livre e não define o local
contado. A resposta da sessão inclui o novo campo. A migração
`b8c9d0e1f2a3`, após `a7b8c9d0e1f2`, somente acrescenta a coluna nullable:
todas as sessões antigas mantêm `count_location=null`, quantidades, estados e
linhas originais. Não há backfill por suposição, fusão ou remoção de duplicatas.
O downgrade automático é recusado para não perder o escopo das novas contagens.

- A leitura recebe o UUID do produto escolhido e quantidade inteira de zero a
  2.147.483.647. O saldo de referência é apenas o local contado, capturado novamente
  a cada recontagem. O total do item não é usado como saldo daquele local.
- Sessões abertas ou em contagem aceitam leituras; a primeira leitura passa a
  sessão para contagem. A aplicação exige revisão e pelo menos um produto contado.
  Em revisão, é possível retornar à contagem para conferir novamente. Sessões
  aplicadas e canceladas são terminais: não reabrem nem aceitam novas leituras.
  Marcar o status como aplicado diretamente é recusado; somente a aplicação real
  ajusta saldo e registra responsável/movimentações.
- A sessão é bloqueada antes dos produtos; aplicações bloqueiam os produtos por
  UUID em ordem estável. Leituras simultâneas do mesmo produto atualizam uma única
  linha. Duplicatas históricas são detectadas e bloqueiam a aplicação, sem escolher
  um registro arbitrário ou apagá-lo. Todas as alterações do lote são atômicas.
- Após obter os locks, a aplicação confere novamente o saldo atual **do local**
  contra a referência capturada. Se o saldo desse local mudou, retorna conflito
  e pede recontagem. Movimentação somente no outro local não invalida a leitura;
  seu saldo é preservado. Total/local desconhecido ou outro local negativo impede
  a aplicação, sem presumir zero ou redistribuir saldo.
- Sessões antigas sem escopo continuam consultáveis e podem ser canceladas quando
  não forem terminais. Não aceitam leitura ou aplicação: o operador deve iniciar
  outra contagem com local explícito. O editor geral permite consultar saldos nulos
  e editar metadados; restaurar quantidades ausentes exige revisão técnica, não
  correção automática por esta migração.
- Códigos de barras duplicados retornam todos os candidatos. O PDV e o bot não
  escolhem automaticamente o primeiro; movimentações usam o produto identificado.
  O bot também rejeita códigos repetidos entre produtos de uma mesma solicitação,
  tanto ao preparar quanto ao confirmar um lote. Isso não cria unicidade global
  nem altera os códigos já cadastrados.

Não existe atualmente uma tela consumindo o fluxo de sessões; os endpoints e o
wrapper do frontend continuam disponíveis. Clientes antigos da API precisam
informar o novo campo em `POST /api/inventory/sessions` e seguir as transições.

`tests/test_inventory_sessions.py` cobre local, estados, recontagem, histórico,
quantidades, lotes, ambiguidade e rollback em SQLite sintético.
`tests/test_inventory_sessions_postgres.py` valida a migração aditiva, duas leituras
concorrentes, aplicação única, movimentação enquanto se espera o lock e ordem
estável entre sessões com produtos em comum. Esses testes usam apenas schemas
locais descartáveis; não corrigem nem consultam o estoque de produção.

### Nome do produto e códigos de modelo

O nome/título preserva as maiúsculas e minúsculas escolhidas na conferência:
`Tênis Givenchy DN0281`, `TÊNIS GIVENCHY DN0281` e `Tênis Givenchy dN0281`
são salvos como digitados, sem capitalizar palavras automaticamente. O cadastro,
a edição, a criação de grades e o bot removem apenas espaços redundantes; a grade
continua acrescentando o tamanho ao nome. Duplicação e novos tamanhos também
preservam a grafia revisada. Busca e verificação de duplicatas continuam ignorando
diferenças de caixa, sem alterar o texto exibido.

Marcas, cores e categorias seguem o vocabulário unificado abaixo. A correção não
reescreve títulos antigos, pois a grafia original não pode ser deduzida com segurança.
Um título antigo pode ser editado e salvo com o código desejado.

### Vocabulário unificado de marcas, categorias e cores

O estoque compara marcas, cores e categorias sem distinguir maiúsculas, minúsculas,
acentos ou espaços repetidos. Hierarquias usam `Calçados > Tênis`. `PRADA`, `Prada`
e `pRADA` pertencem à marca **Prada**; `EA7 Emporio Armani`, `Emporio Armani` e
`Empório Armani` pertencem a **Emporio Armani**. Os aliases são explícitos:
Armani Exchange, Giorgio Armani e EA7 isoladamente não são unidos automaticamente.
Cores de significados diferentes, como Navy e Azul, também permanecem distintas.

A regra de persistência se aplica a cadastros ORM: formulário, bot, CSV, edição em
lote, duplicação e novas grades. Os filtros reconhecem também grafias antigas e
acentos; a categoria principal inclui suas subcategorias. A busca corrige pequenos erros em tipos conhecidos de produto, conforme a seção de
aliases. Não há união automática de produtos ou grades por semelhança de nomes. SKUs,
códigos de barras e nomes de modelos mantêm suas identidades.

A migração `d6e7f8a9b0c1` consolida somente marca/categoria/cor dos produtos não
excluídos, guardando os valores anteriores em `inventory_taxonomy_snapshot_v1`.
Não altera saldos, IDs, grupos, timestamps, vendas ou histórico. O snapshot é de
recuperação, não uma tabela de uso do aplicativo; uma restauração requer migração
explícita para preservar edições feitas depois. Os filtros também consolidam
valores antigos caso uma integração externa grave diretamente no banco; escritas
SQL externas devem usar as mesmas regras, pois não passam pelo listener ORM.

### Seleção múltipla e identificação visual de grades

**Selecionar** ativa as ações da seleção; **+ Grades** aparece na barra para
vincular produtos a uma grade existente ou criar uma nova. **Selecionar todos** inclui apenas os produtos da
visualização atual (e os membros dos cards de grade exibidos), sem adicionar
grupos ocultos.

### Gerenciar produtos em grades existentes

Uma grade pode reunir tamanhos e cores diferentes do mesmo modelo. No card de uma
grade, **+ Grades** abre a gestão dos membros: é possível buscar um produto avulso,
vinculá-lo à grade e remover apenas um membro. No card de um produto avulso,
**Vincular à grade** mostra grades semelhantes e permite buscar outra pelo nome ou
referência. Ao selecionar uma peça e tocar em **+ Grades**, a gestão permite
vinculá-la, transferi-la ou removê-la da grade. Com várias peças avulsas
selecionadas, **+ Grades** permite vinculá-las a uma grade existente ou criar
uma nova; a criação exige ao menos duas peças. Se todas as peças selecionadas
já pertencem à mesma grade, abre-se a gestão dessa grade. A escolha e a
confirmação são explícitas.

As sugestões comparam o nome do modelo, marca, categoria e unidade, ignorando
apenas os sufixos de tamanho/cor que correspondem aos campos do próprio item.
Em cadastros antigos sem tamanho preenchido, somente letras de tamanho conhecidas
no fim do nome podem ser retiradas; números permanecem parte do modelo.
Assim, `Boné Boss 2001020` mantém `2001020` como parte do modelo e pode sugerir
outra cor. Código de barras igual, sozinho, não cria nem sugere vínculo. A busca
e as sugestões são limitadas e carregadas ao abrir a gestão, sem consultar cada
card da listagem. Se não houver sugestão, a busca manual continua disponível.
As sugestões gerais da barra **Selecionar** consideram até 1.000 avulsos recentes;
o painel de uma peça ou grade faz busca dirigida no catálogo, e a busca manual
permite encontrar candidatos fora desse recorte.
Em grades geradas com o nome da primeira cor, o título passa a mostrar só o modelo
quando a grade ganhar outras cores; a chave interna não muda.
No cadastro de uma grade com várias cores, o nome usado para todas as variações
retira apenas os sufixos de tamanho e cor presentes nos campos da peça inicial,
mantendo a referência numérica do modelo.

Vincular, transferir para outra grade ou remover o vínculo exige ADMIN/GERENTE.
O backend confere que a grade de destino existe, que a combinação tamanho/cor
ainda não está nela e que o vínculo do produto não mudou desde a conferência.
Uma divergência pede atualização da lista antes de tentar novamente. Essas ações
alteram somente o `group_key`: não criam produto, não ajustam saldos e não apagam
vendas, movimentações ou histórico. O SKU e o código interno permanecem os mesmos.

Somente Lucas vê **Excluir** na barra. O modal lista cada SKU/variante, saldos,
movimentações e vínculos, distinguindo exclusão física de retirada com histórico.
Uma conferência explícita autoriza as operações indicadas. Cada item usa seu
próprio token e a autorização do backend, sem contornar vínculos ou auditoria.
As operações são sequenciais e transacionais **por produto**, não por seleção
inteira. Em falha ou resultado incerto, a sequência para: sucessos permanecem
identificados; os pendentes exigem nova prévia e confirmação. Não há retentativa
automática. Sair da página impede o início de novas exclusões da seleção, mas
não cancela uma requisição já enviada.

Fora de **Ver grades**, os cards mostram um identificador de grade e uma linha
entre vizinhos com o mesmo `group_key`. A linha acompanha as quebras de linha e
o redimensionamento em Quadrados, Compacto e Lista. A numeração é relativa à
lista visível; o nome/código real aparece no tooltip. Cards não adjacentes seguem
identificados, sem linhas atravessando outros produtos. Não se infere grade por
marca, nome, cor ou código de barras, nem se alteram filtros ou ordem dos itens.

### Seleção por toque e janelas de cadastro

No touchscreen, deslizar sobre os cards mantém a rolagem nativa; a seleção é feita
por toque. Arrastar para selecionar continua disponível com mouse. Os listeners
pertencem a um único gesto e são removidos em cancelamento, perda de foco, saída da
seleção e desmontagem. A supressão do clique pós-arraste vale apenas para um card
na mesma lista e expira imediatamente; não captura uma confirmação posterior em
um modal. Ver [navegação e confirmações do cadastro](UI_MODAIS.md#cadastro-e-grade-navegação-e-confirmação).

### Remover variações antes de cadastrar a grade

Após selecionar um modelo, como **S → 2XL**, a prévia tem um **× em cada linha**.
Remover P e M deixa apenas L, XL e 2XL para criação. Com várias cores, o × remove
somente aquela combinação de tamanho e cor. **Restaurar variações removidas**
recupera as linhas; aplicar um modelo de tamanhos novamente também refaz a prévia.
O contador e o estoque inicial total consideram apenas as linhas restantes.
Remover todas bloqueia a criação, sem cadastrar uma peça avulsa por engano.

A exclusão é apenas da prévia: não apaga produtos existentes nem altera os modelos
salvos no navegador. Durante o envio ou após uma criação parcial/incerta, a seleção
fica protegida pelo fluxo de recuperação existente.

### Ordem de cadastro e conferência de quantidades

O estoque inicia em **Adicionados mais recentemente** para todos os perfis. Essa
opção ordena por data de criação, sem confundir edição ou movimentação com cadastro
novo. **Ordem padrão** continua disponível no seletor. A API aplica a ordenação
antes da paginação, com desempate por ID;
busca, filtros e carregamento progressivo permanecem ativos. Em **Ver grades**, a
posição do grupo considera o cadastro mais recente entre suas variações visíveis.
Limpar filtros conserva a ordem escolhida; selecione **Ordem padrão** para voltar.

No cadastro de um novo produto com grade, cada linha da prévia tem **Qtd.** editável.
**Estoque inicial por tamanho** continua sendo o padrão das linhas sem ajuste.
**Aplicar quantidade a** permite definir todas as variações, uma cor em todos os
seus tamanhos ou um tamanho em todas as cores. O botão **Aplicar** substitui apenas
as quantidades das linhas selecionadas e presentes na prévia; não restaura linhas
removidas. Alterar o padrão não apaga ajustes individuais. Restaurar uma variação
recupera seu ajuste anterior; sair do modo grade descarta esses ajustes.

A conferência mostra variações (cadastros/SKUs), peças e grades completas por cor.
Uma grade completa equivale a uma peça de cada tamanho **selecionado naquela cor**;
sua quantidade é o menor saldo entre essas linhas. Por exemplo, cinco tamanhos em
branco com 3 peças cada, azul com 4 e preto com 8 somam **15 variações, 75 peças e
15 grades completas**. Quantidades desiguais podem deixar peças fora de conjuntos
completos. Zero cria a variação sem entrada de estoque; não remove o tamanho.

A API `POST /api/inventory/items/grade` aceita `stock_by_size`, com quantidades
inteiras não negativas por tamanho. O campo é opcional; consumidores anteriores
continuam usando `initial_stock`. Tamanhos desconhecidos/repetidos no mapa e
quantidades inválidas são recusados antes de gravar. Cada chamada de grade mantém
itens e movimentos na mesma transação; o fluxo de recuperação de criação parcial
entre cores permanece. As quantidades finais são lançadas no local escolhido.
O frontend usa a rota equivalente `/items/grade/quantities`, para que um backend
ainda anterior à atualização recuse o pedido em vez de ignorar as quantidades.
Essa edição se refere à prévia de **Novo item**; adicionar tamanhos a um produto já
salvo continua usando seu fluxo de conferência próprio.

Na seleção múltipla da listagem, a barra também informa quantas grades distintas
estão representadas e quantas peças pertencem **aos itens selecionados**, somando
loja e depósito. Não inclui automaticamente outros tamanhos do grupo. Se algum
saldo não estiver confirmado, o total aparece como **Não informado**. Essa contagem
de grupos existentes é distinta dos conjuntos completos calculados na prévia.


## Correção de nomes, tamanhos e busca (15/10/2026)

**Selecionar → Editar Massivo → Corrigir nomes em lote** permite localizar uma
palavra/trecho e substituí-la nos nomes selecionados, ignorando caixa. A prévia
mostra antes/depois; **Aplicar correção aos nomes** apenas prepara a edição,
e **Salvar** confirma no backend com as permissões e auditoria existentes.
`Biss → Boss` mantém `Y-26-09` e o tamanho de cada item. Não interpreta expressões
regulares, não altera palavras parciais nem sobrescreve códigos/modelos por similaridade.

Nos formulários de estoque, os campos numéricos têm +/− em celulares e telas de toque.
Eles respeitam os limites de cada campo e não focam o texto ao tocar nos botões.
Na edição em lote, o motivo é opcional; o histórico registra o responsável e um
motivo contextual quando o campo fica vazio. Os controles não movimentam estoque
antes da confirmação do formulário.

**DolceGabbana, Dolce&Gabbana, D&G e DG** usam **Dolce & Gabbana** como marca.
Tamanhos de roupa usam **S (P), M, L (G), XL (GG), 2XL (XXL)**. Criação, duplicação,
grade, importação, filtros e busca compartilham as equivalências. Grades antigas
salvas no navegador são interpretadas com os mesmos tamanhos; uma grade não cria
um novo S quando já contém P. Quantidades conflitantes para P e S na mesma
requisição são rejeitadas para evitar perda de quantidade.

A migração `i1d2e3f4a5b6` corrige marcas e tamanhos dos produtos não excluídos em
lotes de 500, sem carregar fotos. Ajusta o sufixo do nome somente quando ele
corresponde exatamente ao tamanho antigo, por exemplo `DN0281 P → DN0281 S`.
Preserva ID, SKU, códigos de barras já impressos, grupos, saldos, vendas,
movimentações e datas. Registra antes/depois em `inventory_catalog_snapshot_v2`.
Se já existem dois cadastros equivalentes na mesma grade, ambos são preservados:
a migração não soma saldos nem exclui produtos automaticamente.

A busca reconhece `camseta`, `tsirt`, `t-sirt` e sinônimos de camiseta/T-shirt.
`tsirt G` encontra camiseta/T-shirt L. Calçados mantêm suas escalas numéricas e
meios tamanhos. A tolerância posterior para marcas e referências de modelo está
descrita em **Escrita aproximada e referências de modelo**, acima. Os filtros
continuam no SQL antes da paginação, sem IA nem leitura de fotos para pesquisar.

## Visualização do estoque no celular (16/10/2026)

Em telas de até 600 px, tocar no ícone **Quadrados** seleciona essa visualização
e abre um dropdown com **Zoom** em três posições: quatro, três ou duas colunas.
Com Quadrados ativo, o botão mostra **Zoom** e o número atual de colunas, para
o ajuste não depender de descobrir uma ação escondida no ícone. O controle fica
sobre os produtos, sem acrescentar uma barra permanente ao cabeçalho. Tocar
novamente, fora do dropdown, mudar de visualização, abrir um modal ou pressionar
Escape fecha o controle. Os botões −/+ e o slider têm área de toque de 44 px.
O padrão continua sendo duas colunas; a preferência fica salva naquele navegador.
Busca, câmera e visualização permanecem acessíveis com os filtros recolhidos.
O ajuste não altera a busca, a seleção nem os produtos já carregados. Em tablets
e desktop, Quadrados mantém a grade responsiva existente, sem oferecer um zoom
que não alteraria as colunas nessa largura.

Nas posições menores, cada card prioriza foto, nome, cor, tamanho e saldos por
local: **1 L | 2 D** significa uma unidade na loja e duas no depósito. Zero é
exibido como zero; saldo ausente permanece **—**. Movimentar e Editar aparecem
como ícones identificados; vínculos e indicadores de grade continuam visíveis. Quatro colunas permitem ver
oito cards em duas linhas no espaço do print de referência (408 × 622 px), mas
a quantidade inteiramente visível depende da altura da tela e do texto ampliado.

**Lista** ganhou miniaturas de 26 px dentro das linhas de 32 px já existentes.
No celular, prioriza nome, tamanho e saldos, com as ações em ícones. Tocar na
miniatura abre a foto; itens sem foto mostram um ícone neutro. As imagens usam
o carregamento progressivo e o cache limitado existentes; o original só é
solicitado ao abrir a foto ou a edição. **Ver grades** acompanha Lista, Compacto e Quadrados. O zoom dos Quadrados
também ajusta os cards de grades no celular; os controles ficam no mesmo dropdown.


## Edição em lote: painel unificado (26/10/2026)

Em **Selecionar → Editar Massivo**, todas as operações ficam em **Dados do produto
em lote**. Escolha o campo, o grupo (todos, cor ou tamanho) e prepare a alteração.
Uma única lista **Conferir itens**, com miniatura, nome, descrição, tamanho, cor,
código interno e quantidades, permite as exceções individuais no mesmo formato.
Não há seções separadas de campos compartilhados, códigos ou campos por item.
Trocar o campo mantém as alterações já preparadas; somente **Salvar** grava o lote.
As linhas alteradas mostram quais campos foram preparados, inclusive fora do campo
atualmente aberto. Nome, cor e tamanho continuam editáveis individualmente.

Os controles **− / quantidade / +** permanecem em cada linha, também no computador.
**Local do ajuste** alterna Loja/Depósito sem perder os dois saldos preparados.
O resumo soma as peças dos dois locais. Zero é válido; saldo desconhecido fica
bloqueado e nunca vira zero automaticamente. Em **Estoque: quantidade, mínimo e
máximo**, **Manter quantidade** é o padrão para editar limites sem zerar o saldo.
Limites em branco preservam os valores; máximo zero significa sem limite.
**Definir quantidade** substitui o saldo na prévia; **Somar ou retirar** modifica a
quantidade preparada. Um resultado negativo, fracionário, acima do limite ou
mínimo maior que máximo recusa a aplicação inteira, sem alterar parte das linhas.

**Cor** usa o mesmo dropdown editável do cadastro. **Corrigir nomes com substituição**
troca apenas o trecho informado, conservando tamanhos e restante do nome; as linhas
permitem conferir e corrigir cada nome. O motivo de estoque é opcional, compartilhado.
Quando omitido, registra **Conferência de estoque — edição em lote**, ator, data,
local e saldos antes/depois. O backend conserva o contrato anterior de motivos
individuais para clientes antigos, sem exigir esse campo no novo fluxo.

A API **PATCH /api/inventory/items/batch/quantities** recebe `stock_adjustments`,
com quantidades finais de loja/depósito e os três saldos vistos na abertura.
Todos os produtos são bloqueados em ordem de ID, e esses saldos são relidos e
comparados **antes de alterar qualquer dado**. Uma venda, transferência ou outro
ajuste posterior à prévia devolve conflito 409 e recusa o lote inteiro: reabra a
edição para conferir. Produtos removidos, IDs duplicados/fora da seleção e mistura
de quantidade final com deltas também são recusados. Alterações de cadastro e
movimentos ficam na mesma transação. Saldo inalterado não cria movimento artificial.
A rota específica impede que um backend antigo ignore as novas quantidades.

Em **Ver grades**, a foto ocupa **112 × 112 px** no computador/tablet e **80 × 80 px**
no celular, sem recortar a peça. Tamanhos e ações ficam ao lado/abaixo, e expandir a
grade mantém os itens dentro do mesmo card. Continua usando a miniatura existente;
não carrega fotos originais nem as imagens extras na listagem.

Validação: `test_inventory_bulk_edit.py`, `test_inventory_bulk_edit_postgres.py`
(concorrência real com duas prévias antigas), `BulkEditModal.test.ts` e
`InventoryFlow.test.ts`. Nenhuma migração de banco ou ajuste em produção é necessário.

### Edição completa em lote e referências curtas

O painel unificado inclui descrição (substituir, acrescentar ao final ou limpar),
marca, **categoria e subcategoria juntas**, unidade, localização, fornecedor,
família/grade, cor, tamanho e situação. **Moeda e preço de custo** e **Moeda e preço
de venda** têm moeda e valor juntos, no lote e na revisão individual. Preço em
branco e **Manter moeda de cada item** preservam esses dados, sem converter valores.
A moeda de referência legada continua disponível. Limites e quantidade ficam em
**Estoque**; fotos e códigos usam o mesmo seletor e a mesma lista de conferência.

**Códigos de barras em lote** oferece digitação/leitor USB por item (Enter avança),
câmera e prévia de preenchimento com o mesmo código base ou base + tamanho
canônico: `00123` + P resulta em `00123S`. Zeros à esquerda são preservados.
Por padrão só preenche vazios; é possível revisar a substituição dos existentes.
A prévia não salva sozinha. Códigos repetidos **entre os selecionados** são avisados,
mas permitidos: não unem produtos. Base + tamanho é uma referência interna,
não um EAN/GTIN atribuído pelo fabricante. Câmera depende da permissão do aparelho.

Cada produto recebe `inventory_code` no formato `INV-XXXXXX`, com seis símbolos
maiúsculos legíveis (letras/números, sem 0/O/1/I). Esta é a referência curta exibida
no catálogo, PDV e histórico. UUID e `sku_internal` anteriores permanecem intactos;
a busca aceita ambos, assim como o novo código e seus seis caracteres finais. O código curto é
imutável pela API de edição e não substitui o código de barras comercial.

A migração `m5b6c7d8e9f0` preenche os produtos existentes em lotes de 500 sem mudar
nomes, fotos, vínculos, saldos ou `updated_at`. PostgreSQL aloca referências com
sequência e permutação sem colisões dentro de 32^6 posições; códigos não são
reciclados quando produtos são excluídos. Um índice único atende à busca pela referência curta. SQLite local usa geração aleatória com verificação; os
testes de concorrência e migração são executados em PostgreSQL isolado.

`PATCH /api/inventory/items/batch/editor` usa o mesmo processamento transacional
com bloqueio de linhas das outras edições em lote. Valida campos, fornecedor,
limites e comparação de versão enviada por item antes de aplicar mudanças.
Se um cadastro mudou durante a conferência, retorna 409 sem salvar o lote.
Campos omitidos permanecem; `null` explícito limpa apenas os campos opcionais.
Descrições acrescentadas são enviadas como texto final, evitando repetir o
acréscimo em uma tentativa idêntica. A edição não carrega originais das imagens.

## Etiquetas internas de produtos (21/10/2026)

O componente **Estoque → Mais ações → Etiquetas de produtos** permite selecionar
produtos, grades ou lotes, conferir cópias por variação/cor/tamanho e imprimir
QR + código interno na Zebra USB/Windows, em etiquetas de 60 × 30 mm. Não altera
estoque e não depende do Sumatra. Tickets ficam na 3nStar; a configuração exclusiva
da Zebra exige fila anterior concluída e preserva histórico.
Instalação, limites, reconexão e teste físico: [guia de etiquetas](ETIQUETAS_PRODUTOS.md).

### Erro de digitação em modelos e consulta local

Modelos alfanuméricos de 5–24 caracteres aceitam **uma letra substituída** como
sugestão, com o literal primeiro: `1HRGZ` encontra `1JRGZ`. Os dígitos, códigos
numéricos de barras e identidades `INV-XXXXXX` permanecem exatos. Regex são geradas
com caracteres escapados e limites de palavra; filtros e paginação continuam no
SQL, usando os índices de catálogo existentes. Não há alteração de SKU/modelo.

O estoque e o PDV preparam automaticamente um índice local após alguns segundos
de uso autenticado, quando a página está visível e a conexão permite. A cópia é
feita em páginas de até 500, por cursor da chave primária, sem COUNT/offset,
fotos originais, custos, documentos ou fornecedores. Desde 30/11/2026 usa o
endpoint `/offline-catalog`, com dono validado e saldo físico por local datado.
A descrição local contém até
512 caracteres; buscas longas/avançadas continuam sendo reconciliadas pelo servidor.
A cópia completa fica em IndexedDB; busca e persistência executam em Web Worker.
Cada índice comporta até 75 mil registros/64 MiB de dados serializados, sujeito à
quota real do navegador. O worker libera sua memória após cinco minutos sem uso.

A lista local é **provisória e somente leitura**, identificada na tela. Quantidades
atuais permanecem desconhecidas, mas a linha **Último saldo salvo** mostra Loja/Depósito
e a data/hora da observação, quando consistente. Ao tocar um item local no PDV, o ERP confirma o cadastro,
preço e saldo online, em uma consulta sem fotos, antes de adicioná-lo ao carrinho;
a conclusão mantém todos os locks e validações existentes. Filtros que exigem
saldo atual ou associação a lote não são inferidos localmente. Ao chegar a resposta
online, ela substitui os resultados locais. Nenhuma venda/baixa/impressão funciona
sem a confirmação habitual do servidor. O cache não transforma o ERP em um PDV
inteiramente offline nem contorna a verificação de sessão ao reabrir o aplicativo.

Atualização completa a cada 15 minutos durante o uso visível, inclusive após
retornar à aba ou recuperar a conexão (respeitando a espera entre tentativas); em
**Configurações → Busca rápida neste aparelho**, é possível atualizar ou limpar.
Busca tem prioridade e pausa/cancela a requisição de fundo sem reiniciar as páginas
já copiadas. A cópia anterior só é trocada ao completar todas as páginas; falha de
conexão/quota preserva a última completa. Retentativas aguardam 2, 4, 8 e no máximo
15 minutos; falhas não encerram definitivamente a atualização automática. Economia de dados, página oculta ou falta de
conexão adiam a preparação. A cópia é isolada pela conta/sessão e apagada ao sair;
expiração/troca de conta descarta respostas pendentes. O navegador pode remover o
armazenamento; nesse caso a consulta online continua disponível e o índice é refeito.
Registros alterados/excluídos depois da cópia podem aparecer provisoriamente até a
confirmação online ou a próxima cópia completa; não autorizam alterações no estoque.

Validação local em navegador real com **50.000 produtos sintéticos**: 18,14 MiB
serializados, construção/persistência em 1.834 ms, consulta aproximada em 18 ms e
reabertura em 372 ms neste computador. Não são garantias de tempo/RAM no Samsung
ou iPad; memória inclui a representação dos objetos do worker e os custos do
navegador. Fotos não participam desse índice. A persistência e a execução em worker
seguem as APIs [IndexedDB](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API)
e [Web Workers](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers).

### Consulta offline no aplicativo nativo (17/11/2026)

O APK/iOS preparado usa um snapshot próprio, `eleven-offline-catalog-v1`, para a
tela **Consulta offline**. O índice anterior continua no navegador; no aplicativo,
`catalogIndex` delega ao novo worker, sem manter dois catálogos completos na RAM.
Nos fluxos online de Estoque/PDV, resultados locais continuam provisórios e exigem
confirmação do servidor antes de agir. A tela de consulta exclusiva é usada ao reabrir o app sem rede. Com a
sessão verificada ainda em memória, a listagem habitual consulta o índice em
páginas de 50 itens. O saldo corresponde à última cópia. Reservas e alterações
de produto exigem conexão. O código interno exato tem índice próprio e preserva
todos os candidatos quando há duplicidade. As páginas HTTP a partir de 4 KiB
usam gzip se o cliente aceitar e a compressão reduzir o tamanho. O cache
HTTP continua proibido para essas respostas autenticadas.

`GET /api/inventory/offline-catalog` entrega páginas por ID de até 500 produtos:
identificação, atributos, descrição de até 512 caracteres, preço/moeda de venda,
quantidade física, reservada e disponível em **Loja e Depósito**. Não exporta custo,
fornecedor, cliente, documento, histórico nem fotos originais. O perfil revendedor
usa a mesma projeção de consulta; não ganha acesso de escrita. Saldos nulos,
incoerentes ou reservas inválidas permanecem desconhecidos. Saldo negativo legítimo
é preservado. `stock_confirmed` significa apenas consistência na coleta, nunca
estoque atual confirmado sem conexão.

A preparação inicia após cinco segundos de uso autenticado no app e tenta uma
cópia completa a cada **15 minutos enquanto estiver visível**, além da atualização
manual. A verificação local ocorre a cada minuto; não faz uma requisição por
minuto quando a cópia ainda é recente. Reconexão e retomada reavaliam a necessidade.
Busca/toques/teclas têm prioridade e pausam a cópia de fundo. Falha de rede/quota
preserva a última geração completa, com retentativas espaçadas. A geração só é
publicada depois da validação de todas as páginas e construção do índice; estágio
interrompido não substitui dados consultáveis. Logout/expiração apagam o snapshot;
próximo login aguarda essa limpeza, evitando mistura entre contas.

Não há delta transacional ou replicação do PostgreSQL: cada página representa o
momento em que foi coletada. A tela informa a data da cópia, e cada produto conserva
`snapshot_at`; uma venda após a coleta pode mudar o saldo. A próxima cópia completa
também remove produtos excluídos definitivamente. Não usar somente `updated_at`
como promessa de sincronização incremental: exclusões físicas e transações tardias
precisam de um changelog próprio em uma evolução futura. Para 50 mil produtos,
uma cópia corresponde a até 100 requisições de dados; não a 100 requisições por
minuto. Limites: 75 mil registros e 64 MiB de JSON, sujeitos à quota do aparelho.
RAM inclui objetos e índices do worker, além do estágio em atualização; 64 MiB não
é uma garantia de consumo total. A descrição completa permanece na consulta online.

Uma miniatura JPEG de até 256 px por produto pode ser preparada em lotes de 12,
com intervalo de três segundos, após a cópia do texto/saldo e com prioridade aos
resultados visualizados e produtos recentes. Usa o endpoint existente de miniaturas;
nunca baixa originais ou galerias. Persistência máxima de **128 MiB**, adicional ao
catálogo, limitada também pela quota real do navegador. Versões antigas são removidas.
Falhas têm backoff e limite de três tentativas; fila vazia/limite atingido não mantém
requisições em loop. Nova cópia, reconexão ou retorno ao primeiro plano reavaliam
as pendências. Não existe garantia de baixar todas as imagens nem de sincronizar com
app fechado. Uma miniatura ausente não impede a consulta dos dados.

Autorização offline, restrição até 21h e diferença entre atualização web/binário
estão em [Aplicativos mobile](APLICATIVOS_MOBILE.md). Não há venda, pagamento,
movimentação nem impressão offline nesta etapa, nem sincronização de escritas.

Validação: testes de projeção/perfil e lifecycle, busca sobre 50 mil registros e
`node frontend/scripts/check-offline-worker.mjs`, que usa Chrome com perfil temporário
e IndexedDB real, exclusivamente com dados sintéticos. A fixture verificou paginação,
QR, normalização de legado, saldo desconhecido, reabertura, isolamento de conta,
exclusão no logout e preservação da geração anterior após `QuotaExceededError`
injetado no armazenamento. O limite de miniaturas foi verificado com metadados de
orçamento, sem gravar 128 MiB de imagens artificiais. Nesta execução, 50 mil registros
ocuparam 30.466.773 bytes serializados e a carga/reabertura/verificações levaram
6.839 ms neste computador; isso não é garantia de tempo, RAM ou quota no Android/iOS.


## Leitor de câmera compartilhado com o PDV

No navegador, abrir o leitor inicia em paralelo a busca de câmeras e o
carregamento do decodificador. Se o navegador demorar mais de 300 ms para
listar as câmeras, o leitor solicita a traseira assim que o decodificador
estiver disponível. O limite se aplica só à descoberta de lentes. A permissão
continua sob controle do usuário. O leitor consulta as câmeras novamente
após a permissão quando a lista inicial estiver incompleta ou mostrar apenas
uma lente. Uma resposta tardia não troca a câmera escolhida manualmente.

O leitor pede resolução ideal 1280×720, aumenta a área de leitura e verifica até
15 quadros por segundo, mantendo QR e códigos de barras. Câmeras traseiras físicas
identificadas pelo navegador têm preferência; o seletor permite escolher outra
lente e guarda a escolha apenas neste aparelho. Foco contínuo, zoom (até 4×) e luz
só são oferecidos quando a câmera informa suporte. A recusa desses controles não
interrompe a leitura; restrições de câmera incompatíveis recebem uma tentativa
compatível, sem repetir pedidos de permissão negados. Fechar o modal encerra a
câmera, inclusive quando a permissão termina de abrir depois do fechamento.

O aviso após 30 segundos não abre o teclado sozinho. A digitação continua
alternativa disponível. A precisão/foco em iPhones reais depende da câmera e do
Safari e deve ser conferida no aparelho; os testes automatizados verificam
seleção, fallback, controles opcionais e leitura única, sem comprovar tempo de
foco físico. API de referência: [Html5Qrcode](https://scanapp.org/html5-qrcode-docs/docs/apis/classes/Html5Qrcode).

No piloto Android/iOS com Capacitor, abrir o leitor a partir do botão da câmera
usa o leitor nativo oficial, com câmera traseira, QR e códigos de barras; não
abre a câmera web em paralelo. O Android usa ZXing, evitando depender de download
de um modelo de leitura na primeira utilização. Cancelar mantém a digitação
manual e **Abrir leitor** para nova tentativa. Permissão negada orienta as
configurações do aparelho sem repetir automaticamente a solicitação. Uma leitura
é emitida no máximo uma vez; resultados tardios após fechar o modal ou informar
um código manual são descartados. O plugin não fornece um método de encerramento
programático: seu botão de cancelar fecha a tela nativa. A precisão e a velocidade
reais exigem teste físico; mocks não comprovam foco ou leitura das etiquetas.
Referência: [Capacitor Barcode Scanner](https://capacitorjs.com/docs/apis/barcode-scanner).


## Reposição entre páginas e visualização de grades (02/11/2026)

Na reposição, a seleção e as quantidades são mantidas por ID entre páginas.
**Selecionar esta página** acrescenta os itens elegíveis sem substituir os já
selecionados e sem duplicar produtos. A prévia reúne todos os selecionados, mesmo
fora da página atual; as quantidades individuais permanecem ao voltar à página.
Mudar o termo da busca ou usar **Atualizar** limpa a seleção, conforme o aviso na
tela. Sessão/usuário, conflito de estoque e conclusão conservam as regras de
isolamento e recuperação do pedido existentes. Os limites continuam 100 produtos,
100 unidades por produto e 2.000 etiquetas por confirmação.

A confirmação revalida a seleção inteira no PostgreSQL, com locks e transação
única. Um item de outra página que tenha mudado recusa o lote inteiro; não gera
transferências ou etiquetas parciais. Recuperar a mesma solicitação preserva a
identificação original e não cria outra reposição.

Os saldos são exibidos por local nos cards individuais, inclusive no zoom mínimo,
nos chips de tamanhos e no resumo da grade. O resumo soma cada local de forma
independente: um saldo desconhecido no depósito não apaga o total conhecido da
loja. **Ver grades** funciona como linhas em Lista e como cards em Compacto ou
Quadrados. A primeira visualização mantém foto, nome e totais da grade (geral e
por local). Tamanhos, cores, saldos individuais, código e ações de gestão aparecem
somente ao expandir pela seta; recolher oculta novamente os detalhes. Foto e
seleção continuam acessíveis no resumo, e filtros parciais/saldos desconhecidos
permanecem sinalizados. Edição e movimentação continuam disponíveis na expansão.
Os resumos consideram somente as variantes retornadas pelo status/lote ativo.
Quando apenas parte das variantes corresponde à busca, o card informa essa
proporção. O endpoint de grades continua sem paginação; itens avulsos são paginados.

## Análise de grades por IA (02/11/2026)

Gestores podem selecionar **2 a 24 produtos** e usar **Grades com IA** na barra de
seleção. A análise compara nomes, marcas, categorias, tamanhos, cores e, se marcado,
as fotos principais disponíveis. As sugestões mostram os produtos reais,
evidências, indicação de confiança e diferenças a conferir. Não há varredura
contínua de todas as imagens nem chamada de IA ao pesquisar produtos ou abrir a
listagem. Um lote maior deve ser separado em seleções menores.

O gestor escolhe uma sugestão, pode retirar itens e indica uma grade existente
ou o nome de uma nova. **Preparar conferência** relê o estado atual e mostra os
vínculos de destino, os itens que saem de outras grades e quantos permanecem nelas.
**Confirmar vínculos** exige a conferência explícita dos produtos, tamanhos e cores.
A operação altera apenas `group_key`; IDs, códigos, fotos, preços, saldos, vendas e
movimentações são preservados. Produtos não são fundidos ou excluídos.

A comparação reutiliza o provedor de visão configurado (DeepSeek ou Anthropic),
com até 4 MiB de imagens preparadas por chamada e 35 segundos de espera do provedor.
Fotos inválidas ou acima do limite são identificadas como não analisadas. Somente
metadados do catálogo necessários à comparação e fotos seguem para o provedor;
preços, saldos e dados de pessoas/clientes ficam fora da solicitação. O limite por
gestor é 20 novas análises por hora, com cache limitado de dez minutos por seleção
versionada. Falhas de configuração/provedor são informadas sem produzir sugestões
falsas. Textos das fotos e produtos são tratados como dados, não instruções.

A prévia é assinada, vinculada ao usuário e válida por **15 minutos**. O destino
aceita até 500 membros para esta conferência; grades maiores usam o gerenciador
manual. Produtos alterados depois da análise/prévia, inclusive saldos, exigem nova
conferência. Tamanho/cor repetidos, inclusive em membros inativos já no destino,
recusam toda a operação. Locks de grade e de produto são compartilhados com os
fluxos existentes. Aplicação e recibo de auditoria entram na mesma transação;
repetir a mesma confirmação consulta o recibo e o estado final, sem reaplicar.

Antes de salvar, o aparelho guarda a confirmação em sessionStorage, isolada por
usuário. Uma resposta perdida mantém o mesmo token para **Conferir resultado**;
a reabertura recupera a confirmação pendente. Mudança posterior dos produtos ou
expiração exige nova revisão no servidor. Este fluxo não solicita impressão.
As regras de permissão são verificadas no backend em `/api/inventory/grades/ai-analysis`,
`/grades/preview` e `/grades/commit`; as três ações exigem ADMIN/GERENTE.

## Consulta por perfil de revendedor

O perfil `access_profile=reseller` reutiliza a listagem completa de Estoque, seus filtros,
leitura de QR, consulta local, grades, fotos e saldos por local. Custo e depósito permanecem
visíveis, conforme a autorização de consulta. Selecionar itens, alternar visualização e
filtrar lotes são ações locais permitidas.

Os botões **Editar** e **Movimentar** abrem os mesmos formulários em modo de consulta:
campos desabilitados, abas e galeria navegáveis, sem salvar ou registrar. **Histórico**
fica desabilitado e não carrega o modal. Novo, duplicar, grades, edição em lote,
transferências, importação, impressão e ferramentas de IA não podem executar operações;
os controles bloqueados mantêm a indicação de acesso de consulta. Dashboard e cabeçalho
do Estoque não exibem um aviso extra de perfil. A abertura por `?new=1` também é ignorada.
As reservas mostram sua quantidade sem oferecer atalho para Pedidos.

O modo de consulta é uma restrição adicional às permissões já existentes. Os handlers
recusam alterações antes da chamada à API, mas a segurança depende também da allowlist
no backend; ocultar ou desabilitar botões isoladamente não constitui autorização.
Câmbio permite consultar taxas atuais, histórico e médias do histórico de taxas; ações de
atualização, edição e exclusão ficam bloqueadas. Esse histórico de câmbio não dá acesso
a vendas nem ao histórico dos produtos.

Cobertura: `InventoryReadOnly.test.ts`, `ExchangeRateReadOnly.test.ts` e
`ExchangeRateModal.test.ts` verificam consulta e abertura dos detalhes, bloqueio de
operações em lote e impressão, ausência de histórico e recusa de envio direto aos handlers.

### Consulta e contagem de resultados (30/11/2026)

Buscas textuais sem fotos originais (`include_images=false`) contam e paginam
em uma única consulta com `count() over()`,
evita-se repetir o filtro de texto. Páginas além do fim usam contagem de fallback.
Listagem sem busca e respostas legadas com fotos originais mantêm o caminho
anterior, evitando materializar imagens de todo o catálogo. Ordenação por alteração tem desempate
por ID; o índice local acompanha a ordenação por cadastro/alteração e categorias
com subcategorias. A cópia não autoriza saldo, reservas ou movimentações.

## Ações e grades unificadas — 03/12/2026

A barra de seleção usa **Editar**, **Transferir** e **Editar Fotos**, entre as outras
ações existentes. Os atalhos Grades/Grade IA saíram dessa barra. **Mais ações →
Editar grades** concentra a busca das grades, suas peças, sugestões e organização
manual ou por IA. Pode abrir sem seleção, ou com produtos selecionados, incluindo
os que ficaram fora da lista: estes são consultados individualmente, sem omitir
IDs. Máximo de 100 para abrir a central; reorganização conjunta/IA usa de 2 a 24
por confirmação. Uma peça pode usar **Editar vínculo do produto**; membros de uma
mesma família oferecem **Abrir grade selecionada**.

**Editar Fotos** abre o modal diretamente sobre o estoque. Para vários itens,
**Todos** já vem ativo. Adicionar uma foto e tocar em **Salvar em N produtos**
define a principal em toda a seleção e preserva as fotos antigas. Para exceções,
use **Por produto**. Veja [edição em lote e limites](ESTUDIO_PRODUTOS.md).

A organização manual aceita nova grade ou destino existente, apresenta os membros
movidos e restantes, alerta sobre conflitos e exige confirmação. Usa a mesma
prévia assinada, locks e recuperação da análise de grades; não precisa chamar IA.
Nomes parecidos são sugestões, não autorização para unir produtos. A análise
opcional compara fotos/características com o provedor já configurado. O diretório
mostra até 20 resultados; a busca encontra outras grades, sem baixar todos os
produtos. Membros têm miniatura e saldos L/D. Renomear continua disponível na
listagem de grades; adicionar/remover usa os controles de vínculos existentes.

**Transferir** abre o mesmo **Movimentação de Estoque** usado nos cards, começando
em Depósito → Loja. Também oferece entrada, saída e ajuste, para um ou vários
produtos. Quantidade por item, aplicar a todos, máximo disponível e localização
compartilham as regras. Zero ignora uma linha em entrada/saída/transferência; no
ajuste significa saldo final zero. Ajuste continua exigindo motivo. Quantidade
reservada não pode ser retirada e saldo desconhecido não vira zero. Entrada pode
informar custo unitário, aplicado às linhas do lote conforme a regra existente.

A confirmação suporta até 100 produtos, captura saldos/reservas e usa uma única
transação PostgreSQL. Se uma venda, pedido ou transferência mudar os saldos após
a abertura, o lote inteiro é recusado para revisão. A solicitação fica salva por
usuário em `sessionStorage` antes do envio. Se a resposta se perder, **Recuperar
confirmação** usa a mesma chave e recibo no backend: não repete movimentos. Fechar
preserva a pendência durante aquela sessão do navegador; limpar os dados do
aparelho encerra essa recuperação local e exige conferência do estoque/histórico.

A barra flutuante permanece oculta enquanto o modal está aberto e a seleção é
preservada ao concluir. O fluxo não enfileira impressões nem altera o PDV. As
rotas antigas permanecem compatíveis com consumidores existentes.
