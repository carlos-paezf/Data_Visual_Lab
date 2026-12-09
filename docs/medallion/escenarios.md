# Escenarios · Arquitectura Medallion

Generado desde `state/scenarios.ts` (registro), `domain/scenarios.ts` (escenarios de dominio) y `content/chapters/*.ts` (escenarios propios de cada capítulo). No lo edite a mano:
regénerelo con `UPDATE_MED_DOCS=1 npx vitest run medallion-docs`. Un escenario es una función **pura y determinista** que devuelve `{ state, run }`: el estado del lago y la ejecución que se reproduce paso a paso. No hay datos aleatorios ni reloj real (el laboratorio usa `shared/random` con semilla; ver [dominio.md](dominio.md)).

Total: **60 escenarios** registrados. La tabla se obtiene ejecutando el motor con las opciones por defecto de cada escenario; las columnas «Silver» muestran aceptadas/originales/rechazadas/duplicados/retenidas de la versión de Silver de la ejecución.
«Publicado» es la versión vigente de `ventas_por_ciudad` y su total en COP tras la ejecución (— si no hay publicación); «Calidad» es el `qualityStatus` de esa versión.

La relación entre capítulos, variantes y escenarios está en [capitulos.md](capitulos.md).

## Escenarios base

Son los del dominio (`domain/scenarios.ts`), los que recorren el hilo del caso (ver [dominio.md](dominio.md)): `v1`, `v2`, `v3`, `v3-retry`, `strict`, `exception`, `publish-failure`, `publish-recovery`, `non-idempotent`, `only-ingest-unprotected`, `only-append-unprotected`. Los demás son escenarios propios de un capítulo (`chNN-…`).

## Inventario completo

| Id | Tipo | Resultado | Silver | Publicado | Calidad | Descripción |
|---|---|---|---|---|---|---|
| `v1` | initial | published | 4/8/3/1/0 | @1 · 280.000 | ok | v1 · ocho ventas, Silver 4/3/1, ventas_por_ciudad@1 (280.000) |
| `v2` | reprocess | published | 6/8/1/1/0 | @2 · 400.000 | ok | v2 · reproceso con COR-001 y cat-v2, @2 (400.000) |
| `v3` | incremental | published | 7/9/1/1/0 | @3 · 420.000 | ok | v3 · ingestión incremental de R09, @3 (420.000) |
| `v3-retry` | retry | unchanged | 7/9/1/1/0 | @3 · 420.000 | ok | v3 · reentrega de EV-0009 (420.000 con idempotencia) |
| `strict` | initial | blocked | 0/8/3/1/4 | — | — | v1 con política block-all: bloqueo sin publicación |
| `exception` | initial | published | 5/8/2/1/0 | @1 · 320.000 | with-exceptions | v1 con la concesión GR-001 (excepción autorizada, 320.000) |
| `publish-failure` | reprocess | failed | 6/8/1/1/0 | @1 · 280.000 | ok | v2 con fallo de publicación: la versión @1 sigue vigente |
| `publish-recovery` | retry | published | 6/8/1/1/0 | @3 · 400.000 | ok | reintento tras el fallo de publicación (reanuda desde el checkpoint) |
| `non-idempotent` | retry | published | 8/10/1/1/0 | @4 · 440.000 | ok | v3 sin protecciones de idempotencia (440.000) |
| `only-ingest-unprotected` | retry | unchanged | 7/10/1/2/0 | @3 · 420.000 | ok | v3 sin idempotencia en la ingestión, con escritura merge (420.000) |
| `only-append-unprotected` | retry | unchanged | 7/9/1/1/0 | @3 · 420.000 | ok | v3 con idempotencia en la ingestión y escritura append (420.000) |
| `ch06-contratos-v2` | initial | published | 4/8/3/1/0 | @1 · 280.000 | ok | v1 con rules-v2 y contratos 2.0: las ocho ventas bajo la versión nueva |
| `ch07-sin-evidencia` | initial | blocked | 0/8/7/1/0 | — | — | v1 sin la entrega del catálogo: la condición bloqueante de catálogo queda sin evidencia |
| `ch08-correccion` | reprocess | published | 5/8/2/1/0 | @2 · 320.000 | ok | v1 y reproceso con la corrección COR-001 (sin el catálogo nuevo) |
| `ch08-catalogo` | reprocess | published | 5/8/2/1/0 | @2 · 360.000 | ok | v1 y reproceso con la nueva versión del catálogo (sin la corrección) |
| `ch10-canal` | initial | published | 4/8/3/1/0 | @1 · 280.000 | ok | v1 con la columna opcional canal añadida por el productor (I14) |
| `ch10-renombre` | initial | published | 1/3/2/0/0 | @1 · 50.000 | warnings | v1 con cliente renombrado a client_id por el productor, sin versionar el contrato (I09) |
| `ch11-retention-2` | incremental | published | 7/9/1/1/0 | @3 · 420.000 | ok | v3 con retención simulada de las dos últimas versiones |
| `ch11-retention-1` | incremental | published | 7/9/1/1/0 | @3 · 420.000 | ok | v3 con retención simulada de la última versión |
| `ch12-backfill-batch` | backfill | published | 5/8/2/1/0 | @3 · 360.000 | ok | v2 con Backfill del lote B-2026-12-02 y rules-v2 (replace-partition) |
| `ch12-backfill-merge` | backfill | unchanged | 6/8/1/1/0 | @2 · 400.000 | ok | v2 con Backfill del lote B-2026-12-02 y rules-v2 (merge) |
| `ch12-backfill-dates` | backfill | unchanged | 6/8/1/1/0 | @2 · 400.000 | ok | v2 con Backfill por fechas de venta (2026-12-03) y rules-v2 |
| `ch13-purgado` | reprocess | published | 6/8/1/1/0 | @2 · 400.000 | ok | v2 con la retención por capa aplicada (Silver y Gold conservan la última versión) |
| `ch14-retencion` | reprocess | published | 6/8/1/1/0 | @2 · 400.000 | ok | v2 con la eliminación controlada de atributos restringidos de Bronze y la retención por capa (Silver y Gold: última versión) |
| `ch14-i18` | reprocess | blocked | 6/8/1/1/0 | @1 · 280.000 | ok | v1 vigente y reproceso v2 con ventas_detalle configurado para exponer email (I18) |
| `ch15-i01` | initial | published | 3/6/2/1/0 | @1 · 225.000 | warnings | I01 · Entrega truncada |
| `ch15-i01-recup` | retry | published | 4/8/3/1/0 | @2 · 280.000 | ok | I01 · recuperación |
| `ch15-i02` | initial | published | 4/5/1/0/0 | @1 · 280.000 | warnings | I02 · Fuente stores indisponible |
| `ch15-i02-recup` | retry | published | 4/8/3/1/0 | @2 · 280.000 | ok | I02 · recuperación |
| `ch15-i03` | initial | published | 3/8/4/1/0 | @1 · 225.000 | warnings | I03 · Venta sin identificador de cliente |
| `ch15-i03-recup` | retry | unchanged | 3/8/4/1/0 | @1 · 225.000 | warnings | I03 · recuperación |
| `ch15-i04` | initial | published | 3/8/4/1/0 | @1 · 205.000 | warnings | I04 · Importe no numérico |
| `ch15-i04-recup` | retry | unchanged | 3/8/4/1/0 | @1 · 205.000 | warnings | I04 · recuperación |
| `ch15-i05` | initial | published | 4/8/3/1/0 | @1 · 280.000 | ok | I05 · Reentrega de un evento |
| `ch15-i05-recup` | retry | unchanged | 4/8/3/1/0 | @1 · 280.000 | ok | I05 · recuperación |
| `ch15-i06` | initial | published | 4/9/3/2/0 | @1 · 280.000 | warnings | I06 · Misma transacción por dos fuentes |
| `ch15-i06-recup` | retry | unchanged | 4/9/3/2/0 | @1 · 280.000 | warnings | I06 · recuperación |
| `ch15-i07` | initial | published | 4/9/4/1/0 | @1 · 280.000 | warnings | I07 · Cliente inexistente |
| `ch15-i07-recup` | retry | unchanged | 4/9/4/1/0 | @1 · 280.000 | warnings | I07 · recuperación |
| `ch15-i08` | initial | blocked | 4/8/3/1/0 | — | — | I08 · Tasa de rechazo sobre el umbral |
| `ch15-i08-recup` | retry | published | 4/8/3/1/0 | @2 · 280.000 | ok | I08 · recuperación |
| `ch15-i09` | initial | published | 1/3/2/0/0 | @1 · 50.000 | warnings | I09 · Contrato incompatible del productor |
| `ch15-i09-recup` | retry | published | 4/8/3/1/0 | @2 · 280.000 | ok | I09 · recuperación |
| `ch15-i10` | reprocess | failed | — | @1 · 280.000 | ok | I10 · Error técnico en la normalización |
| `ch15-i10-recup` | retry | published | 6/8/1/1/0 | @2 · 400.000 | ok | I10 · recuperación |
| `ch15-i11` | reprocess | failed | — | @1 · 280.000 | ok | I11 · Fallo de escritura de Silver |
| `ch15-i11-recup` | retry | published | 6/8/1/1/0 | @2 · 400.000 | ok | I11 · recuperación |
| `ch15-i12` | reprocess | failed | 6/8/1/1/0 | @1 · 280.000 | ok | I12 · Fallo de publicación de Gold |
| `ch15-i12-recup` | retry | published | 6/8/1/1/0 | @3 · 400.000 | ok | I12 · recuperación |
| `ch15-i13` | retry | published | 6/8/1/1/0 | @3 · 400.000 | ok | I13 · Checkpoint perdido o inconsistente |
| `ch15-i14` | initial | published | 4/8/3/1/0 | @1 · 280.000 | ok | I14 · Columna opcional nueva (canal) |
| `ch15-i14-recup` | retry | unchanged | 4/8/3/1/0 | @1 · 280.000 | ok | I14 · recuperación |
| `ch15-i15` | reprocess | published | 5/8/2/1/0 | @2 · 360.000 | ok | I15 · Cambio de regla de negocio (rules-v2) |
| `ch15-i15-recup` | retry | published | 6/8/1/1/0 | @3 · 400.000 | ok | I15 · recuperación |
| `ch15-i16` | reprocess | published | 5/8/2/1/0 | @2 · 320.000 | ok | I16 · Catálogo desactualizado |
| `ch15-i16-recup` | reprocess | published | 6/8/1/1/0 | @3 · 400.000 | ok | I16 · recuperación |
| `ch15-i17` | backfill | published | 5/8/2/1/0 | @2 · 320.000 | ok | I17 · Reproceso del lote B-2026-12-02 |
| `ch15-i17-recup` | retry | published | 6/8/1/1/0 | @3 · 400.000 | ok | I17 · recuperación |
| `ch15-i18` | reprocess | blocked | 6/8/1/1/0 | @1 · 280.000 | ok | I18 · Exposición de un atributo restringido |
| `ch15-i18-recup` | reprocess | published | 6/8/1/1/0 | @3 · 400.000 | ok | I18 · recuperación |

Notas de lectura:

- **Resultado** es el `RunOutcome`: `published`, `unchanged`, `blocked`, `review-required` o `failed`. Un `failed` conserva la publicación anterior (la columna «Publicado» muestra la versión que sigue vigente).
- **Calidad** es el `qualityStatus` del producto: `ok`, `warnings`, `with-exceptions`, `blocked` o `failed`. Una versión incompleta (fuentes ausentes) se rotula en la cobertura declarada (`Completeness`), no se oculta.
- Los escenarios `ch15-iNN` inyectan el incidente `INN` y `ch15-iNN-recup` aplica su recuperación; ver [incidentes.md](incidentes.md).
- Las variantes del laboratorio (capítulo 16) no figuran aquí: se generan a partir de los parámetros y de los presets (ver [dominio.md](dominio.md) y la sección del capítulo 16 en [guia-docente.md](guia-docente.md)).
- El registro (`state/scenarios.ts`, `scenarioSpec`) devuelve `undefined` para un identificador desconocido y no ejecuta código de usuario.

