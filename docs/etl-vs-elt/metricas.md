# ETL vs. ELT: métricas

Definidas en `src/simulations/etl-vs-elt/domain/metrics.ts`. `metricsOf(scenario, state, ops)` las calcula todas
a partir del estado del motor y de las operaciones ya aplicadas; ninguna está escrita a mano. El panel de
métricas (`components/MetricsPanel.tsx`, tecla M) las muestra para las dos tuberías en el paso actual.

## Estructura

`Metric = { id, label, value, unit, num?, den?, formula, scope }`, agrupadas en cinco `MetricGroup`:
`acquisition`, `quality`, `transformation`, `persistence` y `business`. `metricById(groups, id)` busca una.

- `value` es `null` cuando la métrica todavía no se puede evaluar. El panel lo muestra como «sin evaluar».
- Las proporciones se expresan en porcentaje con un decimal y llevan numerador (`num`) y denominador (`den`).
  Si el denominador es 0, el valor es `null`.
- Una operación cuenta como ejecutada si no está `skipped` ni `failed`; un reintento correcto cuenta por la
  operación que reintenta.
- «Registros que llegaron a la operación X» son los que no tenían incidencia, o la recibieron en X o después.

## Adquisición

| Id | Fórmula | Unidad | Alcance |
|---|---|---|---|
| `available` | Suma de los totales de control (`declared`) de los lotes | registros | Lotes del escenario |
| `extracted` | Registros de origen adquiridos | registros | Registros adquiridos |
| `sources` | Fuentes transaccionales leídas; tras `standardize` suma el CRM y, si hay segmentos, la API | fuentes | Fuentes del escenario |
| `extract-errors` | Intentos de extracción fallidos + registros apartados por `CTRL_COUNT` | incidencias | Registros adquiridos |
| `volume` | Longitud de `JSON.stringify(native)` sumada sobre los registros | bytes | Registros adquiridos |

## Calidad

| Id | Numerador | Denominador | Se evalúa tras | Alcance |
|---|---|---|---|---|
| `completeness` | Celdas obligatorias con valor en el origen | Registros adquiridos × 4 | `standardize` | Registros adquiridos |
| `validity` | Evaluados − apartados por `AMOUNT_FORMAT`, `AMOUNT_NON_NEGATIVE` o `DATE_VALID` | Registros que llegaron a `cast-amount` | `cast-date` | Los que llegaron a la conversión de importe |
| `uniqueness` | Claves de negocio distintas | Registros que llegaron a `dedupe` | `dedupe` | Los que llegaron a la deduplicación |
| `consistency` | Claves distintas − claves con versiones contradictorias (`DEDUP_CONFLICT`) | Claves de negocio distintas | `dedupe` | Los que llegaron a la deduplicación |
| `referential` | Evaluados cuyo cliente existe en el catálogo | Registros que llegaron a la integración | `check-customer` o, si se omite, `enrich` | Los que llegaron a la integración |

Dos recuentos completan el grupo:

| Id | Fórmula | Unidad |
|---|---|---|
| `rejected` | Registros en estado `quarantined`. `null` hasta `check-required`, salvo que ya haya alguno | registros |
| `corrected` | Registros con al menos un cambio `MANUAL_FIX` | registros |

- La completitud se mide sobre los valores de origen (`native`), no sobre los transformados. Con
  `schemaPolicy = 'adapt'`, una columna renombrada cuenta como presente a través de su alias.
- La validez mide formato y regla de negocio del importe y de la fecha. No dice si el valor es el verdadero.

## Transformación

| Id | Fórmula | Unidad |
|---|---|---|
| `ops` | Operaciones del plan aplicadas hasta este punto, sin las omitidas | operaciones |
| `fields` | `CellChange` registrados, de registros y de catálogo | celdas |
| `modified` | Registros con al menos un cambio | registros |
| `duplicates` | Registros en estado `duplicate`. `null` hasta `dedupe` | registros |
| `matches` | Registros con `catalogKey`. `null` hasta `enrich` | registros |
| `unmatched` | Evaluados en la integración − los que tienen cliente en el catálogo | registros |

## Persistencia

| Id | Fórmula | Unidad |
|---|---|---|
| `loaded` | `transferred.toDestination`: en ETL, filas cargadas ya transformadas; en ELT, copias originales de Raw | registros |
| `published` | Filas de `analytics.ventas` | filas |
| `tables` | Tablas con filas entre datos originales, ventas, cuarentena y duplicados (0 a 4) | tablas |
| `quarantine` | Registros en estado `quarantined` | registros |
| `runs` | Ejecuciones del pipeline | ejecuciones |
| `retries` | Reintentos tras un fallo | ejecuciones |
| `target-duplicates` | Filas publicadas − claves de negocio distintas en el destino | filas |

## Negocio

| Id | Fórmula | Unidad |
|---|---|---|
| `total` | Suma de `amount` de la tabla publicada | COP |
| `count` | Número de filas publicadas | filas |
| `average` | `total ÷ count`, redondeado al peso | COP |

Valen `null` hasta que se ejecuta `aggregate`. Se calculan sobre la tabla publicada, no sobre los registros
adquiridos. Las ventas por ciudad están en `Aggregates.byCity` y se ven en la vista Agregación, no en este panel.

## Lo que no hay, y por qué

- **No hay métrica de exactitud.** La exactitud compara un valor con el hecho real que representa, y el
  escenario no tiene una referencia externa contra la que comprobarlo. `metricById(m, 'accuracy')` devuelve
  `undefined` y una prueba lo comprueba.
- **No hay índice global de calidad.** El código da la misma razón: sin referencia externa no hay contra qué
  medirlo. Cada dimensión se muestra por separado, con su propio numerador, denominador y alcance.
- **No hay métricas de tiempo ni de rendimiento.** El motor no tiene reloj; el número de pasos no mide duración.
- **No hay métrica de registros enviados al motor externo.** `transferred.toEngine` solo se usa en el modelo de
  costos, que lo muestra como proporción por registro adquirido en la vista Costos.

El panel repite la primera advertencia bajo el grupo Calidad. El modelo de costos no forma parte de estas
métricas: trabaja en unidades configurables y se documenta en [contratos](contratos.md#vistas-derivadas).

## Valores en el escenario base

Al final de la ejecución (paso 14), con `baseScenario()`. Coinciden con `tests/etl-domain.test.ts` y con una
ejecución directa del motor.

| Métrica | ETL | ELT |
|---|---|---|
| `available` / `extracted` | 8 / 8 | 8 / 8 |
| `sources` | 4 | 4 |
| `extract-errors` | 0 | 0 |
| `volume` | 705 bytes | 705 bytes |
| `completeness` | 100 % (32 ÷ 32) | 100 % (32 ÷ 32) |
| `validity` | 75 % (6 ÷ 8) | 75 % (6 ÷ 8) |
| `uniqueness` | 83,3 % (5 ÷ 6) | 83,3 % (5 ÷ 6) |
| `consistency` | 100 % (5 ÷ 5) | 100 % (5 ÷ 5) |
| `referential` | 80 % (4 ÷ 5) | 80 % (4 ÷ 5) |
| `rejected` / `corrected` | 3 / 0 | 3 / 0 |
| `ops` | 14 | 14 |
| `fields` | 20 | 20 |
| `modified` | 8 | 8 |
| `duplicates` / `matches` / `unmatched` | 1 / 4 / 1 | 1 / 4 / 1 |
| `loaded` | 4 | 8 |
| `published` | 4 | 4 |
| `tables` | 3 | 4 |
| `quarantine` | 3 | 3 |
| `runs` / `retries` / `target-duplicates` | 1 / 0 / 0 | 1 / 0 / 0 |
| `total` / `count` / `average` | $280.000 / 4 / $70.000 | $280.000 / 4 / $70.000 |

Solo dos valores difieren entre estrategias: `loaded` (ELT lleva al destino los ocho originales; ETL, las cuatro
filas válidas) y `tables` (ETL purga el staging transitorio tras la carga; ELT conserva la zona Raw).

Lectura de las proporciones: la validez baja por R05 y R06; la unicidad, por R03 (seis registros llegan a la
deduplicación con cinco claves); la integridad referencial, por R07.

Una métrica no se adelanta a su operación: en el paso 2 la validez es `null`, en el paso 7 ya vale 75 % y la
unicidad sigue en `null`; en el paso 13 el total es `null`.
