# Regresión · Carga completa, carga incremental y CDC

Verificación final de la Fase 7, ejecutada por la dirección técnica (Opus) el 2026-12-09.

## Código verificado

Base `6f4d4ae` (correcciones R1–R4) más los cambios del commit de cierre de la Fase 7 (documentación, benchmark,
incidentes 6 y 19, textos de capacidad). La regresión completa de Playwright corrió con parte de esos cambios en
curso; todo lo que cambió después (solo archivos de CDC) se volvió a verificar sobre el código final: Vitest completo
y todos los E2E de CDC en Chromium y WebKit (filas 2 y 8). Sin push: rama local por delante de `origin/main` (histórico, al cierre).

> Estado vigente (2026-12-09, posterior al cierre): el commit `1a72bd7` se publicó en `origin/main` tras autorización expresa del director; la afirmación «sin push» describe el estado al cierre de la fase.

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

## Regresión estable F8-G01 (Fase 8, 2026-12-09)

Primera regresión integral ejecutada según la regla de congelación (`docs/metodologia-agentes.md`).

| Elemento | Valor |
|---|---|
| Código | commit `1a72bd7` (cierre de la Fase 7), worktree aislado `../dvl-reg-g01` en HEAD separado, sin cambios durante la ejecución |
| Dependencias | `node_modules` del árbol principal enlazado (junction), sin instalación; Node v22.15.0; Playwright 1.65.2 |
| Configuración | `playwright.reg.config.ts` no versionada = `playwright.config.ts` con solo Chromium y WebKit, servidor propio (`reuseExistingServer: false`) en el puerto 5173 (fijado por `e2e/app.spec.ts`), reporte JSON adicional |
| Entorno | Windows 11, misma máquina con varios agentes ejecutando Vitest y mediciones en Node en paralelo (CPU cargada) |
| Inicio / fin | 09:16 – 10:20 (1,1 h) |

| Resultado | Cantidad | Clasificación |
|---|---:|---|
| Aprobadas | 3283 | — |
| Omitidas | 3 | capturas de documentación solo en Chromium (justificación vigente) |
| Fallidas en la ejecución original | 10 (todas WebKit) | ver abajo |
| Repetición aislada de las 10, en serie (`--last-failed --workers=1`) | 10 aprobadas | **repetido**, no ejecución limpia |

Clasificación de los 10 fallos (ningún fallo de producto ni de edición concurrente):
- **Entorno (3):** tiempo de prueba de 45 s agotado con la CPU cargada (`dq.spec.ts:834`, `ivf.spec.ts:596`,
  `medallion-u.spec.ts:238`, este último sin llegar a `data-ready` de la página). Pasan en 8,7 s, 18,7 s y 18,7 s.
- **Prueba (7):** `legibility.spec.ts` (Batch vs. Streaming, Presentación, 1280×720 caps. 3, 7, 8; 1366×768 caps. 4,
  11, 13; 1920×1080 cap. 13) midió un desbordamiento transitorio: la prueba esperaba 450 ms fijos antes de medir y,
  con la CPU cargada, el escenario aún no había terminado de ajustarse. Corrección (F8-G01): además de la espera, la
  prueba aguarda dos lecturas consecutivas iguales de la geometría del escenario (máx. 10 s); un desbordamiento
  permanente sigue fallando. Sin cambio de aserciones ni de timeouts de prueba.

Los 5 fallos de WebKit de la Fase 7 no se repitieron sobre el código inmutable. Esta ejecución no sustituye a la
regresión final de la Fase 8 (siete simuladores), que se ejecutará sobre el commit de cierre.
