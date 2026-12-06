import type { SimConfig } from './engine/types';
import {
  batchSaturated, bothSaturated, equalCost, eventTimeConfig, faultConfig, introConfig, labConfig, loadConfig, microConfig,
  offsetArrivals, pressureConfig, rebalanceConfig, recoveryConfig, windowsConfig,
} from './scenarios';
import type { ParamKey } from './params';

export interface Question {
  id: string;
  /** Instante simulado (ms) en el que el modo guiado pausa y muestra la pregunta. */
  at?: number;
  prompt: string;
  answer: string;
  why: string;
  misconceptions: string[];
  /** Demostración visual: capítulo e instante al que saltar. */
  demo: { label: string; chapter: number; t: number; variant?: string };
}

export interface Variant {
  id: string; label: string; apply: (c: SimConfig) => void;
  /** Qué cambia respecto del escenario base del capítulo. Se muestra junto al resultado. */
  diff?: string;
}

export interface Chapter {
  id: number;
  title: string;
  objective: string;
  view: 'compare' | 'windows' | 'cases';
  /** Capítulos con la misma clave comparten traza: navegar entre ellos no recalcula. */
  scenario: string;
  build: () => SimConfig;
  segment?: [number, number];
  depth: 1 | 2 | 3 | 4;
  /** Ideas clave proyectadas al iniciar el capítulo. */
  notes: string[];
  /** Notas privadas para el docente. */
  teacher: string[];
  params: ParamKey[];
  variants?: Variant[];
  questions: Question[];
  metrics?: boolean;
  chart?: string;
}

const LAB_PARAMS: ParamKey[] = [
  'rate', 'genDuration', 'seed', 'batchInterval', 'batchMax', 'capacity', 'consumers', 'partitions',
  'buffer', 'overflow', 'errorProb', 'dupProb', 'delayProb', 'maxDelay', 'micro', 'microInterval',
  'delivery', 'dedup', 'idempotent', 'windows', 'winType', 'winSize', 'winSlide', 'winGap', 'timeMode',
  'wmDelay', 'lateness', 'latePolicy',
];

export const CHAPTERS: Chapter[] = [
  {
    id: 1, title: 'Introducción conceptual', view: 'compare', scenario: 'intro', build: introConfig,
    segment: [0, 900], depth: 1,
    objective: 'Explicar, con el mismo conjunto de eventos, en qué instante ejecuta la lógica cada paradigma.',
    notes: [
      'Problema común: convertir transacciones de compra en indicadores de negocio confiables.',
      'Procesamiento por lotes (Batch Processing): los datos se acumulan y se procesan juntos cuando un reloj o condición lo indica. Opera sobre un conjunto acotado.',
      'Procesamiento de flujos (Stream Processing): cada evento se procesa cuando está disponible. Opera sobre un flujo potencialmente no acotado.',
      'En este escenario la lógica (validar, transformar, agregar) es la misma: cambia CUÁNDO se ejecuta. Más adelante veremos que un flujo no acotado añade problemas propios: ventanas, desorden, estado y reentregas.',
    ],
    teacher: [
      'Antes de reproducir, pregunte: ¿cuándo creen que cada sistema calculará el total de ventas?',
      'Use el nivel 1 (conceptual): solo fuente, procesamiento y destino.',
      'Insista en que ninguno es "mejor": responden a necesidades de oportunidad y costo distintas.',
    ],
    params: [],
    questions: [{
      id: 'q1', prompt: 'Si ambas arquitecturas aplican la misma lógica de negocio, ¿en qué se diferencian realmente?',
      answer: 'En el momento en que ejecutan esa lógica y, por tanto, en cuándo está disponible el resultado.',
      why: 'Batch agrupa el trabajo por tiempo o volumen; Streaming lo ejecuta por evento. La oportunidad, el costo por registro y la complejidad operativa derivan de esa decisión, que además arrastra otras: un flujo sin fin obliga a manejar estado, ventanas y eventos tardíos.',
      misconceptions: ['"Streaming es Batch más rápido".', '"Batch es una tecnología obsoleta".', '"Streaming no almacena datos".'],
      demo: { label: 'Ver la llegada de E01', chapter: 2, t: 900 },
    }],
  },
  {
    id: 2, title: 'Llegada de eventos', view: 'compare', scenario: 'intro', build: introConfig,
    segment: [900, 1600], depth: 2,
    objective: 'Seguir el ciclo de vida de un mismo evento en ambas arquitecturas.',
    notes: [
      'El reloj de simulación arranca. La fuente genera E01 ($100.000) en t = 1 s.',
      'Batch: lo ingiere, lo almacena y lo deja pendiente hasta que se cumpla la condición del scheduler.',
      'Streaming: entra al broker, el consumidor lo toma, se valida, se procesa y se publica.',
    ],
    teacher: [
      'Avance operación por operación (flecha derecha) y lea la línea de código resaltada.',
      'Haga clic en E01 para abrir el inspector y mostrar el linaje en cada arquitectura.',
    ],
    params: [],
    questions: [{
      id: 'q2', at: 1600, prompt: 'E01 ya está almacenado en Batch. ¿Por qué el dashboard de Batch sigue en cero?',
      answer: 'Porque estar almacenado no es estar procesado: Batch espera a que el scheduler cumpla su condición (t = 5 s).',
      why: 'La ingesta y el procesamiento están desacoplados en el tiempo. El registro está disponible en staging, pero ningún cómputo lo ha leído.',
      misconceptions: ['"Si el dato llegó, el indicador ya lo refleja".', '"Batch es más lento procesando cada registro".'],
      demo: { label: 'Ver la acumulación', chapter: 3, t: 1600 },
    }],
  },
  {
    id: 3, title: 'Acumulación de registros', view: 'compare', scenario: 'intro', build: introConfig,
    segment: [1600, 4900], depth: 2,
    objective: 'Explicar por qué los resultados difieren temporalmente sin que ninguna arquitectura sea incorrecta.',
    notes: [
      'Llegan E02 ($50.000) y E03 ($75.000).',
      'Batch acumula tres registros pendientes; su dashboard no cambia.',
      'Streaming procesa cada evento al llegar: su dashboard avanza a $225.000.',
      'Ambos son correctos para su contrato: difieren en la frescura del dato, no en la exactitud final.',
    ],
    teacher: [
      'Pause en t ≈ 4,6 s y compare los dos dashboards: $0 frente a $225.000.',
      'Active las métricas (M) para mostrar pendientes y valor publicado.',
    ],
    params: [], metrics: true, chart: 'value',
    questions: [{
      id: 'q3', at: 4900, prompt: '¿Qué ocurrirá cuando se alcance el siguiente intervalo Batch (t = 5 s)?',
      answer: 'El scheduler agrupará E01, E02 y E03 en el lote B1, lo procesará completo y publicará $225.000 de una sola vez.',
      why: 'La condición de activación es temporal. El lote incluye todo lo pendiente en ese instante.',
      misconceptions: ['"El lote publica los tres registros uno por uno".', '"El resultado aparece exactamente en t = 5 s".'],
      demo: { label: 'Ejecutar el primer lote', chapter: 4, t: 4900 },
    }],
  },
  {
    id: 4, title: 'Ejecución del primer lote', view: 'compare', scenario: 'intro', build: introConfig,
    segment: [4900, 5900], depth: 3,
    objective: 'Distinguir el instante de activación de un lote de su instante efectivo de finalización.',
    notes: [
      't = 5 s: el scheduler se activa y agrupa E01, E02 y E03 en el lote B1.',
      'El procesador valida, transforma y agrega el lote completo.',
      'El resultado ($225.000) se publica al finalizar, en t = 5,8 s: no al activarse.',
    ],
    teacher: [
      'Use 0,25x o el avance paso a paso: aquí ocurren 13 operaciones de Batch en 0,8 s simulados.',
      'Nivel 3 (operacional): los subprocesos del procesador están expandidos.',
      'Al terminar, ambos dashboards coinciden en $225.000.',
    ],
    params: [],
    questions: [{
      id: 'q4', at: 5900, prompt: 'El lote se activó en t = 5 s. ¿En qué instante quedó disponible su resultado y cuál fue la latencia de E01?',
      answer: 'En t = 5,8 s. E01 llegó en t = 1 s, así que su latencia de extremo a extremo fue de 4,8 s. E03 llegó en t = 4 s: la suya fue de solo 1,8 s.',
      why: 'Latencia = publicación − llegada. Incluye la espera en la zona de preparación (staging) hasta el disparo y la ejecución completa de su lote; la «Lectura del resultado» muestra el desglose exacto.',
      misconceptions: ['"La latencia de Batch es igual al intervalo".', '"Todos los registros del lote tienen la misma latencia".'],
      demo: { label: 'Ver líneas de tiempo por evento', chapter: 6, t: 12000 },
    }],
  },
  {
    id: 5, title: 'Segundo ciclo de procesamiento', view: 'compare', scenario: 'intro', build: introConfig,
    segment: [5900, 12000], depth: 2,
    objective: 'Demostrar que ambas arquitecturas alcanzan el mismo resultado de negocio con estrategias temporales distintas.',
    notes: [
      'Llegan E04 ($40.000), E05 ($80.000) y E06 ($55.000).',
      'Streaming los publica uno a uno; Batch los agrupa en B2 en t = 10 s.',
      'Resultado final en ambas: 6 transacciones y $400.000.',
    ],
    teacher: [
      'Muestre la gráfica "Valor publicado": escalones grandes en Batch, pequeños y frecuentes en Streaming.',
      'Cierre: misma respuesta, distinta oportunidad. ¿Cuánto vale para el negocio enterarse antes?',
    ],
    params: [], metrics: true, chart: 'value',
    questions: [{
      id: 'q5', at: 9600, prompt: 'Streaming ya muestra $400.000. ¿Cuál será el resultado de Batch cuando termine B2?',
      answer: 'También $400.000: $225.000 de B1 más $175.000 de B2.',
      why: 'Con los mismos eventos, sin tardíos, duplicados ni fallos, la misma lógica converge. Los capítulos 10 y 11 muestran cuándo deja de cumplirse.',
      misconceptions: ['"Sin incidentes, Batch y Streaming producen cifras distintas".', '"El resultado de Batch es menos exacto".'],
      demo: { label: 'Ver el cierre de B2', chapter: 5, t: 9900 },
    }],
  },
  {
    id: 6, title: 'Latencia y throughput', view: 'compare', scenario: 'intro6', build: introConfig, depth: 2,
    objective: 'Medir latencia, espera, servicio y throughput, y reconocer que son propiedades distintas.',
    notes: [
      'Latencia de extremo a extremo = publicación − llegada. Se compone de espera + servicio.',
      'Throughput = eventos completados ÷ intervalo. Es la tasa lograda; la capacidad es su techo. Con poca carga iguala a la tasa de llegada, no a la capacidad.',
      'En este modelo el lote tiene un costo fijo por ejecución y un costo por registro (0,15 s) menor que el servicio por evento de Streaming (0,5 s): esa diferencia declarada, no el paradigma en sí, es la que le da mayor throughput bajo carga. Iguale los costos en el laboratorio y compruebe qué cambia.',
      'Streaming no garantiza menor latencia: si la entrada supera su capacidad, la cola crece.',
    ],
    teacher: [
      'Variante "Escenario base": muestre las líneas de tiempo por evento (espera en gris, servicio en color).',
      'Variante "Carga sostenida": 4 eventos/s contra un consumidor de 2 eventos/s. La latencia máxima de Streaming (≈ 10 s) supera a la de Batch (≈ 8 s) y crece mientras dure la ráfaga.',
    ],
    params: ['capacity', 'batchInterval'], metrics: true, chart: 'gantt',
    variants: [
      { id: 'base', label: 'Escenario base', apply: () => undefined, diff: 'Seis eventos en 9 s. Batch cada 5 s (0,15 s por registro); Streaming con un consumidor de 0,5 s por evento.' },
      { id: 'load', label: 'Carga sostenida (4 ev/s)', apply: (c) => Object.assign(c, loadConfig()), diff: 'Entrada de 4 ev/s durante 10 s. Batch procesa hasta 6,7 ev/s; el consumidor de Streaming, 2 ev/s.' },
      { id: 'batchsat', label: 'Batch saturado', apply: batchSaturated, diff: 'Misma entrada de 4 ev/s. Batch con 0,4 s por registro (2,5 ev/s); Streaming con 3 consumidores y 3 particiones (6 ev/s).' },
      { id: 'bothsat', label: 'Ambas saturadas', apply: bothSaturated, diff: 'Misma entrada de 4 ev/s. Batch con 0,4 s por registro (2,5 ev/s); Streaming con un consumidor (2 ev/s).' },
    ],
    questions: [{
      id: 'q6', prompt: '¿Qué arquitectura presenta mayor latencia?',
      answer: 'Depende de la carga. En el escenario base, Batch (hasta 4,8 s frente a 0,5 s). Con carga sostenida, los últimos eventos de Streaming esperan más que en Batch (máximo ≈ 10 s frente a ≈ 8 s) porque su consumidor no da abasto, y la diferencia crece mientras dure la ráfaga. La latencia media, en cambio, sigue siendo algo menor en Streaming (≈ 5,3 s frente a ≈ 5,8 s): media y máxima responden a preguntas distintas.',
      why: 'La latencia depende de la espera, y la espera depende de la relación entre tasa de llegada y capacidad, no del nombre del paradigma.',
      misconceptions: ['"Streaming siempre tiene menor latencia".', '"Throughput alto implica latencia baja".'],
      demo: { label: 'Ver carga sostenida', chapter: 6, t: 0, variant: 'load' },
    }],
  },
  {
    id: 7, title: 'Procesamiento por microlotes (Microbatch Processing)', view: 'compare', scenario: 'micro', build: microConfig, depth: 2,
    objective: 'Comparar el microlote con Batch y Streaming y observar de qué depende su latencia.',
    notes: [
      'El microlote procesa pequeños grupos de eventos a intervalos cortos (aquí, cada 1 s).',
      'Cuál publica antes depende de dos condiciones que las variantes de este capítulo cambian: cuánto falta para el disparo cuando llega el evento y cuánto cuesta procesarlo en cada arquitectura. Ningún resultado es general.',
      'Conserva la mecánica de lote —acumular, disparar, publicar una vez—. Su latencia es la espera hasta el próximo disparo (entre 0 y un intervalo completo) más el costo del microlote.',
      'Algunos motores de streaming se implementan así internamente (por ejemplo, Spark Structured Streaming en su modo por defecto).',
    ],
    teacher: [
      'Recorra las tres variantes con la pestaña «Lectura del resultado»: llegadas en el instante del disparo (Microbatch publica antes: 0,25 s frente a 0,5 s), llegadas desfasadas (Streaming publica antes: 0,5 s frente a ≈ 0,93 s de media) y mismo costo por evento (empate en 0,5 s).',
      'Pregunte antes de cambiar de variante qué esperan ver y por qué: el resultado se invierte sin cambiar los eventos, solo su alineación con el disparo o el costo.',
      'Un evento que llegue justo antes del disparo casi no espera: la latencia de Microbatch varía con el instante de llegada; la de Streaming depende de su cola y de su tiempo de servicio.',
      'Modifique el intervalo del microlote en Parámetros: con 5 s dispara con la misma cadencia que Batch (sus costos por lote siguen siendo los del microlote). Requiere el modo Laboratorio.',
    ],
    params: ['microInterval', 'batchInterval'], metrics: true, chart: 'value',
    variants: [
      { id: 'aligned', label: 'Llegadas en el segundo exacto', apply: () => undefined, diff: 'Escenario base: los eventos llegan justo cuando dispara el microlote (cada 1 s). Microlote de un registro: 0,25 s (0,1 s fijos + 0,15 s por registro, el mismo costo por registro que Batch); evento en Streaming: 0,5 s.' },
      { id: 'offset', label: 'Llegadas desfasadas', apply: offsetArrivals, diff: 'Mismos eventos; llegan entre 0,1 s y 0,6 s después de un disparo. Costos sin cambio.' },
      { id: 'equal', label: 'Mismo costo por evento', apply: equalCost, diff: 'Llegadas del escenario base; el microlote de un registro cuesta 0,5 s, igual que un evento en Streaming.' },
    ],
    questions: [{
      id: 'q7', prompt: 'Si reduzco el intervalo del microlote a 100 ms, ¿se convierte en streaming evento a evento?',
      answer: 'Se aproxima en latencia, pero sigue siendo procesamiento por grupos: cada evento espera hasta el próximo disparo (como máximo un intervalo; en promedio, la mitad) y cada disparo paga un costo fijo aunque traiga un solo evento. Con 100 ms ese costo fijo domina y se desperdicia cómputo en disparos casi vacíos.',
      why: 'La unidad de trabajo sigue siendo el lote. La diferencia es de modelo de ejecución, no solo de velocidad.',
      misconceptions: ['"Microbatch y streaming son sinónimos".', '"Un intervalo menor siempre es mejor".'],
      demo: { label: 'Reproducir los tres paradigmas', chapter: 7, t: 0 },
    }],
  },
  {
    id: 8, title: 'Arquitecturas bajo presión', view: 'compare', scenario: 'pressure', build: pressureConfig, depth: 2,
    objective: 'Predecir la evolución del trabajo acumulado (backlog) y del retraso del consumidor (consumer lag) a partir de la tasa de llegada y la capacidad, y distinguir entre escalar, regular con Contrapresión (Backpressure) y descartar.',
    notes: [
      'La tasa de llegada sube: 1 → 2 → 4 eventos/s. La capacidad del consumidor es 2 eventos/s.',
      'Entrada < capacidad: la cola se vacía. Entrada = capacidad: equilibrio frágil. Entrada > capacidad: el lag crece sin límite.',
      'Backlog: trabajo pendiente en cualquier arquitectura. Consumer lag: mensajes escritos en el log menos offset confirmado; se parece al backlog de Streaming pero no coincide con él (incluye el evento en proceso y no incluye los retenidos aguas arriba). La contrapresión no es acumulación: es el mecanismo que frena o adapta la producción.',
      'Escalar exige particiones: el paralelismo efectivo es min(consumidores, particiones).',
      'Batch también tiene un límite: si procesar un lote tarda más que el intervalo, los lotes se encolan y su latencia crece igual. Aquí no ocurre porque el escenario le asigna menor costo por registro (0,15 s frente a 0,5 s).',
    ],
    teacher: [
      'Observe la gráfica "Backlog": casi vacía con 1 ev/s, en el límite con 2 ev/s y creciente desde t = 12 s con 4 ev/s.',
      'Aclare que el costo por registro es un parámetro del escenario, no una propiedad del paradigma.',
      'Variante "Buffer acotado": la cola no supera 6; el productor queda retenido. La espera no desaparece: se traslada al origen.',
      'Variante "Escalar": 3 particiones y 3 consumidores absorben la carga.',
    ],
    params: ['capacity', 'consumers', 'partitions', 'buffer', 'overflow', 'batchInterval'], metrics: true, chart: 'backlog',
    variants: [
      { id: 'unbounded', label: 'Productor sin regulación', apply: () => undefined, diff: 'El productor envía todo lo que recibe y el buffer no tiene límite: el exceso se acumula como consumer lag.' },
      { id: 'bounded', label: 'Productor regulado (contrapresión)', apply: (c) => { c.stream.bufferCapacity = 6; c.stream.overflow = 'block'; }, diff: 'Buffer de 6 eventos. Cuando se llena, el productor deja de enviar y retiene los eventos aguas arriba hasta que hay espacio.' },
      { id: 'shed', label: 'Buffer limitado con descarte', apply: (c) => { c.stream.bufferCapacity = 6; c.stream.overflow = 'drop'; }, diff: 'Buffer de 6 eventos y productor sin regulación: lo que no cabe se descarta, y cada descarte queda contabilizado con su causa.' },
      { id: 'recovery', label: 'Recuperación progresiva', apply: recoveryConfig, diff: 'Entrada constante de 1,5 ev/s. La capacidad cae a un tercio en t = 4 s, sube a la mitad en t = 12 s y vuelve a 2 ev/s en t = 18 s. Buffer de 6 con productor regulado.' },
      { id: 'scaled', label: 'Escalar a 3 consumidores', apply: (c) => { c.stream.consumers = 3; c.stream.partitions = 3; }, diff: 'Tres particiones y tres consumidores: capacidad de 6 ev/s frente a una entrada máxima de 4 ev/s.' },
    ],
    questions: [{
      id: 'q8', at: 12000, prompt: 'La tasa de llegada va a superar la capacidad de consumo. ¿Qué ocurrirá?',
      answer: 'El consumer lag crecerá de forma sostenida y con él la latencia de cada evento, hasta que baje la entrada o aumente la capacidad.',
      why: 'Una cola con tasa de llegada mayor que la de servicio no tiene estado estable. Las salidas son escalar, aplicar backpressure o descartar.',
      misconceptions: ['"Streaming siempre va al día".', '"Backpressure y backlog son lo mismo".', '"Más consumidores siempre ayudan" (no sin más particiones).'],
      demo: { label: 'Ver el efecto de escalar', chapter: 8, t: 0, variant: 'scaled' },
    }],
  },
  {
    id: 9, title: 'Ventanas temporales', view: 'windows', scenario: 'windows', build: windowsConfig, depth: 3,
    objective: 'Agregar un flujo no acotado mediante ventanas tumbling, sliding y session.',
    notes: [
      'Un flujo no termina: un total acumulado nunca es "final". Para obtener resultados cerrados por periodo hay que acotarlo en ventanas.',
      'Tumbling: tamaño fijo, sin solapamiento. Cada evento pertenece a una ventana.',
      'Sliding: tamaño fijo con desplazamiento menor; un evento puede estar en varias.',
      'Session: se cierra tras un periodo de inactividad (gap); su duración depende de los datos.',
    ],
    teacher: [
      'Cambie el tipo de ventana en Parámetros y reproduzca de nuevo: los mismos eventos, otros agregados.',
      'En Session, señale el silencio entre t = 8 s y t = 11 s que parte la sesión.',
    ],
    params: ['winType', 'winSize', 'winSlide', 'winGap'],
    questions: [{
      id: 'q9', prompt: 'Con ventanas sliding de 3 s y desplazamiento de 1,5 s, ¿en cuántas ventanas se contabiliza cada venta?',
      answer: 'En dos (tamaño ÷ desplazamiento), incluida la primera ventana, que empieza antes del primer evento. Por eso los totales de ventanas deslizantes no se pueden sumar entre sí.',
      why: 'Las ventanas se solapan: cada una responde "ventas de los últimos 3 s", actualizada cada 1,5 s.',
      misconceptions: ['"La suma de todas las ventanas es el total de ventas".', '"Una ventana session tiene duración fija".'],
      demo: { label: 'Reproducir las ventanas', chapter: 9, t: 0 },
    }],
  },
  {
    id: 10, title: 'Tiempo del evento (Event Time) y tiempo de procesamiento (Processing Time)', view: 'windows', scenario: 'eventtime', build: eventTimeConfig, depth: 3,
    objective: 'Diferenciar cuándo ocurrió un evento de cuándo se procesa, y manejar eventos tardíos.',
    notes: [
      'Tiempo del evento: cuándo ocurrió el hecho. Tiempo de procesamiento: cuándo lo procesa el operador, según su propio reloj.',
      'E04 llega fuera de orden; E08 ocurrió en t = 2,5 s pero llega en t = 9 s.',
      'Marca de agua (Watermark): estimación del progreso del Event Time. No garantiza que no lleguen eventos anteriores.',
      'Allowed lateness: tiempo adicional durante el cual un resultado ya emitido puede corregirse.',
    ],
    teacher: [
      'Las líneas inclinadas unen el instante de llegada con el Event Time: cuanto más inclinadas, mayor retraso.',
      'Cambie la política de tardíos (descartar, corregir, salida lateral) y compare el resultado de W1.',
      'Cambie a Processing Time: E08 se cuenta en la ventana de su llegada, no en la de su ocurrencia. Requiere el modo Laboratorio.',
    ],
    params: ['timeMode', 'wmDelay', 'lateness', 'latePolicy', 'winSize'],
    questions: [{
      id: 'q10', at: 8900, prompt: 'Va a llegar E08, que ocurrió en t = 2,5 s. Su ventana [0, 3) ya publicó. ¿Qué debería ocurrir?',
      answer: 'Depende de la política: descartarlo, corregir el resultado publicado (si está dentro del allowed lateness) o derivarlo a una salida lateral para reprocesarlo.',
      why: 'Es una decisión de negocio entre completitud, estabilidad del resultado y costo. Debe declararse como parte del contrato del dato.',
      misconceptions: ['"El watermark garantiza que no habrá tardíos".', '"Un resultado publicado es definitivo".'],
      demo: { label: 'Ver la corrección de W1', chapter: 10, t: 8900 },
    }, {
      id: 'q10b', prompt: 'El dashboard en streaming mostró $150.000 para la ventana [0, 3) y luego la corrigió a $210.000. Un auditor pregunta cuál cifra es la oficial. ¿Qué debió estar definido de antemano y dónde?',
      answer: 'En el contrato del dato: que el resultado es provisional hasta que vence el allowed lateness, cuál es la cifra oficial (la corregida, o la del cierre batch) y que cada corrección queda registrada con el evento que la originó (E08) para poder reconstruirla.',
      why: 'Sin esa declaración, dos consumidores que leyeron en momentos distintos reportan cifras distintas del mismo periodo y ninguna es demostrable. Es un problema de gobernanza, no del motor.',
      misconceptions: ['"La última cifra siempre es la correcta".', '"La trazabilidad es un asunto de la herramienta, no del contrato".'],
      demo: { label: 'Ver la corrección de W1', chapter: 10, t: 8900 },
    }],
  },
  {
    id: 11, title: 'Tolerancia a fallos', view: 'compare', scenario: 'fault', build: faultConfig, depth: 3,
    objective: 'Relacionar checkpoints, offsets y reintentos con las garantías de entrega.',
    notes: [
      'Checkpoint: copia periódica y durable del estado del procesador junto con el offset leído. Al recuperarse, estado y lectura retroceden juntos a ese punto.',
      'El procesador se interrumpe en t = 4,45 s: E03 ya se escribió en el destino, pero su offset no se confirmó.',
      'At-most-once: confirma antes de procesar; puede perder. At-least-once: confirma después; puede duplicar.',
      'Exactly-once de extremo a extremo exige coordinar fuente, estado, procesamiento y destino.',
      'Idempotencia: un reintento que escribe lo mismo no altera el resultado.',
    ],
    teacher: [
      'Variante 1 (at-least-once): el dashboard termina en $475.000. E03 se contó dos veces.',
      'Variante 2 (+ destino idempotente): mismo fallo, resultado correcto.',
      'Variante 3 (at-most-once): E03 se pierde; $325.000.',
      'Variante 4 (exactly-once): $400.000. La fila queda en pre-commit y solo es visible cuando se confirma junto con el offset.',
      'Batch no sufre aquí porque el fallo lo encuentra sin lote en curso. Reejecutar un lote completo solo es seguro si su escritura es atómica o idempotente (como en esta simulación); si no lo fuera, duplicaría igual que Streaming.',
    ],
    params: ['delivery', 'idempotent', 'dedup'], metrics: true, chart: 'value',
    variants: [
      { id: 'alo', label: 'At-least-once', apply: () => undefined, diff: 'Garantía at-least-once con destino no idempotente. El consumidor falla en t = 4,45 s, después de escribir y antes de confirmar el offset.' },
      { id: 'idem', label: 'At-least-once + idempotencia', apply: (c) => { c.sinkIdempotent = true; }, diff: 'Mismo fallo y misma garantía; solo cambia el destino, que ahora es idempotente (upsert por tx_id).' },
      { id: 'amo', label: 'At-most-once', apply: (c) => { c.stream.delivery = 'at-most-once'; c.incidents = [{ type: 'outage', at: 4250, duration: 2000 }]; }, diff: 'Garantía at-most-once. Cambian dos cosas: la garantía y el instante del fallo, que se adelanta a t = 4,25 s para que ocurra después de confirmar el offset y antes de escribir.' },
      { id: 'eo', label: 'Exactly-once', apply: (c) => { c.stream.delivery = 'exactly-once'; }, diff: 'Mismo fallo que en at-least-once; la escritura y la confirmación del offset forman una transacción.' },
      { id: 'rebalance', label: 'Rebalanceo (2 consumidores)', apply: rebalanceConfig, diff: 'Dos consumidores y dos particiones. El consumidor 1 cae en t = 6,25 s con E04 en curso y vuelve 3 s después; el grupo reasigna su partición.' },
    ],
    questions: [
      {
        id: 'q11a', at: 6400, prompt: 'El consumidor va a reanudar desde el último offset confirmado. ¿Cómo evitarías contabilizar dos veces la transacción E03?',
        answer: 'Con escrituras idempotentes (upsert por tx_id) o con una transacción que confirme juntos la escritura y el offset.',
        why: 'At-least-once garantiza que nada se pierde, a costa de posibles reentregas. La idempotencia convierte la reentrega en inocua.',
        misconceptions: ['"Deduplicar en el procesador basta" (su estado también retrocede al checkpoint).', '"Reintentar es siempre seguro".'],
        demo: { label: 'Ver con destino idempotente', chapter: 11, t: 0, variant: 'idem' },
      },
      {
        id: 'q11b', prompt: '¿Es posible garantizar procesamiento exactly-once únicamente utilizando un broker?',
        answer: 'No. El broker puede ofrecer escrituras transaccionales, pero el efecto exactly-once de extremo a extremo requiere que fuente, estado, procesamiento y destino participen de forma coordinada.',
        why: 'Si el destino no es transaccional ni idempotente, una reentrega produce un efecto duplicado aunque el broker no haya duplicado nada.',
        misconceptions: ['"Exactly-once significa que el mensaje se entrega una sola vez" (se refiere al efecto, no a la entrega).'],
        demo: { label: 'Ver exactly-once', chapter: 11, t: 0, variant: 'eo' },
      },
    ],
  },
  {
    id: 12, title: 'Aplicaciones empresariales', view: 'cases', scenario: 'intro12', build: introConfig, depth: 2,
    objective: 'Justificar qué arquitectura utilizar frente a distintas necesidades empresariales.',
    notes: [
      'La decisión parte del contrato del dato: ¿qué frescura exige el negocio (SLA) y cuánto cuesta incumplirla?',
      '¿El resultado debe ser definitivo y auditable (corte cerrado, reproducible) o puede ser provisional y corregirse?',
      '¿Se puede reprocesar la historia con linaje demostrable? ¿Quién responde por tardíos, duplicados y rechazos?',
      'Costo y complejidad operativa: lo más simple que cumpla el SLA suele ser la mejor arquitectura.',
    ],
    teacher: [
      'Pida a los estudiantes que voten antes de revelar cada referencia.',
      'No existe una única respuesta correcta: discuta los supuestos que cambiarían la decisión.',
    ],
    params: [],
    questions: [{
      id: 'q12', prompt: 'La liquidación financiera diaria se hace en Batch. El gerente pide "verla en tiempo real". ¿Qué le propondría sin poner en riesgo la cifra oficial?',
      answer: 'Una vista intradía en streaming marcada como provisional, y mantener el batch de cierre como cifra oficial: completa, auditable y reprocesable. Ambas deben conciliarse y el contrato del dato debe decir cuál manda.',
      why: 'La necesidad es de exactitud, completitud y reproducibilidad sobre un periodo cerrado, no de inmediatez.',
      misconceptions: ['"Lo moderno es hacerlo todo en streaming".'],
      demo: { label: 'Ver los casos', chapter: 12, t: 0 },
    }],
  },
  {
    id: 13, title: 'Laboratorio experimental', view: 'compare', scenario: 'lab', build: labConfig, depth: 2,
    objective: 'Formular una hipótesis sobre el efecto de un cambio de parámetro y contrastarla con las métricas.',
    notes: [
      'Modo libre: modifique los parámetros en el panel del docente y observe las consecuencias.',
      'Los escenarios aleatorios son reproducibles mediante la semilla.',
      'La velocidad de animación no altera la capacidad lógica ni las métricas.',
    ],
    teacher: ['Abra el modo docente → Parámetros. Cada cambio recalcula la simulación desde t = 0.'],
    params: LAB_PARAMS, metrics: true, chart: 'backlog',
    questions: [{
      id: 'q13', prompt: 'Con 3 eventos/s y un consumidor de 2 eventos/s, ¿qué cambio único devuelve la latencia de Streaming por debajo de 1 s: más consumidores, más particiones o un buffer acotado? Prediga y luego compruébelo.',
      answer: 'Ninguno por sí solo si hay una partición: hacen falta 2 consumidores Y 2 particiones (paralelismo = min(consumidores, particiones)). El buffer acotado limita la cola, pero traslada la espera al productor: no reduce la latencia de extremo a extremo.',
      why: 'Distingue aumentar la capacidad (escalar) de limitar la acumulación (backpressure): solo lo primero resuelve una tasa de llegada mayor que la de servicio.',
      misconceptions: ['"El broker absorbe cualquier carga".'],
      demo: { label: 'Ver arquitecturas bajo presión', chapter: 8, t: 0 },
    }],
  },
];

export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];

export interface BusinessCase {
  id: string; need: string; context: string;
  reference: 'Batch' | 'Streaming' | 'Microbatch' | 'Híbrido';
  rationale: string;
  alternative: string;
}

export const CASES: BusinessCase[] = [
  {
    id: 'c1', need: 'Consolidación contable diaria', context: 'Cierre de ventas del día para contabilidad.',
    reference: 'Batch', rationale: 'Periodo cerrado, completo y auditable. Unas horas de latencia son aceptables; la exactitud y la reproducibilidad no son negociables.',
    alternative: 'Streaming para una vista preliminar intradía, con el batch como cifra oficial.',
  },
  {
    id: 'c2', need: 'Reportes regulatorios', context: 'Informe mensual a la entidad de control.',
    reference: 'Batch', rationale: 'Fecha de corte fija, validaciones exhaustivas y necesidad de reprocesar ante correcciones. El linaje debe ser demostrable.',
    alternative: 'Ninguna habitual; el streaming aporta poco a un informe con plazo de días.',
  },
  {
    id: 'c3', need: 'Detección de fraude transaccional', context: 'Aprobar o rechazar un pago en curso.',
    reference: 'Streaming', rationale: 'La decisión pierde valor en segundos. El streaming mantiene al día el estado por cliente (conteos y montos recientes); la aprobación en sí es una consulta síncrona a ese estado antes de autorizar.',
    alternative: 'Batch nocturno complementario para reentrenar modelos y detectar patrones lentos.',
  },
  {
    id: 'c4', need: 'Monitoreo de dispositivos IoT', context: 'Sensores que reportan cada pocos segundos.',
    reference: 'Streaming', rationale: 'Flujo continuo y no acotado, con eventos tardíos y desordenados: requiere ventanas por Event Time y watermarks.',
    alternative: 'Microbatch si basta con una frescura de segundos y se prioriza simplicidad operativa.',
  },
  {
    id: 'c5', need: 'Recomendaciones en tiempo casi real', context: 'Sugerencias según la navegación reciente.',
    reference: 'Híbrido', rationale: 'Las señales recientes se calculan en streaming o microbatch; los modelos y perfiles históricos, en batch.',
    alternative: 'Solo microbatch si la frescura de minutos es suficiente.',
  },
  {
    id: 'c6', need: 'Entrenamiento periódico de modelos', context: 'Reentrenar un modelo de demanda cada semana.',
    reference: 'Batch', rationale: 'Opera sobre grandes volúmenes históricos, es intensivo en cómputo y no necesita inmediatez.',
    alternative: 'Aprendizaje en línea (streaming) en dominios con deriva muy rápida.',
  },
  {
    id: 'c7', need: 'Alertas operacionales', context: 'Avisar cuando cae la tasa de aprobación de pagos.',
    reference: 'Streaming', rationale: 'El valor está en reaccionar en segundos o minutos; se evalúan ventanas cortas de forma continua.',
    alternative: 'Microbatch cada minuto: más simple y suficiente para muchos SLA.',
  },
  {
    id: 'c8', need: 'Grandes volúmenes históricos', context: 'Recalcular tres años de ventas con una regla nueva.',
    reference: 'Batch', rationale: 'Conjunto acotado y masivo: el batch maximiza throughput y minimiza costo por registro.',
    alternative: 'Reprocesar desde el log con el mismo código de streaming (arquitectura Kappa), si el log conserva la historia.',
  },
];
