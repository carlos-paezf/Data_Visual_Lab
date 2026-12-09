# Recuperación

Código: `domain/logCdc.ts` (`recoveryRequired`, `doResnapshot`, reinicio del conector), `domain/l4-derive.ts`, `domain/code/l4.ts`. Capítulos 7, 11, 14 y 15. Especificación: D.8, A2 y A7.

## `recovery-required`

Cuando la posición necesaria ya no está retenida (`restartLsn < retainedFrom`), el conector pasa a `recovery-required` con la operación `connector.recovery-required` (detalle: `needed`, `firstAvailable`), no aplica eventos posteriores (I6) y la reconciliación es `not-evaluable`.

## Recuperación

Nuevo **snapshot consistente** + reanudación desde su corte + reconciliación. Se activa con `connector.onRecoveryRequired = 'resnapshot'` (por defecto `stop`); la operación `consumer.supersede` marca como reemplazadas las entregas anteriores. El Full Load `atomic-replace` reinicia los metadatos por clave a las versiones del snapshot
y borra los marcadores de borrado; es correcto porque el streaming continúa en `L + 1` (A7). La edición manual del destino (incidente 18) se recupera igual, con `connector.resnapshotAt`.

| Escenario (guion `base`) | Final | Clasificación |
|---|---|---|
| Ventana corta (`keepLast: 3`), `stop` | 5 filas, 300.000 COP, `recovery-required` | `not-evaluable` |
| Ventana corta, `resnapshot` | 5 filas, 290.000 COP (56 operaciones) | 5 `match` |
| Edición manual de T002 (importe 1) en 45.000, sin recuperación | 5 filas, 225.001 COP, −64.999 | T002 `different` |
| Misma edición, `resnapshotAt: 46000` | 5 filas, 290.000 COP | 5 `match` |

## Guarda de progreso (R2-01, R4-02)

Un re-snapshot que no hace avanzar la posición requerida no se repite sin fin: si `needed ≤ lastResnapNeeded` (sin progreso) o se alcanzaron `MAX_RECOVERY_CYCLES = 50` recuperaciones, el conector emite un `connector.recovery-required` **final** (`detail.final = true`,
con la posición anterior y el motivo) y se detiene. La especificación (A2) dice expresamente «sin estado `failed` adicional» y `ConnectorStatus` (`domain/types.ts`) no lo incluye; solo la decisión inicial de R4-02 en `hallazgos.md` hablaba de un estado `failed`, que se sustituyó por el `recovery-required` final con `detail.final = true` (registro histórico, ver [limitaciones.md](limitaciones.md)).
Tras la corrección R4, el caso `cut.at` dentro de la desconexión (que deja C104 abierta con BEGIN expirado) termina acotado en `recovery-required` tras ≤ 3 recuperaciones.

## Reinicio del conector (incidente 19)

`connector.restart: { at, rewindTransactions }` reinicia el conector desde un `connectorCheckpoint` anterior: re-captura cambios ya entregados con **otros** `eventId`. No es una recuperación por pérdida sino un reinicio; su efecto depende de la deduplicación ([idempotencia.md](idempotencia.md)).
