// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { ListedLink } from '../lib/api'
import Home from './Home'

// Fuso fixo, antes dos imports: em UTC, hora local enviada sem converter passaria despercebida.
vi.hoisted(() => vi.stubEnv('TZ', 'America/Sao_Paulo'))

const EMPTY = 'Nenhum link ainda. Cole uma URL acima para criar o primeiro.'

const link = (shortCode: string, clicks = 0): ListedLink => ({
  shortCode,
  shortUrl: `http://localhost:3000/${shortCode}`,
  originalUrl: `https://exemplo.com/${shortCode}`,
  createdAt: '2026-03-01T12:00:00Z',
  expiresAt: null,
  clicks,
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const page = (items: ListedLink[], total = items.length) => json({ items, total })

/** Responde às chamadas na ordem em que a tela as faz. */
function stubFetch(...responses: Response[]) {
  const fetchMock = vi.fn<typeof fetch>()
  for (const res of responses) fetchMock.mockResolvedValueOnce(res)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function submit(url: string) {
  fireEvent.change(screen.getByLabelText('URL'), { target: { value: url } })
  fireEvent.click(screen.getByRole('button', { name: 'Encurtar' }))
}

const rows = () => within(screen.getByRole('table', { name: 'Links criados' })).getAllByRole('row').slice(1)

function expectUrlError(message: string) {
  const field = screen.getByLabelText('URL')
  expect(field.getAttribute('aria-invalid')).toBe('true')
  expect(document.getElementById(field.getAttribute('aria-describedby')!)!.textContent).toBe(message)
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('lista os links com URL original, cliques e atalho para o analytics', async () => {
  stubFetch(page([link('AAAAAAA', 1234), link('BBBBBBB')]))
  render(<Home />)

  const shortcut = await screen.findByRole('link', { name: 'Analytics de AAAAAAA' })
  expect(shortcut.getAttribute('href')).toBe('/analytics?code=AAAAAAA')
  expect(rows()).toHaveLength(2)
  expect(within(rows()[0]).getByText('https://exemplo.com/AAAAAAA')).toBeTruthy()
  expect(within(rows()[0]).getByText('1.234')).toBeTruthy()
  expect(within(rows()[1]).getByText('0')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull()
})

test('lista vazia mostra o estado vazio', async () => {
  stubFetch(page([]))
  render(<Home />)
  expect(await screen.findByText(EMPTY)).toBeTruthy()
})

test('falha ao listar oferece "Tentar de novo", que recarrega', async () => {
  stubFetch(json({}, 503), page([link('AAAAAAA')]))
  render(<Home />)

  fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }))
  expect(await screen.findByRole('link', { name: 'Analytics de AAAAAAA' })).toBeTruthy()
  expect(screen.queryByText('Não foi possível carregar os links.')).toBeNull()
})

test.each(['', 'exemplo.com', 'ftp://exemplo.com', 'javascript:alert(1)'])(
  'URL inválida "%s" mostra o erro no campo e não chama a API',
  async (url) => {
    const fetchMock = stubFetch(page([]))
    render(<Home />)
    await screen.findByText(EMPTY)

    submit(url)
    expectUrlError('Informe uma URL que comece com http:// ou https://')
    expect(document.activeElement).toBe(screen.getByLabelText('URL'))
    expect(fetchMock).toHaveBeenCalledTimes(1) // só a listagem
  },
)

test('cria o link sem expiração, mostra o resultado e o põe no topo da lista', async () => {
  const { clicks: _, ...created } = link('NOVO123')
  const fetchMock = stubFetch(page([link('AAAAAAA', 5)]), json(created, 201))
  render(<Home />)
  await screen.findByRole('link', { name: 'Analytics de AAAAAAA' })

  submit('https://exemplo.com/NOVO123')

  expect(await screen.findByText('Link criado')).toBeTruthy()
  // O resultado mostra a URL completa; a lista, sem o esquema.
  expect(screen.getByRole('link', { name: created.shortUrl }).getAttribute('href')).toBe(created.shortUrl)

  const [path, init] = fetchMock.mock.calls[1]
  expect([path, init?.method]).toEqual(['/api/v1/shorten', 'POST'])
  expect(JSON.parse(init?.body as string)).toStrictEqual({ url: 'https://exemplo.com/NOVO123' })

  expect(rows()).toHaveLength(2)
  expect(within(rows()[0]).getByRole('link', { name: 'Analytics de NOVO123' })).toBeTruthy()
  expect(within(rows()[0]).getByText('0')).toBeTruthy()
})

test('recusa da URL pela API mostra o detalhe no campo e não altera a lista', async () => {
  stubFetch(page([]), json({ detail: 'URL sem host' }, 400))
  render(<Home />)
  await screen.findByText(EMPTY)

  submit('https://exemplo.com')
  await screen.findByText('URL sem host')
  expectUrlError('URL sem host')
  expect(screen.getByText(EMPTY)).toBeTruthy()
})

test.each([422, 503])('erro %i ao criar mostra o erro geral e libera novo envio', async (status) => {
  stubFetch(page([]), json({ detail: 'detalhe interno' }, status))
  render(<Home />)
  await screen.findByText(EMPTY)

  submit('https://exemplo.com')
  expect(await screen.findByText('Não foi possível criar o link. Tente de novo.')).toBeTruthy()
  expect(screen.queryByText('detalhe interno')).toBeNull()
  expect(screen.getByLabelText('URL')).toHaveProperty('value', 'https://exemplo.com')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Encurtar' })).toHaveProperty('disabled', false))
})

const codes = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => `L${String(from + i).padStart(6, '0')}`)
const listed = () => screen.getAllByRole('link', { name: /^Analytics de/ }).map((a) => a.getAttribute('href')!.slice(-7))
const offsets = (fetchMock: ReturnType<typeof stubFetch>) =>
  fetchMock.mock.calls.map(([path]) => new URL(String(path), 'http://x').searchParams.get('offset'))

test('"Carregar mais" continua de onde parou e não repete links', async () => {
  const fetchMock = stubFetch(
    page(codes(0, 20).map((c) => link(c)), 21),
    page(codes(19, 21).map((c) => link(c)), 21),
  )
  render(<Home />)

  fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }))
  await screen.findByRole('link', { name: 'Analytics de L000020' })

  expect(offsets(fetchMock)).toEqual(['0', '20'])
  expect(listed()).toEqual(codes(0, 21))
  expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull()
})

test('com exatamente 20 links, a página seguinte vem vazia e o botão some', async () => {
  stubFetch(page(codes(0, 20).map((c) => link(c))), page([], 20))
  render(<Home />)

  fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }))
  await waitFor(() => expect(screen.queryByText('Carregando links…')).toBeNull())
  expect(screen.queryByRole('button', { name: 'Carregar mais' })).toBeNull()
  expect(screen.queryByText('Não foi possível carregar os links.')).toBeNull()
  expect(listed()).toEqual(codes(0, 20))
})

test('link criado antes de a primeira listagem chegar não esconde "Carregar mais"', async () => {
  let resolveList!: (res: Response) => void
  const fetchMock = vi.fn<typeof fetch>()
  fetchMock.mockReturnValueOnce(new Promise((resolve) => (resolveList = resolve)))
  fetchMock.mockResolvedValueOnce(json(link('NOVO123'), 201))
  fetchMock.mockResolvedValueOnce(page([link('L000020')], 22))
  vi.stubGlobal('fetch', fetchMock)
  render(<Home />)

  submit('https://exemplo.com')
  await screen.findByText('Link criado')
  resolveList(page(codes(0, 20).map((c) => link(c)), 21)) // resposta de antes da criação

  fireEvent.click(await screen.findByRole('button', { name: 'Carregar mais' }))
  await screen.findByRole('link', { name: 'Analytics de L000020' })
  expect(offsets(fetchMock)).toEqual(['0', null, '21'])
  expect(listed()).toEqual(['NOVO123', ...codes(0, 21)])
})

const expiry = () => screen.getByRole('button', { name: /^Expira em \(opcional\)/ })
const hour = () => screen.getByLabelText<HTMLInputElement>('Hora')

/** Abre o calendário com o relógio em 10/03/2026, 12:00, e escolhe um dia de março. */
async function pickDay(day: number, ...afterList: Response[]) {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-10T12:00:00-03:00') })
  const fetchMock = stubFetch(page([]), ...afterList)
  render(<Home />)
  await screen.findByText(EMPTY)
  fireEvent.click(expiry())
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`\\b${day} de março`) }))
  return fetchMock
}

function typeHour(value: string) {
  fireEvent.change(hour(), { target: { value } })
  fireEvent.blur(hour())
}

test('dia e hora escolhidos são enviados em ISO UTC', async () => {
  const expiresAt = '2026-03-15T21:30:00.000Z'
  const fetchMock = await pickDay(15, json({ ...link('NOVO123'), expiresAt }, 201))
  typeHour('18:30')
  expect(expiry().textContent).toBe('15/03/2026, 18:30')

  submit('https://exemplo.com')
  await screen.findByText('Link criado')
  expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string)).toStrictEqual({ url: 'https://exemplo.com', expiresAt })
  expect(expiry().textContent).toBe('Não expira')
})

test('expiração no passado mostra o erro no campo e não chama a API', async () => {
  const fetchMock = await pickDay(10)
  typeHour('11:59')

  submit('https://exemplo.com')
  expect(document.getElementById(expiry().getAttribute('aria-describedby')!)!.textContent).toBe(
    'Escolha data e hora no futuro',
  )
  expect(document.activeElement).toBe(expiry())
  expect(fetchMock).toHaveBeenCalledTimes(1) // só a listagem
})

test('recusa da expiração pela API mostra o detalhe no erro geral, não no campo URL', async () => {
  await pickDay(15, json({ detail: 'expiração recusada' }, 400))
  submit('https://exemplo.com')

  expect((await screen.findByText('expiração recusada')).getAttribute('role')).toBe('alert')
  expect(screen.getByLabelText('URL').getAttribute('aria-invalid')).toBe('false')
  expect(document.getElementById('url-error')!.textContent).toBe('')
})

test.each(['24:00', '12:60', 'abc', ''])('hora inválida "%s" volta à última válida', async (invalid) => {
  await pickDay(15)
  typeHour('18:30')
  typeHour(invalid)
  expect(hour().value).toBe('18:30')
  expect(expiry().textContent).toBe('15/03/2026, 18:30')
})

test('Enter na hora confirma o valor sem enviar o formulário', async () => {
  await pickDay(15)
  fireEvent.change(hour(), { target: { value: '9:05' } })
  // O jsdom não envia o formulário com Enter: o que se confere é o preventDefault.
  expect(fireEvent.keyDown(hour(), { key: 'Enter' })).toBe(false)
  expect(expiry().textContent).toBe('15/03/2026, 09:05')
})

test('"Limpar" volta a "Não expira"', async () => {
  await pickDay(15)
  fireEvent.click(screen.getByRole('button', { name: 'Limpar' }))
  expect(expiry().textContent).toBe('Não expira')
})

test('Esc fecha o calendário e devolve o foco ao botão', async () => {
  await pickDay(15)
  hour().focus()
  fireEvent.keyDown(hour(), { key: 'Escape' })
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(document.activeElement).toBe(expiry())
})

test('clicar fora com a hora em edição confirma a hora digitada', async () => {
  await pickDay(15)
  hour().focus()
  fireEvent.change(hour(), { target: { value: '18:30' } })
  fireEvent.pointerDown(document.body)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(expiry().textContent).toBe('15/03/2026, 18:30')
})
