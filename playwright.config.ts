import { defineConfig, devices } from '@playwright/test';

/**
 * Tres motores: Chromium, Firefox y WebKit. `npm run e2e` los ejecuta todos;
 * `npm run e2e:chromium` (o `-- --project=firefox`) ejecuta uno solo.
 * Las capturas de documentación solo se escriben desde Chromium.
 */
const viewport = { width: 1920, height: 1080 };

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5173' },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport } },
  ],
  webServer: {
    command: 'npm run dev',
    url: 'http://localhost:5173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
