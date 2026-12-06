/**
 * Glosario centralizado de la plataforma. Fuente única de la terminología:
 * la interfaz, la documentación (docs/glosario.md) y las pruebas leen de aquí.
 *
 * Convención: español como idioma principal y el término técnico en inglés tal como aparece
 * en la literatura. En su primera aparición se escribe «Término en español (English Term)».
 */
export interface GlossaryTerm {
  id: string;
  /** Término en español. */
  es: string;
  /** Término técnico en inglés. */
  en: string;
  definition: string;
  /** Precisión, límite o confusión frecuente. */
  note?: string;
  /** Módulos de simulación que lo usan (ids del catálogo). */
  modules: string[];
}

/** Forma canónica de primera aparición: «Procesamiento por lotes (Batch Processing)». */
export const firstMention = (t: GlossaryTerm): string => `${t.es} (${t.en})`;

const BVS = ['batch-vs-streaming'];

export const GLOSSARY: GlossaryTerm[] = [
  { id: 'batch', es: 'Procesamiento por lotes', en: 'Batch Processing', modules: BVS,
    definition: 'Los datos se acumulan y se procesan juntos cuando un reloj o una condición lo indica. Opera sobre un conjunto acotado.',
    note: 'No es sinónimo de «lento» ni de «antiguo»: optimiza costo por registro y simplicidad a cambio de oportunidad.' },
  { id: 'stream', es: 'Procesamiento de flujos', en: 'Stream Processing', modules: BVS,
    definition: 'Cada evento se procesa cuando está disponible. Opera sobre un flujo potencialmente no acotado.',
    note: 'No es sinónimo de «tiempo real»: sigue habiendo espera en cola y tiempo de proceso, y bajo saturación su latencia puede superar a la de un lote.' },
  { id: 'microbatch', es: 'Procesamiento por microlotes', en: 'Microbatch Processing', modules: BVS,
    definition: 'Procesamiento por lotes muy pequeños a intervalos cortos. Conserva la mecánica de lote: acumular, disparar, publicar.',
    note: 'Su latencia depende de cuánto falte para el siguiente disparo cuando llega el evento, más el costo del microlote.' },
  { id: 'backpressure', es: 'Contrapresión', en: 'Backpressure', modules: BVS,
    definition: 'Mecanismo por el cual un componente saturado hace que quien le envía datos reduzca su ritmo o espere.',
    note: 'No es acumulación: es la regulación. Sin ella el trabajo pendiente crece; con ella, la espera se traslada aguas arriba.' },
  { id: 'event-time', es: 'Tiempo del evento', en: 'Event Time', modules: BVS,
    definition: 'Instante en que el hecho ocurrió en el mundo real, registrado en el propio evento.' },
  { id: 'processing-time', es: 'Tiempo de procesamiento', en: 'Processing Time', modules: BVS,
    definition: 'Instante en que el sistema observa o procesa el evento, según el reloj del operador.',
    note: 'Depende de la red, de las colas y de la carga: el mismo evento puede tener distinto Processing Time en dos ejecuciones.' },
  { id: 'watermark', es: 'Marca de agua', en: 'Watermark', modules: BVS,
    definition: 'Estimación de hasta qué Event Time el sistema considera que ya recibió los datos. Decide cuándo una ventana puede emitir.',
    note: 'Es una heurística, no una garantía: pueden llegar eventos anteriores a la marca (eventos tardíos). Con varias particiones se toma el mínimo entre ellas.' },
  { id: 'allowed-lateness', es: 'Tolerancia a tardíos', en: 'Allowed Lateness', modules: BVS,
    definition: 'Tiempo adicional, después de emitir, durante el cual una ventana aún acepta eventos tardíos y corrige su resultado.' },
  { id: 'late-event', es: 'Evento tardío', en: 'Late Event', modules: BVS,
    definition: 'Evento que llega cuando la ventana a la que pertenece ya emitió su resultado.',
    note: 'Políticas habituales: descartarlo, corregir el resultado o derivarlo a una salida lateral.' },
  { id: 'window', es: 'Ventana', en: 'Window', modules: BVS,
    definition: 'Agrupación acotada de un flujo no acotado para poder calcular un resultado cerrado por periodo.' },
  { id: 'tumbling', es: 'Ventana de saltos fijos', en: 'Tumbling Window', modules: BVS,
    definition: 'Ventanas de tamaño fijo, contiguas y sin solape: cada evento pertenece a exactamente una.' },
  { id: 'sliding', es: 'Ventana deslizante', en: 'Sliding Window', modules: BVS,
    definition: 'Ventanas de tamaño fijo que avanzan un desplazamiento menor que su tamaño: un evento puede pertenecer a varias.' },
  { id: 'session', es: 'Ventana de sesión', en: 'Session Window', modules: BVS,
    definition: 'Ventana que agrupa actividad continua y se cierra tras un periodo de inactividad (gap). Su duración depende de los datos.',
    note: 'Un evento que llega entre dos sesiones a distancia menor o igual al gap las fusiona en una. El límite inclusivo es la convención de esta plataforma; cada motor define la suya.' },
  { id: 'latency', es: 'Latencia', en: 'Latency', modules: BVS,
    definition: 'Tiempo entre la llegada de un evento y la publicación de su resultado: espera más procesamiento.' },
  { id: 'throughput', es: 'Caudal de proceso', en: 'Throughput', modules: BVS,
    definition: 'Eventos completados por unidad de tiempo.',
    note: 'Alto throughput y baja latencia son objetivos distintos y a menudo en tensión.' },
  { id: 'backlog', es: 'Trabajo acumulado', en: 'Backlog', modules: BVS,
    definition: 'Eventos recibidos o generados que todavía no se han procesado, en cualquier arquitectura.' },
  { id: 'consumer-lag', es: 'Retraso del consumidor', en: 'Consumer Lag', modules: BVS,
    definition: 'En un log particionado: mensajes escritos menos offset confirmado por el grupo de consumidores.',
    note: 'No es igual al trabajo acumulado: cuenta el mensaje en proceso y no cuenta lo que el productor retiene aguas arriba.' },
  { id: 'buffer', es: 'Búfer', en: 'Buffer', modules: BVS,
    definition: 'Almacenamiento intermedio donde los eventos admitidos esperan a ser leídos. Puede ser limitado.',
    note: 'Con límite, al llenarse hay que elegir: frenar al productor (contrapresión) o descartar y contabilizar.' },
  { id: 'broker', es: 'Intermediario de mensajes', en: 'Message Broker', modules: BVS,
    definition: 'Componente que recibe eventos de los productores y los conserva en un log para que los consumidores los lean.' },
  { id: 'partition', es: 'Partición', en: 'Partition', modules: BVS,
    definition: 'Subdivisión ordenada de un log. Es la unidad de paralelismo: una partición la lee un solo consumidor del grupo a la vez.' },
  { id: 'offset', es: 'Desplazamiento', en: 'Offset', modules: BVS,
    definition: 'Posición de un mensaje dentro de una partición. Confirmar un offset (commit) marca hasta dónde se ha procesado.' },
  { id: 'consumer-group', es: 'Grupo de consumidores', en: 'Consumer Group', modules: BVS,
    definition: 'Conjunto de consumidores que se reparten las particiones de un tema para procesarlo en paralelo.',
    note: 'El paralelismo efectivo es min(consumidores, particiones): un consumidor sin partición no trabaja.' },
  { id: 'rebalance', es: 'Rebalanceo', en: 'Rebalance', modules: BVS,
    definition: 'Reasignación de particiones entre los consumidores activos cuando uno se cae, vuelve o se añade.',
    note: 'En esta plataforma es un modelo educativo simplificado: no reproduce el protocolo de ningún producto.' },
  { id: 'checkpoint', es: 'Punto de control', en: 'Checkpoint', modules: BVS,
    definition: 'Copia durable y consistente del estado de un operador, desde la que puede reanudar tras un fallo.' },
  { id: 'at-most-once', es: 'A lo sumo una vez', en: 'At-most-once', modules: BVS,
    definition: 'Cada evento se entrega al procesador cero o una veces: puede perderse, no se reentrega.',
    note: 'Se obtiene confirmando el offset antes de procesar y sin reintentar escrituras dudosas.' },
  { id: 'at-least-once', es: 'Al menos una vez', en: 'At-least-once', modules: BVS,
    definition: 'Cada evento admitido por el intermediario se entrega una o más veces: no se pierde, pero puede procesarse de nuevo.',
    note: 'Se obtiene confirmando después de procesar. Los efectos duplicados se evitan con un destino idempotente. No cubre lo que se descarta antes de entrar (búfer lleno con política de descarte).' },
  { id: 'exactly-once', es: 'Exactamente una vez', en: 'Exactly-once', modules: BVS,
    definition: 'El efecto de cada evento se refleja una sola vez en el resultado, aunque internamente se haya reentregado.',
    note: 'Es una garantía sobre los efectos, no sobre las entregas, y solo vale dentro de los límites que participan en la transacción.' },
  { id: 'idempotence', es: 'Idempotencia', en: 'Idempotence', modules: BVS,
    definition: 'Propiedad de una operación que produce el mismo resultado al aplicarse una o varias veces (por ejemplo, un upsert por clave).',
    note: 'No es lo mismo que deduplicar: la idempotencia hace inofensiva la repetición; la deduplicación la detecta y la descarta.' },
  { id: 'deduplication', es: 'Deduplicación', en: 'Deduplication', modules: BVS,
    definition: 'Detección y descarte de eventos repetidos mediante una clave de negocio y un estado de claves ya vistas.' },
  { id: 'dead-letter', es: 'Cola de errores', en: 'Dead Letter Queue', modules: BVS,
    definition: 'Destino aparte donde se envían los eventos que no pueden procesarse, para revisarlos sin detener el flujo.' },
  { id: 'scheduler', es: 'Planificador', en: 'Scheduler', modules: BVS,
    definition: 'Componente que dispara la ejecución de un lote según un reloj o una condición.' },
  { id: 'staging', es: 'Zona de preparación', en: 'Staging Area', modules: BVS,
    definition: 'Almacenamiento temporal donde los registros esperan a la siguiente ejecución por lotes.' },
  { id: 'sink', es: 'Destino de datos', en: 'Data Sink', modules: BVS,
    definition: 'Sistema donde se persisten los resultados (tabla, almacén analítico, índice).' },
];

export const termById = (id: string): GlossaryTerm | undefined => GLOSSARY.find((t) => t.id === id);

const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Búsqueda sin distinción de mayúsculas ni tildes sobre los términos y la definición. */
export function searchGlossary(query: string, moduleId?: string): GlossaryTerm[] {
  const q = fold(query.trim());
  return GLOSSARY
    .filter((t) => !moduleId || t.modules.includes(moduleId))
    .filter((t) => !q || fold(`${t.es} ${t.en} ${t.definition}`).includes(q))
    .sort((a, b) => a.es.localeCompare(b.es, 'es'));
}

/** Contenido de docs/glosario.md, generado desde esta misma fuente. */
export function glossaryMarkdown(): string {
  const rows = searchGlossary('').map((t) => `| ${t.es} | ${t.en} | ${t.definition}${t.note ? ` *${t.note}*` : ''} |`);
  return [
    '# Glosario',
    '',
    'Generado desde `src/shared/glossary/glossary.ts`, que es la fuente única de la terminología. No edite este archivo a mano:',
    'cambie la fuente y regenérelo con `UPDATE_GLOSSARY=1 npm test`.',
    '',
    'Convención: español como idioma principal y el término técnico en inglés. En su primera aparición se escribe',
    '«Término en español (English Term)», por ejemplo «Procesamiento por lotes (Batch Processing)».',
    '',
    '| Término | Término técnico | Definición |',
    '|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
