# Pruebas del simulador CDC

Inventario de las suites, qué cubren y cómo ejecutarlas. La regresión final de los seis simuladores está en [regresion.md](regresion.md); los tiempos, en [benchmarks.md](benchmarks.md). Las pruebas generales de la plataforma, en [../pruebas.md](../pruebas.md).

## Ejecución

| Orden | Qué hace |
|---|---|
| `npm run typecheck` | TypeScript sin emitir (`tsc --noEmit`) |
| `npx vitest run tests/cdc-` | Todas las pruebas de Vitest de CDC (17 archivos) |
| `npm test` | Todo Vitest (incluye `tests/platform.test.ts`, glosario y `tests/extensibility.test.ts`) |
| `UPDATE_CDC_DOCS=1 npx vitest run cdc-docs` | Regenera `guia-docente.md`, `preguntas.md` y `capitulos.md` (prohibido con `CI`) |
| `npx playwright test e2e/cdc` | E2E de CDC (proyectos `chromium`, `firefox` y `webkit`; Firefox no arranca en este entorno) |
| `npm run bench -- bench/cdc.bench.ts` | Benchmark del motor (`bench/cdc.bench.ts`) |

## Recuentos

Se contaron de dos maneras: bloques `it(` / `test(` del archivo (primera columna) y casos que ejecuta Vitest en un recorrido de `npx vitest run tests/cdc- --reporter=json` (segunda columna: algunos bloques se expanden, p. ej. uno por capítulo o por incidente).
Resultado de ese recorrido: **17 archivos, 410 casos, 410 pasados, 0 fallidos** (ejecutado al redactar este documento). Para los E2E, el número de pruebas lo da `npx playwright test e2e/<archivo> --list --project=chromium` (no se ejecutaron en este trabajo).

## Pruebas de Vitest (`tests/cdc-*.test.ts`)

| Archivo | Bloques | Casos | Tipo | Qué cubre |
|---|---:|---:|---|---|
| `cdc-domain.test.ts` | 51 | 51 | Unitarias e invariantes | Resultados canónicos derivados del motor (Full Load 5/290.000, incremental 6/365.000/+75.000, CDC 5/290.000, C104 de dos eventos, tablas de LSN de A13, A201 sin efecto con `commit-only`, `as-read` con 99.000 en T007); columnas y versiones del origen; `validateScript` (A4); invariantes I1–I19 con prueba nombrada; semántica del consumidor y de la reconciliación |
| `cdc-incidents.test.ts` | 21 | 21 | Integración por escenario | Catálogo declarativo (20 incidentes numerados, JSON serializable, escenarios ejecutables); cada incidente cambia el resultado del motor y su recuperación lo corrige |
| `cdc-incidents-docs.test.ts` | 2 | 2 | Sincronía documental | La zona generada de `incidentes.md` (marcadores `generado:incidentes`) coincide con el motor; la generación es determinista y cubre los 20 incidentes |
| `cdc-lab.test.ts` | 17 | 17 | Unitarias | Resolución solicitado → aceptado → efectivo con motivos, rechazo de combinaciones incompatibles, generador con semilla y `labExecute` |
| `cdc-properties.test.ts` | 12 | 12 | **Propiedad** y **mutación** | 320 secuencias aleatorias con semilla (`CASES = 320`: abortadas e intercaladas, duplicados, reordenamientos, caídas del consumidor y reinicios) que deben converger al estado confirmado; y pruebas de mutación con `MutationHooks` (`breakVersionCheck`, `breakCommitOnly`, `breakGapDetection`) que hacen fallar la propiedad correspondiente, más políticas equivocadas detectadas por las mismas propiedades |
| `cdc-differential.test.ts` | 18 | 23 | **Diferencial** | Motor frente al oráculo independiente: I16 (Full Load y CDC correctos frente al oráculo), I17, propiedad con guiones aleatorios, atomicidad (I9) y «ninguna divergencia oculta» con políticas incorrectas |
| `cdc-reference.test.ts` | 21 | 21 | Oráculo | `expectedState` en el guion base, guiones incoherentes (error en lugar de excepción), `compareWithExpected`, `checkAtomicity` y propiedades con un segundo método de cálculo |
| `cdc-adversarial.test.ts` | 7 | 53 | **Adversarial** | `validateConfig`, `runScenario`, `validateScript` y el laboratorio con entradas hostiles (`__proto__` vía `JSON.parse`, referencias circulares, getters que lanzan, combinaciones A7 incompatibles, la entrada no se muta): nunca lanzan y devuelven motivos |
| `cdc-review-fixes.test.ts` | 39 | 41 | Regresión de revisiones | Una regresión por corrección de R1, R2 y R4 (`restartLsn` y recuperación sin fin, reinicio de snapshot, checkpoint `same-transaction`, cola, `lastApplied`, retención, claves reservadas, getters y Proxy); cada prueba falla sin su corrección |
| `cdc-leaks.test.ts` | 2 | 17 | **Fugas** | Candado de evaluación: para cada capítulo disponible × variante × posición muestreada, las superficies textuales con el candado puesto no muestran los `leaks` de las preguntas ni el rótulo original de una operación enmascarada (por mutación, sin reglas fallan 11 capítulos) |
| `cdc-module.test.ts` | 20 | 20 | Módulo | Registro del módulo y de los capítulos, listados de código y `codeRef`, registros combinados por las líneas, caché de variantes, reproducción, vistas y candado, glosario y estado |
| `cdc-l1.test.ts` | 27 | 27 | Contenido y vistas | Capítulos 3, 4, 5 y 9: cada variante produce el efecto declarado; código ilustrativo; vistas y candado |
| `cdc-l2.test.ts` | 28 | 28 | Contenido y vistas | Capítulos 6, 7 y 8: derivaciones puras del Log Explorer, Snapshot Inspector y Change Event Inspector; código; vistas; candado de las preguntas |
| `cdc-l3.test.ts` | 25 | 25 | Contenido y vistas | Capítulos 10, 11 y 12: ordenamiento, checkpoints e idempotencia, atomicidad; vistas y candado; código |
| `cdc-l4.test.ts` | 14 | 14 | Contenido y vistas | Capítulos 13 y 14: cifras del motor, vistas y candado |
| `cdc-l5.test.ts` | 32 | 33 | Contenido y vistas | Capítulo 15 (categorías por variante) y 16 (laboratorio: solicitado → aceptado → efectivo, ejecución con oráculo y semilla, hipótesis registrada, estado, gobernanza y métricas); vistas y candado; código |
| `cdc-r3-ui.test.ts` | 3 | 3 | Unitarias | R3-05 (términos núcleo y de apoyo) y R3-10 (pluralización de unidades de métrica) |
| `cdc-docs.test.ts` | 2 | 4 | Sincronía documental | `guia-docente.md`, `preguntas.md` y `capitulos.md` coinciden con lo generado desde el código; la generación es determinista |
| **Total** | **339** | **410** | | |

`tests/cdc-helpers.ts` no es una prueba: reúne utilidades (`go`, `finalRecon`, `opsOf`, `endState`, `targetSummary`). Suites compartidas que ejercen CDC: `tests/platform.test.ts` (catálogo), `tests/extensibility.test.ts` (la clase raíz `cdc` figura en la guarda ARQ-F3-06) y las de glosario.

### Qué garantizan en conjunto

- **Equivalencia con el oráculo**: el motor y `reference.ts` (implementación aparte, sin importar el motor) coinciden con datos del escenario y con 320 secuencias aleatorias.
- **Invariantes I1–I19** con prueba nombrada (convergencia, idempotencia, checkpoint, hueco, eliminación, unicidad por clave, atomicidad, versión, reproducción, determinismo, inmutabilidad, métricas no disponibles, Full Load = CDC, I17, conservación de entregas y posiciones crecientes).
- **Mutación**: romper deliberadamente `versioned-upsert`, `commit-only` o la detección de huecos hace fallar al menos una prueba.
- **Cifras**: las conclusiones y las cifras de la prosa salen del motor (`runVariant`); las pruebas de contenido las comparan.
- **Candado**: las vistas no filtran el resultado bajo Evaluación y las variantes aparecen con rótulos neutros.
- **Datos hostiles**: ninguna función pública lanza.

## Pruebas de extremo a extremo (`e2e/cdc*.spec.ts`)

Pruebas listadas por Playwright por proyecto (Chromium: 590; el mismo recuento en WebKit y Firefox, que listan 1.770 en total). Cuentan las expansiones por capítulo, resolución y variante. Según la bitácora, el implementador de interfaz las ejecutó en Chromium (590) y `cdc-r3-layout` también en WebKit (19);
la regresión final de los seis simuladores está en [regresion.md](regresion.md).

| Archivo | Bloques `test(` | Pruebas (Chromium) | Qué cubre |
|---|---:|---:|---|
| `e2e/cdc.spec.ts` | 13 | 267 | Biblioteca; capítulos 1 y 2; modos, candado y teclado; **accesibilidad (axe a 1280×720)** de cada capítulo disponible; narrativa, conclusión y ficha del diagrama; **cinco resoluciones sin desbordes ni solapes** |
| `e2e/cdc-l1.spec.ts` | 12 | 64 | Capítulos 3, 4, 5 y 9: recorrido, variantes con cifras del motor, candado, movimiento reducido, axe, cinco resoluciones |
| `e2e/cdc-l2.spec.ts` | 10 | 30 | Capítulos 6, 7 y 8: vistas, candado, axe, cinco resoluciones |
| `e2e/cdc-l3.spec.ts` | 14 | 78 | Capítulos 10, 11 y 12: vistas, candado, axe, cinco resoluciones y capturas |
| `e2e/cdc-l4.spec.ts` | 9 | 100 | Capítulos 13 y 14: vistas, axe, cinco resoluciones y capturas |
| `e2e/cdc-l5.spec.ts` | 17 | 32 | Capítulos 15 y 16 (laboratorio): axe, cinco resoluciones y capturas |
| `e2e/cdc-r3-layout.spec.ts` | 13 | 19 | Pruebas geométricas de la revisión R3: marcas del nodo Origen (R3-01), narrativa y pestañas a 1280×720 (R3-03, R3-13), Checkpoint Explorer a 4K (R3-04), tamaños de texto de los controles (R3-08) y visor de código compartido (R3-11) |
| **Total** | **88** | **590** | |

- **Accesibilidad**: axe (`@axe-core/playwright`) a 1280×720 por capítulo y combinación de variante/vista. Número de pruebas con «axe» en el título, según `--list` (Chromium): 97 en `cdc.spec.ts`, 8 en L1, 7 en L2, 49 en L3, 38 en L4 y 8 en L5 (207 en total). Además, textos legibles (12 px mínimos en el visor compartido) y movimiento reducido.
- **Resoluciones**: 1280×720, 1366×768, 1920×1080, 2560×1440 y 3840×2160, sin desbordes ni solapes; las capturas de `docs/capturas/change-data-capture/` se escriben solo desde Chromium.
- **Ganchos de prueba**: los E2E usan `window.__dvl_cdc` (`{ store, playback, modes }`) y `window.__dvl_cdc_lab` (`{ store }`), que solo existen con `import.meta.env.DEV` o `VITE_DVL_BENCH=1` ([../arquitectura.md](../arquitectura.md)).

## Limitaciones de las pruebas

- Firefox no se ejecuta: no arranca en este equipo (igual que en fases anteriores); no hay ningún resultado de Firefox.
- Las cifras de E2E son recuentos de pruebas listadas; los resultados de la regresión final están en [regresion.md](regresion.md).
- Tienen prueba de sincronía los tres documentos generados (`cdc-docs.test.ts`) y la tabla resumen de `incidentes.md` (`cdc-incidents-docs.test.ts`); el detalle de `incidentes.md` y `escenarios.md` se escriben a mano y las pruebas no los verifican.
