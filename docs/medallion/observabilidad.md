# Observabilidad y resiliencia · Arquitectura Medallion

Código: `domain/metrics.ts` (`runMetrics`, `lakeMetrics`), `domain/incidents.ts`, `domain/pipeline.ts` (checkpoints, incidentes de la ejecución); vista del capítulo 15 en
`components/views/ObservabilityView.tsx`. Las cifras se derivan del motor: no hay números escritos a mano en la vista.

## Regla central: no disponible es `null` con motivo, nunca 0

Una métrica (`Metric`) es `{ value: number | null, reason? }`. Un `0` solo se devuelve cuando el dato **existe** y vale 0; si no hay resultado, `value` es `null` y `reason` explica por qué. Un 0 se
leería como «no hubo ventas» cuando en realidad no hubo resultado. La interfaz muestra «no disponible» y el motivo (bajo el candado de Evaluación el motivo se enmascara).

## Métricas de una ejecución (`RunMetrics`)

| Métrica | Qué cuenta | Cuándo es `null` |
|---|---|---|
| `received`, `persisted` | Registros recibidos y persistidos en Bronze por la ingestión | Si la ejecución falló antes de la ingestión (petición o configuración inválida) |
| `evaluated`, `accepted`, `rejected`, `duplicates` | Registros de Silver: evaluados, aceptados, rechazados, duplicados excedentes | Ejecución fallida, bloqueada o en revisión; sin versión de Silver |
| `goldRows`, `goldTotal`, `goldAverage` | Filas, total y promedio de `ventas_por_ciudad` | Ejecución sin resultado publicable; sin transacciones |
| `coverage` | Aceptados / originales | Ejecución sin resultado |
| `gatesBlocked` | Gates con decisión `blocked` o `review-required` | Ejecución fallida (puede que no se evaluaran todos) |
| `checkpoints` | Checkpoints que dejó la ejecución | Nunca: 0 es un hecho registrado |
| `crossBatchDuplicates` | Duplicados de negocio entre lotes del Silver usado (advertencia) | Ejecución fallida |

Con el caso, v1 mide: recibidos 8, persistidos 8, evaluados 8, aceptados 4, rechazados 3, duplicados 1, filas de Gold 3, total 280.000, promedio 70.000, cobertura 0,5, gates bloqueados 0 y
4 checkpoints. El total 280.000 es el resumen derivado de las tres ciudades (no una cuarta ciudad).

## Métricas del lago (`LakeMetrics`)

Conteos registrados (0 es real): filas de Bronze, recepciones, entregas duplicadas, versiones por capa, productos publicados, productos incompletos con publicación vigente, productos sin publicar,
ejecuciones fallidas, reintentos y checkpoints. Con `null` y motivo cuando no hay publicación: `publicationAgeMinutes` (**estimación** en minutos simulados) y `lineageAvailable` (proporción de
registros contribuyentes de la publicación vigente con camino **confirmado** hasta Bronze). La vista rotula lo estimado como estimado.

## Checkpoints

Cada capa deja un `Checkpoint` (`bronze`, `silver`, `gold`, `publish`) con ejecución, versión, instante, validez y huella de configuración. Sirven para la reanudación (ver
[reprocesamiento.md](reprocesamiento.md)): un checkpoint inválido o con otra huella se descarta y el trabajo se rehace desde Bronze, con el mismo resultado.

## Advertencia frente a incidente

Cada incidente registrado en la ejecución (`RunIncident`) lleva código, capa, severidad y consecuencia. Una **advertencia** (`warning`, p. ej. `cross-batch-business-duplicate`) no cambia el resultado ni
el gate; un **incidente** sí (fallo, bloqueo, publicación incompleta). La vista clasifica cada registro de la ejecución así (`obs:severity`).

## Resiliencia: publicación atómica

Gold se calcula como candidato y la publicación vigente solo cambia si el gate `gold→consumo` autoriza y la escritura termina. Un fallo, un bloqueo o una revisión **no cambian** la versión que ve el consumidor.
Un candidato fallido o bloqueado consume su número de versión. Con I12 (fallo de publicación sobre el reproceso v2) la versión `@1` (280.000) queda vigente; el reintento reanuda desde el checkpoint de Silver y
publica `@3` (400.000, porque el candidato fallido consumió `@2`). Con I10 e I11 la falla ocurre antes y el reintento recalcula desde el checkpoint de Bronze.

El catálogo completo, con su causa, capa, política y resultado medido por incidente, está en [incidentes.md](incidentes.md).

## Qué no es

Una selección de incidentes del anexo D.3, no un simulador de operaciones: no hay planificadores, alertas, trazas distribuidas, SLA reales ni paneles de infraestructura; los tiempos son instantes simulados.
Ver [limitaciones.md](limitaciones.md).
