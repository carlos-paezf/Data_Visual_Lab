# Limitaciones · Carga completa, carga incremental y CDC

Límites conocidos y aceptados del sexto simulador. Cada uno indica su origen (especificación, hallazgo de revisión o decisión de diseño) y por qué no se corrige. Los hallazgos citados (R1-18, R3-06…) están en [hallazgos.md](hallazgos.md).

## Del modelo (simplificaciones declaradas en la especificación)

- **Una sola tabla y una sola partición.** El orden por clave se garantiza solo por la política de aplicación, no por el transporte; en sistemas con varias particiones el orden se garantiza, como mucho, por partición. No hay varios consumidores concurrentes.
- **Posiciones sintéticas y consecutivas.** El `lsn` es 1, 2, 3… (convención del motor); en motores reales es opaco (el LSN de PostgreSQL es un desplazamiento en bytes) y no se puede restar. La métrica `distance.positions` solo vale por esa convención.
- **Sin protocolo de ningún producto.** No se reproduce PostgreSQL, Debezium, Kafka ni SQL Server. El sobre del evento (`c`, `u`, `d`, `r`) se inspira en el de Debezium, pero no es su formato completo. BEGIN se modela como registro del log aunque el WAL de PostgreSQL no lo tiene (lo emite el plugin de salida).
- **Imagen anterior completa por defecto** (equivalente a `REPLICA IDENTITY FULL`); la identidad de réplica por defecto de PostgreSQL entrega solo la clave. El capítulo 8 compara ambas.
- **Sin tiempo de evento de negocio.** Solo se modelan tiempo de modificación, de commit, de captura y de aplicación.
- **Sin Schema Registry.** La DDL no viaja como cambio de datos: el productor anuncia la nueva relación antes del primer evento con el esquema nuevo.
- **Lectura confirmada (*read committed*) simplificada.** No se modelan bloqueos, MVCC real, aislamientos superiores ni deadlocks.
- **Los protocolos de snapshot reales** (bloqueos, snapshot exportado, snapshot incremental tipo DBLog) no se reproducen; `consistent-cut` solo se relaciona con un slot creado con snapshot exportado, sin afirmarlo idéntico.
- **Semánticas de entrega aproximadas.** `before-commit` ≈ como máximo una vez; `after-commit` ≈ al menos una vez; `versioned-upsert` o `same-transaction` ≈ efectivamente una vez (no «exactamente una vez»).
- **Retención como ventana fija** (`keepLast`, `keepMs`), independiente del consumidor (R1-08). En PostgreSQL con un slot de replicación el riesgo por defecto es el contrario: un consumidor detenido hace que el origen retenga WAL sin límite y llene su disco; solo con `max_slot_wal_keep_size` el slot puede pasar a `lost`, que es lo que más se parece a lo modelado.
  Además, el conector solo comprueba la retención al reconectar, y la recuperación es un nuevo snapshot que reemplaza el destino en un solo paso (no se modela la recuperación parcial).
- **`as-read` es un antipatrón didáctico:** los decodificadores lógicos de PostgreSQL entregan solo transacciones confirmadas, salvo modos de streaming de transacciones en curso.
- **Cursor por marca de confirmación no modelado** (R1-18, diferido): el simulador no ofrece un cursor basado en el instante del COMMIT; con cursor temporal la pérdida de transacciones largas se reproduce, pero esa alternativa de diseño no se muestra.
- **Los datos son sintéticos** (tabla `ventas`, importes en COP) y las latencias, retrasos y cifras de métricas son del modelo, no tiempos reales.

## De los listados de código

Los listados SQL usan el dialecto de PostgreSQL declarado (sintaxis válida en PostgreSQL 11 o posterior, R1-16), y el pseudocódigo del lector del log, del consumidor y del checkpoint, junto con el JSON de eventos, son **ilustrativos**. Cada listado lleva la cabecera
«Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium». El SQL no se ejecuta ni se interpreta en la aplicación. Los listados son texto fijo: bajo el candado de evaluación solo se muestra la anotación y no hay línea activa (el comentario que revelaba una respuesta se neutralizó, R3-07).

## De la interfaz y el rendimiento

- **R3-06 (diferido):** cifras repetidas en el capítulo 9 (redundancia de presentación, decisión D del hallazgo).
- **R3-08 (parcial, aceptado):** con A− a 0,85 los textos medidos bajan a 11,9 px; es la reducción elegida por el usuario y se acepta (segunda verificación independiente de R3).
- **R4-08 (capacidad experimental):** el cálculo del laboratorio es síncrono (no hay Web Workers, A10). Con 10.000 operaciones bloquea la interfaz de producción 0,9–1,0 s (perfil por defecto o 10 % de duplicados y desorden); en un perfil extremo (10.000 filas iniciales, 100 % de duplicados y desorden, capacidad 1) llega a 17–21 s en Node. Se ofrece como volumen experimental rotulado; la capacidad oficial es 5.000 (ver [benchmarks.md](benchmarks.md)).
- **R4-04 (cerrado con reserva):** `validateScript`, `runScenario`, `resolveLabParams` y `resolveOffered` ya no lanzan con getters o `Proxy`, pero los valores numéricos mayores que el entero seguro de JavaScript se aceptan sin reserva; su impacto en la interfaz es nulo y no se bloquean.
- **Cotas de volumen** (R4-05): como máximo 10.000 filas iniciales, 10.000 transacciones y 10.000 sentencias por guion, 1.000 entradas por lista de configuración y 2.000.000 de operaciones estimadas por ejecución; lo que las supere se rechaza con motivo.
- **Navegadores:** verificada con Playwright en Chromium y WebKit. **Firefox está bloqueado en este entorno** (el navegador de pruebas no arranca, `spawn UNKNOWN`; limitación aceptada desde la Fase 5): no hay ningún resultado de Firefox. Ver [../pruebas.md](../pruebas.md).
- **Candado de evaluación pedagógico:** oculta respuestas en pantalla, no es un control de seguridad (igual que en los demás simuladores; ver [../limitaciones-y-evolucion.md](../limitaciones-y-evolucion.md)).
- **Sin red ni servicios:** la aplicación se ejecuta por completo en el navegador, sin backend, sin red y sin IA. La hipótesis del laboratorio se compara solo con cifras (veredicto, claves divergentes y diferencia en COP); no hay evaluación automática del enunciado.

## De la documentación

- `incidentes.md`, `escenarios.md`, `dominio.md`, `contratos.md` y los documentos temáticos se escribieron a mano y no tienen una prueba de sincronía; solo `guia-docente.md`, `preguntas.md` y `capitulos.md` se generan y se verifican.
- **Cobertura académica inferida:** no existe un programa de la asignatura en el repositorio ([cobertura-academica.md](cobertura-academica.md)).

## Incoherencias detectadas entre código y especificación

Registradas al redactar esta documentación; **no se corrigieron** en `src/` ni en la especificación. Detalle y evidencia: [incidentes.md](incidentes.md), [recuperacion.md](recuperacion.md) y el informe de cierre.

1. Incidente 19: el escenario de recuperación (`append` + `position`) no converge (7 filas, 440.000 COP, +150.000 COP); la recuperación del catálogo solo converge con `versioned-upsert`.
2. Incidente 6: el catálogo cita T008 con dos filas; con `append` el destino mide 8 filas con T001, T002 y T008 duplicadas.
3. A2 / R2-01 describen que la guarda de progreso lleva al conector a `failed`; el código no tiene ese estado (`ConnectorStatus` no lo incluye) y emite un `connector.recovery-required` final (`detail.final = true`).
4. D.10 lista `not-evaluable` como categoría de clave; el código lo modela como veredicto de la reconciliación (`verdict: 'not-evaluable'`), aunque la capa de gobernanza (`L5Category`) lo trata como una categoría más.
5. D.8 conserva la regla `checkpoint.lsn + 1 < retainedFrom`, sustituida por A2 (`restartLsn ≥ retainedFrom`); el cuerpo de la especificación no se actualizó.
6. D.13 enumera siete unidades de métrica; el código añade `rows`, `transactions` y `checkpoints`.
