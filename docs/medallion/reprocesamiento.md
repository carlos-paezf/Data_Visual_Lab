# Reprocesamiento, Backfill, incremental e idempotencia · Arquitectura Medallion

Código: `domain/pipeline.ts` (`runPipeline`, huella de configuración, checkpoints, Backfill), `domain/ingest.ts`, `domain/silver.ts`; vistas
en `components/views/IncrementalViews.tsx` (capítulo 9, ingestión incremental e idempotencia) y `BackfillViews.tsx` (capítulo 12, reprocesamiento y Backfill).

## `runPipeline(state, request) → { state, run }`

Función pura: el estado de entrada no se modifica (se congela) y devuelve un lago nuevo y la ejecución (`PipelineRun`). La petición
(`RunRequest`) se valida **como dato** antes de ejecutar (enumerados exactos, `at` entero no negativo y no anterior al reloj, entregas bien formadas); los
errores salen en `configErrors` y la ejecución no cambia el lago.

| `kind` | Qué hace |
|---|---|
| `initial` | Primera carga: ingesta las entregas, construye Silver y Gold y publica |
| `reprocess` | Recalcula Silver y Gold desde Bronze con la configuración de la petición (reglas, catálogo, correcciones, política) |
| `incremental` | Procesa solo lo nuevo (delta) sobre una base APPEND compatible; si no hay base compatible, reconstruye completo |
| `retry` | Reintenta una ejecución fallida: reanuda desde un checkpoint válido si es compatible; si no, reproceso desde Bronze |
| `backfill` | Reprocesa un intervalo (lotes o fechas de venta) y lo combina con el Silver vigente |

Resultados (`RunOutcome`): `published`, `unchanged` (mismo contenido y huella: no se crea versión nueva), `blocked`, `review-required`, `failed`.

## Reproceso del caso (v2)

Misma Bronze de ocho registros más la corrección `COR-001` (R06 → `2026-11-30`) y el catálogo `cat-v2` (`C99` → Barranquilla) con `rules-v1`:
6 válidas, 1 rechazada (R05), 1 duplicado. `ventas_por_ciudad@2` = 400.000 (Cali 95.000, Barranquilla 80.000); `@1` sigue consultable. Bronze no cambia:
la remediación añade evidencia y reprocesa (ver [cuarentena.md](cuarentena.md)).

## Incremental (v3)

La entrega `EV-0009` (R09: T008) añade un registro nuevo. Con APPEND sobre la base de v2: 7 válidas y `ventas_por_ciudad@3` = 420.000 (Bogotá 195.000).
**Invariante**: un APPEND equivale a una ejecución desde cero (`merge`) salvo una excepción declarada, el **duplicado de negocio entre lotes** (VB-13): en APPEND la
deduplicación solo ve el delta, de modo que dos filas del mismo `txn` en lotes distintos no se deduplican entre sí. El motor lo registra en
`crossBatchDuplicates` y emite el incidente `cross-batch-business-duplicate` (aviso). En `merge` sí se deduplican.

### Cuándo una base APPEND es compatible (`appendBaseCompatible`)

Todo lo siguiente a la vez: la base no está purgada y ambas ejecuciones usan APPEND; la promoción Bronze→Silver de la base fue `authorized` o `partial` y
su checkpoint de Silver es válido; la huella de configuración es idéntica **salvo** el componente `bronze`. Una base retenida (`blocked` o `review-required`) no sirve: se reconstruye completo.
Cualquier corrección nueva o reordenada (VB-14) cambia la huella y fuerza la reconstrucción, porque una corrección sobre un registro ya procesado no se reaplicaría sobre la base.

## Idempotencia

Cuatro mecanismos distintos, no intercambiables:

1. **Ingesta por `eventId`**: una entrega repetida no duplica Bronze (`idempotentIngest`, activo por defecto). Si se desactiva, la entrega repetida **sí** duplica filas
   (incidente I05/I06 según el escenario).
2. **Deduplicación de negocio en Silver** por `txn` (`R-DEDUP-TXN`): una fila por clave, con precedencia ecommerce > stores y, a igualdad, menor `recordId`.
3. **Contenido idéntico**: si `contentKey` y huella coinciden con la última versión, el resultado es `unchanged` y no se crea versión (el reintento idempotente deja `ventas_por_ciudad` en 420.000 en `@3`).
4. **Publicación atómica**: Gold se calcula como candidato y la publicación vigente solo cambia si el gate `gold→consumo` autoriza y la escritura termina.

La variante **no idempotente** (variante `none` del capítulo 9, también presente en el capítulo 15: ingesta sin protección y APPEND) publica `@4` = 440.000: 8 aceptadas sobre 10 originales con el incidente
`cross-batch-business-duplicate`. Las variantes `no-key` (`only-ingest-unprotected`) y `append` (`only-append-unprotected`) del capítulo 9 quedan en `unchanged` (420.000): una sola protección ausente no basta para
duplicar. Eso muestra que la protección es por capas.

## Huella de configuración

`configFingerprint` (`cfg-<hash>`) resume, por componente (`configParts`): `bronze`, `catalog`, `rules`, `contracts`, `policy`, `grants`, `writeMode`, `corrections`, `redaction`
y, en un Backfill, `backfill` (intervalo, política de escritura, productos) y `base` (Silver vigente). Sirve para decidir si dos ejecuciones son comparables, para validar checkpoints y para
explicar qué difiere. Las concesiones se normalizan y el conjunto de correcciones se identifica por contenido y orden de llegada por objetivo (`correctionSetIdentity`).

## Checkpoints y reanudación

Cada capa escribe un checkpoint (`bronze`, `silver`, `gold`, `publish`) con la versión producida y la huella. Un `retry` tras un fallo reanuda desde el checkpoint de Silver solo si es
**válido y compatible**: existe, el Silver no está purgado y la huella coincide. Si no, el motor lo descarta, lo anota y reprocesa desde Bronze, y el resultado es el mismo por
idempotencia. Los fallos se inyectan con los incidentes del capítulo 15: error en una operación de Silver (I10, `failOperation: 'normalize'`), fallo de escritura de Silver (I11, `failSilverWrite`), fallo de publicación (I12, `failPublish`) y
checkpoint perdido o inconsistente (I13, `checkpointFault`); el capítulo 12 muestra el fallo de publicación y su recuperación (`publish-failure` y `publish-recovery`). En todas la publicación anterior queda intacta.

## Backfill

Reprocesa solo un **intervalo**: lotes concretos (`batches`) o un rango de fechas de venta (`from`–`to`, `aaaa-mm-dd`), nunca ambos. Una corrección de fecha desplaza el registro
al intervalo que corresponde. Reglas:

- exige un Silver vigente utilizable como base; si no hay, no se publica una versión parcial como completa y se pide un reproceso completo;
- `replace-partition` (por defecto) sustituye la partición; `merge` fusiona por `txnId` y conserva las filas de la partición que el reproceso ya no produce (rotuladas como obsoletas en `staleKeptRecordIds`);
- el candidato es un Silver **completo** (partición reprocesada + resto vigente); recalcula los productos pedidos (`products`);
- publicar una versión incompleta sobre una completa nunca ocurre en silencio: exige `confirmPartial` y la versión queda rotulada con `completeness.scope = 'backfill'`;
- una fecha de reproceso que no cambia el contenido termina en `unchanged`.

En el caso: `ch12-backfill-batch` (lote B-2026-12-02 con `rules-v2`) publica `@3` = 360.000 con `replace-partition`; con `merge` o con intervalo por fechas sin efecto queda `unchanged` (400.000).

## Productos y completitud

Cada versión de Gold lleva `Completeness`: fuentes esperadas, fuentes sin entrega (`missingSources`), sin ninguna recepción (`noReceiptSources`), cobertura de fuentes y nota de cobertura de registros
(«4 de 8 registros evaluados llegan al producto»). Una versión incompleta se **rotula**, nunca se oculta (I01, I02, I09). La cobertura de fuentes es una condición del contrato (`GC-COBERTURA-FUENTES`, ver [gates.md](gates.md)).
