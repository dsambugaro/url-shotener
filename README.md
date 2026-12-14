# URL Shortener

Cria links curtos, redireciona registrando cada clique e mostra os números numa página que pode ser compartilhada.

## Como rodar
Requer Docker, Go 1.26+, Node 24 e pnpm.

```sh
cd starter
make run     # instala as dependências e sobe tudo em http://localhost:3000
make evals   # lint, testes unitários e testes de aceite numa stack isolada
make down    # para
```

Só com Docker, sem Go nem Node: `make up`. Se já existir um volume de uma versão anterior, rode `make reset-db` antes (apaga os dados locais).

## Demo
1. Abra http://localhost:3000 e encurte uma URL.
2. Clique no link curto algumas vezes.
3. Abra "Analytics" na lista. "Copiar endereço desta página" gera o link para compartilhar.

## API
| Rota | O que faz |
|---|---|
| `POST /api/v1/shorten` | Cria o link curto |
| `GET /:code` | Redireciona (302) e registra o clique; 404 se não existe, 410 se expirou |
| `GET /api/v1/urls` | Lista os links, com a contagem de cliques |
| `GET /api/v1/stats/:code` | Total, cliques por dia, top referrers e últimos cliques |

Swagger UI em http://localhost:3000/api/v1/docs (precisa de internet para carregar os scripts) e cópia da OpenAPI em [`starter/api/openapi.yaml`](starter/api/openapi.yaml).

## Stack e motivos
- **Go (Gin + Huma):** binário pequeno e bom para o redirect, que é o caminho quente. A OpenAPI sai dos tipos.
- **Redis:** guarda código → URL. O redirect é uma busca por chave. Grava em disco a cada escrita (AOF) e não usa TTL, porque a chave sumiria e o 410 viraria 404.
- **PostgreSQL:** guarda os links e os cliques. Agregar por dia e por origem é um `GROUP BY`.
- **Astro + React:** páginas estáticas, com React só onde há interação.

As decisões, com as alternativas descartadas, estão na [spec](specs/001-url-shortener.md).

## Comportamentos que vale conhecer
- Se o Postgres cair, o redirect continua e o clique se perde. Se o Redis cair, criar e redirecionar respondem 503.
- Os dias são contados em UTC.
- O link curto só aceita `GET`; `HEAD` (`curl -I`) responde 404. Use `curl -i`.
- No Docker local, o IP registrado é o do gateway da rede, não o da sua máquina.

## Limites e próximos passos
- **Não há login.** Qualquer pessoa com acesso ao serviço vê a lista, as URLs originais e o IP e o user-agent dos últimos visitantes de todos os links. IP é dado pessoal (LGPD). Antes de produção: dono do link, acesso restrito, anonimização e prazo de retenção.
- O Redis não tem senha e o Postgres usa `app/app`: credenciais só de desenvolvimento, com portas presas em 127.0.0.1.
- Rate limit, bloqueio de URLs maliciosas e filtro de robôs. Hoje uma URL com usuário embutido (`https://google.com@outro.com`) é aceita: pode enganar quem lê e, com senha, a expõe na lista.
- Gravação assíncrona de cliques, métricas e observabilidade.
- Paginação por cursor: com offset, links novos deslocam as páginas do "Carregar mais".
