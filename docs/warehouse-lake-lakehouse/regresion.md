# Regresión · Fase 8 (Data Warehouse vs. Data Lake vs. Lakehouse)

Fecha: 2026-12-09. Regla de congelación: cada ejecución se hizo sobre un commit fijo, en un worktree aislado con enlace a `node_modules`, sin ediciones en ese árbol. Los fallos se clasifican como producto, entorno, prueba o edición concurrente. Una repetición se registra como «repetido».

## 1. Regresión de los 7 simuladores · commit `348e31a`

Worktree `dvl-reg-f8`. Configuración de Playwright: la oficial, con servidor propio en el puerto 5173, Chromium y WebKit a 1920×1080, timeout de 45 s y 2 workers.

| Etapa | Resultado |
|---|---|
| `tsc --noEmit` | sin errores |
| Vitest (121 archivos, `--testTimeout=120000`) | 2984 de 2984 |
| Playwright, todos los specs, Chromium + WebKit | 4063 aprobadas, 2 fallidas, 3 omitidas (2,0 h) |

**Fallos y clasificación:**

| Spec | Navegador | Error | Clasificación |
|---|---|---|---|
| `wll-d.spec.ts:135` axe · inspector de Parquet y evaluación con pregunta abierta | WebKit | timeout de 45 s en `AxeBuilder.analyze` | **entorno**: carga concurrente |
| `wll-e.spec.ts:89` capítulo 11: conflictos y reintentos por variante | WebKit | timeout de 45 s en `locator.waitFor` | **entorno**: carga concurrente |

Durante esa ventana, otro agente ejecutaba Playwright en el árbol principal. **Repetido:** los dos tests se ejecutaron aislados (1 worker, WebKit, mismo commit y mismo worktree) y pasaron: 2 de 2 en 38 s. No se cambió ningún timeout ni ninguna aserción.

Las 3 omisiones vienen de condiciones dentro de los specs. Al menos dos son capturas de documentación que solo se toman en Chromium (`dq.spec.ts:917` e `ivf.spec.ts:1142`, omitidas en WebKit). El reporter `dot` no las identifica una a una, así que la tercera no se determinó. Ninguno de los specs de WLL contiene omisiones.

**Efecto colateral:** la regresión reescribió 92 capturas de `docs/capturas` en el worktree `dvl-reg-f8`. No se llevaron al repositorio.

## 2. Verificación de las correcciones R5 · commit `b53c1f9`

`348e31a` no incluye las correcciones de la verificación independiente (commit `fbabd9c`) ni el script de benchmark (`b53c1f9`). Para cubrirlos se ejecutó de nuevo en el worktree `dvl-ver-r5`, sin otra carga concurrente:

| Etapa | Resultado |
|---|---|
| `tsc --noEmit` | sin errores |
| Vitest (124 archivos, **timeouts por defecto**) | 3069 de 3069 |
| Playwright: `wll`, `wll-d`, `wll-e`, `wll-r3`, `wll-r5`, Chromium + WebKit | 684 de 684 (16,3 min) |

Todo pasó en una sola ejecución.

**Timeout observado por el agente de correcciones:** `wll-c-leaks` falló una vez por el timeout de 5 s mientras corría en paralelo con la regresión. Aislado tarda 1,4 s y aquí pasó con el timeout por defecto. Se clasifica como **entorno**.

**Specs nombrados de forma explícita:** Playwright trata un glob como `e2e/wll*.spec.ts` como expresión regular y solo selecciona `wll.spec.ts`. Por eso los specs se pasan uno a uno.

## 3. Navegadores

Chromium y WebKit. Firefox no se ejecutó: no arranca en este entorno (limitación aceptada desde la Fase 5; ver [../pruebas.md](../pruebas.md)).
