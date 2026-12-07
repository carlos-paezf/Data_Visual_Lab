# ETL vs. ELT: modelo de dominio

Tipos definidos en `src/simulations/etl-vs-elt/domain/types.ts`. Son datos inmutables (`readonly`) y funciones
puras: sin React, sin reloj y sin estado global. Las funciones que los producen están en
[contratos](contratos.md); el orden de ejecución, en [motor](motor.md).

## Identificadores

| Identificador | Ejemplo | Qué identifica |
|---|---|---|
| `rid` | `R01` | Registro de origen. Único por registro adquirido; nunca cambia |
| `transaction_id` | `T001` | Clave de negocio. Puede repetirse en registros distintos (duplicados) |
| `batchId` | `B-WEB-01` | Lote en el que llegó el registro (un archivo o una respuesta) |
| `runId` | `RUN-1`, `RUN-2` | Ejecución del pipeline que procesó el registro |
| `sourceId` | `web`, `pos`, `crm`, `api` | Fuente |
| `targetId` | `V-0001` | Fila de la tabla de destino |
| `key` (catálogo) | `K01` | Fila del catálogo de clientes |

## Esquema canónico

`CANONICAL = ['transaction_id', 'customer_id', 'amount', 'date']`. Son los cuatro campos obligatorios de una
transacción. El enriquecimiento añade `city` y `segment`, que no forman parte de `CANONICAL`.

Una celda es `Value = string | number | null`. Un campo ausente se representa con la ausencia de la clave, no
con `null`. `DataType` es `'texto' | 'entero' | 'fecha' | 'nulo' | 'ausente'`.

## Fuentes y lotes

| Tipo | Campos | Notas |
|---|---|---|
| `SourceRecord` | `rid`, `native` | `native` conserva los campos con los nombres de la fuente |
| `SourceBatch` | `sourceId` (`web` o `pos`), `format` (`JSON` o `CSV`), `batchId`, `declared`, `fieldMap`, `aliases?`, `records` | `declared` es el total de control; `fieldMap` es el contrato de esquema |
| `CatalogRow` | `key`, `customer_id`, `city`, `email` | Catálogo maestro de clientes (CRM) |
| `SegmentRow` | `customer_id`, `segment` | API de servicios comerciales, simulada y local |

Nombres nativos de cada fuente transaccional (`domain/scenario.ts`):

| Campo canónico | Tienda web (JSON) | Tiendas físicas (CSV) |
|---|---|---|
| `transaction_id` | `order.id` | `id_venta` |
| `customer_id` | `order.customer.id` | `cod_cliente` |
| `amount` | `order.total` | `valor` |
| `date` | `order.createdAt` | `fecha` |

Alias registrados para `amount`: `monto_total` y `total_amount`. Solo se resuelven con `schemaPolicy = 'adapt'`.

## Escenario y opciones

`Scenario` reúne `id`, `label`, `batches`, `catalog`, `segments`, `options`, `corrections`, `decisions` e
`incidents` (identificadores de los incidentes aplicados).

`Options` contiene las decisiones de diseño, comunes a ETL y ELT. Sus campos y efectos se describen en
[reglas](reglas.md#opciones-de-diseño). `Failure` es `{ stage: 'extract' | 'transform' | 'load', atomic, retry }`.

| Tipo | Forma | Uso |
|---|---|---|
| `Correction` | `{ rid, field: CanonicalField, value: string, note }` | Corrección manual de un valor (laboratorio) |
| `Decision` | `{ rid, action, note }`; `action` es `keep`, `exclude` o `exception` | Decisión sobre un registro en cuarentena |

## Registro en ejecución (`Rec`)

| Campo | Significado |
|---|---|
| `rid`, `sourceId`, `batchId`, `runId` | Identidad y procedencia |
| `native` | Valores de origen. El motor nunca los modifica |
| `values` | Valores canónicos actuales. Vacío hasta `standardize` |
| `types` | `DataType` actual de cada campo |
| `status` | `RecStatus` |
| `node` | Nodo del diagrama donde está (`NodeId`) |
| `issue` | Incidencia que lo apartó, o `null` |
| `changes` | Lista de `CellChange` aplicados |
| `fanout` | Ciudades adicionales cuando el catálogo repite la clave y el JOIN multiplica la fila |
| `catalogKey` | Fila del catálogo con la que se enriqueció |
| `targetIds` | Filas de destino que proceden del registro |

### Estados de un registro (`RecStatus`)

| Estado | Terminal | Significado |
|---|---|---|
| `active` | no | Vigente: sigue en el pipeline |
| `published` | sí | Tiene al menos una fila en el destino |
| `quarantined` | sí | Apartado por una regla, con su evidencia |
| `duplicate` | sí | Apartado como duplicado de otro registro |
| `dropped` | sí | Descartado por un INNER JOIN sin validación previa. El motor lo contabiliza para poder mostrarlo |

`published` deja de ser terminal en dos casos: una segunda ejecución (`rerun`) y el reintento de una carga
devuelven los publicados a `active` antes de volver a cargar.

`NodeId`: `sources`, `extract`, `landing`, `transform`, `validate`, `target`, `consume`.

### Cambios e incidencias

`CellChange`: `rid` (registro o fila de catálogo), `field`, `before`, `after`, `beforeType`, `afterType`,
`ruleId`, `ruleVersion`, `category` (`'formato' | 'tipo' | 'contenido'`) y `opIndex`.

`Issue`: `kind`, `ruleId`, `ruleVersion`, `field`, `found` (`undefined` = campo ausente), `expected`, `opIndex`,
`opKind`, `remedy`, `related` y `decision?`. `IssueKind` es `'invalid' | 'incomplete' | 'ambiguous' |
'pending-review' | 'duplicate'`.

## Destino y agregados

| Tipo | Campos |
|---|---|
| `TargetRow` | `targetId`, `transaction_id`, `customer_id`, `amount`, `date`, `city`, `segment`, `rid`, `catalogKey`, `runId`, `loadedAt` |
| `CityAggregate` | `city`, `count`, `total`, `targetIds` |
| `Aggregates` | `count`, `total`, `average`, `byCity` |

`TargetRow` no tiene campo de correo. `loadedAt` es el índice de la operación de carga. `average` es
`Math.round(total / count)`, o 0 si la tabla está vacía. `byCity` se ordena por total descendente y, a igualdad,
por nombre; las filas sin ciudad se agrupan como `(sin ciudad)`.

## Estado del pipeline (`PipelineState`)

| Campo | Significado |
|---|---|
| `records` | Todos los registros adquiridos, en orden de `rid` |
| `catalog` | `CatalogState[]`: `CatalogRow` más `original` (ciudad sin normalizar) y `ambiguous` (clave repetida) |
| `landing` | `Landing { zone, rows, persistent, pii }`; `zone`: `staging`, `raw` o `none`; `pii`: `clear`, `masked` o `absent` |
| `target` | Filas de la tabla analítica |
| `aggregates` | `Aggregates` o `null` si aún no se han calculado |
| `halted` | `{ kind, reason, stage? }` o `null`. `kind`: `failure` o `gate`; `stage` (`extract`, `transform`, `load`) indica la etapa del fallo |
| `runs`, `retries` | Ejecuciones y reintentos |
| `transferred` | `{ toEngine, toDestination }`: registros que cruzaron la red hacia el motor externo o el destino |

## Operación, traza y comparación

`OpKind`: `extract`, `land`, `standardize`, `check-required`, `cast-amount`, `check-amount`, `cast-date`,
`dedupe`, `clean-catalog`, `check-customer`, `enrich`, `check-output`, `load`, `aggregate`, `retry`, `rerun`.

`OpResult`: `index`, `kind`, `of?` (operación reintentada), `phase` (`'E' | 'T' | 'L' | 'V' | 'C'`), `node`,
`inDestination`, `where`, `title`, `ruleId`, `status` (`'ok' | 'failed' | 'skipped' | 'warning'`), `inputCount`,
`outputCount`, `affected`, `changes`, `issues`, `facts` y `note`.

| Tipo | Forma |
|---|---|
| `Trace` | `{ strategy, ops, states }`. `states[k]` es el estado tras aplicar las primeras `k` operaciones |
| `Comparison` | `{ scenario, etl: Trace, elt: Trace, positions }`. `positions[k]` = `{ etl, elt }` para el paso global `k` |
