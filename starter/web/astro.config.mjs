// @ts-check
import react from '@astrojs/react'
import { defineConfig } from 'astro/config'

const api = process.env.API_URL ?? 'http://localhost:8090'

export default defineConfig({
  integrations: [react()],
  // O realce de código usa estilo inline, que a CSP bloqueia.
  markdown: { syntaxHighlight: false },
  // CSP em <meta> com hashes automáticos (vale no build, não no dev). Estilo inline (`style=`) é bloqueado: use classes.
  security: {
    csp: {
      directives: [
        "default-src 'self'",
        "img-src 'self' data:",
        "font-src 'self'",
        "connect-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ],
    },
  },
  // A segunda regra é o link curto, que no build passa pelo nginx.
  vite: { server: { proxy: { '/api': api, '^/[A-Za-z0-9]{7}(\\?.*)?$': api } } },
})
