# Dominio · Arquitectura Medallion

Funciones puras y estructuras inmutables (`readonly`, con congelación profunda en las constantes y las filas de Bronze).
Todo lo que sigue está en `src/simulations/medallion/domain/`; los tipos normativos, en `types.ts`. La especificación
([especificacion.md](especificacion.md)) fija los contratos; aquí se resume lo que el código implementa.

## Caso transversal

Empresa ficticia de comercio electrónico, cifras en COP, datos sintéticos. Cinco fuentes (`SOURCES`):

| Id | Nombre | Formato | Dataset Bronze |
|---|---|---|---|
| `ecommerce` | Plataforma de comercio electrónico | JSON | `bronze.ventas_raw` |
| `stores` | Tiendas físicas | CSV | `bronze.ventas_raw` |
| `crm` | CRM | SQL | `bronze.clientes_raw` |
| `billing` | Facturación | CSV | (incidentes y Backfill) |
| `aux` | Servicio complementario | API | `bronze.correcciones` |

Ocho ventas de v1, como cadenas de origen (el formato se conserva en Bronze):

| recordId | txn | cliente | importe | fecha | fuente | lote |
|---|---|---|---|---|---|---|
| R01 | T001 | C01 | `100.000` | `01/12/2026` | ecommerce | B-2026-12-01 |
| R02 | T002 | C02 | `50.000` | `01/12/2026` | ecommerce | B-2026-12-01 |
| R03 | T002 | C02 | `50.000` | `01/12/2026` | stores | B-2026-12-01 |
| R04 | T003 | C01 | `75.000` | `02/12/2026` | ecommerce | B-2026-12-02 |
| R05 | T004 | C03 | `-5.000` | `02/12/2026` | stores | B-2026-12-02 |
| R06 | T005 | C03 | `40.000` | `31/11/2026` | stores | B-2026-12-02 |
| R07 | T006 | C99 | `80.000` | `03/12/2026` | ecommerce | B-2026-12-03 |
| R08 | T007 | C03 | `55.000` | `03/12/2026` | ecommerce | B-2026-12-03 |

Catálogo `cat-v1` (CRM): C01 → `" bogotá "`, C02 → `"MEDELLÍN"`, C03 → `"Cali"`; `cat-v2` añade C99 → `Barranquilla`. Cada
fila del catálogo trae además los atributos ficticios restringidos `email` (`cliente01@ejemplo.test`) y `documento`
(`CC-0000001`), que no intervienen en ninguna cifra. Eventos de ingestión: EV-0001 a EV-0005 (ventas), EV-0006 (catálogo v1),
EV-0007 (corrección `COR-001`: R06 → `2026-11-30`, fuente `aux`), EV-0008 (catálogo v2) y EV-0009 (R09: T008, C01,
`20.000`, `04/12/2026`, lote `B-2026-12-04`).

### Cifras canónicas

| Versión | Entrada | Silver | Gold publicado |
|---|---|---|---|
| v1 | 8 originales, `cat-v1`, `rules-v1` | 4 válidas (R01, R02, R04, R08), 3 rechazadas (R05, R06, R07), 1 duplicado (R03) | `ventas_por_ciudad@1`: Bogotá 2 / 175.000 (R01, R04); Medellín 1 / 50.000; Cali 1 / 55.000; total 4 / 280.000; promedio 70.000 |
| v2 (reproceso) | los mismos 8 + `COR-001` + `cat-v2` | 6 válidas, 1 rechazada (R05), 1 duplicado | `@2`: total 400.000 (Cali 95.000, Barranquilla 80.000); `@1` sigue consultable |
| v3 (incremental) | v2 + R09 (`EV-0009`) | 7 válidas | `@3`: total 420.000 (Bogotá 195.000) |
| v3 (reintento) | reentrega de `EV-0009` | 7 válidas | `unchanged`: 420.000; dos recepciones de `EV-0009` |
| sin protecciones | reentrega sin idempotencia y con APPEND | 8 aceptadas | 440.000 con el incidente `cross-batch-business-duplicate` |

El total es un **resumen derivado** (`summary`), no una cuarta fila de ciudad: v1 tiene 3 filas de ciudad (invariante 10).
Variante con excepción (`scenarioException`, concesión GR-001 sobre R06 y la regla de fecha): 5 promovidas, total 320.000.

## Identidad y tiempo

- `recordId`: identificador técnico estable del registro de origen. `txn`: clave de negocio. `eventId` (`EV-…`): identifica cada
  evento de ingestión y es la clave de idempotencia. `rowId` (`BR-0001`…): fila física de Bronze. `silverRowId`: `S-` + `rowId`.
- Precedencia de duplicados de negocio (`compareByPrecedence`): gana `ecommerce` sobre `stores`; a igualdad, el menor
  `recordId`; después, el menor `rowId`. Por eso R02 precede a R03.
- Tiempo simulado en minutos enteros desde `2026-12-01T00:00` (tick). Se distinguen el tiempo del dato (fecha de venta), de
  ingestión (`ingestedAt`), de procesamiento (`processedAt`) y de publicación (`publishedAt`) en `Manifest.times`.

## Estructuras principales

| Tipo | Qué es |
|---|---|
| `SourceRecord`, `Delivery` | Valor de origen (siempre texto) y entrega de una fuente (`eventId`, lote, dataset, `receivedAt`, filas, `failure?`) |
| `IngestionEvent` / `ReceiptLog` | Recepción de una entrega con `outcome ∈ persisted \| duplicate-delivery \| transport-error \| parse-error \| technical-reject`; el registro conserva también las repetidas y las fallidas |
| `BronzeRow` | Fila física append-only con procedencia (`eventId`, `batchId`, `sourceId`, `ingestedAt`) y `redaction?` si la retención eliminó atributos restringidos |
| `Correction` | Información complementaria versionada (`COR-001`); nunca reescribe la fila de Bronze |
| `RuleDef` / `RuleSet` | Regla declarativa de un `kind` cerrado (`required`, `parse-amount`, `non-negative`, `amount-range`, `strict-date`, `normalize-city`, `referential`, `dedupe-business-key`, `amount-min`) |
| `DataContract` | Contrato versionado entre capas ([contratos.md](contratos.md)) |
| `CheckResult` | Resultado de una comprobación: `status ∈ pass \| fail \| not-applicable \| insufficient-evidence \| technical-error \| pending` |
| `GateDecision` | `decision ∈ authorized \| partial \| blocked \| review-required`, con `promoted`, `held`, `exceptions` y `reasons` ([gates.md](gates.md)) |
| `SilverRow`, `QuarantineEntry` | Fila aceptada (con `customerToken`) y entrada del libro de cuarentena ([cuarentena.md](cuarentena.md)) |
| `ProductVersion`, `Manifest` | Versión de un producto de Gold y su manifiesto ([versionado.md](versionado.md)) |
| `Operation` | Unidad observable: capa, tipo, entrada, salida, regla, resultado, evidencia, estado y linaje |
| `PipelineRun`, `Checkpoint` | Ejecución (`RUN-001`…) con sus operaciones, puntos de control, gates, incidentes y huella de configuración |
| `LakeState` | Bronze, recepciones, catálogos, correcciones, versiones de Bronze, Silver y Gold, publicación vigente por producto, libro de cuarentena, ejecuciones, puntos de control, retención, reloj y acciones de gobernanza |

Tipos de operación (`OperationKind`): `ingest-event`, `apply-correction`, `dedupe`, `validate`, `promote-silver`,
`quarantine`, `gate-decision`, `aggregate`, `compute-indicator`, `build-detail`, `publish`, `publish-failed`,
`resume-checkpoint`, `noop`.

## Cómo procesa cada capa

1. **Ingestión → Bronze** (`ingest.ts`). Valida solo la estructura técnica (los campos del esquema) y no interpreta el
   contenido: un importe negativo o una fecha inexistente se ingieren. Una entrega con un campo obligatorio ausente es
   `parse-error`; si además llegan campos no declarados es `technical-reject` (contrato incompatible, I09). Con
   idempotencia (por defecto), reentregar un `eventId` ya persistido es `duplicate-delivery` y no escribe. Un `recordId`
   existente con otro payload (`record-id-conflict`) o una fila de otra fuente (`source-mismatch`) se rechaza técnicamente
   con evidencia en la recepción. Un catálogo o una corrección repetidos no se vuelven a aplicar y quedan como incidente
   informativo (`repeated-reference-data`). El contenido de una entrega rechazada no se conserva; la recepción guarda el
   evento, los identificadores y el motivo.
2. **Silver** (`silver.ts`). Orden: (1) las correcciones se aplican como información vinculada (la `BronzeRow` queda intacta);
   (2) deduplicación por clave de negocio, **antes** de validar: el excedente (R03) no se evalúa con las reglas de validez;
   (3) validación por registro, un `CheckResult` por regla; un importe no interpretable queda retenido por una comprobación
   técnica (`T-IMPORTE-INTERPRETABLE`) con cualquier conjunto de reglas; (4) el gate `bronze→silver` decide qué se promueve;
   (5) promoción: tipos y ciudad estandarizada (`Sin correspondencia` si no hay ciudad), `customerToken` seudonimizado y
   conciliación del libro de cuarentena. La escritura es `merge` (por clave de negocio) o `append`.
3. **Gold** (`gold.ts`). Dos productos: `ventas_por_ciudad` (agregado: transacciones y total por ciudad, más indicadores
   `transacciones`, `total` y `promedio`) y `ventas_detalle` (detalle por transacción para un consumidor autorizado, con token, ciudad,
   importe y fecha). Cada fila de ciudad lista sus `contributingRecordIds`. Un candidato pasa por el gate `gold→consumo` y se
   publica de forma atómica.

## API del motor

`runPipeline(state, request) → { state, run }` con `RunKind ∈ initial | reprocess | incremental | retry | backfill`. La petición
(`RunRequest`) es dato validado: política, reglas y contratos (por versión o como objeto), idempotencia, modo de escritura,
correcciones activas, concesiones, intervalo de Backfill, interruptores de fallo (`failPublish`, `failOperation`,
`failSilverWrite`, `checkpointFault`), columnas por producto, `confirmPartial`, fuentes esperadas e instante `at`.
`stateAt(run, position)` reconstruye la vista tras `position` operaciones. Resultados de una ejecución (`RunOutcome`):
`published`, `unchanged`, `blocked`, `review-required`, `failed`.

Escenarios reproducibles (`scenarios.ts`): `scenarioV1`, `scenarioV2`, `scenarioV3`, `scenarioV3Retry`, `scenarioStrict`,
`scenarioException`, `scenarioPublishFailure`, `scenarioPublishRecovery`, `scenarioNonIdempotent`,
`scenarioOnlyIngestUnprotected` y `scenarioOnlyAppendUnprotected`. Ver [escenarios.md](escenarios.md).

## Invariantes

Cada uno tiene prueba ([pruebas.md](pruebas.md)):

1. Conservación de la entrada de Silver: originales = aceptados + rechazados + duplicados excedentes (v1: 8 = 4 + 3 + 1; v2: 8 = 6 + 1 + 1).
2. Total de Gold = Σ `amountCop` de las filas aceptadas que contribuyen (280.000 = 175.000 + 50.000 + 55.000).
3. Cada fila de ciudad lista sus `contributingRecordIds` y la unión coincide con los aceptados.
4. Bronze es append-only: el multiconjunto de filas de una versión es subconjunto de la siguiente.
5. Una versión publicada es inmutable (total y manifiesto no cambian tras reprocesar, ingerir o fallar).
6. Idempotencia: reentregar un `eventId` ya persistido no altera Silver ni Gold (420.000).
7. Ningún fallo de ejecución reemplaza la publicación vigente.
8. Una métrica de una ejecución fallida o bloqueada es `null` con motivo, nunca `0`.
9. Ningún `fail` desaparece por una excepción o una corrección: se cierra con historial.
10. La fila total de Gold es un resumen derivado (`rows.length = 3` en v1).
11. Determinismo: mismas entradas (y misma semilla en el laboratorio), misma salida.
12. Oráculo: `reference.ts` coincide con el motor en v1–v3 y en el laboratorio.

**Equivalencia APPEND y ejecución desde cero.** Una ejecución incremental en modo APPEND equivale a una ejecución desde cero
con la misma configuración (la huella de configuración fuerza la reconstrucción si algo cambia), salvo una excepción
declarada: el duplicado de negocio entre lotes que APPEND no ve porque la deduplicación solo mira el delta. Esa excepción
es pedagógica (440.000), nunca silenciosa: el motor registra el incidente `cross-batch-business-duplicate` y la métrica
`crossBatchDuplicates`. Ver [reprocesamiento.md](reprocesamiento.md).

## Módulos auxiliares

`authority.ts` (roles y acciones privilegiadas), `classification.ts` (orden de clasificaciones y seudonimización),
`safe.ts` (copia estructural, hash no criptográfico, acceso solo a miembros propios), `freeze.ts` (congelación profunda),
`code.ts` (listados SQL, pandas, PySpark y YAML sincronizados con las operaciones), `lab.ts` y `labReference.ts`
(laboratorio paramétrico y su oráculo).
