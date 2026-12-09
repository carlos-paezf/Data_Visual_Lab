# Carga incremental y captura por triggers

Código: `domain/incremental.ts` (`runIncremental`, `defaultSchedule`), `domain/triggers.ts` (`runTriggers`) y `domain/code/l1.ts`. Capítulos 4 (variantes `strict`, `ties`, `skip`, `long-tx`), 5 y 9. Especificación: D.4.2, D.4.3, A3 y A4.

## Consulta equivalente

`SELECT * FROM ventas WHERE <cursor> > :watermark` (operación `extractor.query`, listado `sql.incremental.where`). La primera extracción tiene `watermark = null` y lee todo.

| Parámetro | Valores | Efecto |
|---|---|---|
| `cursorKind` | `timestamp` (`updated_at`), `sequence` (`change_seq`), `composite` (`(updated_at, txn)`) | Qué columna ordena y filtra |
| `comparison` | `strict` (`>`), `inclusive` (`>=`) | `inclusive` relee las filas del límite; el upsert las absorbe |
| `watermarkFrom` | `max-seen`, `extraction-time` | Máximo cursor leído o instante de la consulta |
| `lookbackMs` | 0 por defecto | Ventana de solapamiento hacia atrás (no aplica al cursor `sequence`) |
| `writeMode` | `upsert`, `append` | `append` duplica claves releídas |
| `deleteHandling` | `none`, `soft-delete`, `tombstone-table` | Cómo se ven las eliminaciones |
| `schedule` | lista de instantes | Por defecto 500 ms y `endAt + 500` tras cada transacción confirmada |

`change_seq` es **global** y se asigna a cada sentencia (no al commit): por eso el cursor `sequence` también pierde una transacción larga que confirma tarde, igual que `updated_at` (A3). El cursor `composite` solo da paginación determinista entre empates; **no** cierra
la pérdida de filas que confirman tarde con marca anterior al watermark (la interfaz lo dice así).

## Por qué se pierden o se repiten filas

1. **Eliminación física invisible** (incidente 5): con `deleteHandling = none` la fila desaparece del origen y la consulta no la ve; el destino conserva T003 (I17).
2. **Empate de marca temporal** (incidente 3): con resolución gruesa y `strict`, la segunda fila con el mismo `updated_at` truncado no cumple `>` el watermark y no se extrae nunca. `inclusive` la relee.
3. **`updated_at` no actualizado por la aplicación** (incidente 4, `source.appSkipsUpdatedAt`): la modificación no se extrae con cursor temporal; el cursor `sequence` sí la ve.
4. **Transacción larga** (guion `long-tx`): modifica T007 en 5.000 ms y confirma en 45.000 ms; su marca queda por debajo del watermark `max-seen`. Una ventana `lookbackMs` la recupera.
5. **Borrado lógico sin actualizar la marca**: la fila marcada `deleted` no cambia su cursor y la eliminación sigue sin verse (variante `soft-skip` del capítulo 9).

## Captura mediante triggers

Un trigger escribe en `ventas_changes` (`change_seq`, `op`, `key`, `before`, `after`, `txId`) dentro de la misma transacción: el ROLLBACK la descarta y los DELETE se capturan. Se consulta por `change_seq > watermark` (`sql.trigger.select`).
Coste declarado: escritura adicional en el origen (métrica `source.triggerWrites`, 5 con el guion base). Con `initialLoad` (por defecto) hace antes una carga completa `atomic-replace`. Como `change_seq` se asigna al escribir, una transacción larga que confirma tarde queda por debajo del watermark.

## Cifras medidas

Los escenarios `ties` usan el calendario `[500, 10600, 11000, 21000, 31000, 42500]` (el mismo del incidente 3); los demás, el calendario por defecto.

| Escenario | Filas | Suma (COP) | Divergencia (COP) | Clasificación | `transfer.rowsRead` |
|---|---:|---:|---:|---|---:|
| `base`, incremental por defecto (upsert, `none`, `timestamp`, `strict`) | 6 | 365.000 | +75.000 | 5 `match`, 1 `extra` (T003) | 8 |
| `base`, `soft-delete` o `tombstone-table` | 5 | 290.000 | 0 | 5 `match` | 9 (medido el 2026-12-09 ejecutando el motor, `metricsAt(run, run.operations.length)` de `transfer.rowsRead` con `runScenario(base, { strategy: 'incremental', deleteHandling })`; no es una cifra fijada en pruebas) |
| `base`, trigger por defecto | 5 | 290.000 | 0 | 5 `match` | 9 |
| `ties`, `strict` | 5 | 290.000 | −30.000 | 1 `missing` (T010) | n/d |
| `ties`, `inclusive` o `composite` | 6 | 320.000 | 0 | 6 `match` | n/d |
| `base`, `appSkipsUpdatedAt: [C102]`, `timestamp` | 5 | 275.000 | −15.000 | 1 `different` (T002) | n/d |
| `base`, `appSkipsUpdatedAt: [C102]`, `sequence` | 5 | 290.000 | 0 | 5 `match` | n/d |
| `long-tx`, `max-seen` | 5 | 290.000 | −3.000 | 1 `different` (T007) | n/d |
| `long-tx`, `lookback` de 40.000 ms | 5 | 293.000 | 0 | 5 `match` | n/d |
| `long-tx`, cursor compuesto | 5 | 290.000 | −3.000 | 1 `different` (T007) | n/d |

(n/d: no se midió esa métrica para ese escenario.) Con el guion base, el incremental lee 8 filas en total frente a 5 de la carga completa y 4 del CDC (el snapshot inicial; después lee el log): el volumen leído no es siempre menor.
La única cifra normativa que se exige al motor es la de I17 (6 filas, 365.000 COP, divergencia 75.000 COP).

## Límites

Una sola tabla; el origen es una tabla simulada sin motor SQL; la marca por commit (cursor de marca de confirmación) no se modela (R1-18, diferido). Ver [limitaciones.md](limitaciones.md).
