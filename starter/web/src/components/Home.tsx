import { type SubmitEvent, useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, type Link, type ListedLink, analyticsPath, api, formatDateTime } from '../lib/api'
import CopyButton from './CopyButton'
import ExpiryPicker from './ExpiryPicker'

type Errors = { url?: string; expiresAt?: string; form?: string }

function isHttpUrl(value: string) {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

const PAGE_SIZE = 20

export default function Home() {
  const [links, setLinks] = useState<ListedLink[]>([])
  const [hasMore, setHasMore] = useState(false)
  const [list, setList] = useState<'loading' | 'ready' | 'error'>('loading')
  const [errors, setErrors] = useState<Errors>({})
  const [sending, setSending] = useState(false)
  const [created, setCreated] = useState<Link | null>(null)
  const urlRef = useRef<HTMLInputElement>(null)
  const expiresRef = useRef<HTMLButtonElement>(null)
  const [expires, setExpires] = useState<Date | null>(null)

  const loadMore = useCallback(async (offset: number) => {
    try {
      const page = await api<{ items: ListedLink[] }>(`/urls?limit=${PAGE_SIZE}&offset=${offset}`)
      // Links criados por outra pessoa deslocam as páginas: descarta os que já estão na tela.
      setLinks((prev) => [...prev, ...page.items.filter((i) => !prev.some((p) => p.shortCode === i.shortCode))])
      // Não usa o total: um link criado durante a carga o deixaria desatualizado.
      setHasMore(page.items.length === PAGE_SIZE)
      setList('ready')
    } catch {
      setList('error')
    }
  }, [])

  useEffect(() => {
    void loadMore(0)
  }, [loadMore])

  function showMore() {
    setList('loading')
    void loadMore(links.length)
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const url = urlRef.current!.value.trim()
    setCreated(null)

    if (!isHttpUrl(url)) {
      setErrors({ url: 'Informe uma URL que comece com http:// ou https://' })
      return urlRef.current!.focus()
    }
    if (expires && expires <= new Date()) {
      setErrors({ expiresAt: 'Escolha data e hora no futuro' })
      return expiresRef.current!.focus()
    }

    setErrors({})
    setSending(true)
    try {
      const link = await api<Link>('/shorten', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, ...(expires && { expiresAt: expires.toISOString() }) }),
      })
      setCreated(link)
      setLinks((prev) => [{ ...link, clicks: 0 }, ...prev])
      urlRef.current!.value = ''
      setExpires(null)
    } catch (err) {
      if (!(err instanceof ApiError && err.status === 400))
        return setErrors({ form: 'Não foi possível criar o link. Tente de novo.' })
      // O 400 não diz o campo: sem expiração, só pode ser a URL.
      setErrors(expires ? { form: err.message } : { url: err.message })
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="stack">
      <section className="tray" aria-labelledby="create">
        <h1 id="create">Encurtar um link</h1>
        <form onSubmit={submit} noValidate>
          <div className="field field-url">
            <label htmlFor="url">URL</label>
            <input
              ref={urlRef}
              id="url"
              name="url"
              type="url"
              autoComplete="off"
              maxLength={2048}
              placeholder="https://"
              aria-invalid={!!errors.url}
              aria-describedby="url-error"
            />
            <p id="url-error" className="field-error" role="alert">
              {errors.url}
            </p>
          </div>
          <ExpiryPicker value={expires} onChange={setExpires} error={errors.expiresAt} buttonRef={expiresRef} />
          <button type="submit" className="btn btn-primary" disabled={sending}>
            {sending ? 'Encurtando…' : 'Encurtar'}
          </button>
        </form>
        {errors.form && (
          <p className="field-error" role="alert">
            {errors.form}
          </p>
        )}
        {created && (
          <div className="result" role="status">
            <p>Link criado</p>
            <a className="code" href={created.shortUrl} target="_blank" rel="noopener">
              {created.shortUrl}
            </a>
            <CopyButton text={created.shortUrl} label="Copiar link curto" />
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="links">
        <h2 id="links">Links criados</h2>
        {links.length > 0 && (
          <table aria-labelledby="links">
            <thead>
              <tr>
                <th scope="col">Link</th>
                <th scope="col" className="wide-only">
                  Criado em
                </th>
                <th scope="col" className="num">
                  Cliques
                </th>
                <th scope="col">
                  <span className="visually-hidden">Ações</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {links.map((l) => (
                <tr key={l.shortCode}>
                  <td>
                    <a className="mono" href={l.shortUrl} target="_blank" rel="noopener">
                      {l.shortUrl.replace(/^https?:\/\//, '')}
                    </a>
                    <span className="original">{l.originalUrl}</span>
                  </td>
                  <td className="num nowrap wide-only">{formatDateTime(l.createdAt)}</td>
                  <td className="num">{l.clicks.toLocaleString('pt-BR')}</td>
                  <td className="action">
                    <a href={analyticsPath(l.shortCode)} aria-label={`Analytics de ${l.shortCode}`}>
                      Analytics
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {list === 'loading' && (
          <div role="status">
            <span className="visually-hidden">Carregando links…</span>
            <div className="skeleton skeleton-row" />
            <div className="skeleton skeleton-row" />
          </div>
        )}
        {list === 'error' && (
          <div className="notice" role="alert">
            <p>Não foi possível carregar os links.</p>
            <button type="button" className="btn" onClick={showMore}>
              Tentar de novo
            </button>
          </div>
        )}
        {list === 'ready' && links.length === 0 && (
          <p className="empty">Nenhum link ainda. Cole uma URL acima para criar o primeiro.</p>
        )}
        {list === 'ready' && hasMore && (
          <button type="button" className="btn" onClick={showMore}>
            Carregar mais
          </button>
        )}
      </section>
    </div>
  )
}
