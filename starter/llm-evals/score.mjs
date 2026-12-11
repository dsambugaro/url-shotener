// Taxa de acerto por métrica. Uma média geral esconderia uma falha de segurança no meio de muitos acertos.
export function score(results, thresholds) {
  const totals = {}
  const failures = []
  let errors = 0
  for (const result of results) {
    const checks = result.gradingResult?.componentResults
    if (!checks?.length) {
      errors++
      continue
    }
    for (const { pass, assertion } of checks) {
      const metric = assertion?.metric
      if (!metric) {
        failures.push(`assert sem \`metric\`: ${assertion?.type}`)
        continue
      }
      totals[metric] ??= { passed: 0, total: 0 }
      totals[metric].total++
      if (pass) totals[metric].passed++
    }
  }
  if (!results.length) failures.push('nenhum caso executado')
  if (errors) failures.push(`${errors} execução(ões) com erro ou sem assert`)
  const scores = {}
  for (const [metric, { passed, total }] of Object.entries(totals)) {
    scores[metric] = passed / total
    if (!(metric in thresholds)) failures.push(`métrica sem limite em thresholds.json: ${metric}`)
    else if (scores[metric] < thresholds[metric]) failures.push(`${metric}: ${scores[metric].toFixed(2)} < ${thresholds[metric]}`)
  }
  return { scores, failures: [...new Set(failures)] }
}
