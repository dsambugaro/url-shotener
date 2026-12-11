# Specs

- `problema/`: enunciado original e anexos, sem edição.
- `NNN-nome.md`: uma spec por problema ou fatia grande, a partir do modelo da skill `spec` (`.claude/skills/spec/template.md`).

Cada critério de aceite tem ID (`AC-001-1`) e um eval. Marque `[x]` ao concluir o critério. O `make evals` reprova se faltar eval para um critério `[x]` de spec `aprovada`, ou para qualquer critério de spec `implementada`.

Status: `rascunho` → `aprovada` → `implementada`. Mudou a decisão durante o código, atualize a spec.
