# Transacciones, ROLLBACK y límite transaccional

Código: `domain/script.ts` (guion y validación), `domain/source.ts` (línea de tiempo), `domain/logCdc.ts` (agrupación y aplicación), `domain/l3-boundary.ts`, `domain/code/l3.ts`. Capítulos 2, 6 y 12. Especificación: D.2, D.3, D.7 y A7.

## En el origen

- Una `SourceTx` es una lista ordenada de sentencias con `at` y un desenlace `commit` o `rollback` en `endAt`. Varias transacciones pueden estar abiertas a la vez; sus sentencias se intercalan por `at` (empate: orden del guion; a igual `at`, los fines de transacción van primero).
- El estado confirmado solo cambia en el COMMIT (lectura confirmada, *read committed*, simplificada). Un ROLLBACK no lo altera (I2a). `updated_at` lo fija la sentencia, no el commit; una sentencia con `touchUpdatedAt: false` no lo actualiza.
- **C104** es una transacción de **dos** sentencias (UPDATE T001 e INSERT T009): el caso del límite transaccional. **A201** (UPDATE T007 55000 → 99000; ROLLBACK) es la transacción abortada, intercalada entre C102 y C103.
- Con A201 el log pasa de 13 a 16 registros: A201 = 7–9 (BEGIN, UPDATE, ROLLBACK), C103 = 10–12 y C104 = 13–16 (A13).

## En el conector

`commit-only` agrupa por transacción y emite al leer el COMMIT; descarta lo leído al ver el ROLLBACK. Cada evento lleva `transactionId`, `transactionSequence` y `transactionSize` ([eventos.md](eventos.md)). `as-read` emite cada sentencia al leerla y deja `transactionSize` en `null`:
sin él, la aplicación atómica es imposible y `validateConfig` rechaza `txBoundary = atomic` con `emitMode = as-read` (A7).

## En el consumidor: `txBoundary`

| Valor | Comportamiento | Efecto |
|---|---|---|
| `atomic` | Acumula (`consumer.buffer`) los eventos de una transacción hasta tener `transactionSize` y los aplica en **un** commit del destino | Ningún estado observable contiene parte de una transacción (I9) |
| `per-event` | Cada evento en su propio commit | Estados intermedios visibles: durante un instante el destino tiene T001 actualizado y todavía no T009 |

I9 se verifica contra el registro de commits del destino (`target.commit` + `consumer.apply`) con el oráculo (`checkAtomicity`): cada commit del destino contiene exactamente la unión de transacciones de origen completas. Con `atomic`, el checkpoint avanza por transacción completa y los eventos `buffered` no lo avanzan.

## Cifras medidas (capítulo 12, guion `base`, `crash.txId = C104`)

El estado **final** de todas las variantes sin pérdida es 5 filas y 290.000 COP: el estado parcial de `per-event` es transitorio y solo se ve en las posiciones intermedias del `Run`.

| Variante | Estrategia | Final |
|---|---|---|
| `atomic` (sin fallos) | `atomic` / `per-event` | 5 / 290.000 y 5 / 290.000 (73 operaciones `per-event`, 75 `atomic`) |
| `crash-between` (fallo entre las dos sentencias de C104, incidente 12) | `per-event` / `atomic` | 5 / 290.000 y 5 / 290.000 (76 y 80 operaciones); en `per-event` el estado parcial es visible hasta la reentrega |
| `same-transaction` (fallo tras el commit del destino) | checkpoint en el mismo commit / tras el commit | 5 / 290.000 en ambas (69 y 83 operaciones) |
| `checkpoint-early` (`before-commit` + fallo antes del commit) | `before-commit` | **4 filas, 240.000 COP, −50.000 COP**: T001 `different`, T009 `missing`: se pierde la transacción completa |
| `checkpoint-early` | `after-commit` | 5 / 290.000 |

Ver también [checkpoints.md](checkpoints.md) e [incidentes.md](incidentes.md) (9 a 12).
