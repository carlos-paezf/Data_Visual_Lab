# Métricas · Data Warehouse vs. Data Lake vs. Lakehouse

Catálogo de métricas del dominio (D.13). Cada métrica tiene definición, unidad, alcance, fuente y limitación.

Reglas de presentación:

- «No disponible» es un valor `null` con su motivo; nunca se muestra como 0 (I17). Por ejemplo, el Lake sin formato de tabla no tiene versiones ni commits.
- Los bytes y los tiempos son SIMULADOS con los anchos declarados de la especificación; no son bytes leídos por el navegador ni se comparan con ningún producto.
- Los costos están en milli-uc enteras (unidades de costo ilustrativas): ningún precio de proveedor.
- En el perfil Warehouse el motor administra segmentos internos que no se exponen como archivos: la interfaz rotula las métricas de archivos (`physicalFiles`, `activeFiles`, `obsoleteFiles`, `orphanFiles`) como «segmentos (internos del motor)» para ese perfil, con los mismos valores; el catálogo del dominio no cambia.

La tabla sale de `domain/metrics.ts`; esta prosa es manual. La prueba `tests/wll-docs.test.ts` falla si la zona generada queda vieja.

<!-- generado:metricas:inicio -->
Zona generada desde `domain/metrics.ts` (`renderMetricsMarkdown`); no la edite a mano: regénerelo con `UPDATE_WLL_DOCS=1 npx vitest run tests/wll-docs.test.ts`.

| métrica | grupo | definición | unidad | alcance | fuente | limitación |
|---|---|---|---|---|---|---|
| Registros lógicos | storage | Filas que expone la versión vigente tras aplicar archivos de borrado. | filas | tabla | readTable (B2) | No existe para el Lake sin formato de tabla: se lee por listado y puede incluir duplicados. |
| Archivos físicos simulados | storage | Objetos de la carpeta de la tabla en el almacén, de cualquier estado. | archivos | almacén | classifyFiles (B2) | Cuenta objetos simulados, no archivos reales. |
| Archivos activos | storage | Archivos que referencia la versión vigente. | archivos | versión vigente | classifyFiles (B2) | El estado se deriva de quien consulta; no se almacena en el archivo. |
| Archivos obsoletos | storage | Archivos de versiones retenidas o expiradas que la vigente ya no usa. | archivos | almacén | classifyFiles (B2) | Un archivo retenido sigue siendo necesario para time travel. |
| Archivos huérfanos | storage | Archivos escritos que ninguna versión referencia (escrituras fallidas). | archivos | almacén | classifyFiles (B2) | Puede incluir una escritura en curso si aún no se publicó. |
| Particiones | storage | Combinaciones distintas de valores de la clave de partición en los archivos activos. | particiones | versión vigente | partitionMetrics (B1) | Sin partición declarada vale 1. |
| Bytes simulados almacenados | storage | Suma de tamaños simulados de los archivos de la versión vigente. | bytes simulados | versión vigente | FileRef.sizeBytes | Valor simulado del modelo de tamaños (D.3); no son bytes leídos por el navegador. |
| Versiones retenidas | storage | Versiones consultables por time travel. | versiones | tabla | TableMetadata.versions (B2) | Solo las retenidas: las expiradas no son consultables. |
| Archivos candidatos | query | Archivos que la planificación considera antes de podar. | archivos | consulta | ExecTrace | En Lake por listado depende de lo que la carpeta contenga. |
| Archivos descartados | query | Archivos descartados por partición o por estadísticas, sin leer datos. | archivos | consulta | ExecTrace (filesSkippedByPartition + filesSkippedByStats) | Un archivo descartado por el pie de Parquet sí se abre (véase archivos abiertos). |
| Grupos examinados | query | Grupos de filas leídos por el lector. | grupos | consulta | ExecTrace.groupsRead | En CSV y JSON cada archivo es un único grupo. |
| Columnas leídas | query | Columnas que el lector materializa. | columnas | consulta | ExecTrace.columnsRead | Sin poda de proyección se leen todas. |
| Filas leídas | query | Filas examinadas por el lector antes del filtro superior. | filas | consulta | ExecTrace.rowsExamined | Con pushdown el lector entrega menos filas al operador superior. |
| Filas devueltas | query | Filas del resultado final. | filas | consulta | ExecTrace.rowsReturned | Un resultado con agregados devuelve una fila por grupo. |
| Bytes simulados leídos | query | Bytes que el modelo de tamaños asigna a lo que el lector abre. | bytes simulados | consulta | ExecTrace.bytesSimulated | Valor simulado del modelo de tamaños (D.3); no son bytes leídos por el navegador. |
| Operaciones del plan | query | Operadores del plan ejecutado (los mismos operadores que registra la traza de ejecución). | operadores | consulta | Plan.operators | Cuenta operadores, no instrucciones de CPU. |
| Tiempo simulado | query | costo fijo + archivos abiertos × apertura + ⌈bytes simulados ÷ ancho de banda⌉ (D.11). | ms simulados | consulta | simulatedLatencyMs (compute.ts) | No es tiempo medido ni se compara con ningún producto. |
| Commits | transactions | Escrituras que publicaron una versión. | commits | tabla | CommitOutcome (B2) | El Lake sin formato de tabla no tiene commits. |
| Abortos | transactions | Escrituras que terminaron sin publicar. | abortos | tabla | CommitOutcome (B2) | Un aborto deja huérfanos hasta que se limpien. |
| Conflictos | transactions | Abortos cuya razón es `conflict` (CAS fallido o claves/archivos tocados). | conflictos | tabla | CommitOutcome.reason | La regla de conflicto es educativa; no se declara serializabilidad. |
| Reintentos | transactions | Confirmaciones tras un reintento (`retry`). | reintentos | tabla | CommitOutcome.retries | Solo cuenta reintentos con política `retry`. |
| Versiones publicadas | transactions | Versiones creadas desde el principio de la ejecución. | versiones | tabla | TableMetadata.lastVersionId | Incluye compactaciones y rollbacks. |
| Objetos catalogados | governance | Entradas del catálogo técnico. | objetos | catálogo | Catalog.entries | El catálogo técnico no es la gobernanza completa. |
| Atributos clasificados | governance | Atributos con nivel en la tabla única de clasificación. | atributos | clasificación | classification.ts | Un atributo sin clasificar se trata como el más sensible. |
| Accesos permitidos | governance | Decisiones de acceso con resultado permitido. | accesos | auditoría | AuditLog | Controles simulados. |
| Accesos rechazados | governance | Decisiones de acceso rechazadas (quedan auditadas). | accesos | auditoría | AuditLog | Controles simulados. |
| Elementos afectados por retención | governance | Objetos cuya antigüedad lógica supera la retención de su clasificación. | objetos | almacén | retentionImpact (governance.ts) | Depende del reloj lógico, no de fechas reales. |
| Costo de almacenamiento | cost | kB almacenados × precio de almacenado. | milli-uc | período | cost.ts | Unidades de costo ilustrativas; ningún precio de proveedor. |
| Costo de lectura | cost | kB leídos × precio de lectura. | milli-uc | período | cost.ts | Unidades de costo ilustrativas. |
| Costo de escritura | cost | kB escritos × precio de escritura. | milli-uc | período | cost.ts | Unidades de costo ilustrativas. |
| Costo de cómputo | cost | unidades × horas activas × precio. | milli-uc | período | cost.ts | Unidades de costo ilustrativas. |
| Costo de metadatos | cost | operaciones de metadatos × precio. | milli-uc | período | cost.ts | Unidades de costo ilustrativas. |
| Costo de transferencia | cost | kB movidos entre sistemas × precio. | milli-uc | período | cost.ts | Solo hay transferencia en la arquitectura híbrida. |

Total: 33 métricas.
<!-- generado:metricas:fin -->
