# Arquitectura · Data Lineage (Incremento B, línea B0)

Documento técnico de la Fase 9. Fija las capas, los contratos **congelados** del dominio y el reparto de archivos entre las líneas B1 (motor), B2 (grafo y consultas) y B3 (oráculo, incidentes y laboratorio). El Apéndice A de [`especificacion.md`](especificacion.md) prevalece sobre el cuerpo de la especificación; este documento transcribe y aplica las resoluciones O1–O20 de la coplanificación.

> **Congelado.** Los archivos de B0 (`contract.ts`, `types.ts`, `ids.ts`, `limits.ts`, `util/*`) no se editan desde B1, B2 ni B3. Si una línea necesita un cambio de contrato, lo pide a Opus o a B0 con el motivo y la prueba que lo exige.

## 1. Capas

```
state/ components/ content/ app/        (Incremento C: interfaz; nunca importada por el dominio)
        │ usa
domain/query/   ──►  domain/graph/       (B2: consultas, redacción, grafo, SCC, caminos)
        │ lee PipelineRun (tipos)          │ sin nombres de dominio: candidato a shared/graph (A11)
domain/engine/  ──►  domain/data/        (B1: runPipeline, escenarios S0, E1–E8)
        │
domain/reference.ts                      (B3: oráculo; solo `import type` de ./contract y ./types)
domain/{incidents,lab,metrics,steps,replay}.ts   (B3: usan B1 y B2 a la vez)
        │
domain/{contract,types,ids,limits}.ts, domain/util/{canonical,hash,freeze}.ts     (B0: congelado)
        │
src/shared/{random,numeric}              (única dependencia externa permitida al dominio)
```

Reglas (las vigila `tests/dl-imports.test.ts`):

- `domain/` no importa React, componentes, estado, contenido ni otro simulador; de `src/shared` solo `random` y `numeric`.
- Sin `Date`, `Math.random` ni `performance` en `domain/` (I11). El tiempo es simulado, en ms enteros.
- `types.ts` solo importa **tipos** de `./contract`. `contract.ts` es la hoja (solo usa `./util/freeze`) y `util/*` no importa nada.
- `query/` y `graph/` no importan `engine/`; `engine/` no importa `graph/` ni `query/`. `queryLineage` recibe la reejecución por inyección (`ctx.rerun`), lo que evita ciclos y permite probar con un doble (A5).
- `reference.ts` solo tiene `import type` de `./contract` y `./types`: el oráculo no ve el motor (I10).

## 2. Contratos (resumen)

### `contract.ts` — vocabulario cerrado y entrada

Cada unión sale de una constante `as const` (lista y tipo no pueden divergir) y las tablas exportadas están congeladas.

| Grupo | Exporta |
|---|---|
| Vocabulario | `DATASET_IDS`/`DatasetId` (13, incluye `dedup.clientes`), `DATASET_KIND_OF`, `CLASSIFICATIONS`, `CLASSIFICATION_RANK`, `LEVELS`, `EDGE_KINDS`, `EDGE_ROLES`, `LINK_STATUSES`, `CARDINALITIES`, `OPERATION_KINDS`, `SOURCE_IDS` |
| Roles de arista | `ROLES_BY_KIND`, `isRoleValidForKind`, `kindOfRole`, `isEdgeKind`, `isEdgeRole`, `RECORD_VALUE_ROLE` |
| Gobernanza | `ROLES` (`analista`, `custodio`, `auditor`), `VISIBILITIES`, `REDACTION_MATRIX`, `visibilityFor` |
| Entrada del motor | `SourceRow`, `SourceVersion`, `SourceSet`, `RowSel`, `RuleSpec`, `Change` (6 variantes), `Epoch`, `RunSelector`, `EmissionGap`, `CatalogEdgeSpec`, `PipelineOptions`, `PipelineConfig` |
| Máscara de procedencia | `ROW_ROLE` (`VALUE`, `FILTER`, `JOIN_KEY`, `GROUP_KEY`), `ROW_ROLE_ALL`, `ROW_ROLE_EDGE` |

### `types.ts` — solo tipos

| Grupo | Tipos |
|---|---|
| Identidad | `NodeId`, `EdgeId`, `OpId` (marcados), `RunId`, `NodeKind`, `VersionRef`, `RecordRef` |
| Grafo | `LineageNode`, `LineageEdge`, `EvidenceRef`, `StatusReason`, `Discrepancy`, `CatalogEdge`, `DeclaredCatalog` |
| Ejecución | `Disposition`, `RowProvenance` (CSR), `OpRecord`, `RunRecord`, `DatasetVersion`, `CellState`, `CellRef`, `TraceEvent`, `PipelineRun` |
| Motor | `PipelineResult`, `EngineHooks`, `ConfigParseResult`, `RunPipelineFn`, `ParsePipelineConfigFn` |
| Consultas | `AsOf`, `QueryLimits`, `QueryHooks`, `QueryContext`, `Filters`, `LineageQuery`, `Truncation`, `GraphResult`, `ContributionsResult`, `ImpactResult`, `RootCauseResult`, `PathsResult`, `LineageResult<D>`, `ResultOf<Q>`, `QueryLineageFn` |
| Valores y redacción | `ValueRef`, `ValueView`, `ResolveValueFn` |

`PipelineRun` es la única estructura que cruza las líneas: la produce B1, la leen B2 y B3, y la fabrica a mano `tests/dl-helpers.ts` (`miniRun()`) hasta que el motor aterrice.

### `ids.ts`, `limits.ts`, `util/*`

- `ids.ts`: formateadores y analizadores de nodos, aristas, ejecuciones, operaciones, claves de versión y selector de fila (sección 4).
- `limits.ts`: constantes provisionales y `resolveQueryLimits` (sección 5).
- `util/canonical.ts`: `canonicalStringify` (lanza `CanonicalError`) y `canonicalize` (devuelve `{ok, reason, path}`); claves ordenadas por unidad UTF-16, solo enteros seguros, sin `undefined`, sin −0, sin ciclos, profundidad ≤ 64.
- `util/hash.ts`: FNV-1a de **32 bits** sobre UTF-8 (`hash32`, coincide con los vectores publicados) y de **53 bits** (`hash53`, dos carriles de 32 bits, entero seguro). `fingerprintOf` da 14 dígitos hexadecimales. No es criptográfico; una colisión solo haría que una versión «no cambie» cuando sí cambió.
- `util/freeze.ts`: `deepFreeze` iterativo y `isDeepFrozen`; rechaza `Map`, `Set` y buffers.

## 3. Semántica de `kind` y `role`

Un único campo `role` por arista. `ROLES_BY_KIND` fija qué roles admite cada tipo y los 16 roles forman una **partición** (cada rol pertenece a un solo `kind`); `isRoleValidForKind` es la única comprobación de pares. Las aristas `informative` usan los valores de relación como `role`; no existe un campo `relation` aparte.

| kind | roles | Origen → destino | Contribuye al valor |
|---|---|---|---|
| `value` | `copy`, `rename`, `compute`, `aggregate` | entrada → salida derivada | sí |
| `control` | `rule`, `parameter` | regla o parámetro (entidad que no es dato) → lo que gobierna | no |
| `filter` | `predicate` | columna usada en un predicado → decisión o columna filtrada | no |
| `integration` | `join-key`, `group-key` | clave de join o de agrupación → columna o fila asociada | no al valor; sí a la asignación de grupo |
| `execution` | `consumed`, `produced` | `ver:` → `run:` (consumida) y `run:` → `ver:` (producida) | no |
| `informative` | `rejected-by`, `duplicate-of`, `orphan-of`, `corrected-by`, `removed-in` | sujeto → evidencia | no; nunca en contribuciones |

- `filter` nace de una **columna de datos**; `control` nace de una entidad que **no es dato** (regla, parámetro, umbral). No se solapan.
- Las filas excluidas emiten `filter` hacia un nodo de decisión `dec:`. El impacto potencial usa por defecto `rejected-by`, `duplicate-of` y `orphan-of`; las contribuciones nunca (A4).
- **Registro:** un par (fila de salida, fila de entrada) puede cumplir varios papeles a la vez, así que `RowProvenance.roleMasks` es una máscara de bits (`ROW_ROLE`). Cada bit se materializa como una arista: `VALUE` toma el rol de `RECORD_VALUE_ROLE[op]` (`aggregate` para `aggregate` y `compute`; `copy` para el resto); `FILTER` → `filter/predicate`; `JOIN_KEY` → `integration/join-key`; `GROUP_KEY` → `integration/group-key` (`ROW_ROLE_EDGE`).
- **Estado (`LinkStatus`) y motivo (`StatusReason`):** `confirmed` (`run-evidence`), `declared` (`catalog-only` o `evidence-lost`), `inferred` (`inference:*`), `unknown` (`no-evidence`, hacia un nodo `unk:`). Una arista con `evidence` vacía nunca es `confirmed` (I4). `discrepancy` distingue `not-in-catalog` (incidente 1), `contradicted-by-run` (incidente 2) y `unverifiable` (E6).
- **Evidencia perdida (E6):** una ejecución con `evidencePresent = false` no emite aristas ni `RowProvenance`; sus `OpRecord` se conservan. La reconciliación (B2) degrada **toda** arista cuya única evidencia era esa ejecución a `declared` (si el catálogo la declara) o `unknown` (registro: no hay catálogo a ese nivel), sin perder ninguna (I20).
- **Dependencia oculta (incidente 11):** `PipelineOptions.emissionGaps` hace que la ejecución calcule igual pero no emita las aristas de un `kind`; queda con `readsComplete = false`. El efectivo supera entonces al potencial (`falseNegatives ≠ ∅`).
- **Reproducción (A10):** no hay `seq` en nodos ni aristas. El prefijo `seq ≤ k` se deriva de `events` (índice `opId → seq` y evento `version`), de modo que el dato no está duplicado.

## 4. Identificadores (I17)

| Forma | Ejemplo | Función |
|---|---|---|
| `tbl:<dataset>` | `tbl:silver.ventas` | `formatTableId` |
| `col:<dataset>.<columna>` | `col:silver.ventas.ciudad` | `formatColumnId` |
| `rec:<dataset>@<v>#<ordinal>` | `rec:silver.ventas@2#4` | `formatRecordId` |
| `ver:<dataset>@<v>` | `ver:gold.ventas_ciudad@2` | `formatVersionNodeId` |
| `run:<runId>` | `run:R3` | `formatRunNodeId` |
| `rule:<regla>@<v>` | `rule:importe-positivo@2` | `formatRuleNodeId` |
| `dec:<opId>#<ordinal>` | `dec:R3/validate#4` | `formatDecisionId` |
| `unk:<dataset>` | `unk:raw.clientes` | `formatUnknownId` |
| `<from>\|<kind>\|<role>\|<to>` | `col:…\|value\|copy\|col:…` | `formatEdgeId` |
| `<runId>/<opName>` (OpId) | `R3/validate` | `formatOpId` |
| `clave#ocurrencia` (RowSel) | `T001#2` | `formatRowSel` |

- La forma textual es **canónica** (sin ceros a la izquierda, ordinales y versiones ≥ 1, enteros seguros): `parse(format(x)) = x` y, para cada cadena que el analizador acepta, `format(parse(s)) = s`. La prueba lo comprueba con 20 000 cadenas aleatorias y mutaciones de ids válidos.
- Los formateadores **lanzan** `RangeError` (mensaje sin eco del valor) y los analizadores **devuelven `null`**. El motor valida la configuración antes de formatear (`isValidColumnName`, `isValidToken`, `isValidKebab`, `isDatasetId`).
- `opName` es una etiqueta de instancia (`ingest`, `join`, `by-city`), **no** un `OperationKind`: una ejecución puede tener dos operaciones del mismo tipo.
- `RecordRef = { dataset, version, ordinal, key }` (A3): el ordinal identifica; `key` solo informa. Los ordinales de salida los asigna cada operación en un orden estable (I11).
- El nivel de una arista se deduce de sus extremos (`tbl`→`tbl`: tabla; `col`→`col`: columna; `rec`/`dec`: registro; `ver`/`run`: ejecución); por eso `EdgeId` no lo incluye.

## 5. Límites

Las cotas de CONSULTA y de laboratorio se calibraron con `bench/dl-engine.bench.ts` (semilla nueva por repetición, sin aciertos de caché; método, máquina y medianas en `docs/benchmarks.md`, sección «Data Lineage»). Lo medido: con 10 000 filas de Ventas, `runPipeline` ≈ 0,36 s, `rootCause` ≈ 0,19 s, `contributions` ≈ 0,08 s, impacto efectivo ≈ 1,0 s y upstream de un registro ≈ 0,6 s. Los valores de capacidad por interfaz (UI de producción) siguen sin medirse: ninguna interfaz puede citarlos como capacidad oficial.

| Constante | Valor | Origen |
|---|---|---|
| `MAX_DEPTH` | 12 | O14 |
| `MAX_NODES_PER_QUERY_UI` / `_ENGINE` | 400 / 2 000 | O14 |
| `MAX_EDGES_PER_QUERY` | 1 200 | O14 |
| `MAX_PATHS_LISTED` | 20 | O14 |
| `MAX_CYCLE_REPORTS` | 5 | O14 |
| `MAX_CATALOG_EDGES` | 2 000 | O14 |
| `MAX_SOURCE_ROWS_EXPERIMENTAL` | 10 000 | O15 (provisional) |
| `MAX_SOURCE_ROWS_OFFICIAL` | 1 000 | **marcador sin medición**, solo cota de validación para B1 |
| `MAX_EFFECTIVE_RERUNS` | 3 | O15 |
| `MAX_DERIVED_ROWS` | 200 000 | cierre E (R2-8): cota de filas de salida de un `join`; se calcula Σ coincidencias ANTES de materializar y se falla con `fan-out-limit`. Igual a `MAX_DATASET_ROWS_FOR_DIFF` |
| `LAB_WARN_MS` / `LAB_REJECT_MS` | 1 000 / 3 000 | O15; `estimateLabCost` se ajustó a `labExecute` medido (peor caso con hipótesis: 10 000 filas × 4 versiones ≈ 9 s reales, rechazado) |

`DEFAULT_QUERY_LIMITS` (interfaz) y `ENGINE_QUERY_LIMITS` (motor y pruebas) agrupan las cotas de consulta; `resolveQueryLimits` ignora los valores que no sean enteros seguros ≥ 1 y RECORTA por arriba los válidos con `MAX_DEPTH` y `ENGINE_QUERY_LIMITS` (cierre E, R2-9).

## 6. Reparto de archivos por línea

Los archivos son disjuntos. Los puntos de unión son solo `types.ts`, `contract.ts` y las firmas de la tabla.

| Línea | Archivos que posee | Depende de | Firmas de unión (congeladas en B0) |
|---|---|---|---|
| **B0** (hecha) | `domain/{contract,types,ids,limits,index}.ts`, `domain/util/*`, `tests/dl-helpers.ts`, `tests/dl-b0-types.test.ts`, `tests/dl-imports.test.ts` (el esqueleto de B3 lo amplía), esta guía | — | — |
| **B1 Motor** | `domain/data/scenario.ts`, `domain/engine/*` (`runPipeline`, `parseConfig`, `ops`, `validate`, `dedupe`, `join`, `project`, `aggregate`, `indicators`, `versions`, `clock`, `emit`, `dispositions`), `domain/testing/mutations.ts` (lado motor), `dl-b1-*`, `dl-replay`, `dl-perf` (motor) | B0 | `runPipeline: RunPipelineFn`; `parsePipelineConfig: ParsePipelineConfigFn`; `canonicalJson(run: PipelineRun): string` (usa `canonicalStringify`); `PipelineRun.fingerprint = fingerprintOf(canonicalStringify(run sin fingerprint))` |
| **B2 Grafo y consultas** | `domain/graph/*` (`catalog`, `reconcile`, `infer`, `adjacency`, `traverse`, `scc`, `paths`, `layout`), `domain/query/*` (`queryLineage`, `upstream`, `contributions`, `impact`, `rootCause`, `asOf`, `redaction`, `policy`), `dl-b2-*`, `dl-hostile` | B0 y `miniRun()` hasta que llegue B1 | `queryLineage: QueryLineageFn` (nunca lanza; todo resultado sale por `redactResult`); `resolveValue: ResolveValueFn`; `ctx.rerun` inyectado |
| **B3 Verificación** | `domain/reference.ts`, `incidents.ts`, `lab.ts`, `metrics.ts`, `steps.ts`, `replay.ts`, `dl-imports` (ampliación), `dl-b3-*`, `dl-contract` | B0; integra con B1 y B2 al final | `oracleSummary(sources, rule, opts)`, `oracleApply(sources, change)`, `oracleEffectiveImpact(…)`, `compareWithOracle(run, epoch) → Verdict` (solo `import type`); `labExecute` nunca lanza; `createStepPlayback({ steps: events.length })` |
| **B-int** (serial, corto) | `domain/index.ts` (añade los sub-barriles), suite `dl-*` completa | B1, B2, B3 | — |

Notas de reparto:

- **Fixture:** hasta que B1 aterrice, B2 trabaja con `miniRun()`; después repite sus pruebas con el motor. El fixture **no** es una especificación de emisión: la proyección de Silver va dentro de la operación `join` y B1 puede emitir más aristas.
- **Ganchos de mutación:** `EngineHooks` (`skipDedupe`, `dropFilterEdges`) los interpreta B1; `QueryHooks` (`includeInformativeInContributions`, `leakRestricted`, `ignoreRecordedVersions`, `skipCycleGuard`) los interpreta B2 a través de `ctx.hooks`. En producción son `undefined`.
- **Orden de las operaciones:** validación → deduplicación → integración. Disposición única: cada fila excluida tiene un solo destino, el de la primera operación que la excluye; la deduplicación elige entre filas válidas con `keep-first` (A2).
- **Épocas:** `epoch 0` es la configuración base y `epoch k ≥ 1` es `epochs[k − 1]`. Los cambios de una época se aplican acumulativamente. Los escenarios «sobre S0» (E2, E3, E4) son configuraciones distintas, no épocas encadenadas.

## 7. Decisiones y desviaciones respecto de la propuesta (§3 del informe de coplanificación)

| # | Cambio | Motivo |
|---|---|---|
| 1 | `EdgeRole` añade `parameter` (control); no hay campo `relation`; `ROLES_BY_KIND` es la fuente única y el tipo se **deriva** de ella | Ajuste de Opus; así lista y unión no divergen |
| 2 | El vocabulario (`DatasetId`, `EdgeKind`, `EdgeRole`, `Level`, `Role`…) vive en `contract.ts`, no en `types.ts` | Evita un ciclo de tipos: `CatalogEdgeSpec` y `PipelineOptions` (entrada) necesitan `EdgeRole`, y `PipelineRun` (salida) necesita `PipelineConfig` |
| 3 | Nueva familia de nodo `ver:<dataset>@<v>` | Las aristas `execution` («la ejecución R produjo la versión V») necesitan extremos versionados; sin ella `run:R3 → tbl:gold` no dice qué versión |
| 4 | `DatasetId` añade `dedup.clientes` | La variante `dimensionDedupe` (recuperación del incidente 4) crea un staging que no cabía en la unión de 12 |
| 5 | `OperationKind` usa `compute` (spec §5), no `compute-indicator` | El cuerpo de la especificación es normativo y el Apéndice A no lo cambia |
| 6 | `SalesRow`/`CustomerRow` son solo la forma canónica; las fuentes usan `SourceRow` (columnas por nombre) | `rename-column` (E5) hace imposible tipar `importe_cop` como campo fijo |
| 7 | `RuleSpec.column` | E5 solo puede fallar con `column-not-found` si la regla nombra su columna |
| 8 | `evidenceLoss` es una lista de `RunSelector { processId, epoch }`, no `runIds` | El id de ejecución lo asigna el motor: la configuración no puede depender de él |
| 9 | `PipelineOptions.emissionGaps` (nuevo) | El incidente 11 (`hidden-dependency`) no tenía forma de activarse en la configuración |
| 10 | `EngineHooks` se divide en `EngineHooks` y `QueryHooks` (en `QueryContext.hooks`) | Cuatro de los seis ganchos actúan en consultas, y `queryLineage` no recibía ganchos |
| 11 | `RowProvenance.roleMasks` (máscara de bits) en lugar de `roles: EdgeRole[]`; se añade `op` | Un par puede ser `value` y `join-key` a la vez; un solo rol perdería información |
| 12 | `CatalogEdgeSpec` (cadenas, entrada) y `CatalogEdge` (`NodeId`, validado) | «Analizar, no validar»: los ids de la configuración se convierten una vez con `parseNodeId` |
| 13 | `OpRecord.reason` y `RunRecord.reason` son `RunReason` (enumeración); `OpRecord.column` | I13: ningún mensaje del motor lleva valores; solo nombres y enumeraciones |
| 14 | `Truncation` con campos explícitos de nodos y de aristas (`total/shown/hidden`) | La forma original mezclaba `total`, `shown` y dos `hidden…`: I18 era ambigua |
| 15 | `precision` es un cociente entero `{ effectiveInPotential, potential }` | I14 y la serialización canónica excluyen decimales |
| 16 | `EvidenceRef` sin `seq`; el prefijo de reproducción se deriva de `events` | No duplicar el dato (A10) |
| 17 | `SINGLE_ROW_KEY = '*'` para `CellRef.rowKey` de datasets de una fila | Faltaba definir la clave de `ind.total_ventas` |
| 18 | `MAX_SOURCE_ROWS_OFFICIAL = 1 000` como marcador | O14 no da valor; se necesita una cota de validación y el benchmark la sustituye |

## 8. Invariantes y dónde se prueban

| Invariante | Dónde |
|---|---|
| I11 determinismo / canónico | `dl-b0-types` (serialización y huella del fixture), `dl-b1-determinism` |
| I14 sin `NaN`, `Infinity` ni enteros no seguros | `dl-b0-types` (rechazo en el canónico), `dl-b1-*`, `dl-b3-invariants` |
| I16 monotonía de versiones y tiempo | `dl-b0-types` (fixture), `dl-b1-*` |
| I17 identificadores | `dl-b0-types` (ida y vuelta, fuzz y mutaciones) |
| I19 pureza | `dl-b0-types` (`deepFreeze`), `dl-b2-*` |
| I10 independencia del oráculo | `dl-imports` |
| I1–I9, I12, I13, I15, I18, I20–I23 | B1, B2 y B3 (véase `especificacion.md`, Apéndice A) |

## 9. Limitaciones del B0

- `hash53` no es un hash criptográfico ni resiste colisiones adversarias.
- La redacción (`REDACTION_MATRIX`) es pedagógica: los datos sintéticos viajan en el paquete de la aplicación.
- Las cotas de consulta están calibradas con el benchmark del motor (véase §5); la capacidad oficial de la interfaz de producción no está medida.
- `tests/dl-helpers.ts` es un fixture manual del escenario S0; no cubre E1–E8 ni los incidentes.

## 10. Integración B-int (motor B1 + consultas B2 + dominio B3)

### Acuerdos entre B1 y B2

- **Procedencia por fila solo en la integración (`join`).** `RowProvenance` con `roleMasks` se emite únicamente para `join`; `validate`, `dedupe`, `project` y `aggregate` se reconstruyen por las aristas de columna y las disposiciones. La cadena de aportes busca primero a nivel Silver (exacta solo si cruza `aggregate` y `compute`) y después a nivel raw (cruza además `join`, `project`, `dedupe` y `validate`); `rootCause` exige una cadena hasta la fuente.
- **Aristas `filter` hacia nodos `dec:`.** El filtro de una validación o deduplicación apunta al nodo de decisión de la fila (`dec:`), no a la tabla; el impacto potencial las recorre en la fase 1 sin ensanchar (la pertenencia de la propia fila la cubre el cierre por registros).
- **Ejecuciones fallidas.** Una ejecución `failed` conserva sus eventos y versiones previas pero no emite aristas ni procedencia de las operaciones que no corrieron; `evidenceLoss` hace que la ejecución no emita nada y `readsComplete` pasa a `false` con `emissionGaps`.
- **Reconciliación.** Una arista `declared` de una ejecución con `readsComplete = false` se concilia como discrepancia `unverifiable` (no `contradicted-by-run`); la métrica `incompleteReadRuns` es la alerta de linaje incompleto.

### Cambios a B0 (contract.ts)

Uno solo: `PipelineOptions.restrictedToGold: boolean` (por defecto `false`, `parsePipelineConfig` rechaza lo que no sea booleano). Con `true`, Gold proyecta `documento` (el mínimo del grupo) y la clasificación `restricted` llega a Gold por aristas `value`. Es la activación del incidente 10 (antes no tenía forma de emitirse en la configuración). Además, los límites que estaban en `engine/specs.ts` (`MAX_ABS`, `MAX_COLUMNS`, `MAX_EPOCHS`, `MAX_CHANGES_PER_EPOCH`, `MAX_STRING`, `MAX_SELECTORS`, `MAX_REASONS`, `MAX_TIME`) y la cota de texto del laboratorio (`MAX_LAB_STRING`) viven ahora en `limits.ts`; el motor y `lab.ts` sanean con ellas.

### Clave de grupo

La agregación emite `integration/group-key` desde `silver.ventas.ciudad` a `gold.ciudad` y también a cada medida de Gold (`total_cop`, `n_ventas` y, con `restrictedToGold`, `documento`): la clave decide en qué celda cae el valor. El catálogo declarado se construye con las mismas plantillas (`nominalEdges`), así que las contiene. El arnés de sensibilidad (I23) ya no ensancha las dependencias a todas las columnas del destino.

### Incidentes 10 y 11 y parejas no combinables

- **10:** `restrictedToGold = true`; el detector comprueba que no haya fuga a analista ni auditor (recorrido y eco de una hipótesis con un literal).
- **11:** la activación retira la lectura de la emisión (`emissionGaps`) **y** la arista del catálogo declarado; el impacto potencial no la ve y el efectivo cambia (`falseNegatives ≠ ∅`, alerta `incompleteReadRuns`).
- **Parejas no combinables** (`INCOMPATIBLE_PAIRS` en `incidents.ts`, con el motivo de cada una): 2+11, 4+12, 5+6, 6+11, 7+11, 7+12, 9+12 y 11+12. Son 8, no las 7 de la coplanificación: con las consultas reales 2+6 y 3+6 sí se combinan, y aparecen 2+11, 5+6 y 6+11. `dl-b3-incidents` comprueba que cada pareja listada se enmascara de verdad y que las otras 58 conservan su firma.

### Neutralidad (I21, definición operativa)

Un `set-cell` con el mismo valor que ya tiene la celda es un cambio nulo: su impacto efectivo es vacío. `duplicate-row` **no** es nulo. Reejecutar la misma configuración da la misma huella. Se prueba en `dl-bint-decisions` contra el motor real; es `not-evaluable` si la reejecución se rechaza (fuente retirada).

### Matriz escenarios × invariantes (`dl-bint-matrix`)

112 ejecuciones (S0, E1–E8, 3 variantes del incidente 4, 12 incidentes, 58 parejas combinables, 30 configuraciones del laboratorio) × I1–I23 = 2 576 celdas, con el motor y las consultas reales. Ninguna `fail`. I1–I14, I16–I20 e I22 pasan en las 112 filas. Las celdas `not-evaluable` y su motivo:

| Invariante | Celdas | Motivo |
|---|---|---|
| I15 | 112 | «plan = evidencia» se prueba sobre el modelo de vista del Incremento C, que aún no existe |
| I21 | 10 | la reejecución con el cambio nulo se rechaza porque la fuente está retirada (incidente 7) |
| I23 | 29 | el linaje confirmado es incompleto por diseño: evidencia perdida (E6, incidente 6) o brechas de emisión (incidente 11) |

I9 se cubre solo a nivel de dominio (`stateAt` ≡ pliegue de `applyEvent`, un paso por evento); el reproductor de la interfaz es del Incremento C.

### Barril

`domain/index.ts` exporta los contratos y los sub-barriles (`engine`, `data/scenario`, `graph`, `query`, `reference`, `incidents`, `lab`, `metrics`, `steps`, `replay`). La interfaz importa solo de él. `testing/` (ganchos de mutación) no se exporta.

## 11. Cierre E (revisión R1/R2)

- **Arista de pertenencia de la deduplicación (R1-1, I7).** `dedupe` emite `integration/group-key` desde la clave de deduplicación (`txn`; `cliente` en la dimensión, `dedupeKeyOf` en `engine/specs.ts`) hacia cada columna del esquema destino; también entra en el catálogo. Así cambiar `txn` ensancha el impacto potencial y desaparecen los falsos negativos. `txn → n_ventas` sigue siendo `value/aggregate` (I1: COUNT reconstruye con las contribuciones). En la capa de columna hay 4 aristas más (8 con `dimensionDedupe`).
- **Identidad y diff efectivo.** Editar la clave o borrar una fila desplaza `clave#ocurrencia`; el diff compara por posición+contenido, identidad+contenido, solo contenido y solo identidad. Una edición de clave aparece como `removed` + `added`, no como `changed`.
- **rootCause (R1-2).** Las filas retiradas o excluidas (E3, E4) entran como candidatas con `disposition` (`removed`, `rejected{ruleId,ruleVersion}`, `duplicate{ofOrdinal}`, `orphan`, `unknown`); sin candidatas y con desvío, `not-evaluable` con motivo.
- **Oráculo (R1-3).** Sin importar el motor: keep-last en la dimensión, `project` exige `fecha` y `documento`, claves `null` y de tipo mixto con texto inyectivo, y `compareWithOracle` usa la última salida de la época objetivo y declara `not-evaluable` en lugar de omitir comprobaciones.
- **Reconciliación (R1-4/R1-5/R1-6).** `normKey` ignora la versión de la regla (E4 ya no da `notInCatalog`); `related` de `contributions` usa la versión de CRM de la ejecución consultada; la ciudad `null` es `∅` en la `rowKey` (no colisiona con la cadena `'null'`); `staleDatasets` considera fuentes retiradas; `inferredRename` del incidente 12 sale de la reconciliación.
- **Rendimiento (R2-7).** `keysOf`/`identitiesOf` se memorizan por (ejecución congelada, versión) en un `WeakMap`; `rootCause` ordena y recorta a `MAX_CANDIDATES` antes de resolver claves. `explainPath` calcula los alcances una vez.
- **Cotas (R2-8/R2-9).** `fan-out-limit` en el join; `resolveQueryLimits` recorta; `findCycles` solo sobre el subgrafo inducido de los nodos mostrados; estimador del laboratorio recalibrado.

### Ronda 2 del cierre E

- **I7 en los tres niveles (criterio).** El impacto potencial incluye siempre la FUENTE cambiada y el efectivo la incluye también (semillas en ambos lados): a nivel registro la fila semilla; a nivel columna las columnas de origen tocadas (todas si se borra o duplica una fila o se retira una fuente; la columna editada; el nombre nuevo de un renombre, que además se propaga por las copias); a nivel tabla la tabla de origen. Una fila que entra o sale de un dataset cambia TODAS sus columnas en el diff efectivo, así que a nivel columna el potencial ensancha (`column-wide`) a todas las columnas de un dataset alcanzado por una arista `filter`, `control` o `integration`, y de la fuente y de los alcanzados cuando el cambio altera la pertenencia de filas (`delete-row`, `duplicate-row`, `set-rule`, `drop-source` o editar la clave de negocio). `tests/dl-b2-round2.test.ts` lo comprueba con fuzz (cero falsos negativos) en los niveles registro, columna y tabla, con `keep-first` y `keep-last`.
- **keep-last.** Si la fila cambiada es la duplicada, su superviviente (`ofOrdinal` de la disposición `duplicate`) también entra en el potencial (relación `duplicate-of` hacia delante).
- **`rootCause`.** Las candidatas se ordenan y se recortan a `MAX_CANDIDATES` antes de resolver su disposición (`forwardMap(valueOnly)` se memoriza por procedencia) y la propagación de cada candidata se calcula con el cierre hacia delante de la procedencia, sin construir la capa completa de registros. Una fila que cambió de clave se localiza por contenido sin la clave y se informa con su disposición real (por ejemplo `duplicate`), no como `removed`.
- **`contributions`.** La ciudad del cliente se resuelve con un índice por tabla de CRM (antes `find` por fila relacionada).
- **Laboratorio.** `LAB_PREDICTIONS` incluye `blocked` («se bloquea o falla»): es la única predicción correcta cuando el resultado real es `blocked`.

### Ronda 3 del cierre E

- **I7 con copias idénticas (grupo de clave).** La deduplicación agrupa por clave (`integration/group-key`). Con 3 o más copias idénticas de una clave, el diff efectivo no puede saber cuál de ellas «salió» (atribuye la retirada a otra copia de igual contenido), así que el criterio semántico es que TODO el grupo de clave de la fila cambiada (la clave vieja y, si se edita la clave, la nueva) es impacto potencial: sus filas hermanas siembran el cierre por procedencia aguas abajo. Se descartó preferir la procedencia en el diff porque con contenido idéntico no distingue copias y movería el problema. Cubierto por `tests/dl-b2-round2.test.ts` (casos dirigidos y fuzz de grupos de 3 o más copias, keep-first y keep-last, en los tres niveles).
- **`rootCause` y cambios de clave.** Las filas de origen de la línea base se alinean con las de la versión vigente por POSICIÓN y contenido (misma posición e igual contenido; misma identidad e igual contenido; mismo contenido desplazado; misma posición con contenido editado; el resto se borró), no por `clave#ocurrencia`, que se desplaza cuando una clave cambia. Así una superviviente que sigue aportando no sale como candidata y la fila que quedó duplicada sale con su disposición real (`duplicate`). Con esquemas distintos (renombre) se cae a la identidad.

### Gate F10

- **`rootCause` informa el recorte (G03).** `RootCauseResult` gana dos campos, añadidos sin tocar los existentes: `totalCandidates` (candidatas antes del recorte a `MAX_CANDIDATES = 20`, ahora exportada) y `truncated` (`totalCandidates > candidates.length`). Se derivan del motor (`raw.length`), no de la vista. La redacción de una columna restringida los pone a `0`/`false` junto con `candidates: []`, para que el total no filtre el número de filas. `RootCauseView` muestra una nota (`role="note"`) dentro de la sección de candidatas, que ya se oculta bajo el candado (`rootcause:candidates`), y el resumen (`rootcause:summary`) usa el total. El oráculo no compara `rootCause`, así que no cambia. Prueba: `tests/dl-g03-rootcause-truncation.test.ts`.
- **Alineación por identidad física (G03 ronda 3).** Ningún orden de emparejamiento por clave o posición recupera siempre la fila física (la ronda 2 arregló unos casos y rompió otros: cambio de clave hacia una clave existente, ocurrencias desplazadas, duplicate-row). ootCause alinea ahora las filas de la línea base con las vigentes por identidad física derivada del registro de operaciones: query/physicalAlign.ts da a cada fila de la fuente inicial un id (su posición original) y reproduce en orden los Change de un.config.epochs: delete-row quita el id, duplicate-row crea uno nuevo, set-cell (también de la clave) lo conserva. La resolución de selectores clave#ocurrencia en el momento de cada operación es la del motor: pplyChanges e initSources viven ahora en el módulo neutro domain/sourceChanges.ts (el motor lo reexporta desde ngine/epochs.ts; las consultas no importan el motor, A5). Cada versión de la fuente se asocia al estado de la ÉPOCA QUE LA CREÓ: una versión nace en la época cuyo estado (contenido o esquema) difiere del de la versión vigente (A7: sin cambio de contenido no hay versión nueva), de modo que una época posterior de contenido idéntico, pero con otros ids físicos, no reasigna la versión. El contenido solo se compara para verificar (si la tabla, el esquema o el número de versiones no coinciden, no hay identidad física y se usa el respaldo). Respaldo: si alguna versión no coincide con ningún estado (no es un prefijo del registro), se usa la alineación heurística anterior (identidad e igual contenido, contenido desplazado, identidad editada, posición solo si la identidad vieja ya no existe) y el resultado lo marca con lignment: 'heuristic' ('physical' si todas las fuentes se alinearon así; 'none' sin línea base o sin desvío). La disposición de una fila ausente se sigue con un plan COHERENTE con la cadena: las versiones de cada dataset por las que pasa realmente el camino `via` de las fuentes de la cadena actual (no las últimas de `cur.plan`), que pueden ser anteriores si una época posterior cambió la fuente sin cambiar el valor (ronda 4, N1: mezclar planes producía `unknown` donde correspondía `rejected`). En el inspector, `rec:rule` muestra la regla vigente al final de la ejecución (la última `set-rule` de las épocas, o la inicial). Pruebas: 	ests/dl-g03-physical.test.ts (oráculo físico independiente escrito en la prueba, 200 semillas de épocas mixtas con cambios de clave hacia claves existentes, duplicados y cualquier ocurrencia, más los repros P4-a/P4-b), 	ests/dl-g03-align.test.ts, 	ests/dl-b2-round2.test.ts. La salida de las 17 variantes publicadas no cambia (volcado idéntico con y sin la alineación física).
- **Candado del capítulo 5 (G03 ronda 2).** La evidencia de `q5-2` ya no es `contrib:reconstruction` (que contiene literalmente las filas relacionadas y su motivo): ahora se razona con `contrib:list` y los valores del inspector (`rec:values`), y la reconstrucción y `rec:disposition` quedan ocultas. Los fragmentos `leaks` son cortos (`repite a T001#1`, `no cumple la regla`). Ronda 3: el inspector de registros muestra la DEFINICIÓN de la regla vigente de ventas (clave `rec:rule`, p. ej. «importe-positivo@1: importe_cop > 0», sin decir qué filas rechaza) y es evidencia de q5-2 y q5-3; el veredicto por fila sigue oculto (`rec:disposition`).
