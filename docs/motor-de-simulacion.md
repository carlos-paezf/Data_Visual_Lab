# Motor de simulación

Motor de eventos discretos, determinístico, sin dependencias de React ni del navegador. Código en `src/simulations/batch-vs-streaming/engine/` (la cola de eventos y el historial genérico están en `src/shared/simulation/`).

## Tiempo y orden

- El tiempo simulado es un entero en milisegundos. No se usa el reloj real.
- `Kernel` (`clock/kernel.ts`) es una cola de prioridad. El orden de ejecución es:
  1. tiempo;
  2. prioridad: `CONTROL` (incidentes) → `GENERATE` → `ARRIVE` → `TRIGGER` → `STEP`;
  3. orden de inserción (FIFO).
- La aleatoriedad (laboratorio) proviene de un generador con semilla (`mulberry32`): misma configuración, misma traza.

## Traza y estado

- `runSimulation(config)` devuelve `Trace { config, events, ops, series, endTime }`.
- Cada `Op` describe un hecho: instante, carril (`source`, `batch`, `micro`, `stream`, `win`), tipo, registro y datos.
- `applyOp(state, op)` es la única función que modifica `SimState`. La usa el motor al simular y `History` al reproducir, de modo que lo simulado y lo mostrado no pueden divergir.
- `History` guarda checkpoints periódicos (`structuredClone`) y reconstruye el estado en cualquier cursor reaplicando operaciones desde el checkpoint anterior. Retroceder es exacto.

## Ciclo de vida de un registro

- Batch y Microbatch: `GENERATED → INGESTED → BUFFERED → PROCESSING → VALIDATED → TRANSFORMED → PROCESSED → PUBLISHED`.
- Streaming: `GENERATED → QUEUED → PROCESSING → VALIDATED → TRANSFORMED → PROCESSED → PUBLISHED`.
- Estados terminales alternos: `REJECTED` (validación o duplicado) y `FAILED` (perdido o descartado). `RETRYING` marca reintentos; tras un fallo el registro vuelve a `BUFFERED` o `QUEUED`.

`isValidTransition` define las transiciones permitidas; `applyOp` lanza un error ante una transición inválida y las pruebas comprueban que ninguna traza las viola.

## Estrategias

### Batch y Microbatch (`processors/batch.ts`)

- El planificador dispara cada `interval`. Si no hay registros, omite la ejecución; si la anterior sigue en curso o el procesador está caído, la deja pendiente.
- Un lote toma hasta `maxSize` registros de la zona de espera y recorre: arranque (`startup`), validación/transformación (`perRecord` por registro), agregación, escritura y publicación atómica (`commit`).
- La escritura del lote es atómica: las filas quedan en pre-commit y solo son visibles al confirmar. Un lote interrumpido se reejecuta completo sin duplicar, aunque el destino no sea idempotente. Un reintento por confirmación perdida reescribe el pre-commit: tampoco duplica (en Streaming, sin idempotencia, sí).
- Microbatch usa la misma estrategia con otros parámetros; es un lote pequeño y frecuente, no procesamiento evento a evento.

### Streaming (`processors/stream.ts`)

- Particiones con offset, consumidores con posición confirmada. Cada evento recorre: extraer, validar, transformar, agregar, persistir, publicar + confirmar offset.
- Garantías de entrega:
  - **at-most-once**: confirma el offset antes de procesar; ante un fallo el evento en curso se pierde.
  - **at-least-once**: confirma después de publicar; ante un fallo el evento se reprocesa y puede duplicar el efecto si el destino no es idempotente.
  - **exactly-once**: escritura en preparación (*staged*) y confirmación conjunta con el offset, previa a la publicación visible; requiere cooperación del destino, no solo del broker.
- Deduplicación por `tx_id` y destino idempotente son controles independientes.
- Buffer acotado: `block` (backpressure, frena al productor) o `drop` (descarta).

### Ventanas (`windows/windows.ts`)

- Tipos: tumbling, sliding y session. En session, un evento a distancia exactamente igual al gap pertenece a la misma sesión (límite inclusivo).
- Las ventanas se alimentan desde el paso de agregación del pipeline de Streaming: heredan su retraso por trabajo acumulado, sus rechazos y sus pérdidas. Si el consumidor falla antes de confirmar un evento, su aporte se retira (`window_retract`) y la reentrega lo restituye aunque la ventana ya haya emitido.
- Semántica: *Processing Time* (asigna por llegada; cierra con el reloj) o *Event Time* (asigna por ocurrencia; cierra con el watermark).
- Watermark: por partición, máximo Event Time observado − retraso; el del operador es el mínimo entre las particiones que ya entregaron datos. Es una estimación: pueden llegar eventos anteriores.
- Sesiones: un evento que conecta dos sesiones abiertas las fusiona (`window_merge`).
- Un evento que llega tras el cierre de su ventana es tardío. Política: descartar, corregir el resultado emitido o desviar a salida lateral. *Allowed lateness* solo interviene en «corregir» (fuera del margen, el tardío se descarta); «descartar» y «salida lateral» lo ignoran. En ventanas deslizantes un evento puede ser tardío para una ventana ya emitida y entrar en otra abierta: queda registrado como tardío parcial.

## Incidentes (`incidents/catalog.ts`)

Duplicado, estructura inválida, valor fuera de dominio, evento tardío, fuera de orden, interrupción del procesador, saturación de la cola, reducción de capacidad, fallo del destino, reintento de publicación, pérdida de un evento y reinicio de un consumidor. Cada uno documenta causa, componente, impacto, mitigación y lectura de gobernanza.

## Métricas (`metrics/metrics.ts`)

Todas se calculan a partir del estado y de la traza; ninguna está escrita a mano:

- **Latencia de extremo a extremo**: publicación − llegada (promedio, máximo).
- **Espera**: inicio de procesamiento − llegada. En lotes el inicio es la lectura del lote, de modo que el arranque del job cuenta como espera; la tabla promedia todos los registros iniciados y la lectura del resultado solo los publicados, por lo que a mitad de una ejecución pueden diferir. Si hubo reintentos, se mide hasta el último intento.
- **Throughput**: publicados en una ventana móvil de 2 s. En lotes sube en ráfaga al publicar (puede superar la capacidad nominal) y vale 0 entre publicaciones.
- **Dashboard**: siempre se lee del destino (filas confirmadas), no del estado en memoria del procesador.
- **Pendientes / backlog**, completados, rechazados, duplicados, perdidos, reintentos.
- **Valor disponible**: total publicado en el destino en cada instante.

## Invariantes verificadas

- Determinismo: dos ejecuciones de la misma configuración producen trazas idénticas.
- Conservación: cada evento generado termina en exactamente un estado final contabilizado.
- Escenario base: Batch publica $225.000 en t = 5,8 s y $400.000 en t = 10,8 s; Streaming publica cada evento 0,5 s después de su llegada y alcanza $400.000 en t = 9,5 s.
- Inyectar un incidente no altera el prefijo de la traza.

## Escala

Por encima de 150 eventos el comparador pasa a representación agregada (contadores por etapa en lugar de paquetes). El laboratorio limita la generación a 3 000 eventos (ver [benchmarks.md](benchmarks.md)).

## Cambios de la Fase 2

- **Contrapresión cooperativa**: con buffer acotado y política `block`, el productor retiene eventos aguas arriba (`backpressure` / `release`); con `drop`, cada descarte queda contabilizado. Métricas separadas: tasa de generación, entrada efectiva, buffer interno, retenidos, backlog y consumer lag.
- **Consumidores y particiones**: asignación partición → consumidor y rebalanceo educativo tras un retardo (`rebalance`). No reproduce el protocolo de ningún producto.
- **Incidentes solapados**: un recurso se recupera cuando termina el último incidente que lo mantiene caído.
- **At-most-once** no reintenta una escritura sin confirmación.
- **Validación**: `assertConfig` rechaza configuraciones no simulables (intervalos nulos, cero consumidores, valores no finitos) antes de simular.
- **Métricas**: `computeMetrics` y `readOutcome` reciben el reloj simulado; `pubWaitAvg + pubProcAvg = latencyAvg` en todo instante.
