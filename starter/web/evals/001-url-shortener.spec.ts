import { randomUUID } from 'node:crypto'
import { type APIRequestContext, expect, type Page, test } from '@playwright/test'

// Em ordem, num só worker: o AC-001-6 confere o topo absoluto da lista, que outro teste criando link mudaria.
test.describe.configure({ mode: 'default' })

type Link = { shortCode: string; shortUrl: string; originalUrl: string; createdAt: string; expiresAt: string | null }
type Click = { clickedAt: string; referrer: string; userAgent: string | null; ip: string | null }
type Stats = Link & {
  totalClicks: number
  clicksByDay: { date: string; clicks: number }[]
  topReferrers: { referrer: string; clicks: number }[]
  recentClicks: Click[]
}

const MISSING = '0000000'
const uniqueUrl = () => `https://destino.example/${randomUUID()}?a=1&b=2`

async function createLink(request: APIRequestContext, data: { url?: string; expiresAt?: string } = {}): Promise<Link> {
  const res = await request.post('/api/v1/shorten', { data: { url: uniqueUrl(), ...data } })
  expect(res.status(), await res.text()).toBe(201)
  return res.json()
}

const visit = (request: APIRequestContext, code: string, headers: Record<string, string> = {}) =>
  request.get(`/${code}`, { maxRedirects: 0, headers })

async function getStats(request: APIRequestContext, code: string): Promise<Stats> {
  const res = await request.get(`/api/v1/stats/${code}`)
  expect(res.status(), await res.text()).toBe(200)
  return res.json()
}

async function listLinks(request: APIRequestContext): Promise<(Link & { clicks: number })[]> {
  const res = await request.get('/api/v1/urls?limit=100')
  expect(res.status(), await res.text()).toBe(200)
  return (await res.json()).items
}

/** 3 cliques: dois de exemplo.com e, por último, um direto. */
async function seedClicks(request: APIRequestContext, code: string) {
  const visits: Record<string, string>[] = [
    { referer: 'https://exemplo.com/a', 'user-agent': 'AgenteA/1.0' },
    { referer: 'https://exemplo.com/a', 'user-agent': 'AgenteB/1.0' },
    { 'user-agent': 'AgenteC/1.0' },
  ]
  for (const headers of visits) {
    expect((await visit(request, code, headers)).status()).toBe(302)
  }
}

test.describe('API', () => {
  for (const scheme of ['http', 'https']) {
    test(`AC-001-1 cria link curto para URL ${scheme}`, async ({ request }) => {
      const url = uniqueUrl().replace('https', scheme)
      const link = await createLink(request, { url })
      expect(link).toMatchObject({ originalUrl: url, expiresAt: null })
      expect(link.shortCode).toMatch(/^[A-Za-z0-9]{7}$/)
      expect(new URL(link.shortUrl).pathname).toBe(`/${link.shortCode}`)
      expect(Date.parse(link.createdAt)).not.toBeNaN()

      const again = await createLink(request, { url })
      expect(again.shortCode).not.toBe(link.shortCode)
    })
  }

  test('AC-001-1 devolve a expiração enviada', async ({ request }) => {
    const expiresAt = new Date(Date.now() + 3_600_000).toISOString()
    const link = await createLink(request, { expiresAt })
    expect(Date.parse(link.expiresAt ?? '')).toBe(Date.parse(expiresAt))
  })

  for (const [name, data] of [
    ['URL vazia', { url: '' }],
    ['URL sem host', { url: 'https://' }],
    ['URL só com caminho', { url: 'http:///caminho' }],
    ['texto sem esquema', { url: 'exemplo.com' }],
    ['esquema ftp', { url: 'ftp://exemplo.com/arquivo' }],
    ['esquema javascript', { url: 'javascript:alert(1)' }],
    ['expiresAt no passado', { url: 'https://exemplo.com', expiresAt: '2020-01-01T00:00:00Z' }],
  ] as const) {
    test(`AC-001-1 recusa ${name} com 400`, async ({ request }) => {
      const res = await request.post('/api/v1/shorten', { data })
      expect(res.status(), await res.text()).toBe(400)
    })
  }

  test('AC-001-2 redireciona com 302 e conta o clique', async ({ request }) => {
    const link = await createLink(request)
    expect((await getStats(request, link.shortCode)).totalClicks).toBe(0)

    // Pela shortUrl devolvida, para provar que ela aponta para o endereço publicado.
    const res = await request.get(link.shortUrl, { maxRedirects: 0 })
    expect(res.status()).toBe(302)
    expect(res.headers()['location']).toBe(link.originalUrl)
    expect((await getStats(request, link.shortCode)).totalClicks).toBe(1)
  })

  test('AC-001-2 código inexistente responde 404 da API', async ({ request }) => {
    const res = await visit(request, MISSING)
    expect(res.status()).toBe(404)
    expect(res.headers()['content-type']).toContain('json')
  })

  test('AC-001-2 link expirado responde 410 e não conta clique', async ({ request }) => {
    const { shortCode } = await createLink(request, { expiresAt: new Date(Date.now() + 2_000).toISOString() })
    expect((await visit(request, shortCode)).status()).toBe(302)

    // Visitas do poll antes de expirar são cliques legítimos: contadas à parte.
    let accepted = 1
    await expect
      .poll(
        async () => {
          const status = (await visit(request, shortCode)).status()
          if (status === 302) accepted++
          return status
        },
        { intervals: [500] },
      )
      .toBe(410)

    expect((await visit(request, shortCode)).status()).toBe(410)
    expect((await getStats(request, shortCode)).totalClicks).toBe(accepted)
  })

  test('AC-001-3 lista do mais recente para o mais antigo, com cliques', async ({ request }) => {
    const older = await createLink(request)
    const newer = await createLink(request)
    expect((await visit(request, older.shortCode)).status()).toBe(302)

    const items = await listLinks(request)
    const position = (link: Link) => items.findIndex((item) => item.shortCode === link.shortCode)
    expect(items[position(older)]).toMatchObject({ originalUrl: older.originalUrl, clicks: 1 })
    expect(items[position(newer)]).toMatchObject({ originalUrl: newer.originalUrl, clicks: 0 })
    expect(position(newer)).toBeLessThan(position(older))
  })

  test('AC-001-4 estatísticas por dia, referrer e clique', async ({ request }) => {
    const { shortCode } = await createLink(request)
    await seedClicks(request, shortCode)

    const before = new Date().toISOString().slice(0, 10)
    const stats = await getStats(request, shortCode)
    const after = new Date().toISOString().slice(0, 10)

    expect(stats.totalClicks).toBe(3)
    expect(stats.topReferrers).toEqual([
      { referrer: 'exemplo.com', clicks: 2 },
      { referrer: '(direto)', clicks: 1 },
    ])

    const ip = expect.stringMatching(/\S/)
    const clickedAt = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T.+Z$/)
    expect(stats.recentClicks).toEqual([
      { clickedAt, referrer: '(direto)', userAgent: 'AgenteC/1.0', ip },
      { clickedAt, referrer: 'exemplo.com', userAgent: 'AgenteB/1.0', ip },
      { clickedAt, referrer: 'exemplo.com', userAgent: 'AgenteA/1.0', ip },
    ])
    const times = stats.recentClicks.map((click) => Date.parse(click.clickedAt))
    expect(times).toEqual(times.toSorted((a, b) => b - a))

    // 30 dias seguidos até hoje. O esperado sai de clickedAt: hoje com 3 e o resto 0, salvo se virou o dia em UTC.
    const today = stats.clicksByDay.at(-1)?.date ?? ''
    expect([before, after]).toContain(today)
    const expected = Array.from({ length: 30 }, (_, i) => {
      const date = new Date(Date.parse(today) - (29 - i) * 86_400_000).toISOString().slice(0, 10)
      return { date, clicks: stats.recentClicks.filter((click) => click.clickedAt.startsWith(date)).length }
    })
    expect(stats.clicksByDay).toEqual(expected)
    expect(expected.reduce((sum, day) => sum + day.clicks, 0)).toBe(3)
  })

  test('AC-001-4 limita a 10 referrers e aos 20 cliques mais recentes', async ({ request }) => {
    const { shortCode } = await createLink(request)
    // 11 hosts, 25 cliques. Os empatados são visitados de trás para a frente: só a ordenação os deixa em ordem alfabética.
    const tied = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((name) => `${name}.example`)
    const hosts = [...tied, ...tied, ...Array(3).fill('y.example'), ...Array(4).fill('z.example')].reverse()
    const visits = hosts.map((referrer, i) => ({ referrer, userAgent: `Agente/${i + 1}` }))
    for (const { referrer, userAgent } of visits) {
      const res = await visit(request, shortCode, { referer: `https://${referrer}/pagina`, 'user-agent': userAgent })
      expect(res.status()).toBe(302)
    }

    const stats = await getStats(request, shortCode)
    expect(stats.totalClicks).toBe(25)
    // i.example, último no empate, é o 11º e fica de fora.
    expect(stats.topReferrers).toEqual([
      { referrer: 'z.example', clicks: 4 },
      { referrer: 'y.example', clicks: 3 },
      ...tied.slice(0, 8).map((referrer) => ({ referrer, clicks: 2 })),
    ])
    expect(stats.recentClicks.map(({ referrer, userAgent }) => ({ referrer, userAgent }))).toEqual(
      visits.toReversed().slice(0, 20),
    )
  })

  test('AC-001-4 estatísticas de código inexistente respondem 404', async ({ request }) => {
    for (const code of [MISSING, 'abc']) {
      expect((await request.get(`/api/v1/stats/${code}`)).status()).toBe(404)
    }
  })
})

test.describe('Analytics', () => {
  const region = (page: Page, name: RegExp) => page.getByRole('region', { name })
  const dayRow = (page: Page, { date, clicks }: { date: string; clicks: number }) => {
    const [, month, day] = date.split('-')
    return region(page, /cliques por dia/i).getByRole('row', { name: new RegExp(`^${day}/${month}(/\\d{4})?\\s+${clicks}$`) })
  }

  test('AC-001-5 mostra total, dias, referrers e últimos cliques', async ({ page, request }) => {
    const link = await createLink(request)
    await seedClicks(request, link.shortCode)
    const stats = await getStats(request, link.shortCode)

    await page.goto(`/analytics?code=${link.shortCode}`)
    await expect(page.getByText(link.originalUrl).first()).toBeVisible()
    await expect(page.getByRole('main')).toContainText(/total de cliques\s*:?\s*3(?!\d)/i)

    await region(page, /cliques por dia/i).getByText('Ver em tabela').click()
    for (const day of stats.clicksByDay.filter((d) => d.clicks > 0)) {
      await expect(dayRow(page, day)).toBeVisible()
    }
    // O segundo dia mais antigo continua na janela mesmo se o dia virar antes de a tela carregar.
    await expect(dayRow(page, stats.clicksByDay[1])).toBeVisible()

    const referrers = region(page, /referrers/i)
    await expect(referrers.getByRole('row', { name: /exemplo\.com\s+2(?!\d)/ })).toBeVisible()
    await expect(referrers.getByRole('row', { name: /\(direto\)\s+1(?!\d)/ })).toBeVisible()

    const recent = region(page, /últimos cliques/i)
    for (const click of stats.recentClicks) {
      const row = recent.getByRole('row').filter({ hasText: click.userAgent ?? '' })
      await expect(row).toContainText(/\d{2}\/\d{2}.*\d{2}:\d{2}/)
      await expect(row).toContainText(click.referrer)
      await expect(row).toContainText(click.ip ?? '')
    }
  })

  test('AC-001-5 copia o endereço da página', async ({ context, page, request }) => {
    const { shortCode } = await createLink(request)
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    await page.goto(`/analytics?code=${shortCode}`)
    await page.getByRole('button', { name: /copiar endereço/i }).click()
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(page.url())
  })

  test('AC-001-5 link sem cliques mostra o estado vazio', async ({ page, request }) => {
    const { shortCode } = await createLink(request)
    await page.goto(`/analytics?code=${shortCode}`)
    await expect(page.getByText(/nenhum clique|sem cliques/i).first()).toBeVisible()
  })

  test('AC-001-5 código inexistente mostra "Link não encontrado"', async ({ page }) => {
    await page.goto(`/analytics?code=${MISSING}`)
    await expect(page.getByText('Link não encontrado').first()).toBeVisible()
  })
})

test.describe('Início', () => {
  const urlField = (page: Page) => page.getByRole('textbox', { name: /url/i })
  const submit = (page: Page) => page.getByRole('button', { name: /encurtar/i })
  // Itens da lista, seja ela tabela (sem o cabeçalho) ou lista.
  const items = (page: Page) => {
    const list = page.getByRole('region', { name: /links/i })
    return list.getByRole('row').filter({ has: page.getByRole('cell') }).or(list.getByRole('listitem'))
  }

  // Com um link já na lista, vê-lo prova que a tela carregou e está interativa antes de digitar.
  async function openHome(page: Page, request: APIRequestContext) {
    const previous = await createLink(request)
    await page.goto('/')
    await expect(items(page).first()).toContainText(previous.originalUrl)
  }

  test('AC-001-6 encurta a URL e mostra o link no topo da lista', async ({ page, request }) => {
    await openHome(page, request)
    const url = uniqueUrl()
    await urlField(page).fill(url)
    await submit(page).click()

    const top = items(page).first()
    await expect(top).toContainText(url)
    const code = (await listLinks(request)).find((item) => item.originalUrl === url)?.shortCode
    expect(code).toBeDefined()
    await expect(top).toContainText(`/${code}`)
    await expect(page.getByRole('status').filter({ hasText: `/${code}` })).toBeVisible()

    await top.getByRole('link', { name: /analytics/i }).click()
    await expect(page).toHaveURL(new RegExp(`/analytics/?\\?code=${code}$`))
    await expect(page.getByText(url).first()).toBeVisible()
  })

  test('AC-001-6 URL inválida mostra o erro no campo e não cria nada', async ({ page, request }) => {
    await openHome(page, request)
    const url = `ftp://destino.example/${randomUUID()}`
    await urlField(page).fill(url)
    await submit(page).click()

    const error = page.getByRole('alert').filter({ hasText: /inválid|https?/i })
    await expect(error).toBeVisible()
    // Ligado ao campo por aria-describedby, não só solto na página.
    await expect(urlField(page)).toHaveAccessibleDescription(/inválid|https?/i)
    await expect(urlField(page)).toHaveAttribute('aria-invalid', 'true')
    expect((await listLinks(request)).map((item) => item.originalUrl)).not.toContain(url)
  })

  test.describe('expiração', () => {
    // Fuso fixo, diferente de UTC: uma conversão errada apareceria no horário.
    test.use({ timezoneId: 'America/Sao_Paulo' })

    test('AC-001-6 cria com a expiração escolhida no calendário', async ({ page, request }) => {
      await openHome(page, request)
      const url = uniqueUrl()
      await urlField(page).fill(url)

      const expiry = page.getByRole('button', { name: /expira em/i })
      await expiry.click()
      await page.getByRole('button', { name: /próximo mês/i }).click()
      await page.getByRole('button', { name: /, 15 de / }).click()
      await page.getByRole('textbox', { name: 'Hora' }).fill('08:30')
      await page.getByRole('button', { name: 'Pronto' }).click()
      await expect(expiry).toContainText(/15\/\d{2}\/\d{4},? 08:30/)
      await submit(page).click()

      const top = items(page).first()
      await expect(top).toContainText(url)
      const link = (await listLinks(request)).find((item) => item.originalUrl === url)
      expect(link?.expiresAt).toMatch(/^\d{4}-\d{2}-15T11:30:00Z$/)
      const [year, month] = (link?.expiresAt ?? '').split('-')

      await top.getByRole('link', { name: /analytics/i }).click()
      await expect(page.getByText(new RegExp(`Expira em 15/${month}/${year},? 08:30`))).toBeVisible()
    })
  })
})
