// PreToolUse: lembra o fluxo de design ao editar UI. Não bloqueia (a própria skill Hallmark edita esses arquivos).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const file = JSON.parse(readFileSync(0, 'utf8')).tool_input?.file_path ?? ''
if (/\.(astro|tsx|jsx|css|scss|html|vue|svelte)$/.test(file) && !/\.(test|spec)\.|node_modules/.test(file)) {
  const hasSystem = existsSync(join(process.env.CLAUDE_PROJECT_DIR ?? '.', 'DESIGN.md'))
  const rule = hasSystem
    ? 'Siga o DESIGN.md. Tela nova ou redesign: skill hallmark. Retoque: direto, preservando os tokens.'
    : 'Ainda não há DESIGN.md. Design de tela só pela skill hallmark (fiação de dados e lógica pode seguir).'
  console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: `${rule} Ver "Design do front" no CLAUDE.md.` } }))
}
