import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:5174'
export default defineConfig({
  testDir: './e2e',
  timeout: 95_000,
  use: {
    baseURL,
    viewport: { width: 320, height: 740 },
    launchOptions: process.env.GENESIS_BROWSER_PATH ? { executablePath: process.env.GENESIS_BROWSER_PATH } : {}
  },
  webServer: {
    command: 'npm run dev',
    url: baseURL,
    reuseExistingServer: false,
    env: {
      VITE_FIREBASE_PROJECT_ID: '',
      GENESIS_PORT: '5174',
      GENESIS_API_PORT: '8788',
      GENESIS_SAVE_PATH: '.genesis/browser-' + process.pid + '.json'
    }
  }
})
