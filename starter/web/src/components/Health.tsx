import { useEffect, useState } from 'react'

export default function Health() {
  const [status, setStatus] = useState('carregando…')

  useEffect(() => {
    const ctrl = new AbortController()
    fetch('/api/v1/health', { signal: ctrl.signal })
      .then((res) => setStatus(res.ok ? 'ok' : `erro ${res.status}`))
      .catch(() => {
        if (!ctrl.signal.aborted) setStatus('API indisponível')
      })
    return () => ctrl.abort()
  }, [])

  return <p role="status">API: {status}</p>
}
