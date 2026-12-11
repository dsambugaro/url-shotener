import { defineConfig, devices } from '@playwright/test'

// `make evals` roda numa stack isolada; avulso usa a do `make up`; BASE_URL aponta para outro ambiente.
export default defineConfig({
  testDir: 'evals',
  use: { baseURL: process.env.BASE_URL ?? 'http://localhost:3000', trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
})
