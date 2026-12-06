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
const ETL = ['etl-vs-elt'];
const BOTH = [...BVS, ...ETL];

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
  { id: 'checkpoint', es: 'Punto de control', en: 'Checkpoint', modules: BOTH,
    definition: 'Copia durable y consistente del estado de un operador, desde la que puede reanudar tras un fallo.',
    note: 'En una carga incremental es la marca (instante o identificador) hasta la que ya se extrajo. No garantiza que no queden cambios anteriores a ella: una confirmación tardía o un borrado se le escapan.' },
  { id: 'at-most-once', es: 'A lo sumo una vez', en: 'At-most-once', modules: BVS,
    definition: 'Cada evento se entrega al procesador cero o una veces: puede perderse, no se reentrega.',
    note: 'Se obtiene confirmando el offset antes de procesar y sin reintentar escrituras dudosas.' },
  { id: 'at-least-once', es: 'Al menos una vez', en: 'At-least-once', modules: BVS,
    definition: 'Cada evento admitido por el intermediario se entrega una o más veces: no se pierde, pero puede procesarse de nuevo.',
    note: 'Se obtiene confirmando después de procesar. Los efectos duplicados se evitan con un destino idempotente. No cubre lo que se descarta antes de entrar (búfer lleno con política de descarte).' },
  { id: 'exactly-once', es: 'Exactamente una vez', en: 'Exactly-once', modules: BVS,
    definition: 'El efecto de cada evento se refleja una sola vez en el resultado, aunque internamente se haya reentregado.',
    note: 'Es una garantía sobre los efectos, no sobre las entregas, y solo vale dentro de los límites que participan en la transacción.' },
  { id: 'idempotence', es: 'Idempotencia', en: 'Idempotence', modules: BOTH,
    definition: 'Propiedad de una operación que produce el mismo resultado al aplicarse una o varias veces (por ejemplo, un upsert por clave).',
    note: 'No es lo mismo que deduplicar: la idempotencia hace inofensiva la repetición; la deduplicación la detecta y la descarta.' },
  { id: 'deduplication', es: 'Deduplicación', en: 'Deduplication', modules: BVS,
    definition: 'Detección y descarte de eventos repetidos mediante una clave de negocio y un estado de claves ya vistas.' },
  { id: 'dead-letter', es: 'Cola de errores', en: 'Dead Letter Queue', modules: BVS,
    definition: 'Destino aparte donde se envían los eventos que no pueden procesarse, para revisarlos sin detener el flujo.' },
  { id: 'scheduler', es: 'Planificador', en: 'Scheduler', modules: BVS,
    definition: 'Componente que dispara la ejecución de un lote según un reloj o una condición.' },
  { id: 'staging', es: 'Zona de preparación', en: 'Staging Area', modules: BOTH,
    definition: 'Almacenamiento temporal donde los registros esperan a la siguiente ejecución por lotes.',
    note: 'En ETL es el área de staging: la zona, fuera del destino analítico, donde aterrizan los datos extraídos antes de transformarlos. Puede ser transitoria o persistente; si es persistente, ETL también conserva los datos crudos.' },
  { id: 'sink', es: 'Destino de datos', en: 'Data Sink', modules: BVS,
    definition: 'Sistema donde se persisten los resultados (tabla, almacén analítico, índice).' },

  /* ── ETL frente a ELT ──────────────────────────────────────────────── */
  { id: 'etl', es: 'ETL', en: 'Extract, Transform, Load', modules: ETL,
    definition: 'Estrategia de integración que extrae los datos, los transforma en un motor externo al destino y carga en el destino analítico solo el resultado.',
    note: 'No implica descartar los datos crudos (puede conservarlos en un staging persistente), ni herramientas tradicionales, ni menor escalabilidad. Puede combinarse con ELT en una arquitectura híbrida.' },
  { id: 'elt', es: 'ELT', en: 'Extract, Load, Transform', modules: ETL,
    definition: 'Estrategia de integración que extrae los datos, los carga sin transformar en la zona Raw del destino analítico y los transforma allí, con el motor del propio destino.',
    note: 'No significa cargar sin validar: admite controles en la ingestión. No es siempre más rápida ni más barata, y no exige una plataforma en la nube.' },
  { id: 'extraction', es: 'Extracción', en: 'Extraction', modules: ETL,
    definition: 'Lectura de los datos desde los sistemas de origen, completa o limitada a lo que cambió, sin modificarlos.' },
  { id: 'transformation', es: 'Transformación', en: 'Transformation', modules: ETL,
    definition: 'Conjunto de operaciones que llevan los datos de origen a la forma publicable: estandarizar, convertir, validar, deduplicar, integrar y agregar.',
    note: 'Conviene distinguir el cambio de formato, el de tipo y el de contenido: solo el último añade o altera información.' },
  { id: 'load', es: 'Carga', en: 'Load', modules: ETL,
    definition: 'Escritura de los datos en el destino. En ETL se carga el resultado ya transformado; en ELT, primero los datos originales.',
    note: 'La estrategia de carga (INSERT, APPEND, OVERWRITE, MERGE) decide qué ocurre si la carga se repite.' },
  { id: 'raw-zone', es: 'Zona Raw', en: 'Raw Zone', modules: ETL,
    definition: 'Capa del destino analítico donde se guardan los datos tal como llegaron de la fuente, sin transformar.',
    note: 'No es una tabla para el negocio y no está exenta de las reglas de protección de datos: lo que entra en claro queda en claro mientras dure la retención.' },
  { id: 'analytical-destination', es: 'Destino analítico', en: 'Analytical Destination', modules: ETL,
    definition: 'Plataforma donde se publican los datos para su consulta y análisis. En ELT es, además, el motor que ejecuta las transformaciones.',
    note: 'En esta plataforma es abstracto: no representa ningún producto.' },
  { id: 'business-key', es: 'Clave de negocio', en: 'Business Key', modules: ETL,
    definition: 'Atributo que identifica un hecho para el negocio, como el número de transacción, con independencia de cuántas veces llegue su registro.',
    note: 'No es el identificador del registro de origen: dos registros distintos pueden traer la misma clave de negocio, y eso es un duplicado.' },
  { id: 'quarantine', es: 'Cuarentena', en: 'Quarantine', modules: ETL,
    definition: 'Zona donde se apartan los registros que incumplen una regla, con la regla, el campo, el valor encontrado y la operación que los rechazó.',
    note: 'No es una papelera: el registro se conserva y queda pendiente de una corrección o de una decisión.' },
  { id: 'exact-duplicate', es: 'Duplicado exacto', en: 'Exact Duplicate', modules: ETL,
    definition: 'Registro que repite la clave de negocio y todos los datos de otro ya adquirido. Prevalece uno según un criterio explícito y el otro se aparta.',
    note: 'No siempre se elimina: se conserva como evidencia de que la fuente lo envió dos veces; lo que se evita es publicarlo dos veces.' },
  { id: 'conflicting-duplicate', es: 'Duplicado contradictorio', en: 'Conflicting Duplicate', modules: ETL,
    definition: 'Registros con la misma clave de negocio y datos distintos. No puede resolverse sin una política que defina la fuente de verdad.',
    note: '«El último gana» es una política posible, no una verdad: debe decidirla el negocio.' },
  { id: 'referential-integrity', es: 'Integridad referencial', en: 'Referential Integrity', modules: ETL,
    definition: 'Condición por la que toda referencia apunta a un elemento existente: cada cliente de una transacción está en el catálogo maestro.',
    note: 'Como métrica: registros con cliente en el catálogo entre registros evaluados. Un INNER JOIN no la comprueba: descarta en silencio lo que no tiene pareja.' },
  { id: 'cardinality', es: 'Cardinalidad', en: 'Cardinality', modules: ETL,
    definition: 'Número de filas de una tabla que corresponden a cada fila de otra en una relación (uno a uno, uno a muchos, muchos a muchos).',
    note: 'Si la clave del catálogo se repite, la relación deja de ser «muchos a uno» y el JOIN multiplica filas e infla los indicadores.' },
  { id: 'full-load', es: 'Carga completa', en: 'Full Load', modules: ETL,
    definition: 'Extracción y carga de todo el contenido de la fuente en cada ejecución.',
    note: 'Refleja también borrados y correcciones. Su límite es el volumen, no la corrección.' },
  { id: 'incremental-load', es: 'Carga incremental', en: 'Incremental Load', modules: ETL,
    definition: 'Extracción y carga solo de lo que cambió desde la ejecución anterior, delimitado por un punto de control.',
    note: 'Por marca temporal no detecta filas eliminadas ni cambios confirmados con una marca anterior al punto de control.' },
  { id: 'change-data-capture', es: 'Captura de cambios', en: 'Change Data Capture', modules: ETL,
    definition: 'Técnica que lee el registro de cambios de la fuente para obtener inserciones, modificaciones y eliminaciones en el orden en que se confirmaron.',
    note: 'Captura lo que una consulta por marca temporal no ve, a cambio de requerir acceso al registro de cambios y más operación.' },
  { id: 'merge-upsert', es: 'Combinación por clave', en: 'MERGE / UPSERT', modules: ETL,
    definition: 'Estrategia de carga que inserta las filas cuya clave no existe en el destino y actualiza las que ya existen.',
    note: 'Es idempotente solo si la clave es estable y única. Con una clave repetida en el lote, una fila sobrescribe a otra sin aviso.' },
  { id: 'data-lineage', es: 'Linaje de datos', en: 'Data Lineage', modules: ETL,
    definition: 'Registro de la procedencia de cada dato: de qué fuentes, lotes y registros proviene y qué reglas, en qué versión, lo transformaron.',
    note: 'No es el diagrama del pipeline: debe permitir ir de un indicador concreto a los registros de origen que lo componen.' },
  { id: 'data-masking', es: 'Enmascaramiento', en: 'Data Masking', modules: ETL,
    definition: 'Sustitución de parte de un valor sensible por caracteres de relleno para que no se muestre completo.',
    note: 'No es anonimización: lo que queda visible puede bastar para reidentificar a la persona.' },
  { id: 'pseudonymization', es: 'Seudonimización', en: 'Pseudonymization', modules: ETL,
    definition: 'Sustitución de un identificador personal por un seudónimo estable, de modo que no pueda atribuirse a una persona sin información adicional guardada aparte.',
    note: 'El dato seudonimizado sigue siendo un dato personal: la reidentificación es posible con la información adicional.' },
  { id: 'data-minimization', es: 'Minimización de datos', en: 'Data Minimization', modules: ETL,
    definition: 'Principio de recoger y conservar solo los datos personales necesarios para la finalidad declarada, y solo durante el tiempo necesario.',
    note: 'No es cifrar ni enmascarar: es no almacenar lo que no hace falta.' },
  { id: 'atomicity', es: 'Atomicidad', en: 'Atomicity', modules: ETL,
    definition: 'Propiedad de una operación que se aplica completa o no se aplica: si falla a la mitad, se revierte y el destino queda como estaba.',
    note: 'No es idempotencia: la atomicidad evita la publicación parcial; la idempotencia hace inofensiva la repetición.' },
  { id: 'completeness', es: 'Completitud', en: 'Completeness', modules: ETL,
    definition: 'Dimensión de calidad: celdas obligatorias con valor entre celdas obligatorias esperadas.',
    note: 'Un nulo en un campo opcional no la reduce: un nulo no siempre es un error.' },
  { id: 'validity', es: 'Validez', en: 'Validity', modules: ETL,
    definition: 'Dimensión de calidad: registros cuyos valores cumplen el formato y las reglas definidos entre registros evaluados.',
    note: 'Válido no significa exacto: una fecha puede existir en el calendario y no ser la fecha real de la venta.' },
  { id: 'uniqueness', es: 'Unicidad', en: 'Uniqueness', modules: ETL,
    definition: 'Dimensión de calidad: claves de negocio distintas entre registros evaluados. Vale 1 cuando ningún hecho está repetido.' },
  { id: 'consistency', es: 'Consistencia', en: 'Consistency', modules: ETL,
    definition: 'Dimensión de calidad: claves de negocio sin versiones contradictorias entre claves distintas.',
    note: 'Aquí es una dimensión de calidad de los datos, no la consistencia transaccional de una base de datos.' },
  { id: 'canonical-schema', es: 'Esquema canónico', en: 'Canonical Schema', modules: ETL,
    definition: 'Estructura común, con nombres y tipos acordados, a la que se llevan los datos de fuentes que nombran y organizan los campos de forma distinta.',
    note: 'Estandarizar hacia el esquema canónico renombra y aplana; no corrige los valores.' },
  { id: 'materialization', es: 'Materialización', en: 'Materialization', modules: ETL,
    definition: 'Persistencia del resultado de una transformación como tabla o vista en el destino, para no recalcularlo en cada consulta.',
    note: 'Cada capa materializada ocupa almacenamiento y hay que mantenerla al día cuando cambian los datos o las reglas.' },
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
