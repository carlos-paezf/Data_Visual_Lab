# Documentación del simulador Carga completa, carga incremental y captura de cambios (Fase 7)

Sexto simulador de Data Visual Lab: identificador `change-data-capture`, clase raíz `.cdc`, código en `src/simulations/change-data-capture/`. Enseña cómo se mantiene una réplica
al día a partir de una tabla operacional: carga completa (Full Load), carga incremental por cursor (marca temporal o secuencia), captura por triggers y captura de cambios
basada en el log de transacciones (CDC), con snapshot inicial, eventos de cambio, límites transaccionales, checkpoints, idempotencia, evolución de esquemas, retención del log,
recuperación y reconciliación contra un oráculo independiente. El caso base es una tabla `ventas` de 4 filas (280.000 COP) que termina en 5 filas (290.000 COP).
La fuente de verdad es el código y las pruebas; estos documentos lo describen y no lo sustituyen.

## Cómo empezar

| Si usted es… | Lea primero |
|---|---|
| Docente | [guia-docente.md](guia-docente.md), [preguntas.md](preguntas.md), [capitulos.md](capitulos.md), [cobertura-academica.md](cobertura-academica.md) |
| Quien mantiene el simulador | [arquitectura.md](arquitectura.md), [dominio.md](dominio.md), [contratos.md](contratos.md), [pruebas.md](pruebas.md) |
| Quien revisa el diseño | [especificacion.md](especificacion.md), [bitacora.md](bitacora.md), [hallazgos.md](hallazgos.md), [limitaciones.md](limitaciones.md) |

## Índice

### Diseño y arquitectura

| Documento | Contenido |
|---|---|
| [especificacion.md](especificacion.md) | Especificación normativa (secciones D, K e I y Apéndices A y B; el Apéndice A prevalece sobre el cuerpo) |
| [arquitectura.md](arquitectura.md) | Capas del módulo, puntos de extensión, candado y reglas |
| [dominio.md](dominio.md) | Modelo de dominio: origen, log, estrategias, evento, consumidor, destino, oráculo y modelo de ejecución |
| [contratos.md](contratos.md) | API pública del dominio (`runScenario`, `validateScript`, `validateConfig`, `stateAt`, `reconcile`, `metricsAt`, laboratorio), tipos, eventos, checkpoints y códigos de rechazo |

### Conceptos de datos

| Documento | Contenido |
|---|---|
| [full-load.md](full-load.md) | Carga completa: reemplazo atómico, append y truncate-insert; fallo a mitad de carga |
| [incremental.md](incremental.md) | Carga incremental por cursor, watermark, empates, transacción larga, cursor compuesto y captura por triggers |
| [cdc-log.md](cdc-log.md) | CDC basado en el log: conector, `emitMode`, cola y consumidor |
| [snapshots.md](snapshots.md) | Snapshot inicial y transición al log (`consistent-cut`, `fuzzy-*`, interrupción) |
| [eventos.md](eventos.md) | Contrato `ChangeEvent`, identidades, tiempos, operaciones del `Run` y `ConsumerLog` |
| [transacciones.md](transacciones.md) | Transacciones de origen, ROLLBACK, límite transaccional (`atomic` / `per-event`) |
| [checkpoints.md](checkpoints.md) | `connectorCheckpoint`, `consumerCheckpoint` y política de checkpoint |
| [idempotencia.md](idempotencia.md) | Semánticas de entrega, `applyPolicy`, `dedupPolicy`, versión y marcador de borrado |
| [evolucion-esquema.md](evolucion-esquema.md) | Cambios de esquema del productor y políticas del consumidor |
| [retencion.md](retencion.md) | Retención del log y distinción entre retraso recuperable y pérdida de la ventana |
| [recuperacion.md](recuperacion.md) | `recovery-required`, nuevo snapshot, reinicio del conector y guarda de progreso |
| [reconciliacion.md](reconciliacion.md) | Reconciliación por clave contra el oráculo y categorías |
| [metricas.md](metricas.md) | Cada métrica, unidad, alcance y motivo de `null` |

### Escenarios, evidencia y calidad

| Documento | Contenido |
|---|---|
| [incidentes.md](incidentes.md) | Catálogo de los 20 incidentes (tabla resumen generada desde `domain/incidents.ts`; detalle y notas manuales) |
| [escenarios.md](escenarios.md) | Guiones y cifras normativas del caso base y variantes por capítulo |
| [capitulos.md](capitulos.md) | Capítulos, vistas, variantes y preguntas (generado) |
| [guia-docente.md](guia-docente.md) | Guía docente por capítulo (generada) |
| [preguntas.md](preguntas.md) | Banco de preguntas (generado) |
| [pruebas.md](pruebas.md) | Inventario de pruebas por archivo y tipo |
| [regresion.md](regresion.md) | Regresión final de los seis simuladores (hecha) |
| [benchmarks.md](benchmarks.md) | Mediciones de motor e interfaz |
| [limitaciones.md](limitaciones.md) | Límites conocidos y diferidos |
| [cobertura-academica.md](cobertura-academica.md) | Relación con temas de la asignatura (cobertura inferida) |
| [bitacora.md](bitacora.md), [hallazgos.md](hallazgos.md) | Registro de la fase y hallazgos R1–R4 |

## Documentos generados

`guia-docente.md`, `preguntas.md` y `capitulos.md` se generan desde el código con `UPDATE_CDC_DOCS=1 npx vitest run cdc-docs` (prohibido con `CI`) y `tests/cdc-docs.test.ts` falla si quedan
desactualizados. De [incidentes.md](incidentes.md) se genera solo la tabla resumen (entre los marcadores `generado:incidentes`) con `UPDATE_CDC_DOCS=1 npx vitest run cdc-incidents-docs`, que `tests/cdc-incidents-docs.test.ts` compara con el motor; su detalle y notas, y el resto de este directorio, se mantienen a mano.

## Convenciones de cifras

Toda cifra de estos documentos sale del motor (medida ejecutando `runScenario` con la configuración indicada), de una prueba o de un documento existente. Lo que no está medido dice «pendiente de medición».
Los importes están en pesos colombianos (COP) y son sintéticos.

## Cierre de la fase

- [Informe final y veredicto](informe-final.md) · [Regresión](regresion.md) · [Benchmarks](benchmarks.md) · [Hallazgos](hallazgos.md)
