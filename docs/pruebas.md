# Pruebas

## Cómo ejecutarlas

```powershell
npm run typecheck
```

```powershell
npm test
```

```powershell
npm run e2e
```

```powershell
npm run bench
```

`npm run e2e` levanta el servidor de desarrollo si no está activo (puerto 5173). El benchmark de interfaz
(`node scripts/bench-ui.mjs <etiqueta>`) y las capturas (`node scripts/capturas.mjs`,
`node scripts/captura-biblioteca.mjs`) requieren el servidor de desarrollo activo.

## Regresión por niveles (Fase 9)

La estrategia (propósito, disparador y congelación de cada nivel) es normativa y está en
[`metodologia-agentes.md`](metodologia-agentes.md#regresión-por-niveles-desde-la-fase-9). Aquí solo se describe cómo
ejecutarla con `scripts/regresion.mjs` (atajo: `npm run regresion -- <nivel> …`).

```powershell
node scripts/regresion.mjs n1 --workers 2
node scripts/regresion.mjs n2
node scripts/regresion.mjs n3 --modules data-lineage      # exige --modules (id o alias: bvs, etl, dq, ivf, med, cdc, wll, plataforma)
node scripts/regresion.mjs n4 --base <commit-de-la-ultima-N5>
node scripts/regresion.mjs n5 --browsers chromium,webkit --workers 2
node scripts/regresion.mjs --validate                      # solo comprueba la asignación y muestra el reparto
```

| Nivel | Qué ejecuta el script |
|---|---|
| `n1` | Vitest completo + `e2e/smoke.spec.ts` y `e2e/library.spec.ts` |
| `n2` | Vitest completo + `shell`, `motion`, `library` y `legibility` |
| `n3` | Vitest completo + todos los specs de los módulos de `--modules` |
| `n4` | Vitest completo + todos los specs de los grupos afectados según `git diff --name-only <base>..HEAD` (`--base` obligatorio). Un cambio en `src/shared`, `src/platform`, `src/styles`, en un ayudante común o en la configuración global cuenta como «plataforma + todos» |
| `n5` | `tsc --noEmit`, Vitest completo y los 33 specs actuales |

Opciones: `--browsers` (por omisión `chromium,webkit`), `--workers` (por omisión 2), sin reintentos (`retries 0`).
No se ejecutan dos niveles a la vez ni con otras pruebas en paralelo (N3–N5).

- **Smoke (`e2e/smoke.spec.ts`)**: un test por simulador disponible. Lee los ids de `src/platform/catalog.ts` (entradas
  `available`), por lo que cubre un simulador nuevo en cuanto entra al catálogo. `npm run test:smoke` lo ejecuta solo.
- **Asignación de specs**: cada `e2e/*.spec.ts` y `tests/*.test.ts` debe pertenecer a exactamente un grupo definido en
  `GROUPS` (`scripts/regresion.mjs`). Un archivo sin grupo hace fallar el script al arrancar, de modo que ningún spec
  queda fuera de N5 por olvido. Al añadir un simulador se añade su grupo (carpeta y prefijo) en esa lista.
- **Specs nombrados**: se pasan a Playwright uno a uno, nunca con comodines. El script comprueba además que los archivos
  del reporte JSON coinciden con los pedidos.
- **Evidencia**: `regresion-out/<nivel>-<commit corto>-<fecha>/` (ignorado por Git) con `resumen.json` y `resumen.md`:
  nivel, commit y si el árbol tenía cambios, specs, navegadores, workers, duración de `tsc`, Vitest y Playwright, y
  aprobadas, omitidas (una a una, con motivo), fallidas y flaky por separado. Incluye también los JSON crudos
  (`vitest.json`, `playwright.json`). Las repeticiones manuales se registran aparte.

## Baseline de la Fase 5 (cuatro simuladores; histórico)

Ejecución del 7 de diciembre de 2026 sobre `5cff12d`. Estado posterior (2026-12-08): este baseline fue superado por la regresión de la Fase 6 (cinco simuladores, sección siguiente); se conserva sin cambios como registro de la Fase 5.

**Entorno:** Windows 11 Home, Node v22.15.0, Vitest 5.1.2, Playwright 1.65.2.

**Simuladores:** Batch vs. Stream, ETL vs. ELT, Data Quality & Integrity e Integración vs. Federación.

**Detalle:** [integration-vs-federation/pruebas.md](integration-vs-federation/pruebas.md), con las dos ejecuciones
previas, que tuvieron fallos y no se combinan con esta.

| Tipo | Comando | Resultado |
|---|---|---|
| Tipos | `npm run typecheck` | Sin errores |
| Unitarias e integración | `npm test` | **651/651** (27 archivos) |
| E2E | `npx playwright test --project=chromium --project=webkit` | Chromium **771** pasan; WebKit **768** pasan y **3** omitidas; **0 fallan**; 0 reintentos; 11 min 54 s |
| Firefox | — | **No ejecutado**: el navegador no arranca en este equipo. Limitación aceptada |
| Build | `npm run build` | Correcto. CSP presente y efectiva en Chromium y WebKit; sin ganchos `__dvl*`, `eval`, `new Function` ni fixture en `dist/` |
| Dependencias | `npm audit`, `npm audit --omit=dev` | 0 vulnerabilidades en ambos |

**Omitidas.** Las 3 están en WebKit y son deliberadas: `dq.spec.ts` «capturas del capítulo 10» (1280×720 y 1920×1080)
e `ivf.spec.ts` «capturas de documentación». Escriben capturas y solo corren en Chromium. No se cuentan como aprobadas.

Las secciones siguientes son históricas.

## Fase 6 (Medallion): quinto simulador

La Fase 6 añade el simulador Arquitectura Medallion. El baseline de arriba es el de cuatro simuladores (Fase 5). La regresión de la Fase 6, la más reciente y de cinco simuladores, se ejecutó sobre el commit `079e93a` (no sobre `e0caf08`, el HEAD publicado en `origin/main` al arrancar la Fase 7). Sus cifras están en [medallion/regresion.md](medallion/regresion.md) y el inventario de suites en
[medallion/pruebas.md](medallion/pruebas.md).

| Tipo | Resultado reportado al cierre de la Fase 6 (detalle y entorno en `medallion/regresion.md`) |
|---|---|
| Tipos | `npm run typecheck` sin errores |
| Commit ejecutado | `079e93a` (la Fase 6 está publicada en `e0caf08`) |
| Unitarias e integración | `npm test`: **1357/1357** (40 archivos), con 12 archivos `tests/medallion-*.test.ts` y `tests/shared-random.test.ts` |
| E2E | Chromium y WebKit con `--workers=3`: 2049 pasan, 3 omitidas, 0 fallan (unos 25 min); cuatro archivos `e2e/medallion*.spec.ts` |
| Benchmark | `bench/medallion.bench.ts`: 10 mediciones (2 perfiles × 5 tamaños), todas equivalentes a la referencia independiente |
| Firefox | No ejecutado: no arranca en este equipo (igual que en la Fase 5) |
| Omitidas (3) | WebKit; son pruebas de capturas que solo escriben desde Chromium: `e2e/dq.spec.ts:917` (dos resoluciones) e `e2e/ivf.spec.ts:1142`. Mismo motivo que las 3 de la Fase 5 |

Qué añade la fase a la estrategia de pruebas: **oráculo independiente** (`reference.ts` y `labReference.ts` se contrastan con el motor, incluida una prueba de fuzz con concesiones), **pruebas adversariales de datos hostiles**
(nombres como `__proto__`, instantes no enteros, enumerados con espacios), **pruebas de contenido** que fijan las cifras de la prosa frente al motor, valores dorados del generador compartido
(`tests/shared-random.test.ts`) y E2E de legibilidad (objetivo en dos líneas, desbordes a 2560 y 3840, tipografía mínima de 12 px).

## Fase 7 (CDC): sexto simulador

La Fase 7 añade el simulador Carga completa, carga incremental y captura de cambios (`change-data-capture`). Inventario por archivo y tipo de prueba: [change-data-capture/pruebas.md](change-data-capture/pruebas.md). La regresión final de los seis simuladores **está hecha** ([change-data-capture/regresion.md](change-data-capture/regresion.md)): `tsc` sin errores; Vitest 59 archivos / 1.787 pruebas; Playwright en Chromium y WebKit 3.288 aprobadas, 3 omitidas y 5 fallidas en la ejecución original durante ediciones concurrentes, aprobadas al repetirlas aisladas; E2E de CDC 1.180. Las cifras de la tabla de abajo son las **históricas** del momento de redactar esta sección, no la regresión final.

| Tipo | Estado al redactar esta sección (2026-12-09) |
|---|---|
| Unitarias, propiedad, diferencial, adversarial, mutación, fugas y sincronía documental | `npx vitest run tests/cdc-`: 17 archivos, 410 casos, 0 fallidos |
| E2E | Siete archivos `e2e/cdc*.spec.ts`: 590 pruebas por proyecto según `playwright test --list` (Chromium); no se ejecutaron al redactar esta sección. La bitácora registra 590 en Chromium y 19 de `cdc-r3-layout` en WebKit |
| Regresión final de los 6 simuladores | Hecha posteriormente (2026-12-09): ver arriba y [change-data-capture/regresion.md](change-data-capture/regresion.md) |
| Firefox | No ejecutado: no arranca en este equipo (igual que en fases anteriores) |

Qué añade la fase a la estrategia de pruebas: **oráculo independiente** escrito por otro agente que no vio el motor (`reference.ts`) y pruebas diferenciales motor-oráculo; **propiedades con 320 secuencias aleatorias con semilla**; **pruebas de mutación** (`MutationHooks`) que rompen a propósito `versioned-upsert`, `commit-only` y la detección de huecos;
**pruebas de fugas** del candado (capítulo × variante × posición); **regresiones por hallazgo** de las revisiones R1–R4 (`cdc-review-fixes.test.ts`) y **pruebas geométricas** de maquetación (`e2e/cdc-r3-layout.spec.ts`). Los ganchos `window.__dvl_cdc` y `window.__dvl_cdc_lab` solo existen con `DEV` o `VITE_DVL_BENCH=1`.

## Estado vigente tras integrar GitHub Pages (2026-12-10)

Cifras sobre `b66b6c0`, el commit desplegado por el workflow «Publicar en GitHub Pages» (8 simuladores, 125 capítulos). Detalle de la publicación: [github-pages.md](github-pages.md).

| Ejecución | Resultado |
|---|---|
| `npm run typecheck` | Sin errores |
| `npm test` (Vitest) | 163 archivos / 3.978 pruebas |
| `npm run e2e:pages` (`e2e-pages/pages.spec.ts`; Chromium + WebKit; build local servido bajo `/Data_Visual_Lab/`) | 22 de 22 |
| Regresión dirigida tras la fusión: `dl`, `app`, `shell` y `smoke` (Chromium + WebKit) | 271 de 271 |
| Firefox | Está en `playwright.config.ts`, pero no arranca en este equipo (`spawn UNKNOWN`): limitación aceptada |

No se repitió una N5 integral tras integrar Pages: la última es la de la Fase 9 sobre `68fd498` (siguiente sección). Fase 10 (Data Governance) en curso: sus pruebas no forman parte de estas cifras; su estrategia (niveles, matriz de tres vías, mutantes, huellas e invariantes con su prueba) está en [data-governance/pruebas.md](data-governance/pruebas.md) y sus ejecuciones en [data-governance/bitacora.md](data-governance/bitacora.md).

## Fase 9 (Data Lineage): octavo simulador

La Fase 9 añade el simulador Data Lineage (`data-lineage`) y la regresión por niveles (`scripts/regresion.mjs`, N1–N5). Las cifras de la Fase 8 y anteriores son históricas; la última regresión integral N5 es esta (sobre `68fd498`, antes de integrar Pages; las cifras vigentes tras Pages están en la sección anterior). Detalle, clasificación de fallos y entorno: [data-lineage/regresion.md](data-lineage/regresion.md).

| Ejecución | Resultado |
|---|---|
| N5 de los 8 simuladores, commit `68fd498` | `tsc` sin errores; Vitest 158 archivos / 3.834; Playwright Chromium + WebKit (35 specs): 4.299 aprobadas, 3 omitidas, 2 fallidas |
| Las 2 fallidas | WebKit, no son de Data Lineage: `cdc-l5.spec.ts:120` (timeout) y `dq.spec.ts:903` (axe 3840×2160, contraste medido a mitad de una transición). Clasificadas como **entorno**. Aisladas, con `--repeat-each=2`: 380 de 380, sin cambiar timeouts ni aserciones |
| Data Lineage, re-verificación V3 | `e2e/dl.spec.ts` Chromium + WebKit: 226 de 226; `tests/dl-*`: 716 de 716 |
| Documentación generada | `tests/dl-docs.test.ts` (`UPDATE_DL_DOCS=1` para regenerar): guía docente, banco de preguntas, incidentes y métricas |
| Firefox | No ejecutado: no arranca en este equipo |

Qué añade la fase: **oráculo independiente** (`domain/reference.ts`, solo importa tipos), **matriz escenarios × invariantes** contra el motor y las consultas reales (`dl-bint-matrix`), **fuzz de impacto sin falsos negativos** en los niveles registro, columna y tabla (`dl-b2-round2`), **barrido de fugas** del candado sobre todas las vistas, sin distinguir mayúsculas ni tildes (`dl-c-closure`), y **cotas de rendimiento** de orden de magnitud (`dl-b1-perf`). Vitest corre con `maxWorkers: 4` y plazos de 60 s (`vite.config.ts`). El gancho `window.__dvl_dl` solo existe con `DEV` o `VITE_DVL_BENCH=1`.

## Fase 8 (WLL): séptimo simulador

La Fase 8 añade el simulador Data Warehouse vs. Data Lake vs. Lakehouse (`warehouse-lake-lakehouse`). Las cifras de las secciones de la Fase 7 y anteriores son históricas; las vigentes son estas. Detalle, clasificación de fallos y entorno: [warehouse-lake-lakehouse/regresion.md](warehouse-lake-lakehouse/regresion.md).

| Ejecución | Resultado |
|---|---|
| Regresión de los 7 simuladores, commit `348e31a` | `tsc` sin errores; Vitest 121 archivos / 2.984 (con `--testTimeout=120000`); Playwright Chromium + WebKit: 4.063 aprobadas, 3 omitidas, 2 fallidas |
| Las 2 fallidas | Timeouts de 45 s en WebKit (`wll-d.spec.ts:135`, axe; `wll-e.spec.ts:89`, capítulo 11). Clasificadas como **entorno** (otro agente ejecutaba Playwright en paralelo). Aisladas, mismo commit: 2 de 2 aprobadas, sin cambiar timeouts ni aserciones |
| Código final, commit `b53c1f9` (correcciones R5), sin carga | `tsc` sin errores; Vitest 124 archivos / 3.069 con timeouts por defecto; Playwright de los 5 specs de WLL (`wll`, `wll-d`, `wll-e`, `wll-r3`, `wll-r5`) en Chromium + WebKit: 684 de 684 en una pasada |
| Firefox | No ejecutado: no arranca en este equipo (igual que en fases anteriores) |

Las 3 omitidas no son de WLL: al menos dos son capturas que solo se toman en Chromium (`dq.spec.ts:917`, `ivf.spec.ts:1142`). Un timeout de 5 s de `wll-c-leaks` observado con carga concurrente pasó aislado (1,4 s) y se clasifica como entorno.

**Hallazgo metodológico:** Playwright interpreta los argumentos de archivo como expresiones regulares, no como globs. `e2e/wll*.spec.ts` solo selecciona `wll.spec.ts` (el `*` repite la `l`), de modo que una ejecución así parece verde sin haber corrido `wll-d`, `wll-e`, `wll-r3` ni `wll-r5`. Hay que nombrar los specs uno a uno. El gancho `window.__dvl_wll` solo existe con `DEV` o `VITE_DVL_BENCH=1`.

## Cierre de la Fase 3 (ETL vs. ELT)

Última ejecución: 6 de diciembre de 2026, Windows 11, sobre el commit `ba77099` (los commits posteriores solo cambian
documentación y capturas). Detalle del módulo en [etl-vs-elt/pruebas.md](etl-vs-elt/pruebas.md).

| Tipo | Alcance | Resultado |
|---|---|---|
| Verificación de tipos | `tsc --noEmit` (estricto) | Sin errores |
| Vitest | 8 archivos: motor 54, Fase 2 53, plataforma 18, extensibilidad 9, contratos del armazón 10, núcleo compartido 16, dominio ETL/ELT 68, módulo ETL/ELT 28 | **256/256** |
| Playwright, regresión completa | 12 archivos, 333 pruebas por navegador (229 de Batch vs. Stream y plataforma, sin cambios; 62 + 42 de ETL vs. ELT) | Chromium **333/333**, WebKit **333/333** |
| Firefox | — | **No ejecutado**: el navegador no arranca en este equipo. Limitación aceptada |
| Build de producción | `npm run build` | Correcto; CSP presente; sin `__dvl`, `__dvl_etl`, `__fixture` ni fixture en `dist/`; sin URL de otros orígenes salvo espacios de nombres y enlaces de error de React |
| Dependencias | `npm audit` | 0 vulnerabilidades |
| Benchmarks | Motor e interfaz de ETL vs. ELT | Ejecutados antes de la segunda comprobación; ver [etl-vs-elt/benchmarks.md](etl-vs-elt/benchmarks.md). El de Batch vs. Stream no se repitió (su motor no cambió) |

La matriz siguiente es la del cierre de la Fase 2.2 y se conserva como histórico.

## Matriz de pruebas (cierre de la Fase 2.2)

Última ejecución: 6 de diciembre de 2026, Windows 11, Playwright 1.65, sobre el commit de correcciones `a99cac7`.

| Tipo | Herramienta y archivo | Casos | Estado |
|---|---|---|---|
| Verificación de tipos | `tsc -b --noEmit` (estricto) | — | **Ejecutada: sin errores** |
| Unitarias del motor | Vitest · `tests/engine.test.ts` | 54 | **54/54** |
| Integración y regresión de revisiones | Vitest · `tests/phase2.test.ts` | 53 | **53/53** |
| Plataforma | Vitest · `tests/platform.test.ts` | 18 | **18/18** |
| Extensibilidad (módulo mínimo no visible, estilos por capas) | Vitest · `tests/extensibility.test.ts` | 8 | **8/8** |
| Contratos del núcleo compartido (reproducción por pasos, modos y candado aislados por módulo) | Vitest · `tests/shell-contracts.test.ts` | 10 | **10/10** |
| Núcleo compartido y fixture (dominio tabular, capacidades, unidades distintas, aislamiento, resultados de Batch vs. Stream por el adaptador, grafo de dependencias sin ciclos) | Vitest · `tests/shared-core.test.ts` | 16 | **16/16** |
| Flujo de la simulación | Playwright · `e2e/app.spec.ts` | 12 | Chromium y WebKit |
| Biblioteca y rutas | `e2e/library.spec.ts` | 5 | Chromium y WebKit |
| Modos, tiempo, pestañas, paneles, teclado | `e2e/phase2.spec.ts` | 18 | Chromium y WebKit |
| Modo evaluación en uso ordinario | `e2e/evaluation.spec.ts` | 3 | Chromium y WebKit |
| Resoluciones (5 × 4 estados) | `e2e/layout.spec.ts` | 20 | Chromium y WebKit |
| Legibilidad efectiva (13 capítulos × 3 modos, 720p, 768p y 1080p) | `e2e/legibility.spec.ts` | 100 | Chromium y WebKit |
| Accesibilidad, comprobaciones propias | `e2e/a11y.spec.ts` | 10 | Chromium y WebKit |
| Accesibilidad con axe-core (WCAG 2.0/2.1/2.2 A y AA) | `e2e/axe.spec.ts` | 33 | Chromium y WebKit: **0 infracciones** |
| Regresión de la segunda revisión | `e2e/review2.spec.ts` | 15 | Chromium y WebKit |
| Armazón con un segundo dominio (fixture tabular): integración, paso a paso y retroceso, inspector, evaluación aislada, cambio de simulador, compacto, regresiones QA3-01 a QA3-04 y axe en dos resoluciones | `e2e/shell.spec.ts` | 13 | Chromium y WebKit: axe **0 infracciones** |
| Rendimiento de la interfaz (producción) | `scripts/bench-ui.mjs` | 100 a 10 000 eventos | **Ejecutada** (dos pasadas) antes de las correcciones de la revisión; ver [benchmarks.md](benchmarks.md) |
| Rendimiento del motor | `npm run bench` | — | **No repetida**: la fase no modificó `engine/` |
| Build de producción y CSP | `npm run build`, inspección de `dist/` | — | Ver «Compilación» |
| Auditoría de dependencias | `npm audit` | — | Ver «Compilación» |

### Resultados por navegador

| Navegador | Pruebas | Resultado |
|---|---:|---|
| Chromium | 229 | **229 de 229** |
| WebKit | 229 | **229 de 229** |
| Firefox | 229 | **Bloqueado, no ejecutado**: el navegador no arranca en este equipo (`spawn UNKNOWN`). Limitación aceptada; no hay ningún resultado de Firefox |

Totales de la ejecución final: **159 pruebas unitarias y de integración** y **458 de 458 de extremo a extremo**
(229 por navegador) en una sola pasada, sin repeticiones.

Ejecuciones completas anteriores de esta fase, tal como resultaron:

| Momento | Resultado | Observación |
|---|---|---|
| Tras extraer inspectores y visor de código | 431 de 432 | Falló `legibility.spec.ts` «1920×1080 · laboratorio · capítulo 12» con `UNKNOWN: unknown error, open '…laboratorio-cap-12.jpg'`. Repetida sola: pasó |
| Tras añadir el fixture | 451 de 452 | Falló `legibility.spec.ts` «1280×720 · exploración · capítulo 4» con el mismo error al escribir la captura. Repetida sola: pasó |
| Tras las correcciones de la revisión (final) | **458 de 458** | Las capturas se escriben ya con reintentos (QA3-06) |

Los dos fallos fueron del entorno (otro proceso tenía abierto el archivo de la captura), no del producto; se conservan
aquí como ocurrieron. Una repetición correcta de la prueba aislada no convierte aquellas ejecuciones en íntegras.

Las ejecuciones con el proyecto `firefox` incluido (`npm run e2e` sin filtros) registran además todas sus pruebas
como fallidas por el arranque del navegador; por eso la regresión se ejecuta con
`npx playwright test --project=chromium --project=webkit`.

Aprobar estas pruebas no demuestra la corrección conceptual del modelo ni la conformidad con WCAG. Los revisores
independientes encontraron defectos que la suite no detectaba (ver
[registro-hallazgos-fase-2-1.md](registro-hallazgos-fase-2-1.md) y
[registro-hallazgos-fase-2-2.md](registro-hallazgos-fase-2-2.md)).

### Compilación

- `npm run build`: correcta (HTML 0,7 kB; CSS 8,8 kB + 30,8 kB; JS 238,9 kB + 231,9 kB diferidos). El fragmento
  diferido creció 6,6 kB respecto a la Fase 2.1 (225,3 kB).
- CSP: meta presente, sin scripts ni estilos en línea. En `dist/` no aparecen `__dvl`, `__fixture`, el fixture
  tabular ni la página de pruebas.
- Carga de la compilación en Chromium y WebKit (biblioteca → ruta del fixture → simulación → reproducir → diálogo de
  evaluación): 0 errores de consola, 0 peticiones a otros orígenes, `window.__dvl` y `window.__fixture` indefinidos,
  un único enlace de simulación en la biblioteca y la ruta `#/sim/fixture-tabular` no abre nada.
- `npm audit`: 0 vulnerabilidades (6 de diciembre de 2026).

## Qué cubre cada grupo

### Motor (`tests/engine.test.ts`)

Los 20 puntos de la especificación inicial: misma secuencia de eventos para todas las arquitecturas, agregado final,
disparo y composición de lotes, latencia de Streaming, métricas derivadas del estado, independencia de la velocidad,
retroceso exacto, conservación y trazabilidad, deduplicación, incidentes que no alteran el pasado, ventanas y tardíos,
garantías de entrega, sincronización con el código y series de las gráficas.

### Fase 2 (`tests/phase2.test.ts`)

- **Neutralidad**: escenarios donde gana Streaming, donde gana Microbatch, donde Batch tiene mayor throughput y donde
  ambas se saturan; misma entrada en todas las variantes.
- **Contrapresión**: bloqueo sin pérdida silenciosa, descarte contabilizado, conservación.
- **Ventanas en el pipeline**, fusión de sesiones, retractación.
- **Consumidores, particiones y rebalanceo**.
- **Semánticas de entrega** ante fallos combinados.
- **Regresión de la revisión independiente** (12 casos): DE-01, DE-02, DE-03, DE-07, DS-01, DS-02, DS-03, DS-04, DS-06, QA-05, QA-11.

### Extremo a extremo

Cada prueba falla si aparece un error en la consola. Además de los flujos de la Fase 1: cuatro modos con conservación
del estado, candado de evaluación (interfaz y almacén, con y sin código, recarga, casos, objetivo, variantes, glosario),
modalidades de reproducción, pestañas y divisores con teclado, Espacio sobre el control enfocado, selector de capítulo
con flechas, pausa al volver a la biblioteca, glosario, narrativa, lectura del resultado.

`e2e/shell.spec.ts` usa la página de pruebas `/tests/fixtures/harness.html` (solo servidor de desarrollo), que monta la
aplicación real con el catálogo ampliado con el fixture tabular. Comprueba que el armazón sirve a un dominio sin reloj
simulado, que solo dibuja los controles soportados, que cambiar de simulador pausa y libera suscripciones, y que el
estado y la evaluación de un módulo no afectan al otro.

### Accesibilidad automatizada

`e2e/a11y.spec.ts`: nombres accesibles, roles, etiquetas, contraste de texto HTML (4,5:1), foco visible, movimiento
reducido, estado no comunicado solo con color.

`e2e/axe.spec.ts`: axe-core con las etiquetas `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` y `wcag22aa` en 16 vistas
(biblioteca, glosario, presentación, exploración, laboratorio, evaluación, inspector, panel de código, métricas, menú
de preguntas, panel del docente con sus pestañas, detalle de componente, ventanas) a 1920×1080 y 1280×720, más el
estado inicial. Sin infracciones. WCAG 2.2 AA es el **objetivo**; no se afirma conformidad: axe solo detecta una parte
de los criterios.

## Revisión visual de capturas

Revisadas en hojas de contacto en la Fase 2.1 (6 de diciembre de 2026). Las pruebas las vuelven a escribir en cada
ejecución; las versionadas son las de la ejecución final de la Fase 2.2. En esta fase no se repitió la revisión en
hojas de contacto: el revisor de frontend comparó estilos calculados y cajas de todos los elementos antes y después
de la extracción en 6 estados y 2 resoluciones, sin diferencias.

- `docs/capturas/720p/presentacion-cap-NN.png` y `docs/capturas/modos/720p/{exploracion,laboratorio}-cap-NN.jpg`:
  13 capítulos en 1280×720.
- `docs/capturas/modos/1080p/{presentacion,exploracion,laboratorio}-cap-NN.jpg`: 13 capítulos en 1920×1080.
- `docs/capturas/resoluciones/`: cinco resoluciones × tres estados. `docs/capturas/*.png`: recorrido documental.

Resultado: sin solapes ni textos recortados en los 78 estados; cada captura corresponde a su capítulo. Observaciones:
en presentación a 720p el capítulo 12 (ocho casos) se desplaza verticalmente; a 1080p sus tarjetas se ampliaron tras
la revisión porque dejaban media pantalla vacía. Con el panel del docente abierto por debajo de 2300 px de ancho el
panel se superpone a la parte izquierda del diagrama (se cierra con Esc).

## Verificaciones manuales pendientes

No realizadas; ninguna puede sustituirse por las pruebas automáticas:

- Lector de pantalla real (NVDA, JAWS, VoiceOver): orden de lectura, anuncios de la región viva, pestañas.
- Zoom real del navegador al 200 % y 400 % (se probó una ventana equivalente de 640×360, no el zoom).
- Modo de alto contraste de Windows (`forced-colors`) y simulación de daltonismo.
- Uso táctil y control por voz.
- Pantalla 4K física, proyector de aula y equipos de gama baja.
- Firefox (bloqueado) y Safari real (WebKit de Playwright no es Safari).
- Las ranuras de métricas, panel del docente y divisores del armazón con un módulo distinto de Batch vs. Stream.
