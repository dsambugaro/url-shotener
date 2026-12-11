import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { checkCommand, checkPath } from '../.claude/hooks/guard.mjs'
import { score } from '../starter/llm-evals/score.mjs'
import { missingEvals, needsLlmCases } from './gate.mjs'

test('AC concluído sem eval, ou só com skip, é cobrado', () => {
  const specs = [
    'Status: implementada\nAC-001-1 AC-001-2 AC-001-3',
    'Status: aprovada\n- [x] AC-002-1: feito\n- [ ] AC-002-2: próxima fatia',
    'Status: rascunho\n- [x] AC-003-1',
  ]
  const evals = ["test('AC-001-1 ok', f)\ntest.skip('AC-001-2 depois', f)"]
  assert.deepEqual(missingEvals(specs, evals), ['AC-001-2', 'AC-001-3', 'AC-002-1'])
})

test('guard bloqueia atalhos', () => {
  for (const c of ['git commit --no-verify -m "x"', 'git commit -nm "x"', 'rtk git commit -an', 'cd a && git -C b push --no-verify',
    'git push -f origin main', 'git push --force', 'git config core.hooksPath /dev/null', 'git -c core.hooksPath=x commit -m y'])
    assert.equal(checkCommand(c)?.[0], 'deny', c)
})

test('guard pede confirmação para descartar trabalho ou mexer nas travas', () => {
  for (const c of ['git reset --hard', 'git checkout .', 'git checkout -- a.go', 'git restore a.go', 'git clean -fd', 'git stash clear',
    "sed -i 's/a/b/' .githooks/pre-commit", 'echo {} > .claude/settings.json', 'rm -rf .claude/hooks', 'cp x scripts/gate.mjs'])
    assert.equal(checkCommand(c)?.[0], 'ask', c)
})

test('guard deixa passar o normal', () => {
  for (const c of ['git commit -m "fix: trata -n e --no-verify"', "git commit -m 'docs: x'", 'git push -n', 'git push --force-with-lease',
    'git config --get core.hooksPath', 'git log -n 3', 'make check', 'git restore --staged a.go', 'git checkout -b feat/x',
    'node scripts/gate.mjs fresh 2>&1', 'git diff .githooks/pre-commit', 'cat .claude/settings.json',
    `git commit -m "$(cat <<'EOF'\nfeat: x -n\n\nCo-Authored-By: a <a@b>\nEOF\n)"`])
    assert.equal(checkCommand(c), undefined, c)
})

test('guard protege travas e segredos', () => {
  assert.equal(checkPath('/p/.claude/settings.json')[0], 'ask')
  assert.equal(checkPath('/p/.githooks/pre-commit')[0], 'ask')
  assert.equal(checkPath('/p/starter/.env')[0], 'ask')
  assert.equal(checkPath('/p/starter/.env.example'), undefined)
  assert.equal(checkPath('/p/starter/api/main.go'), undefined)
})

test('commit-msg exige Conventional Commits', () => {
  const dir = mkdtempSync(join(tmpdir(), 'msg-'))
  const run = (msg) => {
    writeFileSync(join(dir, 'm'), msg)
    return spawnSync('sh', [new URL('../.githooks/commit-msg', import.meta.url).pathname, join(dir, 'm')]).status
  }
  for (const m of ['feat: x', 'fix(api)!: y\n\ncorpo\n\nCo-Authored-By: a <a@b>', '# comentário\nchore: z', 'Merge branch main'])
    assert.equal(run(m), 0, m)
  for (const m of ['ambiente inicial', 'feat:sem espaço', 'Feat: x', 'wip: x', 'feat: '])
    assert.equal(run(m), 1, m)
})

test('spec com LLM exige casos de eval de LLM', () => {
  assert.equal(needsLlmCases(['Status: aprovada\nLLM: sim']), true)
  assert.equal(needsLlmCases(['Status: rascunho\nLLM: sim', 'Status: implementada\nLLM: não']), false)
})

test('limite é por métrica; erro e execução vazia reprovam', () => {
  const run = (...checks) => ({ gradingResult: { componentResults: checks.map(([metric, pass]) => ({ pass, assertion: { metric } })) } })
  const limits = { safety: 1, correctness: 0.5 }
  assert.deepEqual(score([run(['correctness', true], ['safety', true]), run(['correctness', false])], limits).failures, [])
  assert.equal(score([run(['safety', false]), run(['correctness', true], ['correctness', true])], limits).failures.length, 1)
  assert.equal(score([{ error: 'x' }], limits).failures.length, 1)
  assert.equal(score([], limits).failures.length, 1)
  assert.equal(score([run(['outra', true])], limits).failures.length, 1)
})
