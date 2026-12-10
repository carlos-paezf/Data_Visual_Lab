# Regresión · Fase 9 (Data Lineage)

Fecha: 2026-12-10. Ejecutor: `scripts/regresion.mjs` (regresión por niveles, diseñada en el gate F9; ver [../metodologia-agentes.md](../metodologia-agentes.md)). Los fallos se clasifican como producto, entorno, prueba o edición concurrente. Una repetición se registra como «repetido».

## 1. Regresión integral N5 de los 8 simuladores · commit `68fd498`

Árbol principal, sin otra carga de pruebas. Configuración: Chromium y WebKit, 2 workers, retries 0, timeout de 45 s. El resumen del ejecutor marca «árbol con cambios sin confirmar»: son capturas de `docs/capturas`, que Playwright reescribe, y archivos de `.claude/`. No hay cambios en el código.

| Etapa | Resultado | Duración |
|---|---|---|
| `tsc --noEmit` | sin errores | 6,8 s |
| Vitest completo (158 archivos) | 3834 de 3834 | 280 s |
| Playwright, 35 specs, Chromium + WebKit | 4299 aprobadas, 3 omitidas, 2 fallidas, 0 flaky | 2,5 h |

**Fallos y clasificación:**

| Spec | Navegador | Error | Clasificación |
|---|---|---|---|
| `cdc-l5.spec.ts:120` · capítulo 16, laboratorio con 100 operaciones | WebKit | timeout de 45 s | **entorno**: carga de la ejecución larga |
| `dq.spec.ts:903` · axe 3840×2160, pregunta abierta | WebKit | contraste insuficiente: textos con colores intermedios (#2d616d, #5a616a sobre #0e1520) | **entorno** (probablemente axe midió durante una transición de opacidad; los colores medidos son intermedios) |

Ninguno es de Data Lineage. **Repetido:** los dos specs se ejecutaron aislados (WebKit, 1 worker, `--repeat-each=2`, mismo código) y pasaron: 380 de 380 en 18,9 min. La línea 903 de `dq.spec.ts` genera un test por pantalla, así que la repetición cubre todas las de esa matriz. No se cambió ningún timeout ni ninguna aserción.

**Omitidas (3):** capturas de documentación que solo se toman en Chromium (`dq.spec.ts`, capítulo 10, a 1280×720 y a 1920×1080; `ivf.spec.ts`, capturas).

Evidencia: `regresion-out/n5-68fd4986-20261210-181601/resumen.md`, sin versionar.

**Incidente de entorno al repetir:** Vite rechazó arrancar el servidor de Playwright porque había un bloqueo de un proceso de desarrollo ya inexistente (PID 43280). Se levantó un servidor nuevo en el puerto 5173 y la repetición lo reutilizó (`reuseExistingServer`).

## 2. Data Lineage en las rondas del cierre E

| Ejecución | Resultado |
|---|---|
| Re-verificación V3 (commit `4039438` + ronda 3), Playwright `dl.spec.ts` Chromium + WebKit | 226 de 226 |
| Opus sobre `68fd498`: `tsc` y `tests/dl-*` | sin errores; 716 de 716 (32 archivos) |
| Suite Vitest completa tras fijar `maxWorkers: 4` y plazos de 60 s | dos ejecuciones seguidas de 3803 de 3803 sin fallos y, ya con la ronda 3, 3834 de 3834 |
| `tests/dl-docs.test.ts` (documentación generada) | 6 de 6 |

## 3. Build, CSP y dependencias

| Comprobación | Resultado |
|---|---|
| `npm run build` | correcto; el chunk de Data Lineage (`App-*.js` que contiene el motor) pesa 464 kB, 135,6 kB gzip, por debajo del aviso de 500 kB. Vite sigue avisando por los chunks de otros tres simuladores (548–792 kB) |
| CSP en `dist/index.html` | presente: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'` |
| Ganchos de prueba en `dist/` | ninguno: `__dvl_dl` no aparece en el build de producción |
| `npm audit` | 0 vulnerabilidades |

## 4. Navegadores

Chromium y WebKit. Firefox no se ejecutó porque no arranca en este entorno (limitación aceptada desde la Fase 5; ver [../pruebas.md](../pruebas.md)).
