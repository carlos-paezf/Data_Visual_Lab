# Evolución de esquemas

Código: `domain/schema.ts` (`schemaVersionAt`, `shapeRow`, `adaptEvent`), `domain/l4-derive.ts`, `domain/code/l4.ts`. Capítulo 13 y capítulo 15 (variante de bloqueo). Especificación: D.9 y A11.

## Productor

`schemaChanges: [{ atLsn, kind }]` cambia el esquema a partir de una posición del log: la `schemaVersion` del evento es 1 más el número de cambios con `atLsn ≤ lsn`. Los cambios (`SchemaKind`):

| `kind` | Efecto en `before`/`after` |
|---|---|
| `add-optional` | Añade `canal` (nulo) |
| `add-required` | Añade `canal` con `'web'` (`NOT NULL DEFAULT 'web'`; los eventos anteriores no tienen la columna) |
| `change-type` | `importe` pasa a cadena decimal, p. ej. `"110000.00"` |
| `rename` | `cliente` → `customer_id` |
| `drop-column` | Elimina `cliente` |

La DDL no viaja como cambio de datos: el productor anuncia la nueva relación antes del primer evento con el esquema nuevo. No se construye un Schema Registry. Los eventos originales se conservan siempre.

## Consumidor (`consumer.schema`, `knownSchemaVersion`)

| Valor | Comportamiento |
|---|---|
| `tolerant` | Ignora columnas desconocidas, admite opcionales ausentes y aplica reglas declaradas de conversión (cadena decimal → número; `customer_id` como `cliente`). Una columna eliminada conserva el valor previo del destino |
| `strict` | Rechaza (`consumer.reject`) eventos con una versión de esquema que no conoce y **bloquea** la replicación conservando los eventos pendientes; el checkpoint no avanza. Combinado con retención puede llevar a `recovery-required` |
| `naive-name` (incorrecto) | Lee por el nombre antiguo: el renombramiento deja `cliente` nulo; el cambio de tipo escribe una cadena |
| `naive-positional` (incorrecto) | Lee por posición (txn, cliente, importe, row_version): la eliminación de una columna desplaza los valores |

Un destino bloqueado no emite veredicto de reconciliación: es `not-evaluable` ([reconciliacion.md](reconciliacion.md)).

## Cifras medidas (capítulo 13, guion `base`, cambio en la posición 10 = BEGIN de C104)

Resultado final por consumidor (filas / suma / clasificación). «Bloqueado»: 4 filas, 240.000 COP, `not-evaluable`.

| Cambio | `tolerant` | `strict` | `naive-name` | `naive-positional` |
|---|---|---|---|---|
| `add-optional` | 5 / 290.000, 5 `match` | bloqueado | 5 / 290.000, 5 `match` | 5 / 290.000, 5 `match` |
| `add-required` | 5 / 290.000, 5 `match` | bloqueado | 5 / 290.000, 5 `match` | 5 / 290.000, 5 `match` |
| `change-type` | 5 / 290.000, 5 `match` | bloqueado | 5 filas, 2 `different` (T001, T009) | 5 filas, 2 `different` (T001, T009) |
| `rename` | 5 / 290.000, 5 `match` | bloqueado | 5 filas, 2 `different` (T001, T009: `cliente` nulo) | 5 / 290.000, 5 `match` (por posición, el nombre no importa) |
| `drop-column` | 5 / 290.000, 4 `match` y 1 `different` (T009, sin `cliente`) | bloqueado | 5 filas, 2 `different` | 5 filas, suma 140.003 COP, 2 `different` (valores desplazados), diferencia −149.997 COP |

Con `change-type`, la diferencia monetaria se calcula convirtiendo las cadenas decimales (`sumImporte`), por eso `naive-*` muestra 2 `different` con diferencia 0 COP: la divergencia está en el tipo, no en el valor.

Incidente 13 (`add-optional` con `strict`: bloqueo) e incidente 14 (`rename` con `naive-name`: valores diferentes): [incidentes.md](incidentes.md).
