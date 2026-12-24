import { defineConfig, devices } from '@playwright/test';

/**
 * Browser smoke tests against production builds of the web app and API.
 * Build first (`pnpm build`); the database must be migrated. Locally this
 * reuses servers already running on the ports below.
 */
const webPort = Number(process.env.E2E_WEB_PORT ?? 3000);
const apiPort = Number(process.env.E2E_API_PORT ?? 4000);
const baseURL = `http://localhost:${webPort}`;

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
    // Locally, use the installed Chrome instead of downloading a browser.
    channel: process.env.CI ? undefined : 'chrome',
  },
  projects: [
    {
      name: 'phone',
      use: { ...devices['Pixel 7'], channel: process.env.CI ? undefined : 'chrome' },
    },
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
    },
  ],
  webServer: [
    {
      command: 'node dist/main.js',
      cwd: '../api',
      url: `http://localhost:${apiPort}/v1/health`,
      env: { PORT: String(apiPort), CORS_ORIGINS: baseURL, APP_URL: baseURL },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
    {
      command: `pnpm exec next start --port ${webPort}`,
      url: `${baseURL}/login`,
      env: { API_INTERNAL_URL: `http://localhost:${apiPort}/v1` },
      reuseExistingServer: !process.env.CI,
      timeout: 60_000,
    },
  ],
});
