# Idempotencia, deduplicación y orden

Código: `domain/logCdc.ts` (aplicación), `domain/target.ts`, `domain/l3-order.ts`, `domain/code/l3.ts`. Capítulos 10 y 11. Especificación: D.7, A1 y A11.

## Semánticas

La entrega de la cola es *al menos una vez* (hay reentrega tras un fallo). El efecto **efectivamente una vez** en el destino solo se obtiene con aplicación idempotente o con el checkpoint en la misma transacción del destino; un offset confirmado por sí solo no lo garantiza.
Convención del simulador (A11): `before-commit` ≈ como máximo una vez; `after-commit` ≈ al menos una vez; `versioned-upsert` o `same-transaction` ≈ efectivamente una vez (no «exactamente una vez»).

## `applyPolicy`

| Valor | Comportamiento | Frente a duplicado | Frente a desorden |
|---|---|---|---|
| `versioned-upsert` (correcta) | Aplica un evento solo si su `version = [commitLsn, seqInTx]` es mayor que la última aplicada para la clave; un DELETE deja un **marcador de borrado** (`deleteMarker`) para que un evento antiguo no resucite la clave | Descarta (I4, I10) | Descarta el obsoleto |
| `blind-upsert` | Escribe `after` (o borra) en orden de llegada | Idempotente solo si la reentrega es exacta e inmediata | El valor retrocede; la clave borrada puede resucitar (efecto buscado, declarado) |
| `append` | Inserta cada evento como fila nueva | Duplica efectos (y también cada actualización añade una fila) | Sin sentido: el destino es un multiconjunto |

«Tombstone» se reserva para el mensaje de valor nulo de un log compactado y para `tombstone-table`; los metadatos del destino se llaman marcador de borrado (A11). Los eventos `r` de snapshot llevan la versión del último cambio confirmado de esa fila en el instante de lectura.

## `dedupPolicy`

| Valor | Qué descarta | Límite |
|---|---|---|
| `none` | Nada | — |
| `event-id` | `eventId` ya visto | Falla con la **re-captura** tras un reinicio del conector, que usa `eventId` nuevos (incidente 19). El conjunto de identificadores vistos se persiste en el mismo commit del destino |
| `position` | `version` ya aplicada | Reconoce la re-captura; no corrige `append` por sí solo |

Dos mecanismos de repetición, no uno: **reentrega de la cola** (mismo `eventId`; incidente 6) y **reinicio del conector** (otros `eventId`; incidente 19).

## Cifras medidas

| Escenario (guion) | Final | Divergencia | Clasificación |
|---|---|---:|---|
| `base`, duplicado en offset 5, `append` (incidente 6) | 8 filas, 460.000 | +170.000 | T001, T002 y T008 `duplicate` |
| `base`, mismo duplicado, `versioned-upsert` | 5 filas, 290.000 | 0 | 5 `match` |
| `hotkey`, `reorderOffsets: [6, 7]`, `blind-upsert` (incidente 7) | 5 filas, 290.000 | −7.000 | T002 `different` (65.000 en vez de 72.000) |
| `hotkey`, mismo desorden, `versioned-upsert` | 5 filas, 297.000 | 0 | 5 `match` |
| `reinsert`, corte 45.000, `reorderOffsets: [5, 8]`, `blind-upsert` (incidente 17) | 6 filas, 370.000 | +80.000 | T003 `extra` (resucita con 80.000) |
| `reinsert`, mismo desorden, `versioned-upsert` | 5 filas, 290.000 | 0 | 5 `match` |
| `base`, reinicio del conector en 43.000 (`rewindTransactions: 2`), `append` + `event-id` (incidente 19) | 9 filas, 590.000 | +300.000 | T001, T002 y T009 `duplicate` |
| mismo, `append` + `position` | 7 filas, 440.000 | +150.000 | T001 y T002 `duplicate` |
| mismo, `versioned-upsert` + `event-id` | 5 filas, 290.000 | 0 | 5 `match` |

Observación vigente: la «recuperación» de `domain/incidents.ts` para el incidente 19 usa `versioned-upsert` con `dedupPolicy: 'position'` y converge (5 filas, 290.000 COP, divergencia 0; ver [incidentes.md](incidentes.md)). *Histórico (al redactar el cierre de la Fase 7): se decía que esa recuperación usaba `append` con `position` y no convergía (7 filas, 440.000 COP, +150.000 COP, fila 2 de la tabla anterior); el catálogo se corrigió después.*
