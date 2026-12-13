# Estúdio de produtos

Implementado em 03/12/2026. Acesso ADMIN/GERENTE em **Estoque → menu → Estúdio de
produtos**, ou **Selecionar → Editar Fotos → Abrir Estúdio**. Revendedores não podem usar a geração.
O fluxo de venda, estoque e impressoras não é modificado.

## Uso

1. Selecione produtos, inclusive de páginas diferentes, ou prepare o próximo lote
   do catálogo. O próximo lote completa estilos pendentes de produtos ativos com foto.
2. Cabide vem selecionado; manequim invisível pode ser escolhido. Boiserie é uma terceira opção:
   cabide sobre parede neutra com molduras. Calçados/acessórios usam apresentação
   de objeto compatível em vez de forçar um manequim.
3. **Gerenciar fotos dos produtos** abre um único modal para os selecionados.
   Com vários produtos, o modal começa em **Todos**. Em **Por produto**,
   escolha o produto, amplie suas fotos, exclua, envie pela galeria/câmera, substitua
   uma imagem ou defina a principal. A galeria tem até cinco fotos. **Editar foto**
   mantém o editor de fundo/cabide existente. Salve o produto antes de mudar para
   outro; o modal avisa se houver alterações pendentes.
   As referências da IA aparecem separadamente: até cinco imagens, incluindo
   detalhes salvos fora da galeria. Escolha a foto base e marque quais fotos usar.
   Excluir uma foto da galeria também a retira das referências; excluir todas as
   referências bloqueia a próxima geração, sem voltar silenciosamente à principal.
   Fotos aprovadas no estúdio continuam fora das referências originais automáticas.
   **Por produto → Substituir galeria e referências** copia a galeria inteira
   sobre os outros produtos da mesma cor ou sobre todos os demais selecionados.
   Confira os destinos e as remoções antes de confirmar essa substituição.
4. Confira a prévia de produtos, estilos, referências e reserva. Preparar **não cobra**.
   Marque a confirmação e inicie. É possível fechar a tela: a fila continua no servidor.
5. Em **Revisar**, compare as referências com o resultado. A aprovação exige conferir
   logos, estampa, cor, corte e acabamento. Ela adiciona uma foto secundária compacta;
   nunca substitui a principal ou altera quantidade/preço. A galeria continua limitada
   a cinco fotos. Se estiver cheia, a geração fica disponível para baixar no estúdio.
6. **Aprovadas** organiza o banco de imagens. Baixar entrega JPEG; no app nativo usa
   o compartilhador de arquivos do aparelho, sem link `blob:` ou texto adicional.
7. Na imagem aprovada, **Aplicar foto em produtos ou grade** permite escolher o
   próprio produto, toda sua grade, a mesma cor da grade ou outros produtos pela
   busca. A seleção continua entre páginas. Escolha **principal** ou **adicional**,
   confira a prévia e confirme. A cópia não chama IA nem cobra outra geração.
   Como principal, a foto anterior passa às adicionais; uma imagem já adicional
   pode ser promovida sem duplicar. Galerias cheias são identificadas e preservadas,
   sem excluir fotos. Produtos sem principal precisam da opção principal primeiro.
   Cada aplicação suporta até 100 produtos e exige conferir cores diferentes.
   Grades maiores devem ser divididas pela seleção manual, sem cópia parcial oculta.
   Se fotos, nome, cor, tamanho ou vínculo de grade mudarem após a prévia, é preciso
   conferir novamente. Repetir a mesma confirmação não reaplica a operação. As cópias
   continuam identificadas como imagens de IA e não viram novas referências originais.

O atalho de foto do cadastro aceita várias cores e referências, usa a geração
aprovada como principal e mantém a original nas adicionais. A original e até quatro
detalhes são salvos separadamente e reutilizados pelo editor e pelo estúdio. Sua chamada antiga continua
síncrona e com deduplicação temporária; a fila durável é exclusiva do estúdio.

## Modelo, custos e fidelidade

Padrão: `gpt-image-2.6-sunburst`, qualidade `high`, 1536×1536, edição por referências.
`gpt-image-2.6-flare` também é aceito por configuração, sem troca automática. São
usadas as imagens reais e apenas nome, marca, categoria e cor; nenhum cliente,
preço, documento, saldo ou credencial é enviado no prompt. Instruções presentes
nas fotos ou metadados são tratadas como conteúdo, não como comandos.

O orçamento inicial e máximo por lote é **US$ 50**. A prévia reserva **US$ 2 por
imagem**, conservadoramente: dois estilos permitem inicialmente 12 produtos/24
imagens, com reserva de US$ 48. É reserva de planejamento, não preço fixo. Custos
medidos são calculados com os tokens que a API retorna e as tarifas publicadas em
03/12/2026: texto US$ 5/M, imagem de entrada US$ 8/M, saída US$ 30/M. Sem todos os
contadores, o custo fica não confirmado e a reserva é mantida no controle do lote.
Não há consulta à fatura/créditos totais da OpenAI. Revise tarifas ao trocar modelos.

Antes de cada imagem a fila verifica gasto conhecido + reservas incertas + reserva
da próxima imagem. Se não couber, pausa o lote; cancelar remove apenas pendências.
Uma chamada já enviada pode ser cobrada mesmo após interrupção/cancelamento. O
limite é aplicado por estimativa antes da chamada: não é um teto transacional
imposto à fatura do provedor e não cobre uso de outras funções/contas do sistema.
Não reiniciar uma geração incerta sem conferir primeiro o uso no provedor.

Não existe garantia automática de reprodução exata. Texturas, texto/logos pequenos,
avessos e detalhes ocultos podem mudar. A revisão humana é obrigatória para aplicação.
Vídeo, GIF e reconstrução 360° **não estão implementados**; uma foto frontal não
comprova a aparência traseira do produto. Não publicar como evidência de um detalhe
que a referência não mostra. Remover o fundo da foto real continua sendo a opção
que melhor preserva os pixels originais.

Fontes: [modelo e preços](https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst),
[edição por imagens](https://developers.openai.com/api/docs/guides/image-generation).

## Fila e armazenamento

O gerenciador carrega apenas as fotos do produto aberto, usa miniaturas na interface
e envia cada upload uma vez ao copiar para até 100 itens. A API percorre galerias
uma por vez. Prévia assinada por usuário, versões das fotos/dados, locks ordenados e
recibo idempotente protegem salvamentos concorrentes e respostas perdidas. O modal
conserva o recibo enquanto estiver aberto para conferir um timeout; não é uma fila
offline. Salvar/excluir/copiar fotos não chama IA, nem altera estoque, preços ou impressões.
Gerar uma imagem dentro do editor continua exigindo a confirmação de custo existente.
Depois de salvar, uma prévia local de geração ainda não iniciada precisa ser refeita;
trabalhos em andamento mantêm as verificações de origem existentes.

Migração `k9t0u1v2w3x4` adiciona `photo_references_explicit`, adiado nas consultas.
O padrão falso preserva o comportamento de cadastros/aplicativos antigos, inclusive
referências vazias. Somente o gerenciador grava a seleção explícita, permitindo excluir
todas sem fallback. Duplicação e novas variações preservam essa escolha.

Migração `g5p6q7r8s9t0` cria `product_studio_batches`/`product_studio_jobs`, sem
reescrever o catálogo. Chaves de requisição impedem duplicar uma mesma prévia.
Locks PostgreSQL serializam inícios concorrentes e claims: uma geração global por
vez. O claim é persistido antes do HTTP, sem conexão do banco presa durante a API.
Não há retry pago automático. Claims sem resultado há 10 minutos ficam incertos;
resultado tardio só é aceito com o mesmo claim. Reiniciar o Render não reenvia esses
trabalhos. Falha no worker opcional não derruba a prontidão geral do ERP.

Referências mudadas antes do processamento bloqueiam a geração; mudanças antes da
aprovação impedem aplicá-la sobre outro produto/cor. Adicionar uma imagem gerada
pelo próprio estúdio não invalida o outro estilo. Revisões concorrentes são
idempotentes. Quem iniciou o lote deve continuar ativo e com permissão ao despachar.
Rascunhos expiram em 30 minutos, com até cinco por usuário; após 24 horas são
cancelados na próxima preparação. Referências extras são removidas após revisão,
falha ou cancelamento. Custos, decisões e vínculos são preservados.

JPEG de estúdio tem até 2 MiB (normalmente 1536 px); miniatura até 35 KB/280 px;
foto secundária até 250 KB/1200 px. O limite inicial de **500 MiB** considera imagens
originais geradas, referências adicionais e reserva de imagens na fila. Não mede
índices, miniaturas ou todo o banco PostgreSQL. Imagens completas são campos
adiados, nunca incluídos nas consultas comuns do estoque/PDV. A revisão lista 12
miniaturas por página. A alta resolução só é transferida ao abrir ou baixar.

## OneDrive opcional

Sem configuração, imagens ficam no banco dentro do limite do estúdio. A integração
BI existente é somente leitura e **não** autoriza uploads. Este adaptador precisa
de credencial Microsoft separada e pasta privada, definida no ambiente:

- `PRODUCT_MEDIA_ONEDRIVE_CLIENT_ID`, `PRODUCT_MEDIA_ONEDRIVE_CLIENT_SECRET`
- `PRODUCT_MEDIA_ONEDRIVE_TENANT` (`common`/`consumers` para pessoal, tenant empresarial)
- `PRODUCT_MEDIA_ONEDRIVE_REFRESH_TOKEN` para consentimento delegado pessoal
- `PRODUCT_MEDIA_ONEDRIVE_DRIVE_ID`, `PRODUCT_MEDIA_ONEDRIVE_FOLDER_ID`

Conta pessoal: aplicativo OAuth confidencial, consentimento delegado
`Files.ReadWrite` + `offline_access`; o operador mantém/renova o refresh token no
ambiente. Esta versão não oferece assistente de login nem rotação persistente desse
token. Conta empresarial pode usar client credentials com permissão de aplicação
adequada no Microsoft Graph, concedida pelo administrador; não use tokens do BI.
Não expor credenciais no frontend ou publicar links da pasta.

Apenas imagens aprovadas são arquivadas. O arquivo recebe nome determinístico por
UUID/hash. O worker faz upload, baixa novamente e compara SHA-256 antes de retirar
a cópia de alta resolução do banco. A foto compacta do produto permanece no ERP.
Falhas mantêm a cópia local e são tentadas novamente após 15 minutos. URLs de
redirecionamento são restritas a HTTPS Microsoft; credenciais Graph não acompanham
redirecionamentos. Download passa pelo backend autenticado e valida SHA-256.
Se o OneDrive falhar depois, a foto compacta continua disponível, mas baixar a
original depende da recuperação do arquivo privado. Não excluir/mover manualmente
os arquivos arquivados. OneDrive é armazenamento adicional, não substitui backups.

[Documentação Microsoft Graph de upload](https://learn.microsoft.com/en-us/graph/api/driveitem-put-content?view=graph-rest-1.0).

## Operação e verificação

`PRODUCT_STUDIO_ENABLED=false` pausa o despacho; preserva histórico e imagens.
`PRODUCT_STUDIO_STORAGE_MB` ajusta a reserva local. `OPENAI_API_KEY` fica só no
backend. Verifique acesso ao modelo e créditos antes de iniciar um lote real.
Não gerar fotos pagas nem usar dados de produção em testes de rotina.

Testes isolados cobrem orçamento, confirmação, referências por item, revogação de
permissão, preservação de estoque/principal, fila incerta, cancelamento, galeria
cheia, arquivo com checksum e redirects, e concorrência real PostgreSQL. A
fidelidade visual do provedor requer revisão de fotografias reais: testes com
provedor simulado não comprovam logos nem disponibilidade de créditos da conta.

## Edição e reaproveitamento — 03/12/2026

O estúdio inicia com **um estilo (cabide)**; manequim invisível e boiserie podem ser
selecionados explicitamente. **Uma geração por modelo e cor da mesma grade** reúne
os tamanhos selecionados com nome de modelo, marca, categoria, unidade e cor
equivalentes. Azul/Blue podem compartilhar; azul/navy, modelos diferentes, cor não
informada ou peças avulsas não são agrupados automaticamente. Desmarcar permite
tratar cada cadastro individualmente. Cada estilo escolhido gera uma imagem,
nunca uma imagem por tamanho do mesmo conjunto.

A prévia mostra o número real de gerações, reserva e destinos por imagem. As
novas gerações guardam uma chave de modelo/cor para evitar cobrar novamente pelo
mesmo conjunto em outro lote. **Gerar nova versão** continua explícito; uma versão
em fila/processamento impede iniciar outra do mesmo conjunto. Gerações anteriores
à introdução dessa chave mantêm a deduplicação pelo cadastro original e continuam
acessíveis em Aprovadas. Não se reescreve o histórico antigo. O próximo lote percorre
metadados em blocos, sem carregar fotografias de todo o catálogo; seu contador de
pendências ainda representa cadastros, não a quantidade exata de modelos a gerar.

Após aprovar, **Aplicar foto em produtos ou grade** já oferece os destinos daquele
conjunto. A aplicação exige sua própria prévia e conferência, para não substituir
fotos automaticamente antes de verificar o resultado. É possível promover a
imagem a principal e manter a principal anterior na galeria: a imagem nova ocupa
uma única posição, não duas cópias idênticas em principal e adicional. Galerias
cheias permanecem protegidas. Não há nova geração para replicar.

**Editar e unificar fotos selecionadas** abre o mesmo editor do estoque diretamente
em Fotos: referência existente, câmera/upload, remoção de fundo, geração, aplicação
por cor ou por item e uso como principal/adicional. **Principal e preservar fotos
anteriores** conserva a principal anterior; **Substituir foto principal** continua
sendo uma substituição explícita. A promoção preserva até cinco fotos, suporta até
100 destinos por foto e não altera estoque. Todas as mudanças preparadas precisam
ser salvas. Fotos originais só são carregadas ao abrir a edição de uma referência.

**Orientações para a imagem**, no estúdio e no editor de foto, aceita até mil
caracteres. Enquadramento, fundo e detalhes desejados entram na geração e no
snapshot do lote; não são instruções para executar ações no ERP. Pedidos explícitos
de outra cor produzem uma simulação que precisa ser comparada com a peça real.
Não alteram o atributo cor do cadastro. Dados pessoais de clientes não devem ser
colocados nesse campo. Mudanças no texto distinguem chamadas do cache de edição;
nenhuma nova chamada paga é feita automaticamente por digitar ou salvar o texto.

## Plano para 04/12/2026 — caixa de entrada de referências (não implementado)

Objetivo: aproveitar as fotos reais do S24, iPhone 16 e conversas escolhidas para
criar um acervo por modelo/cor, antes de gerar imagens comerciais. Não tentar ler
silenciosamente todo o WhatsApp ou as galerias dos aparelhos.

1. **Piloto com 50–100 fotos escolhidas.** Selecionar várias fotos pelo seletor nativo
   Android/iOS ou enviar arquivos/ZIP das mídias exportadas do WhatsApp. A exportação
   com mídia pode conter apenas as mídias recentes: não equivale a acesso completo
   ao histórico. Compartilhar diretamente para o Eleven será uma etapa nativa
   posterior, com atualização do APK/iOS; o upload web pode ser feito primeiro.
2. **Entrada retomável.** Envio em partes com identidade idempotente, progresso e
   retomada em Wi-Fi fraco. Validar formato, dimensões, limites por lote/arquivo,
   conteúdo real, caminhos/expansão de ZIP e formatos HEIC/HEIF antes da adoção.
   Remover EXIF/localização. Guardar origem e hash, sem importar nomes/telefones ou
   texto de conversas para o catálogo. Imagens que mostrem clientes/documentos
   ficam fora da análise até recorte ou exclusão explícita.
3. **Organizar antes de gastar.** SHA-256 para cópias idênticas, similaridade visual
   para sugerir duplicatas/composições; duplicatas parecidas nunca são descartadas
   automaticamente. Identificar frente, costas, etiqueta, logo e acabamento. Formar
   conjuntos por modelo e cor, preservando referências originais e proveniência.
4. **Cruzamento assistido.** OCR de referência/QR/código, busca textual normalizada
   existente e comparação visual. A tela mostra candidatos, evidências, diferenças
   de cor e nível de confiança. Confirmar vínculo a um produto/grade ou criar um
   rascunho novo. Ambiguidade permanece pendente; nomes genéricos e código de barras
   compartilhado não comprovam identidade. Nada altera quantidade, venda ou grade
   por classificação automática.
5. **Geração após revisão.** Escolher até cinco referências úteis por conjunto,
   estilo e instruções. Reutilizar a fila do estúdio, uma geração por modelo/cor/
   estilo, prévia de custos e limite de US$ 50 por lote já combinado. Estimar o
   custo adicional da classificação separadamente antes de executar o piloto.
   Aprovar fidelidade, depois replicar para os tamanhos e escolher a principal.
6. **Arquivo e qualidade.** Começar dentro da quota existente; ativar OneDrive
   somente após credencial/pasta de escrita própria e validação do arquivo, sem
   reutilizar o acesso somente leitura do BI. Medir tempo por foto, custo por
   conjunto, acerto de modelos/cores, falsos vínculos, retomadas e espaço. Só ampliar
   para o catálogo completo após Lucas conferir o piloto e os custos.

Aceite do piloto: reenvio não duplica arquivos/custos; lotes pausados retomam;
cor/modelo ambíguos exigem revisão; nenhuma imagem existente é removida; vínculo
errado pode ser desfeito com histórico; nenhum pagamento/impressão/estoque é
acionado; exemplos reais medem fidelidade (testes simulados não a comprovam).
Vídeos/360 ficam fora deste primeiro piloto. Não há garantia de recuperar mídias
antigas que já não estejam disponíveis no aparelho/exportação.

Referências verificadas em 03/12/2026:
[exportação do WhatsApp](https://faq.whatsapp.com/1180414079177245/?cms_platform=android&locale=en_US),
[seletor de fotos Android](https://developer.android.com/training/data-storage/shared/photo-picker),
[seletor de fotos Apple](https://developer.apple.com/videos/play/wwdc2020/10652/).

A migração `i7r8s9t0u1v2` adiciona um índice da identidade de geração, estilo e
estado. A consulta e o uso do índice foram validados em PostgreSQL isolado,
incluindo a disputa entre dois tamanhos pelo início da mesma geração.

## Edição em lote, outras cores e compartilhamento — 13/12/2026

**Estoque → Selecionar → Editar Fotos** abre o gerenciador sobre a lista e
mantém a seleção ao fechar. **Abrir Estúdio** leva a seleção para as gerações.
Com um produto, a edição é individual. Com dois a cem, **Todos** inclui
o primeiro produto, as outras cores e itens selecionados fora da página.
Se algum cadastro não carregar, a edição não começa com uma seleção incompleta.

- Use **Adicionar fotos** ou **Câmera**. A primeira imagem nova fica marcada
  como principal. Use a estrela para escolher outra ou **Manter principais atuais**
  para só acrescentar fotos. Em **Reutilizar fotos de**, escolha uma foto já
  cadastrada como principal ou adicional. Só as fotos escolhidas serão compartilhadas.
- **Salvar em N produtos** valida e grava o lote em um clique. A prévia assinada
  ocorre em segundo plano. Fotos idênticas não se repetem. Cada produto mantém
  as fotos anteriores e os detalhes da IA. Novas referências originais preenchem
  apenas vagas livres. Se uma galeria passar de cinco fotos, o modal aponta
  os itens sem espaço e nenhuma alteração é gravada. Conflitos de versão também
  cancelam o lote. **Mesma cor** restringe a seleção à cor do produto aberto
  quando há um subconjunto equivalente, inclusive sinônimos.

- **Excluir fotos em vários produtos** mostra a galeria e os detalhes do produto
  aberto. Marque as imagens, confira os destinos e confirme. Remove somente cópias
  idênticas das fotos marcadas, por hash, em até 100 selecionados; não usa semelhança
  visual para apagar. Não toca outros arquivos, produtos não selecionados ou saldo.
  Retirar a principal promove a próxima; um produto pode ficar sem fotos. Referências
  excluídas não voltam automaticamente. A prévia mostra contagens separadas, mantém
  locks/versões e recibo idempotente, e ignora destinos sem correspondência.
- Ao trocar de produto no mesmo modal, **Usar referência anterior para outra cor**
  permite copiar somente as referências salvas do anterior, após conferência. O
  nome identifica a origem. Não muda a galeria ou o atributo cor. A lembrança é
  temporária, só do modal; nenhuma imagem extra é gravada no navegador.
- **Gerar foto com estas referências** abre o editor com a base e os detalhes,
  incluindo **Cor desejada para esta foto**, preenchida com a cor do produto atual.
  Gera uma única versão nessa cor após a confirmação paga existente, sem gerar de
  novo a cor original. A foto conferida vira principal e as anteriores permanecem
  na galeria. Precisa haver espaço no limite de cinco fotos. Cor simulada continua
  exigindo comparação com a peça real e não muda a cor cadastrada.
- **Compartilhar fotos** na seleção e no gerenciador permite escolher principais
  ou galerias. Detalhes de IA ficam fora do lote. Fotos idênticas são deduplicadas,
  produtos sem fotos são informados. O botão de cada foto baixa/compartilha só ela.
  Prepara até 50 imagens diferentes/40 MiB por vez, sem truncar silenciosamente.
  Uma falha cancela o preparo parcial. Todos os endpoints exigem o perfil do estúdio.
- O backend fornece os bytes salvos, sem nova compressão. Para imagens aprovadas do
  estúdio, busca a original de alta resolução, inclusive no arquivo OneDrive. Fotos
  antigas comprimidas no cadastro conservam a qualidade disponível: não se recriam
  pixels ausentes. As rotas conferem se a imagem ainda pertence ao produto, não
  expõem URLs públicas e retornam `private, no-store`.
- No Android/iOS, o compartilhador entrega vários arquivos JPEG/PNG/WebP num único
  menu. O usuário escolhe WhatsApp/conversa ou outro destino e confirma o envio.
  Não há envio automático nem garantia de que o WhatsApp preserve a qualidade sem
  sua opção HD/documento. O cache nativo privado tem limpeza por sessão e 24 h na
  próxima operação; não requer acesso amplo aos arquivos do aparelho.
- Na web, o preparo termina antes do clique em Compartilhar, conservando a ativação
  exigida pelo navegador. Sem suporte, há download individual ou ZIP sem recompressão.
  Não instala bot de vendas nem lê conversas de clientes; o acervo do ERP permanece
  como base para uma integração futura autorizada.

Referências técnicas: [Capacitor Share](https://capacitorjs.com/docs/apis/share) e
[Web Share](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share).

## Cor do produto e referências com papéis distintos — 07/12/2026

A geração em lote envia explicitamente a cor cadastrada como destino. As fotos
originais da galeria do próprio item orientam a tonalidade real; as referências
reaproveitadas de outra cor orientam modelo, construção, logos e detalhes. As fotos
próprias são incluídas antes dos detalhes extras no limite de cinco referências;
imagens identificadas como geradas pelo estúdio não são evidência de cor real.
A prévia registra quais imagens têm esse papel. Uma mudança nessas fotos antes
do processamento bloqueia a chamada paga e exige preparar outro lote.

A instrução preserva a cor quando as referências já correspondem ao destino; quando
são diferentes, aplica à peça a cor/tonalidade das fotos próprias correspondentes
à cor cadastrada. Logos, estampas e ferragens conservam suas cores. O texto livre
não prevalece sobre essa regra. Sem fotos próprias reais, usa o nome da cor como
simulação; sem cor informada, preserva a referência. Não há consulta visual extra,
retentativa paga automática nem promessa de equivalência exata: a revisão humana
continua obrigatória antes de publicar a imagem.

No gerenciador, o editor recebe a cor cadastrada e mostra as fotos próprias usadas
como evidência. Se o operador pedir outra cor no campo manual, as fotos da cor
cadastrada deixam de ser usadas como evidência desse novo tom. Novas gerações
mantêm seus limites, confirmação, orçamento e original preservada.
