import { defineConfig, devices } from '@playwright/test';

/**
 * Tres motores: Chromium, Firefox y WebKit. `npm run e2e` los ejecuta todos;
 * `npm run e2e:chromium` (o `-- --project=firefox`) ejecuta uno solo.
 * Las capturas de documentación solo se escriben desde Chromium.
 */
const viewport = { width: 1920, height: 1080 };
/**
 * Puerto del servidor de desarrollo. Por defecto 5173 (y se reutiliza un servidor ya abierto). Desde un worktree,
 * `DVL_E2E_PORT=5183` levanta un servidor propio en ese puerto: así la regresión no prueba por error el servidor de
 * otra copia de trabajo que ocupe el 5173 (docs/metodologia-agentes.md, congelación de la revisión, regla 3).
 */
const ISOLATED = Boolean(process.env.DVL_E2E_PORT);
const PORT = Number(process.env.DVL_E2E_PORT ?? 5173);

export default defineConfig({
  testDir: './e2e',
  timeout: 45_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport } },
  ],
  webServer: {
    command: ISOLATED ? `npx vite --port ${PORT} --strictPort` : 'npm run dev',
    url: `http://localhost:${PORT}`,
    // Con DVL_E2E_PORT el servidor es siempre propio: nunca se reutiliza el de otra copia de trabajo.
    reuseExistingServer: !ISOLATED,
    timeout: 60_000,
  },
});
