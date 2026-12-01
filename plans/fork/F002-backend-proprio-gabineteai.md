# Plano F002: Backend próprio na VM gabineteai

> **Estado**: TODO. As decisões D1 a D5 ainda não foram tomadas. D6: o desenvolvedor concordou com
> o código fixo (a) em 2026-12-01.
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
- O **nginx** da VM fica na frente: recebe o HTTPS na 443 e repassa para o workerd e para o Signal.
  O TURN não passa pelo nginx.
- O **cliente web** não precisa de build nova: o serviço de contas já serve `/app`
  (`apps/auth-api/src/routes/app.tsx`) na própria origem.
- O **app desktop** aponta para o serviço com `OPENBOT_AUTH_API_URL` e `OPENBOT_REMOTE_SIGNAL_URL`.

```
navegador ──── https://<api>/app ──────────┐
                                           │ HTTPS 443
app desktop ── OPENBOT_AUTH_API_URL ───────┤
                                         nginx (TLS)
                                           ├── <api>    → workerd   127.0.0.1:3100  (contas, /app)
                                           └── <signal> → Signal    127.0.0.1:8081  (Docker)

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
- Certificado do nginx: autoassinado, para o nome e o IP da VM, válido até 2028.
- Limpo em 2026-12-01: o Backstage foi parado e desligado no boot; os contêineres `cindy` e
  `pr-agent-gitlab-webhook`, as imagens e o cache de build foram apagados. Ficou o volume
  `cindy_cindy-config` (895 MB). `/var/lib/hermes` (6,8 GB) e `/var/lib/backstage` (3,5 GB) ainda
  estão no disco.

### No código

- O app empacotado usa `https://api.openbot.run` quando `OPENBOT_AUTH_API_URL` não existe
  (`src/main/account-service-access.ts:47-48`).
- `OPENBOT_REMOTE_SIGNAL_URL` entra na CSP (`src/main/session-configuration.ts:33`,
  `src/main/content-security-policy.ts`). Precisa ser `wss:`, sem credenciais, e só vale junto com
  `OPENBOT_AUTH_API_URL`.
- O app usa duas pilhas de TLS: o `ws` do Node no processo principal
  (`src/main/signal-ingress.ts:605`) e o `net.fetch` do Chromium (`src/main/account-service-access.ts:32`).
- O Worker tem dois crons (`apps/auth-api/wrangler.jsonc`, `apps/auth-api/src/server/worker-handler.ts:127`):
  `*/1` verifica a entrada do Signal; `*/5` faz a limpeza diária, entrega os eventos de login ao
  Signal (`deliverRemoteAuthEvents`), limpa os sites e roda tarefas de servidores hospedados,
  créditos, vendas e atividade de conta.
- O Worker usa D1, R2, `ratelimits`, `send_email` e `services` (`MEDIA_GATEWAY` e outros Workers
  privados da nightly-labs, que não existem aqui).
- `scripts/install-server.sh` aceita `--auth-api-url`, mas baixa a release de
  `github.com/nightly-labs/openbot/releases`. O Docker aceita `OPENBOT_AUTH_API_URL` e
  `OPENBOT_REMOTE_SIGNAL_URL` ([docs/docker.md](../../docs/docker.md)).
- `.github/workflows/release.yml` tem um job `linux` que faz a build Linux (x64 e arm64).

## Decisões do desenvolvedor

D1 a D5 a decidir. A recomendação vem primeiro.

- **D1. Onde roda o serviço de contas.**
  - (a) Na VM, no workerd, atrás do nginx. Tudo fica na rede interna. Não é um modo de produção com
    suporte: nós mantemos o pacote, as migrações, os crons e o backup.
  - (b) Na conta Cloudflare do desenvolvedor, como o guia diz. O Worker não alcança a VM para o
    webhook do Signal (`REMOTE_AUTH_WEBHOOK_URL`), então o Signal teria que ir para uma VPS pública.
- **D2. Certificado TLS.**
  - (a) Um domínio público do desenvolvedor, com Let's Encrypt por DNS-01 (o `lego` do
    `remote/compose.yaml` faz isso com um token de DNS da Cloudflare). Os registros apontam para o IP
    interno. Todos os clientes já confiam nessa CA.
  - (b) Um certificado de uma CA interna da rede da VM, se os computadores já confiarem nela.
  - (c) O autoassinado atual, marcado como confiável em cada computador (Keychain no Mac,
    `NODE_EXTRA_CA_CERTS` para o Node, o sistema na VM). Frágil: as duas pilhas de TLS confiam em
    listas diferentes.
- **D3. Nomes.**
  - (a) Dois nomes, `api.<domínio>` e `signal.<domínio>`, como no guia, mais `turn.<domínio>`.
  - (b) Um nome só, separado por caminho. O Worker e o Signal usam caminhos `/v1/...`: arriscado.
- **D4. Como o app desktop aponta para o backend.**
  - (a) Um lançador (script ou atalho) que abre o app com as duas variáveis. Não muda código.
  - (b) Mudar o padrão na build do fork. Toca a CSP, que é fronteira de segurança (regra não
    negociável do `AGENTS.md`), e pode conflitar nos merges do upstream.
- **D5. Qual build do host roda na VM.**
  - (a) Primeiro a imagem Docker do upstream com as duas variáveis, para validar o backend. Depois a
    build do fork.
  - (b) Direto a build Linux do fork (job `linux` do `release.yml` no `origin`, ou build na VM).
- **D6. Login.** Recomendado (a). O desenvolvedor concordou com a recomendação em 2026-12-01.
  - (a) **Código fixo, sem SMTP.** O serviço já tem o login dos revisores das lojas: os segredos
    `STORE_REVIEW_EMAIL` (o email do desenvolvedor) e `STORE_REVIEW_CODE` (o código escolhido)
    fazem esse email sempre aceitar esse código, e nenhum email é enviado
    (`apps/auth-api/src/server/auth-service.ts:201`, `:220`, `:980-989`).
    - O código tem 8 caracteres de `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`, digitado como `XXXX-XXXX`
      (`normalizeOneTimeCode` em `packages/contracts/src/validation.ts:88`). Cada pedido de código
      aceita 5 tentativas. Escolher o código com um gerador aleatório, não à mão.
    - O serviço só aceita logins quando há um envio de email (`auth-service.ts:124`). Então
      `EMAIL_DELIVERY_WEBHOOK_URL` aponta para um caminho de `<api>` em que o nginx responde 403. Para
      um outro email, o envio falha com `email_delivery_webhook_failed`
      (`apps/auth-api/src/server/email-delivery.ts:95`), o pedido fica `failed` e o serviço responde
      "OpenBot could not send the sign-in code." (`auth-service.ts:243-244`). Esse email não entra. O URL precisa ser `https:`
      (`email-delivery.ts:79`). Não usar um URL que não responde: o erro vira `email_delivery_unknown`,
      que o serviço trata como envio talvez feito.
    - As sessões não expiram (`apps/auth-api/src/server/session-policy.ts`): o código é digitado uma
      vez em cada computador e navegador.
    - Nunca usar `AUTH_EXPOSE_DEVELOPMENT_CODE=true`: ele devolve o código na resposta, para qualquer
      email.
  - (b) Email de verdade, por um relay SMTP que a VM alcança (TLS na porta 465, como o guia pede) ou
    por outra conta SMTP do desenvolvedor. Necessário só se outras pessoas forem entrar.
  - (c) Company sign-in por OIDC (`docs/architecture/servers.md:1749`), se a rede da VM tiver um
    provedor OIDC em que o desenvolvedor possa registrar um app. Mais trabalho que (a) para um usuário.
  - Camada extra opcional para (a), (b) e (c): o nginx aceita só os IPs do desenvolvedor, ou pede
    basic auth, em `/app` e `/api/browser/*`. Nesses caminhos o navegador usa cookie, não o cabeçalho
    `Authorization`. Não pôr basic auth nos outros caminhos de `<api>`: o desktop e o host enviam
    `Authorization: Bearer <token>` (`src/main/central-auth-manager.ts:379`), que o basic auth também
    usa.

## Etapa 0: autorização e preparação

- Confirmar com quem administra a VM que ela pode rodar este projeto pessoal e abrir as portas do
  TURN (3478 TCP/UDP, 5349 TCP, UDP 16384-65535) na rede interna.
- Tomar as decisões D1 a D5.
- Decidir o que fazer com os sites mortos do nginx (80, 443, 8080), com `/var/lib/hermes`, com
  `/var/lib/backstage` e com o volume `cindy_cindy-config`. Apagar só com a confirmação do
  desenvolvedor.
- Antes de cada etapa: `git fetch upstream` e `git merge upstream/main`, e usar a mesma versão do
  código no backend, no host e no desktop.
- Configuração e segredos do backend ficam **na VM**, fora do repositório. Não editar o topo do
  `apps/auth-api/wrangler.jsonc` no repositório: o merge do upstream conflitaria. Não criar outro
  arquivo de ambiente no repositório (`AGENTS.md`, "Account service environment settings").

## Etapa 1: nomes, certificado e nginx

- Criar os registros de DNS de D3 e emitir o certificado de D2.
- No nginx: um `server` para `<api>` → `127.0.0.1:3100` e um para `<signal>` → `127.0.0.1:8081`,
  com WebSocket, e os ajustes de [remote/README.md](../../remote/README.md#production-requirements)
  (`worker_rlimit_nofile`, `reuseport`).
- Para D6 (a): uma `location` exata em `<api>` para o caminho do webhook que responde 403 e não
  repassa ao workerd. Escolher um caminho que o Worker não usa (não `/v1/`, `/v2/`, `/api/`, `/app`,
  `/health/`, `/.well-known/`).
- Se o desenvolvedor quiser a camada extra de D6: lista de IPs ou basic auth só em `/app` e
  `/api/browser/*`.
- Tirar o `default_server` dos sites mortos, se D0 permitir.
- Pronto quando `curl` do Mac nos dois nomes responde pelo nginx com o certificado aceito, sem `-k`.

## Etapa 2: serviço de contas no workerd

- Gerar o par de chaves dos tickets e os segredos (passo 1 de `docs/self-hosting.md`).
- Fazer a build (`vite build` em `apps/auth-api`) com a configuração da VM: rotas para `<api>`,
  `REMOTE_SIGNAL_URL`, `REMOTE_AUTH_WEBHOOK_URL`, `REMOTE_TICKET_KEY_ID`, o login de D6,
  `HOSTED_SERVERS_ENABLED=false`. Para D6 (a): os segredos `STORE_REVIEW_EMAIL` e
  `STORE_REVIEW_CODE`, `EMAIL_DELIVERY_WEBHOOK_URL=https://<api>/<caminho do 403>`, e nenhum
  `EMAIL_SMTP_*`: com SMTP configurado, o serviço não usa o webhook (`email-delivery.ts:71-74`).
- Rodar como serviço do systemd em `127.0.0.1:3100`, com o estado de D1 e R2 em uma pasta fixa
  (por exemplo `/var/lib/openbot-account/`), e aplicar as migrações D1 nesse estado antes de subir.
- Disparar os dois crons com um timer do systemd, se o workerd local não os disparar.
- Conferir que nenhum cron envia dados para fora (vendas, atividade de conta, analytics): regra
  "No telemetry" do fork.
- Pronto quando `https://<api>/health/live` e `https://<api>/.well-known/jwks.json` respondem 200, o
  login do desenvolvedor funciona (D6), um outro email recebe erro e não cria conta, e os dados
  continuam depois de reiniciar o serviço.

## Etapa 3: Signal e TURN

- `remote/.env.self-hosted` na VM, a partir de `remote/.env.example`, no modo atrás de proxy:
  `REMOTE_SIGNAL_BIND_ADDRESS=127.0.0.1`, `REMOTE_SIGNAL_PUBLIC_PORT=8081`, `REMOTE_SIGNAL_PORT=8081`,
  `REMOTE_TLS_DISABLED=true`, `REMOTE_TRUST_PROXY=true`.
- `REMOTE_TICKET_JWKS_URL` e `REMOTE_CONTROL_PLANE_URL` apontam para `<api>`. Slack, GitHub,
  Discord e Telegram ficam vazios.
- `docker compose -f remote/compose.yaml --env-file remote/.env.self-hosted up -d --build`.
- Pronto quando `https://<signal>/health/ready` responde 200 e o webhook de eventos de login chega
  do workerd ao Signal.

## Etapa 4: host OpenBot na VM

- Conforme D5: contêiner com `OPENBOT_AUTH_API_URL` e `OPENBOT_REMOTE_SIGNAL_URL`, volume de dados em
  `/var/lib`, perfil seccomp de [docs/docker.md](../../docs/docker.md), `network_mode: host` para os
  clientes da rede interna acharem o caminho direto.
- `openbot login` com o email do desenvolvedor, no nosso serviço.
- Pronto quando o servidor aparece na lista do desenvolvedor no nosso serviço e fica online depois de
  reiniciar a VM.

## Etapa 5: clientes

- **Desktop**: sair da conta do `openbot.run`, abrir o app pelo lançador de D4 e entrar no nosso
  serviço. Conectar Claude e Codex ao servidor da VM pela tela de providers.
- **Navegador**: `https://<api>/app`, login com o email e o código de D6, abrir o servidor da VM.
- **iPhone** (opcional): QR code de `openbot mobile-connect`, só dentro da rede.
- Pronto quando, no desktop e no navegador, um agente na VM responde a um pedido e o histórico é o
  mesmo nos dois.

## Etapa 6: build do fork no host

- Gerar a build Linux do fork (D5) e trocar o host da etapa 4 por ela, sem perder o volume de dados.
- O `openbot.db` do host não tem backup antes de uma atualização (regra não negociável do
  `AGENTS.md`): fazer a cópia do volume antes de trocar a build.
- As funções do F001 (Projetos, canais com diretório) só aparecem no servidor da VM depois da etapa 6
  do F001.

## Etapa 7: operação

- Backup do estado do serviço de contas (D1 e R2) e do volume do host.
- Depois de cada merge do upstream: nova build do Worker com as migrações D1, rebuild do Signal,
  atualização do host e do desktop, na mesma versão.
- Lembrar que o app sem as variáveis volta para o `openbot.run` e envia o token da sessão para lá.

## Testes e verificações

- Os health checks das etapas 1 a 3.
- Login, sessão revogada em Settings (o Signal deve fechar a sessão), reinício do workerd, do Signal,
  do host e da VM.
- Uma conexão direta e uma pelo TURN, como pede `docs/remote-session-deployment.md`.
- Se houver mudança de código (D4b), só testes E2E e os testes da CSP
  (`src/main/content-security-policy.test.ts`), e ler
  [CONTRIBUTING.md](../../CONTRIBUTING.md#security-sensitive-changes) antes.
- Ver se `scripts/team-webrtc-live-smoke.mjs` roda contra o nosso serviço: ele lê
  `OPENBOT_AUTH_API_URL`.

## Condições de PARE

- Quem administra a VM não autoriza o uso ou as portas: pare.
- O app recusa o certificado em uma das pilhas de TLS (Node ou Chromium): pare e reveja D2.
- O serviço de contas perde contas, sessões ou arquivos depois de reiniciar: pare antes de usar.
- O desktop ou o host envia pedidos para `openbot.run` com as variáveis definidas: pare e investigue.
- Um passo exigiria mudar a CSP, o sandbox, a política de navegação ou a validação de IPC: pare e
  siga as regras de mudança sensível.
- Menos de 5 GB livres em `/var/lib`: pare e libere espaço antes.

## Não confirmado

- Se o `vite preview` (ou outro modo do workerd) guarda D1 e R2 depois de reiniciar, e onde. Só li o
  `package.json` e o `vite.config.ts`.
- Se o workerd local dispara os crons. Não testei.
- Se o workerd pode chamar o Signal em `127.0.0.1` pelo `REMOTE_AUTH_WEBHOOK_URL`.
- Se o `/app` do nosso serviço funciona de ponta a ponta. O guia não fala dele; li
  `canonical-redirect.ts` e `browser-api.ts:192`, que usam a própria origem.
- Se dá para ligar um provider ao servidor só pelo navegador. `docs/web-client.md` diz que
  "Providers & permissions" é só do desktop.
- Se o app aceita o certificado autoassinado com o Keychain e `NODE_EXTRA_CA_CERTS`.
- Se o código fixo e o webhook com 403 funcionam de ponta a ponta no workerd. Li o código
  (`auth-service.ts`, `email-delivery.ts`); não testei. Também não testei qual texto a tela mostra
  para um outro email.
- Se o navegador envia o basic auth do nginx nos `fetch` do `/app` para `/api/browser/*`. Na mesma
  origem, ele normalmente envia; não testei.
- Para D6 (b): se a VM alcança um relay SMTP, e se o postfix local entrega para fora.
- Se o desktop e o navegador podem ficar no mesmo servidor ao mesmo tempo.
- Se o serviço tem uma lista de emails permitidos. Não procurei. Com D6 (a), o webhook com 403
  impede outras contas.
- O que as tarefas de vendas, créditos e atividade de conta fazem sem os segredos da nightly-labs.

## Alternativas rejeitadas

- **Usar o backend da OpenBot** (`api.openbot.run`, `signal.openbot.run`): o desenvolvedor quer um
  backend próprio (2026-12-01).
- **Modo sem backend** (transporte HTTP direto entre cliente e host): só existe em desenvolvimento
  (`src/main/development-remote-bootstrap.ts:19`) e exigiria código novo na autenticação dos hosts.
- **Expor a VM na internet com Cloudflare Tunnel**: o TURN usa UDP e não passa pelo túnel, e abriria
  para fora uma VM da rede interna.
- **Login com campo de senha**: exige rota nova e migração D1 no serviço de contas, mudança na tela
  de login de `packages/ui` (desktop e web, com i18n) e no `central-auth-manager.ts`. É código de
  autenticação e conflita nos merges do upstream. D6 (a) dá o mesmo resultado sem código.
- **Só autenticação no nginx, sem login no app**: o basic auth quebra o desktop e o host, que usam o
  mesmo cabeçalho `Authorization`, e o serviço precisa da conta para assinar os tickets que o host
  confere. Fica só como camada extra (D6).
