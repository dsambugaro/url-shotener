export type Link = {
  shortCode: string
  shortUrl: string
  originalUrl: string
  createdAt: string
  expiresAt: string | null
}
export type ListedLink = Link & { clicks: number }
export type DayClicks = { date: string; clicks: number }
export type Stats = Link & {
  totalClicks: number
  clicksByDay: DayClicks[]
  topReferrers: { referrer: string; clicks: number }[]
  recentClicks: { clickedAt: string; referrer: string; userAgent: string | null; ip: string | null }[]
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/v1${path}`, init)
  if (!res.ok) {
    const problem = await res.json().catch(() => null)
    throw new ApiError(res.status, problem?.detail ?? `Erro ${res.status}`)
  }
  return res.json()
}

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso))

// Os dias chegam da API já agrupados em UTC; converter para o fuso local trocaria a data.
const day = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit', timeZone: 'UTC' })
export const formatDay = (date: string) => day.format(new Date(date))

export const formatClicks = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'clique' : 'cliques'}`

export const analyticsPath = (code: string) => `/analytics?code=${encodeURIComponent(code)}`
