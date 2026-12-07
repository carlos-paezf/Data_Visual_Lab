/** Granularidad de la reproducción del programa «Reglas»: una columna de la matriz por paso o una celda por paso. */
export type Granularity = 'rule' | 'cell';

/** Vistas del área de detalle. Cada capítulo abre la suya; en exploración se puede cambiar. */
export type ViewId = 'matrix' | 'table' | 'indicators' | 'rules';

export const VIEWS: readonly { id: ViewId; label: string; hint: string }[] = [
  { id: 'matrix', label: 'Matriz', hint: 'Registros por reglas: el resultado de cada comprobación' },
  { id: 'table', label: 'Tabla', hint: 'Explorador de las tablas de origen: ventas, clientes y facturación' },
  { id: 'indicators', label: 'Indicadores', hint: 'Numerador, denominador, cobertura y resumen del dataset' },
  { id: 'rules', label: 'Reglas', hint: 'Catálogo de reglas: condición, ámbito, severidad y responsable' },
];

/** Conjunto de datos que recorre un capítulo o una variante. `no-billing` es el escenario sin la tabla de facturación. */
export type DatasetId = 'base' | 'no-billing';

/** Posición inicial dentro del programa: `begin`, `end` o un punto de parada concreto. */
export type StartAt = 'begin' | 'end' | number;

export interface Variant {
  id: string;
  label: string;
  granularity: Granularity;
  dataset: DatasetId;
  start?: StartAt;
}

export interface Chapter {
  id: number;
  title: string;
  /** Programa que recorre el capítulo. En este incremento solo existe «rules» (regla a regla o celda a celda). */
  program: 'rules';
  /** Objetivo observable: qué puede hacer el estudiante al terminar. */
  objective: string;
  /** Narrativa breve del capítulo (qué se va a ver y por qué). */
  narrative: string;
  /** Vista con la que abre el capítulo. */
  view: ViewId;
  granularity: Granularity;
  dataset: DatasetId;
  start?: StartAt;
  variants?: readonly Variant[];
}

/** Guion completo de la especificación (§3). Solo los capítulos de `CHAPTERS` están implementados. */
export const ROADMAP: readonly { id: number; title: string; program: string; objective: string }[] = [
  { id: 1, title: 'Fundamentos', program: 'Reglas', objective: 'Explicar por qué el mismo dataset es apto para un propósito y no para otro, a partir de las reglas bloqueantes de cada propósito.' },
  { id: 2, title: 'Data Profiling', program: 'Perfil', objective: 'Distinguir un hallazgo estadístico (nulos, atípicos IQR, patrones) de un incumplimiento de regla.' },
  { id: 3, title: 'Completitud', program: 'Reglas', objective: 'Diferenciar nulo obligatorio, nulo opcional (NOT_APPLICABLE) y cadena vacía.' },
  { id: 4, title: 'Validez', program: 'Reglas', objective: 'Mostrar un valor válido e inexacto (R06) y uno inválido (R03).' },
  { id: 5, title: 'Exactitud', program: 'Reglas', objective: 'Calcular exactitud y cobertura por separado (80 % sobre el 50 %).' },
  { id: 6, title: 'Unicidad', program: 'Reglas', objective: 'Distinguir duplicados excedentes (1) de registros en grupos duplicados (2) y justificar la precedencia.' },
  { id: 7, title: 'Consistencia', program: 'Reglas', objective: 'Explicar por qué R05 no es evaluable y por qué la fuente maestra también puede estar equivocada.' },
  { id: 8, title: 'Oportunidad', program: 'Reglas', objective: 'Predecir el efecto de cambiar el umbral o el instante de evaluación.' },
  { id: 9, title: 'Integridad', program: 'Integridad', objective: 'Distinguir una restricción que impide la escritura de un control que la detecta después.' },
  { id: 10, title: 'Motor de reglas', program: 'Reglas (por celda)', objective: 'Seguir celda a celda la inspección, la incidencia y la métrica; distinguir FAIL de ERROR.' },
  { id: 11, title: 'Índices de calidad', program: 'Reglas + índice', objective: 'Demostrar que un índice alto puede convivir con una regla bloqueante incumplida.' },
  { id: 12, title: 'Causa raíz', program: 'Propagación', objective: 'Separar síntoma, causa inmediata, causa raíz e hipótesis con evidencia.' },
  { id: 13, title: 'Remediación', program: 'Remediación', objective: 'Mostrar que resolver una dimensión puede empeorar otra y que imputar no prueba exactitud.' },
  { id: 14, title: 'Calidad para ML', program: 'ML', objective: 'Comparar métricas de referencia, contaminadas y tratadas sin suponer que el tratamiento siempre mejora.' },
  { id: 15, title: 'Gobernanza', program: 'Gobernanza', objective: 'Asignar cada etapa del ciclo de una incidencia a su rol y separar ejecución técnica de responsabilidad.' },
  { id: 16, title: 'Laboratorio', program: 'Generador', objective: 'Medir la capacidad de detección (precision, recall) frente a una verdad de referencia independiente.' },
];

/** Capítulos implementados en el Incremento B. La estructura admite los dieciséis: basta con añadir entradas. */
export const CHAPTERS: readonly Chapter[] = [
  {
    id: 1, title: 'Fundamentos', program: 'rules', view: 'matrix', granularity: 'rule', dataset: 'base',
    objective: 'Explicar por qué el mismo dataset es apto para un propósito y no para otro, a partir de las reglas bloqueantes de cada propósito.',
    narrative: 'Siete reglas recorren diez ventas, una regla por paso. Cada columna de la matriz se completa con un resultado por registro; los indicadores se recalculan en cada paso.',
  },
  {
    id: 10, title: 'Motor de reglas', program: 'rules', view: 'matrix', granularity: 'rule', dataset: 'base',
    objective: 'Seguir celda a celda la inspección, la incidencia y la métrica; distinguir FAIL de ERROR.',
    narrative: 'El motor inspecciona una celda (registro × regla) por vez. La variante «Referencia caída» elimina la tabla de facturación: la regla no puede ejecutarse y el resultado es ERROR, no FAIL.',
    variants: [
      { id: 'by-rule', label: 'Por regla', granularity: 'rule', dataset: 'base' },
      { id: 'by-cell', label: 'Por celda', granularity: 'cell', dataset: 'base' },
      { id: 'fallen-ref', label: 'Referencia caída', granularity: 'rule', dataset: 'no-billing', start: 5 },
    ],
  },
];

export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const hasChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id);
export const variantOf = (chapter: Chapter, variantId: string | null): Variant | undefined => chapter.variants?.find((v) => v.id === variantId) ?? chapter.variants?.[0];

/** Programa efectivo (granularidad, datos y posición inicial) de un capítulo con su variante. */
export function programOf(chapter: Chapter, variantId: string | null): { granularity: Granularity; dataset: DatasetId; start: StartAt } {
  const v = variantOf(chapter, variantId);
  return { granularity: v?.granularity ?? chapter.granularity, dataset: v?.dataset ?? chapter.dataset, start: v?.start ?? chapter.start ?? 'begin' };
}
