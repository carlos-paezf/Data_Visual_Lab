# CDC basado en el log de transacciones

Código: `domain/logCdc.ts` (conector, cola, consumidor y retención), `domain/source.ts` (línea de tiempo y log), `domain/l2-log.ts` y `domain/code/l2.ts`. Capítulos 5 (mecanismos), 6 (Transaction Log), 8, 10 a 12. Especificación: D.3, D.4.4, D.7 y A1–A2.

## Cadena

```
origen (ventas) → log (lsn) → conector (restartLsn) → cola (offset) → consumidor → destino (ventas_replica) + checkpoint
```

El conector lee el log desde su **checkpoint de extracción** y emite **eventos de cambio** ([eventos.md](eventos.md)) a una cola con offsets consecutivos propios (`offset` ≠ `lsn`). El consumidor aplica los eventos según su política
([idempotencia.md](idempotencia.md), [transacciones.md](transacciones.md)) y persiste su checkpoint ([checkpoints.md](checkpoints.md)). En Full Load e Incremental el tramo log/cola no interviene: la estrategia lee la tabla.

## `emitMode`

| Valor | Comportamiento | Observación |
|---|---|---|
| `commit-only` (correcto) | Agrupa por transacción y emite al leer el COMMIT; descarta lo leído al ver el ROLLBACK (`connector.rollback-seen`, `connector.discard`). Los eventos salen en orden de `commitLsn` | Equivale al *reorder buffer* de un decodificador lógico |
| `as-read` (antipatrón) | Emite cada sentencia al leerla, también las de transacciones que después abortan (incidente 8) | Los decodificadores lógicos de PostgreSQL entregan solo transacciones confirmadas, salvo modos de streaming de transacciones en curso (A11). `transactionSize` y `commitTime` son `null` |

Con el guion `aborted` (A201 intercalada entre C102 y C103), `commit-only` termina en 5 filas y 290.000 COP (A201 no produce eventos ni efectos, I2b) y `as-read` con `per-event` termina en 5 filas y 334.000 COP: T007 queda en 99.000 en lugar de 55.000, divergencia +44.000 COP (incidente 8).

## Cadena de operaciones (caso base)

Con la configuración por defecto (`consistent-cut`, `commit-only`, `versioned-upsert`, `after-commit`) y el guion base el `Run` tiene 75 operaciones, 9 eventos (4 de lectura `r` del snapshot y 5 cambios), 8 checkpoints persistidos y 13 registros de log.
Termina con 5 filas y 290.000 COP, 0 divergencias, `lag.ms` = 110 y `distance.positions` = 0. `transfer.rowsRead` es 4: las filas del snapshot inicial (R1-01). Tipos de operación: [eventos.md](eventos.md).

## Cola y fallos de transporte

- `queue.latencyMs` (10 por defecto), `duplicateOffsets` (el mismo `eventId` se entrega dos veces: incidente 6), `reorderOffsets` (entrega fuera de orden: incidentes 7 y 17) y `random` (`seed`, `duplicatePct`, `reorderPct`) para el laboratorio. El simulador modela una sola partición.
- La entrega es *al menos una vez*: tras un fallo del consumidor hay **reentrega** desde el checkpoint (`queue.redeliver`). Es un mecanismo distinto del **reinicio del conector** (incidente 19), que re-captura con `eventId` nuevos.

## Consumidor

`capacity` eventos por ciclo (`cycleMs`), `crash` (`before-target-commit`, `after-target-commit`, `between-events`) y `schema`. Operaciones: `queue.deliver`, `consumer.apply`, `consumer.buffer`, `consumer.skip-duplicate`, `consumer.skip-stale`, `consumer.reject`,
`consumer.crash`, `consumer.retry`, `consumer.supersede`, `target.commit` y `checkpoint.persist`.

## Qué no es

No reproduce el protocolo de PostgreSQL, Debezium, Kafka ni SQL Server; el LSN es un entero consecutivo; no hay varios consumidores ni particiones. Los listados (SQL de PostgreSQL declarado, pseudocódigo del lector, JSON ilustrativo) llevan la cabecera «Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium». Ver [limitaciones.md](limitaciones.md).
