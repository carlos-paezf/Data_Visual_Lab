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
| 1 | `schema-incompatible-file` | Archivo con esquema incompatible | Nadie valida el esquema al escribir (schema-on-read): el productor cambió el tipo de una columna. | Estado de la operación: error; Tipo de error: esquema incompatible; ningún resultado parcial | Cuarentena: se retira el archivo incompatible de la carpeta. | `converges` |
| 2 | `corrupt-file` | Archivo corrupto simulado | Fallo del medio o escritura truncada: el contenido del objeto ya no se puede decodificar. | Estado de la operación: error; Tipo de error: archivo corrupto; El error indica la ruta del archivo: sí | Se reingesta el archivo desde la copia de origen (el bruto) con el mismo nombre y contenido. | `converges` |
| 3 | `duplicates` | Duplicados | Escribir objetos no valida claves: el reintento de un trabajo no es idempotente. | el total supera el esperado; Veredicto frente al oráculo: divergente del oráculo; Claves duplicadas: 1; Motivo por el que el Lakehouse aborta: regla de integridad | Trabajo de corrección: se elimina la clave duplicada y se reescribe una sola vez. | `converges` |
| 4 | `over-partitioning` | Particionamiento excesivo | Se eligió como partición un atributo casi único: cada partición recibe una fila. | Particiones: 40; Archivos pequeños: 40; Explosión de particiones: sí; Las filas se conservan: sí | Se reparticiona por mes (2 particiones). | `converges` |
| 5 | `skew` | Skew (desbalance entre particiones) | La distribución de la clave no es uniforme: una partición concentra casi toda la carga. | skew (máx./mediana) por encima del umbral 4; Explosión de particiones: no | Se reparticiona por mes, de distribución pareja. | `converges` |
| 6 | `small-files` | Archivos pequeños | Escrituras pequeñas y frecuentes sin compactación: cada commit añade archivos diminutos. | la consulta abre más de 20 archivos; Veredicto frente al oráculo: equivalente al oráculo | Compactación: reescribe los archivos pequeños en archivos de tamaño objetivo (versión nueva, mismo conjunto lógico). | `converges` |
| 7 | `stats-absent` | Estadísticas ausentes | El escritor no calculó estadísticas por grupo ni en el manifiesto. | Grupos de filas leídos: 6; Bytes SIMULADOS leídos: 288; Archivos descartados por estadísticas: 0; Veredicto frente al oráculo: equivalente al oráculo | Se recalculan las estadísticas (variante completa). | `converges` |
| 8 | `stale-metadata` | Metadatos desactualizados | El catálogo no se actualiza al publicar: guarda la versión registrada y las particiones del momento del registro. | el catálogo informa el hallazgo de catálogo desactualizado; Versión registrada en el catálogo: 1; Versión vigente de la tabla: 2; Total según la versión registrada: 280000; Total según la versión vigente: mayor que 280000 | Se vuelve a registrar la tabla en la versión vigente. | `converges` |
| 9 | `unregistered-file` | Archivo no registrado | La publicación es el intercambio del puntero `current`: escribir un objeto no lo hace parte de la tabla. | Hallazgo: archivo fuera de la publicación; Total según la tabla: 280000; Total según el listado de archivos: 380000; Archivos fuera de la publicación: 1 | Limpieza de huérfanos (umbral 0 ticks): el archivo no referenciado se elimina. | `converges` |
| 10 | `dangling-reference` | Referencia a archivo inexistente (causa externa) | El almacén cambió por una causa externa (borrado manual, política de ciclo de vida del bucket): los metadatos siguen apuntando al archivo. | Estado de la operación: error; Tipo de error: archivo ausente; Referencias a archivos inexistentes: mayor que 0 | Se intenta recuperar dentro del sistema (rollback a una versión previa) y, como no es posible, se restaura desde una copia EXTERNA. | `external-recovery-required` |
| 11 | `write-failure-before-commit` | Fallo de escritura antes del commit | El proceso cae entre escribir archivos y publicar la versión: no se pierden datos ni se publica una versión a medias. | Estado de la operación: abortada; Motivo del aborto: falla antes de confirmar; Archivos huérfanos: mayor que 0; La versión vigente no cambia: sí; Total de importe: 280000 | Se limpian los huérfanos y se reintenta la escritura sin fallo. | `converges` |
| 12 | `writer-conflict` | Conflicto entre escritores | Concurrencia optimista: el CAS sobre `current` falla para quien publica con una base vieja. | Estado de la operación: abortada; Motivo del aborto: conflicto; Claves en conflicto: mayor que 0; Versiones tras la operación: 2 | B relee la versión vigente (T001 = 110000, el valor de A) y reaplica su cambio sobre la nueva base: ÚLTIMA ESCRITURA GANA. El valor de A se sobrescribe a propósito; no se fusiona. | `converges` |
| 13 | `compaction-failure` | Fallo de compactación | El trabajo de reescritura cae antes del CAS. | Estado de la operación: abortada; Motivo del aborto: falla antes de confirmar; Archivos huérfanos: mayor que 0; La versión vigente no cambia: sí; Archivos abiertos: 6 | Se limpian los huérfanos y se repite la compactación. | `converges` |
| 14 | `version-unavailable` | Consulta sobre versión no disponible | La retención expiró la versión pedida: time travel solo llega hasta la ventana conservada. | Estado de la operación: no disponible; Motivo del aborto: versión expirada; ni cero ni el estado vigente | Se intenta restaurar la versión expirada (rollback) y se vuelve a consultar. | `unavailable` |
| 15 | `premature-deletion` | Eliminación prematura de archivo referenciado | La limpieza no consulta las referencias de las versiones conservadas (retención mal configurada o limpieza defectuosa). | Referencias a archivos inexistentes: mayor que 0; Estado de la operación: error; Tipo de error: archivo ausente; Archivos referenciados que borró la limpieza segura: 0 | Rollback dentro del sistema (falla: la versión previa usa el mismo archivo); sin copia externa no hay recuperación. | `external-recovery-required` |
| 16 | `incompatible-schema-evolution` | Evolución incompatible de esquema | Un productor quiere un cambio que no se puede aplicar sin perder información. | Estado de la operación: abortada; Motivo del aborto: esquema incompatible; Las versiones no cambian: sí | Se aplica un cambio compatible: añadir una columna opcional (los archivos viejos leen null). | `converges` |
| 17 | `unauthorized-access` | Acceso no autorizado simulado | Una consulta pide un atributo cuya clasificación supera la autorización del rol (minimización). | Estado de la operación: error; Tipo de error: acceso no autorizado; Accesos rechazados en la bitácora: 1; Veredicto del oráculo: no evaluable | Se sustituye por la consulta minimizada (agregado por ciudad), que sí cumple la política. | `converges` |
| 18 | `query-overload` | Sobrecarga de consultas | La demanda simultánea supera la concurrencia máxima y la capacidad de la cola. | Solicitudes rechazadas: mayor que 0; Profundidad máxima de la cola: mayor que 15; Sistema sobrecargado: sí; la espera supera el servicio de una consulta | Escalado manual a 4 unidades (16 plazas). | `converges` |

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
