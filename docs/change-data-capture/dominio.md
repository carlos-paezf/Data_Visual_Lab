# Dominio · Carga completa, carga incremental y CDC

Resumen del modelo de dominio de `src/simulations/change-data-capture/domain/`. La definición normativa está en [especificacion.md](especificacion.md) (secciones D, K, I y Apéndice A, que prevalece);
este documento la resume y remite al código. No importa React ni otros simuladores; solo `src/shared/random` (generador con semilla del laboratorio).

## Modelo de ejecución

Sin reloj de eventos discretos ni `Kernel`: el motor es un conjunto de funciones puras sobre un guion declarativo.

```
runScenario(script: SourceScript, config: PipelineConfig, hooks?) → Run
```

- `Run.operations` es la secuencia inmutable de operaciones observables (un paso lógico = una operación). Cada una lleva un **delta tipado**; el motor guarda un keyframe cada 256 operaciones (`KEYFRAME_EVERY`).
- `stateAt(run, k)` devuelve el estado tras aplicar `k` operaciones y es igual a reproducir desde el inicio (`replayState`): invariantes I11 e I12.
- El tiempo es un **reloj virtual entero en ms** (`at`); la velocidad de reproducción no lo afecta.
- La ejecución es síncrona y completa antes de crear el controlador de reproducción; no hay Web Workers (A10).
- La misma entrada produce el mismo `Run` (I13) y guion, log y eventos emitidos están congelados (I14).

## Origen operacional

Tabla única `ventas` con clave de negocio `txn`, `cliente`, `importe` (entero COP), `updated_at` (ms virtual truncado a la resolución del origen, 1 ms por defecto), `row_version` (por fila: 1 al insertar, +1 por UPDATE
confirmado, 1 tras reinsertar) y `change_seq` (secuencia **global** asignada a cada sentencia, no al commit, A3). El estado confirmado solo cambia en el COMMIT (lectura confirmada); un ROLLBACK no lo altera (I2a).

Estado inicial del guion base (`BASE_SCRIPT`, todo confirmado antes del log): T001/C01/100000, T002/C02/50000, T003/C01/75000, T007/C03/55000 → 4 filas, 280.000 COP. Secuencia base:

| Commit | Sentencias | Total confirmado |
|---|---|---:|
| C101 | INSERT T008 = 20000 (C04) | 300.000 |
| C102 | UPDATE T002 50000 → 65000 | 315.000 |
| C103 | DELETE T003 | 240.000 |
| C104 | UPDATE T001 100000 → 110000; INSERT T009 = 40000 (C02), **una** transacción | 290.000 |

Detalle de guiones y cifras: [escenarios.md](escenarios.md). Transacciones, ROLLBACK y límites: [transacciones.md](transacciones.md).

## Log de transacciones

Cada sentencia y cada fin de transacción producen un `LogRecord` con `lsn` entero, **sintético y consecutivo** (1, 2, 3…) en orden de escritura. Es una convención del motor: en motores reales la posición es opaca (el LSN de PostgreSQL
es un desplazamiento en bytes del WAL) y no se puede restar para contar eventos. Tipos: `BEGIN`, `INSERT`, `UPDATE`, `DELETE`, `COMMIT`, `ROLLBACK`; los registros de datos llevan `before` completo (equivalente a `REPLICA IDENTITY FULL`; la capacidad
`beforeImage: 'key-only'` entrega solo la clave) y `after`. Las sentencias de transacciones abortadas **sí** aparecen en el log, seguidas de `ROLLBACK`. BEGIN es una simplificación: el WAL de PostgreSQL no tiene un registro BEGIN propio.
Con el guion base el log tiene 13 registros (C101 = 1–3, C102 = 4–6, C103 = 7–9, C104 = 10–13); con A201, A201 ocupa 7–9 y C103 y C104 se desplazan (A13). Ver [cdc-log.md](cdc-log.md) y [retencion.md](retencion.md).

## Estrategias

Todas observan el mismo guion y el mismo corte lógico (`cut = { at }`; pertenecen al corte las transacciones con `endAt ≤ at`; por defecto, el `endAt` de la última transacción, `defaultCutAt`).

| Estrategia (`strategy`) | Qué hace | Documento |
|---|---|---|
| `full-load` | Snapshot consistente (`asOf`) y escritura `atomic-replace`, `append` o `truncate-insert` | [full-load.md](full-load.md) |
| `incremental` | `SELECT … WHERE <cursor> > :watermark` con cursor `timestamp`, `sequence` o `composite` | [incremental.md](incremental.md) |
| `trigger` | Trigger escribe en `ventas_changes` dentro de la transacción; se consulta por `change_seq` | [incremental.md](incremental.md) |
| `log-cdc` | Conector lee el log desde su checkpoint, emite eventos a una cola y un consumidor los aplica | [cdc-log.md](cdc-log.md) |

## Destino y consumidor

Destino `ventas_replica` (filas vigentes por clave, multiconjunto en `append`), metadatos por clave (**marcador de borrado** `deleteMarker`, A11), checkpoint persistido y log de efectos; el destino tiene su propio commit.
Políticas del consumidor: `applyPolicy`, `dedupPolicy`, `txBoundary`, `checkpointPolicy`, `schema`, `capacity` y `crash`. Ver [idempotencia.md](idempotencia.md), [transacciones.md](transacciones.md), [checkpoints.md](checkpoints.md) y [evolucion-esquema.md](evolucion-esquema.md).
La cola modela una sola partición: el orden por clave se garantiza solo por la política de aplicación, no por el transporte.

## Oráculo independiente (`domain/reference.ts`)

Reconstruye el estado esperado aplicando solo las transacciones confirmadas con `endAt ≤ cut.at`, por orden de `endAt` (desempate: orden del guion), sin usar log, conector, checkpoint ni funciones del consumidor. Define sus propios tipos de entrada,
estructuralmente compatibles con `SourceScript`. Lo implementó un agente distinto del que implementó el motor. Expone `expectedState`, `compareWithExpected` y `checkAtomicity`. La reconciliación y las métricas de divergencia se calculan siempre contra él:
ver [reconciliacion.md](reconciliacion.md).

## Retención, recuperación e incidentes

Ver [retencion.md](retencion.md), [recuperacion.md](recuperacion.md) e [incidentes.md](incidentes.md). Los incidentes 1 a 18 son los de la tabla original de D.12. Los incidentes 19 (reinicio del conector con re-captura) y 20 (fallo a mitad de una carga completa) los añadió el Apéndice A, ambos dentro de A7 (el 19 en el punto sobre los dos mecanismos de repetición y el 20 en el último punto, «Incidente 20 (nuevo)»); el catálogo del código los implementó en el Incremento B (`aa5654c`) y D.12 de la especificación los lista ya desde F8-G02.

## Laboratorio

`domain/lab.ts` resuelve parámetros (solicitado → aceptado → efectivo, con el motivo de cada ajuste), genera un guion con `createRng(seed)` y lo ejecuta; `domain/l5-lab.ts` añade la capa de interfaz (presets, volumen ofrecido de 5.000 y experimental de 10.000, hipótesis).
Ver [contratos.md](contratos.md) y [limitaciones.md](limitaciones.md).

## Invariantes

La sección I de la especificación define I1–I19 (reformuladas en A9); cada una tiene prueba nombrada en `tests/cdc-domain.test.ts` ([pruebas.md](pruebas.md)). Resumen de las que más condicionan el diseño: convergencia del CDC correcto (I3), idempotencia
ante duplicado (I4), checkpoint nunca por delante del efecto salvo `before-commit` (I5), el conector no avanza sobre un hueco irrecuperable (I6), atomicidad por commit del destino (I9), equivalencia Full Load = CDC correcto = oráculo (I16),
resultado base del incremental sin detección de borrados (I17: 6 filas, 365.000 COP, divergencia 75.000 COP) y conservación de entregas (I18).
