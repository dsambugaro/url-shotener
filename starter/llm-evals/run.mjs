import { spawnSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { score } from './score.mjs'

process.chdir(import.meta.dirname)
const config = process.argv[2]
rmSync('results.json', { force: true })

// Repetir mede a variação do modelo.
const run = spawnSync('pnpm', ['exec', 'promptfoo', 'eval', '-c', config, '--no-cache', '--no-share', '--no-table',
  '--repeat', process.env.LLM_EVAL_REPEAT ?? '3', '-o', 'results.json'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    // Sigilo: nada de telemetria, compartilhamento ou geração remota; histórico fica nesta pasta.
    PROMPTFOO_DISABLE_TELEMETRY: '1',
    PROMPTFOO_DISABLE_UPDATE: '1',
    PROMPTFOO_DISABLE_SHARING: '1',
    PROMPTFOO_DISABLE_REMOTE_GENERATION: 'true',
    PROMPTFOO_CONFIG_DIR: `${import.meta.dirname}/.promptfoo`,
  },
})
// 100 = algum caso falhou; quem decide é o limite por métrica.
if (run.status !== 0 && run.status !== 100) process.exit(run.status ?? 1)

const { results } = JSON.parse(readFileSync('results.json', 'utf8')).results
const { scores, failures } = score(results, JSON.parse(readFileSync('thresholds.json', 'utf8')))
console.table(scores)
if (failures.length) {
  console.error(`Evals de LLM reprovados:\n- ${failures.join('\n- ')}`)
  process.exit(1)
}
