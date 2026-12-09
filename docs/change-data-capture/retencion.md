# Retención del log

Código: `domain/logCdc.ts` (`retentionOps`, `minKeepLast`), `domain/run.ts` (`retainedFromAtRun`), `domain/l4-derive.ts`, `domain/code/l4.ts`. Capítulo 14. Especificación: D.3, D.8 y I14.

## Modelo

El log conserva las posiciones `≥ retainedFrom`. `retention.keepLast` (últimas N posiciones) y `retention.keepMs` (ventana de tiempo) hacen avanzar `retainedFrom`; la operación `retention.advance` lo hace visible. Es una **ventana fija**, independiente del consumidor.
El historial original de la simulación es inmutable (I14): la retención cambia lo **disponible para leer**, no lo que ocurrió; `retainedFromAtRun(run, t)` es una función del instante, no una mutación. El estado y el conector usan la misma función (R2-06) y `retention.advance` también se evalúa en los instantes de verificación.

Normalizaciones (`validateConfig`/`runScenario`): `keepMs` menor que la latencia del conector se sube a `latencyMs` (R2-07); `keepLast < 2` se usa 2 (BEGIN y la primera sentencia comparten instante); `keepLast` menor que las posiciones que el log acumula durante la latencia mínima del conector se sube a ese mínimo.

## Retraso recuperable frente a pérdida de la ventana

`disconnect: { from, to }` desconecta el conector (`connector.disconnect`, `connector.reconnect`); el retraso crece mientras el origen sigue escribiendo. Al reconectar el conector comprueba `restartLsn ≥ retainedFrom`:

- **Sí**: retraso **recuperable**. Lee desde la posición retenida y converge (incidente 15).
- **No**: pérdida de la **ventana de recuperación**. El conector pasa a `recovery-required` y **se detiene** con evidencia (posición necesaria, primera disponible); nunca continúa en silencio (I6; con `breakGapDetection` la prueba de mutación lo detecta). Ver [recuperacion.md](recuperacion.md).

## Cifras medidas (capítulo 14; desconexión de 15.000 a 45.000 ms; guion `base`)

| Variante | Retención | Final | Veredicto |
|---|---|---|---|
| `short`, ventana amplia | `keepLast: 100` | 5 filas, 290.000 COP, 77 operaciones | 5 `match` |
| `long`, ventana corta | `keepLast: 3` | 5 filas, 300.000 COP, 53 operaciones, conector en `recovery-required` | **no evaluable** (no se emite veredicto); la cifra de 300.000 es lo que el destino contiene, no un estado esperado |

Las posiciones se cuentan por la convención consecutiva declarada (`distance.positions`, unidad `positions`); en un motor real no se pueden restar.

## Diferencia con PostgreSQL

En PostgreSQL con un slot de replicación el riesgo por defecto es otro: un consumidor detenido hace que el origen conserve WAL sin límite y llene su disco; solo si se configura `max_slot_wal_keep_size` el slot puede pasar a estado `lost`, que se parece a lo modelado aquí. La ventana fija es una simplificación declarada (R1-08; ver [limitaciones.md](limitaciones.md)).
