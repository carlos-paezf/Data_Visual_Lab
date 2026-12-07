# Arquitectura Medallion — especificación y diseño del dominio

Quinto simulador de Data Visual Lab (Fase 6). Identificador `medallion`, clase raíz `.med`, ruta
`src/simulations/medallion/`. Este documento cumple los veinte puntos de
[simulation-development-standard.md](../simulation-development-standard.md) y fija el contrato que implementa el
dominio. Lo redactó la dirección técnica (Opus). Los cambios de invariantes o de contratos requieren decisión de la
dirección y quedan en la [bitácora](bitacora.md).

## 1. Objetivo pedagógico

Objetivos generales, todos observables en el simulador:

1. **Explicar** qué responsabilidad cumple cada capa (Bronze, Silver, Gold) y **comprobar** en los datos qué
   registros avanzan, cuáles no y por qué.
2. **Rastrear** un indicador publicado hasta sus registros originales, las reglas y las versiones que lo produjeron.
3. **Reconstruir** un producto desde Bronze con nueva evidencia o reglas nuevas y **justificar** por qué cambia la
   cifra sin alterar la versión publicada anteriormente.

Decisión profesional que apoya: diseñar la promoción entre capas (contratos, gates, cuarentena, versionado y
publicación atómica) en adquisición, gestión y gobernanza de datos.

Diferenciación frente a los otros simuladores: Medallion no vuelve a enseñar la limpieza (Data Quality) ni dónde se
transforma (ETL vs. ELT). Los usa como prerrequisitos. Lo nuevo es el refinamiento progresivo por responsabilidades,
los contratos entre capas, la promoción controlada, el versionado, el reprocesamiento desde Bronze, el linaje entre
capas y la publicación de productos de datos.

## 2. Prerrequisitos y términos

Supone conocidos: ETL/ELT y zona Raw (ETL vs. ELT), reglas, cuarentena y deduplicación (Data Quality), linaje y
vigencia (IvF). Términos nuevos para el glosario (`modules: ['medallion']` o compartidos): Arquitectura Medallion,
capa Bronze, capa Silver, capa Gold, contrato de datos (Data Contract), Quality Gate, promoción (Promotion),
producto de datos (Data Product), manifiesto de publicación, snapshot, Time Travel, reprocesamiento (Reprocessing),
Backfill, idempotencia (Idempotency), checkpoint, evolución de esquema (Schema Evolution), publicación atómica,
Lakehouse.

## 3–4. Guion y escenarios

### Caso transversal

Empresa ficticia de comercio electrónico; moneda COP; datos sintéticos. Fuentes (`SourceId`):

| Id | Nombre | Formato | Dataset Bronze |
|---|---|---|---|
| `ecommerce` | Plataforma de comercio electrónico | JSON | `bronze.ventas_raw` |
| `stores` | Tiendas físicas | CSV | `bronze.ventas_raw` |
| `crm` | CRM | SQL (extracción) | `bronze.clientes_raw` |
| `billing` | Facturación | CSV | (incidentes y Backfill) |
| `aux` | Servicio complementario | API | `bronze.correcciones` (evidencia de correcciones) |

### Escenario base (v1): datos exactos

Ocho registros de ventas, como **cadenas de origen** (el formato de origen se conserva en Bronze):

| recordId | txn | cliente | importe (texto) | fecha (texto) | fuente | lote |
|---|---|---|---|---|---|---|
| R01 | T001 | C01 | `100.000` | `01/12/2026` | ecommerce | B-2026-12-01 |
| R02 | T002 | C02 | `50.000` | `01/12/2026` | ecommerce | B-2026-12-01 |
| R03 | T002 | C02 | `50.000` | `01/12/2026` | stores | B-2026-12-01 |
| R04 | T003 | C01 | `75.000` | `02/12/2026` | ecommerce | B-2026-12-02 |
| R05 | T004 | C03 | `-5.000` | `02/12/2026` | stores | B-2026-12-02 |
| R06 | T005 | C03 | `40.000` | `31/11/2026` | stores | B-2026-12-02 |
| R07 | T006 | C99 | `80.000` | `03/12/2026` | ecommerce | B-2026-12-03 |
| R08 | T007 | C03 | `55.000` | `03/12/2026` | ecommerce | B-2026-12-03 |

Catálogo de clientes v1 (`bronze.clientes_raw`, versión `cat-v1`): C01 → `" bogotá "`, C02 → `"MEDELLÍN"`,
C03 → `"Cali"`. No cuenta entre los ocho registros de ventas.

Identidad: `recordId` es el identificador técnico estable del registro de origen; `txn` es la clave de negocio;
`eventId` (`EV-…`) identifica cada evento de ingestión y es la clave de idempotencia; `rowId` identifica la fila
física en Bronze. Precedencia de duplicados de negocio: gana la fuente `ecommerce` sobre `stores`; a igualdad, el
menor `recordId` (por eso R02 precede a R03). Tiempo simulado en minutos enteros desde `2026-12-01T00:00`
(`tick`); se distinguen tiempo del dato (fecha de venta), de ingestión, de procesamiento y de publicación.

### Versiones del escenario (obligatorias)

| Versión | Entrada | Silver | Gold publicado |
|---|---|---|---|
| v1 base | 8 originales, `cat-v1`, reglas `rules-v1` | 4 válidas (T001, T002, T003, T007), 3 rechazadas (R05 negativo, R06 fecha, R07 referencia), 1 duplicado excedente (R03) | `ventas_por_ciudad@1`: Bogotá 2 / 175.000; Medellín 1 / 50.000; Cali 1 / 55.000; total 4 / 280.000; promedio 70.000 |
| v2 reprocesada | los mismos 8 + corrección `COR-001` (R06 → `2026-11-30`, evento propio) + `cat-v2` (C99 → `Barranquilla`) | 6 válidas, 1 rechazada (R05), 1 duplicado (R03) | `@2`: Bogotá 175.000; Medellín 50.000; Cali 95.000; Barranquilla 80.000; total 400.000. `@1` sigue consultable con 280.000 |
| v3 incremental | v2 + R09 (T008, C01, `20.000`, evento `EV-0009`) | 7 válidas | `@3`: total 420.000 (Bogotá 195.000) |
| v3 reintento | reentrega de `EV-0009` | 7 válidas | sin nueva versión o versión idéntica: total 420.000. Bronze registra el segundo intento en el registro de recepciones |

Variante no idempotente (pedagógica): ingestión sin clave de idempotencia **y** escritura Silver en modo APPEND
sin MERGE por clave de negocio → 440.000. Basta una de las dos protecciones para conservar 420.000. La variante se
rotula como incorrecta solo fuera del candado de evaluación.

## 5. Modelo de dominio

Funciones puras y estructuras inmutables (`readonly`), sin React ni `shared` salvo `shared/random`. Carpetas:

```
src/simulations/medallion/
  domain/
    types.ts         tipos del dominio (abajo)
    scenario.ts      datos base, catálogos, correcciones, eventos (constantes congeladas)
    ingest.ts        motor de ingestión → Bronze (append-only, registro de recepciones, idempotencia)
    rules.ts         reglas declarativas y su evaluación (sin ejecución de código)
    contracts.ts     contratos versionados, validación de esquema y de reglas
    silver.ts        operaciones observables Bronze → Silver
    gate.ts          Quality Gates: resultados por check y decisión agregada según política
    gold.ts          productos de datos (agregado y detalle) y publicación
    versions.ts      almacén de versiones, manifiestos, consulta histórica, diferencias, retención
    pipeline.ts      orquestación de ejecuciones (inicial, reprocesamiento, incremental, reintento, Backfill)
    lineage.ts       grafo de linaje (tabla, columna, registro, ejecución, versión)
    governance.ts    roles, clasificación, acceso por capa, minimización, seudonimización
    schema.ts        evolución de esquemas y compatibilidad frente a contrato y consumidores
    incidents.ts     catálogo I01–I18 y su efecto sobre el motor
    metrics.ts       observabilidad derivada del estado
    lab.ts           generador del laboratorio (semilla), saneamiento solicitado/aceptado/efectivo
    reference.ts     oráculo independiente: NO importa nada del motor
    code.ts          listados SQL/Python/PySpark/YAML sincronizados con las operaciones
  content/  state/  components/  app/  styles/   (interfaz; Incremento C en adelante)
  index.ts
```

Tipos principales (nombres normativos; los campos pueden ampliarse, no cambiar de significado):

- `SourceRecord` `{ recordId, sourceId, format, payload: Readonly<Record<string,string>> }`: valor de origen, siempre texto.
- `IngestionEvent` `{ eventId, sourceId, batchId, attempt, receivedAt, recordIds, outcome }` con
  `outcome ∈ persisted | duplicate-delivery | transport-error | parse-error | technical-reject`.
- `BronzeRow` `{ rowId, recordId, dataset, eventId, batchId, sourceId, format, payload, ingestedAt, schemaVersion }`.
  Bronze es **append-only**: ninguna operación posterior modifica ni elimina una `BronzeRow`; la retención y la
  eliminación controlada son operaciones de gobernanza explícitas y registradas.
- `ReceiptLog`: todas las recepciones, incluidas las repetidas y las fallidas (evidencia del incidente).
- `CatalogVersion` `{ version, rows: { customerId, cityRaw }[], publishedAt }`.
- `Correction` `{ correctionId, targetRecordId, field, value, evidence, authorizedBy, eventId }`: información
  complementaria versionada; nunca reescribe la `BronzeRow` objetivo.
- `RuleDef` `{ id, version, kind, field?, severity: 'blocking' | 'error' | 'warning', params }`. `kind` es un
  enumerado cerrado (`parse-amount`, `strict-date`, `non-negative`, `normalize-city`, `dedupe-business-key`,
  `referential`, `required`, `type`, …). Configuración declarativa validada; prohibido `eval` o código de usuario.
- `DataContract` `{ id, version, producer, consumer, owner, dataset, schema: FieldSpec[], keys, rules: RuleRef[],
  thresholds, validFrom, validTo?, frequency, compatibility, classification, treatment, promotionCondition,
  publicationCondition }`. Cuatro contratos: `ingest→bronze`, `bronze→silver`, `silver→gold`, `gold→consumo`.
  Cada condición declara su tipo: contrato técnico, regla de negocio, expectativa de calidad, SLA o condición de
  aceptación.
- `CheckResult` `{ checkId, ruleId, ruleVersion, recordId?, field?, observed, expected, severity, status }` con
  `status ∈ pass | fail | not-applicable | insufficient-evidence | technical-error | pending`.
- `PromotionPolicy` ∈ `reject-affected | block-all | allow-warnings | require-review | authorized-exception`.
- `GateDecision` `{ gate, policy, checks, decision, promoted, held, reasons }` con
  `decision ∈ authorized | partial | blocked | review-required`.
- `SilverRow` `{ txnId, recordId, customerId, amountCop, saleDate, city, cityRaw, appliedRules, correctionIds,
  sourceRowIds }`.
- `QuarantineEntry` `{ entryId, recordId, sourceId, category: 'rejected' | 'duplicate-excess', ruleId, ruleVersion,
  field, observed, expected, severity, reason, status, owner, history }`.
- `Operation` `{ opId, layer, kind, input, output, ruleId?, ruleVersion?, result, evidence, state, lineage }`:
  unidad observable de la reproducción.
- `DataProduct` `{ id, purpose, owner, contract, consumers, limitations }` y `ProductVersion` `{ productId,
  version, rows, summary, indicators, coverage, qualityStatus, publication, manifest }` con
  `publication ∈ computed | candidate | published | blocked | failed | superseded`.
- `Manifest` `{ productVersion, runId, silverVersion, bronzeVersion, catalogVersion, rulesVersion,
  contractVersions, contributingRecordIds, publishedAt }`.
- `PipelineRun` `{ runId, kind, request, operations, checkpoints, outcome, incidents, publishedVersion? }`.
- `LakeState`: Bronze (datasets y recepciones), catálogos, correcciones, versiones de Silver y Gold, publicación
  vigente por producto, cuarentena, ejecuciones, checkpoints, política de retención.

API del motor (pura): `runPipeline(state, request) → { state, run }`. La reproducción usa
`run.operations`: la posición lógica es el número de operaciones aplicadas y `stateAt(run, position)` reconstruye
la vista. No hay reloj de eventos discretos ni `Kernel`.

## 6. Contratos (ver tipos arriba)

Severidades: `blocking` impide la promoción del conjunto con `block-all`/`require-review`; `error` excluye el
registro afectado con `reject-affected`; `warning` deja pasar con `allow-warnings` y queda registrada.
`insufficient-evidence` en una condición bloqueante **nunca** equivale a `pass`: produce `blocked` o
`review-required`. Una excepción autorizada (`authorized-exception`) no borra el `fail` original: el registro
promovido conserva el `CheckResult` y la referencia a la excepción, y se rotula como excepción, no como válido.

**Concesiones.** La política `authorized-exception` solo actúa con concesiones explícitas
(`ExceptionGrant { grantId, gate, ruleId, recordId?, authorizedBy, reason, expires? }`, validadas como configuración en
`RunRequest.exceptions`). Una concesión exceptúa únicamente el par (registro, regla) del mismo gate; una condición bloqueante
de conjunto solo se exceptúa con una concesión de ese `ruleId` sin `recordId`. Un registro avanza por excepción solo si TODOS
sus incumplimientos tienen concesión; si no, se trata como `reject-affected`, y sin concesiones la política equivale a
`reject-affected` (`reasons`: «excepción sin concesión»). Nunca son exceptuables, aunque exista concesión, los problemas
estructurales (importe no interpretable, `txn` o cliente ausentes) ni la regla no-negativo (las devoluciones quedan fuera del
caso); la concesión rechazada queda en `reasons` con su motivo. La fila promovida conserva `exceptionRef = grantId` y sus
`fail`; el producto Gold queda con `qualityStatus: 'with-exceptions'` y cada indicador declara `exceptedContributors`.
Ejemplo (`scenarioException`): v1 con GR-001 sobre R06 / fecha estricta → 5 promovidas, Cali 95.000, total 320.000.

## 7. Modelo de ejecución

Pasos discretos por operación. Publicación atómica: Gold se calcula como **candidato** en un área separada; la
publicación vigente solo cambia si el gate `gold→consumo` autoriza y la escritura termina. Cualquier fallo
(I10–I13) deja la publicación anterior intacta y la ejecución `failed`. Checkpoints por capa: un reintento tras
fallo reanuda desde el último checkpoint válido; si el checkpoint se pierde o es inconsistente (I13), reprocesa
desde Bronze y la idempotencia garantiza el mismo resultado.

**Huella de configuración.** Cada checkpoint (y cada ejecución, como `configFingerprint`) guarda una huella determinista de
lo que determina el resultado para un mismo Bronze: versión de Bronze consumida, versión de catálogo, contenido normalizado de
reglas y contratos (id, versión y definición), política, concesiones vigentes ordenadas, modo de escritura y aplicación de
correcciones; `configParts` expone el desglose por componente. Un reintento solo reanuda si el checkpoint es válido, su Silver
no está purgado y su huella coincide con la de la petición; en otro caso reprocesa desde Bronze y lo registra como operación
«checkpoint incompatible con la configuración» indicando las claves que difieren, de modo que el resultado equivale al de una
ejecución desde cero con esa configuración. Además, la petición se valida como dato (enumerados exactos, `at` entero no negativo
y no anterior al reloj, copia estructural sin congelar los objetos del llamador) y cualquier fallo de lectura es `invalid-config`.

## 8. Invariantes (normativos; cada uno con prueba)

1. Conservación de la entrada de Silver: `originales = aceptados + rechazados + duplicados excedentes` por
   ejecución (v1: 8 = 4 + 3 + 1; v2: 8 = 6 + 1 + 1). Las correcciones y los eventos de catálogo se cuentan aparte.
2. `total Gold = Σ amountCop de las SilverRow aceptadas que contribuyen` (280.000 = 175.000 + 50.000 + 55.000).
3. Cada fila Gold de ciudad lista sus `contributingRecordIds`, y la unión de todas coincide con los aceptados.
4. Bronze es append-only: el multiconjunto de `BronzeRow` de una versión es subconjunto de la siguiente.
5. Una versión publicada es inmutable: su total y su manifiesto no cambian tras reprocesar, ingerir o fallar.
6. Idempotencia: reentregar un `eventId` ya persistido no altera Silver ni Gold (420.000 se mantiene).
7. Ningún fallo de ejecución reemplaza la publicación vigente.
8. Una métrica de una ejecución fallida o bloqueada se representa como `null` con motivo, nunca como `0`.
9. Ningún `CheckResult` `fail` desaparece por una excepción o una corrección: se cierra con historial.
10. La fila total de Gold es un resumen derivado (`summary`), no una fila de ciudad: `rows.length = 3` en v1.
11. Determinismo: mismas entradas (y misma semilla en el laboratorio) → misma salida, independiente de la
    velocidad, del movimiento reducido y de las preferencias visuales.
12. Oráculo: `reference.ts` reimplementa parseo, reglas, deduplicación y agregación sin importar el motor, y
    coincide con el motor en los escenarios v1–v3 y en el laboratorio.

## 9–13. Diseño visual, colores, animación, código y explicaciones

Diagrama principal Fuentes → Ingestión → Bronze → Silver → Gold → Consumo, con nodos expandibles por capa
(subprocesos) y registros como fichas animadas que avanzan, se bloquean o pasan a cuarentena. Colores: Bronze
cobrizo, Silver plateado, Gold dorado como variables locales `--bronze`, `--silver`, `--gold` bajo `.med`; fuentes,
transformación, error y linaje con los tokens existentes. Todo estado lleva además texto o icono. Cada operación
muestra entrada, capa, operación, regla o contrato, código (`CodeListing`), valores afectados, resultado, evidencia,
impacto en métricas y condición de avance. Código SQL, Python/pandas, PySpark y YAML de contratos, identificando el
dialecto (por ejemplo, `MERGE INTO` de Delta Lake) y aclarando que la aplicación solo simula esos conceptos.

## 14. Métricas

Derivadas del estado (`metrics.ts`): recibidos, persistidos, evaluados, aceptados, rechazados, duplicados,
contratos satisfechos, gates bloqueados, versiones, productos publicados o incompletos, ejecuciones fallidas,
reintentos, checkpoints, antigüedad, cobertura y linaje disponible. Las estimaciones pedagógicas de duración se
rotulan como estimadas.

## 15. Incidentes

I01–I18 según el encargo de la fase. Cada uno es una perturbación declarativa del `RunRequest` o del estado
(fuente indisponible, payload truncado, campo ausente, tipo incompatible, reentrega, duplicado de negocio,
referencia inexistente, regla de calidad, contrato incompatible, fallo de transformación, fallo de persistencia en
Silver, fallo de publicación, checkpoint perdido, cambio de esquema, cambio de regla, catálogo desactualizado,
reproceso de lote, exposición de atributo restringido). Cada incidente declara causa, capa, estado, consecuencia,
evidencia, política, recuperación e impacto en publicación y linaje, y cambia el resultado del motor.

## 16. Preguntas formativas

`MedQuestion extends QuestionContent` con `chapter`, `objective`, `context`, `demo`, `evidence` y `reveals`
obligatorios, como IvF. Banco mínimo: las dieciocho preguntas del encargo de la fase.

## 17–18. Accesibilidad y rendimiento

Objetivo WCAG 2.2 AA; axe en E2E; 1280×720 a 3840×2160; tres estados de movimiento sin cambio de estado lógico.
Benchmarks de 100 a 10.000 registros (objetivo experimental); la capacidad oficial del laboratorio se fija con las
mediciones.

## 19. Pruebas

Las 33 verificaciones de dominio del encargo, más propiedades e invariantes (§8), con combinaciones de incidentes,
reintentos y versiones; contrato de reproducción; E2E en Chromium y WebKit; regresión de los cinco simuladores.

## 20. Criterios de aceptación

Definition of Done de la Fase 6 (bitácora). La entrada del catálogo pasa de `planned` a `available` solo cuando la
experiencia vertical recorre el escenario completo y las pruebas de plataforma pasan.

## Extracciones a `shared`

| Candidato | Decisión | Fundamento |
|---|---|---|
| `mulberry32` / `createRng` / `deriveSeed` | **Extraer** a `src/shared/random/rng.ts` | Cuatro copias idénticas bit a bit (BvS, ETL, DQ, IvF); Medallion sería la quinta. Lógica pura sin dominio. Se preservan las secuencias con pruebas de valores dorados antes y después |
| `PlanDiagram` (IvF) | **No extraer** por ahora | Contrato acoplado a `IvfView` (ubicación por nodo de un plan de consulta). El diagrama de capas de Medallion tiene otra semántica; se reevalúa en el Incremento C con código real |
| Vista de linaje | **No extraer** | Medallion define su modelo (tabla/columna/registro/ejecución/versión). Sin contrato común con ETL ni IvF demostrado |

## Anexo D — Diseño del Incremento D (incidentes, esquemas, gobernanza, Backfill y rollback)

Decisiones de la dirección técnica. Todo es dominio puro; la interfaz llega en el Incremento E.

### D.1 Datos restringidos y gobernanza (`governance.ts`)

- El catálogo del CRM incorpora atributos ficticios restringidos: `email` (`cliente01@ejemplo.test`) y `documento`
  (`CC-0000001`), clasificados `restricted`; `city` es `internal`; importes y fechas, `internal`. Los ocho registros
  de ventas no cambian. `cat-v1` y `cat-v2` conservan las ciudades del escenario.
- Silver minimiza: descarta `email` y `documento` y seudonimiza el cliente con un token determinista
  (`CLI-` + hash no criptográfico de la clave y una sal fija del escenario, rotulado como seudonimización simulada, no
  anonimización). Gold detalle (`ventas_detalle`) expone token, ciudad, importe y fecha; Gold agregado no expone
  clientes.
- Roles: Data Owner, Data Steward, Data Engineer, Data Custodian, Data Quality Analyst, Data Scientist, Auditor,
  Consumidor. `canAccess(role, layer, dataset, column?) → 'allow' | 'masked' | 'deny'` con motivo. Regla clave: el
  acceso a Gold no concede acceso a Bronze; la existencia de una copia no elimina la política. El Auditor lee
  metadatos, recepciones y manifiestos de todas las capas, no payloads restringidos.
- Retención por capa (`RetentionPolicy`): Bronze conserva payloads N versiones y luego **elimina de forma controlada**
  los atributos restringidos (registra la eliminación, conserva identidad y hash del payload como evidencia);
  Silver y Gold según `keepLast`. Las eliminaciones son operaciones registradas, nunca silenciosas.
- El gate `gold→consumo` incluye la condición `GC-CLASIFICACION`: ningún producto publica columnas por encima de la
  clasificación autorizada para sus consumidores (bloqueante).

### D.2 Evolución de esquemas (`schema.ts`)

`evaluateSchemaChange(contract, change, consumers) → { compatibility: 'compatible' | 'migration' | 'blocking',
reasons, affectedConsumers, migration? }` para siete cambios: columna opcional nueva, columna obligatoria nueva,
cambio de tipo, renombramiento, eliminación, campo anidado y esquema incompatible. La decisión depende del modo de
compatibilidad del contrato (`backward` | `forward` | `full` | `none`), del formato de la fuente (CSV no admite
anidamiento) y de las columnas que usa cada consumidor (un consumidor con `strictSchema` rompe ante columnas nuevas).
Ejemplos obligatorios: columna opcional `canal` → compatible; obligatoria `canal` sin valor por defecto → migración;
`importe` de texto a decimal → migración con CAST; renombrar `cliente` → migración (alias) o bloqueante si un
consumidor la usa sin alias; eliminar `fecha` usada por `ventas_detalle` → bloqueante.

### D.3 Incidentes (`incidents.ts`)

Catálogo declarativo `IncidentDef { id, name, cause, layer, policyOptions, defaultPolicy, recovery, apply }`.
`apply` transforma la petición o las entregas de forma pura; el efecto sale del motor, no de la vista. Cada
incidente tiene una prueba que demuestra un cambio en el resultado (outcome, recuentos, publicación o linaje).

| Id | Perturbación | Consecuencia esperada en el motor |
|---|---|---|
| I01 | Entrega con el último registro truncado | `parse-error` de la entrega completa; nada persiste; recepción registrada; recuperación: reentrega íntegra |
| I02 | Fuente `stores` indisponible | `transport-error`; Silver sin R03, R05, R06; cobertura < umbral → publicación parcial rotulada incompleta (`reject-affected`) o bloqueada (`block-all`) |
| I03 | R08 sin `customer_id` | rechazo estructural; no exceptuable |
| I04 | Importe `cien mil` | `parse-amount` falla; cuarentena |
| I05 | Reentrega de un evento | `duplicate-delivery`; resultado idéntico |
| I06 | Misma transacción por dos fuentes | duplicado excedente por precedencia |
| I07 | Cliente `C77` | referencial falla |
| I08 | Proporción de rechazos sobre el umbral de `SG-RECHAZO` elevado a bloqueante en la variante | gate silver→gold bloquea |
| I09 | Productor envía `cliente` renombrado a `client_id` | contrato incompatible en ingest→bronze; entrega `technical-reject` |
| I10 | Error técnico en la operación de normalización | ejecución `failed`; checkpoint Bronze válido; publicación intacta |
| I11 | Fallo de escritura de Silver | `failed`; Silver anterior y Gold vigentes intactos; reintento reanuda desde checkpoint Bronze |
| I12 | Fallo de publicación de Gold (existe: `failPublish`) | `failed`; publicación anterior intacta |
| I13 | Checkpoint perdido o inconsistente | se descarta el checkpoint; reproceso desde Bronze; mismo resultado por idempotencia |
| I14 | Columna opcional `canal` añadida | compatible; persiste en Bronze; Silver la propaga; Gold sin cambios |
| I15 | Regla de negocio `rules-v2` (importe mínimo 50.000) | reproceso con nueva versión y diff de indicadores |
| I16 | Catálogo desactualizado (ventas más recientes que el catálogo) | R07 referencial falla; recuperación: `cat-v2` |
| I17 | Reproceso del lote `B-2026-12-02` | Backfill acotado; el candidato combina el lote reprocesado con el Silver vigente fuera del intervalo; publicación atómica |
| I18 | `ventas_detalle` mal configurado con `email` | `GC-CLASIFICACION` bloquea; ningún consumidor recibe el atributo |

### D.4 Backfill, reprocesamiento y rollback (`pipeline.ts`, `versions.ts`)

- `kind: 'backfill'` con `interval` (fechas de venta o lotes), `rulesVersion`, `contractVersion`,
  `writePolicy: 'replace-partition' | 'merge'` y `products`. Una ejecución parcial nunca sustituye en silencio una
  publicación completa: el candidato se calcula sobre el Silver completo (partición reprocesada + resto vigente) y
  declara su cobertura; estados candidato → validación → confirmación → publicación, o fallo → recuperación.
- Distinción normativa: **consulta histórica** (`goldAt`, solo lectura), **restauración** (copia una versión antigua
  como versión nueva), **rollback** (mueve el puntero de publicación vigente a una versión anterior, registrado como
  operación con motivo y responsable), **reprocesamiento** (recalcula desde Bronze), y **retroceso pedagógico**
  (`stateAt` de la reproducción, no toca el lago). Ninguna borra versiones; la retención decide qué contenido se purga.
- Tiempos: `dataTime` (fecha de venta), `ingestedAt`, `processedAt`, `publishedAt`; versiones de dataset y de
  contrato separadas en el manifiesto.

### D.5 Reglas y contratos versionados

`rules-v2` y `contracts-v2` como datos declarativos. `diffContracts(a, b)` y `diffRules(a, b)` describen los cambios.
El oráculo incorpora `rules-v2` por su cuenta.
