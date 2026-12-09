# Carga completa (Full Load)

Código: `domain/fullLoad.ts` (`runFullLoad`, `loadOnce`, `readAsOf`) y `domain/code/l1.ts`. Capítulo 3 (variantes `atomic`, `append`, `fail`) y, como comparación, capítulos 1, 5 y 9. Especificación: D.4.1 y A7.

## Qué hace

Lee un **snapshot consistente** del estado confirmado del origen en el instante `asOf` (por defecto el corte lógico, `loadAts = null`) y lo escribe en el destino según `writeMode`. Cada fila leída es una operación `snapshot.row` y suma a `transfer.rowsRead`.
`loadAts` permite varias cargas, cada una con su `asOf`; `rowIntervalMs` espacia las lecturas.

| `writeMode` | Qué pasa | Resultado |
|---|---|---|
| `atomic-replace` (correcto) | Construye una tabla temporal y la publica en un solo paso (`target.commit`, listado `sql.fullload.swap`) | El destino pasa del estado anterior al nuevo sin estado intermedio visible |
| `append` (incorrecto) | Añade el snapshot a lo ya cargado | Claves duplicadas; el destino se marca `inconsistent` solo si ya había filas (R1-13) |
| `truncate-insert` | `TRUNCATE` (`target.truncate`) seguido de un INSERT por fila, cada uno con commit propio | Mientras dura la carga el destino está publicado vacío o parcial; no hay swap atómico |

`TRUNCATE` no es «no atómico» por naturaleza: en PostgreSQL es transaccional si se ejecuta dentro de una transacción; el listado del simulador declara que aquí actúa en autocommit (R1-06).

## Fallo a mitad de carga (incidente 20)

`failAfterRows` hace fallar la carga tras N filas (`snapshot.fail`). Con `atomic-replace` la tabla temporal se descarta y el destino conserva su contenido anterior; con `truncate-insert` el destino queda publicado parcial y marcado `inconsistent`.
`retryOnFail` reintenta la carga 5000 ms después. Es un incidente distinto del 1 (interrupción de un snapshot de CDC); ver [incidentes.md](incidentes.md).

## Cifras medidas

Las variantes del capítulo 3 hacen **dos cargas** (`loadAts: [500, 42000]`) sobre el guion `ties` (6 filas al final) y la variante `fail` hace fallar la segunda tras `failAfterRows: 5` filas; el resto usa una sola carga al corte.

| Escenario (guion, configuración) | Filas | Suma (COP) | Divergencia (COP) | Clasificación |
|---|---:|---:|---:|---|
| `base`, `full-load` por defecto (`atomic-replace`) | 5 | 290.000 | 0 | 5 `match` |
| `ties`, `atomic-replace` (variante `atomic` del cap. 3) | 6 | 320.000 | 0 | 6 `match` |
| `ties`, `append` (variante `append`) | 10 | 600.000 | +280.000 | 3 `match`, 3 `duplicate`, 1 `extra` (T003) |
| `ties`, `truncate-insert` con fallo (variante `fail`, estrategia `truncate`) | 5 | 290.000 | −30.000 | 5 `match`, 1 `missing` (T010) |
| `base`, incidente 20 (`truncate-insert`, `failAfterRows: 2`) | 2 | 175.000 | −115.000 | 2 `match`, 3 `missing` (T007, T008, T009) |
| `base`, incidente 20 con `retryOnFail` | 5 | 290.000 | 0 | 5 `match` |

La carga completa correcta y el CDC correcto producen el mismo destino en el mismo corte y coinciden con el oráculo (I16). El coste es el volumen: la carga completa lee todas las filas vigentes cada vez (5 en el caso base, medida `transfer.rowsRead`).

## Límites

Una sola tabla; el snapshot es una lectura consistente ideal (no modela bloqueos ni MVCC real); `append` y `truncate-insert` son antipatrones didácticos. Ver [limitaciones.md](limitaciones.md).
