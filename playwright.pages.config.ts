import { defineConfig, devices } from '@playwright/test';

/**
 * Pruebas de publicación (docs/github-pages.md): el build de producción de `dist/` servido bajo /Data_Visual_Lab/,
 * igual que en GitHub Pages, nunca el servidor de desarrollo. Requiere `npm run build` antes.
 * `npm run e2e:pages` (Chromium + WebKit) o `npm run e2e:pages -- --project=chromium`.
 */
const viewport = { width: 1920, height: 1080 };
const PORT = 4180;
/** Con `DVL_PAGES_URL` (p. ej. https://carlos-paezf.github.io/Data_Visual_Lab/) se prueba el despliegue real, sin servidor local. */
const LIVE = process.env.DVL_PAGES_URL;

export default defineConfig({
  // Carpeta propia: estos specs necesitan el build (no el servidor de desarrollo de playwright.config.ts) y quedan
  // fuera de los grupos de scripts/regresion.mjs; su nivel es la publicación (docs/github-pages.md).
  testDir: './e2e-pages',
  timeout: 60_000,
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: LIVE ?? `http://127.0.0.1:${PORT}/Data_Visual_Lab/` },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport } },
  ],
  webServer: LIVE ? undefined : {
    command: `node scripts/serve-pages.mjs --port ${PORT}`,
    url: `http://127.0.0.1:${PORT}/Data_Visual_Lab/`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
