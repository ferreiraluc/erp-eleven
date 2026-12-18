# Eleven para Android, iPhone e iPad

Piloto iniciado em 12/11/2026. Este documento descreve o que está implementado e
o que ainda depende de contas, assinatura e homologação física. **Build aprovado
não significa aplicativo publicado ou impressão física conferida.**

## Arquitetura e escopo

O aplicativo incorpora o frontend Vue existente com Capacitor 8. A API FastAPI e
o PostgreSQL permanecem no Render. Não há cópia independente do banco nem outro
servidor pago para o app. Web e aplicativos usam as mesmas permissões, sessões,
validações e filas. O perfil de consulta permanece sem autorização de alteração.

```mermaid
flowchart LR
    Android[Android / Vue incorporado] -->|HTTPS autenticado| API[API Eleven no Render]
    iOS[iPhone e iPad / Vue incorporado] -->|HTTPS autenticado| API
    Web[Webapp existente] -->|HTTPS autenticado| API
    API --> DB[(PostgreSQL)]
    API --> Fila[Fila existente]
    Loja[Agentes Windows e macOS] --> Fila
    Loja --> Impressoras[HP / Zebra / 3nStar]
    API -. ativação posterior .-> Push[APNs / FCM]
    Push -. aviso .-> Android
    Push -. aviso .-> iOS
```

| Função | Implementação do piloto |
| --- | --- |
| Interface | Telas incorporadas ao binário; identidade visual Eleven; navegação atual |
| Login | Keychain no iOS; AES-GCM com Android Keystore no Android; token fora do armazenamento web |
| Sem “Lembrar-me” | Credencial em memória do processo; sobrevive ao reload do login, mas exige login após encerrar o processo |
| Retomada | Revalida sessão; conserva expiração diária às 21h de Brasília e revogação no servidor |
| QR/código de barras | Scanner nativo compartilhado, câmera traseira, entrada manual e tratamento de cancelamento/permissão |
| Fotos | Botões separados para câmera nativa e galeria, via Capacitor Camera; até cinco fotos por produto e sem permissão ampla de armazenamento |
| PDF | Compartilhamento de arquivo local em vendas/PDV, pedidos/condicionais, conferência, endereços/SuperFrete e histórico do cliente |
| Impressão da loja | Mesmas filas e agentes; nenhuma porta de impressora exposta |
| Notificações nativas | Código e migração preparados; flags desligadas até configurar credenciais e testar |
| Consulta sem internet | No app nativo, catálogo salvo com preços, saldos por local e miniaturas; acesso separado de uma sessão online, com prazo até a expiração já emitida pelo servidor |

Exportações CSV/ZIP ainda usam os caminhos do navegador e não fazem parte da
homologação nativa deste piloto. O scanner do plugin é encerrado pelo usuário na
tela nativa; resultados tardios após sair da tela são descartados. Botão Voltar do
Android, teclado, áreas seguras e formulários precisam de teste em aparelho real.
O app não fica executando continuamente em segundo plano. O projeto de servidor
local da Rede Eleven e sincronização offline permanece separado.

### Consulta offline no aplicativo (1.0.4)

Após um login online válido, o app prepara automaticamente uma cópia do catálogo
em armazenamento local. O dashboard mostra quantidade de produtos, miniaturas e
horário da cópia. A carga ocorre em páginas pequenas; uma falha preserva a última
geração completa. A atualização é reavaliada a cada minuto enquanto o app está
visível e a cópia completa vence após 15 minutos. O primeiro preparo, reconexão e
retomada também são considerados. Não há execução contínua garantida com o app
fechado nem cópia ilimitada de arquivos.

São armazenados dados de produto, descrição limitada, preço/moeda de venda e
quantidades físicas, reservadas e disponíveis de loja/depósito. O valor exibido
é uma observação histórica, com data, não confirmação de saldo atual. Páginas
sucessivas podem representar instantes diferentes; o período de coleta fica
registrado. Saldos inconsistentes são desconhecidos, nunca substituídos por zero.
Miniaturas da foto principal são carregadas aos poucos, com orçamento separado
de 128 MiB; o catálogo admite até 75 mil produtos/64 MiB serializados. Esses
limites não equivalem ao consumo total de RAM. Originais, fotos adicionais,
custos e dados de clientes não são copiados por esse mecanismo. A quota real e
a remoção de armazenamento pelo sistema podem reduzir a disponibilidade.

Em uma sessão já validada e ainda aberta, a perda de rede preserva a tela.
Uma faixa informa a desconexão. Dashboard, Estoque e PDV continuam acessíveis
conforme o perfil. É possível buscar o saldo salvo e montar um rascunho no PDV.
O cliente HTTP bloqueia leituras e gravações do ERP até revalidar a sessão.
Enquanto a tela estiver visível e o dispositivo informar que há rede, a
revalidação é repetida a cada 30 segundos. Na volta, confira o saldo e os
valores do carrinho. Nenhuma venda, alteração, impressão ou cobrança é enviada
automaticamente. Um envio anterior com resultado incerto conserva a chave
original para conferência.

Se o processo nativo foi encerrado e só existe a identidade mínima do cofre,
a tela fica restrita a busca, filtros, scanner, detalhes e miniaturas já salvas.
Nos dois casos `isAuthenticated` permanece falso durante a desconexão.

A identidade mínima confirmada por `/auth/me` fica junto do token, nonce da
instalação e expiração no cofre nativo existente (Android Keystore/Keychain),
vinculada ao `sub` do JWT. Não é um novo login offline nem um perfil em
`localStorage`. Exige sessão previamente validada e, para reabrir após encerrar
o processo, login com Lembrar-me. Conserva o prazo absoluto informado pelo
servidor, limitado pelo JWT: não estende a regra de 21h de Brasília. Logout,
expiração, 401/403 e falha do cofre removem acesso; troca obrigatória de senha,
perfil inválido ou relógio significativamente anterior à validação não habilitam
consulta offline. Uma revogação feita em outro aparelho só pode ser conhecida
na reconexão. O catálogo é isolado pela conta e apagado ao encerrar a sessão.

Sem internet no primeiro login do dia, depois do vencimento, é necessário
restabelecer a conexão para autenticar e preparar uma cópia. O site no navegador
também renova a consulta local a cada 15 minutos durante o uso, com saldos
por local datados, sem promessa de inicialização offline.
O servidor local da Rede Eleven será uma etapa distinta para vendas e impressão.

### Atualização após deploy: limite atual e próximo passo

O deploy atualiza a API e o site, mas **não substitui o Vue incorporado ao APK**.
Esta versão ainda não instala atualizações OTA. Telas e lógica web podem receber
um atualizador de bundles em uma entrega posterior: build mobile próprio,
manifesto assinado, chave pública no binário, validação de hashes e compatibilidade
nativa/API, download separado da geração em uso, ativação em momento seguro e
retorno automático à última versão saudável. O hash informativo de
`download/releases.json` não substitui assinatura de código. Nunca apontar
`server.url` para o site como atalho para esse mecanismo.

Plugins, permissões, SDK e código nativo continuam exigindo APK/IPA novo. A
instalação silenciosa de APK depende das condições do Android e não é garantida
para aparelhos pessoais; a distribuição Ad Hoc iOS também conserva suas regras
de assinatura e provisionamento. Um eventual atualizador não deve reiniciar uma
venda ou formulário em andamento nem modificar o prazo da sessão.

No cadastro, edição e fotos em lote, **Tirar foto/Câmera** chama `Camera.takePhoto`
e **Escolher foto/Adicionar fotos/Enviar foto** chama o seletor nativo de fotos,
sem depender do `capture` do seletor HTML do WebView. A seleção múltipla respeita
as vagas restantes; o ERP também rejeita excesso se um seletor antigo ignorar o
limite. Cancelar conserva a foto atual; permissão negada mostra orientação sem
abrir outra origem. A captura usa imagem de até 1600 px e não salva na galeria.
A compressão, conferência e salvamento continuam nos mesmos formulários; abrir
a câmera não aciona IA. Resultados após fechar o formulário ou trocar/expirar a
sessão são descartados. Se o Android encerrar o processo enquanto a câmera estiver
aberta, o formulário não é recuperado automaticamente: abra-o e capture novamente.
Esta integração requer instalar o APK novo, além de atualizar o webapp; a captura
e as permissões ainda precisam de conferência nos aparelhos físicos da equipe.

Compatibilidade iOS: com Camera 8.2.6 / ion-ios-camera 2.0.0, `chooseFromGallery`
devolve a URL do arquivo original (inclusive HEIC) e não aplica as opções de tamanho.
Por isso somente a galeria iOS usa `Camera.pickImages`, ainda disponível nessa
versão: o plugin carrega `UIImage`, corrige orientação, reduz a até 1600 px e
reescreve JPEG antes de devolver a URL local. O Android mantém `chooseFromGallery`
e a câmera mantém `takePhoto`. O ERP valida os bytes JPEG/PNG/WebP; não passa a
aceitar HEIC bruto nem usa a miniatura como foto principal. Rever essa adaptação
ao atualizar o plugin, pois `pickImages` está marcado como legado. A inspeção do
código nativo confirma a conversão; o teste com HEIC de um iPhone real continua
necessário na instalação iOS.

## Segurança e dados

- `com.elevenparispy.erp` é o identificador definitivo do APK privado. Confirmar
  esse mesmo App ID na conta Apple antes de assinar o aplicativo iOS.
- O APK de teste usa `com.elevenparispy.erp.pilot` e o nome **Eleven Piloto**.
  Instala ao lado do app final; não é atualizado por ele. O APK privado definitivo
  exige um novo login, mantendo os dados operacionais no mesmo ERP.
- Nenhum `server.url` remoto nem navegação externa recebe a ponte nativa.
  Assets são incorporados, API é HTTPS e a CSP limita as conexões à API configurada.
- CORS aceita as origens locais do Capacitor, sem dispensar autenticação.
- Logout limpa sessão e PDFs privados; guardas de instalação impedem restaurar
  tokens antigos. PDFs são limitados a 20 MB e removidos no início/logout e, após
  24 horas, na próxima operação de compartilhamento. Não há limpeza em background.
- Android desabilita backup e limita FileProvider ao cache de PDFs e à pasta
  privada `Pictures/` usada pela captura de fotos do Capacitor.
- O provider adicional de `ioncamera-android` tem seus caminhos sobrescritos em
  `ioncamera_paths.xml`: somente o cache privado, onde a versão 1.0.2 cria os
  arquivos temporários. Não permite raízes de arquivos permanentes ou externos;
  permanece não exportado e concede apenas a URI individual à câmera. O app
  desativa o `requestLegacyExternalStorage` herdado da biblioteca.
- `PrivacyInfo.xcprivacy` declara finalidade operacional e APIs de timestamp.
  A ficha de privacidade das lojas deve ser conferida com os dados reais do ERP:
  identidade/contato, endereços, fotos, compras/pagamentos, auditoria e dispositivos.
  Isso não substitui a política de privacidade da empresa nem sua revisão final.
- Segredos de assinatura, APNs e Firebase ficam nos ambientes protegidos, nunca
  em `VITE_*`, no repositório, no APK ou em mensagens. `google-services.json` é
  configuração do aplicativo; sua chave de serviço administrativa é outro arquivo,
  exclusivo do backend.

## Compilar e validar

Requisitos locais: Node da `frontend/.nvmrc` (22), Java 21/Android Studio com SDK 36
para Android, e macOS com Xcode 26 ou superior para iOS. O mínimo do app é Android
8/API 26 e iOS/iPadOS 16.4; o scanner exige Android 26. Testar principalmente os
Samsung e iPhones/iPads usados pela equipe. Não aceitar licenças nem instalar IDEs
em nome da empresa sem o titular concluir os termos necessários.

```sh
npm --prefix frontend ci --include=dev
npm --prefix frontend test
npm --prefix frontend run type-check
npm --prefix frontend run build
npm --prefix frontend run mobile:sync
npm --prefix frontend run mobile:check
npm --prefix frontend run mobile:android
# ou, em Mac com Xcode:
npm --prefix frontend run mobile:ios
```

`mobile:sync` gera `dist-mobile` e sincroniza os dois projetos. Copiar só arquivos
Vue sem gerar um novo binário não atualiza o app instalado. O webapp continua
publicado normalmente. `MOBILE_API_BASE_URL` aceita somente uma origem HTTPS; o
padrão é a API atual do Render. A CI registra commit/origem/versão em
`mobile-build.json` e gera SHA-256 dos artefatos. Nunca usar dados operacionais em
testes automatizados. `VITE_NATIVE_PUSH_ENABLED` permanece ausente/false no piloto.

A workflow **Build Eleven Mobile** compila Android (testes unitários, lint, APK de
debug e AAB release sem assinatura) e iOS para simulador sem assinatura. Os
artefatos ficam no GitHub Actions por 30 dias. O APK de debug serve para teste
acompanhado; a chave de debug não é identidade permanente de distribuição.
O AAB sem assinatura não é publicável e o ZIP de simulador não instala no iPhone.
Não chamar nenhum deles de versão de produção das lojas. A CI produz o APK release
sem assinatura para a distribuição privada; a assinatura definitiva é realizada
**localmente**, sem enviar a chave ou a senha ao GitHub. A chave PKCS12 fica no
diretório `secrets/` ignorado pelo Git, com acesso restrito; fazer backup privado
sob controle de Lucas. A configuração FCM só é incluída quando fornecida; isso não
ativa por si só o push no backend.

Para assinatura local sem instalar Android SDK, `SignAndroidRelease.java` usa a
biblioteca oficial `com.android.tools.build:apksig:8.13.1` (Apache 2.0) e Java 21.
Baixar JDK Temurin pelo Adoptium e o JAR pelo Google Maven; conferir os checksums
oficiais antes de executar. Não é necessário aceitar licenças do SDK nesse caminho.
O helper recusa APK debuggable, assina em v2/v3, preserva alinhamento do APK da CI,
verifica assinatura e identidade e só então grava o arquivo final. Não publica nem
faz requisições de rede. Os argumentos são caminhos, nunca a senha em texto:

```sh
# ELEVEN_JAVA_BIN: diretório bin do JDK local; ELEVEN_APKSIG_JAR: JAR verificado.
# ELEVEN_SIGN_CLASSES: diretório temporário das classes compiladas.
"$ELEVEN_JAVA_BIN/javac" -cp "$ELEVEN_APKSIG_JAR" -d "$ELEVEN_SIGN_CLASSES" \
  frontend/scripts/SignAndroidRelease.java
"$ELEVEN_JAVA_BIN/java" -cp "$ELEVEN_SIGN_CLASSES:$ELEVEN_APKSIG_JAR" \
  SignAndroidRelease sign /caminho/app-release-unsigned.apk /caminho/Eleven-Android.apk \
  /caminho/privado/eleven-android.p12 /caminho/privado/store-password.txt
```

A saída mostra apenas hash/tamanho do APK e fingerprint do certificado público.
Conferir também package ID, versão e `versionCode` da build antes de publicar;
validação de assinatura não substitui essa conferência nem o teste em aparelho.


## Distribuição privada escolhida em 13/11/2026

O grupo inicial é de aproximadamente sete iPhones e três Androids. A distribuição
será pelo endereço **https://elevenparispy.com/download**, também acessível no
rodapé do login web. Não há publicação pública nas buscas das lojas nesta etapa.
A página tem recursos próprios, sem carregar o ERP ou exigir uma sessão, mas o
aplicativo continua exigindo login e as mesmas permissões do servidor.

- **Android:** APK privado definitivo **1.0.11**, com versão, tamanho e SHA-256,
  assinado com chave de release estável. A identidade `com.elevenparispy.erp` é
  distinta do `.pilot`: instala separado do piloto e pede um novo login. Os dados
  continuam no ERP, sem migração ou cópia. Atualizações dessa versão devem preservar
  a chave e aumentar `versionCode`. Não orientar a desativar Play Protect.
  Distribuição fora da Google Play continua sujeita às verificações vigentes do
  Android conforme região/canal.
- **iPhone/iPad:** instalação Ad Hoc, apenas nos UDIDs cadastrados no perfil.
  O estado inicial da página é **aguardando assinatura Apple e cadastro dos aparelhos**.
  O ZIP do simulador não é oferecido como instalador. O botão de instalação só
  poderá ser ativado quando houver um IPA assinado, verificado e hospedado.
- **Atualizações:** publicar uma versão web não atualiza o frontend incorporado aos
  aplicativos. Gerar novo binário e orientar sua instalação. A instalação privada
  não oferece atualização silenciosa garantida. Conservar o webapp como alternativa.
- **Limite Apple:** até 100 dispositivos por família (por exemplo, iPhones) por ano
  de associação. São aparelhos registrados, não downloads; desativar um aparelho
  não libera imediatamente sua vaga.

Referências: [APK pelo próprio site](https://developer.android.com/distribute/marketing-tools/alternative-distribution),
[verificação Android](https://developer.android.com/developer-verification/guides),
[dispositivos Apple](https://developer.apple.com/help/account/devices/devices-overview/),
[distribuição Ad Hoc, seção 7.3](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/).

### Assinatura Apple: Lucas conclui pessoalmente

Iniciar em **https://developer.apple.com/programs/enroll/**. O Apple Developer
Program comum custa US$ 99 por ano, sujeito à moeda/região. O cadastro pode ser
individual ou de organização conforme a titularidade escolhida; não é necessário
Apple Developer Enterprise para esse grupo. Organização exige identidade legal,
D-U-N-S e autoridade para representá-la. Lucas conclui identidade, contratos e
pagamento; não compartilhar senha, 2FA ou cartão em mensagens.

Não é necessário pagar Google Play Console para listar esse APK no próprio site.
Uma eventual distribuição pela Play Store será uma etapa separada. Verificação do
desenvolvedor Android fora da loja e a assinatura de release também são assuntos
distintos. Firebase/FCM e APNs permanecem sem ativação até sua configuração e teste.
A verificação da conta Apple pode levar dias; não prometer instalação imediata.

### Obter os UDIDs sem instalar perfis de terceiros

**No Mac da loja, pelo Finder:**

1. Conectar o iPhone por cabo, desbloquear e confirmar **Confiar** no Mac e no iPhone.
2. Abrir Finder e selecionar o aparelho em **Locais**.
3. Clicar nas informações do modelo logo abaixo do nome do aparelho até aparecer
   **UDID**. O Finder alterna entre os identificadores.
4. Clicar com o botão direito/Control-clique no UDID e escolher **Copiar UDID**.
5. Guardar numa lista privada com nome do responsável e modelo. Compartilhar somente
   com Lucas/responsável pelo cadastro da Apple, não em issue, commit ou página pública.

O UDID não é o IMEI nem o número de série. A página `/download` não coleta nem
armazena esses identificadores. Não instalar perfis de sites desconhecidos para
extraí-los. No Xcode, também é possível copiar o identificador no Device Hub ou
em **Window → Devices and Simulators**, conforme sua versão. Para este piloto,
preferir o Finder disponível no Mac da loja; não presumir que Apple Devices no
Windows exponha UDID apenas porque exibe série/IMEI.

[Instruções oficiais do Finder/Xcode](https://developer.apple.com/documentation/xcode/locating-device-identifiers)
· [Guia Apple com Finder](https://help.apple.com/xcode/mac/current/en.lproj/dev93ef696c6.html)
· [Registrar aparelho](https://developer.apple.com/help/account/devices/register-a-single-device/).

### Preparar o IPA e o manifesto após a conta ser aprovada

1. Cadastrar os aparelhos na conta Apple, confirmar o App ID e a equipe de assinatura.
2. No Xcode, gerar archive para dispositivo físico e exportar por distribuição
   **Ad Hoc / Release Testing**, conforme a versão do Xcode, incluindo esses aparelhos.
   Não usar Development, Enterprise, App Store ou build de simulador neste fluxo.
3. No Mac, validar o IPA exportado e gerar os arquivos de instalação:

```sh
python3 frontend/scripts/package-adhoc.py /caminho/privado/Eleven.ipa \
  --ipa-url https://elevenparispy.com/download/ios/Eleven.ipa \
  --manifest-url https://elevenparispy.com/download/ios/manifest.plist \
  --output /caminho/privado/instalacao-eleven
```

Essas URLs são exemplos para preparar o pacote, **não arquivos já publicados**.
O utilitário não assina nem envia o IPA, não cadastra dispositivos e não muda a
página de download. Ele requer macOS e executa `codesign` e verificação CMS via OpenSSL contra apenas
as raízes Apple do chaveiro de sistema, com conferência do emissor de perfis iOS.
Decodificar com `security cms -D` não comprova assinatura. A verificação recusa CMS
sem assinante, conteúdo adulterado, cadeia não confiável ou emissor desconhecido.
Confere também certificado autorizado pelo perfil, identidade/equipe, build de
dispositivo físico, lista de aparelhos não vazia, perfil Ad Hoc sem debug/Enterprise
e vencimento. Perfil vencido ou pacote sem assinatura interrompem a geração.

A saída contém apenas `manifest.plist` e `ios-release.json`. O manifesto usa o
`CFBundleVersion` real do aplicativo; o JSON inclui versão visível, build, bundle ID,
validade, URLs, tamanho e SHA-256, **sem a lista de UDIDs, perfil ou certificados**.
A validação não comprova instalação física nem compara bytes hospedados com o
arquivo local; ambas as verificações são necessárias antes da ativação.

**Privacidade da hospedagem:** o próprio IPA Ad Hoc contém `embedded.mobileprovision`
com os UDIDs autorizados. Não enviar o IPA a um release público do GitHub sem tratar
essa exposição. Definir acesso controlado compatível com a instalação OTA e só então
publicar o manifesto e o campo `ios` de `releases.json`. O script aceita URLs HTTPS
estáveis sem credenciais/query/fragmento, para não gravar tokens temporários em
metadados publicados. Uma hospedagem com URLs assinadas temporárias exige fluxo
servidor específico e não está implementada nesta etapa.

4. Conferir download, hash e instalação física em um iPhone cadastrado. Conforme a
   documentação Apple, habilitar **Modo de Desenvolvedor** para a instalação em
   aparelhos registrados. Preservar os controles de segurança do aparelho.
5. Depois da conferência, disponibilizar `itms-services` apontando ao manifesto HTTPS;
   ativar a opção iPhone na página apenas com metadata válida e perfil ainda vigente.
6. Registrar a data real de validade. Renovar perfil/assinatura e redistribuir antes
   de expirar; o aplicativo pode deixar de abrir com autorização vencida. Incluir
   um iPhone novo exige atualizar o perfil e exportar novo pacote.

[Instalação Apple em dispositivos registrados](https://developer.apple.com/documentation/xcode/distributing-your-app-to-registered-devices)
· [Perfis Ad Hoc](https://developer.apple.com/help/account/provisioning-profiles/create-an-ad-hoc-provisioning-profile/).

Testes isolados do empacotador (sem conta Apple, sem perfil real e sem publicação):

```sh
python3 -m unittest discover -s frontend/scripts -p 'test_package_adhoc.py' -v
```

### Notificações e homologação

Configurar o pacote Android correto no Firebase (o `.pilot` é outro app), APNs
ambiente/topic e capability **Push Notifications** no Xcode. Credenciais do servidor
ficam no Render. Só depois ligar as flags e testar entrega, toque, logout, troca de
usuário, permissão negada e expiração às 21h. Detalhes em
[Notificações](NOTIFICACOES.md#aplicativos-androidios--piloto-nativo).

Notificações não podem ser forçadas contra a permissão do sistema operacional.
Por solicitação de Lucas, os avisos nativos mostram o título e o texto autorizados
para o destinatário, como no webapp, limitados ao espaço do push. A prévia na tela
bloqueada depende dos ajustes do Android/iOS. O clique consulta a caixa usando a
sessão atual; um aviso já aceito pelo provedor pode aparecer após o logout e não
pode ser recolhido remotamente com garantia. A versão 1.0.2 deixa o som nativo a
cargo do sistema operacional, sem tocar novamente ao atualizar mensagens antigas
na abertura do app, e corrige o canal de som preservando as preferências existentes.

## Homologação antes de ampliar o uso

- Login com/sem Lembrar-me; encerrar/reabrir app; logout/troca de usuário; senha
  obrigatória; revogação e expiração 21h. Confirmar perfil de consulta sem escrita.
- Abrir estoque/grades/reposição, fotos, filtros e PDV em Samsung, iPhone e iPad.
- Ler QR de etiqueta real, código de barras, negar câmera, cancelar, digitar código,
  sair da tela enquanto scanner está aberto; confirmar que não duplica produtos.
- Compartilhar PDF com arquivo somente; cancelar; salvar; trocar usuário durante
  preparo; conferir que nenhum PDF anterior é reaproveitado para outra pessoa.
- Impressão: teste físico autorizado com um ticket e uma etiqueta, na fila correta,
  sem simular venda/pagamento para validar interface. Conferir idempotência.
- Rede lenta/ausente: indicar falha, não inventar estoque atualizado nem registrar
  venda como concluída sem confirmação. Voltar à rede e revalidar sessão/dados.
- Push após ativação: aparelho em primeiro/segundo plano, app encerrado, permissão
  recusada, toque em aviso e sessão expirada. Confirmar autorização do conteúdo.
- Registrar modelo, SO, versão/build, resultado e erro sem credenciais. A evidência
  automatizada da CI complementa, mas não substitui, essas conferências físicas.

## Manutenção

App e API passam a ter ciclos diferentes. Evoluções do backend devem preservar os
clientes instalados ou prever versão mínima/atualização antes de remover contratos.
As atualizações privadas também devem conservar o controle de versões e a assinatura;
não ativar atualização remota de JavaScript que altere a fronteira de confiança nativa.
Manter `main` protegida, PR `codex/`, validações habituais e builds nativos aprovados.
O Android privado já possui caminho de assinatura de release. A assinatura iOS
e sua ativação dependem da aprovação da conta Apple, dos UDIDs e da validação do
IPA em aparelho físico. Não publicar como disponível antes dessas etapas.


### Android 1.0.3 — câmera e PDV

A versão 1.0.3 (`versionCode=4`) usa a mesma assinatura da 1.0.2 e pode ser
instalada por cima dela. Inclui câmera/galeria nativas no produto e na edição
massiva, desconto por moeda, confirmação auditada para venda sem saldo e busca
paginada de clientes. Os controles de notificações/safe area foram preservados.
O APK vem do workflow com Firebase habilitado, passa por verificação de identidade,
integridade e assinatura local antes de publicar em `/download`. Sem chave privada
no CI ou no release. O frontend incorporado corresponde ao commit
`883e48704dd8881b3315bf7de09372da8458a8d4`; o commit de metadados registra seu hash.

Compilação, testes nativos e lint aprovados no CI; câmera/galeria ainda precisam
de conferência no aparelho real após instalar, especialmente HEIC no iPhone quando
houver distribuição Ad Hoc. Atualizar somente o site não substitui o APK instalado.

### Android 1.0.4 — catálogo para consulta offline

A versão 1.0.4 (`versionCode=5`) mantém a assinatura de release e pode ser instalada
sobre a 1.0.3 ou 1.0.2. O frontend incorporado corresponde ao commit
`65883bce1a6e785ef41929cf601ca1c4b34d1a51`; o manifesto de downloads registra o
tamanho e SHA-256 do APK assinado. Inclui o catálogo offline descrito acima, sem
ativar atualização OTA de código nem operações financeiras offline.

Para a conferência física: instalar, entrar online com **Lembrar-me**, aguardar
o painel de cache indicar uma cópia salva e testar a busca em modo avião. Reabrir
o app antes do vencimento da sessão também deve permitir a consulta. Conferir
miniaturas já baixadas, scanner e quantidades por local; reconectar e confirmar
a atualização da cópia. A validação em aparelho real permanece necessária.

A fixture reproduzível `node frontend/scripts/check-offline-worker.mjs` validou
IndexedDB real no Chromium com 50.000 produtos sintéticos: 30.466.773 bytes de
catálogo serializado, persistência/reabertura, busca, isolamento, limpeza e
preservação da cópia anterior em falha de quota. Essa medição não é consumo de
RAM, limite de armazenamento do Android nem benchmark de tempo em celulares.

### Android 1.0.5 — estado e reimpressão do ticket

A versão 1.0.5 (`versionCode=6`) usa a mesma assinatura e pode ser instalada
sobre as versões anteriores. O frontend incorporado corresponde ao commit
`49aa03eb9a444eec81b830d11a3dd3d6d604b14f`; o manifesto registra o tamanho e
SHA-256 do APK assinado. O workflow de release inclui a configuração Firebase
existente. Mantém o catálogo offline e as notificações da versão anterior.

O modal de ticket no PDV e nas vendas conserva **Outra cópia** visível, mas
desabilitada enquanto o trabalho está na fila. Consulta automaticamente o estado
quando visível/conectado e retoma a consulta ao voltar ao app; isso não dispara
outra impressão. Perda da resposta de uma solicitação de cópia permite retomada
explícita da mesma chave, com aviso antes de prosseguir. A confirmação habitual
continua obrigatória para uma nova cópia. Consulte `VENDAS_PDV.md`.

Testes de interface, tipagem, build, sync/check mobile, compilação e lint Android
foram aprovados. A identidade do APK, configuração FCM, integridade e assinatura
v2/v3 foram conferidas antes da publicação. Nenhuma impressão operacional foi
acionada para validar a interface. O aceite TCP não comprova a saída física do
papel; confirmar no aparelho após instalar. Atualizar o site não substitui o APK.


### Android 1.0.6 — precisão do PDV e consulta local

A versão 1.0.6 (`versionCode=7`) mantém package ID e certificado da 1.0.5,
portanto permite atualizar por cima, sem desinstalar. Bundle de origem
`a0225d7a1854c8008b9f2f74e42e696704f93f49`, com FCM habilitado pela CI existente.
Corrige fechamento MaquinaThais com várias unidades, soma decimal dos pagamentos
e prévia de busca iniciada ao digitar. PDV/Estoque mostram a observação de saldo
salvo por local e sua data enquanto aguardam confirmação online.

APK verificado em v2/v3, versão/package ID conferidos, sem debuggable, mesmo
certificado público `b5231c3bd0b24d5305a71f293127f5da6c1e414d12b44ec4032e65dfa6ea8507`.
Tamanho: 45.956.602 bytes. SHA-256:
`7ad85f09bc364a4d020771a855fe9c4ab2c038cd4aa45bc3919892b57439222a`.
Android unit tests/lint/build e compilação iOS de simulador passaram. O teste
físico de instalação/uso na rede da loja continua dependente dos aparelhos.
A implantação web não atualiza automaticamente o APK incorporado.

### Android 1.0.7 — atendimentos, pedidos e orçamentos

O binário 1.0.7 (`versionCode=8`) inclui o editor compartilhado de pedidos/PDV,
até 12 atendimentos independentes e recuperação de rascunhos na mesma sessão.
Salvar orçamento não recebe pagamentos nem reserva estoque. O PDF pode ser
compartilhado pelo fluxo nativo existente. A confirmação comum da venda passa
a ter chave própria para recuperar uma resposta perdida sem duplicar a operação.

A nova interface depende da atualização do APK, pois o frontend é incorporado
ao aplicativo. Instalar por cima preserva package ID e certificado; não exige
recriar a conta nem mudar as credenciais do Firebase. A validade da sessão,
consulta offline e necessidade de internet para gravar operações continuam.

Bundle de origem `bb8656b6bf34cef9a50efd23d38a764d0a1695a1`, com FCM.
APK: 45.956.154 bytes; SHA-256
`f2b626400e20e9016c2156f97841d7120bcd5f8d3288bf2b918d947cf43b66f4`.
Assinatura v2/v3 e certificado mantidos; versão/package ID, ausência de debuggable
e recursos Firebase conferidos. Testes/lint/build Android e compilação iOS de
simulador passaram. Não foi realizada instalação física em aparelho da loja.


### Android 1.0.8 — abas compactas e recuperação do câmbio

O binário 1.0.8 (`versionCode=9`) inclui o botão **+** de atendimento, fechamento
individual dentro das abas e seletor de venda/pedido/orçamento no cabeçalho do
carrinho. O novo pagamento recupera a cotação atual quando o campo fica vazio ou
fora da faixa de negociação de 20%, ao sair dele ou calcular/adicionar o pagamento.
Pagamentos registrados e pedidos em recuperação permanecem preservados.
A interface é incorporada ao APK: instalar por cima da versão anterior é necessário
para receber esses ajustes no Android. O site recebe os ajustes pelo deploy.

Origem `ef7e6a26745684150302df56963903f2553d35c5`, FCM presente, mesmo certificado
e assinatura v2/v3 verificada. APK: 45956154 bytes; SHA-256:
`2f6db2f35f04dfbb1087cc6063041f8c9da18f2bf915cf567938bfb98bc5f30d`. Testes/lint/build Android e build iOS de simulador
aprovados. Instalação física da 1.0.8 na loja ainda depende do aparelho.

### Mobile 1.0.9 — fotos, grades e movimentações

Android e projeto iOS passam para versão 1.0.9, build 10. A interface incorporada
inclui o estúdio de fotos com instruções para geração, reaproveitamento de uma
imagem entre produtos compatíveis, definição de foto principal e preservação das
originais. Inclui também a ação **Editar**, movimentações individuais/em lote no
mesmo modal e a gestão de grades em **Mais ações** do estoque.

`mobile:check` confere a versão e o número de build do frontend incorporado contra
Android e todas as configurações iOS, evitando publicar pacotes com versões
divergentes. O Android deve ser gerado com Firebase habilitado e assinado com o
certificado existente para atualizar o aplicativo instalado sem desinstalá-lo.
O cache de consultas e as permissões de notificação existentes são preservados.

Em 04/12/2026, Lucas confirmou que a assinatura Apple ainda não foi concluída.
O projeto iOS acompanha as mesmas alterações, mas a compilação de simulador não
é instalador para iPhone. `/download` mantém iOS como `pending_enrollment` até
existirem assinatura, aparelhos cadastrados e pacote Ad Hoc validado.

Origem do APK `c4576ae447ba8847827cca08f93faae18433e20c`, validada no PR #153;
compilação com FCM na execução `47315910399`. APK: 45.985.579 bytes; SHA-256:
`5d61603dc4c7df686a95e7f5a82e6924927248235b70dbb703ff98fdbeb24436`.
Assinatura v2/v3, certificado estável, package ID, versão/build, ausência de debug,
recursos Firebase e chamadas ativas de push conferidos no arquivo final.
Testes/lint/build Android e compilação iOS de simulador passaram, assim como os
checks backend/frontend/print-agent/python-security do PR. A versão/build do
`.app` de simulador também foi conferida. Não houve instalação física em aparelho
da loja nem teste de entrega de push em dispositivo nesta atualização.

Release: https://github.com/ferreiraluc/erp-eleven/releases/tag/android-v1.0.9.
Instalar o APK por cima da versão anterior, sem desinstalar. A página `/download`
passa a apontar para esse arquivo com seu tamanho e checksum; o histórico de
releases anteriores permanece disponível.


### Mobile 1.0.10 — fotos por cor e detalhes reutilizáveis

Android e projeto iOS usam versão 1.0.10, build 11. O editor do cadastro permite
pedir cores adicionais, gerar uma foto por cor e escolher a geração como principal.
A original e até quatro fotos de detalhes ficam salvas com o produto. Os detalhes
podem ser capturados pela câmera ou escolhidos na galeria e abertos ampliados.
A API continua exigindo conexão e confirmação de custo; não há geração offline.
O APK incorpora essa interface, portanto a atualização do app é necessária.
A instalação iOS segue pendente da assinatura Apple e dos perfis Ad Hoc.

Origem do APK: `918e94a58457023721d0e133409a91ecc42aaa87`, revisão do PR #155.
Compilação com FCM: `47331610841`. Arquivo: 45,985,579 bytes; SHA-256:
`478385d67a476e7feabad2e5a1e5621d9b9d11d19318279bdebf2503d169d37d`.
Assinatura v2/v3 com o certificado existente, package ID, versão/build, ausência de
debug e handlers de push ativos conferidos. O simulador iOS também foi validado
como 1.0.10 (11). Testes visuais usaram imagens sintéticas sem cobrança; não houve
homologação de câmera ou entrega de push em aparelho físico nesta atualização.
Release: https://github.com/ferreiraluc/erp-eleven/releases/tag/android-v1.0.10.


### Mobile 1.0.11 — gerenciador de fotos dos produtos

Android e projeto iOS passam para 1.0.11, build 12. Em Gerar fotos, o gerenciador
permite ver/excluir/adicionar fotos, trocar a principal, editar a imagem e escolher
as referências da IA por produto. Câmera e galeria têm ações distintas, inclusive
nos detalhes. Uma foto ou a galeria podem ser copiadas para outros selecionados,
com prévia e confirmação. A gravação exige conexão; os recibos protegem contra
repetição após resposta perdida. A interface incorporada exige atualizar o APK.
A instalação iOS continua dependendo da assinatura Apple e dos perfis Ad Hoc.

Origem do APK: `e6cf5ccc501f15562691a70aa1bab2f0befaafbf`, PR #156. Compilação
com FCM: `47651058626`. Arquivo: 45,993,668 bytes; SHA-256:
`6b5815ffc0a9211aed95e8c57430b8ebb03bb9f4489aab6eec7e61e2ed85fcf7`.
Assinaturas v2/v3, certificado existente, package ID, versão/build, ausência de debug
e handlers de push ativos conferidos. Simulador iOS validado como 1.0.11 (12).
Testes visuais com fotos sintéticas em celular, iPad e desktop. Câmera/push físicos
não foram homologados novamente nesta versão. Auditoria npm zerada após patches
pontuais de vue-i18n/Intlify 11.4.25 e minimatch 11.0.10, sem ampliar exceções.
Release: https://github.com/ferreiraluc/erp-eleven/releases/tag/android-v1.0.11.

### Fotos em lote e compartilhamento (1.0.12, build 13)

Editar Fotos abre o gerenciador pela seleção do estoque. Inclui exclusão de fotos
idênticas em vários produtos, reaproveitamento das referências do produto anterior,
cor de destino explícita e compartilhamento de múltiplas fotos. A ponte de Share e
FileProvider existentes são reutilizadas, sem permissões adicionais. Imagens usam
os mesmos limites e limpeza do cache privado; o lote é limitado a 50 fotos/40 MiB.
No web, baixar várias gera ZIP; no app, salvar/compartilhar usa o menu nativo com os
arquivos individuais. Esta atualização exige novo APK, pois a interface é incorporada.
Ver [operações e limites](ESTUDIO_PRODUTOS.md#edição-em-lote-outras-cores-e-compartilhamento--07122026).

Pacote Android 1.0.12 preparado a partir de `8c06443e7b5c`, workflow FCM
`47930337409`, com manifesto `com.elevenparispy.erp`, build 13 e assinatura v2/v3
conferidos. SHA-256 do APK: `2b1f250443b51d201241a66d45de8012c5470a982b4e7756c9d2e291e586fa6e`.
Mantém o certificado dos APKs anteriores. As verificações Android e iOS simulador
passaram; compartilhamento WhatsApp em aparelho físico continua a conferir pelo usuário.

### Reposição agrupada e cor baseada nas fotos próprias (1.0.13, build 14)

A reposição mostra cabeçalhos por marca/modelo e conserva seleção entre páginas.
O editor envia separadamente as fotos reais do próprio item para orientar a
tonalidade da cor cadastrada, mantendo a referência de outro produto para modelo
e detalhes. A correção da fila ocorre no backend; a interface incorporada e o
envio das referências de cor pelo editor exigem atualizar o APK.

Pacote assinado a partir de `3f5e6a2ffcc2`, workflow com FCM `47941680456`.
Manifesto, build 14, ausência de debug, handlers de push, certificado existente e
assinaturas v2/v3 conferidos. APK: 46,001,852 bytes; SHA-256:
`4f60ae7c59e1e4b2e8e2b8db765f966562db1120822d64f206d2ae0b6385d02e`. Android e iOS simulador compilaram.
Testes e revisão visual usam referências sintéticas; não houve geração paga nem
impressão física. Fidelidade da IA exige conferência na revisão existente.

### Fotos compartilhadas na seleção do estoque (1.0.14, build 15)

**Editar Fotos** abre sobre a lista. Com múltiplos produtos, **Todos** é a opção
inicial e a primeira foto adicionada vira principal ao salvar. A tela também
permite preservar as principais atuais e editar por produto ou por cor.
Instale o APK sobre o anterior para receber a nova interface incorporada.

Build com notificações do workflow `49139742050`, revisão `418726b2a0c0`.
Verificados o conteúdo do pacote, a versão, a configuração de push, a ausência de
debug e as assinaturas v2/v3 com o certificado anterior. O APK tem 46.005.952 bytes
e SHA-256 `2050edde6de17dd77d81ad7ee5d38db36a2155cb35f079f74cd39c7997d14edb`.
O iOS compilou para simulador. Os testes locais de layout usaram navegador e
imagens sintéticas, sem instalação em aparelhos físicos.

### Continuidade do PDV e cadastro rápido (1.0.15, build 16)

Instale sobre a versão anterior. A sessão em uso mantém a consulta de estoque e o
rascunho do carrinho durante uma queda. A aba de produtos usa o índice local e
o PDV exige reconexão e conferência para concluir. O cadastro rápido aceita
mensagens coladas do WhatsApp e permite desfazer antes de salvar. Os filtros
móveis receberam ajustes de toque, alinhamento e contraste.

Build com notificações do workflow `50209797803`, revisão `ae23ff22b40d`.
Manifesto, configuração FCM, ausência de debug e assinatura v2/v3 com o
certificado anterior verificados. O APK tem 46.046.592 bytes e SHA-256
`f9b0a0b3a732a77bfdeb0bcd20683f6758f17d1bd222e7efa97d227cb0bbf5be`.
O iOS compilou para simulador. Não houve instalação física nem distribuição iOS.
