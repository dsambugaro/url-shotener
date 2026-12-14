// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { type Stats, formatDateTime } from '../lib/api'
import Analytics from './Analytics'

// Antes dos imports: num fuso a oeste de UTC, um dia formatado no fuso local viraria o anterior.
vi.hoisted(() => vi.stubEnv('TZ', 'America/Sao_Paulo'))

// 30 dias, de 31/01 a 01/03; só os dois últimos têm cliques.
const clicksByDay = Array.from({ length: 30 }, (_, i) => ({
  date: new Date(Date.UTC(2026, 0, 31 + i)).toISOString().slice(0, 10),
  clicks: i === 29 ? 1000 : i === 28 ? 234 : 0,
}))

const full: Stats = {
  shortCode: 'AbC1234',
  shortUrl: 'http://localhost:3000/AbC1234',
  originalUrl: 'https://exemplo.com/destino',
  createdAt: '2026-02-01T12:00:00Z',
  expiresAt: null,
  totalClicks: 1234,
  clicksByDay,
  topReferrers: [
    { referrer: 'exemplo.com', clicks: 1200 },
    { referrer: '(direto)', clicks: 34 },
  ],
  recentClicks: [
    { clickedAt: '2026-03-01T15:00:00Z', referrer: 'exemplo.com', userAgent: 'AgenteA/1.0', ip: '203.0.113.7' },
    { clickedAt: '2026-03-01T14:00:00Z', referrer: '(direto)', userAgent: null, ip: null },
  ],
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function open(search: string, ...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>()
  for (const res of responses) fetchMock.mockResolvedValueOnce(res)
  vi.stubGlobal('fetch', fetchMock)
  window.history.replaceState(null, '', `/analytics${search}`)
  render(<Analytics />)
  return fetchMock
}

/** Texto das células do corpo. `hidden`: a tabela por dia fica num <details> fechado. */
const cells = (name: string) =>
  within(screen.getByRole('table', { name, hidden: true }))
    .getAllByRole('row', { hidden: true })
    .slice(1)
    .map((row) => [...row.children].map((cell) => cell.textContent))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test('mostra total, referrers e últimos cliques do código da query string', async () => {
  const fetchMock = open('?code=AbC1234', json(full))

  expect((await screen.findByText('Total de cliques')).nextElementSibling?.textContent).toBe('1.234')
  expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(['/api/v1/stats/AbC1234'])
  expect(cells('Top referrers')).toEqual([
    ['exemplo.com', '1.200'],
    ['(direto)', '34'],
  ])
  expect(cells('Últimos cliques')).toEqual([
    [formatDateTime('2026-03-01T15:00:00Z'), 'exemplo.com', '203.0.113.7', 'AgenteA/1.0'],
    [formatDateTime('2026-03-01T14:00:00Z'), '(direto)', 'Não informado', 'Não informado'],
  ])
})

test('mostra os 30 dias em UTC, sem deslocar a data pelo fuso local', async () => {
  expect(new Date('2026-03-01T00:00:00Z').getDate(), 'o teste precisa de um fuso a oeste de UTC').toBe(28)
  open('?code=AbC1234', json(full))

  await screen.findByText('Total de cliques')
  const days = cells('Cliques por dia')
  expect(days).toHaveLength(30)
  expect(days.slice(0, 3)).toEqual([
    ['01/03', '1.000'],
    ['28/02', '234'],
    ['27/02', '0'],
  ])
  expect(days[29]).toEqual(['31/01', '0'])
})

test('gráfico tem 30 dias e barras proporcionais ao dia com mais cliques', async () => {
  open('?code=AbC1234', json(full))
  await screen.findByRole('heading', { name: 'Cliques por dia (UTC)' })

  const heights = [...document.querySelectorAll('.slot')].map((slot) => {
    const bar = slot.querySelector<HTMLElement>('.bar')
    return bar && Number.parseFloat(bar.style.height)
  })
  expect(heights).toHaveLength(30)
  expect(heights.slice(0, 28).every((h) => h === null)).toBe(true) // dia sem clique não tem barra
  expect(heights[28]).toBeCloseTo(23.4) // 234 de 1000
  expect(heights[29]).toBe(100)
})

test('link sem cliques mostra o estado vazio, sem tabelas', async () => {
  const days = clicksByDay.map((d) => ({ ...d, clicks: 0 }))
  open('?code=AbC1234', json({ ...full, totalClicks: 0, clicksByDay: days, topReferrers: [], recentClicks: [] }))

  expect(await screen.findByRole('heading', { name: 'Nenhum clique ainda' })).toBeTruthy()
  expect(screen.queryByRole('table', { hidden: true })).toBeNull()
})

test('sem código no endereço mostra "Link não encontrado" e não chama a API', async () => {
  const fetchMock = open('')
  expect(await screen.findByRole('heading', { name: 'Link não encontrado' })).toBeTruthy()
  expect(fetchMock).not.toHaveBeenCalled()
})

test('código inexistente mostra "Link não encontrado"', async () => {
  open('?code=0000000', json({ detail: 'não existe' }, 404))
  expect(await screen.findByRole('heading', { name: 'Link não encontrado' })).toBeTruthy()
})

test('API fora do ar oferece "Tentar de novo", que recarrega', async () => {
  open('?code=AbC1234', json({}, 503), json(full))

  fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
  expect((await screen.findByText('Total de cliques')).nextElementSibling?.textContent).toBe('1.234')
})
