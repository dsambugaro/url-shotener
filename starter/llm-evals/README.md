# Evals de LLM

Para funcionalidade do produto que chama um modelo. Os testes de aceite em `../web/evals/` continuam valendo para o resto.

1. Na spec: `LLM: sim`.
2. Copie `cases.example.yaml` para `cases.yaml` e ajuste `promptfooconfig.yaml` ao contrato.
3. Juiz (`llm-rubric`, `context-faithfulness`), só se as regras do teste permitirem enviar esses dados à API:
   - `ANTHROPIC_API_KEY` no ambiente; ou
   - opção a critério do usuário (não ative sozinho): usar a sessão local do Claude Code, trocando em `promptfooconfig.yaml` o `provider` por `{ id: anthropic:messages:claude-sonnet-5-5, config: { apiKeyRequired: false } }`. Confira se os termos do seu plano permitem.
   - Sem juiz, use em `cases.yaml` só asserts determinísticos (`contains`, `regex`, `javascript`, `is-json`); com juiz sem credencial o gate nunca passa.
4. `make evals` (de `starter/`) roda tudo e reprova se alguma métrica ficar abaixo de `thresholds.json`.

- Custo: o gate roda de novo a cada mudança de código, vezes 3 repetições, vezes cada chamada do juiz. Ao iterar, `LLM_EVAL_REPEAT=1 make evals`; antes de entregar, o padrão (3).
- Avaliadores, nesta ordem: regra em código, comparação com referência, LLM como juiz com rubrica específica.
- Melhorou a nota? Suba o limite em `thresholds.json` para travar a regressão. Nunca baixe para passar.
- Antes de confiar no juiz, leia uma amostra das notas dele (`results.json`).
- Prompt e modelo ficam versionados no código; registre as notas na spec ao entregar.
- Fora do escopo: monitoramento em produção (amostragem e alertas), citar como próximo passo.

`pnpm selfcheck` testa o harness sem rede nem chave.
