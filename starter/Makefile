export DATABASE_URL ?= postgres://app:app@localhost:5434/app?sslmode=disable
export REDIS_URL ?= redis://localhost:6380/0
# No desenvolvimento o link curto passa pelo proxy do `make web` (astro dev).
export PUBLIC_BASE_URL ?= http://localhost:4321
export ASTRO_TELEMETRY_DISABLED = 1
# 8090 no host: a 8080 está ocupada nesta máquina.
export ADDR ?= :8090
export API_URL ?= http://localhost:8090

.PHONY: run setup db api web check evals openapi hooks up down reset-db

# Do zero ao app no ar (precisa do Docker rodando). Para parar: make down.
run: setup up
	@printf '\nTela     http://localhost:3000\nSaúde    http://localhost:3000/api/v1/health\nSwagger  http://localhost:3000/api/v1/docs\nOpenAPI  http://localhost:3000/api/v1/openapi.json\n'

setup: hooks
	cd api && go mod download
	cd web && pnpm install && pnpm exec playwright install chromium

db:
	docker compose up -d --wait db redis

api: db
	cd api && go run .

web:
	cd web && pnpm dev

check:
	node --test ../scripts/*.test.mjs
	cd api && test -z "$$(gofmt -l .)" && go vet ./... && go test -race ./...
	cd web && pnpm lint && pnpm test && pnpm build

# Regrava api/openapi.yaml; o `check` falha se ele estiver desatualizado.
openapi:
	cd api && UPDATE_OPENAPI=1 go test -count=1 -run OpenAPIFile .

up:
	docker compose up -d --build --wait

down:
	docker compose down

reset-db:
	docker compose down -v

hooks:
	git config core.hooksPath .githooks

# Stack isolada e banco limpo: reproduzível e sem tocar nos dados de desenvolvimento.
evals: export COMPOSE_PROJECT_NAME = evals
evals: export DB_PORT = 5544
evals: export REDIS_PORT = 6480
evals: export API_PORT = 8180
evals: export WEB_PORT = 3100
evals: check
	node ../scripts/gate.mjs coverage
	trap 'docker compose down -v' EXIT; docker compose down -v && docker compose up -d --build --wait && export BASE_URL=http://localhost:3100 && (cd web && pnpm evals --forbid-only) && if [ -f llm-evals/cases.yaml ]; then cd llm-evals && pnpm install --frozen-lockfile && pnpm eval; fi
	node ../scripts/gate.mjs stamp
