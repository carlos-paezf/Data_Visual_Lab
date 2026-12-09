# Escenarios · Carga completa, carga incremental y CDC

Guiones (`domain/script.ts`, registro `SCRIPTS`) y variantes por capítulo (`content/chapters/chNN.ts`). Las cifras de este documento se midieron ejecutando `runScenario` y el oráculo; las cifras **normativas** (exigidas por la especificación) están marcadas. El inventario completo de variantes, vistas y preguntas
está en [capitulos.md](capitulos.md) (generado); los incidentes en [incidentes.md](incidentes.md).

## Caso base (guion `base`)

Tabla `ventas`; resolución del origen 1 ms; `initialAt = 0`; corte por defecto = `endAt` de la última transacción (42.000 ms). Todos los importes son COP sintéticos.

| Clave | Cliente | Historia en el guion | Estado final confirmado |
|---|---|---|---|
| T001 | C01 | 100.000 inicial → UPDATE a 110.000 (C104) | 110.000 |
| T002 | C02 | 50.000 inicial → UPDATE a 65.000 (C102) | 65.000 |
| T003 | C01 | 75.000 inicial → DELETE (C103) | no existe |
| T007 | C03 | 55.000 inicial (sin cambios; en la variante abortada A201 intenta 99.000 y hace ROLLBACK) | 55.000 |
| T008 | C04 | INSERT 20.000 (C101) | 20.000 |
| T009 | C02 | INSERT 40.000 (C104) | 40.000 |

Inicio: 4 filas, **280.000 COP** (T001, T002, T003, T007). Final: 5 filas, **290.000 COP**. Transacciones y totales confirmados:

| Transacción | Instantes (ms) | Sentencias | Total confirmado |
|---|---|---|---:|
| C101 | sentencia 10.000, COMMIT 10.500 | INSERT T008 | 300.000 |
| C102 | 20.000 / 20.500 | UPDATE T002 | 315.000 |
| C103 | 30.000 / 30.500 | DELETE T003 | 240.000 |
| C104 | 40.000 y 41.000 / COMMIT 42.000 | UPDATE T001; INSERT T009 | 290.000 |

Log del guion base (13 registros): C101 = 1–3, C102 = 4–6, C103 = 7–9, C104 = 10–13 (BEGIN, UPDATE, INSERT, COMMIT). Las filas iniciales tienen `updated_at` 1.000 (T001), 2.000 (T002), 3.000 (T003) y 7.000 (T007), declarado con `InitialRow.updatedAt` (A4).

### Resultados por estrategia (al corte, configuración por defecto)

| Estrategia | Filas | Suma (COP) | Divergencia (COP) | Clasificación | Normativa |
|---|---:|---:|---:|---|---|
| Origen confirmado (oráculo) | 5 | 290.000 | — | — | 5 / 290.000 |
| **Full Load** (`atomic-replace`) | 5 | 290.000 | 0 | 5 `match` | I16 |
| **Incremental sin detección de borrados** (upsert, `none`, `timestamp`, `strict`) | 6 | 365.000 | +75.000 | 5 `match`, T003 `extra` | **I17: 6 / 365.000 / +75.000** |
| **CDC basado en log** (`consistent-cut`, `commit-only`, `versioned-upsert`, `after-commit`) | 5 | 290.000 | 0 | 5 `match` | I3 e I16 |
| Triggers (por defecto) | 5 | 290.000 | 0 | 5 `match` | — |

La diferencia entre el origen y el incremental son los 75.000 COP de T003, la fila eliminada. Operaciones del `Run`: Full Load 21, incremental 22, triggers 29 y CDC 75 (9 eventos de cambio: 4 lecturas de snapshot y 5 cambios). Filas leídas: Full Load 5, incremental 8, triggers 9, CDC 4.

### Variante de transacción abortada (guion `aborted`)

`A201` (UPDATE T007 55.000 → 99.000; ROLLBACK, instantes 25.000 / 25.500) intercalada entre C102 y C103. Con `commit-only` no deja efectos (5 filas, 290.000 COP, 82 operaciones). Con `as-read` y `per-event` el destino aplica 99.000 en T007: 5 filas, 334.000 COP, +44.000 COP, 85 operaciones.
El log pasa a 16 registros (A201 = 7–9, C103 = 10–12, C104 = 13–16). Las pruebas fijan ambas tablas de posiciones (A13). La clasificación base de capítulo 5 (polling, triggers y log) se mide sobre este guion.

## Otros guiones

| Guion (`id`) | Qué cambia respecto de `base` | Usado en |
|---|---|---|
| `aborted` | Añade A201 (ROLLBACK) | Capítulos 2, 5, 6; incidente 8 |
| `ties` | `resolutionMs = 1000`; añade C101b (INSERT T010 C05 = 30.000, sentencia 10.700, COMMIT 10.900): dos confirmaciones con el mismo `updated_at` truncado (10.000). Final: 6 filas, 320.000 COP | Capítulos 3, 4, 10; incidente 3 |
| `long-tx` | Añade L001: UPDATE T007 → 58.000 en 5.000 ms que confirma en 45.000 ms. Final: 5 filas, 293.000 COP | Capítulo 4 |
| `hotkey` | Añade C102b: UPDATE T002 → 72.000 (22.000 ms, COMMIT 22.500): T002 recibe dos actualizaciones. Final: 5 filas, 297.000 COP | Capítulo 10; incidente 7 |
| `reinsert` | Añade C100: UPDATE T003 → 80.000 (5.000 ms) y C105: INSERT T003 (C09 = 30.000, 50.000 ms): eliminación y reinserción de la misma clave. Con corte en 45.000 ms: 5 filas, 290.000 COP | Capítulo 10; incidente 17 |

## Variantes por capítulo

Cada capítulo declara variantes con una nota de justificación (una variante que no cambiaría la enseñanza se elimina). Resultado final medido de la estrategia indicada (filas / suma COP / divergencia / clasificación). `n/e`: el motor no emite veredicto.

| Cap. | Variante (`id`) | Guion | Estrategias comparadas y resultado |
|---:|---|---|---|
| 1 | `base` | `base` | Full Load 5 / 290.000 / 0; incremental 6 / 365.000 / +75.000 (T003 `extra`); CDC 5 / 290.000 / 0 |
| 2 | `base`, `aborted` | `base`, `aborted` | Origen y lectura de la carga completa: 5 / 290.000 / 0 en ambas |
| 3 | `atomic`, `append`, `fail` | `ties` | `atomic` 6 / 320.000 / 0; `append` 10 / 600.000 / +280.000 (3 `duplicate`, T003 `extra`); `fail`: `truncate` 5 / 290.000 / −30.000 (T010 `missing`), `atomic-fail` 4 / 280.000 / −40.000 |
| 4 | `strict` | `base` | 5 / 290.000 / 0 |
| 4 | `ties` | `ties` | `strict-ties` 5 / 290.000 / −30.000; `inclusive` y `composite` 6 / 320.000 / 0 |
| 4 | `skip` | `base` | `timestamp-skip` 5 / 275.000 / −15.000; `sequence` 5 / 290.000 / 0 |
| 4 | `long-tx` | `long-tx` | `max-seen` y `composite-long` 5 / 290.000 / −3.000; `lookback` 5 / 293.000 / 0 |
| 5 | `polling`, `triggers`, `log` | `aborted` | Polling 6 / 365.000 / +75.000; triggers 5 / 290.000 / 0; log 5 / 290.000 / 0 |
| 6 | `base`, `aborted`, `as-read` | `base`, `aborted`, `aborted` | CDC 5 / 290.000 / 0 (75 y 82 operaciones); `as-read` 5 / 334.000 / +44.000 (85 operaciones) |
| 7 | `consistent-cut`, `fuzzy-from-start`, `fuzzy-append`, `fuzzy-from-end`, `restart`, `resume-without-cut`, `log-only` | `base` | 5 / 290.000 / 0; 5 / 290.000 / 0; 7 / 455.000 / +165.000; 4 / 240.000 / −50.000; 5 / 290.000 / 0; 4 / 255.000 / −35.000; 4 / 235.000 / −55.000 |
| 8 | `full`, `key-only` | `base` | 5 / 290.000 / 0 en ambas (varía la forma del evento, no el resultado) |
| 9 | `none`, `soft`, `tombstone`, `cdc` | `base` | Sin tratamiento 6 / 365.000 / +75.000; borrado lógico 5 / 290.000 / 0; tombstone 5 / 290.000 / 0; CDC 5 / 290.000 / 0. La variante `soft` añade `soft-skip` (borrado lógico sin actualizar `updated_at`): 6 / 365.000 / +75.000 |
| 10 | `in-order`, `duplicate`, `reorder`, `ties`, `reinsert` | `base`, `base`, `hotkey`, `ties`, `reinsert` | `duplicate`: `append` 8 / 460.000 / +170.000, versionada y ciega 5 / 290.000 / 0; `reorder`: versionada 5 / 297.000 / 0, ciega 5 / 290.000 / −7.000; `reinsert`: versionada 5 / 290.000 / 0, ciega 6 / 370.000 / +80.000 |
| 11 | `after-persist`, `before-commit`, `before-persist`, `restart` | `base` | `after-persist`: versionada 5 / 290.000 / 0, `append` 8 / 505.000 / +215.000, `append` con checkpoint en el mismo commit 7 / 440.000 / +150.000; `before-commit`: temprano 5 / 275.000 / −15.000, tardío 5 / 290.000 / 0; `restart`: `event-id` 9 / 590.000 / +300.000, `position` 7 / 440.000 / +150.000, versionada 5 / 290.000 / 0 |
| 12 | `atomic`, `crash-between`, `same-transaction`, `checkpoint-early` | `base` | Todas 5 / 290.000 / 0 salvo `checkpoint-early:early`: 4 / 240.000 / −50.000 (T001 `different`, T009 `missing`) |
| 13 | `optional`, `required`, `type`, `rename`, `drop` | `base` | Matriz de consumidores × cambios en [evolucion-esquema.md](evolucion-esquema.md) |
| 14 | `short`, `long`, `recovery` | `base` | Ventana amplia 5 / 290.000 / 0; ventana corta 5 / 300.000 / `n/e` (`recovery-required`); con nuevo snapshot 5 / 290.000 / 0 |
| 15 | `inc-sin-borrados`, `edicion-manual`, `append-duplicado`, `bloqueo-esquema` | `base` | Incremental 6 / 365.000 / +75.000 y CDC 5 / 290.000 / 0; edición manual 5 / 225.001 / −64.999; `append` 8 / 460.000 / +170.000 y versionada 5 / 290.000 / 0; `strict` bloqueado 4 / 240.000 / `n/e` y `tolerant` 5 / 290.000 / 0 |
| 16 | `referencia` | `base` | CDC de referencia 5 / 290.000 / 0; el resto de escenarios los genera el laboratorio |

## Escenarios del laboratorio (capítulo 16)

`labExecute` genera un guion con semilla (`createRng(seed)`, misma semilla y parámetros → mismo `Run`) y no reproduce los importes fijos del caso base. Valores por defecto (`LAB_DEFAULTS`): 20 registros iniciales, 40 operaciones (30 % insert, 50 % update, 20 % delete), transacciones de 3,
10 % de transacciones abortadas, estrategia `log-cdc`, semilla 1. Presets e interfaz: `domain/l5-lab.ts` (volumen ofrecido 5.000, experimental 10.000). Ver [limitaciones.md](limitaciones.md) y [benchmarks.md](benchmarks.md).
