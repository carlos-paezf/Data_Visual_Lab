# Catálogo de incidentes I01–I18 · Arquitectura Medallion

Código: `domain/incidents.ts` (catálogo declarativo), `content/chapters/ch15.ts` (variantes) y `components/views/ObservabilityView.tsx`. Cada incidente declara causa, capa,
opciones de política, política por defecto (`reject-affected`) y recuperación, y un `apply` **puro** que solo perturba la petición o las entregas: la consecuencia sale del motor
(`runPipeline`), no de la vista. La recuperación (`recover`) construye la petición que corrige la causa.

Contexto fijo de cada inyección (decisión del escenario): I10, I11, I12 e I15–I18 sobre la carga inicial v1 más un reproceso v2; I13 sobre un reintento tras un fallo de publicación; el resto sobre la
carga inicial. Otro contexto podría dar otra consecuencia. Cifras: total de `ventas_por_ciudad` en COP medido ejecutando el motor con la política por defecto.

| Id | Incidente | Capa | Causa | Consecuencia medida | Recuperación (resultado) |
|---|---|---|---|---|---|
| I01 | Entrega truncada | ingesta | La última entrega de ventas llega con el último registro sin fecha | Publicada `@1` incompleta: 225.000 | Reentrega íntegra del evento (`@2` = 280.000) |
| I02 | Fuente `stores` indisponible | ingesta | Las entregas de tiendas terminan en error de transporte | Publicada `@1` incompleta: 280.000, rotulada sin la fuente `stores` | Reintentar la entrega de `stores` (`@2` = 280.000, completa) |
| I03 | Venta sin identificador de cliente | Silver | R08 llega sin `customer_id` | Publicada: 225.000 | Corregir en la fuente y reentregar; el rechazo estructural no se exceptúa. La recuperación del escenario queda `unchanged` (225.000) |
| I04 | Importe no numérico | Silver | R04 trae el importe en letras («cien mil») | Publicada: 205.000 | Corrección autorizada del importe, como información complementaria vinculada. La recuperación del escenario queda `unchanged` (205.000) |
| I05 | Reentrega de un evento | ingesta | La fuente reenvía un `eventId` ya persistido | 280.000, sin cambio; recepción `duplicate-delivery` | Ninguna: la idempotencia por `eventId` lo absorbe (recuperación `unchanged`) |
| I06 | Misma transacción por dos fuentes | Silver | `stores` registra T003, que ya envió `ecommerce` | 280.000, con 2 duplicados excedentes | Ninguna: la precedencia ecommerce > stores deja el excedente en cuarentena |
| I07 | Cliente inexistente | Silver | Venta del cliente C77, ausente del catálogo | 280.000, con 4 rechazados | Ingerir un catálogo con C77 y reprocesar. La recuperación del escenario queda `unchanged` (280.000) |
| I08 | Tasa de rechazo sobre el umbral | Gold | `SG-RECHAZO` sube a bloqueante y su umbral baja a 0,25 (v1 rechaza 3 de 8) | Bloqueada en `silver→gold`; `@1` no se publica | Resolver la cuarentena o revisar el umbral con el Data Owner (`@2` = 280.000) |
| I09 | Contrato incompatible del productor | ingesta | `ecommerce` renombra `cliente` a `client_id` sin versionar | Rechazos técnicos; publicada `@1` incompleta: 50.000 | Alias o migración (`evaluateSchemaChange`) y reentrega (`@2` = 280.000) |
| I10 | Error técnico en la normalización | Silver | La operación de normalización lanza un error | `failed`; la publicación `@1` (280.000) sigue intacta | Reintento desde el checkpoint de Bronze (`@2` = 400.000) |
| I11 | Fallo de escritura de Silver | Silver | La escritura de la versión de Silver falla (`silver-write-failure`) | `failed`; Silver y Gold vigentes intactos | Reintento desde el checkpoint de Bronze (`@2` = 400.000) |
| I12 | Fallo de publicación de Gold | publicación | La escritura atómica de Gold falla (`publish-failure`) | `failed`; el candidato `@2` consume su número; vigente `@1` | Reintento desde el checkpoint de Silver (`@3` = 400.000) |
| I13 | Checkpoint perdido o inconsistente | Silver | El checkpoint desaparece o no concuerda (`lost` o `inconsistent`) | Se descarta y se reprocesa desde Bronze; publicada `@3` = 400.000 | La idempotencia garantiza el mismo resultado |
| I14 | Columna opcional nueva (`canal`) | Bronze | El productor añade `canal` | 280.000, sin cambio de Gold | Ninguna: cambio compatible, Silver propaga la columna (recuperación `unchanged`) |
| I15 | Cambio de regla de negocio (`rules-v2`) | Silver | Importe mínimo de 50.000 | Publicada `@2` = 360.000 | Reprocesar y revisar el diff de indicadores con el Data Owner; `@1` sigue consultable (`@3` = 400.000) |
| I16 | Catálogo desactualizado | Silver | Se procesa con `cat-v1` aunque hay clientes que solo están en `cat-v2` (C99) | Publicada `@2` = 320.000 | Reprocesar con `cat-v2` (`@3` = 400.000) |
| I17 | Reproceso del lote B-2026-12-02 | Silver | Hay que reprocesar solo ese lote | Backfill publicado `@2` = 320.000 | Backfill acotado sobre el Silver completo y publicación atómica (`@3` = 400.000) |
| I18 | Exposición de un atributo restringido | publicación | `ventas_detalle` expone `email` a un consumidor sin autorización | Bloqueada en `gold→consumo`; vigente `@1` (280.000) | Quitar `email` de las columnas: `GC-CLASIFICACION` bloquea hasta entonces (`@3` = 400.000) |

## Cómo leer la tabla

- Las cifras son medidas: no se escriben a mano en la vista, que las deriva del motor. Una prueba las fija contra el catálogo (ver [pruebas.md](pruebas.md)).
- **Política**: cada incidente admite las políticas que declara `policyOptions` (`ALL` o solo `reject-affected`, `block-all` y `require-review`). La política cambia la consecuencia: I02 con
  `reject-affected` publica una versión incompleta rotulada, y con `block-all` la ejecución queda bloqueada (variante `i02-block`).
- **Publicación atómica**: en todo incidente que falla, bloquea o requiere revisión, la versión vigente anterior queda intacta y el consumidor no ve el candidato.
- **I09**: el contenido rechazado técnicamente no se conserva (solo queda la recepción con su motivo); es una decisión del escenario. Una zona de rechazo permitiría reprocesarlo sin pedir la reentrega.
- Siete incidentes son además variantes del capítulo para recorrerlos operación por operación en el reproductor y el diagrama; los dieciocho se pueden inyectar desde el catálogo de la vista.

Un incidente además de I01–I18 es la advertencia `cross-batch-business-duplicate` (VB-13), que emite el motor cuando APPEND conserva duplicados de negocio entre lotes (ver [reprocesamiento.md](reprocesamiento.md));
no es un incidente del catálogo y no cambia el resultado.
