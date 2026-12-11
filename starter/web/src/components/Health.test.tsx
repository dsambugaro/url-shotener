// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import Health from './Health'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

test.each([
  [() => Promise.resolve(new Response('{}')), 'API: ok'],
  [() => Promise.resolve(new Response('', { status: 503 })), 'API: erro 503'],
  [() => Promise.reject(new Error('offline')), 'API: API indisponível'],
])('mostra o estado da API', async (fakeFetch, text) => {
  vi.stubGlobal('fetch', fakeFetch)
  render(<Health />)
  expect(await screen.findByText(text)).toBeTruthy()
})
