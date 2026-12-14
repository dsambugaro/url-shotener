import { useState } from 'react'
import { type DayClicks, formatClicks, formatDay } from '../lib/api'

export default function DailyChart({ days }: { days: DayClicks[] }) {
  const [active, setActive] = useState<DayClicks | null>(null)
  const max = Math.max(1, ...days.map((d) => d.clicks))
  const shown = active ?? days[days.length - 1]

  return (
    <section className="panel" aria-labelledby="by-day">
      <div className="panel-head">
        <h2 id="by-day">Cliques por dia (UTC)</h2>
        <p className="hint num">
          {active ? formatDay(shown.date) : 'Hoje'}: <strong>{formatClicks(shown.clicks)}</strong>
        </p>
      </div>
      <div className="chart" role="img" aria-label="Gráfico de barras dos últimos 30 dias. Os valores estão na tabela abaixo.">
        <span className="chart-max num">{max.toLocaleString('pt-BR')}</span>
        <div className="bars" onPointerLeave={() => setActive(null)}>
          {days.map((d) => (
            <div key={d.date} className="slot" onPointerEnter={() => setActive(d)}>
              {/* Só existe depois do fetch, no cliente: a CSP não bloqueia este estilo. */}
              {d.clicks > 0 && <div className="bar" style={{ height: `${(d.clicks / max) * 100}%` }} />}
            </div>
          ))}
        </div>
        <div className="chart-axis num">
          <span>{formatDay(days[0].date)}</span>
          <span>{formatDay(days[days.length - 1].date)}</span>
        </div>
      </div>
      <details>
        <summary>Ver em tabela</summary>
        <table>
          <caption className="visually-hidden">Cliques por dia</caption>
          <thead>
            <tr>
              <th scope="col">Dia (UTC)</th>
              <th scope="col" className="num">
                Cliques
              </th>
            </tr>
          </thead>
          <tbody>
            {days.toReversed().map((d) => (
              <tr key={d.date}>
                <td className="num">{formatDay(d.date)}</td>
                <td className="num">{d.clicks.toLocaleString('pt-BR')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </section>
  )
}
