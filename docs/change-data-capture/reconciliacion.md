# Reconciliación

Código: `domain/reconcile.ts` (`reconcile`, `reconcileAt`), `domain/reference.ts` (oráculo), `domain/l5-governance.ts`, `domain/code/l5.ts`. Capítulo 15 (y las matrices de los capítulos 1, 3, 4, 5, 7, 9–15). Especificación: D.10, D.11 y A8.

## Principio

Comparación por clave entre el **estado esperado** y el destino al corte. El esperado lo calcula siempre el oráculo independiente (`expectedState`), nunca el estado de origen del propio motor: así un fallo del motor no puede esconderse comparándose consigo mismo. `reconcile` recibe el esperado como argumento y no lo calcula.

## Categorías (`ReconStatus`)

| Categoría | Significado |
|---|---|
| `match` | Valores y versión coinciden (la versión se compara solo si el destino la tiene: `rowVersion` nulo se tolera, R1-14) |
| `missing` | Está en el origen y falta en el destino |
| `extra` | Está en el destino y no en el origen (p. ej. T003 en el incremental sin detección de borrados) |
| `different` | Valores o versión distintos |
| `duplicate` | La clave aparece más de una vez en el destino (destino `append`, A8) |
| `pending` | La clave tiene eventos confirmados aún no aplicados dentro del corte (`pendingKeys`) |

`not-evaluable` no es una categoría de fila sino un **veredicto** de la reconciliación (`verdict: 'not-evaluable'`, `rows: []`, `counts: null`, `aggregates: null`, con `reason`): el conector está en `recovery-required` («se exige nuevo snapshot») o el destino está bloqueado por un evento con esquema
incompatible. Con veredicto `evaluated` hay `counts` y `aggregates`: `expectedRows`, `actualRows`, `expectedSum`, `actualSum` y `diffCOP = actualSum − expectedSum` (positivo: sobra en el destino).

## Oráculo (`reference.ts`)

Aplica solo las transacciones confirmadas con `endAt ≤ cut.at`, por orden de `endAt`, con otro algoritmo que el motor (pliegue sobre `Map` con copia de trabajo por transacción; una transacción incoherente aborta el cálculo con `error`, no con una excepción opaca).
`compareWithExpected` compara claves, valores, `row_version` y faltantes/excedentes de forma independiente; `checkAtomicity` verifica los límites transaccionales de los commits del destino. La prueba diferencial exige que `reconcileAt` coincida con `compareWithExpected` categoría a categoría.

## Gobernanza (capítulo 15)

El capítulo asigna a cada categoría (las de arriba más `not-evaluable`, tipo `L5Category`) quién decide, quién ejecuta y a quién se consulta entre tres roles: propietario del origen (`source-owner`), equipo de plataforma (`platform`) y data steward (`steward`) (`RESPONSIBILITIES` en `domain/l5-governance.ts`; vista «Gobernanza»). Incluye el aviso de que CDC y reconciliación comprueban que el destino es una copia fiel, no que el dato sea válido (`QUALITY_NOTICE`). Variantes: `inc-sin-borrados` (T003 `extra`), `edicion-manual` (T002 `different`), `append-duplicado` (3 claves `duplicate`) y `bloqueo-esquema` (`not-evaluable`).
Cifras de estas variantes: [escenarios.md](escenarios.md). La reconciliación detecta, no corrige: la corrección es un nuevo snapshot ([recuperacion.md](recuperacion.md)).
