# Cuarentena y remediación · Arquitectura Medallion

Código: `domain/silver.ts` (`reconcileQuarantine`, `uniqueEntryId`, `conservation`), tipos `QuarantineEntry` en `domain/types.ts`;
vista del capítulo 8 en `components/views/QuarantineView.tsx` y `QuarantineModel.ts`.

## Qué es

La cuarentena es el **libro** de los registros que no avanzaron de Bronze a Silver y de por qué. Nunca se borra: las entradas se
cierran con historial. Bronze no cambia nunca; remediar significa **añadir evidencia versionada** (corrección vinculada, nueva
versión del catálogo, concesión) y **reprocesar**, lo que produce nuevas versiones de Silver y de Gold.

## Entrada (`QuarantineEntry`)

| Campo | Contenido |
|---|---|
| `entryId` | `Q-<registro>-<regla>`; si ya existe para otra fila de Bronze se añade `@<rowId>` (R4-10) |
| `recordId`, `rowId`, `sourceId` | Registro, fila de Bronze y fuente |
| `category` | `rejected` (incumple una regla) o `duplicate-excess` (duplicado excedente de la clave de negocio) |
| `ruleId`, `ruleVersion`, `field`, `observed`, `expected`, `severity` | La regla más grave incumplida |
| `violations` | **Todas** las reglas incumplidas por el registro (la entrada se identifica con la más grave) |
| `duplicateOf` | `recordId` del ganador (solo duplicados excedentes) |
| `reason` | Texto en español que explica el motivo |
| `status` | `open`, `resolved` o `excepted` |
| `exceptionRef` | `grantId` de la concesión (solo `excepted`) |
| `owner` | `steward-ventas` |
| `history` | Eventos con `runId`, instante y nota: abierto, reabierto, resuelto, exceptuado |

Las comprobaciones con `insufficient-evidence` también envían el registro a cuarentena y el motivo lo dice («evidencia insuficiente: no
equivale a cumplimiento»). Los registros **válidos** que un gate no autoriza (bloqueo o revisión) no entran en cuarentena: quedan
**retenidos** (`heldValid`, ubicación `held`) y se contabilizan aparte.

## Ciclo de vida de una entrada

1. **Abierta**: el registro incumple y sigue retenido.
2. **Resuelta**: en un reproceso ya no incumple (corrección vinculada o evidencia nueva, p. ej. catálogo v2); se anota «Corregido por
   COR-001» o «Ya no incumple con la nueva evidencia (catálogo …)». La entrada no se borra.
3. **Exceptuada**: el registro avanzó por una excepción autorizada y el incumplimiento sigue vigente; conserva el `fail` original y
   el `grantId`. No es una resolución.
4. **Reabierta**: si una entrada cerrada vuelve a incumplir (p. ej. otro reproceso sin la corrección), se reabre con historial.

En modo APPEND solo se concilian las entradas de los registros procesados en la escritura (`scope`).

## Qué contiene el caso (v1)

| Entrada | Categoría | Motivo | Remediación posible |
|---|---|---|---|
| `Q-R05-R-IMPORTE-NO-NEGATIVO` | rechazado | Importe `-5.000`; las devoluciones quedan fuera del caso | Solicitud a la fuente o exclusión; **no** exceptuable |
| `Q-R06-R-FECHA-ESTRICTA` | rechazado | Fecha `31/11/2026` inexistente | Corrección `COR-001` (`2026-11-30`) o excepción `GR-001` |
| `Q-R07-R-REFERENCIAL-CLIENTE` | rechazado | Cliente `C99` fuera del catálogo | Catálogo v2 (`C99` → Barranquilla) |
| `Q-R03-R-DEDUP-TXN` | duplicado excedente | Duplicado de R02 (gana ecommerce y, a igualdad, el menor `recordId`) | Ninguna: no es un defecto de datos |

## Remediaciones y qué respalda el motor

El capítulo 8 distingue lo que el motor ejecuta de lo que es solo un registro de flujo de trabajo (`actionsFor`):

| Remediación | Respaldo | Efecto |
|---|---|---|
| Corrección vinculada | Motor (variante `correccion`) | R06 pasa a Silver; Gold `@2` = 320.000 |
| Catálogo nuevo | Motor (variante `catalogo`) | R07 pasa a Silver como Barranquilla; Gold `@2` = 360.000 |
| Excepción autorizada | Motor (variante `excepcion`) | R06 avanza como excepción; Gold = 320.000, rotulado `with-exceptions` |
| Solicitud a la fuente | Registro de flujo de trabajo | Sin efecto en el motor |
| Exclusión | Registro de flujo de trabajo | Sin efecto en el motor |
| Corrección + catálogo juntos | Reproceso v2 completo | Gold `@2` = 400.000 (6 válidas, 1 rechazada, 1 duplicado) |

Los duplicados excedentes no ofrecen remediación. La matriz solicitud/exclusión es una decisión del escenario, no una función del motor.

## Invariantes

- **Conservación**: originales = aceptados + rechazados + duplicados + retenidos; el motor la verifica (`conservation`) y es la condición
  `SG-CONSERVACION`.
- La cuarentena no cambia los datos de Bronze ni el linaje de sus filas: la relación `rejected-by` conecta el registro con la regla.
- Cada remediación deja evidencia en el linaje y en el historial de la entrada (ver [linaje.md](linaje.md)).
- Bajo el candado de Evaluación, las reglas se nombran por su significado y no por su identificador (`ruleLabel`).
