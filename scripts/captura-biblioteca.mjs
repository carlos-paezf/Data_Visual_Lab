// Capturas de la biblioteca en las resoluciones obligatorias. Uso: node scripts/captura-biblioteca.mjs
import { chromium } from '@playwright/test';
const SIZES = [[1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3840, 2160]];
const browser = await chromium.launch();
for (const [width, height] of SIZES) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.goto('http://localhost:5173/');
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.screenshot({ path: `docs/capturas/biblioteca-${width}x${height}.png` });
  const overflowX = await page.evaluate(() => document.querySelector('.library').scrollWidth > document.querySelector('.library').clientWidth);
  console.log(width, height, 'desborde horizontal:', overflowX);
  await page.close();
}
await browser.close();
