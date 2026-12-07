# ETL vs. ELT: contratos públicos

Funciones que el resto del módulo (y las pruebas) consumen. Todas son puras salvo que se indique. Los tipos
están en [dominio](dominio.md); el comportamiento de cada operación, en [motor](motor.md).

## Motor (`domain/engine.ts`)

| Función | Firma | Garantías |
|---|---|---|
| `runPipeline` | `(scenario: Scenario, strategy: Strategy) => Trace` | `ops.length === planOf(scenario.options).length`; `states.length === ops.length + 1`; `ops[i].index === i`; no modifica `scenario` |
| `compare` | `(scenario: Scenario) => Comparison` | Ejecuta las dos estrategias; `positions.length === max(ops) + 1`; `positions[k] = { etl: min(k, ops ETL), elt: min(k, ops ELT) }` |
| `clampStep` | `(c: Comparison, step: number) => number` | Entero en `[0, positions.length − 1]`; un valor no finito da 0 |
| `stateAt` | `(c, strategy, step) => PipelineState` | Devuelve la misma referencia `c[strategy].states[positions[k][strategy]]`; acota `step` con `clampStep` |
| `opAt` | `(c, strategy, step) => OpResult \| null` | Última operación aplicada en ese paso; `null` en el paso 0 |
| `tally` | `(state: PipelineState) => { acquired, active, published, quarantined, duplicate, dropped }` | `active + published + quarantined + duplicate + dropped === acquired` en todo estado |
| `planOf` | `(options: Options) => PlanItem[]` | Depende solo de las opciones: ETL y ELT tienen el mismo número de pasos |
| `applyLoad` | `(target, incoming, strategy) => { target, inserted, updated, error }` | No modifica `target`. `error` distinto de `null` con `insert` si la clave ya existe o se repite en el lote, y con `merge` si la clave se repite en el lote; en ambos casos el destino no cambia |
| `aggregate` | `(target: readonly TargetRow[]) => Aggregates` | Tabla vacía: `{ count: 0, total: 0, average: 0, byCity: [] }` |

Propiedades que comprueba `tests/etl-domain.test.ts` sobre estas funciones:

- **Determinismo**: dos llamadas a `compare(baseScenario())` serializan igual.
- **Salto = reproducción**: `stateAt(c, s, k)` es idéntico (`toBe`) a `c[s].states[c.positions[k][s]]`.
- **Inmutabilidad del origen**: `Rec.native` es la misma referencia que el `native` del lote en todos los estados.
- **Equivalencia**: con las mismas opciones, ETL y ELT terminan con las mismas filas publicadas, los mismos
  agregados y el mismo estado e incidencia por registro. `tests/etl-module.test.ts` lo repite para cada variante
  de cada capítulo.
- **Conservación**: la suma de `tally` coincide con los adquiridos en todos los estados, también con cada
  incidente y con los quince a la vez.

## Escenario y configuración (`domain/scenario.ts`)

| Función | Firma | Garantías |
|---|---|---|
| `sanitizeOptions` | `(input: unknown) => Options` | Todo valor desconocido vuelve al de `DEFAULT_OPTIONS`; `sanitizeOptions(null)` es `DEFAULT_OPTIONS`. Un `failure` con `stage` desconocido (o que no es un objeto) da `failure: null`; `atomic` solo es `true` si llega `true`; `retry` solo es `false` si llega `false` |
| `sanitizeLab` | `(input: unknown) => LabParams` | Acota a `LAB_LIMITS`; un valor no numérico vuelve al de `LAB_DEFAULTS`; las proporciones se redondean a dos decimales |
| `generateScenario` | `(input: unknown, options?: Options) => Scenario` | Aplica `sanitizeLab`; misma semilla y mismos parámetros, mismo escenario; nunca más de `MAX_RECORDS` (2000) registros; cada registro consume nueve tiradas fijas, así que cambiar una probabilidad solo altera el atributo que gobierna |
| `checkScenario` | `(s: Scenario) => string[]` | Lista de defectos que impiden ejecutar; vacía = ejecutable |
| `withIncidents` | `(base: Scenario, ids: readonly string[]) => Scenario` | Aplica en el orden de `INCIDENT_IDS`, ignora repetidos y desconocidos |

`checkScenario` rechaza: escenario sin lotes, más de `MAX_RECORDS` registros, `rid` repetidos, `batchId`
repetidos, filas de catálogo con la misma `key`, `declared` no entero o negativo, correcciones o decisiones que
apuntan a un `rid` inexistente, correcciones sobre un campo que no es canónico y correcciones cuyo valor no es un
texto de hasta `MAX_TEXT` (40) caracteres.

## Almacén (`state/store.ts`)

| Función | Firma | Garantías |
|---|---|---|
| `scenarioOf` | `(config) => Scenario` | Pura: la misma configuración da el mismo escenario. Descarta correcciones y decisiones cuyo `rid` no existe en el escenario resultante |
| `stepsOf` | `(chapter: Chapter, comparison: Comparison) => number` | `EXTRACTION_STEPS` (4) si `chapter.script === 'extraction'`; si no, `positions.length − 1` |
| `stepOfKind` | `(comparison, kind: OpKind, last = false) => number` | Índice de la primera (o última) operación de ese tipo en la traza de ETL; 0 si no existe. Situarse en ese paso deja la operación pendiente de ejecutar |
| `segmentOf` | `(chapter, comparison) => readonly [number, number] \| undefined` | Tramo `[inicio, fin)` de `chapter.focus`; `undefined` si el capítulo no tiene `focus` o tiene `script` |

`config` es `{ chapterId, variantId, lab, overrides, incidents, corrections, decisions }`.

Acciones del almacén `useEtl` que reconstruyen la traza: `setChapter`, `setVariant`, `setOption`, `setLab`,
`toggleIncident`, `correct`, `decide`, `resetScenario`. Si `checkScenario` devuelve errores, el cambio se rechaza,
los errores quedan en `errors` y se conserva el escenario vigente.

| Acción | Validación propia |
|---|---|
| `setOption` | Pasa el cambio por `sanitizeOptions` y guarda en `overrides` el valor saneado |
| `toggleIncident` | Ignora identificadores que no están en `INCIDENT_IDS` |
| `correct` | Recorta el valor a 40 caracteres y la nota a 120; devuelve `false` si el valor queda vacío, el campo no es canónico o el registro no existe |
| `decide` | Ignora acciones desconocidas y registros inexistentes; `exception` solo se acepta si el registro quedó apartado por `FK_CUSTOMER` |
| `setVariant`, `setChapter` | Fijan `cost` a `COST_DEFAULTS` más `Variant.cost`, y el tipo de la vista JOIN al del pipeline |
| `setHypothesis` | Recorta a 240 caracteres |

La bitácora `audit` conserva las últimas 200 entradas con su numeración real. Tras cada reconstrucción, el
almacén descarta las correcciones y decisiones de registros que ya no existen.

## Vistas derivadas

| Función | Archivo | Firma | Garantías |
|---|---|---|---|
| `metricsOf` | `domain/metrics.ts` | `(scenario, state, ops: readonly OpResult[]) => MetricGroup[]` | Cinco grupos; una métrica de calidad vale `null` hasta que se ejecuta la operación que la evalúa; ningún valor es `NaN` |
| `lineageOf` | `domain/lineage.ts` | `(scenario, trace, position: number, sel: LineageSelection) => LineageGraph` | Acota `position`; toda arista une nodos presentes en `layers`; no hay aristas repetidas |
| `tablesOf` | `domain/tables.ts` | `(scenario, strategy, state) => { id, name, count }[]` | Tablas que existen en ese estado, con su número de filas |
| `tableOf` | `domain/tables.ts` | `(scenario, strategy, state, id: TableId) => TableView` | Columnas con tipo, clave primaria, clave foránea, obligatoriedad y nulos; filas con `RowStatus` |
| `join` | `domain/joins.ts` | `(left: readonly JoinRow[], right: readonly JoinRow[], type: JoinType) => JoinResult` | Igualdad sobre una clave; una clave nula no coincide con nada; conserva el orden de la tabla izquierda y añade al final las filas derechas sin pareja |
| `costOf` | `domain/cost.ts` | `(trace: Trace, params: CostParams) => CostBreakdown` | Aplica `sanitizeCost`; todo se deriva de los parámetros y de la traza; con todos los precios a 0 el total es 0 |

`TableId`: `source.web`, `source.pos`, `source.crm`, `source.api`, `landing`, `work`, `quarantine`, `duplicates`,
`analytics`. `JoinType`: `inner`, `left`, `right`, `full`. `JoinResult` incluye `pairs`, `matches`, `leftOnly`,
`rightOnly`, `cardinality` (`1:1`, `1:N`, `N:1`, `N:M`), `multiplied`, `sum` y `sumBefore`.

`costOf` trabaja en unidades de costo (uc) definidas por el usuario: no son precios de ningún proveedor.
Devuelve `ratios` (magnitudes por registro adquirido medidas en la traza) y los importes `transfer`, `compute`,
`storage`, `reprocess` y `total` para un mes de 30 ejecuciones diarias.

## Uso de `PlaybackController`

El módulo no define un controlador propio ni modifica el contrato de `src/shared/playback/contracts.ts`. En
`state/store.ts`:

```ts
export const playback = createStepPlayback({
  steps: 0, intervalMs: 1700, capabilities: { speeds: SPEEDS }, unit: { singular: 'paso', plural: 'pasos' },
});
```

- **Posición lógica** = número de pasos globales aplicados, de 0 a `stepsOf(chapter, comparison)`.
- **Secuencia global**: hay un solo controlador para dos tuberías. `Comparison.positions[k]` traduce el paso
  global `k` a la posición de cada traza. Las dos posiciones viven en el dominio; el controlador solo ve un
  entero. Hoy `planOf` no depende de la estrategia, así que `positions[k]` es siempre `{ etl: k, elt: k }`.
- **Cambio de escenario**: `rebuild` llama a `playback.setSteps(n)` (extensión que devuelve `createStepPlayback`,
  fuera del contrato `PlaybackController`). `setSteps` conserva la posición acotada al nuevo final y detiene la
  reproducción automática. `setChapter`, `setVariant` y `resetScenario` además sitúan la posición en el inicio
  del capítulo (`start`).
- **Capítulo 3**: no recorre el pipeline. La misma instancia cuenta 4 pasos y `useView` entrega la posición como
  `scriptStep`; el estado de las tuberías queda fijo en el último paso.
- **Velocidades**: `SPEEDS = [0.5, 1, 2]`. Cambiar la velocidad no recalcula la traza.
- El armazón (`SimulationShell`) recibe `playback` y resuelve con él el transporte, la línea de progreso y los
  atajos comunes. El módulo solo llama a `playback.seek` desde el historial y el inspector de registros.
