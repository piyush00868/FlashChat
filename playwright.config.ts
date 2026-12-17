import { defineConfig } from '@playwright/test'
const baseURL = 'http://127.0.0.1:4037'
export default defineConfig({
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 45000,
  reporter: 'list',
  use: { baseURL, trace: 'off', screenshot: 'off', video: 'off', actionTimeout: 5000 },
  projects: [
    { name: 'Chromium', use: { browserName: 'chromium' } },
    { name: 'Firefox', use: { browserName: 'firefox' } },
  ],
  webServer: {
    command: 'npm start',
    url: baseURL + '/healthz',
    env: { PORT: '4037', NODE_ENV: 'development' },
    timeout: 20000,
  },
})
