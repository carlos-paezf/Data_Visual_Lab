# Glosario

Generado desde `src/shared/glossary/glossary.ts`, que es la fuente única de la terminología. No edite este archivo a mano:
cambie la fuente y regenérelo con `UPDATE_GLOSSARY=1 npm test`.

Convención: español como idioma principal y el término técnico en inglés. En su primera aparición se escribe
«Término en español (English Term)», por ejemplo «Procesamiento por lotes (Batch Processing)».

| Término | Término técnico | Definición |
|---|---|---|
| A lo sumo una vez | At-most-once | Cada evento se entrega al procesador cero o una veces: puede perderse, no se reentrega. *Se obtiene confirmando el offset antes de procesar y sin reintentar escrituras dudosas.* |
| Al menos una vez | At-least-once | Cada evento admitido por el intermediario se entrega una o más veces: no se pierde, pero puede procesarse de nuevo. *Se obtiene confirmando después de procesar. Los efectos duplicados se evitan con un destino idempotente. No cubre lo que se descarta antes de entrar (búfer lleno con política de descarte).* |
| Búfer | Buffer | Almacenamiento intermedio donde los eventos admitidos esperan a ser leídos. Puede ser limitado. *Con límite, al llenarse hay que elegir: frenar al productor (contrapresión) o descartar y contabilizar.* |
| Caudal de proceso | Throughput | Eventos completados por unidad de tiempo. *Alto throughput y baja latencia son objetivos distintos y a menudo en tensión.* |
| Cola de errores | Dead Letter Queue | Destino aparte donde se envían los eventos que no pueden procesarse, para revisarlos sin detener el flujo. |
| Contrapresión | Backpressure | Mecanismo por el cual un componente saturado hace que quien le envía datos reduzca su ritmo o espere. *No es acumulación: es la regulación. Sin ella el trabajo pendiente crece; con ella, la espera se traslada aguas arriba.* |
| Deduplicación | Deduplication | Detección y descarte de eventos repetidos mediante una clave de negocio y un estado de claves ya vistas. |
| Desplazamiento | Offset | Posición de un mensaje dentro de una partición. Confirmar un offset (commit) marca hasta dónde se ha procesado. |
| Destino de datos | Data Sink | Sistema donde se persisten los resultados (tabla, almacén analítico, índice). |
| Evento tardío | Late Event | Evento que llega cuando la ventana a la que pertenece ya emitió su resultado. *Políticas habituales: descartarlo, corregir el resultado o derivarlo a una salida lateral.* |
| Exactamente una vez | Exactly-once | El efecto de cada evento se refleja una sola vez en el resultado, aunque internamente se haya reentregado. *Es una garantía sobre los efectos, no sobre las entregas, y solo vale dentro de los límites que participan en la transacción.* |
| Grupo de consumidores | Consumer Group | Conjunto de consumidores que se reparten las particiones de un tema para procesarlo en paralelo. *El paralelismo efectivo es min(consumidores, particiones): un consumidor sin partición no trabaja.* |
| Idempotencia | Idempotence | Propiedad de una operación que produce el mismo resultado al aplicarse una o varias veces (por ejemplo, un upsert por clave). *No es lo mismo que deduplicar: la idempotencia hace inofensiva la repetición; la deduplicación la detecta y la descarta.* |
| Intermediario de mensajes | Message Broker | Componente que recibe eventos de los productores y los conserva en un log para que los consumidores los lean. |
| Latencia | Latency | Tiempo entre la llegada de un evento y la publicación de su resultado: espera más procesamiento. |
| Marca de agua | Watermark | Estimación de hasta qué Event Time el sistema considera que ya recibió los datos. Decide cuándo una ventana puede emitir. *Es una heurística, no una garantía: pueden llegar eventos anteriores a la marca (eventos tardíos). Con varias particiones se toma el mínimo entre ellas.* |
| Partición | Partition | Subdivisión ordenada de un log. Es la unidad de paralelismo: una partición la lee un solo consumidor del grupo a la vez. |
| Planificador | Scheduler | Componente que dispara la ejecución de un lote según un reloj o una condición. |
| Procesamiento de flujos | Stream Processing | Cada evento se procesa cuando está disponible. Opera sobre un flujo potencialmente no acotado. *No es sinónimo de «tiempo real»: sigue habiendo espera en cola y tiempo de proceso, y bajo saturación su latencia puede superar a la de un lote.* |
| Procesamiento por lotes | Batch Processing | Los datos se acumulan y se procesan juntos cuando un reloj o una condición lo indica. Opera sobre un conjunto acotado. *No es sinónimo de «lento» ni de «antiguo»: optimiza costo por registro y simplicidad a cambio de oportunidad.* |
| Procesamiento por microlotes | Microbatch Processing | Procesamiento por lotes muy pequeños a intervalos cortos. Conserva la mecánica de lote: acumular, disparar, publicar. *Su latencia depende de cuánto falte para el siguiente disparo cuando llega el evento, más el costo del microlote.* |
| Punto de control | Checkpoint | Copia durable y consistente del estado de un operador, desde la que puede reanudar tras un fallo. |
| Rebalanceo | Rebalance | Reasignación de particiones entre los consumidores activos cuando uno se cae, vuelve o se añade. *En esta plataforma es un modelo educativo simplificado: no reproduce el protocolo de ningún producto.* |
| Retraso del consumidor | Consumer Lag | En un log particionado: mensajes escritos menos offset confirmado por el grupo de consumidores. *No es igual al trabajo acumulado: cuenta el mensaje en proceso y no cuenta lo que el productor retiene aguas arriba.* |
| Tiempo de procesamiento | Processing Time | Instante en que el sistema observa o procesa el evento, según el reloj del operador. *Depende de la red, de las colas y de la carga: el mismo evento puede tener distinto Processing Time en dos ejecuciones.* |
| Tiempo del evento | Event Time | Instante en que el hecho ocurrió en el mundo real, registrado en el propio evento. |
| Tolerancia a tardíos | Allowed Lateness | Tiempo adicional, después de emitir, durante el cual una ventana aún acepta eventos tardíos y corrige su resultado. |
| Trabajo acumulado | Backlog | Eventos recibidos o generados que todavía no se han procesado, en cualquier arquitectura. |
| Ventana | Window | Agrupación acotada de un flujo no acotado para poder calcular un resultado cerrado por periodo. |
| Ventana de saltos fijos | Tumbling Window | Ventanas de tamaño fijo, contiguas y sin solape: cada evento pertenece a exactamente una. |
| Ventana de sesión | Session Window | Ventana que agrupa actividad continua y se cierra tras un periodo de inactividad (gap). Su duración depende de los datos. *Un evento que llega entre dos sesiones a distancia menor o igual al gap las fusiona en una. El límite inclusivo es la convención de esta plataforma; cada motor define la suya.* |
| Ventana deslizante | Sliding Window | Ventanas de tamaño fijo que avanzan un desplazamiento menor que su tamaño: un evento puede pertenecer a varias. |
| Zona de preparación | Staging Area | Almacenamiento temporal donde los registros esperan a la siguiente ejecución por lotes. |
