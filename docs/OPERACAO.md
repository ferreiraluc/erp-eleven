# Deploy e operação

## Serviços de produção

- Frontend: site estático Render, `https://elevenparispy.com` (também `www.elevenparispy.com`).
- Backend: web service Python, `https://erp-eleven-backend.onrender.com`.
- Banco: PostgreSQL compartilhado entre API e workers.
- Impressora: agente PowerShell na máquina Windows da loja, fora do Render.

O repositório é publicado pela branch `main`, com auto-deploy **After CI Checks Pass**
configurado no frontend e backend. Falhas de testes ou auditoria de dependências de
execução e ferramentas de desenvolvimento bloqueiam novas publicações automáticas
quando atingem o nível configurado (alto/crítico no Node). Deploy manual continua sendo um bypass
operacional: use apenas para uma revisão previamente validada.
`main` exige PR e os checks `backend`, `frontend`, `print-agent` e `python-security`,
inclusive para administradores; force-push e exclusão da branch estão bloqueados.
Não exige aprovação de uma segunda pessoa enquanto houver apenas um mantenedor.
O agente macOS é testado nas PRs e em execuções manuais da CI; o job é
ignorado no push da `main` após a validação do PR para não bloquear o deploy
por indisponibilidade de runners macOS. Os demais checks continuam obrigatórios.
`render.yaml` é a referência versionada; confira diferenças com os serviços existentes
antes de reaplicar um Blueprint. Não use essa operação para substituir banco, segredos,
plano ou configuração já ativa inadvertidamente.

| Serviço | Build | Execução/publicação |
| --- | --- | --- |
| Backend | `pip install -r backend/requirements.txt` | `cd backend && uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| Frontend | `cd frontend && npm ci --include=dev && npm run build` | `frontend/dist` |
| Assistente separado, opcional | Mesmo build do backend | `cd backend && python -m app.assistant_worker` |

A sintaxe do Blueprint usa `type: web` e `runtime: static` para o frontend,
conforme a [referência oficial do Render](https://render.com/docs/blueprint-spec).
O servidor Express/Docker é uma alternativa local, não participa do site estático.

### HTML e recuperação de arquivos após deploy

Em 14/10/2026, a raiz do domínio ainda retornava HTML em cache com hashes do build
anterior. A inspeção inicial, seguindo redirects, via HTML com HTTP 200 nos URLs
de JS/CSS antigos. A inspeção sem seguir redirects confirmou que a regra real no
Render era **Redirect 301 `/*` → `/index.html`**, diferente do rewrite versionado.
Esses redirects permanentes podiam continuar no cache dos dispositivos mesmo após
atualizar o HTML. O teste de login em outro navegador não comprovava a recuperação
dos dispositivos afetados.

A regra ampla foi removida. Produção usa `/#/dashboard`, `/#/inventory` etc.; não
precisa de fallback para rotas de servidor. Arquivos ausentes devem responder 404,
sem Location para index.html. Não recriar `/*` como redirect ou rewrite no painel.
Links externos devem usar `/#/rota`, não `/rota`.

Cada build usa `assets/<revisão>/` para todos os bundles, inclusive vendor e CSS,
evitando reaproveitar redirects guardados de uma versão anterior. A revisão vem
de `RENDER_GIT_COMMIT`, `GITHUB_SHA` ou Git local; arquivos de fonte sem Git usam
`local`. O bootstrap independente tem query baseada no SHA-256 do seu conteúdo.
`frontend/scripts/check-build.mjs` valida essa organização e a existência dos
arquivos depois do build, inclusive no CI.

Em **Headers** do frontend no Render, `/`, `/index.html`, `/loading-fallback.js` e `/notifications-sw.js`
devem retornar `Cache-Control: no-store, max-age=0, s-maxage=0`. As mesmas regras
estão em `render.yaml`; em serviços existentes, conferir o painel, pois editar o
arquivo não garante que o Blueprint seja reaplicado. Preservar os headers de
segurança e o cache dos arquivos com hash. As regras valem para ambos os domínios.
Veja [headers estáticos do Render](https://render.com/docs/static-site-headers).

O script independente `loading-fallback.js` registra a recuperação antes dos
bundles. Uma falha de JS/CSS na abertura permite uma tentativa automática com
query nova, mantendo rota e sessão. A query e um intervalo de cinco minutos em
sessionStorage impedem loops; sem conexão, há botão para tentar novamente.
Depois que a aplicação abre, falhas de módulos carregados sob demanda mostram um
aviso com ação manual, para não interromper vendas ou formulários em edição.
Falhas de API e imagens não acionam recarga automática. A inicialização da rota
não monta mais um cabeçalho vazio quando falha.
O aviso identifica a etapa (arquivos ou sessão/rota), o tipo de falha e a revisão,
sem mostrar payloads, tokens ou dados da exceção. Erros JavaScript na inicialização
também acionam o aviso; não ficam restritos aos eventos de carregamento de assets.

Após cada deploy, testar o domínio normal e uma query nova, comparar os arquivos
referenciados no HTML e consultar status **sem seguir redirects**, corpos e
Content-Type: JS deve ser JavaScript, CSS deve ser `text/css`. Confirmar que um
asset inexistente retorna 404. Confirmar visualmente o login e a navegação com
sessão, além da recuperação de redirects guardados no navegador. Uma aba
já aberta durante o incidente precisa ser recarregada pelo usuário; essa política
não altera retroativamente o documento que já está na memória do navegador.

## Configuração

A lista de referência fica em `backend/.env.example`; nenhum valor real pertence ao Git.
O exemplo adicional `assistant.env.example` serve para habilitar integrações em uma base
que já tenha a configuração principal. O backend também lê o Secret File
`/etc/secrets/superfrete.env`, sem sobrescrever variáveis existentes no processo.

| Grupo | Variáveis | Uso |
| --- | --- | --- |
| Banco/autenticação | `DATABASE_URL`, `SECRET_KEY`, `ALGORITHM`, `TIMEZONE`, `LOG_LEVEL` | API, sessões, logs e fuso |
| Rastreio | `WONCA_API_KEY` | Atualização dos envios |
| Visão de imagens | `VISION_PROVIDER`, `DEEPSEEK_VISION_MODEL`, `DEEPSEEK_API_KEY`, `ANTHROPIC_API_KEY` | OCR de estoque e comprovantes; `auto` prefere DeepSeek, com Anthropic opcional |
| Assistente | `ASSISTANT_ENABLED`, `ASSISTANT_EMBEDDED_WORKER`, `ASSISTANT_DAILY_MESSAGES`, `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL` | Worker, limite e modelo |
| Telegram | `ASSISTANT_TELEGRAM_ENABLED`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_USERNAME`, `TELEGRAM_GROUP_ID` | Grupo e webhook autenticado |
| WhatsApp | `ASSISTANT_WHATSAPP_ENABLED`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `TWILIO_WEBHOOK_URL` | Adaptador individual Twilio, opcional |
| SuperFrete | `SUPERFRETE_TOKEN`, `SUPERFRETE_CONTACT_EMAIL`, `SUPERFRETE_SANDBOX`, `SUPERFRETE_WEBHOOK_SECRET` | Etiquetas e assinatura opcional definida no ambiente |
| Frontend | `VITE_API_BASE_URL` | URL pública da API, incorporada no build |

`ACCESS_TOKEN_EXPIRE_MINUTES` era uma configuração antiga sem uso na criação do token.
O login aplica a regra implementada em `user_sessions`: próximo corte às **21h de
America/Sao_Paulo**, convertido para UTC. Login às 21h ou depois vence às 21h do
dia seguinte. O limite efetivo é o menor entre o vencimento original e o corte
diário persistido; a migração aditiva limita sessões legadas ao primeiro corte
após sua aplicação, sem revogar o turno atual. Alterar um valor antigo do ambiente
não muda essa regra. A inscrição de push é revalidada após entrar novamente.

### Horário de operação e armazenamento

Horários de vendas, usuários/logins, auditoria, clientes, estoque, notificações,
relatórios e tickets são apresentados em **America/Sao_Paulo (Brasília, UTC−3)**,
independentemente do fuso do celular ou computador. `frontend/src/utils/datetime.ts`
centraliza a conversão e os controles de agendamento; a opção `datetime-local` das
notificações significa horário de Brasília. O corte de login às 21h, BI às 18h e
os demais agendamentos existentes continuam com suas regras.

A conexão PostgreSQL fixa `timezone=UTC`: os instantes permanecem em UTC, inclusive
nas colunas legadas `timestamp without time zone`, conforme o contrato já usado
pela busca do assistente e lotes de recebimento. `business_time` converte essas
leituras sem aplicar o deslocamento duas vezes em valores que já têm offset.
Filtros de data do PDV usam meia-noite de Brasília (03h UTC) até o início do dia
seguinte, exclusivo. Snapshots de novos tickets incluem offset; snapshots já
emitidos e históricos não são regravados.

Datas sem hora (BI, folgas, aniversário etc.) preservam o dia original. Eventos
sem offset recebidos da Wonca/Correios são hora local informada pelo provedor;
a data de atualização interna do ERP é um instante UTC. Não tentar adivinhar o
fuso pelo formato ou aplicar uma alteração de três horas diretamente no banco.
Registros importados manualmente com uma convenção diferente precisam de análise
de origem antes de qualquer correção de dados. Fixtures SQLite descartam o offset
de `settings.now()` e conservam hora local; os testes de armazenamento e limites
por dia são feitos também no PostgreSQL isolado, que comprova o comportamento real.

A configuração OneDrive fica em `sales_bi_config`, pelo painel **Fontes**, somente ADMIN.
Não há `MSAL_CLIENT_ID` ou OAuth Microsoft implementado nesse conector. Ele usa os links
compartilhados configurados para leitura. Dados de remetentes ficam no banco, não no código.

## Processos contínuos

`quality_worker` executa a conferência diária às 08h30 de Brasília e pedidos
manuais de Lucas. Consome somente consultas limitadas e, opcionalmente, as chaves
DeepSeek/Anthropic já presentes no ambiente; não exige outro serviço Render.
O limite é global de duas chamadas de IA por dia. Estado, fila e falhas ficam no
banco e em `/health`. Ver [Conferência do sistema](QUALIDADE_SISTEMA.md).

O worker de notificações roda junto à API e informa seu estado em `/health`.
Chaves VAPID são criadas automaticamente e cifradas no banco com derivação da
`SECRET_KEY`; preservar ambos nos backups. O novo service worker não intercepta
requisições e não armazena páginas offline. Ver [Notificações](NOTIFICACOES.md)
para consentimento por aparelho, fila, horários, privacidade e limites de entrega.

No modo atual, `ASSISTANT_EMBEDDED_WORKER=true` inicia o bot em thread da API.
A recuperação de etiquetas e o agendador BI iniciam independentemente dessa flag.
Use um serviço que permaneça em execução e uma instância Uvicorn; não inicie outra
cópia local conectada à produção para testes. Veja [Arquitetura](ARQUITETURA.md).

- BI: 18h `America/Sao_Paulo` ou botão manual; recarregar dashboard consulta snapshots, não sincroniza OneDrive.
- Rastreios: atualização diária às 19h no mesmo fuso.
- Etiquetas: consultas progressivas após emissão até o PDF ficar disponível, sem novo pagamento. Cotações interrompidas e criações incertas também têm recuperação persistida; consulte as regras e os limites no [gestor](GESTOR_ENDERECOS_SUPERFRETE.md#recuperação-de-solicitações-e-diagnóstico).
- Bot: recebimento por webhook, execução/entrega por fila.
- Impressão: o Windows deve estar conectado, com sessão e agente abertos.

## Memória: incidentes de 08/10/2026

O Render registrou OOM na instância de 512 MB às 16:56 (`fxt9g`) e 19:08
(`bxmhl`, horário Brasília). O gráfico indicava crescimento próximo do limite
antes do reinício. Logs do minuto anterior ao segundo incidente mostram leituras
do dashboard/estoque, incluindo `/alerts/summary` e `/items`; não há perfil de
alocação que comprove uma única requisição como causa dos encerramentos.

Foram corrigidos três fatores concretos de pressão de memória: resumo que carregava
todos os produtos com suas fotos para contar saldos, grades/sugestões com fotos
originais de todo o catálogo e download automático das páginas restantes na tela.
O novo catálogo usa metadados, miniaturas sob demanda com cache limitado e
agregação SQL para contadores. Não altera o plano, as fotos salvas ou o banco.

Medição local isolada (macOS/Python 3.13, processos independentes, 120 produtos
fictícios com fotos de 397.387 bytes): resposta de grades caiu de 47.768.542 para
82.342 bytes sem originais; pico RSS caiu de 257,5 para 102,9 MiB. Resumo caiu de
149,8 para 104,2 MiB. Os valores incluem o processo local e não representam o RSS
esperado no Render; miniaturas são entregues em requisições separadas.

Após publicar, conferir memória/CPU e eventos durante um ciclo real de uso,
incluindo BI às 18h e rastreios às 19h. Memória sustentada acima de 85% (~435 MB),
novos OOM ou reinícios pedem investigação adicional por rota/worker. A leitura
simultânea de fotos individuais, OCR/edição e o BI ainda compartilham o processo.
Se a demanda legítima continuar ultrapassando a capacidade, dimensionar RAM ou
separar workers com medição e aprovação de custo; aumentar workers Uvicorn na
mesma instância de 512 MB aumenta o consumo e não é solução para esse incidente.

Consultar [métricas do Render](https://render.com/docs/service-metrics) e
[diagnóstico de crashes](https://render.com/tutorials/when-deploys-go-wrong/health-checks-and-crashes).

## Saturação de conexões: 08/10/2026, 20h41–20h42

Logs mostraram `TimeoutError` em miniaturas (6–27 s), fornecedores, folgas e
health, acompanhados de falhas de iteração dos workers. O Render marcou timeout
do health de 5 s às 20h42; a API respondeu 502 durante a investigação e voltou a
200 com todos os workers online antes do deploy da correção. Não foi observado
um novo OOM nesse evento nem comprovado encerramento do servidor PostgreSQL.

A autenticação fazia consultas SQLAlchemy síncronas dentro de uma dependência
`async`, bloqueando o event loop na espera por conexão. Miniaturas esperavam uma
trava global mantendo a conexão aberta desde a autenticação, agravando a disputa
pelo pool. A autenticação agora executa em thread, conforme o modelo de
[dependências do FastAPI](https://fastapi.tiangolo.com/async/#dependencies).
Miniaturas fecham sua sessão de leitura antes de esperar pela trava e antes de
converter a imagem. Espera acima de 0,5 s retorna 503 com `Retry-After: 2`, sem
reter conexão. O navegador limita miniaturas a duas requisições simultâneas e
descarta entradas da fila de componentes desmontados ou substituídos.

O pool e o plano continuam iguais. Testes isolados verificam que autenticação
lenta não bloqueia outra rota, que espera/conversão devolvem a conexão e que a
fila do frontend continua após falha. Acompanhar recorrência de timeout em uso
real; não aumentar o pool ou reiniciar o banco como solução automática.

## Otimização de estoque: 08/10/2026

A migração `e7f8a9b0c1d2` adiciona apenas cache de miniaturas e índices de busca;
não substitui fotos nem dados operacionais. Requer `pg_trgm` (extensão PostgreSQL).
Índices GIN/parciais são construídos com `CONCURRENTLY`, sem bloquear gravações
por todo o tempo de construção. A migração tolera repetição após autocommit e
recria somente seus índices inválidos. Conferir os logs de startup/Alembic.

Benchmark local isolado PostgreSQL 17, 10.000 itens fictícios: consulta seletiva
por código `DN0281` passou de 26,403 ms para 0,043 ms, com Bitmap Heap Scan usando
`ix_inventory_search_trgm`. Não inclui rede, autenticação ou montagem da resposta;
termos muito curtos/comuns podem continuar usando varredura por decisão do planner.
O teste garante equivalência do resultado e uso do índice, sem limiar de tempo
frágil. Testes também validam persistência/invalidação das miniaturas e os limites
de lote, autenticação e cache. O plano do Render não foi alterado.

A primeira leitura de cada foto antiga prepara uma miniatura uma vez. Consultas
seguintes leem o cache persistido e trocas de visualização podem usar cache local.
O cache persistido ocupa disco no PostgreSQL; a memória continua limitada, sem
carregar originais de todo o catálogo ou converter várias fotos simultaneamente.

## Publicação de uma mudança

1. Trabalhe em uma branch `codex/`, revise o diff e confirme que não há segredos/artefatos privados.
2. Execute testes relevantes, tipagem e build; para esquema/locks, inclua homologação PostgreSQL.
3. Mantenha backup antes de alterações de banco. A API tenta `alembic upgrade head` ao iniciar.
4. Abra o PR, aguarde todos os checks e faça o merge em `main`. Acompanhe **Live** no Render para o commit correto.
5. Confira `/health`, logs de migração, carregamento do frontend e os fluxos afetados.

Falha de migração agora interrompe o startup; não há fallback silencioso de criação
de tabelas. Em falha de migração, investigar e corrigir por nova revisão;
não carimbar `head` em um esquema desconhecido para ocultar o problema.

A migração de acesso invalida tokens legados sem identificação de sessão. Planeje um
novo login e execute o provisionamento das cinco contas conforme
[Acesso e auditoria](ACESSO_AUDITORIA.md), preservando os IDs das identidades do bot.
Não redefina as senhas pessoais em uma atualização posterior.

Retornar o código a uma revisão anterior não reverte banco, pagamentos ou impressões.
Não executar downgrade destrutivo como reação automática a uma falha.

## Diagnóstico

| Sintoma | Conferir |
| --- | --- |
| Bot não responde | Flags, vínculo ativo do autor, grupo, segredo do webhook, filas no painel e worker |
| WhatsApp sem resposta | Habilitação externa do remetente, URL/assinatura Twilio e flag; ter token não comprova entrega |
| Emissão temporariamente indisponível | `error_category`, `recovery_kind` e próxima consulta; documento inválido pede correção, nunca zeros. Criação antiga sem ID/tag exige conferência no provedor |
| Etiqueta paga sem PDF | Estado do frete e worker de etiquetas; usar Consultar para recuperar, não pagar outra vez |
| Impressão parada | Agente Windows, driver, Sumatra, `last_seen_at`, estados pending/claimed/uncertain |
| BI não atualizou | Fontes, última leitura, próximo horário, erro por arquivo e salvamento do Excel |
| “—” nas vendas | Ausência de resultado/detalhamento; não substituir por zero nem redistribuir diferença |
| Endereço repetido | Número/complemento/documento/vínculo e normalização; não apagar usos históricos |

`/live` informa apenas que a API responde. `/health` verifica o banco e o progresso
dos workers de assistente embutido, etiquetas e BI; devolve **503** se o banco está
indisponível, uma thread parou ou ficou dez minutos sem progresso. A consulta ao banco
é feita fora do event loop e fecha a sessão mesmo em erro. O Render usa `/health`
para admissão de deploy e recuperação de instâncias. Não atesta impressão física,
entrega de mensagens, saldo de provedor nem resultado correto da sincronização BI.
O estado de leitura BI está em `/api/sales-bi/sources`, autenticado.

O agente tem credencial própria, limitada à impressora. Para substituir/revogar, use o fluxo
administrativo e reinstale a credencial no Windows; não copie token para URLs ou documentação.
Consulte os guias específicos antes de registrar novamente webhooks ativos.

## Verificação de publicação — 04/10/2026

- Cabeçalho unificado: `170ef02` / `0a89d49`; saudação e navegação de conta no mesmo cabeçalho do dashboard, com conferência visual desktop e 390px. Outras rotas mantêm a navegação de conta.
- Logística e recuperação: `26d0cb9`; RUC/C.I em PY, reconhecimento conservador de variantes de endereço, diagnóstico SuperFrete e recuperação sem repetir pagamento incerto.
- [CI 37257127551](https://github.com/ferreiraluc/erp-eleven/actions/runs/37257127551): **685 testes backend e 164 frontend passaram**, com PostgreSQL isolado, tipagem e build.
- Backup privado verificado antes da manutenção. Migração `c9d0e1f2a3b4` e as quatro colunas de recuperação conferidas no banco publicado; API, banco, worker do bot e worker de etiquetas online.
- Os arquivos servidos pelo frontend já contêm o cabeçalho integrado, as mensagens de recuperação e o campo RUC/C.I. A consulta autenticada somente leitura à SuperFrete retornou disponível.
- Uma consolidação dirigida preservou os dois IDs e seis usos históricos (duas impressões e quatro cotações). Solicitações antigas com documento inválido receberam diagnóstico, preservando o estado incerto e a mensagem anterior; nenhuma foi cobrada, recriada ou impressa.

A validação automatizada usa provedores simulados. A manutenção não emitiu etiquetas
nem enviou impressões ou mensagens de teste à operação. A aprovação do CI não atesta
saldo, documentos reais válidos nem disponibilidade contínua da transportadora.

## Confiabilidade e segurança — manutenção de 07/10/2026

### Proteções de aplicação

- Pool PostgreSQL: cinco conexões persistentes e até cinco extras por processo,
  pre-ping, reciclagem após 900 s e espera limitada. `DB_*` no `.env.example`
  permite ajustar os limites. Queries têm 30 s e espera por locks 10 s;
  tarefas excepcionais precisam de limite próprio, não desabilitar globalmente.
  Produção exige TLS no PostgreSQL e conserva `verify-ca`/`verify-full` quando
  configurados; o endpoint interno do Render usa `require` por seu certificado próprio.
- O timeout de transações ociosas permanece opt-in: alguns fluxos de provedores
  ainda mantêm transações durante chamadas HTTP. Separá-los exige preservar
  idempotência, confirmação e locks específicos de cada operação.
- Limitação de login persistida, validação estrita de JWT e mínimo de 6 caracteres
  nas novas senhas. Senhas existentes não são redefinidas pelo deploy.
- Produção recusa segredo padrão/curto, algoritmo inesperado, banco não PostgreSQL
  e Telegram ativo sem segredo de webhook. **Não trocar `SECRET_KEY` às cegas**:
  dados de configuração cifrados também dependem dela; rotação exige migração.
- Logs técnicos registram método, rota-modelo, status, duração e ID gerado por
  requisição. Não registram query strings nem corpos. Há redação de segredos
  configurados, URLs, JWT, e-mail e CPF formatado e supressão de valores de exceções.
  A redação é defesa adicional, não garantia para texto livre arbitrário.
- A auditoria do produto continua registrando login e alterações; consultas e
  contadores operacionais não voltam a gerar eventos no painel de auditoria.
- FastAPI/Starlette/PyJWT e dependências Node afetadas receberam correções dirigidas.
  CI verifica `pip-audit` e dependências Node de execução, além dos testes existentes.
- A política de scripts permite apenas a própria origem e WebAssembly necessário
  ao OCR; bloqueia scripts inline e eval JavaScript. O vue-i18n 9 usa o modo JIT
  compatível com CSP, preservando traduções. A mensagem de carregamento foi movida
  para um arquivo estático.
- O Docker opcional usa usuário sem root. Produção permanece no runtime Python
  gerenciado pelo Render: não há Kubernetes, VPC AWS ou Redis para configurar aqui.

### Rede e recuperação no Render

Verificação no painel: backend Starter e banco Basic-256mb em Oregon, PostgreSQL 16,
sem réplica. A conexão do backend usa o hostname **interno** do Render. A regra
externa do banco foi reduzida de `0.0.0.0/0` ao IPv4 administrativo atual `/32`;
a rede interna continua permitida. O validador do Render rejeitou uma origem fora
da lista. O IP exato fica no painel, não no repositório público.

**Se mudar a conexão de internet do administrador**, atualize a regra `/32` em
PostgreSQL → Info → Networking antes de usar ferramentas externas. Site, Telegram
e agente Windows continuam usando HTTPS da API, sem conexão direta ao PostgreSQL.
Não restaurar `0.0.0.0/0` para contornar um IP administrativo desatualizado.

Recovery informa PITR dos últimos **três dias** no plano atual. Uma janela maior,
réplica/HA e capacidade adicional dependem de plano e orçamento. Nenhum plano foi
comprado ou aumentado nesta manutenção.

### Backup cifrado e teste de restauração

Ferramenta: `tools/operations/recovery.py`, executada pelo Python do backend.
Requisitos locais: `pg_dump`/`pg_restore` de versão compatível e `age`/`age-keygen`.
A ferramenta não importa a aplicação nem inicia workers. O backup passa diretamente
para a cifra age, sem dump em texto claro no disco. A conexão remota exige TLS
com validação do certificado e hostname. A restauração autentica o arquivo inteiro
antes de criar uma base local descartável, valida tabelas/constraints e remove
essa base ao terminar. Não aceita destino remoto nem sobrescreve banco existente.

```sh
# Preparação única; guardar a identidade privada em cofre separado também.
umask 077
mkdir -p "$HOME/.config/erp-eleven/recovery" "$HOME/.local/share/erp-eleven/recovery"
age-keygen -o "$HOME/.config/erp-eleven/recovery/identity.agekey"

# A chave privada nunca vai para o Render, Git ou argumentos de comandos.
backup_recipient=$(age-keygen -y "$HOME/.config/erp-eleven/recovery/identity.agekey")
backend/venv/bin/python tools/operations/recovery.py backup \
  --env-file backend/.env --recipient "$backup_recipient" \
  --output-dir "$HOME/.local/share/erp-eleven/recovery"

# Usar PostgreSQL local vazio para o exercício, nunca a URL de produção.
# Substituir USUARIO_LOCAL, porta e ARQUIVO pelos valores deste computador.
SRE_LOCAL_DATABASE_URL=postgresql://USUARIO_LOCAL@127.0.0.1:55439/postgres \
  backend/venv/bin/python tools/operations/recovery.py verify-restore \
  --archive "$HOME/.local/share/erp-eleven/recovery/ARQUIVO.dump.age" \
  --identity "$HOME/.config/erp-eleven/recovery/identity.agekey"
```

O manifesto `.dump.json` tem checksum, duração, versão Alembic, contagens e resultado;
não contém nomes de clientes ou credenciais. Mantê-lo junto do backup. Dumps podem
conter credenciais cifradas da aplicação: a identidade age **e** a chave original
`SECRET_KEY` precisam de custódia para uma recuperação completa. Não registrar
seus valores em tickets, relatórios ou logs.

Exercício de 07/10: backup de aproximadamente 10 MB criado em 50 s, restaurado em
PostgreSQL local em menos de 1 s, **50 tabelas**, revisão `a3b4c5d6e7f8`, nenhuma
constraint pendente de validação. Estes tempos medem somente exportação e restore
local, **não** o RTO do serviço completo. Um ensaio com dados artificiais comprovou
também a preservação de linhas e a exclusão apenas do banco temporário criado.

O arquivo cifrado está na pasta privada acima; a chave está na pasta de configuração.
Isto complementa o PITR, mas ambos os arquivos no mesmo laptop não constituem cópia
independente contra perda do equipamento. Pendente: cofre externo para a chave,
cópia off-site aprovada, retenção definida e automação dessa cópia. Não há rotina
nova apagando backups antigos. Meta sugerida a validar com a loja: RPO até 24 h da
cópia externa e RTO até 2 h, com ensaio mensal completo e sem disparar integrações.

### Pendências e critérios de acompanhamento

| Área | Evidência / limite atual | Próxima ação e sinal de alerta |
| --- | --- | --- |
| Rede/TLS | Banco acessível pela rede interna; acesso público restrito; HTTPS válido | Monitorar expiração com 30 dias de antecedência e testar conectividade após mudança de rede |
| CPU/RAM/IOPS | API 512 MB/0,5 CPU; banco 256 MB, uso de disco 0,81% de 15 GB no painel; amostra SQL sem locks, deadlocks ou transação ociosa | Observar pelo menos um ciclo de pico; atenção a memória >85%, OOM, CPU >80% por 15 min ou disco >80%. A amostra não comprova ausência de gargalos |
| Banco | 6 conexões na amostra incluindo auditoria, limite 103; TLS ativo nas conexões observadas; `pg_stat_statements` ausente | Medir p95 e queries lentas antes de índices; não habilitar extensões/reinícios ou rodar `EXPLAIN ANALYZE` de escrita indiscriminadamente |
| Alta disponibilidade | Uma API, um banco e um computador/impressora; sem réplica | Dimensionar plano/HA, backup de internet e nobreak; não há failover físico implementado |
| Acesso | Sessões revogáveis, escopo por vendedor e limite compartilhado | Trocar senhas iniciais, habilitar MFA nas contas de infraestrutura; MFA/passkeys no ERP e sessão HttpOnly ainda pendentes |
| Privilégios do banco | A conexão operacional ainda usa a credencial proprietária do esquema, com CREATEDB/CREATEROLE; não é superusuário | Prioridade alta: separar identidade de migração e role de execução com DML. O startup atual executa Alembic; retirar DDL sem essa separação quebraria o deploy. Não foram alterados privilégios gerenciados pelo Render nesta etapa |
| Segredos | Scan do histórico Git sem achados; não certifica ausência de vazamentos fora do Git | Revogar/rotacionar tokens já compartilhados em conversa, coordenando Telegram/Twilio/Render e agente. Preservar capacidade de decifrar configurações |
| Dependências | Auditoria de execução integrada ao CI | Restam 4 avisos altos de desenvolvimento (`braces`/`micromatch`/`fast-glob` e configuração ESLint); acompanhar correção upstream sem `npm audit fix --force` ou downgrade incidental |
| Alertas/APM | Health real e notificações de falha do Render; logs técnicos sanitizados | Falta monitor independente, destino de alertas, APM/SIEM e retenção central. Definir responsáveis antes de configurar integrações externas |
| Conformidade | Dados de clientes, endereços, documentos e funcionários; histórico preservado | Definir finalidade, retenção, contratos e localização internacional dos dados com responsáveis. Esta manutenção não certifica conformidade legal |

Referências operacionais: [health checks](https://render.com/docs/health-checks),
[deploy após CI](https://render.com/docs/deploys#integrating-with-ci),
[rede do PostgreSQL](https://render.com/docs/postgresql-creating-connecting#restricting-external-access)
e [recuperação](https://render.com/docs/postgresql-backups).


### Diagnóstico de consultas e fechamento — 30/11/2026

Leitura de métricas/logs do Render, sem consultas de teste no banco de produção.
Janela: 29/11 21:39–30/11 21:39 (Brasília), agregação de cinco minutos. A API
atual tem 1 CPU/2 GiB: média de CPU 3,14%, pico de bucket 7,06%, RAM média 663 MiB
(pico 701 MiB). PostgreSQL: 256 MiB, pico observado 195 MiB (76%), 5–7 conexões.
Esses agregados não capturam todo pico instantâneo. Não há evidência de saturação
contínua da CPU que justifique aumentar o plano nesta intervenção.

Na amostra das últimas 100 entradas de `/items`, consultas variaram de dezenas
de milissegundos a 13,07 s. Não é p95 global nem medição da rede da loja. A janela
contém 12 respostas 500 e duas 502; erros `TimeoutError` próximos de três segundos
aparecem em consultas e filas. A origem exata do timeout ainda precisa de
instrumentação; o log de falha agora registra o módulo da exceção (`source`),
distinguindo espera de pool SQLAlchemy de timeout de rede/async, sem valores de
SQL ou dados pessoais. A origem não foi atribuída definitivamente ao Wi-Fi nem ao banco, e esta
correção não afirma eliminá-los.

Comparação isolada PostgreSQL 17, 50.000 produtos sintéticos, mesmos filtros e
resultados, mediana de quatro execuções por variante (sem rede da loja):

| Busca | Contagem + página separadas | Contagem na consulta da página |
| --- | ---: | ---: |
| camiseta | 749,50 ms | 518,47 ms |
| Y 26 | 1.096,06 ms | 953,97 ms |
| placa boss | 2.108,33 ms | 1.307,93 ms |
| BENCH-12345 (SKU sintético) | 2.032,03 ms | 1.016,55 ms |

O ganho observado de 13–50% se limita a esses casos. Sem migração nova: a consulta
textual evita a avaliação duplicada; o catálogo sem texto mantém o caminho anterior.
A interface inicia a prévia local ao digitar, renova a cópia durante o uso e
separa saldo salvo com data do saldo atual confirmado. Isso reduz dependência da
rede na consulta, mas vendas/estoque continuam validados no servidor.

Auditoria UI estrutural cobre seletores, ciclo dos modais, nomes acessíveis de
ícones e ações de formulários. Não equivale a teste visual de todas as telas em
aparelhos físicos. Lint global tem pendências preexistentes; sem reformatação global.
Auditoria npm em 30/11 retornou zero vulnerabilidades; a antiga GHSA-fc5q-39xc-vjpf
foi retirada pelo mantenedor, sem necessidade de ampliar sua exceção temporária.
