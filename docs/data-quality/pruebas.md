# Pruebas — Data Quality & Integrity

## Unitarias y de dominio (Vitest)

| Archivo | Pruebas | Cubre |
|---|---:|---|
| `tests/dq-domain.test.ts` | 17 | Escenario base, conservación de estados, métricas, determinismo, orden de filas, estado parcial |
| `tests/dq-treatment.test.ts` | 19 | Índice y políticas, veredictos (incl. DQ-01/02/03/13), propósitos, remediación y validaciones (DQ-09/10/11, QA-05..08), reglas hostiles |
| `tests/dq-integrity.test.ts` | 10 | DML con restricciones o detección, cascada y SET NULL, causa raíz, gobernanza |
| `tests/dq-profiling.test.ts` | 22 | Cuartiles, Tukey, histograma, patrones, tipos (incl. no finitos), comparación de perfiles |
| `tests/dq-ml.test.ts` | 23 | Determinismo, partición sin fuga, preprocesamiento solo con entrenamiento, métricas, saneado |
| `tests/dq-generator.test.ts` | 20 | Manifiesto, ajustes (entrada/capacidad/redondeo), recompras benignas, detección par/registro, excluidos por ERROR |
| `tests/dq-module.test.ts` | 52 | Capítulos, variantes, bandas, preguntas con cifras del motor, candado en `viewAt`, almacén robusto |
| `tests/extensibility.test.ts` | +1 | Ningún simulador importa de otro (ARQ4-02) |

## E2E (Playwright, Chromium y WebKit; Firefox no disponible en el entorno)

`e2e/dq.spec.ts`: recorrido por capítulos, modos, laboratorio, entradas hostiles, teclado, maquetación, candado por
capítulo (16 casos que buscan respuestas en texto, `sr-only`, `title`, `aria-label` y `data-state`) y axe
(wcag2a/aa/21/22aa) en 1280×720 y 1920×1080 (todos los estados) y en 1366×768, 2560×1440 y 3840×2160 (estados
base y de evaluación).

## Ejecuciones registradas

Los resultados originales se conservan; las repeticiones se registran aparte.

| Fecha | Commit | Ejecución | Resultado |
|---|---|---|---|
| 2026-12-07 | `06ffd5c` | E2E completa, 3 simuladores (tras cambio de `CodeListing`) | 826 pasan, 2 omitidas |
| 2026-12-07 | `1325e85` | Vitest completo (incluía pruebas temporales de un revisor) | 514 pasan |
| 2026-12-07 | `9744f7b` + UI en curso | Vitest completo | 414 pasan, 2 fallan en `dq-module` (expectativa de gobernanza antigua y cambio de banda en curso); corregidas en `5571576` |
| 2026-12-07 | `5571576` | Vitest completo | 421 pasan |
| 2026-12-07 | `5571576` | E2E de Data Quality (implementador) | 282 pasan, 2 omitidas, 6 fallan (expresiones del candado demasiado amplias); repetición de las 6: pasan |
| 2026-12-07 | `5571576` | **E2E completa, 3 simuladores** | **954 pasan, 2 omitidas, 0 fallan** (11,6 min) |
| 2026-12-07 | QA-11 + axe 5 resoluciones | E2E de Data Quality | 474 pasan, 2 omitidas, 0 fallan (4,9 min) |
| 2026-12-07 | cierre | Vitest completo | 422 pasan |

## Verificaciones independientes

| Verificación | Quién | Resultado |
|---|---|---|
| Correcciones de dominio (DQ, QA, DS-01) | Sonnet, no implementador | 19 corregidos, QA-04 parcial; 2 defectos nuevos → corregidos en `1235b8d` |
| Candado de Evaluación (FE-01..06, QA-11) | Sonnet, no implementador | 6 corregidos, QA-11 parcial (cap. 12 pos. 7) → corregido después |

## Seguridad y build

- `npm run build`: sin `__dvl_` ni `DVL_BENCH` en `dist/`; CSP `default-src 'none'` en `dist/index.html`.
- `src/`: sin `eval`, `new Function`, `innerHTML`, `dangerouslySetInnerHTML`, `fetch`, XHR, WebSocket ni `sendBeacon`.
- `npm audit --omit=dev`: 0 vulnerabilidades.
