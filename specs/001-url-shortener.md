# 001 — URL Shortener

Status: implementada
LLM: não

## Problema
Quem compartilha links precisa de uma versão curta e de saber quantas pessoas clicaram, quando e de onde vieram, numa página que possa ser enviada a outra pessoa.

## Requisitos e restrições
**Do enunciado** (`specs/problema/problema.md`)
- 1 hora ao vivo, repositório novo, stack livre e justificada.
- API para criar, redirecionar, listar e consultar estatísticas; página visual de analytics.
- Código de ~7 caracteres alfanuméricos; só `http://` e `https://`; URL inválida responde 400.
- Redirect 302, 404 se não existe, 410 se expirou. Cada acesso registra referrer, user-agent, IP e timestamp.
- Redis, no Docker, para o vínculo código → URL.
- Um comando para rodar, um para testar, README curto.

**Decidido pelo usuário**
- Redis é a fonte do vínculo código → URL e expiração. Postgres guarda metadados da listagem e cliques.
- Analytics e listagem são públicos, por código. O analytics mostra os totais e os metadados dos últimos cliques.
- IP completo, gravado no banco e exibido na tela, nos metadados de cada clique. Nunca em log.
- Telas: analytics e início com formulário e lista.

## Suposições
- Encurtar a mesma URL duas vezes gera dois códigos, cada um com suas estatísticas.
- Dias em UTC. "Últimos 30 dias" inclui hoje.
- `expiresAt` no passado é recusado com 400. O link expira quando `agora >= expiresAt`.
- Link expirado continua na listagem e no analytics; acesso que dá 404 ou 410 não conta como clique.
- Todo acesso conta, inclusive robôs e acessos repetidos.
- "Metadados" são os dados registrados por clique: data e hora, referrer (host), user-agent e IP. A tela mostra os 20 cliques mais recentes.
- URL com usuário embutido (`https://usuario@host`) é aceita, porque o enunciado só exige `http` ou `https` (decisão do usuário; risco no README).
- 404 e 410 do redirect respondem no JSON de erro padrão da API, sem página própria. Caminho que não tem 7 caracteres alfanuméricos não chega à API: é o 404 do site.

## Critérios de aceite

- [x] AC-001-1: dado uma URL `http` ou `https`, quando faço `POST /api/v1/shorten`, então recebo 201 com `shortCode` de 7 caracteres `[A-Za-z0-9]`, `shortUrl`, `originalUrl`, `createdAt` e `expiresAt` (`null` se não enviado); com URL vazia, sem host ou de outro esquema (`ftp:`, `javascript:`), ou `expiresAt` no passado, recebo 400.
- [x] AC-001-2: dado um link criado, quando acesso `GET /:code`, então recebo 302 com `Location` igual à URL original e o total de cliques sobe 1; código inexistente responde 404; link expirado responde 410 e não conta clique.
- [x] AC-001-3: dado dois links criados em sequência, quando faço `GET /api/v1/urls`, então o mais recente vem primeiro e cada item traz sua contagem de cliques, incluindo 0.
- [x] AC-001-4: dado um link com 3 cliques, 2 vindos de `https://exemplo.com/a` e 1 sem referrer, quando faço `GET /api/v1/stats/:code`, então recebo `totalClicks` 3, `clicksByDay` com 30 dias em ordem crescente (hoje com 3, os demais com 0) e `topReferrers` com `exemplo.com` 2 e `(direto)` 1, e `recentClicks` com os 3 cliques, do mais recente para o mais antigo, cada um com `clickedAt`, `referrer`, `userAgent` e `ip`; código inexistente responde 404.
- [x] AC-001-5: dado um link com cliques, quando abro `/analytics?code=<code>`, então vejo o total, os cliques por dia, os top referrers e os últimos cliques com data, referrer, user-agent e IP, e um botão que copia o endereço da página; sem cliques, vejo o estado vazio; com código inexistente, vejo "Link não encontrado".
- [x] AC-001-6: dado a tela inicial, quando envio uma URL válida, então vejo o link curto, e ele aparece no topo da lista com atalho para o analytics; com URL inválida, vejo a mensagem de erro ao lado do campo e nada é criado.

## Casos de borda
| Caso | Tratamento |
|---|---|
| Colisão de código, inclusive concorrente | `SET NX` no Redis; gera outro, até 5 tentativas, depois 503. Teste Go |
| Redis fora do ar | Criar e redirecionar respondem 503; `/health` também. Teste Go |
| Postgres fora do ar no redirect | Redireciona assim mesmo (limite de 500 ms) e registra o erro em log, sem IP. O clique se perde. Teste Go |
| Postgres falha ao criar | Remove a chave do Redis e responde 503. Teste Go |
| Campo ausente, tipo errado, URL acima de 2048 caracteres | 422 pelo schema |
| Referrer inválido | Conta como `(direto)` |
| Referrer ou user-agent muito longo | Cortado em 2048 e 512 caracteres antes de gravar |
| API fora do ar na tela | Estado de erro com "Tentar de novo" |
| Sem permissão | Não se aplica: não há login |

## Solução
`navegador → nginx (:3000)`, que envia `/api/` e `/[A-Za-z0-9]{7}` para a API em Go; o resto é o site estático. A API usa Redis para o vínculo e Postgres para metadados e cliques.

### Contrato da API
Erros no formato padrão da Huma (`application/problem+json`). Datas em RFC 3339, UTC.

| Método e rota | Entrada | Saída | Erros |
|---|---|---|---|
| `POST /api/v1/shorten` — cria link curto | `{ url: string (até 2048), expiresAt?: date-time }` | 201 `{ shortCode, shortUrl, originalUrl, createdAt, expiresAt: string \| null }` | 400, 422, 503 |
| `GET /:code` — redireciona | código no path | 302, `Location`, `Cache-Control: no-store` | 404, 410, 503 |
| `GET /api/v1/urls` — lista links | `limit` 1–100 (padrão 20), `offset` ≥ 0 (padrão 0) | 200 `{ items: [{ shortCode, shortUrl, originalUrl, createdAt, expiresAt, clicks }], total }` | 422, 503 |
| `GET /api/v1/stats/:code` — estatísticas | código no path | 200 `{ shortCode, shortUrl, originalUrl, createdAt, expiresAt, totalClicks, clicksByDay: [{ date: "AAAA-MM-DD", clicks }], topReferrers: [{ referrer, clicks }], recentClicks: [{ clickedAt, referrer, userAgent: string \| null, ip: string \| null }] }` | 404, 503 |
| `GET /api/v1/health` — já existe | — | 200 `{ status }`, agora checando Postgres e Redis | 503 |

- `clicksByDay`: sempre 30 itens. `topReferrers`: até 10, por host, do maior para o menor (empate em ordem alfabética). `recentClicks`: até 20, do mais recente para o mais antigo, com o referrer por host.
- Código fora do formato `[A-Za-z0-9]{7}` responde 404, não 422.

### Modelo de dados
**Redis** — `link:<code>` → `{"url": "...", "expiresAt": "..." | null}`, sem TTL. AOF com `appendfsync always`.

**Postgres** (`001_init.sql`)
- `links`: `id uuid PK DEFAULT uuidv7()`, `code text UNIQUE`, `original_url text`, `created_at timestamptz`, `expires_at timestamptz NULL`.
- `clicks`: `id uuid PK DEFAULT uuidv7()`, `code text REFERENCES links(code)`, `referrer text NULL`, `referrer_host text NULL`, `user_agent text NULL`, `ip inet NULL`, `clicked_at timestamptz`. Índice em `(code, clicked_at)`.

Criação: `SET NX` no Redis, depois `INSERT` em `links`. Redirect: `GET` no Redis, `INSERT` em `clicks`, 302.

### Infra
- `compose.yml`: serviço `redis` com volume e healthcheck, porta no host só em 127.0.0.1 e por variável (`REDIS_PORT`, padrão 6380); `make evals` usa outra porta.
- API: `REDIS_URL` e `PUBLIC_BASE_URL` (monta `shortUrl`; segue `WEB_PORT`).
- nginx: rota do código curto e `X-Forwarded-For` sobrescrito com `$remote_addr`. O Gin só confia em proxies de rede privada. No Docker local, o IP gravado pode ser o do gateway.
- `astro dev`: o mesmo proxy para o código curto.
- O teste Go de versionamento isenta só `GET /:code`.
- Dependência nova: `github.com/redis/go-redis/v9`, cliente oficial do Redis para Go. Só nos testes: `github.com/alicebob/miniredis/v2`, que prova o `SET NX` sem Docker.
- Dependências novas no front: `@fontsource/*` (fontes auto-hospedadas, exigência da CSP) e `react-day-picker` (calendário acessível no estilo da página).

### Telas e estados
- **Início `/`**: formulário (URL, expiração opcional), resultado com botão de copiar, lista com URL original, link curto, cliques, atalho para o analytics e "Carregar mais". Estados: carregando, vazio, erro, enviando.
- **Analytics `/analytics?code=…`**: URL original, link curto, total, gráfico de barras dos 30 dias com os valores também em texto acessível, tabela de referrers, tabela dos últimos cliques (data e hora, referrer, user-agent, IP), botão de copiar o endereço. Estados: carregando, sem cliques, não encontrado, erro.

## Fatias de entrega
1. **Núcleo e analytics**: criar, redirecionar com clique, estatísticas e a tela de analytics (fecha AC-001-1, 2, 4 e 5). Já permite a demo, criando o link pelo Swagger.
2. **Início**: listagem e tela inicial (fecha AC-001-3 e 6; substitui o smoke da tela do esqueleto). Se o tempo apertar, corta a tela (AC-001-6) e mantém `GET /api/v1/urls`, que o enunciado exige.

## Decisões e trade-offs
| Decisão | Motivo | Alternativa descartada |
|---|---|---|
| Go + Gin/Huma, Astro + React | Stack que o usuário domina; a documentação OpenAPI sai dos tipos | Next.js para tudo: menos peças, mas sem o esqueleto pronto |
| Redis para o vínculo | Pedido; o redirect é busca por chave e é o caminho quente | Só Postgres: funcionaria, com um banco a menos |
| Postgres para os cliques | Agregar por dia e por referrer é um `GROUP BY` | Contadores no Redis: perdem o dado bruto |
| Sem TTL no Redis | Com TTL a chave some e o 410 vira 404 | TTL igual a `expiresAt` |
| Rotas em `/api/v1/` | API versionada; o enunciado permite adaptar nomes | `/api/shorten` |
| `GET /:code` sem versão | O link curto precisa ser curto; continua documentado na OpenAPI | `/api/v1/r/:code` |
| 400 para URL inválida, 422 para schema | O enunciado exige 400; o 422 é o padrão da Huma para o resto | 422 para tudo |
| Clique gravado antes do 302 | Simples, e o total já está certo na demo | Fila assíncrona: melhor sob carga, próximo passo |
| `/analytics?code=` | O site é estático; o enunciado aceita equivalente | `/analytics/:code` com SSR |
| Referrer agrupado por host | A página é pública e a URL completa pode ter dado pessoal | URL completa |
| IP e user-agent visíveis na página pública | Decisão do usuário: o criador vê de onde vem cada acesso. Custo: como a lista é pública, qualquer pessoa com acesso ao serviço vê o IP e o user-agent dos últimos visitantes de todos os links. É dado pessoal (LGPD) | Só dados agregados na tela |
| Calendário próprio na expiração | O popup do `datetime-local` é do navegador e não aceita o tema; teclado e leitor de tela vêm da biblioteca | Input nativo: zero código, visual destoante |
| Código aleatório (`crypto/rand`) | 62⁷ ≈ 3,5 trilhões, não sequencial | Contador em base62: permite enumerar links. O ganho só vale quando a lista for restrita |

## Fora de escopo e próximos passos
- Login e dono do link: hoje, quem acessa o serviço vê a lista inteira. É a primeira coisa a resolver antes de produção.
- Restringir ao dono do link a visão do IP, anonimização e prazo de retenção (LGPD).
- Rate limit, bloqueio de URLs maliciosas, filtro de robôs.
- Gravação assíncrona de cliques, métricas e observabilidade.
- Código personalizado, editar e apagar link, página própria para 404 e 410.
