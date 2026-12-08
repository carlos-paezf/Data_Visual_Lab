# Quality Gates y políticas de promoción · Arquitectura Medallion

Código: `domain/gate.ts` (evaluación y decisión), `domain/silver.ts` y `domain/pipeline.ts` (dónde se aplican), `components/views/GateView.tsx`
(capítulo 7). Un gate es el punto entre dos capas donde un contrato decide si lo candidato avanza.

## Los cuatro gates

| Gate | Contrato | Qué evalúa | Si no pasa |
|---|---|---|---|
| `ingest→bronze` | `C-INGESTA-BRONZE` | Esquema de la carga (`IB-ESQUEMA`) | No se escribe Bronze |
| `bronze→silver` | `C-BRONZE-SILVER` | Reglas por registro y evidencia del catálogo (`BS-CATALOGO`) | Silver no se promueve (o solo parcialmente) |
| `silver→gold` | `C-SILVER-GOLD` | Filas mínimas, conservación, esquema, tasa de rechazo | Gold no se calcula |
| `gold→consumo` | `C-GOLD-CONSUMO` | Reconciliación, esquema, cobertura, cobertura de fuentes, clasificación | Gold queda como candidato bloqueado; la versión publicada no cambia |

## Resultado de una comprobación (`CheckResult`)

Cada comprobación guarda `checkId`, `ruleId`, `ruleVersion`, `recordId?`, `field?`, `observed`, `expected`, `severity`, `status` y, si
procede, `exceptionRef`. Una comprobación **de registro** lleva `recordId`; una **de conjunto** no.

Estados (`CheckStatus`): `pass`, `fail`, `not-applicable`, `insufficient-evidence`, `technical-error`, `pending`. Son **problema**
todos salvo `pass` y `not-applicable` (`isProblem`): la ausencia de evidencia nunca cuenta como cumplimiento. El motor produce
`pass`, `fail`, `not-applicable` e `insufficient-evidence`; `technical-error` y `pending` están en el vocabulario y no se generan
(ver [limitaciones.md](limitaciones.md)).

Severidades: `blocking`, `error`, `warning`. Evidencia insuficiente típica: catálogo ausente (`BS-CATALOGO`), umbral no declarado,
fuente esperada sin ninguna recepción (`GC-COBERTURA-FUENTES`).

## Políticas de promoción (`decideGate`)

La decisión (`GateOutcome`) es `authorized`, `partial`, `blocked` o `review-required`. `gateAdvances` es verdadero para `authorized` y `partial`.

| Política | Registro con problema | Problema bloqueante de conjunto | Problema bloqueante de registro |
|---|---|---|---|
| `reject-affected` (por defecto) | Se excluye, incluso con aviso | Bloquea | Se excluye el afectado |
| `allow-warnings` | Se excluye si es de error o bloqueante; el aviso pasa y queda anotado | Bloquea | Se excluye el afectado |
| `block-all` | Error: se excluye el afectado | Bloquea todo | Bloquea todo |
| `require-review` | Como `block-all` | `review-required` | `review-required` |
| `authorized-exception` | Como `reject-affected`, salvo pares (registro, regla) con concesión | Idem, salvo concesión | Idem, salvo concesión |

Con `block-all` y `require-review`, los errores de conjunto que figuran en `escalateSetErrors` (la cobertura de fuentes) también
bloquean. Si todo pasa: `authorized`; si algo se excluye y algo avanza: `partial`; si no avanza nada: `blocked`. Cada decisión
trae `reasons` (en español, uno por registro excluido, aviso o condición bloqueante) para que la interfaz explique el porqué.

## Excepciones autorizadas

Una concesión (`ExceptionGrant`: `grantId`, `gate`, `ruleId`, `recordId?`, `authorizedBy`, `reason`, `expires?`) exceptúa el par
(registro, regla) **del mismo gate**. Condiciones y garantías:

- el registro se exceptúa solo si **todos** sus problemas tienen concesión; se promueve como **excepción**, nunca como válido;
- el `fail` original se conserva en el `CheckResult` y se añade `exceptionRef = grantId`; el registro figura en `GateDecision.exceptions`
  y la versión de Gold queda rotulada `with-exceptions`;
- no son exceptuables las reglas no negativas (`R-IMPORTE-NO-NEGATIVO`), los registros con un problema estructural (importe no
  interpretable) ni `GC-CLASIFICACION`;
- una concesión caducada (`expires` menor que el instante de la ejecución) no se aplica y deja rastro en `reasons`; una concesión de
  otro gate, o sin incumplimiento que exceptuar, se informa como «sin efecto»;
- sin concesiones la política equivale a `reject-affected` y lo dice el motivo;
- el firmante debe tener autoridad `authorize-exception` (Data Owner o Data Steward) según `validateExceptionGrants`.

El caso del capítulo 8 usa `GR-001` sobre `R06`: promueve el registro con fecha `2026-11-30` conservando el fallo, y Gold queda en 320.000 con
la marca de excepción.

## Dónde se evalúa cada gate

En `silver.ts` se aplican las reglas de Bronze → Silver (por registro) y se decide el gate; en `pipeline.ts` se encadenan los demás.
Las condiciones de conjunto reciben un `GateContext` (originales, aceptados, rechazados, duplicados, retenidos, total de Silver y de Gold,
violaciones de esquema, cobertura, cobertura de fuentes, fuentes silenciosas y exposición de clasificación). La conservación
(`SG-CONSERVACION`) exige originales = aceptados + rechazados + duplicados + retenidos.

## Qué ocurre si un gate no avanza

- Un gate `blocked` o `review-required` deja la versión candidata con estado `blocked` (consume un número de versión) y **no** modifica la
  versión publicada: el consumidor sigue leyendo la anterior. El resultado de la ejecución es `blocked` o `review-required`.
- Los registros retenidos válidos se contabilizan como `heldValid`; no se pierden y no entran en cuarentena (ver [cuarentena.md](cuarentena.md)).
- Un gate `partial` publica la parte autorizada (`published`, con las excluidas en cuarentena) y una ejecución sin cambio devuelve `unchanged`.
