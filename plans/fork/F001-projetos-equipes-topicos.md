# Plano F001: Projetos, equipes e tópicos

> **Estado**: IN PROGRESS: etapa 1 escrita no branch `project-working-folder`, ainda sem as
> verificações. As decisões D1 a D6 foram tomadas pelo desenvolvedor em 2026-11-29.
> **Planejado em**: commit `1e7f8b066` (`origin/main`, 2026-11-27), escrito em 2026-11-29.
> **Plano do fork**: não entra no índice `plans/README.md` do upstream. Índice: [README.md](README.md).

## Pedido

Um gestor de Claude Code e Codex para os projetos do desenvolvedor:

- cadastrar **projetos** (repositórios no disco);
- montar uma **equipe** de bots (personas) em cada projeto;
- abrir **tópicos** no projeto e chamar um bot da equipe com `@` dentro do tópico;
- cada tópico é uma tarefa de vários agentes;
- uma conversa longa só precisa **compactar**; **resetar** é abrir um tópico novo.

## Resumo

- **Projeto = um diretório (normalmente um repositório git) e uma equipe.** As instruções e as
  skills do projeto moram nos arquivos dele (`CLAUDE.md`, `AGENTS.md`, `.claude/`, `.agents/skills`):
  o projeto não tem campo de instruções. Por baixo, o projeto é um canal com um bloco `project`, e
  não uma entidade nova: o canal já tem equipe, líder, memórias, rotinas e rotas na Team API.
- **Tópico = uma camada nova dentro do canal**: conversa, resumo, sessões dos bots e leitura por
  tópico. Um canal que já existe ganha o tópico "Geral" com todo o histórico.
- **Pasta de trabalho**: as threads de um projeto rodam na worktree do tópico (ou no repositório).
  O chat próprio do bot continua no workspace dele (`~/OpenBot/Agents/<id>`), e as instruções da
  persona vão no prompt.
- **Uma worktree e um branch por tópico.** Tópicos diferentes rodam ao mesmo tempo sem se ver.
- **Reset**: tópico novo (padrão), tópico novo a partir deste (com um resumo editável), reiniciar um
  bot só. **Compactar** por tópico.
- **Painel** de todos os tópicos e **git** no cabeçalho do tópico.

```
Projeto  (canal + project)
│  diretório: { path, defaultBranch? }   (instruções e skills: nos arquivos do diretório)
│  equipe: members[{ agentId, role? }] · líder · memórias · rotinas
│
└─ Tópico
     título · responsável · estado · branch · worktree · tópico de origem?
     mensagens: "@Dev ..." cria a ChannelTask do Dev no tópico
     resumo do tópico (escrito pelo líder)
     contexto por bot: 1 thread + 1 sessão Claude/Codex por (tópico, bot)
```

## O que existe hoje

| Recurso | Onde | O que falta |
|---|---|---|
| Canal: membros, líder, instruções, pastas | `packages/contracts/src/ipc-chat-channels.ts:52-61`, `:91-98` | Uma conversa só; sem repositório |
| Tarefa de canal: dono, dependências, recursos, estado | `ipc-chat-channels.ts:105-125` | — |
| Delegação: `channel_assign`, `channel_transfer`, `channel_result`, `channel_reply`, `channel_cancel` | `src/backend/channel-tools.ts:40-71` | — |
| Quem recebe a mensagem: destinatário, `@menção`, `@everyone`, ou o líder escolhe | `src/backend/channel-service.ts:1297-1307`, `:1405-1629` | — |
| Contexto por (canal, agente): uma thread e uma sessão | `src/backend/migrations/0018-channels.ts` (`projection_channel_contexts`), `src/backend/channel-store.ts:845-887` | A chave não tem tópico |
| Resumo do canal escrito pelo líder | `src/backend/channel-history.ts:309` (`summarize`) | Um resumo por canal |
| "Nova conversa" (reset total) | `channel-service.ts:392` (`clearContext`) | Encerra todos os bots e não leva nada |
| Compactar | `channel-service.ts:484` (`compactTargets`), `:2447` (`contextCompacted`) | — |
| Serialização por recurso `workspace:<caminho>` | `channel-service.ts:3485-3488`, `:4073-4089` | Só quando o agente declara |
| Limites: 2 tarefas por canal, 1 por agente em cada canal | `ipc-chat-channels.ts:13-14`, `channel-service.ts:1153-1161` | Passam a valer por tópico |
| Limite total do bot: até 4 tarefas | `src/backend/agent/drain-scheduler.ts:466-477` | — |
| cwd de toda thread = `agent.workspacePath` | `agent/thread-lifecycle.ts:665`, `:1336`; `agent/drain-scheduler.ts:1105`; `agent/context-compaction.ts:535`; `agent/boot-recovery.ts:239` | O repositório nunca é o cwd |
| Instruções da persona: o CLI lê do cwd, ou o OpenBot manda no prompt | `src/backend/agent/workspace-instructions.ts`; `thread-lifecycle.ts` (`#instructionsFile`) | — |
| Skills do Claude: plugin aponta para `<cwd>/.claude/skills` | `src/backend/claude-workspace-sandbox.ts:33-50` | — |
| Configurações do Claude: `project` e `local` lidos do cwd | `src/backend/claude-client.ts:222-232`, `:615-622` | — |
| Pastas protegidas (disco, userData, `~/OpenBot`) | `src/main/agent-folders.ts:87-100` | — |
| GitHub: conector, `gh` autenticado, ferramentas MCP, gatilhos `pr.merged` e outros | `src/main/github-connector-service.ts`, `packages/contracts/src/ipc-workflow-github.ts` | Sem git local, sem tela de git |
| Tela de Tarefas | `packages/ui/src/features/tasks/TasksPage.tsx` | Não mostra tarefas de canal |
| Team API de canais | `packages/contracts/src/team-protocol/channels-v1.ts` | Sem tópicos |

## Sessões e conversa compartilhada (como é hoje)

Pesquisado no código em 2026-11-29. Os tópicos usam este mecanismo como ele é.

- **Uma thread por (tópico, bot), com uma sessão do CLI.** Cada thread do OpenBot
  (`projection_threads`) tem no máximo uma sessão ativa no provedor (`projection_provider_sessions`;
  `bindProviderSession` desativa a anterior, `database/provider-sessions.ts:150-155`). As sessões
  antigas ficam no histórico.
- **A memória é a sessão do próprio CLI.** Cada turno manda só o que é novo
  (`agent/drain-scheduler.ts:1104`).
  - Claude: o id da thread é o `sessionId` na primeira vez e o `resume` depois
    (`claude-client.ts:1702`). A transcrição fica em `~/.claude/projects/<cwd>/<id>.jsonl`
    (`claude-history.ts:1008-1029`).
  - Codex: `thread/start` e `thread/resume`; cada `turn/start` leva `threadId` e `cwd`
    (`agent/drain-scheduler.ts:1086-1106`).
  - ACP (Grok, Gemini, Cursor e outros): `session/new`, e depois `session/resume` ou `session/load`,
    conforme o agente anuncia (`acp-client.ts:1979-1998`).
- **Como um bot vê o que os outros disseram.** Ninguém compartilha sessão. Na tarefa, o OpenBot
  monta um pacote de texto (`channel-history.ts:605-666`): pedido atual, regras, fatos do canal,
  memórias, resumo, mensagens citadas, mensagens recentes e o pedido de novo. Na primeira entrega vai
  o pacote completo. Depois vai só um delta, "Shared messages after the ones you already have"
  (`channel-history.ts:657`), quando a mesma sessão já aceitou o contexto
  (`channel-service.ts:2401-2423`).
- **O que os outros bots veem**: só as mensagens postadas (texto, anexos, perguntas). Nunca as
  ferramentas nem o raciocínio (`channel-history.ts:83-99`, `:141`).
- **Delegação**: `channel_assign` cria uma tarefa filha. O bot B recebe a instrução como pedido
  atual e o histórico. Quando B termina, A volta para a fila e recebe um delta com o resultado de B.
- **O pacote completo vai de novo** quando a sessão é nova, quando o app reiniciou (o registro do que
  cada sessão aceitou fica só na memória, `channel-service.ts:216`), depois de uma compactação e
  quando uma mensagem é editada.
- **Compactação**: o Claude compacta sozinho, e o OpenBot pode mandar `/compact`. O Codex compacta
  quando o OpenBot pede, a 80% (`agent/context-compaction.ts:37`). Antigravity e OpenCode trocam de
  sessão e recebem um resumo da passagem. Os outros ACP não compactam.
- **Troca de modelo**: continua na mesma sessão. **Troca de provedor**: sessão nova, que recebe de
  novo o pacote completo do tópico.
- **Limites**: um turno por sessão; um agente ACP próprio faz uma tarefa por vez; o padrão é até 4
  tarefas por bot.

## Decisões do desenvolvedor

- **D1. O que é um projeto.** Decidido em 2026-11-29: um diretório só, normalmente um repositório
  git, sem campo de instruções. Por baixo, um canal com o campo `project` dentro de `channel_json`
  (não precisa de migração). Alternativa rejeitada: uma entidade nova, que duplicaria equipe, líder,
  memórias, rotinas e Team API.
- **D2. Onde ficam as worktrees.**
  - (a) Decidido em 2026-11-29: pasta irmã do repositório, `<repo>.worktrees/<slug-do-tópico>`. Fica fora do
    repositório, fora de `~/OpenBot` e aparece no editor.
  - (b) Dentro do repositório, `.openbot/worktrees/`: precisa de uma linha no `.gitignore` de cada
    projeto.
  - (c) Em `~/OpenBot/Worktrees/`: bate na regra de pasta protegida (`agent-folders.ts:87-100`).
- **D3. Tópico sem worktree.** Decidido em 2026-11-29: a worktree vem ligada por padrão num projeto com git,
  e pode ser desligada para perguntas, documentação ou revisão. Um tópico sem worktree roda no
  checkout do repositório, e as tarefas dele que escrevem rodam uma de cada vez.
- **D4. Desktop local primeiro.** Decidido em 2026-11-29. Isso deixa de lado o padrão "Joined servers" do
  `AGENTS.md` (servidor remoto na mesma mudança) até a etapa 6. Não deixa de lado a regra não
  negociável: nenhuma rota da Team API muda de sentido, e um cliente sem a capacidade nova vê só o
  "Geral".
- **D5. Nome do branch.** Decidido em 2026-11-29: `topic/<slug>`. Alternativa rejeitada: um prefixo
  por projeto.
- **D6. Canais que já existem.** Decidido em 2026-11-29: ficam como estão, com um tópico "Geral". Um canal vira
  projeto quando ganha um repositório.

## Etapa 0: preparação

- Antes de cada etapa: `git fetch upstream` e `git merge upstream/main`.
- Ler `src/backend/AGENTS.md`, `packages/contracts/AGENTS.md`, `src/renderer/AGENTS.md`,
  `src/main/AGENTS.md` e `docs/architecture/change-rules.md`.
- Código novo em arquivos novos (por exemplo `src/backend/channel-topics/` e
  `src/main/project-worktrees.ts`), com ganchos pequenos nos arquivos do upstream, para o merge
  continuar fácil.

## Etapa 1: projeto e repositório como pasta de trabalho

Objetivo: um bot que trabalha num projeto roda dentro do repositório e lê o `CLAUDE.md` ou o
`AGENTS.md` dele, sem perder a persona.

- **Contrato**: `Channel.project?: { path: string; defaultBranch?: string }` em
  `ipc-chat-channels.ts`: um diretório só. Validar o caminho como `src/main/channel-folders.ts` faz:
  realpath, pasta protegida, pasta existe. Num projeto, a tela não mostra o campo `instructions` do
  canal: as instruções estão nos arquivos do diretório.
- **cwd**: uma função só, `threadCwd(agent, thread)`, troca `agent.workspacePath` nos cinco lugares
  da tabela. Thread de contexto de um canal com projeto: o diretório do projeto (na etapa 3, a
  worktree do tópico). Todas as outras: o workspace do agente.
- **A pasta de trabalho de um tópico é sempre a do projeto e não muda.** Guardar o cwd na thread
  quando ela nasce. Só há dois casos em que uma sessão existente teria outra pasta: um canal antigo
  que ganha um diretório (as sessões dele começaram na pasta do bot) e o usuário que troca o
  diretório do projeto. Nos dois, o OpenBot começa sessões novas, com o pacote completo do tópico,
  em vez de retomar as antigas. Hoje, trocar `workspacePath` só descarrega as threads
  (`agent/profile-save.ts:167`) e a sessão antiga seria retomada noutra pasta: no projeto, desativar
  as sessões do tópico.
- **Leituras do histórico**: `boot-recovery.ts` e `claude-history.ts` leem a transcrição com o cwd.
  Usar o cwd da thread, não `agent.workspacePath`.
- **Persona**: quando o cwd não é o workspace, `#instructionsFile` chama
  `promptInstructionsFile(agent.workspacePath, [])`, e o arquivo da persona vai no prompt. O CLI lê
  só o `CLAUDE.md` ou `AGENTS.md` do repositório. `excludedInstructionFiles` e `claudeMdExcludes`
  não podem esconder os arquivos do repositório.
- **Skills**: `claudeWorkspaceSkillPlugin` aponta para `<workspace do agente>/.claude/skills`, não
  para o cwd. As skills do repositório o Claude carrega como skills do projeto (não confirmado). No
  Codex, as skills da persona continuam vindo de `agent.workspacePath` (`#workspaceSkills`).
- **Configurações**: em acesso total, `settingSources` `project` e `local` passam a ler o
  `.claude/settings*.json` do repositório, com os hooks dele. É o esperado: é o mesmo que rodar
  `claude` no repositório.
- **Sandbox**: no modo Workspace-only, as raízes graváveis são o repositório, o workspace do agente e
  o Shared (`workspaceWritableRoots` em `agent/workspace-sandbox.ts`).
- **Prompt**: `CHANNEL_FOLDERS_RULE` (`channel-history.ts:47`) diz para guardar as notas "in your
  working directory". Trocar pelo caminho absoluto do workspace do agente.
- **Concorrência**: enquanto não há worktree, cada tarefa de um projeto declara sozinha o recurso
  `workspace:<repositório>`, e as tarefas que escrevem rodam uma de cada vez.
- **UI**: seção "Repositório" no `ChannelEditor.tsx`, com o seletor de pasta de
  `channel-folders-port.ts`. Textos novos em `packages/i18n`, como o resto da UI.
- **Pronto quando**: num projeto, um bot Claude e um bot Codex citam uma frase do `CLAUDE.md` ou
  `AGENTS.md` do repositório sem abrir o arquivo; a persona deles continua valendo; o chat próprio
  deles continua no workspace.
- **Teste**: E2E `scripts/project-cwd-e2e.ts` com um repositório de exemplo e relatório JSON em
  `.openbot-build/`.

### Andamento da etapa 1 (2026-11-30)

Escrito no branch `project-working-folder`:

- Contrato `ChannelProject` e endpoints `agent:channel-project:read|choose|set|clear`
  (`packages/contracts/src/ipc-channel-project.ts`), só neste computador (D4).
- `src/backend/agent/thread-working-directory.ts`: a pasta de trabalho de uma thread. O banco acha
  o diretório pelo id da thread ou pelo id da sessão do provedor
  (`ChannelStore.projectDirectoryForThread`). Os cinco lugares da tabela usam essa função.
- Persona no prompt e nenhum arquivo de instruções escondido quando a thread é de projeto
  (`#instructionsFile`); plugin de skills do Claude aponta para a pasta do bot (`agentWorkspace`).
- O diretório do projeto entra nas pastas dos membros (modo "só workspace" pode escrever nele).
- Trocar ou remover o diretório: só com o canal parado; encerra as sessões dos membros naquele canal
  (`ChannelService.setProject`, `AgentService.setChannelProject`).
- Regra no prompt do canal (`CHANNEL_PROJECT_RULE`) e frase da pasta de trabalho nas instruções.
- Tela: linha "Diretório do projeto" e página própria no painel do canal (`ChannelProject.tsx`).
- Textos em inglês e português; os outros idiomas estão em `untranslated.json`.
- E2E `scripts/channel-project-e2e.ts` (no lugar do nome `project-cwd-e2e.ts`): banco SQLite real,
  `ChannelStore` real e validação real do main.
- Nota de versão em `changelog.d/project-working-folder.md`.

Ficou de fora ou mudou:

- A serialização automática pelo recurso `workspace:<repositório>` não foi feita. No lugar, a regra
  do prompt pede para não mexer no git e reler o arquivo antes de mudar. A etapa 3 (worktree por
  tópico) resolve isso de vez.
- No modo "só workspace", o Claude não lê o `CLAUDE.md` do projeto: esse modo tira as fontes
  `project` e `local` de `settingSources`. Só o acesso total (o padrão) lê os arquivos do projeto.
- Team API, cliente web e celular: não (D4). A Team API descarta o campo `project` do canal.
- A transferência de instância não leva o `project`, como já não leva as `folders`.

Verificado em 2026-11-30, no Windows, com Bun 1.4.2 e Node 22:

- Passam: `desktop:typecheck` (node, renderer, contracts, brand, storybook) e `typecheck:i18n`,
  `check:ui`, `i18n:check`, `build`, `verify:preload` e os testes `ipc-channel-coverage` e
  `bridge-group`.
- `lint`: nenhum erro nos arquivos mudados. Os dois avisos `noConfusingVoidType` de
  `channel-service.ts` já existiam.
- `knip`: nada novo. Os 16 arquivos e 7 exports que ele aponta também aparecem no `main`.
- E2E `channel-project-e2e.ts`: as 12 verificações passam com `tsx` (Node). Com `bun` no Windows, o
  script falha no fim, ao apagar a pasta temporária (`EBUSY`): o Bun só solta o arquivo do SQLite
  quando o processo termina. O `agent-channel-create-e2e.ts`, que já existia, falha do mesmo jeito.
- `vitest related` nos arquivos mudados: 809 de 811 passam. Os 2 que falham são do Windows e não
  tocam nesta mudança: a permissão `0600` do arquivo do banco e a barra `\` num caminho de log.

Falta: um teste à mão com o Claude e o Codex num repositório.

## Etapa 1b: cadastro de projetos (adiantada em 2026-11-30)

No primeiro uso, o desenvolvedor não achou onde cadastrar um projeto: o diretório ficava escondido
nas configurações do canal, que abrem clicando no nome do canal. Por isso a porta de entrada dos
projetos veio antes dos tópicos. O painel completo de projetos continua na etapa 4.

- **Barra lateral**: o grupo "Projetos" (`SidebarProjectsGroup`) fica entre os não lidos e as
  seções, com um "+" no título. Ele mostra os canais com `project`, que saem das seções, dos não
  lidos e dos que esperam você; um projeto fixado continua só nos fixados. Sem projetos, o grupo
  mostra uma frase sobre o que é um projeto.
- **Menu "+"**: o item "Novo projeto", ao lado de "Novo canal".
- **Novo projeto**: o diálogo de canal novo em modo projeto (`createKind` no controlador). A ordem é
  diretório, nome e agentes. O nome vem da pasta escolhida e pode ser trocado.
- **Escolher o diretório antes de o canal existir**: o endpoint novo `agent:channel-project:pick`
  abre o seletor e confere a pasta (`inspect`). Ele recusa pasta inexistente, a pasta compartilhada
  e a pasta de qualquer agente. Ao criar, o app salva o canal e depois chama `setChannelProject`. Se
  essa segunda chamada falhar, o projeto fica sem diretório e um aviso manda escolher o diretório
  nas configurações.
- Só no computador que roda os agentes (D4): o grupo e o item aparecem só no servidor local.
- **Página "Projetos"** (2026-12-01): item "Projetos" no trilho de páginas, logo abaixo de Agentes,
  fixado por padrão. A página (`packages/ui/src/features/projects/ProjectsPage.tsx`, ligada em
  `src/renderer/src/features/projects/ProjectsPanel.tsx`) lista os canais com `project`, em ordem de
  nome: diretório, agentes, última atividade e tarefas em andamento. "Abrir" vai para o chat do
  projeto; "Novo projeto" abre o mesmo diálogo do "+". Sem projetos, mostra o estado vazio. Também
  só no servidor local. O painel da etapa 4 (tópicos de todos os projetos) cresce a partir dela.
  Story: `src/renderer/stories/Projects.stories.tsx`.

## Etapa 2: tópicos

- **Banco** (a próxima versão livre, hoje `0072`, numa transação):
  - tabela nova `projection_channel_topics(topic_id PRIMARY KEY, channel_id REFERENCES
    projection_channels, topic_json)`;
  - `projection_channel_messages` e `projection_channel_tasks`: `ADD COLUMN topic_id TEXT`, com NULL
    para o "Geral". Não reescrever essas tabelas: podem ser grandes;
  - `projection_channel_contexts`, `projection_channel_summaries` e `projection_channel_reads`:
    refazer com o tópico na chave primária (o SQLite não troca a chave com `ALTER`). São pequenas:
    uma linha por canal e agente;
  - índice `(channel_id, topic_id, sequence)` nas mensagens;
  - o que `src/backend/AGENTS.md` pede: fixtures de preservação para todo esquema lançado que tem
    canais, `ROW_CHANGES` no `migration-harness.ts`, a entrada em
    `openbot-database-schema-history.json` e o teste focado da versão.
- **Serviço**: `ChannelStore` e `ChannelService` recebem `topicId` em mensagens, tarefas,
  contextos, resumo, leitura, `clearContext` e `compactTargets`. `CHANNEL_PARALLEL_LIMIT` e o limite
  de 1 por agente passam a contar por tópico. O limite total do bot continua.
- **Tópico**: `{ id, channelId, title, ownerAgentId | null, state: "open" | "closed", createdAt,
  closedAt, branch?, worktreePath?, parentTopicId? }`. O estado que a tela mostra vem das tarefas:
  rodando, espera você, na fila, parado, concluído.
- **`@menção`**: igual ao canal de hoje. `@Dev` cria a tarefa do Dev no tópico; sem `@`, o líder
  decide.
- **Memórias do canal**: valem para o projeto inteiro (todos os tópicos).
- **Reset e compactar**:
  - "Novo tópico": a ação principal.
  - "Novo tópico a partir deste": o líder escreve um resumo de passagem (o mesmo gerador de
    `summarize`), o usuário edita, e o texto vira a primeira mensagem do tópico novo, ligado por
    `parentTopicId`.
  - "Reiniciar este bot no tópico": encerra só a thread de contexto desse bot (o `members.end` de
    `clearContext` com uma thread) e avança o `through_sequence` dele. Os outros bots continuam.
    Serve também quando o modelo ou o provedor do bot muda no meio do tópico.
  - A "Nova conversa" de hoje fica no menu do tópico.
  - "Compactar": por tópico.
- **UI desktop**: lista de tópicos no projeto (aberto ou fechado, estado, responsável), criar e abrir
  tópico, menu do bot dentro do tópico.
- **Team API**: uma capacidade nova (por exemplo `channel-topics`) no fim de
  `TEAM_CAPABILITY_REGISTRY` com `V10`. Sem ela, as rotas de hoje leem e escrevem só o "Geral", e o
  host esconde os outros tópicos.
- **Pronto quando**: dois tópicos do mesmo projeto, com o mesmo bot, têm sessões diferentes; o reset
  de um não mexe no outro; o banco de uma versão lançada sobe sem perder mensagens.

## Etapa 3: worktree por tópico

- Ao abrir um tópico num projeto com git (D3):
  `git worktree add -b topic/<slug> <pasta de D2> <defaultBranch>`. Usar o `git` do PATH (no Windows
  o Claude Code já exige o Git for Windows). Sem git: o tópico abre sem worktree e com um aviso.
- Copiar para a worktree os arquivos que o `.worktreeinclude` do repositório lista, como `.env`. É
  uma convenção do Claude Code (sintaxe do `.gitignore`; copia só arquivos ignorados pelo git), mas
  o Claude só a aplica às worktrees que ele mesmo cria: aqui, o OpenBot copia.
- Para o Claude, cada worktree é um projeto separado: sessões próprias, e o `CLAUDE.md` vem da
  worktree. Uma worktree sem `.claude/skills` usa as skills do checkout principal (documentação do
  Claude Code, "worktrees").
- O cwd das threads do tópico é a worktree (`threadCwd` da etapa 1). O recurso
  `workspace:<worktree>` é declarado sozinho: dentro do tópico, Dev e Revisor escrevem um de cada
  vez; tópicos diferentes rodam ao mesmo tempo.
- Fechar o tópico pergunta se remove a worktree (`git worktree remove`) e se apaga o branch. Nunca
  remove uma worktree com mudanças não commitadas sem confirmação.
- Código no processo principal (`src/main/project-worktrees.ts`): mexe em arquivos e no git deste
  computador.
- **Pronto quando**: dois tópicos do mesmo projeto rodam ao mesmo tempo em branches diferentes, e um
  não vê os arquivos do outro.

## Etapa 4: painel e git

- **Painel "Projetos"**: os tópicos de todos os projetos, agrupados por projeto, com estado,
  responsável, branch e última atividade, e um filtro "espera você". A fonte são os tópicos e as
  `ChannelTask`s.
- **Cabeçalho do tópico**: branch, commits à frente e atrás, arquivos mudados, link do PR. No começo,
  o diff é só leitura.
- **GitHub**: o PR sai pelo conector (`gh` já autenticado). O gatilho `pr.merged` fecha o tópico.
- **Ao fechar**: o resumo final do tópico vira uma memória do projeto.

## Etapa 5: equipe

- `members[].role?: string` em `channel_json`: o papel do bot no projeto, que vai no prompt dele
  naquele projeto.
- "Começa sem histórico" por papel: o bot recebe só o pedido e o diff, nunca a conversa (o revisor
  com olhos frescos).
- Delegação sem herança: uma opção no `channel_assign` para rodar numa sessão nova que recebe só o
  pedido.
- Higiene: sugerir um tópico novo quando o resumo do tópico já foi refeito várias vezes, ou quando a
  compactação para de ajudar (`INEFFECTIVE_COMPACTION_LIMIT`, `agent/context-compaction.ts:39`).

## Etapa 6: servidor remoto, web e celular

- Rotas em `src/main/team-api/`, o ramo `remote` dos handlers IPC, o cliente web
  (`src/renderer/src/features/web-client/`) e o celular (`apps/mobile`). A lista de tópicos e o
  filtro "espera você" cabem bem no celular.
- As worktrees ficam no disco do host.

## Testes e verificações

- Só testes E2E (`scripts/*-e2e.ts`, com relatório em `.openbot-build/`), mais os testes Vitest da
  migração (`AGENTS.md`, seção "Tests").
- Etapa 2: `bun run check:migrations`, o teste de paridade do esquema, o harness dos esquemas
  lançados, `bun run test:team-legacy-clients` e `bun run test:team-protocol-v10`.
- Cada PR leva um `changelog.d/<branch>.md`.

## Condições de PARE

- Depois de reiniciar o app no meio de um tópico, um bot não continua a sessão dele no diretório do
  projeto: pare e investigue antes de continuar a etapa 1.
- O harness de migração acusa uma linha perdida ou mudada sem `ROW_CHANGES`: pare. Não afrouxe a
  comparação.
- Um merge do upstream mexe em `channel-service.ts` ou `channel-store.ts` e conflita com os
  ganchos: resolva o merge antes de continuar.
- Uma mudança precisaria trocar o sentido de uma rota da Team API em uso: pare e use uma capacidade
  nova.
- A persona e o `CLAUDE.md` do repositório se anulam no prompt: pare e decida qual vale primeiro.

## Não confirmado

- O Codex lê o `AGENTS.md` do repositório a partir do cwd. É comportamento do CLI; não testei.
- Onde o Codex guarda as threads dele. Não está no código nem na documentação do repositório.
- `contextCompacted` (`channel-service.ts:2447`) recebe o id da sessão. O nome do argumento em
  `agent-service.ts:1254` é `threadId`; não conferi o que a compactação passa ali.

Confirmado na documentação do Claude Code em 2026-11-29: a sessão fica guardada pela pasta de
trabalho; com `settingSources` `project`, o Claude carrega o `CLAUDE.md`, o
`.claude/settings.json`, os hooks e as skills da pasta de trabalho; o `.worktreeinclude` existe.

## Alternativas rejeitadas

- **Threads dentro de tópicos (três níveis)**: uma conversa paralela é outro tópico.
- **Uma entidade Projeto separada do canal**: duplicaria equipe, líder, memórias, rotinas e Team API.
- **Mudar o cwd do chat próprio do bot**: o chat próprio continua no workspace do agente.
- **O reset total como único reset**: ele perde tudo. Fica como opção de menu.
