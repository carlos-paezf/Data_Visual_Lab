# Especificación · Carga completa, carga incremental y captura de cambios (Fase 7)

| Campo | Valor |
|---|---|
| Identificador (`id` del catálogo) | `change-data-capture` (sustituye la entrada `planned` `cdc`) |
| Título en español | Carga completa, carga incremental y captura de cambios |
| Término técnico en inglés | Full Load, Incremental Load & Change Data Capture (CDC) |
| Responsable técnico | Opus (dirección); implementación Sonnet; análisis Haiku |
| Revisores independientes | R1 Data Engineering · R2 Distributed Systems · R3 Frontend/Pedagogía/Rendimiento · R4 QA adversarial |
| Estado | aprobada para implementación (Incremento B) |
| Fecha | 2026-12-08 |

La numeración de las secciones 1–20 sigue [`simulation-development-standard.md`](../simulation-development-standard.md).
Las secciones D (dominio), K (contratos) e I (invariantes) son normativas para el motor y el oráculo: un cambio en
ellas lo decide Opus y se registra en la [bitácora](bitacora.md).

## 1. Objetivo pedagógico

Objetivos generales:

1. **Comparar** Full Load, carga incremental (por marca temporal y por secuencia) y CDC basado en log sobre el mismo
   origen y el mismo corte lógico, y **explicar** con evidencia del simulador por qué divergen.
2. **Predecir** el estado del destino ante fallos de entrega, reordenamiento, reintentos, límites transaccionales,
   retención del log y cambios de esquema, según la política del consumidor.
3. **Detectar** y **recuperar** divergencias mediante reconciliación por clave y nuevo snapshot.

Decisión profesional: elegir el mecanismo de adquisición de cambios y las políticas de aplicación, checkpoint y
reconciliación adecuadas a los requisitos de frescura, completitud (incluidas eliminaciones) y consistencia.
Relación con la asignatura: adquisición (mecanismos de extracción), gestión (replicación, idempotencia, recuperación) y
gobernanza (reconciliación, evidencia, responsabilidades, contratos de esquema).

## 2. Prerrequisitos

Batch vs. Streaming (tiempo de evento y de procesamiento), ETL vs. ELT (extracción y carga), Medallion (Bronze conserva
el origen; idempotencia por lote). Se citan como prerrequisitos en los capítulos 1, 10, 11 y 15, sin repetir su
contenido. Términos nuevos (glosario central, módulo `change-data-capture`): carga completa, carga incremental, marca de
agua (watermark), cursor, captura de datos de cambio, log de transacciones, posición del log (LSN), snapshot inicial,
evento de cambio, imagen anterior/posterior (before/after), tombstone, borrado lógico, offset del consumidor, checkpoint,
idempotencia, deduplicación, semántica de entrega, límite transaccional, retención del log, reconciliación, evolución de
esquema.

## D. Modelo de dominio

### D.1 Modelo de ejecución

Sin reloj de eventos discretos ni `Kernel`. El motor es un conjunto de **funciones puras** sobre un guion declarativo:

```
runScenario(script: SourceScript, pipeline: PipelineConfig) → Run
```

`Run.operations` es la secuencia inmutable de operaciones observables (paso lógico = 1 operación). La interfaz recorre
las operaciones con `createStepPlayback`; `stateAt(run, position)` devuelve el estado tras aplicar `position`
operaciones y debe ser igual a reproducir desde el inicio (I11). El tiempo es un **reloj virtual entero en ms**
(`at`), nunca el reloj real; la velocidad de reproducción no lo afecta (I12).

### D.2 Origen operacional

- Tabla única `ventas` con clave de negocio `txn` y columnas `cliente` (string), `importe` (entero COP),
  `updated_at` (ms virtual, truncado a la **resolución** declarada del origen, 1 ms por defecto), `row_version`
  (entero que el motor incrementa en cada modificación) y, solo en variantes de borrado lógico, `deleted` (booleano).
- Estado inicial (guion base, todas las filas confirmadas antes del inicio del log): T001/C01/100000,
  T002/C02/50000, T003/C01/75000, T007/C03/55000 → 4 filas, 280000 COP.
- **Transacción de origen** `SourceTx`: `txId`, lista ordenada de sentencias (`insert`, `update`, `delete`) con su
  instante `at`, desenlace `commit` o `rollback` y su instante `endAt`. El valor de `updated_at` lo fija la sentencia
  (tiempo de modificación), no el commit. Un incidente puede hacer que la aplicación **no** actualice `updated_at`.
- Varias transacciones pueden estar abiertas a la vez; sus sentencias se intercalan por `at` (empate: orden del guion).
- El **estado confirmado** solo cambia en el COMMIT (visibilidad de lectura confirmada, *read committed*). Un ROLLBACK
  no altera el estado confirmado (I2).

Secuencia base obligatoria (commits lógicos):

| Commit | Sentencias | Total confirmado |
|---|---|---:|
| C101 | INSERT T008 = 20000 (C04) | 300000 |
| C102 | UPDATE T002 50000 → 65000 | 315000 |
| C103 | DELETE T003 | 240000 |
| C104 | UPDATE T001 100000 → 110000; INSERT T009 = 40000 (C02) — **una** transacción | 290000 |

Variante de transacción abortada: `A201` (UPDATE T007 55000 → 99000; ROLLBACK) intercalada entre C102 y C103.
Instantes del guion base: C101 en 10 000 ms, C102 en 20 000, A201 en 25 000, C103 en 30 000, C104 en 40 000 (sentencias
a +0 y +1 000 ms dentro de C104; COMMIT a +2 000).

### D.3 Log de transacciones (convención del motor simulado)

- Cada sentencia y cada fin de transacción producen un `LogRecord` con **posición** `lsn` entera, **sintética y
  consecutiva** (1, 2, 3…), asignada en orden de escritura en el log. Convención declarada: en motores reales la
  posición es opaca (p. ej. un LSN de PostgreSQL es un desplazamiento en bytes del WAL) y no se puede restar para
  contar eventos.
- Tipos: `BEGIN`, `INSERT`, `UPDATE`, `DELETE`, `COMMIT`, `ROLLBACK`. Cada registro de datos lleva `txId`,
  `key`, `before` (fila completa, o `null` en INSERT) y `after` (fila completa, o `null` en DELETE), `seqInTx` y `at`.
- Convención declarada: este log registra imagen anterior completa (equivalente a `REPLICA IDENTITY FULL`); se
  declara que otros motores o configuraciones solo entregan la clave en `before` (capacidad `beforeImage: 'full' |
  'key-only'` en la configuración del conector; el modo `key-only` se usa en el capítulo 8).
- Las sentencias de transacciones abortadas **sí** aparecen en el log, seguidas de `ROLLBACK` (modelo declarado). El
  conector correcto no las emite (I2).
- Base: C101 = 1 BEGIN, 2 INSERT, 3 COMMIT; C102 = 4–6; A201 (si aplica) intercala sus registros; C103; C104 =
  BEGIN, UPDATE, INSERT, COMMIT.
- **Retención**: el log conserva las posiciones `≥ retainedFrom`; `retainedFrom` avanza según la política (`keepLast`
  posiciones o `keepMs`). El historial original de la simulación es inmutable: la retención cambia lo **disponible
  para leer**, no lo que ocurrió (I14).

### D.4 Estrategias (todas observan el mismo guion y el mismo corte lógico)

**Corte lógico** `cut`: posición del log (o instante equivalente) hasta la que se evalúa la convergencia. Por defecto,
la última posición del guion.

1. **Full Load** — snapshot consistente del estado confirmado al corte (`asOf`). Escritura en destino:
   - `atomic-replace` (correcta): se construye una tabla temporal y se publica en un solo paso;
   - `append` (incorrecta): añade el snapshot a lo ya cargado → claves duplicadas;
   - `truncate-insert` no atómica: con el incidente de fallo a mitad de carga, el destino queda publicado parcial.
2. **Incremental por cursor** — consulta equivalente a `SELECT * FROM ventas WHERE <cursor> > :watermark`.
   - `cursorKind`: `timestamp` (`updated_at`), `sequence` (`row_version` global monotónica asignada al escribir), o
     `composite` (`(updated_at, txn)` con comparación lexicográfica).
   - `comparison`: `strict` (`>`) o `inclusive` (`>=`, solapamiento: vuelve a leer las filas del límite).
   - `watermarkFrom`: `max-seen` (máximo cursor leído) o `extraction-time` (instante de la consulta).
   - `lookbackMs`: ventana de solapamiento hacia atrás (0 por defecto).
   - `writeMode`: `upsert` o `append`.
   - `deleteHandling`: `none` (las eliminaciones físicas son invisibles para el polling), `soft-delete` (la aplicación
     marca `deleted = true` y actualiza `updated_at`; el destino retira la clave) o `tombstone-table` (el origen
     registra la clave eliminada en una tabla auxiliar consultada con el mismo cursor).
   - `schedule`: instantes de extracción (por defecto, uno tras cada commit del guion base y uno final).
   - **Resultado base exigido** (upsert, `none`, cursor correcto): el destino conserva T003 → 6 filas, 365000 COP,
     divergencia 75000 COP (I17). Debe salir del motor, no de un texto.
   - Casos que el motor debe producir: empate de marca temporal con el cursor (`strict` + resolución gruesa pierde la
     fila; `inclusive` la relee y el upsert la absorbe); transacción larga cuya modificación tiene `updated_at` anterior
     al watermark cuando por fin confirma (se pierde con `max-seen` sin `lookback`); `updated_at` no actualizado por la
     aplicación (incidente 4: la modificación no se extrae nunca).
3. **Captura mediante triggers** (capítulo 5) — un trigger en la misma transacción escribe en `ventas_changes`
   (`change_seq`, `op`, `key`, `before`, `after`, `txId`). Como pertenece a la transacción: el ROLLBACK la descarta y
   los DELETE se capturan. Se consulta por `change_seq`. Coste declarado: escritura adicional en el origen.
4. **CDC basado en log** — el conector lee el log desde su **checkpoint de extracción** (`lsn`).
   - `emitMode`: `commit-only` (correcto: agrupa por transacción y emite al leer el COMMIT; descarta al leer el
     ROLLBACK) o `as-read` (incorrecto: emite cada sentencia al leerla, incluidas las de transacciones que después
     abortan → incidente 8).
   - Cada evento emitido se entrega a una **cola** con offsets consecutivos propios (`offset` ≠ `lsn`).
   - Snapshot inicial y transición al log: §D.6.

### D.5 Evento de cambio (contrato `ChangeEvent`)

| Campo | Tipo | Significado |
|---|---|---|
| `eventId` | string | Identificador sintético asignado por el conector en cada emisión (`ev-<n>`). Una re-captura del mismo registro del log produce **otro** `eventId`. |
| `sourceId` | string | Origen (`ventas-db`) |
| `table` | string | `ventas` |
| `businessKey` | string | Valor de `txn` |
| `transactionId` | string \| null | `txId` de origen; `null` para lecturas de snapshot |
| `operation` | `'c' \| 'u' \| 'd' \| 'r'` | create, update, delete, read (snapshot). Convención inspirada en el sobre de Debezium; no es su formato completo |
| `before` / `after` | fila \| `null` | Según `beforeImage` y la operación |
| `logPosition` | number \| null | `lsn` del registro de datos; `null` en lecturas de snapshot (llevan `snapshotLsn`) |
| `snapshotLsn` | number \| null | Corte del snapshot para eventos `r` |
| `transactionSequence` | number | Orden de la sentencia dentro de su transacción (1…n) |
| `transactionSize` | number \| null | Número de eventos de datos de la transacción (conocido al COMMIT en `commit-only`; `null` en `as-read`) |
| `commitTime` | number \| null | Instante del COMMIT (`null` si se emitió antes de conocerlo) |
| `modifiedAt` | number | Instante de la sentencia |
| `capturedAt` | number | Instante en que el conector lo emitió |
| `schemaVersion` | number | Versión del esquema del productor |
| `status` | ver abajo | Estado de entrega/aplicación en el consumidor |

Estados de un evento en el consumidor: `pending` (en la cola), `delivered`, `applied`, `skipped-duplicate`,
`skipped-stale` (versión obsoleta), `buffered` (espera el resto de su transacción), `rejected` (esquema
incompatible u otra causa con motivo), `uncommitted` (emitido en `as-read` de una transacción que abortó).

Distinción de identidades: `eventId` (identidad de la emisión), `(logPosition, transactionSequence)` (identidad
lógica del cambio), `transactionId` (identidad de la transacción), `businessKey` (identidad del registro).
Tiempos: `modifiedAt` (tiempo de modificación), `commitTime` (confirmación), `capturedAt` (captura), `appliedAt`
(aplicación, en el destino). El «tiempo del evento» de negocio (fecha de la venta) no se modela y se declara.

### D.6 Snapshot inicial y transición al log

Variantes:

- `consistent-cut` (correcta): el snapshot lee el estado confirmado **a la posición** `L` (lectura consistente tipo
  MVCC), emite eventos `r` y el conector continúa leyendo el log desde `L + 1`. Sin huecos ni duplicados efectivos.
- `fuzzy-from-start`: lee las filas una a una mientras otras transacciones confirman (cada fila se lee en su instante
  de lectura); el streaming arranca desde la posición registrada al **inicio**. Habrá solapamiento: el consumidor recibe
  cambios ya incluidos en filas leídas. Con aplicación versionada (§D.7) converge; con `append` o sin versión, duplica o
  retrocede valores.
- `fuzzy-from-end`: igual, pero el streaming arranca desde la posición del **final** del snapshot: un cambio confirmado
  durante la lectura sobre una fila **ya leída** se pierde (hueco).
- Interrupción del snapshot (incidente 1): `restart` (vuelve a empezar con un corte nuevo) o `resume-without-cut`
  (incorrecta: continúa con filas leídas en otro corte sin registrarlo).

Escenarios del capítulo 7: actualización de una fila ya leída, eliminación durante la lectura, inserción durante el
snapshot, reanudación tras interrupción. Se declara que los conectores reales usan protocolos distintos (bloqueos,
snapshot exportado, snapshot incremental con marcas de agua tipo DBLog) y que el simulador no reproduce ninguno.

### D.7 Consumidor y destino

- **Destino**: tabla `ventas_replica` (filas vigentes) + metadatos por clave `{ lastPosition, deletedAt? }` cuando la
  política los mantiene + **checkpoint persistido** (`{ offset, lsn }`) + log de efectos (cada escritura confirmada en
  el destino con su causa). El destino tiene su propio commit.
- `applyPolicy`:
  - `versioned-upsert` (correcta): aplica un evento solo si su `(logPosition, transactionSequence)` es mayor que la
    última aplicada para esa clave; un DELETE deja un **tombstone** de metadatos (posición) para que un evento antiguo no
    resucite la clave. Idempotente y resistente al desorden **por clave** (I4, I10).
  - `blind-upsert`: escribe `after` (o borra) en orden de llegada, sin comparar versiones. Idempotente frente a la
    reentrega exacta inmediata, pero no frente al desorden.
  - `append`: inserta cada evento como una fila nueva (no idempotente: duplica efectos).
- `dedupPolicy`: `none`, `event-id` (descarta `eventId` ya vistos: falla con re-captura) o `position` (descarta
  `(logPosition, transactionSequence)` ya aplicados).
- `txBoundary`: `atomic` (acumula los eventos de una transacción hasta tener `transactionSize` y los aplica en **un**
  commit del destino; I9) o `per-event` (cada evento en su propio commit: estados intermedios visibles).
- `checkpointPolicy`: `after-commit` (persiste el checkpoint después del commit del destino; con un fallo entre ambos
  hay reentrega, que `versioned-upsert` absorbe), `same-transaction` (checkpoint y datos en el mismo commit del destino)
  o `before-commit` (incorrecta: checkpoint prematuro; un fallo antes de persistir pierde eventos, I5).
- `capacity`: eventos que el consumidor procesa por ciclo (laboratorio y capítulo 14).
- Orden: la cola del simulador conserva el orden de emisión salvo incidentes de **reordenamiento** (que el motor
  aplica de forma determinista). El simulador modela una sola partición; el orden por clave se garantiza solo por la
  política de aplicación, no por el transporte. Se declara: en sistemas con varias particiones el orden se garantiza,
  como mucho, por partición.
- Semánticas: la entrega es *al menos una vez* (reentrega tras fallo); el efecto **exactamente una vez** solo se
  obtiene con aplicación idempotente o checkpoint en la misma transacción. Un offset confirmado por sí solo no lo
  garantiza.

### D.8 Retención y recuperación

- El consumidor/conector puede desconectarse (incidente 15) durante un intervalo; el retraso crece.
- Si `restartLsn < retainedFrom` (A2; la posición necesaria ya no existe), el conector pasa a
  `recovery-required` y **se detiene** con evidencia (posición necesaria, primera disponible). Nunca continúa
  silenciosamente (I6).
- Recuperación: nuevo snapshot consistente + reanudación desde su corte + reconciliación.
- Distinción: retraso recuperable (la posición necesaria sigue retenida) frente a pérdida de la ventana de recuperación.

### D.9 Evolución de esquemas

Cambios del productor en una posición del log (con `schemaVersion` + 1): añadir columna opcional (`canal`), añadir
columna obligatoria (`canal` NOT NULL sin valor por defecto), cambio de tipo (`importe` pasa a string decimal
`"110000.00"`), renombramiento (`cliente` → `customer_id`) y eliminación de columna (`cliente`).
Consumidores: `tolerant` (ignora columnas desconocidas, admite opcionales ausentes, aplica reglas declaradas de
conversión) y `strict` (rechaza eventos con un esquema que no conoce y **bloquea** la replicación con los eventos
pendientes conservados) y `naive-positional` (incorrecto: interpreta por nombre antiguo y deja `cliente` nulo o
interpreta mal el tipo, produciendo **valores diferentes** detectables por reconciliación). Los eventos originales se
conservan siempre. No se construye un Schema Registry.

### D.10 Reconciliación

Comparación por clave entre el **estado esperado** (oráculo, §D.11) y el destino al corte:
`match`, `missing` (en origen, falta en destino), `extra` (en destino, no en origen), `different` (valores o versión
distintos), y `pending` (la clave tiene eventos confirmados no aplicados todavía dentro del corte). Aparte, `not-evaluable` **no es una categoría por clave**: es el **veredicto global** de la reconciliación completa (`Reconciliation.verdict`, `reconcile.ts:23`; destino bloqueado o en `recovery-required`, o agregado en COP no calculable: no se emite veredicto, `rows = []`, `counts = null`); las categorías por clave (`ReconStatus`, `reconcile.ts:43-50`) son solo `match`, `missing`, `extra`, `different`, `duplicate` y `pending`. La capa de gobernanza (L5) lo muestra como una categoría más. Agregados: filas, suma de importe y diferencia
monetaria. La reconciliación se calcula con el oráculo, nunca con el estado de origen del propio motor.

### D.11 Oráculo independiente (`domain/reference.ts`)

Reconstruye el estado esperado aplicando **solo las transacciones confirmadas** del `SourceScript` hasta el corte, por
orden de `endAt` (y orden del guion como desempate), con un algoritmo distinto del motor: no usa el log, ni el conector,
ni el checkpoint, ni las funciones de aplicación del consumidor. Recibe un tipo de entrada propio estructuralmente
compatible con `SourceScript`. Lo implementa un agente distinto del que implementa el motor. Compara claves, valores,
`row_version`, número de filas, suma, límites transaccionales (para cada transacción confirmada al corte, el destino
contiene todos sus efectos o ninguno, cuando `txBoundary = atomic`) y faltantes/excedentes.

### D.12 Incidentes (efecto real en el motor)

| # | Incidente | Parámetro del motor | Efecto esperado |
|---|---|---|---|
| 1 | Snapshot interrumpido | `snapshot.interruptAfterRows` + `onInterrupt` | `restart` converge (el nuevo corte reemplaza: las claves del intento anterior ausentes del corte nuevo se eliminan del destino, R4-01); `resume-without-cut` puede divergir |
| 2 | Cambio concurrente durante snapshot | transacciones con `at` dentro del snapshot | Según variante D.6 |
| 3 | Timestamp idéntico al cursor | `sourceResolutionMs` + dos commits con el mismo `updated_at` truncado | `strict` pierde la segunda fila |
| 4 | Timestamp de actualización incorrecto | `appSkipsUpdatedAt: txId[]` | El polling no extrae la modificación |
| 5 | Eliminación física no capturada | `deleteHandling = none` | T003 permanece (I17) |
| 6 | Evento duplicado | `duplicate: { offset }` en la cola | `versioned-upsert`/`position` lo descartan; `append` duplica |
| 7 | Evento fuera de orden | `reorder: { offsets }` | `versioned-upsert` descarta el obsoleto; `blind-upsert` retrocede el valor |
| 8 | Evento de transacción abortada | `emitMode = as-read` + A201 | El destino aplica 99000 en T007 |
| 9 | Fallo antes de persistir | `crash: { at: 'before-target-commit' }` | Reentrega; sin pérdida con `after-commit` |
| 10 | Fallo tras persistir y antes del checkpoint | `crash: { at: 'after-target-commit' }` | Reentrega; `append` duplica efectos, `versioned-upsert` no |
| 11 | Checkpoint prematuro | `checkpointPolicy = before-commit` + crash | Pérdida de eventos (faltante detectado por reconciliación) |
| 12 | Fallo en transacción de varias operaciones | crash entre los dos eventos de C104 | `per-event` deja estado parcial visible; `atomic` no |
| 13 | Cambio de esquema compatible | columna opcional | `tolerant` y `strict` según D.9 |
| 14 | Cambio de esquema incompatible | renombramiento o tipo | `strict` bloquea; `naive-name` (lee por el nombre antiguo) produce valores diferentes |
| 15 | Consumidor desconectado | `disconnect: { from, to }` | Retraso creciente; recuperable o no según retención |
| 16 | Posición eliminada por retención | `retention` + desconexión | `recovery-required`; nuevo snapshot |
| 17 | Conflicto entre versiones | eliminación y reinserción de la misma clave + evento antiguo tardío | tombstone evita la resurrección |
| 18 | Divergencia manual en el destino | `manualTargetEdit: { key, importe }` | Reconciliación: `different`; recuperación por snapshot |
| 19 | Reinicio del conector con re-captura (A7) | `connector.restart: { at, rewindTransactions }` + `dedupPolicy = event-id` + `append` | `event-id` no reconoce la re-captura (`eventId` nuevos) y duplica efectos; `dedupPolicy = position` con `versioned-upsert` converge |
| 20 | Fallo a mitad de una carga completa (A7) | `full-load` + `truncate-insert` + `failAfterRows` | El destino queda parcial (2 de 5 filas); `retryOnFail` o `atomic-replace` lo corrigen |

Cada incidente declara precondiciones, impacto, evidencia (operaciones y métricas) y recuperación en
`docs/change-data-capture/incidentes.md`. La **tabla resumen** de ese documento (entre los marcadores `generado:incidentes`) se genera desde el catálogo `domain/incidents.ts` ejecutando el motor y `tests/cdc-incidents-docs.test.ts` la compara con el archivo; el detalle por incidente y las notas son narrativa manual.

### D.13 Métricas

Cada métrica: `{ id, value: number | null, unit, scope, reason? }`. `null` exige `reason`. Unidades distintas para:
eventos (`events`), claves vigentes (`keys`), efectos persistidos (`effects`), posición (`lsn`), distancia lógica entre
posiciones (`positions`, válida solo por la convención consecutiva declarada), tiempo (`ms`), dinero (`COP`), filas
(`rows`), transacciones (`transactions`) y checkpoints (`checkpoints`).
Lista mínima: registros disponibles en origen, registros transferidos, filas insertadas/actualizadas/eliminadas en
destino, eventos capturados/entregados/aplicados/duplicados descartados/pendientes (contados, nunca restando
posiciones), transacciones confirmadas/abortadas, checkpoints persistidos, retraso (ms entre `commitTime` del último
cambio confirmado y su `appliedAt`; `null` si no se aplicó), distancia de posiciones, volumen transferido (filas
leídas por la estrategia), divergencias, faltantes, excedentes, diferentes, diferencia monetaria.

### D.14 Laboratorio

Parámetros (solicitado → aceptado → efectivo, con motivo de cada ajuste): registros iniciales (1–10 000), número de
operaciones (0–10 000), proporción insert/update/delete (suma 100 %), tamaño de transacción (1–10), frecuencia de
extracción (ms), frecuencia de cambios (ms), resolución temporal (1–60 000 ms), % duplicados, % desorden, retención
(posiciones), capacidad del consumidor, política de checkpoint, política de escritura, deduplicación, compatibilidad de
esquema, semilla. Generador con `createRng` de `src/shared/random`. Hipótesis del docente registrada antes de
ejecutar (sin evaluación automática con IA). Combinaciones incompatibles se rechazan con motivo (p. ej. eliminación
> 0 % sin filas iniciales).

## K. Contratos (resumen normativo)

```ts
// domain/script.ts — formato de entrada compartido por motor y oráculo (el oráculo declara su propio tipo compatible)
interface Row { txn: string; cliente: string; importe: number }
type Statement =
  | { kind: 'insert'; at: number; row: Row }
  | { kind: 'update'; at: number; key: string; set: Partial<Omit<Row, 'txn'>>; touchUpdatedAt?: boolean /* por defecto true */ }
  | { kind: 'delete'; at: number; key: string };
interface SourceTx { txId: string; statements: readonly Statement[]; outcome: 'commit' | 'rollback'; endAt: number }
interface SourceScript { id: string; initial: readonly Row[]; initialAt: number; transactions: readonly SourceTx[]; resolutionMs: number }
```

El oráculo recibe `(script, cut: { at: number })` y devuelve `Map<txn, { cliente, importe, rowVersion }>` más
agregados. `row_version`: 1 al insertar, +1 por cada UPDATE confirmado; tras DELETE y reinserción vuelve a 1.

## I. Invariantes (cada una con prueba automática)

1. El snapshot consistente coincide con el estado confirmado del origen en su corte.
2. Las transacciones abortadas no alteran el estado confirmado del origen ni el destino con `commit-only`.
3. CDC correcto (`consistent-cut`, `commit-only`, `versioned-upsert`, `after-commit`) converge al oráculo cuando se
   aplican todos los cambios confirmados disponibles.
4. Un evento duplicado no altera el resultado bajo `versioned-upsert` o `dedupPolicy = position`.
5. Un checkpoint persistido nunca acredita una posición cuyo efecto no esté confirmado en el destino, salvo bajo
   `before-commit`, donde el motor lo marca como checkpoint prematuro con evidencia.
6. El conector no avanza sobre un hueco irrecuperable: `recovery-required` y sin eventos posteriores aplicados.
7. Una eliminación confirmada y aplicada retira la clave del estado vigente del destino.
8. Una actualización no crea una clave adicional (número de claves del destino por clave ≤ 1 salvo `append`).
9. Con `txBoundary = atomic` ningún estado observable del destino contiene parte de una transacción.
10. Bajo `versioned-upsert` un evento con posición menor que la última aplicada para su clave no sobrescribe.
11. `stateAt(run, k)` = reproducir `k` operaciones desde el inicio, para todo `k`.
12. La velocidad de reproducción no modifica resultados (la reproducción no participa en el cálculo).
13. La misma semilla y configuración reproducen el mismo `Run` (igualdad estructural).
14. El guion, el log original y los eventos emitidos permanecen inmutables (congelados; la retención solo mueve
    `retainedFrom`).
15. Ninguna métrica no disponible se convierte en 0: `value === null` ⇔ `reason` presente.
16. Full Load correcto y CDC correcto producen el mismo estado del destino en el mismo corte (y coinciden con el oráculo).
17. El incremental sin detección de eliminaciones, en el guion base, produce 6 filas, 365000 COP y divergencia de
    75000 COP con T003 como `extra`.
18. Conservación de eventos: capturados = aplicados + descartados (con motivo) + pendientes + rechazados + en búfer.
19. Posiciones: `lsn` estrictamente creciente en el log; offsets de la cola estrictamente crecientes.

Pruebas exigidas: unitarias, integración por escenario, propiedades (secuencias aleatorias con semilla de
transacciones, duplicados, reordenamientos, fallos y retención), diferenciales (motor vs. oráculo; Full Load vs. CDC),
adversariales (configuraciones hostiles) y mutación focalizada (romper deliberadamente `versioned-upsert`,
`commit-only` o la detección de huecos debe hacer fallar al menos una prueba).

## 3, 9–20. Experiencia, capítulos y aceptación

Capítulos (16), vistas, preguntas, accesibilidad y aceptación según el encargo de la Fase 7 (§18–§28 del encargo) y el
estándar. El guion detallado por capítulo y el contrato de capítulo se fijan en el Incremento C a partir del patrón de
Medallion (`content/chapters/chNN.ts` con `conclusion`, `limitations`, `prerequisite`, `evidence`/`reveals`).
La guía docente, el banco de preguntas y los capítulos de `docs/change-data-capture/`, y la **tabla resumen** de `incidentes.md`, se **generan**
desde el código y una prueba exige que coincidan (lección DOC-10); la narrativa de los incidentes es manual.

## Limitaciones declaradas (iniciales)

Una sola tabla y una sola partición; posiciones consecutivas sintéticas; sin protocolo de ningún producto (PostgreSQL,
Debezium, Kafka, SQL Server); sin tiempo de evento de negocio; sin Schema Registry; sin varios consumidores
concurrentes; lectura confirmada (*read committed*) simplificada; los listados SQL usan dialecto PostgreSQL declarado y
el JSON de eventos es ilustrativo.

## Apéndice A · Decisiones de Opus tras la revisión de viabilidad (normativo; prevalece sobre las secciones anteriores)

Revisión de viabilidad: Sonnet, solo lectura (2026-12-08). Se aceptan las observaciones 1–16 con estas decisiones.

**A1. Versión de aplicación (obs. 1, 2).** Toda modificación confirmada tiene `version = [commitLsn, seqInTx]`
(comparación lexicográfica), donde `commitLsn` es la posición del registro COMMIT de su transacción. Las filas del
estado inicial tienen `[0, 0]`. Un evento `r` de snapshot lleva la versión del **último cambio confirmado de esa fila
en el instante de lectura** (en `consistent-cut`, el último con `commitLsn ≤ L`; en las variantes fuzzy, el último
confirmado antes del instante en que se leyó la fila). `versioned-upsert`, `dedupPolicy = position` e I10 usan
`version`; `logPosition` (LSN de la sentencia) queda solo como dato mostrado. Los eventos `commit-only` salen en orden
de `commitLsn` (equivalente al *reorder buffer* de un decodificador lógico).

**A2. Dos checkpoints (obs. 2, 15).** `connectorCheckpoint = { restartLsn, confirmedCommitLsn }`: `confirmedCommitLsn`
es el `commitLsn` de la última transacción cuyos efectos el consumidor confirmó; `restartLsn` es el menor `beginLsn` entre las transacciones cuyo BEGIN el conector ya leyó y que cumplen (a) o (b): (a) están **abiertas**, es decir, su desenlace (COMMIT o ROLLBACK) aún no se leyó, sea cual sea ese desenlace; (b) están confirmadas en origen con `commitLsn > confirmedCommitLsn` (aún no confirmadas por el consumidor). Si no hay ninguna, es la posición siguiente al último registro leído. Una transacción abortada deja de anclar cuando se lee su ROLLBACK; las ya confirmadas por el consumidor tampoco anclan (regla exacta del código, `domain/logCdc.ts`). Los registros de transacciones abortadas cuyo ROLLBACK ya se leyó no anclan la reanudación (revisión R2-01/R2-03; la
redacción anterior, `confirmedCommitLsn + 1`, provocaba falsos `recovery-required` y un ciclo de re-snapshot sin fin).
Guarda de progreso: si un re-snapshot no hace avanzar la posición requerida (o tras 50 ciclos), el conector emite un
`connector.recovery-required` final (`detail.final = true`, sin estado `failed` adicional) con motivo explícito y la ejecución acaba (R4-02). Como en un conector real, una transacción abierta ancla sea cual sea su desenlace final. Análogo a
`restart_lsn` / `confirmed_flush_lsn`, sin afirmar su protocolo. `consumerCheckpoint = { offset, commitLsn }` (offset
de la cola y su `commitLsn`). La comprobación de retención (D.8) usa `restartLsn ≥ retainedFrom`; si no, `recovery-required`.

**A3. Columnas del origen (obs. 3).** `row_version` es **por fila** (1 al insertar, +1 por UPDATE confirmado, 1 tras
reinsertar). El cursor `sequence` usa una columna nueva `change_seq`, **global**, asignada en cada sentencia (no en el
commit): por eso también pierde transacciones largas que confirman tarde, igual que `updated_at`. El cursor
`composite (updated_at, txn)` solo da paginación determinista entre empates; **no** cierra la pérdida de filas que
confirman tarde con marca anterior al watermark. Se dice así en la interfaz.

**A4. Validación del guion (obs. 4).** `validateScript` rechaza con motivo: dos transacciones abiertas a la vez que
escriben la misma clave; dos transacciones con el mismo `endAt`; sentencias fuera de `[beginAt, endAt)`; claves
inexistentes en UPDATE/DELETE o duplicadas en INSERT (según el estado confirmado **y** lo escrito por la propia
transacción). Empates de `at` entre sentencias de transacciones distintas: orden del guion. BEGIN tiene el `at` de su
primera sentencia. Instantes del guion base (ms): C101 sentencia 10 000, COMMIT 10 500; C102 20 000 / 20 500; A201
25 000 / ROLLBACK 25 500; C103 30 000 / 30 500; C104 40 000 y 41 000 / COMMIT 42 000. `initialAt = 0`; las filas
iniciales tienen `updated_at` 1 000, 2 000, 3 000 y 7 000. Extracciones incrementales del guion base: 500 (carga
inicial con `watermark = null`, lee todo) y `endAt + 500` tras cada transacción confirmada.

**A5. Corte (obs. 5).** `cut = { at }` (instante virtual). Pertenecen al corte las transacciones con `endAt ≤ at`
(confirmadas o abortadas). El motor traduce el corte a la última posición del log con `at ≤ cut.at`. El oráculo no usa
el log: filtra por `endAt`. Corte por defecto: `endAt` de la última transacción del guion.

**A6. Eventos inmutables (obs. 6).** `ChangeEvent` no lleva `status`. El `ConsumerLog` (derivado de las operaciones)
registra cada **entrega** `{ offset, eventId, delivery, outcome, reason }` con transiciones
`pending → delivered → (buffered →) applied | skipped-duplicate | skipped-stale | rejected`. `uncommitted` es una marca
del evento emitido en `as-read` cuyo `txId` terminó en ROLLBACK (calculada, no mutada).

**A7. Matriz de configuración (obs. 8, 14).** `validateConfig` → `ok | normalized(motivo) | rejected(motivo)`:
- `txBoundary = atomic` con `emitMode = as-read` → `rejected` («sin tamaño de transacción no se puede aplicar
  atómicamente»).
- Dos mecanismos de repetición distintos: **reentrega de la cola** (mismo `eventId`; incidente 6) y **reinicio del
  conector** desde un `connectorCheckpoint` anterior, que re-captura con **nuevos** `eventId` (incidente 19, nuevo).
  `dedup = event-id` falla con el 19; `position` y `versioned-upsert` no. El conjunto de identificadores vistos se
  persiste en el mismo commit del destino.
- Full Load `atomic-replace` reinicia los metadatos por clave a las versiones del snapshot y borra los marcadores; es
  correcto porque el streaming continúa en `L + 1`. Con `append` o `truncate-insert` fallido, los metadatos se marcan
  `inconsistent` y la reconciliación lo muestra.
- `blind-upsert` + borrado + evento tardío: la clave resucita (efecto buscado, declarado).
- `strict` bloqueado: el checkpoint no avanza; combinado con retención puede llevar a `recovery-required`.
- Con `txBoundary = atomic`, el checkpoint avanza por transacción completa; los eventos `buffered` no lo avanzan.
- Incidente 20 (nuevo): **fallo a mitad de un Full Load** (`fullLoad.failAfterRows`), separado del incidente 1.

**A8. Destino con `append` (obs. 9).** El destino es un multiconjunto; la reconciliación añade la categoría
`duplicate` (clave presente más de una vez).

**A9. Invariantes reformuladas (obs. 10)** (sustituyen a las de la sección I):
- I2a: una transacción abortada no altera el estado confirmado del origen. I2b: con `commit-only`, no produce eventos ni
  efectos en el destino.
- I3 (precondiciones): esquema compatible, sin pérdida de retención, y todos los eventos de transacciones con
  `endAt ≤ cut.at` entregados y procesados.
- I7: una eliminación confirmada y aplicada retira la clave, salvo reinserción posterior confirmada.
- I8: bajo `versioned-upsert` o `blind-upsert`, el destino tiene como máximo una fila por clave.
- I9: con `txBoundary = atomic`, cada commit del destino (log de efectos) contiene exactamente la unión de transacciones
  de origen completas.
- I10: bajo `versioned-upsert`, un evento con `version ≤` la última aplicada para su clave no modifica el destino.
- I11: `stateAt(run, k)` (con keyframes) es igual a proyectar `k` deltas desde el estado inicial.
- I12: `stateAt` es función pura de `(run, k)`; distintas velocidades del `PlaybackController` dan el mismo estado en la
  misma posición.
- I13: el `Run` es serializable a JSON (sin `Map` ni `Date`, orden estable) e igual para la misma semilla y configuración.
- I14: guion, log y eventos emitidos están congelados; la retención es una función `retainedFromAt(t)`, no una mutación.
- I18: entregas = aplicadas + descartadas (duplicado u obsoleto) + rechazadas + reemplazadas (`superseded`, R2-09) +
  en búfer + pendientes; capturados ≤
  entregas (los duplicados y reentregas son entregas adicionales con motivo).

**A10. Rendimiento (obs. 11).** Las operaciones son **deltas tipados**; el motor guarda un keyframe cada 256
operaciones. Reconciliación y métricas se calculan bajo demanda para la posición seleccionada (con acumuladores en
keyframes). `Object.freeze` profundo de guion, log y eventos (baratos); los estados de destino se comparten
estructuralmente. Sin Web Workers; la ejecución es síncrona y completa antes de crear el controlador. Si una medición
lo exige, se decidirá con evidencia.

**A11. Precisión técnica (obs. 12, 13).**
- «Tombstone» se reserva para el mensaje de valor nulo de un log compactado y para `tombstone-table`; los metadatos del
  destino se llaman **marcador de borrado** (`deleteMarker`).
- `as-read` se presenta como antipatrón de un lector que emite sin esperar al commit; se declara que los decodificadores
  lógicos de PostgreSQL entregan solo transacciones confirmadas (salvo modos de streaming de transacciones en curso).
- BEGIN es una simplificación (el WAL de PostgreSQL no tiene un registro BEGIN propio; lo emite el plugin de salida).
- `beforeImage` por defecto `full` en el simulador, declarando que la identidad de réplica por defecto de PostgreSQL
  entrega solo la clave; el capítulo 8 compara ambas.
- Semánticas: `before-commit` ≈ como máximo una vez; `after-commit` ≈ al menos una vez; `versioned-upsert` o
  `same-transaction` ≈ efecto **efectivamente una vez** (no «exactamente una vez»).
- `consistent-cut` se relaciona (sin afirmarlo idéntico) con un slot creado con snapshot exportado; las variantes fuzzy
  se rotulan como antipatrones didácticos.
- Esquemas: «columna obligatoria» = `NOT NULL DEFAULT 'web'` (eventos anteriores sin la columna);
  consumidores `tolerant`, `strict`, `naive-name` (lee por nombre antiguo: el renombramiento deja `cliente` nulo) y
  `naive-positional` (lee por posición: la eliminación de una columna desplaza valores). Se declara que la DDL no viaja
  como cambio de datos: el productor anuncia la nueva relación antes del primer evento con el esquema nuevo.

**A12. Identificador y datos (obs. 16).** `id = 'change-data-capture'` (coincide con el glosario); la entrada `planned`
`cdc` se sustituye y se actualizan las pruebas de catálogo. El caso de ETL vs. ELT usa otros importes (T002 = 45000,
T008 = 60000); el capítulo 1 lo advierte si cita ese módulo.

**A13. Posiciones del guion base.** Sin A201: C101 = 1–3, C102 = 4–6, C103 = 7–9, C104 = 10–13. Con A201: A201 = 7–9
(BEGIN, UPDATE, ROLLBACK), C103 = 10–12, C104 = 13–16. Las pruebas fijan ambas tablas.

## Apéndice B · Guion por capítulo, vistas e interfaz (normativo para los Incrementos C y D)

### B.1 Estructura del módulo (patrón Medallion)

`src/simulations/change-data-capture/`: `index.ts` (SimulationModule, `id = 'change-data-capture'`), `app/App.tsx`
(SimulationShell + ShellHeader + ShellControls), `state/store.ts` (zustand; `createStepPlayback` con unidad
«operación»; gancho `window.__dvl_cdc = { store, playback, modes }` solo con DEV o `VITE_DVL_BENCH=1`),
`state/scenario.ts` (ejecuta `runScenario` memoizado por variante; nunca en render), `content/chapters/chNN.ts`
(`ChapterModule = { chapter, questions, elementKeys, scenarios? }` con `objective`, `prerequisite?`, `variants`,
`stage`/`stages`, `notes`, `conclusion`, `limitations`), `content/questions.ts` (`evidence`/`reveals`,
`concealedKeys`), `content/teacherGuide.ts`, `content/glossary` (términos en el glosario central),
`components/` (Diagram principal, NarrativeCard, MetricsPanel, SidePanel con pestañas Explicación · Código ·
Evento · Historial, TeacherDrawer, `views/*`), `styles/cdc.css` (todo bajo `.cdc`, `@keyframes cdc-…`).
Clase raíz `cdc` registrada en `tests/extensibility.test.ts` (ARQ-F3-06). Docs generados por
`tests/cdc-docs.test.ts` (`UPDATE_CDC_DOCS=1`; prohibido con `CI`).

### B.2 Diagrama principal

Origen (tabla operacional + transacción activa) → Log de transacciones → Conector / Extractor → Cola (offsets) →
Consumidor → Destino (tabla réplica) + Checkpoint, con un indicador de divergencia (reconciliación contra el
oráculo en la posición actual). En Full Load e Incremental el tramo Log/Cola se rotula «no interviene» (la
estrategia lee la tabla). Animaciones derivadas de la operación activa (`Run.operations[k]`): la ficha viaja del
actor origen al destino; en UPDATE se resaltan las celdas cambiadas (antes → después); en DELETE la fila se retira
del estado vigente con una marca y el evento permanece en el log. Movimiento reducido: sin desplazamiento, con
resaltado y texto. Por encima de 150 elementos, representación agregada.

### B.3 Capítulos

| # | Título | Objetivo observable | Prerrequisito | Variantes (con justificación) | Vista inicial / pestañas |
|---:|---|---|---|---|---|
| 1 | Fundamentos | Comparar el destino de Full Load, Incremental y CDC al mismo corte y explicar la diferencia de 75000 COP | Batch vs. Streaming; ETL vs. ELT (otros importes) | Base (las tres estrategias) | Comparador de estrategias |
| 2 | Cambios operacionales | Identificar en el origen el efecto confirmado de INSERT, UPDATE, DELETE y de una transacción con dos sentencias | — | Base · Con A201 (abortada) | Diagrama (origen) · Transacciones |
| 3 | Full Load | Predecir el destino con reemplazo atómico, append de snapshot y fallo a mitad de carga | — | atomic-replace · append · truncate-insert + fallo (inc. 20) | Full Load |
| 4 | Incremental Load | Explicar qué filas lee una consulta con watermark y por qué se pierden o repiten | — | estricto · inclusivo · resolución gruesa (inc. 3) · `updated_at` no actualizado (inc. 4) · transacción larga · cursor compuesto | Incremental |
| 5 | Mecanismos de CDC | Comparar polling, triggers con tabla de cambios y lectura del log ante un DELETE y un ROLLBACK | 4 | polling · triggers · log | Mecanismos |
| 6 | Transaction Log | Relacionar posiciones, operaciones y transacciones; distinguir operación de transacción confirmada | 2 | Base · Con A201 · as-read (inc. 8) | Log Explorer · Diagrama |
| 7 | Snapshot inicial | Determinar si una transición snapshot→log deja huecos o duplicados efectivos | 6 | consistent-cut · fuzzy-from-start · fuzzy-from-end · interrupción restart · resume-without-cut (inc. 1, 2) | Snapshot Inspector |
| 8 | Eventos de cambio | Leer before/after, operación, identidades y versión de un evento | 6 | before completo · solo clave | Change Event Inspector |
| 9 | Eliminaciones | Comparar DELETE físico, borrado lógico y tombstone en polling y CDC | 4, 8 | none (inc. 5) · soft-delete · tombstone-table · CDC | Comparador (eliminaciones) |
| 10 | Ordenamiento | Predecir el destino con reentrega, desorden y versiones en conflicto | 8 | en orden · duplicado (inc. 6) · desorden con blind-upsert y con versioned-upsert (inc. 7) · borrado y reinserción + evento tardío (inc. 17) | Ordenamiento · Recovery Timeline |
| 11 | Checkpoints e idempotencia | Explicar por qué un offset confirmado no garantiza un efecto único | 10; Medallion (idempotencia por lote) | after-commit + fallo tras persistir (inc. 10) con append y con versioned-upsert · before-commit (inc. 11) · fallo antes de persistir (inc. 9) · reinicio del conector con dedup event-id y position (inc. 19) | Checkpoint Explorer · Recovery Timeline |
| 12 | Atomicidad | Detectar un estado intermedio inconsistente del destino | 6 | atomic · per-event · fallo entre sentencias de C104 (inc. 12) · same-transaction | Transaction Boundary Viewer |
| 13 | Evolución de esquemas | Predecir el efecto de cada cambio de esquema en consumidores tolerante, estricto e ingenuos | 8 | opcional (inc. 13) · obligatoria con default · tipo · renombramiento (inc. 14) · eliminación | Esquemas |
| 14 | Retención y recuperación | Distinguir retraso recuperable de pérdida de la ventana; ejecutar la recuperación | 11 | desconexión corta (inc. 15) · desconexión larga + retención (inc. 16) · recuperación con nuevo snapshot | Recovery Timeline · Checkpoint Explorer |
| 15 | Reconciliación y gobernanza | Clasificar divergencias por clave y asignar responsabilidad y acción | 1–14; Medallion (gobernanza) | incremental sin borrados · divergencia manual (inc. 18) · append duplicado · bloqueo por esquema (no evaluable) | Reconciliation Matrix |
| 16 | Laboratorio experimental | Formular una hipótesis, configurar y contrastarla con métricas y reconciliación | 1–15 | parámetros D.14 | Laboratorio |

Cada capítulo: `objective`, `prerequisite`, `variants` con nota de justificación (una variante que no cambie la
enseñanza se elimina), `notes` (guion docente), código asociado por operación (`codeRef`), métricas visibles
pertinentes, ≥ 2 preguntas (predecir u observar), `conclusion` derivada de métricas cuando cite cifras, y
`limitations` no vacía.

### B.4 Vistas especializadas (componentes de `components/views/`)

Comparador de estrategias, Full Load, Incremental (consulta con watermark antes/después, filas leídas, ventana),
Mecanismos, Log Explorer (posiciones, BEGIN/COMMIT/ROLLBACK, agrupación por transacción, retenido/eliminado),
Snapshot Inspector (filas leídas con instante, corte, transacciones concurrentes), Change Event Inspector (JSON
ilustrativo del evento, identidades, versión, campos ausentes según capacidades), Checkpoint Explorer (leído,
aplicado, confirmado, `restartLsn`, `confirmedCommitLsn`, offset), Transaction Boundary Viewer, Reconciliation Matrix
(match, missing, extra, different, duplicate, pending, not-evaluable, diferencia COP), Recovery Timeline (fallo,
reintento, reentrega, recuperación, confirmación), Esquemas y Laboratorio. Ninguna vista calcula dominio: leen el
`Run`, `stateAt`, `metricsAt` y `reconcileAt` (con el oráculo como esperado).

### B.5 Código sincronizado

`domain/code.ts`: listados por tipo (SQL PostgreSQL declarado, pseudocódigo del lector de log, JSON ilustrativo de
evento, pseudocódigo del consumidor y checkpoint, SQL de reconciliación). Cada línea con identificador; la línea
activa es `CODE_REFS[op.codeRef]`. Cabecera obligatoria: «Ilustrativo; no es una configuración ejecutable de
PostgreSQL ni de Debezium». Prueba: todo `codeRef` emitido por el motor existe en algún listado.

### B.6 Evaluación

Contrato `evidence`/`reveals` por pregunta; claves de elementos registradas (`elementKeys`). Se ocultan bajo
candado: veredictos de reconciliación del escenario evaluado, rótulos de variante que nombran la respuesta
(«incorrecta», «antipatrón»: se sustituyen por rótulos neutros), conclusiones, notas e historial que contengan el
resultado. Se mantienen visibles: tablas de origen y destino, log, eventos, checkpoints y métricas que la pregunta
declare como evidencia. Prueba de módulo que recorre capítulos × variantes × vistas con candado y busca fugas
textuales de las respuestas.
