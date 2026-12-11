import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { Page } from '@playwright/test';

/**
 * Captura de documentación. La imagen se toma en memoria y se escribe con reintentos: en Windows otro proceso
 * (indexador, cliente de Git) puede tener el archivo abierto un instante y la escritura directa falla con
 * `UNKNOWN: unknown error, open`. Es un problema del entorno, ajeno a lo que la prueba comprueba.
 */
export async function saveShot(page: Page, path: string, options: { type?: 'png' | 'jpeg'; quality?: number } = {}): Promise<void> {
  const image = await page.screenshot(options);
  mkdirSync(dirname(path), { recursive: true });
  for (let attempt = 1; ; attempt++) {
    try { writeFileSync(path, image); return; } catch (error) {
      if (attempt >= 5) throw error;
      await page.waitForTimeout(150 * attempt);
    }
  }
}

/** Las capturas de documentación (`docs/capturas/`) las escribe un solo navegador: con el mismo nombre, WebKit pisaría las de Chromium. */
export const DOC_SHOT_SKIP = 'Las capturas de documentación solo se escriben desde Chromium.';

/**
 * Captura de documentación solo desde Chromium (patrón: `test.skip(browserName !== 'chromium', DOC_SHOT_SKIP)`). Se usa en las pruebas que
 * además comprueban el diseño: en WebKit esas comprobaciones se ejecutan igual y solo se omite la escritura de la imagen.
 */
export async function saveDocShot(page: Page, browserName: string, path: string, options: { type?: 'png' | 'jpeg'; quality?: number } = {}): Promise<void> {
  if (browserName !== 'chromium') return;
  await saveShot(page, path, options);
}

/**
 * Diferencia legítima entre navegadores: Safari (WebKit) recorre con Tab los botones y campos, pero no los
 * enlaces, salvo que el usuario active «Pulsar Tab para resaltar cada ítem» o use Opción+Tab. No es un defecto
 * de la aplicación: los enlaces siguen siendo enfocables y activables con Intro.
 */
export const tabSkipsLinks = (browserName: string): boolean => browserName === 'webkit';

/**
 * Espera a que el simulador termine de montarse (incluidos sus efectos). En desarrollo React monta, desmonta
 * y vuelve a montar (StrictMode); el desmontaje simulado pausa la reproducción, así que actuar antes de que
 * termine produce carreras que no existen para una persona.
 */
export const simReady = (page: Page) => page.locator('.app[data-ready="true"]').waitFor();

/**
 * Espera a que terminen las animaciones y transiciones finitas del documento (las infinitas, p. ej. un indicador de carga, se ignoran).
 * Antes de un análisis de contraste con axe: la tarjeta de pregunta entra con un fundido de opacidad (`shell-rise`, 0,2 s) y axe mezcla
 * el color con la opacidad en ese instante. En WebKit a 3840×2160 un fotograma tarda cientos de ms, así que una espera fija no basta
 * (medido: 11 falsos positivos de color-contrast con opacidad 0,36; en reposo, 0).
 */
export async function settleAnimations(page: Page): Promise<void> {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));
}
