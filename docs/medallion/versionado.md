# Versionado, Time Travel, rollback y restauración · Arquitectura Medallion

Código: `domain/versions.ts`, `domain/authority.ts`, `domain/governance.ts` (retención auditada); vistas del capítulo 11 en
`components/views/VersionViews.tsx`; contenido en `content/chapters/ch11.ts`.

## Principio

Una versión publicada es **inmutable**. El almacén (`LakeState`) conserva Bronze (solo crece: cada versión es un prefijo de la
siguiente), las versiones del catálogo (`cat-v1`, `cat-v2`), las versiones de Silver y las versiones de cada producto de Gold. Cada versión de Gold
tiene un **manifiesto** que registra de qué se produjo.

## Manifiesto (`Manifest`)

`productVersion`, `runId`, `silverVersion`, `bronzeVersion`, `catalogVersion`, `rulesVersion`, `contractVersions`, `contributingRecordIds`,
`publishedAt`, `times`, `datasetVersions` y `restoredFrom`. Los **cuatro tiempos** (`ManifestTimes`) están separados: tiempo del dato
(rango de fechas de venta), de ingestión, de procesamiento y de publicación. Son instantes simulados (minutos desde el inicio del
escenario), no relojes reales. Las versiones de dataset (Bronze, catálogo, Silver) se separan de las versiones de contrato.

Estados de publicación (`PublicationState`): `computed`, `candidate`, `published`, `blocked`, `failed`, `superseded`. Decisión del
escenario: los candidatos `failed` o `blocked` **consumen su número de versión**; las versiones no se renumeran ni se borran. En el
escenario `publish-recovery` el reproceso fallido es `@2` y el reintento publica `@3`.

## Cuatro operaciones distintas

| Operación | Función | Crea versión | Mueve el puntero | Qué deja |
|---|---|---|---|---|
| Consulta histórica (Time Travel) | `goldAt(state, producto, n)` | No | No | Nada: es solo lectura |
| Restauración | `restoreVersion` | **Sí** (copia con `restoredFrom`) | Sí, a la copia | Acción `restore` con responsable, motivo y evidencia; la versión copiada queda intacta |
| Rollback | `rollbackPublication` | No | Sí, a una versión `superseded` | Acción `rollback` con `from` y `to`; no crea versiones |
| Reproceso | `runPipeline` (ver [reprocesamiento.md](reprocesamiento.md)) | Sí, con datos nuevos | Sí, si publica | Nueva ejecución en el historial |

Un retroceso de la animación (la posición `stateAt(run, position)`) es un cuarto sentido de «volver atrás» y es **pedagógico**: reconstruye lo
que se mostraba y no toca el lago.

Con el caso: `ventas_por_ciudad@1` = 280.000, `@2` = 400.000, `@3` = 420.000 (vigente). Consultar `@1` devuelve 280.000 y el puntero sigue en
`@3`. Restaurar `@2` crea `@4` con el contenido de `@2` (400.000), supersede `@3` y deja `@2` intacta. El rollback a `@2` deja el puntero en `@2`
sin crear versión.

### Condiciones de las operaciones

- `rollbackPublication`: el destino debe existir, no ser ya la vigente, no estar purgado y ser una versión que **ya estuvo publicada** (`superseded`).
- `restoreVersion`: el origen debe existir, no estar purgado y ser `superseded` o `published`.
- Ambas exigen **responsable con autoridad** (`canPerform`: Data Owner, Data Steward o Data Engineer), **motivo** no vacío e instante válido; si no, devuelven `error`
  y no cambian el estado. La interfaz del capítulo 11 usa un actor de demostración (`data-owner`).
- Cada acción se registra como `LakeAction` (`ACT-001`, …) con evidencia (id y hash del contenido).

## Retención

`applyRetention(state, keepLast)` conserva el **contenido** de las últimas N versiones de Silver y de cada producto de Gold. Las anteriores quedan
`purged`: se mantienen el manifiesto y la identidad y se pierden filas, resumen y comprobaciones. Reglas:

- la versión publicada vigente (y la de Silver de la que depende) nunca se purga;
- los indicadores de una versión purgada son `null` con el motivo «Contenido purgado por la política de retención», nunca 0;
- no se puede restaurar ni hacer rollback a una versión purgada;
- una ejecución nueva no reutiliza un Silver purgado: se recalcula;
- Bronze no se toca: su eliminación parcial es una acción de gobernanza explícita (ver [gobernanza.md](gobernanza.md)).

`applyLayerRetention` (en `governance.ts`) es la versión **auditada**: por capa (`silverKeepLast`, `goldKeepLast`), exige autoridad
`retention-purge` (Data Owner, Data Custodian o Data Engineer) y registra una acción con la lista de versiones purgadas y sus hashes.
El capítulo 11 usa `applyRetention` sobre una copia de v3 con `keepLast = 2` y `keepLast = 1`.

## Línea de tiempo del puntero

`publicationTimeline(state, producto)` ordena por instante los eventos `publish`, `restore` y `rollback`; `publishedAtTime(state, producto, tick)` responde qué versión
estaba vigente en un instante. La vista de acciones del capítulo 11 los muestra junto con el efecto medido de cada operación (versiones existentes, puntero, acción registrada).

## Qué NO modela

Se declara en el capítulo 11 y en [limitaciones.md](limitaciones.md): las versiones `@n` son manifiestos propios del simulador y no
instantáneas de Delta Lake o Iceberg, donde el número lo asigna el motor y la sintaxis de Time Travel cambia; la ventana consultable de un motor real está acotada por la
retención y la limpieza de archivos (`VACUUM`), y Time Travel no sustituye a una copia de respaldo; las operaciones de restauración y rollback del capítulo se
calculan sobre una copia del lago.
