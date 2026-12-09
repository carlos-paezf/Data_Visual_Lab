# Regresión · Carga completa, carga incremental y CDC

Verificación final de la Fase 7, ejecutada por la dirección técnica (Opus) el 2026-12-09.

## Código verificado

Base `6f4d4ae` (correcciones R1–R4) más los cambios del commit de cierre de la Fase 7 (documentación, benchmark,
incidentes 6 y 19, textos de capacidad). La regresión completa de Playwright corrió con parte de esos cambios en
curso; todo lo que cambió después (solo archivos de CDC) se volvió a verificar sobre el código final: Vitest completo
y todos los E2E de CDC en Chromium y WebKit (filas 2 y 8). Sin push: rama local por delante de `origin/main`.

## Entorno

| Elemento | Valor |
|---|---|
| Sistema operativo | Windows 11 Home Single Language, build 26300 |
| Node.js / npm | v22.15.0 / 10.9.2 |
| Playwright | 1.65.2 (Chromium y WebKit) |
| Firefox | No ejecutado: no arranca en este equipo (limitación aceptada desde fases anteriores) |

## Matriz de regresión

`playwright.config.ts` no define reintentos automáticos.

| # | Comando o comprobación | Entorno | Resultado | Duración |
|---|---|---|---|---|
| 1 | `tsc --noEmit` | Node | pass | — |
| 2 | `vitest run` (todo el repositorio, código final) | Node | pass: 59 archivos, 1787 pruebas | — |
| 3 | `npm run build` | Node | pass | — |
| 4 | `npm audit` y `npm audit --omit=dev` | npm | pass: 0 vulnerabilidades en ambos | — |
| 5 | Build normal: meta CSP en `dist/index.html` (`default-src 'none'`…); sin `__dvl_` ni `__fixture` en `dist/`; únicas URL en los bundles: `http://www.w3.org` (espacios de nombres SVG) y `https://react.dev` (mensajes de error de React), ninguna petición externa | build | pass | — |
| 6 | Playwright `--project=chromium --project=webkit`, los 6 simuladores | Chromium y WebKit | 3288 pass, 3 skip, 5 fail (ver nota) | 25,5 min |
| 7 | Repetición aislada de los 5 fallos | WebKit | pass (los 5) | — |
| 8 | Todos los E2E de CDC sobre el código final (`e2e/cdc*`) | Chromium y WebKit | pass: 1180 (590 + 590) | 8,0 min |
| 9 | Visor de código compartido (R3-11) en los demás simuladores | Chromium y WebKit | cubierto por la fila 6 sin fallos fuera de CDC | — |
| 10 | Benchmark de interfaz CDC en producción | Chromium | ver [benchmarks.md](benchmarks.md) | — |
| 11 | `--project=firefox` | Firefox | skip: bloqueado en este entorno | — |

Nota sobre la fila 6: los 5 fallos fueron de CDC en WebKit (3 de `cdc-l5` a 2560×1440 y 3840×2160, 2 de
`cdc-r3-layout`) mientras un agente editaba archivos de CDC con el servidor de desarrollo recargando en caliente.
Repetidos aislados pasan (fila 7). La repetición aislada detectó una aserción E2E con el texto anterior de capacidad
(«acotado provisionalmente»); se actualizó y pasa en ambos navegadores. Los 3 omitidos son capturas de documentación
que solo se escriben desde Chromium (`e2e/dq.spec.ts:917`, `e2e/ivf.spec.ts:1142` y `saveDocShot`).

## Resumen

Sin fallos atribuibles al producto. Los otros cinco simuladores (Batch vs. Stream, ETL vs. ELT, Data Quality,
Integración vs. Federación, Medallion) pasan en Chromium y WebKit tras el cambio del visor de código compartido.
Firefox sigue sin verificarse en este entorno.
