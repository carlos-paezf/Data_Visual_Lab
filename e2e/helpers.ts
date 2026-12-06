import type { Page } from '@playwright/test';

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
