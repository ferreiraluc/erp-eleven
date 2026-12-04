# Estúdio de produtos

Implementado em 03/12/2026. Acesso ADMIN/GERENTE em **Estoque → menu → Estúdio de
produtos**, ou **Selecionar → Gerar fotos**. Revendedores não podem usar a geração.
O fluxo de venda, estoque e impressoras não é modificado.

## Uso

1. Selecione produtos, inclusive de páginas diferentes, ou prepare o próximo lote
   do catálogo. O próximo lote completa estilos pendentes de produtos ativos com foto.
2. Cabide e manequim invisível vêm selecionados. Boiserie é uma terceira opção:
   cabide sobre parede neutra com molduras. Calçados/acessórios usam apresentação
   de objeto compatível em vez de forçar um manequim.
3. A principal e até quatro fotos adicionais são referências. Selecionando um único
   produto, podem ser enviados closes extras de logos, tecido e acabamento; entram
   antes das fotos secundárias existentes. Não misture cores ou produtos diferentes.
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

O atalho de foto do cadastro também aceita várias referências, mantém a original
como principal e adiciona a geração aprovada à galeria. Sua chamada antiga continua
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
