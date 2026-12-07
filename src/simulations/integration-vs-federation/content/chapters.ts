import type { Strategy } from '../domain/types';

export type JoinChoice = 'left' | 'inner';
/**
 * Delegación del escenario: ninguna, solo el filtro, filtro y proyección, o completa (también la agregación). En todos los
 * casos solo se delega lo que admite cada conector.
 */
export type PushdownId = 'none' | 'predicate' | 'projection' | 'full' | 'unsafe';
/** Forma de la consulta del escenario (véase queryFor). `bogota`: variante de diferencia semántica (catálogo propio). */
export type QueryShape = 'base' | 'filtered' | 'avg' | 'distinct' | 'bogota';

export interface ChapterVariant { id: string; label: string; strategy: Strategy; pushdown: PushdownId; shape?: QueryShape }

export type StageViewId = 'plan' | 'comparison' | 'sources' | 'planning' | 'transfer' | 'joins' | 'freshness' | 'cache' | 'costs' | 'availability' | 'security' | 'lineage' | 'hybrid' | 'lab';
export const STAGE_VIEWS: readonly { id: StageViewId; label: string; hint: string }[] = [
  { id: 'plan', label: 'Plan', hint: 'Fuentes, operadores según su ubicación y resultado' },
  { id: 'comparison', label: 'Comparador', hint: 'Integración y federación con la misma instantánea, y su equivalencia' },
  { id: 'sources', label: 'Fuentes', hint: 'Explorador de las fuentes: motor simulado, esquema, capacidades, versión y filas' },
  { id: 'planning', label: 'Planificación', hint: 'Plan lógico frente a plan físico y decisiones del planificador' },
  { id: 'transfer', label: 'Transferencia', hint: 'Bytes, filas y columnas que cruzan la red por fuente, con y sin delegación' },
  { id: 'joins', label: 'Joins', hint: 'Estrategias de join distribuido, cardinalidades y claves' },
  { id: 'freshness', label: 'Vigencia', hint: 'Versión, lectura y modificación de cada tabla, y por qué dos rutas dan cifras distintas en un instante' },
  { id: 'cache', label: 'Caché', hint: 'Línea de tiempo de aciertos, expiraciones y datos viejos servidos; materialización' },
  { id: 'costs', label: 'Costos', hint: 'Lo observado, lo estimado por el modelo y lo supuesto en el costo' },
  { id: 'availability', label: 'Disponibilidad', hint: 'Fuente caída, lenta o con timeout: fallo frente a resultado parcial' },
  { id: 'security', label: 'Seguridad', hint: 'Rol, política aplicada, enmascaramiento, exposición en el motor y caché con contexto de autorización' },
  { id: 'lineage', label: 'Linaje', hint: 'De una cifra del resultado a sus registros, operadores y versiones' },
  { id: 'hybrid', label: 'Híbridas', hint: 'Combinaciones de integración, federación, caché y materialización, con las cifras del dominio' },
  { id: 'lab', label: 'Laboratorio', hint: 'Parámetros solicitados, aceptados y generados, y una predicción frente al resultado del motor' },
];
const DEFAULT_STAGES: readonly StageViewId[] = ['plan', 'comparison', 'sources'];

export interface Chapter {
  id: number;
  title: string;
  /** `pending`: declarado en la especificación, todavía sin interfaz. No se ofrece ni se muestra como terminado. */
  status: 'available' | 'pending';
  /** Objetivo observable (especificación §1). */
  objective: string;
  /** Pregunta que abre el capítulo. */
  guide?: string;
  /** Texto de apertura (panel de explicación). */
  intro?: string;
  variants?: readonly ChapterVariant[];
  /** Vista del escenario con la que abre el capítulo. */
  stage?: StageViewId;
  /** Pestañas del escenario que ofrece el capítulo (por defecto: plan, comparador y fuentes). */
  stages?: readonly StageViewId[];
  /** Formato de código con el que abre el panel lateral (por defecto SQL). */
  codeKind?: 'sql' | 'python' | 'explain';
  /** Guion sugerido para el docente. */
  notes?: readonly string[];
}

/** Los 16 capítulos de la especificación, todos con interfaz. */
export const CHAPTERS: readonly Chapter[] = [
  {
    id: 1, title: 'Fundamentos', status: 'available', stage: 'plan',
    objective: 'Distinguir integración física, integración lógica y federación a partir de un mismo informe.',
    guide: '¿Cómo llega el mismo informe de ventas por ciudad a la pantalla si los datos viven en tres sistemas distintos?',
    intro: 'Un informe de ventas por ciudad necesita transacciones de la tienda en línea y del ERP, y la ciudad que solo conoce el CRM. Hay dos rutas: copiar todo a un almacén central y consultar la copia (integración física), o descomponer la consulta y ejecutarla donde viven los datos (federación).',
    variants: [
      { id: 'federation', label: 'Federación: se consulta en origen', strategy: 'federation', pushdown: 'none' },
      { id: 'integration', label: 'Integración: se consulta la copia', strategy: 'integration', pushdown: 'none' },
    ],
    notes: [
      'Ejecute primero la federación y luego la integración: el resultado final es el mismo.',
      'Abra el comparador: las dos rutas leen la misma instantánea y la referencia independiente confirma el resultado.',
      'Pregunte qué ruta «no copia datos» antes de mirar los bytes: ambas los mueven, en momentos distintos.',
    ],
  },
  {
    id: 2, title: 'Sistemas heterogéneos', status: 'available', stage: 'sources', stages: ['sources', 'plan'],
    objective: 'Describir fuentes, esquemas y capacidades de cada conector, y deducir qué se puede delegar a cada uno.',
    guide: '¿Qué sabe hacer cada fuente por sí misma y qué consecuencias tiene para lo que se puede delegar?',
    intro: 'Las cuatro fuentes hablan lenguajes distintos: un SQL relacional, un ERP con otros nombres de columna, una API de objetos que solo filtra por igualdad y una API REST que devuelve documentos completos. Sus conectores simulados declaran qué admiten; esa declaración fija lo que el planificador puede delegar.',
    variants: [{ id: 'delegated', label: 'Con delegación', strategy: 'federation', pushdown: 'full' }],
    notes: [
      'Recorra las cuatro fuentes y compare la matriz de capacidades antes de abrir el plan.',
      'Señale los nombres de columna del ERP (valor, cliente) frente a los canónicos (amount, customer_id).',
      'Muestre las columnas marcadas como personales: se verán de nuevo en el capítulo de seguridad.',
    ],
  },  {
    id: 3, title: 'Integración materializada', status: 'available', stage: 'plan',
    objective: 'Seguir extracción, carga y consulta en el almacén: la consulta ya no toca las fuentes.',
    guide: '¿Qué pasa en la carga y qué queda para la consulta cuando los datos ya están en el DWH?',
    intro: 'La integración materializada separa dos fases. En la carga (al sincronizar) se extrae cada tabla completa, se lleva a la red, se unifica al modelo canónico y se guarda como fact_sales y dim_customer. En la consulta solo se lee esa copia.',
    variants: [{ id: 'materialized', label: 'Integración materializada', strategy: 'integration', pushdown: 'none' }],
    notes: [
      'Señale las dos fases del diagrama: la red solo se usa en la carga.',
      'Pida a la clase que prediga cuántos bytes cruzan la red en la consulta antes de llegar al operador de lectura del DWH.',
      'Recuerde que la copia es tan vigente como su última sincronización (capítulo 9).',
    ],
  },
  {
    id: 4, title: 'Federación y virtualización', status: 'available', stage: 'plan',
    objective: 'Seguir la consulta federada operador por operador e identificar dónde corre cada uno.',
    guide: '¿Qué hace cada fuente y qué hace el motor federado cuando se ejecuta una sola consulta lógica?',
    intro: 'La federación descompone una consulta lógica: cada fuente ejecuta lo que su conector admite (delegación) y el motor federado combina el resto. Los datos viajan en cada consulta, por eso importa cuánto se delega.',
    variants: [
      { id: 'delegated', label: 'Con delegación', strategy: 'federation', pushdown: 'full' },
      { id: 'plain', label: 'Sin delegación', strategy: 'federation', pushdown: 'none' },
    ],
    notes: [
      'Compare las dos variantes: cambian los bytes, el resultado no.',
      'Observe que el ERP no agrega: su agregación parcial corre en el motor federado.',
      'Use el conmutador LEFT/INNER para mostrar que la diferencia es un cliente sin correspondencia, no un error.',
    ],
  },
  {
    id: 5, title: 'Plan de ejecución', status: 'available', stage: 'planning', stages: ['planning', 'plan'], codeKind: 'explain',
    objective: 'Leer un plan lógico y su plan físico, y explicar cada decisión del planificador.',
    guide: '¿En qué se convierte una consulta lógica cuando el planificador conoce las capacidades de cada fuente?',
    intro: 'La consulta es una descripción de qué se quiere. El plan físico decide dónde corre cada operador: en la fuente (delegado) o en el motor federado. Cada decisión queda registrada. El EXPLAIN es una vista ilustrativa del plan, no la salida de un motor real.',
    variants: [
      { id: 'delegated', label: 'Con delegación', strategy: 'federation', pushdown: 'full' },
      { id: 'plain', label: 'Sin delegación', strategy: 'federation', pushdown: 'none' },
    ],
    notes: [
      'Compare el plan físico con y sin delegación: el plan lógico es el mismo.',
      'Lea las decisiones del planificador: cada una cita la fuente y la capacidad que falta.',
      'Pulse un nodo del plan físico: el EXPLAIN resalta su línea.',
    ],
  },
  {
    id: 6, title: 'Predicate Pushdown', status: 'available', stage: 'transfer', stages: ['transfer', 'plan'],
    objective: 'Calcular la transferencia con y sin filtro delegado, y ver cómo cambia con la selectividad.',
    guide: '¿Cuántas filas cruzan la red si el filtro se aplica en la fuente en lugar de en el motor federado?',
    intro: 'Un filtro puede aplicarse en la fuente (delegado) o después de transferir. Delegarlo reduce filas y bytes si la fuente lo admite. La cantidad ahorrada depende de la selectividad: la fracción de filas que cumple el filtro.',
    variants: [
      { id: 'none', label: 'Sin delegación', strategy: 'federation', pushdown: 'none', shape: 'filtered' },
      { id: 'predicate', label: 'Filtro delegado', strategy: 'federation', pushdown: 'predicate', shape: 'filtered' },
      { id: 'semantic-safe', label: 'Semántica distinta: plan correcto', strategy: 'federation', pushdown: 'predicate', shape: 'bogota' },
      { id: 'semantic-unsafe', label: 'Semántica distinta: delegación insegura', strategy: 'federation', pushdown: 'unsafe', shape: 'bogota' },
    ],
    notes: [
      'Ejecute las dos primeras variantes: el resultado es el mismo, cambian las filas transferidas por fuente.',
      'Mueva la selectividad del laboratorio de 10 % a 100 %: con 100 % delegar no ahorra nada.',
      'Observe que el CRM no recibe el filtro: la consulta no lo aplica a la dimensión.',
      'Pase a «Semántica distinta»: el CRM compara sin mayúsculas ni tildes; el plan correcto filtra en el motor y la delegación insegura devuelve otro resultado.',
    ],
  },
  {
    id: 7, title: 'Projection y Aggregation Pushdown', status: 'available', stage: 'transfer', stages: ['transfer', 'plan'],
    objective: 'Explicar qué agregados se pueden combinar a partir de parciales y qué conectores pueden agregar.',
    guide: '¿Qué agregados se pueden calcular por partes en cada fuente y combinar después, y cuáles no?',
    intro: 'La proyección delegada deja fuera de la red las columnas que la consulta no usa. La agregación delegada calcula parciales en la fuente y el motor los combina. SUM, COUNT, MIN y MAX se combinan; AVG se descompone en SUM y COUNT; COUNT DISTINCT no se puede combinar a partir de parciales.',
    variants: [
      { id: 'projection', label: 'Proyección delegada', strategy: 'federation', pushdown: 'projection', shape: 'avg' },
      { id: 'avg', label: 'Agregación delegada (con AVG)', strategy: 'federation', pushdown: 'full', shape: 'avg' },
      { id: 'distinct', label: 'Con COUNT DISTINCT', strategy: 'federation', pushdown: 'full', shape: 'distinct' },
    ],
    notes: [
      'Con AVG, la agregación se delega: la fuente devuelve SUM y COUNT y el motor calcula el promedio.',
      'Con COUNT DISTINCT, el planificador no delega: sumar conteos distintos parciales contaría dos veces.',
      'El ERP no agrega: su agregación parcial siempre corre en el motor federado.',
    ],
  },
  {
    id: 8, title: 'Joins distribuidos', status: 'available', stage: 'joins', stages: ['joins', 'plan'],
    objective: 'Comparar estrategias de join distribuido y explicar el efecto de la cardinalidad y de las claves nulas o duplicadas.',
    guide: '¿Dónde conviene que corra el join cuando las dos tablas viven en sistemas distintos, y qué pasa con las claves repetidas o nulas?',
    intro: 'Un join entre sistemas puede traer ambas tablas al motor, mover solo la pequeña, enviar las claves a la fuente (semi-join), delegar el join a la fuente o repartir el trabajo en particiones (broadcast, shuffle). Cuántas filas salen depende de la cardinalidad de las claves: una clave nula nunca empareja.',
    variants: [{ id: 'federation', label: 'Federación sin delegación', strategy: 'federation', pushdown: 'none' }],
    notes: [
      'Empiece por el escenario del informe y cambie la estrategia: las filas del resultado no cambian, los bytes sí.',
      'Pase al caso «Muchos a muchos» y observe cómo el join multiplica las filas.',
      'Con el CRM, que no hace joins, «Delegado» no es posible y el planificador vuelve a «Centralizado» con su motivo.',
    ],
  },
  {
    id: 9, title: 'Vigencia y consistencia', status: 'available', stage: 'freshness', stages: ['freshness', 'plan'],
    objective: 'Explicar por qué dos rutas dan cifras distintas en un instante.',
    guide: '¿Por qué la integración y la federación pueden dar cifras distintas a la misma hora, si la consulta es la misma?',
    intro: 'Cada tabla tiene una versión, una hora de modificación en origen y una hora de lectura. La copia integrada es tan vigente como su última sincronización; la federación lee en origen al consultar. Si las fuentes se leen en instantes distintos y sin coordinación, la combinación puede no haber existido nunca en la empresa. Los instantes son del reloj simulado.',
    variants: [
      { id: 'federation', label: 'Federación: se consulta en origen', strategy: 'federation', pushdown: 'none' },
      { id: 'integration', label: 'Integración: se consulta la copia', strategy: 'integration', pushdown: 'none' },
    ],
    notes: [
      'Empiece por «Instantánea integrada anterior»: la diferencia de cifras se explica por las versiones leídas.',
      'Pase a «Lecturas de versiones diferentes»: nadie se equivocó, pero la combinación no es una instantánea consistente.',
      'Pregunte qué instante de reloj sería «ahora» si cada fuente se leyera cuando responde.',
    ],
  },
  {
    id: 10, title: 'Caché y materialización', status: 'available', stage: 'cache', stages: ['cache', 'plan'],
    objective: 'Predecir aciertos, expiración y riesgo de datos viejos.',
    guide: '¿Cuándo una caché acierta, cuándo expira y cuándo sirve un dato que ya cambió en origen?',
    intro: 'Una caché guarda el resultado de una consulta. Con solo TTL, un acierto puede servir datos viejos hasta que expire; con invalidación, una versión nueva en origen la descarta. La clave incluye el contexto de autorización: lo guardado para un rol no se sirve a otro. La materialización guarda además resultados parciales o completos que se refrescan en instantes fijos. Todo corre con reloj simulado.',
    variants: [{ id: 'federation', label: 'Federación: se consulta en origen', strategy: 'federation', pushdown: 'none' }],
    notes: [
      'Con TTL, observe el acierto desactualizado tras el cambio de t = 60 s; con invalidación no ocurre.',
      'Observe que el gestor regional falla la caché aunque el analista ya la llenó: la clave incluye la autorización.',
      'Compare la materialización completa (0 B en la consulta, pero puede estar vieja) con la parcial.',
    ],
  },
  {
    id: 11, title: 'Rendimiento y costos', status: 'available', stage: 'costs', stages: ['costs', 'plan'],
    objective: 'Separar lo observado, lo estimado y lo supuesto.',
    guide: '¿Qué cifras de rendimiento y de costo mide el motor, cuáles estima un modelo y cuáles son supuestos de quien configura?',
    intro: 'Los bytes y las filas son observados: los cuenta el motor al ejecutar el plan. La latencia es estimada por un modelo lineal (camino crítico). Los precios y el horizonte son supuestos, en unidades ilustrativas que no son tarifas de ningún proveedor. El costo combina los tres, por eso cambia si se cambia un supuesto aunque los volúmenes no cambien.',
    variants: [
      { id: 'plain', label: 'Federación sin delegación', strategy: 'federation', pushdown: 'none' },
      { id: 'delegated', label: 'Federación con delegación', strategy: 'federation', pushdown: 'full' },
    ],
    notes: [
      'Señale las tres etiquetas: Observado, Estimado por el modelo y Supuesto.',
      'Cambie el número de consultas: la integración paga la carga una vez y la federación paga en cada consulta.',
      'Pida un valor fuera de rango (150 % de caché) y lea el valor aceptado por el modelo.',
    ],
  },
  {
    id: 12, title: 'Disponibilidad', status: 'available', stage: 'availability', stages: ['availability', 'plan'],
    objective: 'Elegir una política ante una fuente caída.',
    guide: '¿Qué entrega la consulta cuando una fuente no responde, y cuándo es honesto publicar un resultado parcial?',
    intro: 'Una fuente caída o que supera el tiempo máximo no es «cero filas»: su dato es desconocido. Con la política «fallar» la consulta no entrega cifra; con «parcial» entrega lo que pudo calcular y lo rotula con su completitud. Hay fuentes sin las cuales ni siquiera un parcial es posible.',
    variants: [{ id: 'federation', label: 'Federación: se consulta en origen', strategy: 'federation', pushdown: 'none' }],
    notes: [
      'Marque el ERP como caído y compare «Fallar» con «Parcial»: el parcial lleva la marca y la completitud.',
      'Marque el CRM como caído: sin la dimensión no hay parcial posible, aunque la política lo permita.',
      'Use el incidente «Reintento»: el segundo intento responde y la latencia incluye la espera.',
    ],
  },
  {
    id: 13, title: 'Seguridad y privacidad', status: 'available', stage: 'security', stages: ['security', 'plan'],
    objective: 'Mostrar que una optimización no salta permisos.',
    guide: '¿Qué ve cada rol cuando la consulta se delega, se copia o se guarda en caché, y dónde se aplica cada control?',
    intro: 'Las políticas se evalúan antes de planificar y se inyectan en el plan: la del gestor regional añade el filtro por ciudad y un INNER JOIN; los datos personales se enmascaran antes de salir de la frontera. Ni la delegación ni la caché saltan los permisos: la clave de caché incluye el contexto de autorización. Es un modelo educativo y local, no una implementación de seguridad empresarial.',
    variants: [
      { id: 'federation', label: 'Federación sin delegación', strategy: 'federation', pushdown: 'none' },
      { id: 'delegated', label: 'Federación con delegación', strategy: 'federation', pushdown: 'full' },
      { id: 'integration', label: 'Integración: se consulta la copia', strategy: 'integration', pushdown: 'none' },
    ],
    notes: [
      'Cambie de rol con la misma solicitud de ventas: el gestor ve solo Bogotá y la política queda registrada.',
      'Pida el detalle de clientes con el rol de auditoría y con el de administrador: el enmascaramiento ocurre antes de salir de la frontera.',
      'Cambie la variante (delegación, copia): el resultado del gestor no cambia; la política se aplicó antes de planificar.',
    ],
  },
  {
    id: 14, title: 'Gobernanza y linaje', status: 'available', stage: 'lineage', stages: ['lineage', 'plan'],
    objective: 'Rastrear una cifra hasta sus registros y versiones.',
    guide: '¿De qué registros, fuentes, operadores y versiones sale una cifra concreta del informe?',
    intro: 'El linaje distingue tres cosas: la procedencia (qué registros de origen contribuyen), la ejecución (qué operadores los transformaron y dónde corrieron) y la versión (qué versión de cada tabla se leyó y cuándo). Se reconstruye desde las versiones registradas en la ejecución, no desde el estado actual de las fuentes, y la suma de las contribuciones debe reconstruir la celda.',
    variants: [
      { id: 'federation', label: 'Federación: se consulta en origen', strategy: 'federation', pushdown: 'none' },
      { id: 'integration', label: 'Integración: se consulta la copia', strategy: 'integration', pushdown: 'none' },
    ],
    notes: [
      'Elija «Bogotá» y «Ventas»: la tabla de procedencia suma la cifra y la marca de reconstrucción lo confirma.',
      'Elija «Sin correspondencia»: la procedencia muestra un cliente sin fila en el CRM.',
      'Active el cambio del CRM: la federación ve la versión 2 y la integración, que se sincronizó antes, la versión 1.',
    ],
  },
  {
    id: 15, title: 'Arquitecturas híbridas', status: 'available', stage: 'hybrid', stages: ['hybrid', 'plan'],
    objective: 'Justificar una combinación.',
    guide: '¿Qué combinación de integración, federación, caché y materialización conviene, según qué criterio?',
    intro: 'Las arquitecturas reales combinan: integrar lo que cambia poco, federar lo volátil, poner una caché sobre la federación o materializar solo una parte. Cada combinación cambia los bytes, la vigencia, la latencia, el costo y la disponibilidad. No hay una recomendación universal: la mejor opción depende del criterio que se priorice, y varias cifras no se evalúan para todas las opciones.',
    variants: [
      { id: 'federation', label: 'Federación: se consulta en origen', strategy: 'federation', pushdown: 'none' },
      { id: 'integration', label: 'Integración: se consulta la copia', strategy: 'integration', pushdown: 'none' },
    ],
    notes: [
      'Cambie el criterio y observe que la opción marcada cambia: no hay una ganadora para todo.',
      'Mire la materialización parcial: ¿qué pasa si lo que cambia son los hechos y no la dimensión?',
      'Pida a cada grupo que defienda una combinación con dos cifras de la tabla y una cifra que la tabla no tiene.',
    ],
  },
  {
    id: 16, title: 'Laboratorio', status: 'available', stage: 'lab', stages: ['lab', 'plan'],
    objective: 'Explorar parámetros y defender una predicción.',
    guide: '¿Qué predice usted antes de ejecutar, y cuánto se parece el resultado del motor a esa predicción?',
    intro: 'El laboratorio combina estrategia, delegación, selectividad, fuentes caídas, caché y horizonte de costos. Cada parámetro muestra el valor solicitado, el aceptado (saneado: el motor nunca recibe un valor fuera de rango) y lo que el motor generó. Primero se registra una predicción y después se ejecuta; la semilla es determinista, así que los mismos parámetros dan el mismo resultado.',
    variants: [
      { id: 'federation', label: 'Federación sin delegación', strategy: 'federation', pushdown: 'none' },
      { id: 'delegated', label: 'Federación con delegación', strategy: 'federation', pushdown: 'full' },
    ],
    notes: [
      'Pida una predicción por escrito antes de ejecutar y regístrela: después no se puede cambiar sin volver a empezar.',
      'Pida un valor fuera de rango y lea el valor aceptado: la diferencia queda visible.',
      'Repita la ejecución con los mismos parámetros: el resultado es idéntico (semilla determinista).',
    ],
  },
];

/** Capítulos con interfaz. Solo estos se ofrecen en el selector y en la navegación. */
export const AVAILABLE_CHAPTERS: readonly Chapter[] = CHAPTERS.filter((c) => c.status === 'available');

/** `true` solo para un entero que identifica un capítulo con interfaz (rechaza texto, decimales, NaN y capítulos pendientes). */
export const isAvailableChapter = (id: unknown): id is number => typeof id === 'number' && AVAILABLE_CHAPTERS.some((c) => c.id === id);

export const chapterById = (id: number): Chapter => AVAILABLE_CHAPTERS.find((c) => c.id === id) ?? AVAILABLE_CHAPTERS[0];

/** Pestañas del escenario de un capítulo. */
export const stagesOf = (chapter: Chapter): readonly StageViewId[] => chapter.stages ?? DEFAULT_STAGES;

/** Variantes de un capítulo disponible (siempre hay al menos una). */
export const variantsOf = (chapter: Chapter): readonly ChapterVariant[] => chapter.variants ?? [];
export const variantOf = (chapter: Chapter, id: string | null | undefined): ChapterVariant => variantsOf(chapter).find((v) => v.id === id) ?? variantsOf(chapter)[0];

/** Vistas que recorren el plan del escenario (operador activo, reloj y métricas por operador); las demás tienen sus propias cifras. */
export const PLAN_STAGES: readonly string[] = ['plan', 'planning'];
