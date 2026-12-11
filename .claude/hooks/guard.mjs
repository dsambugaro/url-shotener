// PreToolUse: bloqueia atalhos que desligam as travas. PostToolUse: gofmt.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const GUARDED = String.raw`(\.githooks|\.claude/(hooks|settings)|scripts/gate\.mjs|specs/problema/)`
// Escrita via shell nas travas. shortcut: um script inline (python, node -e) escapa; é guarda-corpo, não sandbox.
const SHELL_WRITE = new RegExp(String.raw`(\b(rm|mv|cp|tee|chmod|truncate|ln)\b|\bsed\s+-\S*i|\bperl\s+-\S*i).*${GUARDED}|>\s*["']?[^\s"'|;&]*${GUARDED}`)
// Como o commit só acontece a pedido, estes apagam trabalho sem volta.
const DISCARDS = /\breset\b.*\s--hard\b|\bcheckout\b.*\s(--|\.)(\s|$)|\brestore\b(?!.*--staged)|\bclean\b.*\s-[a-zA-Z]*f|\bstash\s+(drop|clear)\b/

export function checkCommand(command) {
  // Texto entre aspas (mensagens de commit) não é flag.
  const bare = command.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""')
  let ask
  for (const part of bare.split(/&&|\|\||[;|\n]/)) {
    if (!/\bgit\b/.test(part)) continue
    if (/core\.hookspath/i.test(part) && !/--get\b/.test(part)) return ['deny', 'Não altere core.hooksPath.']
    if (DISCARDS.test(part)) ask = ['ask', 'Este comando descarta trabalho não commitado.']
    const verb = part.match(/\b(commit|push)\b(.*)/)
    if (!verb) continue
    const [, name, args] = verb
    if (/--no-verify\b/.test(args) || (name === 'commit' && /\s-[a-zA-Z]*n[a-zA-Z]*(?=\s|$)/.test(args)))
      return ['deny', 'Hooks de git não podem ser pulados (--no-verify). Corrija o que falhou.']
    if (name === 'push' && /\s(--force|-[a-zA-Z]*f[a-zA-Z]*)(?=\s|$)/.test(args))
      return ['deny', 'Push forçado bloqueado.']
  }
  if (!ask && command.split(/&&|\|\||[;\n]/).some((part) => SHELL_WRITE.test(part)))
    ask = ['ask', 'Este comando altera arquivos das travas do projeto.']
  return ask
}

export function checkPath(path) {
  if (/\/specs\/problema\/(?!\.gitkeep)/.test(path) && existsSync(path))
    return ['deny', 'O enunciado original não pode ser editado.']
  if (/\/(\.githooks|\.claude\/hooks)\/|\/\.claude\/settings[^/]*\.json$|\/scripts\/gate\.mjs$/.test(path))
    return ['ask', 'Este arquivo faz parte das travas do projeto.']
  if (/\/\.env(\.(?!example$)[^/]*)?$/.test(path)) return ['ask', 'Arquivo de segredos.']
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { hook_event_name, tool_name, tool_input = {} } = JSON.parse(readFileSync(0, 'utf8'))
  const path = tool_input.file_path ?? ''
  if (hook_event_name === 'PostToolUse') {
    if (path.endsWith('.go')) {
      // Erro de sintaxe aparece no `make check`; aqui só formatamos.
      try { execFileSync('gofmt', ['-w', path], { stdio: 'ignore' }) } catch {}
    }
  } else {
    const result = tool_name === 'Bash' ? checkCommand(tool_input.command ?? '') : checkPath(path)
    if (result) {
      console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: result[0], permissionDecisionReason: result[1] } }))
    }
  }
}
