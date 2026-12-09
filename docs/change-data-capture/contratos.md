# Contratos · API pública del dominio CDC

Todo sale de `src/simulations/change-data-capture/domain/index.ts` (que reexporta `types.ts`, `script.ts`, `config.ts`, `run.ts`, `state.ts`, `reconcile.ts`, `metrics.ts`, `incidents.ts` y `lab.ts`) y del oráculo `domain/reference.ts`.
Las funciones públicas **nunca lanzan** ante entradas hostiles (getters que fallan, `Proxy`, ciclos, claves como `__proto__`): devuelven un resultado con motivos (R4-03, R4-04). La especificación normativa es la sección K y el Apéndice A de [especificacion.md](especificacion.md).

## Funciones

| Función | Firma | Qué hace |
|---|---|---|
| `runScenario` | `(script: SourceScript, config: PipelineConfig, hooks?: MutationHooks) → Run` | Copia estructural del guion (una lectura por propiedad), lo valida, valida la configuración y ejecuta. Si algo es inválido devuelve un `Run` con `status: 'rejected'` y `reasons` |
| `validateScript` | `(input: unknown) → { valid: boolean; errors: string[] }` | Valida un guion sin lanzar (A4); a lo sumo 20 errores |
| `validateConfig` | `(input: unknown) → { status: 'ok' \| 'normalized' \| 'rejected'; config: ResolvedConfig \| null; reasons: string[] }` | Normaliza y valida (matriz A7); a lo sumo 50 motivos |
| `stateAt` | `(run: Run, k: number) → RunState` | Estado tras `k` operaciones (keyframes cada 256); `k` se acota a `[0, operations.length]` |
| `replayState` | `(run: Run, k: number) → RunState` | Reproduce desde el inicio sin keyframes (referencia de I11) |
| `reconcile` | `(expected, target, opts?) → Reconciliation` | Reconciliación por clave entre un estado esperado **externo** y las filas del destino |
| `reconcileAt` | `(run: Run, k: number, expected) → Reconciliation` | Igual, en la posición `k`, con claves `pending` y veredicto `not-evaluable` derivados del estado |
| `metricsAt` | `(run: Run, k: number, expected?) → Metric[]` | Métricas D.13 en la posición `k`; sin `expected`, las de reconciliación son `null` con motivo |
| `consumerLog` | `(run: Run, k?: number) → ConsumerLogEntry[]` | `ConsumerLog` derivado de las operaciones (A6) |
| `isUncommitted` | `(run: Run, eventId: string) → boolean` | Marca calculada: evento `as-read` cuya transacción terminó en ROLLBACK |
| `retainedFromAtRun` | `(run: Run, t: number) → number` | Primera posición del log disponible en `t` (I14: la retención es función, no mutación) |
| `buildTimeline`, `engineConfirmedState` | ver `source.ts` | Línea de tiempo del origen y estado confirmado del propio motor (no sirve como esperado: ver [reconciliacion.md](reconciliacion.md)) |
| `labExecute` | `(requested: unknown) → LabExecution` | Resuelve parámetros, genera guion con semilla y ejecuta |
| `resolveLabParams` | `(input: unknown) → LabResolution` | Solicitado → aceptado → efectivo, con `adjustments` y `reasons` |
| `generateScript`, `labConfig` | ver `lab.ts` | Guion y configuración derivados de los parámetros efectivos |
| `expectedState` (`reference.ts`) | `(script: OracleScript, cut: { at: number }) → ExpectedState` | Oráculo: `rows`, `count`, `total`, `committedTxIds`, `abortedTxIds`, `txEffects` y `error` si el guion es incoherente |
| `compareWithExpected`, `checkAtomicity` (`reference.ts`) | ver archivo | Comparación independiente y verificación de atomicidad por commit del destino |

Constantes públicas: `BASE_SCRIPT`, `ABORTED_SCRIPT`, `TIES_SCRIPT`, `LONG_TX_SCRIPT`, `HOTKEY_SCRIPT`, `REINSERT_SCRIPT`, `SCRIPTS` (registro por `id`), `INCIDENTS`, `LAB_DEFAULTS`, `KEYFRAME_EVERY` (256) y `CODE_REFS`.

## Guion de origen (`SourceScript`, contrato K)

```ts
interface Row { txn: string; cliente: string; importe: number }
type Statement =
  | { kind: 'insert'; at: number; row: Row }
  | { kind: 'update'; at: number; key: string; set: Partial<Omit<Row, 'txn'>>; touchUpdatedAt?: boolean /* por defecto true */ }
  | { kind: 'delete'; at: number; key: string };
interface SourceTx { txId: string; statements: readonly Statement[]; outcome: 'commit' | 'rollback'; endAt: number }
type InitialRow = Row & { updatedAt?: number }          // updatedAt por defecto = initialAt (decisión de Opus, bitácora)
interface SourceScript { id: string; initial: readonly InitialRow[]; initialAt: number; transactions: readonly SourceTx[]; resolutionMs: number }
```

Cotas (R4-05): `MAX_SCRIPT_ROWS = 10 000` filas iniciales, `MAX_SCRIPT_OPERATIONS = 10 000` transacciones y también 10 000 sentencias en total. `resolutionMs` entre 1 y 60 000.

## Configuración (`PipelineConfig`)

Entrada pública: todo opcional salvo `strategy` (`'full-load' | 'incremental' | 'trigger' | 'log-cdc'`); `validateConfig` rellena los valores por defecto y produce un `ResolvedConfig`. Campos comunes: `cut`, `source.appSkipsUpdatedAt` y `manualTargetEdit`.

| Estrategia | Campos (valor por defecto) |
|---|---|
| `full-load` | `writeMode` (`atomic-replace`), `loadAts` (`null` = el corte), `failAfterRows` (`null`), `retryOnFail` (`false`), `rowIntervalMs` (1) |
| `incremental` | `cursorKind` (`timestamp`), `comparison` (`strict`), `watermarkFrom` (`max-seen`), `lookbackMs` (0), `writeMode` (`upsert`), `deleteHandling` (`none`), `schedule` (`null`: 500 y `endAt + 500` tras cada confirmación) |
| `trigger` | `schedule`, `initialLoad` (`true`) |
| `log-cdc` | `connector` (`emitMode` `commit-only`, `beforeImage` `full`, `latencyMs` 100, `snapshot`, `restart`, `onRecoveryRequired` `stop`, `resnapshotAt`), `queue` (`latencyMs` 10, `duplicateOffsets`, `reorderOffsets`, `random`), `consumer` (`applyPolicy` `versioned-upsert`, `dedupPolicy` `none`, `txBoundary` `atomic` o `per-event` si `as-read`, `checkpointPolicy` `after-commit`, `capacity` 1000, `cycleMs` 100, `schema` `tolerant`, `knownSchemaVersion` 1, `crash`), `schemaChanges`, `retention` (`keepLast`, `keepMs`), `disconnect` |

`connector.snapshot`: `mode` (`consistent-cut` por defecto; también `none`, `fuzzy-from-start`, `fuzzy-from-end`), `startAt`, `rowIntervalMs`, `interruptAfterRows`, `onInterrupt` (`restart` | `resume-without-cut`), `restartDelayMs`.

## Códigos de rechazo y de normalización

No hay códigos numéricos: cada motivo es una cadena en español con prefijo. `validateConfig` y el laboratorio usan `rechazado: …` (la configuración no se ejecuta; `config: null`) y `normalizado: …` (se ejecuta con un valor corregido; `status: 'normalized'`).
`validateScript` devuelve `errors` sin prefijo y `runScenario` los antepone con `guion: …`. Lista de causas, tomada de `config.ts`, `script.ts`, `run.ts` y `lab.ts`.

**Rechazos de configuración (`validateConfig`)**

| Causa | Motivo |
|---|---|
| Configuración no es un objeto | «la configuración debe ser un objeto» |
| `strategy` ausente o desconocida | «strategy debe ser uno de full-load \| incremental \| trigger \| log-cdc» |
| Enumerado fuera de su dominio (`writeMode`, `cursorKind`, `comparison`, `watermarkFrom`, `deleteHandling`, `emitMode`, `beforeImage`, `snapshot.mode`, `onInterrupt`, `onRecoveryRequired`, `applyPolicy`, `dedupPolicy`, `txBoundary`, `checkpointPolicy`, `schema`, `crash.at`) | «<campo> debe ser uno de …» |
| Lista con más de 1000 entradas (`loadAts`, `schedule`, `duplicateOffsets`, `reorderOffsets`, `appSkipsUpdatedAt`) | «<campo> tiene N entradas: el máximo del simulador es 1000» |
| `txBoundary = atomic` con `emitMode = as-read` | «sin tamaño de transacción no se puede aplicar atómicamente» (A7) |
| `disconnect` sin `from` y `to` enteros ≥ 0, o con `to ≤ from` | «disconnect requiere from y to enteros ≥ 0» / «disconnect.to debe ser mayor que disconnect.from» |
| Propiedad que lanza o estructura no admisible | «la configuración no se pudo leer de forma segura» |

**Normalizaciones (`validateConfig`)**, entre otras: número fuera de rango o no entero (se usa el valor por defecto), claves desconocidas (se ignoran), `cursorKind = sequence` con `watermarkFrom = extraction-time` (se usa `max-seen`) o con `lookbackMs ≠ 0` (se usa 0),
`loadAts` vacío, `snapshot.mode = none` con `interruptAfterRows` (se ignora), `retention.keepMs` menor que la latencia del conector (se sube a `latencyMs`, R2-07) y `retention.keepLast < 2` (se usa 2).
`runScenario` normaliza además `retention.keepLast` al mínimo que el log acumula durante la latencia del conector.

**Rechazos de ejecución (`runScenario`)**: guion inválido (`guion: …`), configuración rechazada, estimación de más de `MAX_TOTAL_OPERATIONS = 2 000 000` operaciones («la ejecución generaría unas N operaciones … el máximo del simulador es 2.000.000») y límite interno de tareas.

**Errores de guion (`validateScript`)**: dos transacciones abiertas a la vez que escriben la misma clave; dos transacciones con el mismo `endAt`; `txId` duplicado o reservado; sentencias fuera de orden temporal o fuera de `[beginAt, endAt)`; sentencia anterior a `initialAt`;
claves inexistentes en UPDATE/DELETE o duplicadas en INSERT (según el estado confirmado **y** lo escrito por la propia transacción); clave duplicada en el estado inicial; claves reservadas (`__proto__`, `constructor`, `prototype`); columnas no permitidas en `set`;
importes no enteros o negativos; `resolutionMs` fuera de 1–60 000; excesos de volumen.

**Laboratorio (`resolveLabParams`)**: `rechazado:` si la proporción insert/update/delete suma 0, si hay eliminación > 0 % sin filas iniciales con operaciones, o si los parámetros no son un objeto o no se pueden leer; cada ajuste (`accepted` o `effective`) se registra en `adjustments` con `requested`, `value` y `reason`.
Parámetros y rangos: ver `LabParams` y la tabla `NUM` de `lab.ts` (registros iniciales 0–10 000, operaciones 0–10 000, tamaño de transacción 1–10, resolución 1–60 000 ms, porcentajes 0–100, capacidad 1–1 000 000, semilla 0–4 294 967 295).

## `Run`

```ts
interface Run {
  version: 1; status: 'ok' | 'rejected'; reasons: readonly string[]; scriptId: string; config: ResolvedConfig | null;
  cut: { at: number; lsn: number }; log: readonly LogRecord[]; events: readonly ChangeEvent[]; operations: readonly Operation[];
  initial: RunState; keyframes: readonly Keyframe[]; endAt: number;
}
```

Es serializable a JSON (I13), está congelado (I14) y el rechazado tiene `operations` vacío. `Operation` = `{ index (1-based), at, actor, kind, refs, codeRef, effect, note?, detail?, delta }`; actores:
`source`, `snapshot`, `extractor`, `connector`, `queue`, `consumer`, `target`, `checkpoint`, `retention` y `reconciler`. Catálogo de operaciones: [eventos.md](eventos.md).

## Eventos y checkpoints

El contrato `ChangeEvent` y los estados de entrega están en [eventos.md](eventos.md). El checkpoint del conector (`restartLsn`, `confirmedCommitLsn`) y el del consumidor (`{ offset, commitLsn }`) están en [checkpoints.md](checkpoints.md).
Reconciliación y métricas: [reconciliacion.md](reconciliacion.md) y [metricas.md](metricas.md).

## Ganchos de mutación

`MutationHooks` (`breakVersionCheck`, `breakCommitOnly`, `breakGapDetection`) solo existe para pruebas de mutación: desactiva a propósito una garantía para comprobar que las propiedades lo detectan ([pruebas.md](pruebas.md)). No forma parte del contrato para el usuario.
