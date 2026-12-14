import { type RefObject, useEffect, useRef, useState } from 'react'
import { DayPicker } from 'react-day-picker'
import { ptBR } from 'react-day-picker/locale/pt-BR'
import { formatDateTime } from '../lib/api'

type Props = {
  value: Date | null
  onChange: (value: Date | null) => void
  error?: string
  buttonRef: RefObject<HTMLButtonElement | null>
}

function withTime(day: Date, time: string) {
  const [hours, minutes] = time.split(':').map(Number)
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes)
}

// O popup do <input type="datetime-local"> é do navegador e não aceita o estilo da página.
export default function ExpiryPicker({ value, onChange, error, buttonRef }: Props) {
  const [open, setOpen] = useState(false)
  const [time, setTime] = useState('23:59')
  const [draft, setDraft] = useState(time)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const closeOutside = (event: Event) => {
      if (root.current?.contains(event.target as Node)) return
      // Desmontar o campo focado não dispara onBlur no React: sem isto, a hora digitada se perde.
      root.current?.querySelector<HTMLInputElement>('#expires-time')?.blur()
      setOpen(false)
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
    }
  }, [open])

  function close() {
    setOpen(false)
    buttonRef.current?.focus()
  }

  // Hora inválida volta para a última válida, em vez de ser ignorada em silêncio.
  function commitTime() {
    if (!/^([01]?\d|2[0-3]):[0-5]\d$/.test(draft)) return setDraft(time)
    const next = draft.padStart(5, '0')
    setTime(next)
    setDraft(next)
    if (value) onChange(withTime(value, next))
  }

  return (
    <div
      className="field picker"
      ref={root}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) close()
      }}
    >
      <span id="expires-label" className="field-label">
        Expira em (opcional)
      </span>
      <button
        ref={buttonRef}
        id="expires"
        type="button"
        className="picker-trigger num"
        aria-labelledby="expires-label expires"
        aria-describedby="expires-error"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-invalid={!!error}
        onClick={() => setOpen(!open)}
      >
        {value ? formatDateTime(value.toISOString()) : 'Não expira'}
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="2" y="3.5" width="14" height="12" rx="2" />
          <path d="M2 7.5h14M6 1.5v4M12 1.5v4" />
        </svg>
      </button>
      <p id="expires-error" className="field-error" role="alert">
        {error}
      </p>
      {open && (
        <div className="picker-panel" role="dialog" aria-label="Data e hora de expiração">
          <DayPicker
            mode="single"
            locale={ptBR}
            autoFocus
            defaultMonth={value ?? undefined}
            disabled={{ before: new Date() }}
            selected={value ?? undefined}
            onSelect={(day) => onChange(day ? withTime(day, time) : null)}
          />
          <div className="picker-foot">
            <label htmlFor="expires-time">Hora</label>
            <input
              id="expires-time"
              className="num"
              inputMode="numeric"
              autoComplete="off"
              maxLength={5}
              placeholder="hh:mm"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commitTime}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return
                event.preventDefault() // Enter confirma a hora, sem enviar o formulário.
                commitTime()
              }}
            />
            <button type="button" className="btn" onClick={() => onChange(null)} disabled={!value}>
              Limpar
            </button>
            <button type="button" className="btn" onClick={close}>
              Pronto
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
