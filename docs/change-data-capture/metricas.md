# Métricas

Código: `domain/metrics.ts` (`metricsAt`). Capítulos: panel de métricas de todos los capítulos. Especificación: D.13 e I15.

`metricsAt(run, k, expected?)` devuelve `Metric = { id, value: number | null, unit, scope, reason? }` para la posición `k`. **`value === null` ⇔ `reason` presente** (I15): una métrica no disponible nunca se convierte en 0.
Las métricas de reconciliación requieren el estado esperado del oráculo; sin él son `null` con el motivo «no se proporcionó el estado esperado (oráculo)».

Unidades (`MetricUnit`): `events`, `keys`, `effects`, `lsn`, `positions`, `ms`, `COP`, `rows`, `transactions`, `checkpoints`. Distintas unidades para cosas distintas: una distancia en posiciones solo vale por la convención consecutiva declarada.

## Catálogo

| Id | Unidad | Alcance | Valor | `null` y su motivo |
|---|---|---|---|---|
| `source.keys` | keys | source | Claves vigentes en el origen | Nunca |
| `source.lastLsn` | lsn | source | Última posición del log escrita | Nunca |
| `source.transactionsCommitted` | transactions | source | Transacciones confirmadas | Nunca |
| `source.transactionsAborted` | transactions | source | Transacciones abortadas | Nunca |
| `source.triggerWrites` | effects | source | Escrituras en `ventas_changes` | Fuera de `trigger`: «solo la captura por triggers escribe en ventas_changes» |
| `transfer.rowsRead` | rows | transfer | Filas leídas por la estrategia (en CDC incluye las del snapshot, R1-01) | Nunca |
| `target.keys` | keys | target | Claves con alguna fila en el destino | Nunca |
| `target.rows` | rows | target | Filas del destino (en `append` puede superar las claves) | Nunca |
| `target.inserted` / `updated` / `deleted` | effects | target | Efectos persistidos en el destino | Nunca |
| `target.checkpoints` | checkpoints | target | Checkpoints persistidos | Nunca |
| `events.captured` | events | events | Eventos emitidos por el conector | Estrategias distintas de `log-cdc`: «la estrategia no emite eventos de cambio» |
| `events.delivered` | events | events | Entregas de la cola | Ídem |
| `events.applied` | events | events | Eventos aplicados | Ídem |
| `events.duplicatesDiscarded` | events | events | Descartados por duplicado u obsoletos (`skippedDuplicate + skippedStale`) | Ídem |
| `events.pending` | events | events | Eventos en la cola sin entregar | Ídem |
| `events.rejected` | events | events | Rechazados por esquema | Ídem |
| `events.buffered` | events | events | En búfer esperando su transacción | Ídem |
| `events.uncommittedApplied` | events | events | Aplicados de transacciones que luego abortaron (`as-read`) | Ídem |
| `distance.positions` | positions | events | `source.lastLsn − connector.readLsn`, nunca negativa | Fuera de `log-cdc`: «la estrategia no lee posiciones del log»; con el conector en `recovery-required`: «no avanza» |
| `lag.ms` | ms | time | `appliedAt − commitTime` del último cambio confirmado, si ya se aplicó | Sin cambios confirmados: «aún no hay cambios confirmados en el origen»; sin aplicar: «el último cambio confirmado aún no se aplicó en el destino» |
| `lag.unappliedMs` | ms | time | 0 si está aplicado; si no, `clock − commitAt` (el retraso que crece) | Solo «aún no hay cambios confirmados en el origen» |
| `reconcile.divergences` | keys | reconciliation | `missing + extra + different + duplicate` | Sin esperado, o con veredicto `not-evaluable` (con la razón de la reconciliación) |
| `reconcile.missing` / `extra` / `different` / `duplicate` | keys | reconciliation | Recuento por categoría | Ídem |
| `reconcile.diffCOP` | COP | reconciliation | `actualSum − expectedSum` | Ídem |

`events.*` y `lag.ms` no cuentan restando posiciones: son recuentos de eventos y de operaciones; `distance.positions` es la única métrica basada en la diferencia de posiciones.

## Valores medidos (guion `base`, configuración por defecto, al final de la ejecución)

| Métrica | Full Load | Incremental | Triggers | CDC |
|---|---:|---:|---:|---:|
| `transfer.rowsRead` | 5 | 8 | 9 | 4 |
| `target.inserted` / `updated` / `deleted` | 5 / 0 / 0 | 6 / 2 / 0 | 6 / 2 / 1 | 6 / 2 / 1 |
| `target.checkpoints` | 0 | 0 | 0 | 8 |
| `events.captured` / `delivered` / `applied` | `null` | `null` | `null` | 9 / 9 / 9 |
| `distance.positions` | `null` | `null` | `null` | 0 |
| `lag.ms` | 6 | 500 | 500 | 110 |
| `source.triggerWrites` | `null` | `null` | 5 | `null` |
| `reconcile.divergences` / `diffCOP` | 0 / 0 | 1 / 75.000 | 0 / 0 | 0 / 0 |

`lag.ms` mide el tiempo virtual entre el COMMIT del último cambio y su aplicación: es un resultado del modelo (calendario de extracción, latencias configuradas), no un tiempo real. Los tiempos de cómputo del motor y de la interfaz están en [benchmarks.md](benchmarks.md).
