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
