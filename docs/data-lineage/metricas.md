# Métricas · Data Lineage

Catálogo de métricas del dominio (`domain/metrics.ts`). Cada métrica tiene definición, unidad, alcance, fuente y limitación, y se calcula leyendo solo la ejecución del pipeline (`PipelineRun`): no importa el motor ni las consultas.

Reglas de presentación:

- «No disponible» es un valor `null` con su motivo; nunca se muestra como 0 (I14).
- Hay tres grupos: `rows` (conteos de filas por disposición), `graph` (nodos y aristas del linaje emitido, por estado y por tipo) y `runs` (ejecuciones).
- Confirmado no significa correcto: significa que una ejecución emitió la arista. Las aristas declaradas, inferidas o desconocidas no se cuentan como confirmadas.
- Los datos son sintéticos (ventas en COP); las cifras salen de la ejecución del motor, nunca se escriben a mano.

La tabla sale de `domain/metrics.ts`; esta prosa es manual. La prueba `tests/dl-docs.test.ts` falla si la zona generada queda vieja.

<!-- generado:metricas:inicio -->
Zona generada desde `domain/metrics.ts` (`METRIC_CATALOG`); no la edite a mano: regénerelo con `UPDATE_DL_DOCS=1 npx vitest run tests/dl-docs.test.ts`.

| métrica | grupo | definición | unidad | alcance | fuente | limitación |
|---|---|---|---|---|---|---|
| Filas de origen | rows | Filas de la última versión de Ventas. | filas | fuente | versions[ventas.transacciones].rowCount | Cuenta la fuente tal como llega, con rechazadas, duplicadas y huérfanas. |
| Rechazadas | rows | Filas que la regla de validación excluye. | filas | última época con ejecuciones | OpRecord.rejected (validate) | Si la validación falla no hay conteo: se informa el motivo. |
| Duplicadas | rows | Filas que la deduplicación excluye en favor de otra con la misma clave. | filas | última época con ejecuciones | OpRecord.duplicates (dedupe) | Un duplicado contradictorio también cuenta aquí y se señala aparte en la evidencia. |
| Huérfanas | rows | Filas válidas sin pareja en la dimensión. | filas | última época con ejecuciones | OpRecord.orphans (join) | Una fila rechazada por la regla no es huérfana (disposición única). |
| Filas por multiplicidad del join | rows | Filas de Silver adicionales por claves repetidas en la dimensión (fan-out declarado). | filas | última época con ejecuciones | OpRecord.fanOutExtra (join) | Es la única forma en que una fila de origen aporta más de una vez (I2). |
| Filas de Silver | rows | Filas de la última versión de Silver. | filas | última época con ejecuciones | versions[silver.ventas].rowCount | Incluye la multiplicidad del join. |
| Grupos de Gold | rows | Filas (ciudades) de la última versión de Gold. | grupos | última época con ejecuciones | versions[gold.ventas_ciudad].rowCount | Un grupo sin filas no existe: no se muestra como 0. |
| Nodos emitidos | graph | Nodos de tabla, columna, ejecución, regla y versión del linaje emitido. | nodos | ejecución completa | emitted.nodes | Los nodos de registro se materializan bajo demanda y no se cuentan aquí. |
| Aristas emitidas | graph | Aristas de tabla, columna y ejecución del linaje emitido. | aristas | ejecución completa | emitted.edges | No incluye las aristas de registro (véase recordEdges). |
| Aristas confirmadas | graph | Aristas con evidencia vigente de una ejecución. | aristas | ejecución completa | emitted.edges[status] | Confirmado no significa correcto: significa que una ejecución lo emitió. |
| Aristas declaradas | graph | Aristas que solo figuran en el catálogo. | aristas | ejecución completa | emitted.edges[status] | Las aristas declaradas no se cuentan como confirmadas (I4). |
| Aristas inferidas | graph | Aristas derivadas por una heurística declarada. | aristas | ejecución completa | emitted.edges[status] | Nunca entran en las contribuciones. |
| Aristas desconocidas | graph | Aristas sin ninguna evidencia, hacia un nodo desconocido. | aristas | ejecución completa | emitted.edges[status] | Desconocido no es cero: indica falta de evidencia. |
| Aristas de valor | graph | Aristas que aportan valor a la salida. | aristas | ejecución completa | emitted.edges[kind] | Solo estas contribuyen al valor de una celda (I6). |
| Aristas de control | graph | Reglas o parámetros que deciden qué filas pasan. | aristas | ejecución completa | emitted.edges[kind] | No aportan valor. |
| Aristas de filtrado | graph | Columnas usadas en un predicado. | aristas | ejecución completa | emitted.edges[kind] | No aportan valor salvo que también sean de valor. |
| Aristas de integración | graph | Claves de join o de agrupación. | aristas | ejecución completa | emitted.edges[kind] | Asignan filas a grupos; no aportan valor. |
| Aristas de ejecución | graph | Versión consumida y producida por cada ejecución. | aristas | ejecución completa | emitted.edges[kind] | Solo documentan qué ejecución produjo qué versión. |
| Aristas informativas | graph | Relaciones de evidencia (rechazada, duplicada, huérfana…). | aristas | ejecución completa | emitted.edges[kind] | Nunca son contribuyentes. |
| Discrepancias de catálogo | graph | Aristas con discrepancia entre el catálogo y la ejecución. | aristas | ejecución completa | emitted.edges[discrepancy] | La discrepancia indica catálogo desactualizado o evidencia perdida, no un error del motor. |
| Aristas de registro (procedencia) | graph | Pares (fila de salida, fila de entrada) por papel, desde la procedencia por fila. | aristas | ejecución completa | provenance[roleMasks] | Se materializan bajo demanda; esta cifra es un conteo, no una lista. |
| Ejecuciones | runs | Ejecuciones registradas de todas las épocas. | ejecuciones | ejecución completa | runs | Incluye las omitidas y las fallidas. |
| Ejecuciones exitosas | runs | Ejecuciones con estado `succeeded`. | ejecuciones | ejecución completa | runs[status] | Una ejecución exitosa puede no haber emitido evidencia (evidencePresent). |
| Ejecuciones fallidas | runs | Ejecuciones con estado `failed`. | ejecuciones | ejecución completa | runs[status] | El motivo está en OpRecord.reason (enumeración, sin valores). |
| Ejecuciones omitidas | runs | Ejecuciones con estado `skipped` (p. ej. `upstream-failed`). | ejecuciones | ejecución completa | runs[status] | Una omitida no produjo versión: su salida conserva la anterior. |
| Ejecuciones sin evidencia | runs | Ejecuciones con `evidencePresent = false`. | ejecuciones | ejecución completa | runs[evidencePresent] | Sus aristas pasan a declaradas o desconocidas. |
| Ejecuciones con lecturas no declaradas | runs | Ejecuciones con `readsComplete = false` (dependencia oculta posible). | ejecuciones | ejecución completa | runs[readsComplete] | Si no se declara lo que se leyó, el impacto efectivo puede exceder al potencial. |
| Versiones de datasets | runs | Versiones registradas de todos los datasets. | versiones | ejecución completa | versions | Una versión nueva solo existe si cambió el contenido (A7). |
| Productos desactualizados | runs | Datasets cuya entrada registrada tiene una versión más reciente sin reprocesar. | datasets | ejecución completa | staleDatasets() | Se deriva de las versiones; no se almacena en la ejecución. |

Total: 29 métricas.
<!-- generado:metricas:fin -->
