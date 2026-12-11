// SessionStart grava a árvore inicial; Stop impede encerrar com código alterado sem evals verdes.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { gitFile, readGitFile, treeHash } from '../../scripts/gate.mjs'

const input = JSON.parse(readFileSync(0, 'utf8'))
const base = `evals-base-${input.session_id}`

if (input.hook_event_name === 'SessionStart') {
  if (!existsSync(gitFile(base))) writeFileSync(gitFile(base), treeHash())
} else if (!input.stop_hook_active) {
  const now = treeHash()
  if (now !== readGitFile(base) && now !== readGitFile('evals-ok')) {
    console.log(JSON.stringify({
      decision: 'block',
      reason: 'O código mudou e os evals não passaram para esta versão. Rode `make -C starter evals`. Se falhar e você não puder corrigir agora, diga isso ao usuário com a saída do erro; nunca enfraqueça um eval para passar.',
    }))
  }
}
