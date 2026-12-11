# Jusbrasil — teste prático

## Como rodar
Requer Docker.

```sh
cd starter
make up      # http://localhost:3000
make setup   # dependências e hooks de git (requer Go 1.26+, Node 24, pnpm)
make evals   # testes, lint e critérios de aceite
make down
```

## Documentação da API

`make -C starter run` prepara e sobe tudo; `make -C starter down` para. Com a stack no ar: Swagger UI em http://localhost:3000/api/v1/docs e spec em http://localhost:3000/api/v1/openapi.json (com `make api`, porta 8090). Cópia versionada em `starter/api/openapi.yaml`.

A página do Swagger UI baixa os scripts de uma CDN e precisa de internet; a spec não.

## Solução
<!-- preencher: o que foi feito, link para a spec, decisões e trade-offs, como foi testado, o que ficou de fora -->
