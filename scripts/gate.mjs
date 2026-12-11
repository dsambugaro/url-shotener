// Gate de evals. `coverage`: todo AC de spec aprovada tem eval. `stamp`/`fresh`: marca e confere a árvore que passou.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(import.meta.url), '../..')
const CODE_PATHS = ['starter', 'specs', 'scripts']

function git(args, { cwd = root, index } = {}) {
  const env = { ...process.env }
  // Dentro de um hook o git exporta o repo atual; sem limpar, `cwd` seria ignorado.
  if (cwd !== root) delete env.GIT_DIR, delete env.GIT_WORK_TREE
  if (index) env.GIT_INDEX_FILE = index
  return execFileSync('git', args, { cwd, env, encoding: 'utf8' }).trim()
}

function hashOf(cwd, paths) {
  const index = join(tmpdir(), `gate-index-${process.pid}`)
  try {
    git(['add', '-A', '--', ...paths], { cwd, index })
    return git(['write-tree'], { cwd, index })
  } finally {
    rmSync(index, { force: true })
  }
}

export function treeHash() {
  const own = hashOf(root, [...CODE_PATHS.filter((p) => existsSync(join(root, p))), ':!specs/problema'])
  // Repositório clonado numa subpasta (o código "deles") também invalida o carimbo.
  const nested = readdirSync(root).filter((d) => d !== '.git' && existsSync(join(root, d, '.git')))
  return [own, ...nested.sort().map((d) => hashOf(join(root, d), ['.']))].join(' ')
}

export const gitFile = (name) => resolve(root, git(['rev-parse', '--git-path', name]))
export const readGitFile = (name) => (existsSync(gitFile(name)) ? readFileSync(gitFile(name), 'utf8') : '')

export function missingEvals(specs, evals) {
  // Implementada cobra todos; aprovada só os marcados [x], para permitir commit por fatia.
  const required = specs.flatMap((s) => {
    const status = s.match(/^Status:\s*(\w+)/im)?.[1].toLowerCase()
    const pattern = status === 'implementada' ? /AC-\d{3}-\d+/g : status === 'aprovada' ? /(?<=^\s*- \[x\] )AC-\d{3}-\d+/gim : null
    return (pattern && s.match(pattern)) || []
  })
  // Só `test(` conta: test.skip e test.fixme não provam nada.
  const covered = new Set(evals.flatMap((e) => [...e.matchAll(/\btest\(\s*['"`](AC-\d{3}-\d+)/g)].map((m) => m[1])))
  return [...new Set(required)].filter((id) => !covered.has(id))
}

export const needsLlmCases = (specs) =>
  specs.some((s) => /^Status:\s*(aprovada|implementada)/im.test(s) && /^LLM:\s*sim/im.test(s))

function readAll(dir, pattern) {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { recursive: true })
    .filter((f) => pattern.test(f))
    .map((f) => readFileSync(join(dir, f), 'utf8'))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const cmd = process.argv[2]
  if (cmd === 'coverage') {
    const specs = readAll(join(root, 'specs'), /^\d{3}-.*\.md$/)
    if (needsLlmCases(specs) && !existsSync(join(root, 'starter/llm-evals/cases.yaml'))) {
      console.error('Spec com `LLM: sim` sem starter/llm-evals/cases.yaml.')
      process.exit(1)
    }
    const missing = missingEvals(
      specs,
      readAll(join(root, 'starter/web/evals'), /\.spec\.ts$/),
    )
    if (missing.length) {
      console.error(`Critérios de aceite sem eval: ${missing.join(', ')}`)
      process.exit(1)
    }
  } else if (cmd === 'stamp') {
    writeFileSync(gitFile('evals-ok'), treeHash())
  } else if (cmd === 'fresh') {
    if (readGitFile('evals-ok') !== treeHash()) {
      console.error('Evals não passaram para o código atual. Rode: make -C starter evals')
      process.exit(1)
    }
  } else {
    console.error('uso: gate.mjs coverage|stamp|fresh')
    process.exit(2)
  }
}
