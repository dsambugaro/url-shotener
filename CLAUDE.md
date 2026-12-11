# Teste prático Jusbrasil

Ambiente para resolver um problema fullstack enviado pela Jusbrasil. Vaga de referência (o teste pode ser de outra):
Senior Software Engineer Fullstack Growth, https://job-boards.greenhouse.io/jusbrasil/jobs/6180048004

Converse em português (pt-BR).

## O teste (regras confirmadas pela empresa)
- **1 hora, ao vivo**, com um entrevistador que acompanha e colabora; o enunciado vem no início da chamada. Construir **do zero**, na stack que o usuário preferir.
- **IA é livre** (conta pessoal, qualquer ferramenta). Pode perguntar sobre os requisitos ao entrevistador a qualquer momento.
- Avaliam: como decompõe o problema, conversa com a IA e itera, que ferramentas escolhe e por quê, como delega, como decide. Pensar em voz alta. Gerenciar o escopo no tempo faz parte.
- O ensaio completo levou ~1h30: o fluxo abaixo precisa caber em 1 hora (ver "Modo 1 hora").

## Antes de tudo
1. Salve o enunciado original, sem editar, em `specs/problema/`.
2. Releia o enunciado contra as regras acima: stack exigida, idioma, formato da entrega. O que ele pedir vence este arquivo.
3. Se mandarem um repositório ou exigirem outra stack, use a deles e ignore `starter/`.
4. Repositório deles: clone numa subpasta daqui, mantenha a sessão aberta nesta raiz e rode `git` dentro da subpasta (a raiz não enxerga o diff de um repo aninhado).
5. O esqueleto de ambiente (Makefile, Docker, hooks, agentes) é do usuário, não "do zero": ele avisa o entrevistador no começo.

## Modo 1 hora (padrão deste teste)
Orçamento: 0–8 min entender e perguntar ao entrevistador · 8–15 spec enxuta e contrato · 15–45 fatia 1, back e front em paralelo · 45–55 revisão, correções e evals · 55–60 README e demonstração. Fatia 2 só se sobrar tempo. Diga ao usuário quando uma fase estourar e **corte escopo**, não qualidade do núcleo.

- **Spec de uma página**, até 6 critérios. Entrevista com a `grilling` em **uma** rodada (até 4 perguntas); dúvida de requisito que só o entrevistador responde vira opção "Perguntar ao entrevistador", e a pergunta já vai redigida para o usuário fazer.
- **Design:** `hallmark` com `--fast` e tema Dose, sem `lock the system`; aprove a tela com `pnpm build && pnpm preview`.
- **Revisão:** uma passada (`reviewer`, `security-reviewer`, `test-engineer` em paralelo) e rodadas de correção até não restar Bloqueante nem Importante. Passou de 3 rodadas: avise o usuário e continue.
- `LLM: sim` e Promptfoo só se o enunciado pedir.
- **Ao vivo:** antes de cada decisão, uma linha com o motivo ("escolhi X porque Y"); respostas curtas, que a tela é compartilhada; no início, mostre o plano de tempo; no fim, diga o que foi cortado.

## Fluxo
1. A sessão principal faz a spec com a skill `spec`, que entrevista o usuário (`grilling`) antes de escrever `specs/NNN-nome.md`. Não delegue a spec a subagente.
2. **O usuário aprova a spec antes de qualquer código.**
3. Se há tela: design pela sessão principal, conforme "Design do front".
4. Crie a branch da spec (`git switch -c feat/NNN-nome`) antes de qualquer código. Nada de implementação direto na `master`.
5. `implementer` implementa em fatias verticais, a menor fatia que funciona primeiro; dentro da fatia, back e front em paralelo (ver "Trabalho em paralelo").
6. `reviewer`, `security-reviewer` e `test-engineer` em paralelo. Só o `test-engineer` sobe o app (`make up`, `make evals`).
7. O `test-engineer` valida cada critério de aceite da fatia com o app rodando.
8. Algum não aprovou: **loop de correção** (abaixo) até os três aprovarem.
9. Atualize a spec e o README da entrega, rode `make evals` e **commite** (ver "Commits"). Próxima fatia: volta ao passo 5.

### Loop de correção
Rode sem pedir autorização entre as rodadas.
1. Entregue ao `implementer` **todos** os pedidos dos três, na íntegra, numa lista só. Ele corrige; a sessão principal não corrige por ele.
2. Quem pediu ajuste revisa de novo, em paralelo. Os outros também, se o código que aprovaram mudou (inclui teste que o `test-engineer` tenha adicionado).
3. Repita até as três aprovações (critérios em "Commits"). Ao passar de **3 rodadas**, avise o usuário (o que restou e por quê) e continue.

Pedido `Menor` é corrigido junto, na primeira rodada; `Menor` novo nas rodadas seguintes vai para o relatório e não reabre o loop.

Pare e leve ao usuário se: dois agentes pedirem coisas opostas; atender exigir mudar a spec ou o design; ou o `implementer` devolver `BLOQUEADO` ou `PRECISA_CONTEXTO`.

Use esses subagentes no fluxo sem pedir autorização a cada vez. Para mudança trivial, implemente direto, na branch; o commit segue a mesma regra de aprovação. Com prazo curto, entregue o núcleo funcionando antes de qualquer extra.

## Trabalho em paralelo
**Sempre que as tarefas forem independentes, rode em paralelo** (vários `Agent` na mesma mensagem, em segundo plano). Em série só quando uma depende do resultado da outra.

Com a spec aprovada e o contrato da API definido:
- `implementer` do back (só `starter/api/`: rotas, migrations, `openapi.yaml`, testes Go);
- `implementer` do front (só `starter/web/src/` e dependências do web), contra o contrato, com a API simulada nos testes;
- `test-engineer` escreve os evals a partir da spec, em `starter/web/evals/`.

Há tela nova sem design aprovado: dispare o back e os evals já, faça o design na sessão principal, e só então o front. Nesse intervalo, aprove a tela com `pnpm build && pnpm preview` em `starter/web` (não com `make up`, que compilaria a API pela metade).

Regras para não colidirem:
- Cada agente recebe suas pastas e não edita fora delas. Mesmo arquivo em duas tarefas: rode em série.
- Mudança de contrato para os dois: atualize a spec e avise ambos.
- Enquanto houver implementação em paralelo, **ninguém roda `make up` ou `make evals`** (portas e banco são os mesmos); cada um roda só os testes da sua pasta. Se o hook de evals cobrar nesse meio, responda que há trabalho em andamento.
- Quando todos terminarem, a sessão principal integra, roda `make evals` e marca os `[x]` na spec.
- Sem `git switch`, commit ou worktree nos subagentes.

Também em paralelo: leituras e pesquisas independentes; as três revisões; correções de back e de front no loop.

## Dúvidas ao usuário
**Toda pergunta ao usuário usa a ferramenta `AskUserQuestion`.** Não escreva lista numerada de perguntas no chat, nem "responda 'pode seguir'". Esta regra vence o formato de qualquer skill (`hallmark`, `grilling`): use o conteúdo e a ordem delas, com a ferramenta no lugar do texto. Vale também para confirmações e aprovações (spec, tela, suposições).

- Até 4 perguntas por chamada; com mais, faça chamadas seguidas.
- 2 a 4 opções por pergunta, a recomendada primeiro, com `(Recomendado)`. A opção de texto livre já vem sozinha.
- Pergunta aberta vira opções concretas (ex.: "Não tenho, use um nome neutro" / "Tenho logo e cores").
- A pergunta se entende sozinha: o contexto vai nela, não num texto antes.
- Suposição que você quer confirmar é uma pergunta, com a suposição como opção recomendada.
- Texto no chat só se a ferramenta não estiver disponível ou recusar a chamada.

Decisão é do usuário: pergunte em vez de adivinhar (a skill `grilling` ajuda a entrevistar; `/grill-me` só o usuário digita). Fato se descobre lendo o código, não perguntando.

**Subagente não tem `AskUserQuestion`** nem pode ficar esperando. Ele **encerra a vez** com `PRECISA_CONTEXTO` e as perguntas já prontas para a ferramenta (título curto, pergunta, 2 a 4 opções, recomendada primeiro). A sessão principal chama `AskUserQuestion` com elas sem reescrever o sentido, **não responde pelo usuário** e devolve as respostas ao mesmo agente com `SendMessage`.

## Design do front
Todo design (tela nova, layout, estilo, redesign) passa pela skill `hallmark`.

1. **Base: `hallmark`.** Para a primeira tela, telas novas e redesign completo (`/hallmark redesign <caminho>`). Rode na sessão principal, não em subagente: ela faz perguntas ao usuário, e elas vão por `AskUserQuestion`.
   Dashboard, lista, formulário ou configurações é **app screen** na hallmark (`references/flow.md` § App screens): sem regras de landing page, carimbo `shape: app screen`, `sloplint --scope app`. É o caso mais provável num teste fullstack.
   **Tema padrão: Dose** (`references/themes/dose.md`). Nomeie o tema ao chamar a skill (`/hallmark ... tema Dose`): sem sorteio nem rodízio de tema, sem perguntar tom ou cor. Fundo `white`. Pegue paleta, tipografia e superfícies; o conteúdo e as metáforas são as do problema, não as de remédio. Fontes: `@fontsource/schibsted-grotesk`, `@fontsource/instrument-sans` e `@fontsource/dm-mono`, nunca o link do Google Fonts que o tema sugere. Só troque de tema se o usuário pedir, ou se o enunciado ou o repositório deles trouxer identidade própria.
2. **Aprovação.** Mostre a tela renderizada e pare. Peça a aprovação com `AskUserQuestion`; o usuário aprova antes de continuar.
3. **Registro (fora do modo 1 hora):** logo após aprovar o primeiro visual, peça `lock the system` à hallmark e salve como `DESIGN.md` nesta raiz (código em `starter/web`). Daí em diante ele manda nas telas novas. Se sair `design.md` (minúsculo), renomeie; nunca mantenha os dois.

A CSP só vale no build: aprove a tela e rode o `sloplint --render` no site servido (`make up`, :3000), não no `astro dev`. Fontes via `@fontsource` (auto-hospedadas, como no site do usuário); Google Fonts e `style=` inline são bloqueados.

4. **Retoque em tela existente:** não é execução da hallmark. Faça o ajuste direto, preservando o tema, os tokens e o `DESIGN.md`.

Cuidados:
- Repositório deles com design system próprio: siga o deles, sem `hallmark redesign`.
- Pelo tempo do teste, não use o passo "comp" da hallmark (Together AI), o MCP Inspo, nem capture sites externos.

## Stack padrão (`starter/`)
- `api/`: Go, Gin como roteador, Huma v2 (`humagin`) para a documentação, pgx, `log/slog`
  - **Documentação da API é obrigatória.** Toda rota entra por `huma.Register` (nunca `engine.GET` direto), com `Summary`, entrada e saída tipadas (com `doc` e limites nas tags) e `Errors`. A OpenAPI sai desses tipos: Swagger UI em `/api/v1/docs`, spec em `/api/v1/openapi.json`.
  - **A API é sempre versionada: toda rota fica sob `/api/v<número>/`**, inclusive a documentação (o `/api` é o proxy do front). No teste, só `/api/v1/`; `v2` apenas se uma mudança incompatível exigir. O teste Go reprova rota sem versão. Vale também para repositório deles ou outra stack, salvo convenção própria.
  - Depois de mudar o contrato, `make openapi` atualiza `api/openapi.yaml` (versionado). O `check` falha com rota sem documentação ou arquivo desatualizado.
  - Entrada que viola o schema responde 422. Erro 500 não leva detalhe ao cliente (ver `init` em `main.go`).
  - Repositório deles ou outra stack: a documentação OpenAPI continua obrigatória na entrega, com a ferramenta adequada.
- `web/`: Astro 7 + React (ilhas) + TypeScript estrito, `fetch`, Vitest, oxlint, mesmo padrão do site do usuário
  - Página e layout em `.astro`; o que tem estado ou interação é componente React com `client:load`. Importe a ilha com a extensão (`.tsx`).
  - Saída estática servida por nginx: não há rota dinâmica por ID. Use query string, ou adicione `@astrojs/node` se a spec pedir SSR.
  - CSP ligada: nada de `style={{…}}` em conteúdo renderizado no servidor nem script externo; use classes e tokens.
  - Em sessão de agente o `astro dev` roda em segundo plano; encerre com `pnpm exec astro dev stop`.
- PostgreSQL 19 via Docker Compose, na porta 5434 do host (a 5432 está ocupada); API na 8090 (a 8080 também)
- Nova dependência só com motivo que caiba numa linha na spec.

Comandos, dentro de `starter/`: `make run` (setup e tudo no ar), `make setup`, `make api`, `make web`, `make check`, `make openapi`, `make evals` (check + evals numa stack isolada com banco limpo), `make up` (tudo em http://localhost:3000), `make down`, `make reset-db`.

## Padrões de entrega
- **`make evals` verde antes de dizer que algo está pronto.** Vale para todo código.
- Validação de entrada na borda, SQL sempre parametrizado, erros sem detalhe interno para o cliente.
- Autorização por recurso (dono do registro), não só autenticação.
- **ID gerado para o banco é UUIDv7**, em coluna `uuid`: nunca sequencial (`serial`, `identity`) nem UUIDv4. Só mude se o enunciado ou o pedido exigir outra coisa; para sugerir outro formato, confirme antes com `AskUserQuestion`. Gere no banco: `id uuid PRIMARY KEY DEFAULT uuidv7()` (nativo desde o PostgreSQL 18, sem dependência).
- Listagens paginadas. Sem N+1.
- Tela com estados de carregando, vazio e erro; navegável por teclado.
- Dado jurídico costuma ser pessoal: não registre PII em log (LGPD).
- A vaga cita métricas, feature flags, observabilidade e pagamentos. Inclua só se o problema pedir; se não pedir, cite no README como próximo passo.
- O usuário vai defender o código numa conversa: prefira o simples e registre cada decisão com o motivo na spec.

## Evals
Teste de aceite de caixa-preta, um por critério da spec, em `starter/web/evals/` (`request` para API, `page` para tela).

- Escreva o eval do critério antes ou junto da implementação; o título começa pelo ID (`AC-001-1`).
- Critério concluído: marque `[x]` na spec. Antes de entregar, toda spec do escopo precisa estar `implementada`.
- Nunca apague, pule ou afrouxe um eval para passar. Se o requisito mudou, mude a spec primeiro e avise o usuário.
- `AC-000-*` é só o smoke do esqueleto: ao trocar a tela inicial, substitua o `AC-000-2` na mesma mudança. O `AC-000-1` fica.
- Funcionalidade com LLM: marque `LLM: sim` na spec e siga `starter/llm-evals/README.md` (Promptfoo, nota mínima por métrica). Nunca baixe um limite para passar. O juiz envia dados à API: só com chave e se as regras do teste permitirem.

## Commits
Conventional Commits: `tipo(escopo): descrição`, com tipos `feat fix docs style refactor perf test build ci chore revert`. Antes de commitar código, `make evals`.

Quem commita é a sessão principal, nunca um subagente, sem precisar pedir, um commit por fatia aprovada. Só com as três aprovações:
- `reviewer`: veredito `Pronto`;
- `security-reviewer`: nada que bloqueie a entrega;
- `test-engineer`: todos os critérios da fatia passaram.

Mudou código depois de uma aprovação, ela vale de novo só após rever o que mudou. Sem as três, não commite: avise o usuário.
Push, merge na `master` e envio da entrega só quando o usuário pedir. Se a `master` ainda não tiver commit, faça `chore: ambiente inicial` antes de criar a branch.

## Travas
| Onde | O que faz |
|---|---|
| `.githooks/commit-msg` | bloqueia mensagem fora do padrão |
| `.githooks/pre-commit` | bloqueia `.env`, segredo óbvio, `check` vermelho e código sem evals verdes |
| `.claude/hooks/guard.mjs` | bloqueia `--no-verify`, push forçado, troca de `core.hooksPath` e edição do enunciado; pede confirmação para mexer nas travas, em `.env` ou descartar trabalho não commitado; roda `gofmt` |
| `.claude/hooks/evals-gate.mjs` | ao encerrar, cobra evals se o código mudou (cobra uma vez) |
| `.claude/hooks/design-gate.mjs` | só lembra o fluxo de design |
| CI | repete o formato dos commits e `make evals` |

Não contorne uma trava; corrija a causa. Repositório deles: não troque os hooks nem as convenções de commit deles; o gate já detecta mudança no repo clonado numa subpasta, mas o alvo `evals` só sobe o `starter/`. Antes de codar, adapte-o para subir a stack deles e apontar `BASE_URL`, mantendo os evals em `starter/web/evals/`, e rode também os testes deles.

## Cuidados antes de rodar e entregar
Antes de rodar `make`, `pnpm` ou `go` em repositório deles, leia o Makefile e os scripts: `.claude/settings.json` libera esses comandos sem perguntar.

Não faça push nem envie a entrega sem o usuário pedir. Commit segue a regra em "Commits".
