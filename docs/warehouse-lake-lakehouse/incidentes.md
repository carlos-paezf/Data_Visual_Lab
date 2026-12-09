# Incidentes · Data Warehouse vs. Data Lake vs. Lakehouse

Catálogo de los 18 incidentes de la especificación (D.12, A11). Cada incidente tiene un efecto real en el motor: se activa con una configuración, deja
evidencia observable (contadores o estado, no solo texto), tiene un impacto y una recuperación, y el resultado de esa recuperación se OBSERVA al ejecutar
el motor. La recuperación de un incidente termina en una de tres formas: `converges` (el estado vuelve al esperado), `unavailable` (lo que se pidió ya no
existe y se informa con su motivo) o `external-recovery-required` (el motor no puede recuperarlo sin una copia externa).

- 10 (archivo referenciado inexistente) y 15 (eliminación prematura de un archivo referenciado) son `external-recovery-required`: sin una copia externa del archivo la versión que lo necesitaba no se reconstruye.
- 14 (consulta sobre una versión no disponible) es `unavailable`: la versión expiró y la consulta lo dice, no devuelve cero ni el estado vigente.
- 17 (acceso no autorizado simulado) y 18 (sobrecarga de consultas) dependen de la gobernanza y del cómputo simulados.
- Los incidentes se pueden seleccionar en el capítulo 16 (Laboratorio) y se ejecutan paso a paso: preparación, activación, evidencia, impacto, recuperación y resultado.

La tabla sale de `domain/incidents.ts`; esta prosa es manual. La prueba `tests/wll-docs.test.ts` falla si la zona generada queda vieja.

<!-- generado:incidentes:inicio -->
Zona generada desde `domain/incidents.ts` (`renderIncidentsMarkdown`) y de la ejecución real de cada incidente (`runIncident`); no la edite a mano: regénerelo con `UPDATE_WLL_DOCS=1 npx vitest run tests/wll-docs.test.ts`.

| id | clave | incidente | causa | evidencia declarada | recuperación | resultado de la recuperación |
|---:|---|---|---|---|---|---|
| 1 | `schema-incompatible-file` | Archivo con esquema incompatible | Nadie valida el esquema al escribir (schema-on-read): el productor cambió el tipo de una columna. | status = error; errorKind = schema-incompatible; ningún resultado parcial | Cuarentena: se retira el archivo incompatible de la carpeta. | `converges` |
| 2 | `corrupt-file` | Archivo corrupto simulado | Fallo del medio o escritura truncada: el contenido del objeto ya no se puede decodificar. | status = error; errorKind = corrupt-file; hasPath = true | Se reingesta el archivo desde la copia de origen (el bruto) con el mismo nombre y contenido. | `converges` |
| 3 | `duplicates` | Duplicados | Escribir objetos no valida claves: el reintento de un trabajo no es idempotente. | el total supera el esperado; verdict = divergent; duplicateKeys = 1; lakehouseAbortReason = invariant | Trabajo de corrección: se elimina la clave duplicada y se reescribe una sola vez. | `converges` |
| 4 | `over-partitioning` | Particionamiento excesivo | Se eligió como partición un atributo casi único: cada partición recibe una fila. | partitions = 40; smallFiles = 40; exploded = true; rowsPreserved = true | Se reparticiona por mes (2 particiones). | `converges` |
| 5 | `skew` | Skew (desbalance entre particiones) | La distribución de la clave no es uniforme: una partición concentra casi toda la carga. | skew (máx./mediana) por encima del umbral 4; exploded = false | Se reparticiona por mes, de distribución pareja. | `converges` |
| 6 | `small-files` | Archivos pequeños | Escrituras pequeñas y frecuentes sin compactación: cada commit añade archivos diminutos. | la consulta abre más de 20 archivos; verdict = equivalent | Compactación: reescribe los archivos pequeños en archivos de tamaño objetivo (versión nueva, mismo conjunto lógico). | `converges` |
| 7 | `stats-absent` | Estadísticas ausentes | El escritor no calculó estadísticas por grupo ni en el manifiesto. | groupsRead = 6; bytesSimulated = 288; filesSkippedByStats = 0; verdict = equivalent | Se recalculan las estadísticas (variante completa). | `converges` |
| 8 | `stale-metadata` | Metadatos desactualizados | El catálogo no se actualiza al publicar: guarda `registeredVersion` y las particiones del momento del registro. | el catálogo informa el hallazgo stale-catalog; registeredVersion = 1; currentVersion = 2; staleTotal = 280000; currentTotal > 280000 | Se vuelve a registrar la tabla en la versión vigente. | `converges` |
| 9 | `unregistered-file` | Archivo no registrado | La publicación es el intercambio del puntero `current`: escribir un objeto no lo hace parte de la tabla. | finding = file-outside-publication; tableTotal = 280000; listingTotal = 380000; orphanFiles = 1 | Limpieza de huérfanos (umbral 0 ticks): el archivo no referenciado se elimina. | `converges` |
| 10 | `dangling-reference` | Referencia a archivo inexistente (causa externa) | El almacén cambió por una causa externa (borrado manual, política de ciclo de vida del bucket): los metadatos siguen apuntando al archivo. | status = error; errorKind = missing-file; danglingReferences > 0 | Se intenta recuperar dentro del sistema (rollback a una versión previa) y, como no es posible, se restaura desde una copia EXTERNA. | `external-recovery-required` |
| 11 | `write-failure-before-commit` | Fallo de escritura antes del commit | El proceso cae entre escribir archivos y publicar la versión (I5, I6). | status = aborted; reason = failure-before-cas; orphans > 0; currentUnchanged = true; total = 280000 | Se limpian los huérfanos y se reintenta la escritura sin fallo. | `converges` |
| 12 | `writer-conflict` | Conflicto entre escritores | Concurrencia optimista: el CAS sobre `current` falla para quien publica con una base vieja. | status = aborted; reason = conflict; conflictKeys > 0; versionsAfter = 2 | B relee la versión vigente (T001 = 110000, el valor de A) y reaplica su cambio sobre la nueva base: ÚLTIMA ESCRITURA GANA. El valor de A se sobrescribe a propósito; no se fusiona. | `converges` |
| 13 | `compaction-failure` | Fallo de compactación | El trabajo de reescritura cae antes del CAS. | status = aborted; reason = failure-before-cas; orphans > 0; currentUnchanged = true; filesOpened = 6 | Se limpian los huérfanos y se repite la compactación. | `converges` |
| 14 | `version-unavailable` | Consulta sobre versión no disponible | La retención expiró la versión pedida: time travel solo llega hasta la ventana conservada. | status = unavailable; reason = expired; ni cero ni el estado vigente | Se intenta restaurar la versión expirada (rollback) y se vuelve a consultar. | `unavailable` |
| 15 | `premature-deletion` | Eliminación prematura de archivo referenciado | La limpieza no consulta las referencias de las versiones conservadas (retención mal configurada o limpieza defectuosa). | danglingReferences > 0; status = error; errorKind = missing-file; safeCleanupDeletedReferenced = 0 | Rollback dentro del sistema (falla: la versión previa usa el mismo archivo); sin copia externa no hay recuperación. | `external-recovery-required` |
| 16 | `incompatible-schema-evolution` | Evolución incompatible de esquema | Un productor quiere un cambio que no se puede aplicar sin perder información. | status = aborted; reason = schema-incompatible; versionsUnchanged = true | Se aplica un cambio compatible: añadir una columna opcional (los archivos viejos leen null). | `converges` |
| 17 | `unauthorized-access` | Acceso no autorizado simulado | Una consulta pide un atributo cuya clasificación supera la autorización del rol (minimización). | status = error; errorKind = unauthorized; auditDenied = 1; oracleVerdict = not-evaluable | Se sustituye por la consulta minimizada (agregado por ciudad), que sí cumple la política. | `converges` |
| 18 | `query-overload` | Sobrecarga de consultas | La demanda simultánea supera la concurrencia máxima y la capacidad de la cola. | rejected > 0; maxQueueDepth > 15; overloaded = true; la espera supera el servicio de una consulta | Escalado manual a 4 unidades (16 plazas). | `converges` |

**Ejecución contra el motor** (semilla 1): afirmaciones de evidencia cumplidas en la activación y en la recuperación, y resultado de la recuperación observado frente al declarado.

| id | clave | evidencia en la activación | evidencia tras recuperar | resultado de la recuperación |
|---:|---|---|---|---|
| 1 | `schema-incompatible-file` | 3/3 | 3/3 | `converges` (declarado `converges`) |
| 2 | `corrupt-file` | 3/3 | 3/3 | `converges` (declarado `converges`) |
| 3 | `duplicates` | 4/4 | 3/3 | `converges` (declarado `converges`) |
| 4 | `over-partitioning` | 4/4 | 3/3 | `converges` (declarado `converges`) |
| 5 | `skew` | 2/2 | 2/2 | `converges` (declarado `converges`) |
| 6 | `small-files` | 2/2 | 3/3 | `converges` (declarado `converges`) |
| 7 | `stats-absent` | 4/4 | 3/3 | `converges` (declarado `converges`) |
| 8 | `stale-metadata` | 5/5 | 2/2 | `converges` (declarado `converges`) |
| 9 | `unregistered-file` | 4/4 | 3/3 | `converges` (declarado `converges`) |
| 10 | `dangling-reference` | 3/3 | 3/3 | `external-recovery-required` (declarado `external-recovery-required`) |
| 11 | `write-failure-before-commit` | 5/5 | 3/3 | `converges` (declarado `converges`) |
| 12 | `writer-conflict` | 4/4 | 4/4 | `converges` (declarado `converges`) |
| 13 | `compaction-failure` | 5/5 | 3/3 | `converges` (declarado `converges`) |
| 14 | `version-unavailable` | 3/3 | 2/2 | `unavailable` (declarado `unavailable`) |
| 15 | `premature-deletion` | 4/4 | 3/3 | `external-recovery-required` (declarado `external-recovery-required`) |
| 16 | `incompatible-schema-evolution` | 3/3 | 3/3 | `converges` (declarado `converges`) |
| 17 | `unauthorized-access` | 4/4 | 4/4 | `converges` (declarado `converges`) |
| 18 | `query-overload` | 4/4 | 3/3 | `converges` (declarado `converges`) |
<!-- generado:incidentes:fin -->
