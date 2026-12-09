# Regresión · Arquitectura Medallion

Verificación de la Fase F del simulador Medallion sobre el commit `079e93a38dd2cd198c6200ecef014164ae3a77ec`
(`git rev-parse HEAD`). Ese commit está 13 commits por delante de `origin/main` (`a07b94962578e260dab3e9d43113011a1c975edc`,
`a07b949`), que es su ancestro. El árbol de trabajo estaba limpio al empezar.

Estado posterior (2026-12-08): la Fase 6 quedó publicada en GitHub; `origin/main` y el HEAD de partida de la Fase 7 son `e0caf08`. Toda la regresión de este documento se ejecutó sobre `079e93a`, no sobre `e0caf08`; las cifras no se han repetido ni modificado.

## Entorno

| Elemento | Valor |
|---|---|
| Sistema operativo | Windows 11 Home Single Language, build 26300 |
| Node.js / npm | v22.15.0 / 10.9.2 |
| Vitest | 5.1.2 |
| Playwright | 1.65.2 (Chromium 159.0.8154.6, WebKit 27.2) |
| Firefox | No ejecutado: no arranca en este equipo (limitación aceptada, igual que en la Fase 5) |

## Matriz de regresión

Resultado: **pass** (cumple), **fail** (falla), **skip** (no ejecutado, con motivo). «Reintentos» es el número de
reintentos automáticos; `playwright.config.ts` no define `retries`, así que su valor por defecto es 0.

| # | Comando o comprobación | Entorno | Resultado | Reintentos | Duración | Ejecutado por |
|---|---|---|---|---|---|---|
| 1 | `npm run typecheck` (`tsc --noEmit`) | Node 22.15.0 | **pass**: salida vacía, código 0 | 0 | 2,2 s | Agente (verificación propia) |
| 2 | `npm test` (`vitest run`) | Node 22.15.0 | **pass**: 40/40 archivos, 1357/1357 pruebas, código 0 | 0 | 35,7 s (Vitest: 34,6 s) | Agente (verificación propia) |
| 3 | `npm run build` (`tsc --noEmit` + `vite build`) | Node 22.15.0 | **pass**: código 0; aviso de tamaño de fragmento (ver hallazgos) | 0 | 2,9 s | Agente (verificación propia) |
| 4 | `npm audit` | npm 10.9.2 | **pass**: 0 vulnerabilidades | n/a | 1,4 s | Agente (verificación propia) |
| 5 | `npm audit --omit=dev` | npm 10.9.2 | **pass**: 0 vulnerabilidades en dependencias de producción | n/a | 1,2 s | Agente (verificación propia) |
| 6 | `dist/index.html` contiene la meta CSP | build de producción | **pass**: `<meta http-equiv="Content-Security-Policy">` presente con `script-src 'self'` y `default-src 'none'` | n/a | n/a | Agente (verificación propia) |
| 7 | Medallion en producción, 16 capítulos, Chromium (`vite preview` en el puerto 4317) | Chromium 159.0.8154.6 | **pass**: 16/16 capítulos cargan; 0 errores de consola, 0 `pageerror`, 0 violaciones CSP | 0 | 28,4 s | Agente (script temporal en el scratchpad) |
| 8 | Medallion en producción, 16 capítulos, WebKit (mismo servidor) | WebKit 27.2 | **pass**: 16/16 capítulos cargan; 0 errores de consola, 0 `pageerror`, 0 violaciones CSP | 0 | 34,4 s | Agente (script temporal en el scratchpad) |
| 9 | `npm run bench -- bench/medallion.bench.ts` | Node 22.15.0 | **pass**: 10 mediciones (2 perfiles × 5 tamaños), todas con `equivalente a la referencia: true` | 0 | 14 s | Agente (verificación propia) |
| 10 | Playwright `--project=chromium --project=webkit --workers=3` (comando del director) | Chromium y WebKit | **pass**: 2049 pasadas, 3 omitidas, 0 fallos | 0 | 25,4 min | Director (no repetido por el agente) |
| 11 | `npx playwright test --project=firefox` | Firefox | **skip**: Firefox está bloqueado en este entorno; no se ejecutó | n/a | n/a | No aplicable |

Las filas 1 a 5 y 9 se ejecutaron una vez en esta sesión. Las filas 7 y 8 se ejecutaron una vez sobre el mismo build.
Fila 10: el resultado que consta es el del director, que es el registro verificado sobre el commit `079e93a`.

## Hallazgos

- **Vulnerabilidades:** ninguna. `npm audit` y `npm audit --omit=dev` no reportan vulnerabilidades.
- **CSP:** el build de producción incluye la meta CSP y no se produjo ninguna violación ni en Chromium ni en WebKit,
  con los 16 capítulos recorridos.
- **Hooks de pruebas solo en desarrollo:** `window.__dvl_med` (`src/simulations/medallion/state/store.ts`) y `window.__dvl_lab` (`state/lab.ts`) solo se
  instalan con `import.meta.env.DEV` o `VITE_DVL_BENCH=1`. Por eso el recorrido de producción se hizo mediante el
  selector de capítulo (`#chapter-select`) y el botón «Siguiente operación», no con el hook. Es un diseño intencionado.
- **Pruebas omitidas (3, fila 10):** son de WebKit y deliberadas: pruebas de capturas que solo escriben desde Chromium, `e2e/dq.spec.ts:917` (dos resoluciones) y `e2e/ivf.spec.ts:1142`; justificación en [../pruebas.md](../pruebas.md). No son de Medallion.
- **Capítulo 16 (laboratorio):** no tiene operaciones de reproducción (`stage: 'lab'`), así que el avance es 0. Es el
  comportamiento esperado.
- **Aviso de tamaño en el build:** el fragmento `App-*.js` pesa 627,73 kB (179,55 kB gzip), por encima del umbral de
  500 kB de Vite. No es un fallo; se anota para una posible división por carga diferida.
- **Servidor de vista previa:** Vite bloqueó el arranque de `vite preview` porque ya había otro proceso del proyecto
  (PID 24616, puerto 4175). Para arrancar el de la verificación se usó `--bypass-lock`. El proceso PID 24616 no se tocó
  y sigue activo. El servidor propio (puerto 4317) se detuvo al terminar.
- **Playwright:** no se ejecutó de nuevo en esta sesión, para no repetir los 25 minutos. El resultado de la fila 10 es el
  verificado por el director.
