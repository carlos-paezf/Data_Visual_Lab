# Eventos de cambio y operaciones del `Run`

Código: `domain/types.ts` (`ChangeEvent`, `Operation`, `ConsumerLogEntry`), `domain/run.ts` (`consumerLog`), `domain/l2-event.ts`, `domain/schema.ts` (`shapeRow`). Capítulo 8. Especificación: D.5 y A6.

## `ChangeEvent`

| Campo | Tipo | Significado |
|---|---|---|
| `eventId` | string (`ev-<n>`) | Identidad de la **emisión**: una re-captura del mismo registro del log produce otro `eventId` |
| `sourceId`, `table` | `'ventas-db'`, `'ventas'` | Origen y tabla |
| `businessKey` | string | Valor de `txn` (identidad del registro) |
| `transactionId` | string \| null | `txId` de origen; `null` en lecturas de snapshot |
| `operation` | `'c' \| 'u' \| 'd' \| 'r'` | create, update, delete, read (snapshot). Convención inspirada en el sobre de Debezium, no es su formato completo |
| `before`, `after` | fila \| `null` | Según `beforeImage` y la operación; la forma depende de la versión de esquema |
| `logPosition` | number \| null | `lsn` del registro de datos; `null` en snapshot |
| `snapshotLsn` | number \| null | Corte del snapshot para eventos `r` |
| `transactionSequence` | number | Orden de la sentencia dentro de su transacción (1…n; 0 en snapshot) |
| `transactionSize` | number \| null | Eventos de datos de la transacción (conocido al COMMIT en `commit-only`; `null` en `as-read`) |
| `commitTime` | number \| null | Instante del COMMIT (`null` si se emitió antes de conocerlo) |
| `modifiedAt`, `capturedAt` | number | Instante de la sentencia y de la emisión por el conector |
| `schemaVersion` | number | Versión del esquema del productor |
| `version` | `[commitLsn, seqInTx]` | Versión de aplicación (A1): comparación lexicográfica; en `as-read` es `[lsn de la sentencia, seqInTx]` |
| `offset` | number | Offset consecutivo propio de la cola |

Los eventos son **inmutables** (sin `status`): el estado de entrega vive en el `ConsumerLog` derivado de las operaciones (A6).

**Identidades**: `eventId` (emisión), `(logPosition, transactionSequence)` (cambio lógico, solo mostrado), `version` (la que comparan `versioned-upsert`, `dedupPolicy = position` e I10), `transactionId` y `businessKey`. **Tiempos**: `modifiedAt`, `commitTime`, `capturedAt`, `appliedAt`
(en el destino). El tiempo de negocio del evento (fecha de la venta) no se modela.

`beforeImage = 'key-only'` reduce `before` y `after` a la clave (`shapeRow`); en el capítulo 8 se compara con `full`. El JSON mostrado en la interfaz es ilustrativo.

## `ConsumerLog` y estados de entrega

`consumerLog(run, k)` devuelve una entrada por **entrega** `{ offset, eventId, delivery, outcome, reason, opIndex }`. `delivery`: `original`, `duplicate` (la cola entregó dos veces), `redelivery` (tras un fallo).
`outcome`: `pending` → `delivered` → (`buffered` →) `applied` | `skipped-duplicate` | `skipped-stale` | `rejected` | `superseded` (reemplazada por un fallo del consumidor o por un nuevo snapshot). `uncommitted` no es un estado: es una marca calculada por `isUncommitted(run, eventId)`.
I18: entregas = aplicadas + descartadas (duplicado u obsoleto) + rechazadas + reemplazadas + en búfer + pendientes; los capturados no superan las entregas.

## Operaciones del `Run` (`actor.kind`)

| Actor | Tipos (`kind`) |
|---|---|
| `source` | `begin`, `insert`, `update`, `delete`, `commit`, `rollback` |
| `snapshot` | `start`, `row`, `interrupt`, `resume`, `end`, `fail` |
| `extractor` | `query` |
| `connector` | `read`, `emit`, `discard`, `rollback-seen`, `disconnect`, `reconnect`, `restart`, `recovery-required` |
| `queue` | `deliver`, `duplicate`, `reorder`, `redeliver` |
| `consumer` | `apply`, `buffer`, `skip-duplicate`, `skip-stale`, `reject`, `crash`, `retry`, `supersede` |
| `target` | `commit`, `truncate`, `manual-edit` |
| `checkpoint` | `persist` |
| `retention` | `advance` |

(`reconciler` figura en el tipo `Actor` pero no emite operaciones en las ejecuciones medidas; la reconciliación se calcula bajo demanda.) Cada operación lleva un `codeRef` (`CODE_REFS`, `domain/codeRefs.ts`) que identifica su línea en el listado ilustrativo; una prueba exige que todo `codeRef` emitido exista en algún listado.
