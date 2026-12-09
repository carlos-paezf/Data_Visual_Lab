# Checkpoints

Código: `domain/logCdc.ts`, `domain/l3-checkpoint.ts`, `domain/code/l3.ts`. Capítulos 11, 12 y 14. Especificación: D.7, D.8 y A2 (el Apéndice A prevalece).

Hay **dos** checkpoints, con responsabilidades distintas.

## `connectorCheckpoint = { restartLsn, confirmedCommitLsn }`

- `confirmedCommitLsn`: `commitLsn` de la última transacción cuyos efectos el consumidor confirmó.
- `restartLsn` es el menor `beginLsn` entre las transacciones cuyo BEGIN el conector ya leyó y que cumplen (a) o (b): (a) están **abiertas**, es decir, su desenlace (COMMIT o ROLLBACK) aún no se leyó, sea cual sea ese desenlace; (b) están confirmadas en origen con `commitLsn > confirmedCommitLsn` (aún no confirmadas por el consumidor). Si no hay ninguna, es la posición siguiente al último registro leído. Una transacción abortada deja de anclar cuando se lee su ROLLBACK; las ya confirmadas por el consumidor tampoco anclan (misma regla que A2 de la especificación; implementada en `domain/logCdc.ts`, `restartLsnFor`). Hasta F8-G02 se decía «no abortadas aún no confirmadas», formulación inexacta: una transacción abierta ancla aunque vaya a abortar (R2-01, R2-03, R4-02).
- Análogo a `restart_lsn` / `confirmed_flush_lsn` de PostgreSQL, sin afirmar su protocolo.
- La comprobación de retención usa `restartLsn ≥ retainedFrom`; si no, `recovery-required` ([retencion.md](retencion.md)). La redacción de D.8 (`checkpoint.lsn + 1 < retainedFrom`) quedó sustituida por A2.

## `consumerCheckpoint = { offset, commitLsn }`

Offset de la cola y su `commitLsn`. Se persiste con `checkpoint.persist` y se cuenta en la métrica `target.checkpoints` (8 en el caso base con la configuración por defecto).

## `checkpointPolicy`

| Valor | Cuándo persiste | Qué pasa si el consumidor falla | Semántica |
|---|---|---|---|
| `after-commit` | Después del commit del destino | Si falla **entre** el commit y el checkpoint hay reentrega (incidente 10); `versioned-upsert` la absorbe, `append` duplica | Al menos una vez |
| `same-transaction` | En el mismo commit del destino | No hay nada que repetir | Efecto efectivamente una vez |
| `before-commit` (incorrecta) | Antes del commit del destino | Un fallo antes de persistir pierde eventos (incidente 11, I5): el checkpoint acredita un efecto que no existe; el motor lo marca como checkpoint prematuro (`consumer.prematureCheckpoint`) | Como máximo una vez |

Invariante I5: un checkpoint persistido nunca acredita una posición cuyo efecto no esté confirmado en el destino, salvo bajo `before-commit`, donde queda marcado con evidencia.

## Cifras medidas (guion `base`)

| Escenario | Final | Divergencia | Clasificación |
|---|---|---:|---|
| `before-commit` + fallo antes del commit en C102 (incidente 11) | 5 filas, 275.000 COP | −15.000 COP | T002 `different` (conserva 50.000) |
| `after-commit` + fallo antes del commit en C102 (incidente 9, recuperación sola) | 5 filas, 290.000 COP | 0 | 5 `match` |
| `append` + `after-commit` + fallo tras el commit en C102 (incidente 10) | 8 filas, 505.000 COP | +215.000 COP | T001 y T002 `duplicate` |
| `versioned-upsert` + fallo tras el commit en C102 | 5 filas, 290.000 COP | 0 | 5 `match` |

Con `same-transaction`, un lote completamente obsoleto también emite su delta de checkpoint (R2-02).
