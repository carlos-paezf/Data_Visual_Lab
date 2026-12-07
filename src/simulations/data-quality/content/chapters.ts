import type { ExperimentConfig } from '../domain/ml';
import type { GeneratorParams } from '../domain/generator';

/** Unidad con la que se compara lo detectado con la verdad de referencia: par registro–regla o registro. */
export type ComparisonUnitId = 'pair' | 'record';

/** Granularidad de la reproducción del programa «Reglas»: una columna de la matriz por paso o una celda por paso. */
export type Granularity = 'rule' | 'cell';

/** Vistas del área de detalle. Cada capítulo abre la suya; en exploración se puede cambiar. */
export type ViewId = 'matrix' | 'table' | 'indicators' | 'rules' | 'profile' | 'integrity' | 'index' | 'cause' | 'remediation' | 'governance' | 'ml' | 'generator';

/** Programa que recorre un capítulo: reglas (regla o celda por paso), perfilamiento (columna por paso) o integridad (operación DML por paso). */
export type ProgramKind = 'rules' | 'profile' | 'integrity' | 'cause' | 'remediation' | 'governance' | 'ml' | 'generator';

export const VIEWS: readonly { id: ViewId; label: string; hint: string }[] = [
  { id: 'matrix', label: 'Matriz', hint: 'Registros por reglas: el resultado de cada comprobación' },
  { id: 'table', label: 'Tabla', hint: 'Explorador de las tablas de origen: ventas, clientes y facturación' },
  { id: 'indicators', label: 'Indicadores', hint: 'Numerador, denominador, cobertura y resumen del dataset' },
  { id: 'rules', label: 'Reglas', hint: 'Catálogo de reglas: condición, ámbito, severidad y responsable' },
  { id: 'profile', label: 'Perfil', hint: 'Perfil de la columna: nulos, distribución, cuartiles y valores potencialmente atípicos' },
  { id: 'integrity', label: 'Integridad', hint: 'Escrituras contra la tabla de ventas: restricción que impide frente a control que detecta' },
  { id: 'cause', label: 'Causa raíz', hint: 'Cadena de propagación desde el indicador hasta la fuente, con la evidencia de cada eslabón' },
  { id: 'remediation', label: 'Remediación', hint: 'Plan de tratamiento: antes y después de cada acción, bitácora y procedencia del valor' },
  { id: 'governance', label: 'Gobernanza', hint: 'Roles, permisos y etapas del ciclo de vida de una incidencia' },
  { id: 'ml', label: 'Modelo', hint: 'Tres tuberías sobre los mismos datos: referencia, contaminada y tratada, con su configuración y sus métricas' },
  { id: 'generator', label: 'Laboratorio', hint: 'Dataset sintético con verdad de referencia y su comparación con lo que detectan las reglas' },
  { id: 'index', label: 'Índice', hint: 'Índice ponderado de calidad y adecuación por propósito' },
];

/** Vistas de un capítulo de reglas. */
export const RULE_VIEWS: readonly ViewId[] = ['matrix', 'table', 'indicators', 'rules'];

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
  /** Integridad: tipo de control y política de borrado. */
  enforcement?: 'constraint' | 'detection';
  onDelete?: 'restrict' | 'cascade' | 'set-null';
  /** Perfilamiento: tabla perfilada. */
  table?: 'ventas' | 'clientes';
  /** Oportunidad: antigüedad máxima de TIM-01 (días) e instante de evaluación (AAAA-MM-DD). */
  timDays?: number;
  evaluatedAt?: string;
  /** Índice: configuración inicial (se sanea en el almacén). */
  /** Causa raíz: recorrido de la cadena del CRM o rastreo de las incidencias del escenario base. */
  trace?: 'chain' | 'incidents';
  /** Remediación: plan que se ejecuta. */
  plan?: 'responsible' | 'impute' | 'exclude-all';
  /** Gobernanza: incidencia seguida («registro|regla»). */
  incident?: string;
  /** ML: configuración del experimento (parcial; el dominio la sanea). */
  ml?: Partial<ExperimentConfig>;
  /** Generador: parámetros del dataset sintético (parciales; el dominio los sanea) y unidad de comparación. */
  generator?: Partial<GeneratorParams>;
  unit?: ComparisonUnitId;
  index?: { missing?: 'block' | 'renormalize' | 'zero'; useBlocking?: boolean; minCoverage?: number };
}

export interface Chapter {
  id: number;
  title: string;
  program: ProgramKind;
  /** Vistas disponibles (pestañas). Por defecto, las cuatro del programa de reglas. */
  views?: readonly ViewId[];
  /** Reglas adicionales al programa base (por ejemplo, FMT-02 en Completitud). */
  extraRules?: readonly string[];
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

export const viewsOf = (chapter: Chapter): readonly ViewId[] => chapter.views ?? RULE_VIEWS;

/** Guion completo de la especificación (§3). Solo los capítulos de `CHAPTERS` están implementados. */
export const ROADMAP: readonly { id: number; title: string; program: string; objective: string }[] = [
  { id: 1, title: 'Fundamentos', program: 'Reglas', objective: 'Leer el resultado de cada regla sobre cada registro, distinguir incidencias de registros afectados e identificar qué reglas son bloqueantes (la adecuación por propósito se completa en el cap. 11).' },
  { id: 2, title: 'Data Profiling', program: 'Perfil', objective: 'Distinguir un hallazgo estadístico (nulos, atípicos IQR, patrones) de un incumplimiento de regla.' },
  { id: 3, title: 'Completitud', program: 'Reglas', objective: 'Diferenciar nulo obligatorio y nulo opcional (NOT_APPLICABLE); la cadena vacía cuenta como ausente.' },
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

/** Capítulos implementados: los dieciséis del guion. */
export const CHAPTERS: readonly Chapter[] = [
  {
    id: 1, title: 'Fundamentos', program: 'rules', view: 'matrix', granularity: 'rule', dataset: 'base',
    objective: 'Leer el resultado de cada regla sobre cada registro, distinguir incidencias de registros afectados e identificar qué reglas son bloqueantes (la adecuación por propósito se completa en el cap. 11).',
    narrative: 'Siete reglas recorren diez ventas, una regla por paso. Cada columna de la matriz se completa con un resultado por registro; los indicadores se recalculan en cada paso.',
  },
  {
    id: 2, title: 'Data Profiling', program: 'profile', view: 'profile', views: ['profile', 'table'], granularity: 'rule', dataset: 'base',
    objective: 'Distinguir un hallazgo estadístico (nulos, atípicos IQR, patrones) de un incumplimiento de regla.',
    narrative: 'El perfilamiento describe cada columna sin aplicar ninguna regla: nulos, valores distintos, cuartiles y valores fuera de las cercas de Tukey. Un valor atípico es una pista para investigar, no una incidencia.',
    variants: [
      { id: 'sales', label: 'Ventas', granularity: 'rule', dataset: 'base', table: 'ventas' },
      { id: 'customers', label: 'Clientes (CRM)', granularity: 'rule', dataset: 'base', table: 'clientes' },
    ],
  },
  {
    id: 3, title: 'Completitud', program: 'rules', view: 'matrix', granularity: 'rule', dataset: 'base', start: 'end', extraRules: ['FMT-02'],
    objective: 'Diferenciar nulo obligatorio y nulo opcional (NOT_APPLICABLE); la cadena vacía cuenta como ausente.',
    narrative: 'CMP-01 exige el correo. R03 no lo tiene (FAIL). R09 no tiene teléfono, pero el teléfono es opcional: FMT-02 solo valida el formato si hay teléfono y para R09 no aplica (NOT_APPLICABLE). El dataset base no trae cadenas vacías, pero el motor las trata como ausentes igual que un nulo.',
  },
  {
    id: 4, title: 'Validez', program: 'rules', view: 'matrix', granularity: 'rule', dataset: 'base', start: 2,
    objective: 'Mostrar un valor válido e inexacto (R06) y uno inválido (R03).',
    narrative: 'VAL-01 comprueba que el importe no sea negativo. R03 lo incumple. R06 declara 150.000, que es un importe válido aunque no sea el facturado: la validez no garantiza la exactitud.',
  },
  {
    id: 5, title: 'Exactitud', program: 'rules', view: 'indicators', granularity: 'rule', dataset: 'base', start: 5,
    objective: 'Calcular exactitud y cobertura por separado (80 % sobre el 50 %).',
    narrative: 'ACC-01 compara el importe con la factura. Solo cinco pedidos tienen factura: la exactitud es 4 de 5 (80 %) y la cobertura es 5 de 10 (50 %). Son dos cifras y se leen juntas.',
  },
  {
    id: 6, title: 'Unicidad', program: 'rules', view: 'matrix', granularity: 'rule', dataset: 'base', start: 3,
    objective: 'Distinguir duplicados excedentes (1) de registros en grupos duplicados (2) y justificar la precedencia.',
    narrative: 'R02 y R04 comparten cliente, fecha, importe y canal con pedidos distintos (duplicado probable: misma clave de negocio). Hay un grupo, dos registros en grupos duplicados y un duplicado excedente: el que llegó después.',
  },
  {
    id: 7, title: 'Consistencia', program: 'rules', view: 'matrix', granularity: 'rule', dataset: 'base', start: 7,
    objective: 'Explicar por qué R05 no es evaluable y por qué la fuente maestra también puede estar equivocada.',
    narrative: 'CON-01 compara la ciudad de la venta con la del CRM. R05 pertenece al cliente C99, que no existe en el CRM: no hay con qué comparar y el resultado es UNKNOWN. R08 discrepa, pero el CRM también podría estar desactualizado.',
  },
  {
    id: 8, title: 'Oportunidad', program: 'rules', view: 'matrix', granularity: 'rule', dataset: 'base', start: 6,
    objective: 'Predecir el efecto de cambiar el umbral o el instante de evaluación.',
    narrative: 'TIM-01 exige datos actualizados hace siete días o menos al 30 de noviembre. R07 tiene 18 días. Con otro umbral o con otro instante de evaluación el mismo dato cambia de resultado.',
    variants: [
      { id: 'base', label: 'Umbral de 7 días', granularity: 'rule', dataset: 'base', start: 6 },
      { id: 'days-30', label: 'Umbral de 30 días', granularity: 'rule', dataset: 'base', start: 6, timDays: 30 },
      { id: 'later', label: 'Evaluar el 7 de diciembre', granularity: 'rule', dataset: 'base', start: 6, evaluatedAt: '2026-12-07' },
    ],
  },
  {
    id: 9, title: 'Integridad', program: 'integrity', view: 'integrity', views: ['integrity'], granularity: 'rule', dataset: 'base',
    objective: 'Distinguir una restricción que impide la escritura de un control que la detecta después.',
    narrative: 'Seis escrituras contra la tabla de ventas. Con restricciones, la base de datos rechaza las que violan una regla. Sin ellas, la escritura entra y un control posterior detecta lo que dejó mal.',
    variants: [
      { id: 'constraint', label: 'Con restricciones', granularity: 'rule', dataset: 'base', enforcement: 'constraint', onDelete: 'restrict' },
      { id: 'detection', label: 'Solo detección posterior', granularity: 'rule', dataset: 'base', enforcement: 'detection', onDelete: 'restrict' },
      { id: 'cascade', label: 'Borrado en cascada', granularity: 'rule', dataset: 'base', enforcement: 'constraint', onDelete: 'cascade' },
      { id: 'set-null', label: 'Borrado con cliente nulo', granularity: 'rule', dataset: 'base', enforcement: 'constraint', onDelete: 'set-null' },
    ],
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
  {
    id: 11, title: 'Índices de calidad', program: 'rules', view: 'index', views: ['matrix', 'indicators', 'index', 'rules'], granularity: 'rule', dataset: 'base', start: 'end',
    objective: 'Demostrar que un índice alto puede convivir con una regla bloqueante incumplida.',
    narrative: 'El índice pondera las dimensiones con evidencia suficiente. Puede ser alto y, aun así, el dataset no es apto para un propósito si una regla bloqueante falla o si la cobertura es insuficiente. Cada propósito exige cosas distintas.',
    variants: [
      { id: 'default', label: 'Pesos iguales, renormaliza', granularity: 'rule', dataset: 'base', start: 'end' },
      { id: 'zero', label: 'Sin evidencia cuenta 0', granularity: 'rule', dataset: 'base', start: 'end', index: { missing: 'zero' } },
      { id: 'block', label: 'Sin evidencia bloquea', granularity: 'rule', dataset: 'base', start: 'end', index: { missing: 'block' } },
      { id: 'no-blocking', label: 'Sin reglas bloqueantes', granularity: 'rule', dataset: 'base', start: 'end', index: { useBlocking: false } },
    ],
  },
  {
    id: 12, title: 'Causa raíz', program: 'cause', view: 'cause', views: ['cause', 'table'], granularity: 'rule', dataset: 'base',
    objective: 'Separar síntoma, causa inmediata, causa raíz e hipótesis con evidencia.',
    narrative: 'Un indicador de ventas por ciudad sale inflado. Se investiga del síntoma hacia la fuente: cada eslabón se confirma con datos o se rotula como hipótesis. La variante «Incidencias del escenario» traza cada incidencia hasta su fuente, columna e indicadores afectados.',
    variants: [
      { id: 'chain', label: 'Cadena del CRM duplicado', granularity: 'rule', dataset: 'base', trace: 'chain' },
      { id: 'incidents', label: 'Incidencias del escenario', granularity: 'rule', dataset: 'base', trace: 'incidents' },
    ],
  },
  {
    id: 13, title: 'Remediación', program: 'remediation', view: 'remediation', views: ['remediation', 'table'], granularity: 'rule', dataset: 'base',
    objective: 'Mostrar que resolver una dimensión puede empeorar otra y que imputar no prueba exactitud.',
    narrative: 'Cada acción crea una versión nueva del dataset y se revalida con el mismo motor. El resultado técnico y la decisión organizacional se guardan por separado: una excepción no convierte un FAIL en PASS. Las acciones no permitidas se rechazan y quedan en la bitácora.',
    variants: [
      { id: 'responsible', label: 'Con evidencia y responsables', granularity: 'rule', dataset: 'base', plan: 'responsible' },
      { id: 'impute', label: 'Imputar para completar', granularity: 'rule', dataset: 'base', plan: 'impute' },
      { id: 'exclude-all', label: 'Excluir todo lo afectado', granularity: 'rule', dataset: 'base', plan: 'exclude-all' },
    ],
  },
  {
    id: 14, title: 'Calidad para ML', program: 'ml', view: 'ml', views: ['ml'], granularity: 'rule', dataset: 'base',
    objective: 'Comparar métricas de referencia, contaminadas y tratadas sin suponer que el tratamiento siempre mejora.',
    narrative: 'Un modelo de abandono se entrena tres veces: con datos limpios, con datos contaminados y con datos contaminados y tratados. El tratamiento corrige lo que puede corregir, pero no todo, y su efecto se mide en lugar de suponerse. La variante con fuga de datos es un experimento incorrecto y no se compara como mejor resultado.',
    variants: [
      { id: 'default', label: 'Contaminación moderada', granularity: 'rule', dataset: 'base' },
      { id: 'clean', label: 'Sin contaminación', granularity: 'rule', dataset: 'base', ml: { missingRate: 0, noiseSd: 0, labelFlipRate: 0, duplicateRate: 0, outlierRate: 0, shiftMagnitude: 0, underrepresentation: 0, irrelevantCount: 0 } },
      { id: 'leakage', label: 'Variante experimental', granularity: 'rule', dataset: 'base', ml: { leakage: true } },
      { id: 'heavy', label: 'Contaminación fuerte', granularity: 'rule', dataset: 'base', ml: { missingRate: 0.3, labelFlipRate: 0.2, shiftMagnitude: 1.5, underrepresentation: 0.9 } },
    ],
  },
  {
    id: 15, title: 'Gobernanza', program: 'governance', view: 'governance', views: ['governance'], granularity: 'rule', dataset: 'base',
    objective: 'Asignar cada etapa del ciclo de una incidencia a su rol y separar ejecución técnica de responsabilidad.',
    narrative: 'Una incidencia recorre diez etapas, desde definir la regla hasta cerrar y monitorear. La bitácora de la remediación decide en qué etapa está y quién actuó. Quien ejecuta la corrección no es quien responde por el dato.',
    variants: [
      { id: 'R06|ACC-01', label: 'R06 · importe distinto de la factura', granularity: 'rule', dataset: 'base', incident: 'R06|ACC-01' },
      { id: 'R07|TIM-01', label: 'R07 · excepción de negocio', granularity: 'rule', dataset: 'base', incident: 'R07|TIM-01' },
      { id: 'R08|CON-01', label: 'R08 · ciudad en revisión', granularity: 'rule', dataset: 'base', incident: 'R08|CON-01' },
      { id: 'R05|INT-01', label: 'R05 · cliente en cuarentena', granularity: 'rule', dataset: 'base', incident: 'R05|INT-01' },
    ],
  },
  {
    id: 16, title: 'Laboratorio', program: 'generator', view: 'generator', views: ['generator', 'matrix', 'table'], granularity: 'rule', dataset: 'base',
    objective: 'Medir la capacidad de detección (precision, recall) frente a una verdad de referencia independiente.',
    narrative: 'El generador siembra anomalías y guarda un manifiesto de lo que sembró, sin consultar al motor. Las siete reglas base evalúan el dataset y la comparación cuenta aciertos y fallos contra esa verdad, por par registro–regla o por registro. Lo que ninguna regla cubre y lo que queda enmascarado también cuenta.',
    variants: [
      { id: 'pair', label: 'Por par registro–regla', granularity: 'rule', dataset: 'base', unit: 'pair' },
      { id: 'record', label: 'Por registro', granularity: 'rule', dataset: 'base', unit: 'record' },
      { id: 'masked', label: 'Anomalías solapadas', granularity: 'rule', dataset: 'base', unit: 'pair', generator: { overlap: 0.9, referentialRate: 0.2, inconsistentRate: 0.1, seed: 3 } },
      { id: 'schema', label: 'Cambio de esquema', granularity: 'rule', dataset: 'base', unit: 'pair', generator: { schemaChange: true, schemaColumn: 'email' } },
      { id: 'lookalike', label: 'Recompras legítimas', granularity: 'rule', dataset: 'base', unit: 'pair', generator: { lookalikeRate: 0.05 } },
      { id: 'capacity', label: 'Tasas altas en pocos registros', granularity: 'rule', dataset: 'base', unit: 'pair', generator: { n: 30, missingRate: 0.5, invalidRate: 0.4, duplicateRate: 0.5, contradictoryRate: 0.5 } },
    ],
  },
];

export const chapterById = (id: number): Chapter => CHAPTERS.find((c) => c.id === id) ?? CHAPTERS[0];
export const hasChapter = (id: number): boolean => CHAPTERS.some((c) => c.id === id);
export const variantOf = (chapter: Chapter, variantId: string | null): Variant | undefined => chapter.variants?.find((v) => v.id === variantId) ?? chapter.variants?.[0];

/** Programa efectivo (granularidad, datos y posición inicial) de un capítulo con su variante. */
export function programOf(chapter: Chapter, variantId: string | null): { granularity: Granularity; dataset: DatasetId; start: StartAt; timDays?: number; evaluatedAt?: string; extraRules?: readonly string[] } {
  const v = variantOf(chapter, variantId);
  return { extraRules: chapter.extraRules, granularity: v?.granularity ?? chapter.granularity, dataset: v?.dataset ?? chapter.dataset, start: v?.start ?? chapter.start ?? 'begin', timDays: v?.timDays, evaluatedAt: v?.evaluatedAt };
}
