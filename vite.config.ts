import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** CSP solo en el build de producción (en desarrollo Vite necesita scripts en línea). */
const csp = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";
const cspPlugin = (): Plugin => ({
  name: 'csp-prod',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' }],
});

// base relativo: el sitio estático funciona desde cualquier subcarpeta.
export default defineConfig({
  base: './',
  plugins: [react(), cspPlugin()],
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Fiabilidad bajo carga: con tantos procesos como núcleos los tiempos se disparan y algunas pruebas pesadas fallan por plazo.
    // La mitad de los núcleos y un plazo realista (las pruebas más lentas de la suite tardan pocos segundos en solitario).
    maxWorkers: 4,
    // Plazos pensados para la suite completa bajo carga (otras pruebas y procesos compiten por la CPU): las pruebas pesadas de
    // Medallion y CDC tardan 2-3 s solas pero 15-35 s con la máquina saturada. Aislar un fallo: ejecutar el archivo en solitario.
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
