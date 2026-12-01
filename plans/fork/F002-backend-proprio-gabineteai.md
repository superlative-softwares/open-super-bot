# Plano F002: Backend próprio na VM gabineteai

> **Estado**: IN PROGRESS. O desenvolvedor tomou as decisões D1 a D6 em 2026-12-01. Etapa 1 feita em
> 2026-12-01. Próxima: etapa 2.
> **Planejado em**: commit `d1ffcab50` (`main`, 2026-12-01), escrito em 2026-12-01.
> **Plano do fork**: não entra no índice `plans/README.md` do upstream. Índice: [README.md](README.md).

## Pedido

- Um backend remoto **do desenvolvedor**, não o da OpenBot (`api.openbot.run`, `signal.openbot.run`).
- O backend e o servidor dos agentes rodam na VM `gabineteai` (alias SSH do desenvolvedor).
- Usar o mesmo servidor **pelo navegador** e pelo **app desktop** apontado para ele.

## Resumo

- Não é preciso escrever um backend novo. As três peças já estão no repositório: o serviço de contas
  (`apps/auth-api`), o Signal (`remote/api`) e o TURN (coturn em `remote/`). O guia é
  [docs/self-hosting.md](../../docs/self-hosting.md). As chaves são nossas, e as contas ficam
  separadas das contas do `openbot.run`.
- O serviço de contas é um Cloudflare Worker. Na VM, ele roda no **workerd** (o runtime de Workers da
  Cloudflare, Apache 2.0), que o `@cloudflare/vite-plugin` já usa no `vite preview`. D1 vira um
  arquivo SQLite local e R2 vira uma pasta local.
- Um nome só: `<vm>`, o nome interno que a VM já tem no DNS e no certificado autoassinado. O nome
  real fica fora do repositório.
- O **nginx** da VM recebe o HTTPS na porta 443 e separa por caminho: os caminhos do Signal vão para
  o Signal, e o resto vai para o workerd. O TURN não passa pelo nginx.
- O **cliente web** não precisa de build nova: o serviço de contas já serve `/app`
  (`apps/auth-api/src/routes/app.tsx`) na própria origem.
- O **app desktop** aponta para o serviço com `OPENBOT_AUTH_API_URL` e `OPENBOT_REMOTE_SIGNAL_URL`.
- O **host** é a build do fork, feita na VM.

```
navegador ──── https://<vm>/app ───────────┐
                                           │
app desktop ── OPENBOT_AUTH_API_URL ───────┤
                                         nginx (TLS, certificado autoassinado)
                                           ├── <vm>:443 /v1/signal e outros → Signal   127.0.0.1:8081
                                           └── <vm>:443 o resto             → workerd  127.0.0.1:3100

coturn   3478, 5349, UDP 16384-65535   direto, sem nginx
host OpenBot (agentes)                 conecta ao Signal como cliente; não publica porta
```

Os chats e os arquivos não passam pelo backend: vão do cliente ao host por WebRTC, direto na rede ou
pelo TURN.

## O que existe hoje

### A VM (conferido por SSH em 2026-12-01, só leitura)

- Ubuntu 24.04.4, x86_64, systemd, 4 CPUs, 15 GiB de RAM.
- Disco: `/var/lib` com 30 GB e 13 GB livres (Docker e `/var/lib/openbot` ficam aí); `/` com 2,9 GB
  livres; `/home` com 2,3 GB livres.
- Docker 29.4.3, Compose v5.1.3, armazenamento containerd. O usuário do desenvolvedor está nos
  grupos `docker` e `sudo`. O sudo pede senha: o agente não digita a senha, o desenvolvedor roda.
- Rede: só um IP da rede interna, sem IP público e sem Tailscale. A saída para a internet funciona
  (GitHub, npm, Cloudflare), sem proxy. O SSH do Mac do desenvolvedor chega na VM.
- Portas em uso: nginx na 80, 443 e 8080 (os sites apontam para serviços parados e respondem 502),
  postfix na 25, agente Zabbix na 10050, PostgreSQL 16 só local e sem clientes.
- Teste de portas do Mac até a VM (2026-12-01): um socket temporário na 8443 aceitou a conexão do
  Mac. As portas TCP 3478, 5349 e 9999, sem nada ouvindo, responderam "connection refused", e não
  timeout. UDP não foi testado.
- Mas a rede filtra o **TLS na 8443** (teste com o nginx da etapa 1, 2026-12-01): a conexão TCP abre e
  HTTP puro recebe a resposta do nginx (400), mas o handshake TLS nunca termina. Na própria VM, o TLS
  na 8443 funciona. Do Mac, o TLS funciona na 443 e na 8080. Abrir só a conexão TCP não prova que uma
  porta passa: testar com o protocolo real.
- Certificado do nginx (`/etc/nginx/ssl/hermes/`): autoassinado, RSA 2048, `CA:TRUE`, SAN com o
  nome e o IP da VM, válido até 2028-11-02, **sem `extendedKeyUsage`**. O macOS o recusa como
  certificado TLS mesmo quando confiável: `security verify-cert -p ssl` responde "Invalid Extended
  Key Usage for policy" (2026-12-01). Um autoassinado com `extendedKeyUsage=serverAuth` e
  `CA:FALSE` passa no mesmo teste.
- Sites ativos do nginx: `hermes-ssl` (`default_server` da 443, `server_name _`),
  `hermes-studio-hostname-443` (um subdomínio `studio.`), `backstage-ip-8080` (8080) e
  `pr-agent-webhook` (`default_server` da 80). Todos apontam para serviços parados.
- Limpo em 2026-12-01: o Backstage foi parado e desligado no boot; os contêineres `cindy` e
  `pr-agent-gitlab-webhook`, as imagens e o cache de build foram apagados. Ficou o volume
  `cindy_cindy-config` (895 MB). `/var/lib/hermes` (6,8 GB) e `/var/lib/backstage` (3,5 GB) ainda
  estão no disco.

### No código

- O app empacotado usa `https://api.openbot.run` quando `OPENBOT_AUTH_API_URL` não existe
  (`src/main/account-service-access.ts:47-48`).
- `OPENBOT_REMOTE_SIGNAL_URL` entra na CSP (`src/main/session-configuration.ts:33`,
  `src/main/content-security-policy.ts`). Precisa ser `wss:`, sem credenciais, e só vale junto com
  `OPENBOT_AUTH_API_URL`. A CSP usa `url.origin`, que tem a porta (`content-security-policy.ts:38`).
- O app usa duas pilhas de TLS: o `ws` do Node no processo principal, por exemplo na conexão do host
  ao Signal (`src/main/signal-ingress.ts:605`), e o `net.fetch` do Chromium
  (`src/main/account-service-access.ts:32`).
- Rotas públicas do Signal (`remote/api/src/app.ts:184-483`, caminhos em
  `packages/contracts/src/signal-protocol/`): `/v1/signal` (WebSocket), `/health/live`,
  `/health/ready`, `/health/turn`, `/internal/auth-events`, `/v1/webhooks/:routeId`,
  `/v1/slack/events`, `/v1/github/events`, `/v1/watch/request`, `/v1/discord/api`,
  `/v1/telegram/updates/:botId`, `/v1/telegram/files/:token`, `/v1/telegram/uploads/:token`. Os
  caminhos `/v2/remote/*` em `remote/api/src/index.ts` são chamadas do Signal ao serviço de contas,
  não rotas do Signal.
- O serviço de contas também tem `/health/live` e `/health/ready` (`apps/auth-api/src/routes/health/`).
  Nenhum outro caminho do Signal existe no serviço de contas: em `/v1/github/` ele só tem
  `installation-tokens` e `public-repositories`.
- O host mede a latência do Signal em `<origem do Signal>/health/ready`
  (`src/main/host-signal-home.ts:65`) e só confere se a resposta é 2xx.
- O Worker tem dois crons (`apps/auth-api/wrangler.jsonc`, `apps/auth-api/src/server/worker-handler.ts:127`):
  `*/1` verifica a entrada do Signal; `*/5` faz a limpeza diária, entrega os eventos de login ao
  Signal (`deliverRemoteAuthEvents`), limpa os sites e roda tarefas de servidores hospedados,
  créditos, vendas e atividade de conta.
- O Worker usa D1, R2, `ratelimits`, `send_email` e `services` (`MEDIA_GATEWAY` e outros Workers
  privados da nightly-labs, que não existem aqui).
- `remote/compose.yaml` exige o serviço `acme` (Let's Encrypt com token de DNS da Cloudflare), e o
  Signal espera por ele (`remote/compose.yaml:4-19`, `:31-33`).
- O Signal aceita a chave pública dos tickets no ambiente (`REMOTE_TICKET_PUBLIC_JWKS`), sem buscar a
  URL (`remote/api/src/config.ts:134`). Ele chama o serviço de contas em `REMOTE_CONTROL_PLANE_URL`
  (`remote/api/src/index.ts:90`).
- `bun run dist:linux` faz o AppImage (`package.json:595`). `docker/Dockerfile` copia
  `OpenBot.AppImage` do contexto da build (`docker/Dockerfile:7`). O Docker aceita
  `OPENBOT_AUTH_API_URL` e `OPENBOT_REMOTE_SIGNAL_URL` ([docs/docker.md](../../docs/docker.md)).

## Decisões do desenvolvedor

Todas tomadas em 2026-12-01.

- **D1. Serviço de contas na VM, no workerd, atrás do nginx.** Tudo fica na rede interna. Não é um
  modo de produção com suporte: nós mantemos o pacote, as migrações, os crons e o backup.
- **D2. Um certificado autoassinado.** O atual não serve no macOS (ver "A VM"). O OpenBot usa um
  certificado próprio em `/etc/nginx/ssl/openbot/`: autoassinado, `CA:FALSE`,
  `extendedKeyUsage=serverAuth`, **sem `keyUsage`**, SAN com o nome e o IP, 800 dias. O certificado
  do Hermes não muda. Teste no Mac (2026-12-01), com o Electron 45.3.0 do repositório:
  - com `keyUsage=digitalSignature,keyEncipherment`, o macOS e o `net.fetch` (Chromium) aceitam, mas
    o `https` do Node no Electron recusa (`UNABLE_TO_VERIFY_LEAF_SIGNATURE`), também com
    `NODE_EXTRA_CA_CERTS`: o OpenSSL não reconhece como autoassinado um certificado cujo `keyUsage`
    não tem `keyCertSign`;
  - sem `keyUsage`, o macOS e o Node do Electron com `NODE_EXTRA_CA_CERTS` aceitam;
  - uma CA local com `nameConstraints` e um certificado de servidor: o macOS aceita, o Node do
    Electron recusa.
  - O Node do Electron lê `NODE_EXTRA_CA_CERTS`.
  O primeiro certificado (2026-12-01, com `keyUsage`) foi trocado. O atual foi criado em 2026-12-01:
  SHA-256 começa com `68:84:EF:ED`, vence em 2029-02-08. Para ler o fingerprint no Mac,
  usar `openssl x509 -outform DER | shasum -a 256`: no OpenSSL 4.1, `-fingerprint` junto com `-ext`
  imprime um valor errado.
  Cada computador e cada processo que chama `<vm>` precisa confiar nele:
  - o Mac: Keychain, "Sempre confiar" (navegador e `net.fetch` do desktop);
  - o processo principal do desktop: `NODE_EXTRA_CA_CERTS` no lançador de D4;
  - o host no contêiner: `NODE_EXTRA_CA_CERTS` para o `ws` do Node, e o banco NSS do usuário do
    contêiner para o Chromium (no Linux, o Chromium não lê `/etc/ssl/certs`).
  - Entre os serviços da VM, usar `http://127.0.0.1` sempre que possível, sem TLS (etapas 2 e 3).
- **D3. Um nome só, o nome interno da VM, e só a porta 443.** O desenvolvedor escolheu a 443
  separada por caminho em 2026-12-01, porque a rede filtra o TLS na 8443 (ver "A VM").
  - O nginx manda ao Signal `/v1/signal`, `/v1/slack/events`, `/v1/github/events`,
    `/v1/watch/request`, `/v1/discord/api`, `/health/turn`, `/v1/webhooks` e `/v1/telegram/`, e todo
    o resto ao Worker, também `/health/live` e `/health/ready`.
  - O host monta os caminhos do Signal a partir da origem da URL do Signal: `/v1/discord/api`
    (`src/main/signal-ingress.ts:1035`), `/v1/webhooks` (`src/main/webhook-relay.ts:75`), os arquivos
    do Telegram (`src/main/telegram-files.ts:24`) e `/health/ready` (`src/main/host-signal-home.ts:65`).
    A medida de latência do host recebe o `/health/ready` do Worker, que também responde 2xx.
  - O custo: depois de cada merge do upstream, conferir se o Signal tem rotas novas
    (`remote/api/src/app.ts`, `packages/contracts/src/signal-protocol/`).
  - URLs:
    - serviço de contas: `https://<vm>`;
    - Signal: `wss://<vm>/v1/signal`;
    - TURN: `<vm>`, portas 3478 e 5349.
- **D4. Um lançador** (script ou atalho) abre o app desktop com `OPENBOT_AUTH_API_URL`,
  `OPENBOT_REMOTE_SIGNAL_URL` e `NODE_EXTRA_CA_CERTS`. Não muda código nem a CSP.
- **D5. O host é a build Linux do fork, feita na VM.** Não há o passo com a imagem do upstream.
- **D6. Login com código fixo, sem SMTP.**
  - O serviço já tem o login dos revisores das lojas: os segredos `STORE_REVIEW_EMAIL` (o email do
    desenvolvedor) e `STORE_REVIEW_CODE` (o código escolhido) fazem esse email sempre aceitar esse
    código, e nenhum email é enviado (`apps/auth-api/src/server/auth-service.ts:201`, `:220`,
    `:980-989`).
  - O código tem 8 caracteres de `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, digitado como `XXXX-XXXX`
    (`normalizeOneTimeCode` em `packages/contracts/src/validation.ts:88`). Cada pedido de código
    aceita 5 tentativas. Escolher o código com um gerador aleatório, não à mão.
  - O serviço só aceita logins quando há um envio de email (`auth-service.ts:124`). Então
    `EMAIL_DELIVERY_WEBHOOK_URL` aponta para um caminho de `https://<vm>` em que o nginx responde
    403. Para um outro email, o envio falha com `email_delivery_webhook_failed`
    (`apps/auth-api/src/server/email-delivery.ts:95`), o pedido fica `failed` e o serviço responde
    "OpenBot could not send the sign-in code." (`auth-service.ts:243-244`). O URL precisa ser
    `https:` (`email-delivery.ts:79`).
  - Se o workerd não confiar no certificado autoassinado, o envio falha antes do 403, com
    `email_delivery_unknown`. Então o outro email vê "não foi possível confirmar o envio" e espera.
    Ele também não entra, porque não recebe nenhum código.
  - Com SMTP configurado, o serviço não usa o webhook (`email-delivery.ts:71-74`): não definir
    `EMAIL_SMTP_*`.
  - As sessões não expiram (`apps/auth-api/src/server/session-policy.ts`): o código é digitado uma
    vez em cada computador e navegador.
  - Nunca usar `AUTH_EXPOSE_DEVELOPMENT_CODE=true`: ele devolve o código na resposta, para qualquer
    email.
  - Camada extra opcional: o nginx aceita só os IPs do desenvolvedor, ou pede basic auth, em `/app` e
    `/api/browser/*`. Nesses caminhos o navegador usa cookie, não o cabeçalho `Authorization`. Não pôr
    basic auth nos outros caminhos: o desktop e o host enviam `Authorization: Bearer <token>`
    (`src/main/central-auth-manager.ts:379`), que o basic auth também usa.

## Etapa 0: autorização e preparação

- Confirmar com quem administra a VM que ela pode rodar este projeto pessoal e usar na rede interna
  as portas do TURN (3478 TCP/UDP, 5349 TCP, UDP 16384-65535). A rede pode filtrar o protocolo, e não
  só a porta (ver o TLS na 8443 em "A VM"): testar o TURN com o protocolo real na etapa 3.
- Decidir o que fazer com os sites mortos do nginx (80, 443, 8080), com `/var/lib/hermes`, com
  `/var/lib/backstage` e com o volume `cindy_cindy-config`. Apagar só com a confirmação do
  desenvolvedor. O site da 443 dá lugar ao serviço de contas.
- Antes de cada etapa: `git fetch upstream` e `git merge upstream/main`, e usar a mesma versão do
  código no backend, no host e no desktop.
- Configuração e segredos do backend ficam **na VM**, fora do repositório. Não editar o topo do
  `apps/auth-api/wrangler.jsonc` no repositório: o merge do upstream conflitaria. Não criar outro
  arquivo de ambiente no repositório (`AGENTS.md`, "Account service environment settings").

## Etapa 1: certificado e nginx

- Um script na VM (`~/openbot-f002/install-nginx.sh`, fora do repositório), que o desenvolvedor roda
  com `sudo`, cria o certificado de D2 se ele não existe, instala o site `openbot` do nginx, roda
  `nginx -t` (e desliga o site se o teste falha) e recarrega o nginx. Os sites antigos não mudam.
- Marcar o certificado como confiável no Mac:
  `security add-trusted-cert -r trustRoot -p ssl -k ~/Library/Keychains/login.keychain-db <crt>`.
  Não usar `-s <nome>`: com ele, o macOS aceita (`security verify-cert`), mas o Chromium do Electron
  recusa com `ERR_CERT_AUTHORITY_INVALID` (teste no navegador embutido do app Claude, 2026-12-01).
  Provável causa: o verificador do Chromium no macOS ignora uma confiança limitada a um nome
  (`kSecTrustSettingsPolicyString`); não li o código do Chromium para confirmar. Sem `-s`, o risco
  continua pequeno: o certificado é `CA:FALSE` e só tem o nome e o IP da VM.
- Guardar uma cópia do certificado para `NODE_EXTRA_CA_CERTS` (etapa 5).
- No nginx, o site `openbot`, só na 443, com `server_name <vm>`: ele recebe o nome da VM, e o
  `hermes-ssl` continua `default_server`.
  - Uma `location` com expressão regular para os caminhos do Signal de D3 → `127.0.0.1:8081`, com
    WebSocket e `proxy_read_timeout 1h`. Os ajustes `worker_rlimit_nofile` e `reuseport` de
    [remote/README.md](../../remote/README.md#production-requirements) são para milhares de
    conexões; para um usuário, os 768 do nginx bastam;
  - `location /` → `127.0.0.1:3100`;
  - `CF-Connecting-IP` e `X-Forwarded-For` com `$remote_addr`: o serviço de contas lê o IP do
    cliente em `CF-Connecting-IP` e, sem ele, usa `127.0.0.1`
    (`apps/auth-api/src/server/source-ip.ts:2`); o Signal lê `X-Forwarded-For`;
  - uma `location` exata para o caminho do webhook de email de D6, que responde 403 e não repassa ao
    workerd. Escolher um caminho que o Worker não usa (não `/v1/`, `/v2/`, `/api/`, `/app`,
    `/health/`, `/.well-known/`);
  - se o desenvolvedor quiser a camada extra de D6: lista de IPs ou basic auth só em `/app` e
    `/api/browser/*`.
- A separação por caminho foi testada na VM, sem `sudo`, com uma cópia do site em portas altas e
  dois servidores falsos (2026-12-01): cada caminho do Signal chegou ao Signal; `/v1/signalx`,
  `/v1/github/installation-tokens`, `/health/ready`, `/health/live`, `/v2/remote/host-wake` e `/app`
  chegaram ao Worker; `/openbot-email-blocked` respondeu 403.
- Do Mac, pelo nginx instalado, com dois servidores falsos nas portas 8081 e 3100 e o `curl` com
  `CURL_SSL_BACKEND=secure-transport` (usa o Keychain) (2026-12-01): `/`, `/app`, `/health/ready` e
  `/v1/github/installation-tokens` chegaram ao Worker; `/v1/signal`, `/v1/webhooks/abc`,
  `/v1/telegram/files/x`, `/health/turn` e `/v1/github/events` chegaram ao Signal; o 403 funcionou.
  O `curl` padrão da Apple usa o LibreSSL, que não lê o Keychain.
- Pronto quando o navegador do Mac abre `https://<vm>` sem aviso de certificado (os serviços ainda
  podem responder 502).
- **Feito em 2026-12-01.** Com o certificado atual confiável no Keychain (só ele, sem `-s`), um
  Electron 45.3.0 novo recebeu 502 do nginx em `https://<vm>/health/live` pelo `net.fetch` e pelo
  `https` do Node com `NODE_EXTRA_CA_CERTS`. A 8443 não está mais aberta. Os sites antigos do nginx
  continuam como estavam. Não testei o Safari nem o Chrome do desenvolvedor.

## Etapa 2: serviço de contas no workerd

- Gerar o par de chaves dos tickets e os segredos (passo 1 de `docs/self-hosting.md`).
- Fazer a build (`vite build` em `apps/auth-api`) com a configuração da VM:
  - rota para `<vm>`; `HOSTED_SERVERS_ENABLED=false`; `REMOTE_TICKET_KEY_ID`;
  - `REMOTE_SIGNAL_URL=wss://<vm>/v1/signal`;
  - `REMOTE_AUTH_WEBHOOK_URL=http://127.0.0.1:8081/internal/auth-events`, direto ao Signal, sem TLS;
  - os segredos `STORE_REVIEW_EMAIL` e `STORE_REVIEW_CODE`, e
    `EMAIL_DELIVERY_WEBHOOK_URL=https://<vm>/<caminho do 403>` (D6), sem `EMAIL_SMTP_*`.
- Rodar como serviço do systemd em `127.0.0.1:3100`, com o estado de D1 e R2 em uma pasta fixa
  (por exemplo `/var/lib/openbot-account/`), e aplicar as migrações D1 nesse estado antes de subir.
- Disparar os dois crons com um timer do systemd, se o workerd local não os disparar.
- Conferir que nenhum cron envia dados para fora (vendas, atividade de conta, analytics): regra
  "No telemetry" do fork.
- Pronto quando `https://<vm>/health/live` e `https://<vm>/.well-known/jwks.json` respondem 200, o
  login do desenvolvedor funciona (D6), um outro email recebe erro e não cria conta, e os dados
  continuam depois de reiniciar o serviço.

## Etapa 3: Signal e TURN

- Um arquivo compose da VM, fora do repositório, a partir de `remote/compose.yaml`, sem o serviço
  `acme` (D2):
  - Signal com `network_mode: host`, `REMOTE_SIGNAL_HOST=127.0.0.1`, `REMOTE_SIGNAL_PORT=8081`,
    `REMOTE_TLS_DISABLED=true`, `REMOTE_TRUST_PROXY=true`;
  - `REMOTE_HEALTH_HOST=127.0.0.1` e `REMOTE_HEALTH_PORT=9642`: a porta de health padrão é 8080
    (`remote/api/src/config.ts:142`), que o nginx da VM usa;
  - `REMOTE_TICKET_PUBLIC_JWKS` com a chave pública da etapa 2, no lugar de `REMOTE_TICKET_JWKS_URL`;
  - `REMOTE_CONTROL_PLANE_URL=http://127.0.0.1:3100`: com `network_mode: host`, o `127.0.0.1` do
    contêiner é o da VM;
  - `TURN_DOMAIN=<vm>`; o coturn usa o certificado autoassinado na porta 5349;
  - Slack, GitHub, Discord e Telegram ficam vazios.
- Pronto quando `https://<vm>/health/turn` responde pelo nginx (o caminho vai ao Signal),
  `http://127.0.0.1:8081/health/ready` responde 200 na VM (`remote/api/src/app.ts:185`), o webhook
  de eventos de login chega do workerd ao Signal, e uma alocação TURN funciona do Mac em 3478 (UDP e
  TCP) e em 5349 (TLS).

## Etapa 4: host OpenBot na VM, com a build do fork

- Clonar o fork em `/var/lib` (por exemplo `/var/lib/openbot-build/`), não em `/home`: `/home` tem
  2,3 GB livres, e só o `node_modules` tem 3,4 GB no Mac.
- `bun install --frozen-lockfile` e `bun run dist:linux`. Copiar o AppImage para
  `docker/OpenBot.AppImage` e rodar `docker build -f docker/Dockerfile docker`.
- Rodar o contêiner com `OPENBOT_AUTH_API_URL=https://<vm>`,
  `OPENBOT_REMOTE_SIGNAL_URL=wss://<vm>/v1/signal`, `NODE_EXTRA_CA_CERTS` com o certificado, o
  certificado no banco NSS do usuário do contêiner (D2), volume de dados em `/var/lib`, perfil seccomp
  de [docs/docker.md](../../docs/docker.md) e `network_mode: host`, para os clientes da rede interna
  acharem o caminho direto.
- `openbot login` com o email do desenvolvedor e o código de D6, no nosso serviço.
- Apagar o `node_modules` e as saídas da build depois, se o disco ficar curto.
- Pronto quando o servidor aparece na lista do desenvolvedor no nosso serviço e fica online depois de
  reiniciar a VM.

## Etapa 5: clientes

- **Desktop**: sair da conta do `openbot.run`, abrir o app pelo lançador de D4 e entrar no nosso
  serviço. Conectar Claude e Codex ao servidor da VM pela tela de providers.
- **Navegador**: `https://<vm>/app`, login com o email e o código de D6, abrir o servidor da VM.
- **iPhone** (opcional): QR code de `openbot mobile-connect`, só dentro da rede. O iPhone também
  precisa confiar no certificado.
- Pronto quando, no desktop e no navegador, um agente na VM responde a um pedido e o histórico é o
  mesmo nos dois.

## Etapa 6: atualizar o host

- A cada atualização, fazer a nova build na VM (etapa 4) e trocar o contêiner sem perder o volume de
  dados.
- O `openbot.db` do host não tem backup antes de uma atualização (regra não negociável do
  `AGENTS.md`): fazer a cópia do volume antes de trocar a build.
- As funções do F001 (Projetos, canais com diretório) aparecem no servidor da VM quando a build do
  fork as tiver.

## Etapa 7: operação

- Backup do estado do serviço de contas (D1 e R2) e do volume do host.
- Depois de cada merge do upstream: nova build do Worker com as migrações D1, rebuild do Signal,
  atualização do host e do desktop, na mesma versão. Conferir se o Signal tem rotas novas e, se
  tiver, pô-las na `location` do Signal no nginx (D3).
- O certificado de D2 vence 800 dias depois de criado: trocar antes, em todos os lugares de D2.
- Lembrar que o app sem as variáveis volta para o `openbot.run` e envia o token da sessão para lá.

## Testes e verificações

- Os health checks das etapas 1 a 3.
- Login, sessão revogada em Settings (o Signal deve fechar a sessão), reinício do workerd, do Signal,
  do host e da VM.
- Uma conexão direta e uma pelo TURN, como pede `docs/remote-session-deployment.md`.
- Ver se `scripts/team-webrtc-live-smoke.mjs` roda contra o nosso serviço: ele lê
  `OPENBOT_AUTH_API_URL`.

## Condições de PARE

- Quem administra a VM não autoriza o uso ou as portas: pare.
- O app recusa o certificado em uma das pilhas de TLS (Node ou Chromium), no desktop ou no host: pare
  e reveja D2.
- O serviço de contas perde contas, sessões ou arquivos depois de reiniciar: pare antes de usar.
- O desktop ou o host envia pedidos para `openbot.run` com as variáveis definidas: pare e investigue.
- Um passo exigiria mudar a CSP, o sandbox, a política de navegação ou a validação de IPC: pare e
  siga as regras de mudança sensível.
- Menos de 5 GB livres em `/var/lib`, também durante a build: pare e libere espaço antes.

## Não confirmado

- Se o `vite preview` (ou outro modo do workerd) guarda D1 e R2 depois de reiniciar, e onde. Só li o
  `package.json` e o `vite.config.ts`.
- Se o workerd local dispara os crons. Não testei.
- Se o workerd chama `http://127.0.0.1` em `REMOTE_AUTH_WEBHOOK_URL`. O Worker não confere o
  protocolo dessa URL (`apps/auth-api/src/server/remote-control-plane.ts:4024-4034`, e nenhuma
  outra regra de protocolo no arquivo); não testei.
- Se o workerd confia no certificado autoassinado. Se não, o webhook de email falha com
  `email_delivery_unknown` (D6).
- Se o processo principal do Electron lê `NODE_EXTRA_CA_CERTS` no contêiner Linux. No Mac, lê
  (Electron 45.3.0, D2).
- Por que o navegador embutido do app Claude recusa o certificado (`ERR_CERT_AUTHORITY_INVALID`)
  enquanto o `net.fetch` de um Electron novo aceita. Talvez um cache ou uma configuração própria
  daquele app.
- Como pôr o certificado no banco NSS do contêiner do host, e se o `openbot-container` mantém esse
  banco entre reinícios.
- Se `bun run dist:linux` roda na VM (4 CPUs, 15 GiB, downloads de runtime) e cabe nos 13 GB de
  `/var/lib` junto com as imagens Docker.
- Se o código fixo e o webhook com 403 funcionam de ponta a ponta no workerd. Li o código
  (`auth-service.ts`, `email-delivery.ts`); não testei. Também não testei qual texto a tela mostra
  para um outro email.
- Se o navegador envia o basic auth do nginx nos `fetch` do `/app` para `/api/browser/*`. Na mesma
  origem, ele normalmente envia; não testei.
- Se o `/app` do nosso serviço funciona de ponta a ponta. O guia não fala dele; li
  `canonical-redirect.ts` e `browser-api.ts:192`, que usam a própria origem.
- Se dá para ligar um provider ao servidor só pelo navegador. `docs/web-client.md` diz que
  "Providers & permissions" é só do desktop.
- Se o desktop e o navegador podem ficar no mesmo servidor ao mesmo tempo.
- O que as tarefas de vendas, créditos e atividade de conta fazem sem os segredos da nightly-labs.

## Alternativas rejeitadas

- **Usar o backend da OpenBot** (`api.openbot.run`, `signal.openbot.run`): o desenvolvedor quer um
  backend próprio (2026-12-01).
- **Serviço de contas na conta Cloudflare do desenvolvedor** (D1): o Worker não alcança a VM para o
  webhook do Signal, então o Signal teria que ir para uma VPS pública.
- **Let's Encrypt com domínio público, ou CA interna da rede** (D2): o desenvolvedor escolheu o
  certificado autoassinado que já existe (2026-12-01).
- **Dois nomes, `api.` e `signal.`** (D3): o desenvolvedor escolheu o nome interno que a VM já tem
  (2026-12-01).
- **Signal na 8443** (D3): a rede filtra o TLS nessa porta (2026-12-01).
- **Signal na 8080** (D3): o TLS passa do Mac, mas a porta é do site morto do Backstage, e nada
  garante que outra rede não a filtre como filtra a 8443.
- **Mudar o padrão na build do fork** (D4): toca a CSP, que é fronteira de segurança, e conflita nos
  merges do upstream.
- **Imagem Docker do upstream primeiro** (D5): o desenvolvedor escolheu a build do fork na VM.
- **Email de verdade por SMTP, ou Company sign-in por OIDC** (D6): para um usuário, o código fixo dá o
  mesmo resultado sem SMTP e sem provedor.
- **Login com campo de senha**: exige rota nova e migração D1 no serviço de contas, mudança na tela
  de login de `packages/ui` (desktop e web, com i18n) e no `central-auth-manager.ts`. É código de
  autenticação e conflita nos merges do upstream.
- **Só autenticação no nginx, sem login no app**: o basic auth quebra o desktop e o host, que usam o
  mesmo cabeçalho `Authorization`, e o serviço precisa da conta para assinar os tickets que o host
  confere. Fica só como camada extra (D6).
- **Modo sem backend** (transporte HTTP direto entre cliente e host): só existe em desenvolvimento
  (`src/main/development-remote-bootstrap.ts:19`) e exigiria código novo na autenticação dos hosts.
- **Expor a VM na internet com Cloudflare Tunnel**: o TURN usa UDP e não passa pelo túnel, e abriria
  para fora uma VM da rede interna.
