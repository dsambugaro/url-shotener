import { useCallback, useEffect, useState } from 'react'
import { ApiError, type Stats, api, formatDateTime } from '../lib/api'
import CopyButton from './CopyButton'
import DailyChart from './DailyChart'

type State =
  | { name: 'loading' }
  | { name: 'missing' }
  | { name: 'error' }
  | { name: 'ready'; stats: Stats; expired: boolean }

export default function Analytics() {
  const [state, setState] = useState<State>({ name: 'loading' })

  const load = useCallback(async () => {
    const code = new URLSearchParams(window.location.search).get('code')
    if (!code) return setState({ name: 'missing' })
    try {
      const stats = await api<Stats>(`/stats/${encodeURIComponent(code)}`)
      const expired = stats.expiresAt !== null && new Date(stats.expiresAt) <= new Date()
      setState({ name: 'ready', stats, expired })
    } catch (err) {
      setState(err instanceof ApiError && err.status === 404 ? { name: 'missing' } : { name: 'error' })
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  function retry() {
    setState({ name: 'loading' })
    void load()
  }

  if (state.name === 'loading')
    return (
      <div className="stack" role="status">
        <span className="visually-hidden">Carregando estatísticas…</span>
        <div className="skeleton skeleton-label" />
        <div className="skeleton skeleton-chart" />
      </div>
    )

  if (state.name === 'missing')
    return (
      <div className="notice">
        <h1>Link não encontrado</h1>
        <p>Confira o código no endereço da página ou crie um link novo.</p>
        <a className="btn" href="/">
          Criar um link
        </a>
      </div>
    )

  if (state.name === 'error')
    return (
      <div className="notice" role="alert">
        <h1>Não foi possível carregar as estatísticas</h1>
        <p>O serviço não respondeu. Seus dados não foram perdidos.</p>
        <button type="button" className="btn" onClick={retry}>
          Tentar de novo
        </button>
      </div>
    )

  const { stats, expired } = state

  return (
    <div className="stack">
      <section className="label" aria-label="Link">
        <div className="label-main">
          <h1 className="code">{stats.shortUrl.replace(/^https?:\/\//, '')}</h1>
          <p className="destination">
            Leva para{' '}
            <a href={stats.originalUrl} rel="noreferrer noopener" target="_blank">
              {stats.originalUrl}
            </a>
          </p>
          <p className="hint">
            Criado em {formatDateTime(stats.createdAt)}
            {stats.expiresAt && `. ${expired ? 'Expirou' : 'Expira'} em ${formatDateTime(stats.expiresAt)}`}
          </p>
          <CopyButton text={window.location.href} label="Copiar endereço desta página" />
        </div>
        <dl className="stub">
          <dt>Total de cliques</dt>
          <dd className="num">{stats.totalClicks.toLocaleString('pt-BR')}</dd>
        </dl>
      </section>

      {stats.totalClicks === 0 ? (
        <div className="notice">
          <h2>Nenhum clique ainda</h2>
          <p>Compartilhe o link curto. Os acessos aparecem aqui quando a página for recarregada.</p>
          <CopyButton text={stats.shortUrl} label="Copiar link curto" />
        </div>
      ) : (
        <>
          <div className="columns">
            <DailyChart days={stats.clicksByDay} />
            <section className="panel" aria-labelledby="referrers">
              <h2 id="referrers">Top referrers</h2>
              <table aria-labelledby="referrers">
                <thead>
                  <tr>
                    <th scope="col">Origem</th>
                    <th scope="col" className="num">
                      Cliques
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {stats.topReferrers.map((r) => (
                    <tr key={r.referrer}>
                      <td className="break">{r.referrer}</td>
                      <td className="num">{r.clicks.toLocaleString('pt-BR')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>

          <div className="panel">
            <h2 id="recent">Últimos cliques</h2>
            {/* tabIndex: a área rola na horizontal em telas estreitas e precisa do teclado. */}
            <div className="scroll" role="region" aria-labelledby="recent" tabIndex={0}>
              <table aria-labelledby="recent">
                <thead>
                  <tr>
                    <th scope="col">Data e hora</th>
                    <th scope="col">Referrer</th>
                    <th scope="col">IP</th>
                    <th scope="col">User-agent</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.recentClicks.map((c, i) => (
                    <tr key={i}>
                      <td className="num nowrap">{formatDateTime(c.clickedAt)}</td>
                      <td className="break">{c.referrer}</td>
                      <td className="mono nowrap">{c.ip ?? 'Não informado'}</td>
                      <td className="agent">{c.userAgent ?? 'Não informado'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
