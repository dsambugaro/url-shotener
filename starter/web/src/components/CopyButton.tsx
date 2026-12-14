import { useState } from 'react'

export default function CopyButton({ text, label }: { text: string; label: string }) {
  const [result, setResult] = useState('')

  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setResult('Copiado')
    } catch {
      setResult('Não foi possível copiar')
    }
    setTimeout(() => setResult(''), 2000)
  }

  return (
    <span className="copy">
      <button type="button" className="btn" onClick={copy}>
        {label}
      </button>
      <span role="status" className="hint">
        {result}
      </span>
    </span>
  )
}
