import { expect, test } from '@playwright/test'

// Um teste por critério de aceite, título começando pelo ID da spec (AC-NNN-n).
// `request` cobre a API, `page` cobre a tela. AC-000-* é o smoke do esqueleto;
// o AC-000-2 (tela inicial) foi substituído pelo AC-001-6.
test('AC-000-1 API responde com o banco no ar', async ({ request }) => {
  const res = await request.get('/api/v1/health')
  expect(res.status()).toBe(200)
  expect(await res.json()).toEqual({ status: 'ok' })
})

test('AC-000-3 documentação da API está publicada', async ({ request }) => {
  const spec = await request.get('/api/v1/openapi.json')
  expect(spec.status()).toBe(200)
  expect(Object.keys((await spec.json()).paths)).toContain('/api/v1/health')

  // Só o HTML: o Swagger UI vem de CDN e o eval não depende de internet.
  const docs = await request.get('/api/v1/docs')
  expect(docs.status()).toBe(200)
  expect(docs.headers()['content-type']).toContain('text/html')
})
