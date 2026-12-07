import type { Strategy } from '../domain/types';

export type JoinChoice = 'left' | 'inner';
/** Delegación del escenario: ninguna o completa (predicado, proyección y agregación, según lo que admita cada conector). */
export type PushdownId = 'none' | 'full';

export interface ChapterVariant { id: string; label: string; strategy: Strategy; pushdown: PushdownId }

export type StageViewId = 'plan' | 'comparison' | 'sources';
export const STAGE_VIEWS: readonly { id: StageViewId; label: string; hint: string }[] = [
  { id: 'plan', label: 'Plan', hint: 'Fuentes, operadores según su ubicación y resultado' },
  { id: 'comparison', label: 'Comparador', hint: 'Integración y federación con la misma instantánea, y su equivalencia' },
  { id: 'sources', label: 'Fuentes', hint: 'Explorador de las fuentes: motor simulado, capacidades, versión y filas' },
];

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
  /** Guion sugerido para el docente. */
  notes?: readonly string[];
}

const pending = (id: number, title: string, objective: string): Chapter => ({ id, title, objective, status: 'pending' });

/** Los 16 capítulos de la especificación. Esta vertical implementa el 1, el 3 y el 4. */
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
  pending(2, 'Sistemas heterogéneos', 'Describir fuentes, esquemas y capacidades de cada conector.'),
  {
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
  pending(5, 'Plan de ejecución', 'Leer un plan lógico y su plan físico.'),
  pending(6, 'Predicate Pushdown', 'Calcular la transferencia con y sin filtro delegado.'),
  pending(7, 'Projection y Aggregation Pushdown', 'Explicar qué agregados se pueden combinar.'),
  pending(8, 'Joins distribuidos', 'Comparar estrategias de join y sus cardinalidades.'),
  pending(9, 'Vigencia y consistencia', 'Explicar por qué dos rutas dan cifras distintas en un instante.'),
  pending(10, 'Caché y materialización', 'Predecir aciertos, expiración y riesgo de datos viejos.'),
  pending(11, 'Rendimiento y costos', 'Separar lo observado, lo estimado y lo supuesto.'),
  pending(12, 'Disponibilidad', 'Elegir una política ante una fuente caída.'),
  pending(13, 'Seguridad y privacidad', 'Mostrar que una optimización no salta permisos.'),
  pending(14, 'Gobernanza y linaje', 'Rastrear una cifra hasta sus registros y versiones.'),
  pending(15, 'Arquitecturas híbridas', 'Justificar una combinación.'),
  pending(16, 'Laboratorio', 'Explorar parámetros y defender una predicción.'),
];

/** Capítulos con interfaz. Solo estos se ofrecen en el selector y en la navegación. */
export const AVAILABLE_CHAPTERS: readonly Chapter[] = CHAPTERS.filter((c) => c.status === 'available');

/** `true` solo para un entero que identifica un capítulo con interfaz (rechaza texto, decimales, NaN y capítulos pendientes). */
export const isAvailableChapter = (id: unknown): id is number => typeof id === 'number' && AVAILABLE_CHAPTERS.some((c) => c.id === id);

export const chapterById = (id: number): Chapter => AVAILABLE_CHAPTERS.find((c) => c.id === id) ?? AVAILABLE_CHAPTERS[0];

/** Variantes de un capítulo disponible (siempre hay al menos una). */
export const variantsOf = (chapter: Chapter): readonly ChapterVariant[] => chapter.variants ?? [];
export const variantOf = (chapter: Chapter, id: string | null | undefined): ChapterVariant => variantsOf(chapter).find((v) => v.id === id) ?? variantsOf(chapter)[0];
