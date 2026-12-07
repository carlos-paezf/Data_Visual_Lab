import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { chapterById, hasChapter, programOf, variantOf, viewsOf, type Chapter, type ComparisonUnitId, type StartAt, type ViewId } from '../content/chapters';
import { INTEGRITY_STEPS, profileSteps } from '../content/programs';
import { causeSteps, GOVERNANCE_STEPS, remediationSteps } from '../content/programs2';
import { GENERATOR_STEPS, generatorRunOf, mlSteps } from '../content/programs3';
import { DEFAULT_PARAMS, type GeneratorParams } from '../domain/generator';
import { DEFAULT_CONFIG, type ExperimentConfig } from '../domain/ml';
import { INDEX_DEFAULTS, sanitizeIndexConfig, type IndexConfig } from '../domain/qindex';
import { baseDataset } from '../domain/dataset';
import { checkpoints, evaluate } from '../domain/evaluate';
import { BASE_RULE_IDS, ruleById, rulesById } from '../domain/rules';
import type { Dataset, Evaluation, ValidationState } from '../domain/types';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';

export const MODULE_ID = 'data-quality';
export const SPEEDS = [0.5, 1, 2] as const;
/** Máximo de filas que la matriz dibuja por página (ARQ4-03): el volumen lógico evaluado es independiente. */
export const PAGE_SIZE = 50;

export type SideTab = 'code' | 'explain' | 'history';
export type TeacherTab = 'questions' | 'notes';
export type MatrixFilter = 'all' | 'incidents' | Extract<ValidationState, 'UNKNOWN' | 'NOT_APPLICABLE' | 'ERROR'>;
export const MATRIX_FILTERS: readonly MatrixFilter[] = ['all', 'incidents', 'UNKNOWN', 'NOT_APPLICABLE', 'ERROR'];
/** Elemento seleccionado: un registro (fila), una regla (columna) o ambos (celda). */
export interface Selection { record: string | null; rule: string | null }

export interface DqState {
  chapterId: number;
  variantId: string | null;
  /** Evaluación del dataset del capítulo. Se calcula una vez; la reproducción solo decide cuánto se muestra. */
  evaluation: Evaluation;
  /** Configuración del índice de calidad (capítulo 11). Siempre saneada. */
  indexConfig: IndexConfig;
  /** Laboratorio de ML (capítulo 14) y del generador (capítulo 16): lo pedido, antes de sanearse; el dominio acota y registra el ajuste. */
  mlRequested: Partial<ExperimentConfig>;
  genRequested: Partial<GeneratorParams>;
  /** Unidad de la comparación de detección (capítulo 16). */
  genUnit: ComparisonUnitId;

  view: ViewId;
  selected: Selection | null;
  filter: MatrixFilter;
  group: boolean;
  multi: boolean;
  page: number;
  table: string;
  tablePage: number;

  showSide: boolean;
  sideTab: SideTab;
  showMetrics: boolean;
  teacher: boolean;
  teacherTab: TeacherTab;
  fontScale: number;
  /** Preferencia de movimiento del docente (auto = sistema); el valor efectivo lo calcula useReducedMotion. */
  motion: MotionPref;
  question: { id: string; revealed: boolean } | null;

  /** Cambia preferencias de interfaz. Los valores fuera de dominio se descartan en silencio (no alteran el estado). */
  set: (patch: Partial<Pick<DqState, 'view' | 'filter' | 'group' | 'multi' | 'page' | 'table' | 'tablePage' | 'showSide' | 'sideTab' | 'showMetrics' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question'>>) => void;
  /** Cambia la configuración del índice; se sanea (pesos 0–100, proporciones 0–1, política conocida). */
  setIndex: (patch: Partial<IndexConfig>) => void;
  /** Cambia la configuración del experimento de ML; solo se admiten los campos conocidos con valores numéricos o lógicos. */
  setMl: (patch: Partial<ExperimentConfig>) => void;
  /** Cambia los parámetros del generador (se regenera, se evalúa y se compara); el dominio sanea y registra los ajustes. */
  setGen: (patch: Partial<GeneratorParams>) => void;
  /** Cambia la unidad de comparación. Devuelve false si no es `pair` ni `record`. */
  setUnit: (unit: ComparisonUnitId) => boolean;
  /** Selecciona un registro, una regla o una celda. Devuelve false (y no cambia nada) si el identificador no existe. */
  select: (selection: Selection | null) => boolean;
  /** Devuelve false si el capítulo no existe. */
  setChapter: (id: number) => boolean;
  /** Devuelve false si la variante no existe en el capítulo actual. */
  setVariant: (id: string) => boolean;
}

/** Reproducción por pasos: la posición lógica es el número de puntos de parada aplicados (regla o celda). */
export const playback = createStepPlayback({ steps: 7, intervalMs: 1500, capabilities: { speeds: SPEEDS }, unit: { singular: 'paso', plural: 'pasos' } });
export const modes = createModeSession(MODULE_ID);

/** Parámetros que distinguen una evaluación: conjunto de datos, antigüedad máxima de TIM-01 e instante de evaluación. */
export interface EvalSpec { dataset: 'base' | 'no-billing'; timDays?: number; evaluatedAt?: string; extraRules?: readonly string[] }

/** Conjuntos de datos de los capítulos. El de referencia caída no trae la tabla de facturación. */
export function datasetOf(id: EvalSpec['dataset'], evaluatedAt?: string): Dataset {
  const base = baseDataset();
  const dated = evaluatedAt ? { ...base, evaluatedAt } : base;
  if (id === 'base') return dated;
  const { ventas, clientes } = base.tables;
  return { ...dated, id: 'no-billing', label: 'Referencia caída · sin facturación', tables: { ventas, clientes } };
}

/** Reglas del programa; en «Oportunidad» TIM-01 admite otro umbral de antigüedad. */
function rulesOf(timDays?: number, extra: readonly string[] = []) {
  const rules = rulesById([...BASE_RULE_IDS, ...extra]);
  if (timDays === undefined || !Number.isInteger(timDays) || timDays < 0) return rules;
  const tim = ruleById('TIM-01');
  if (!tim || tim.check.op !== 'maxAge') return rules;
  return rules.map((r) => (r.id === 'TIM-01' ? { ...tim, name: `Actualizado hace ${timDays} días o menos`, description: `La última actualización no supera ${timDays} días en el instante de evaluación.`, check: { ...tim.check, days: timDays } } : r));
}

const cache = new Map<string, Evaluation>();
/** Evaluación del dataset (memorizada: la entrada es determinista). */
export function evaluationOf(spec: EvalSpec | EvalSpec['dataset']): Evaluation {
  const s: EvalSpec = typeof spec === 'string' ? { dataset: spec } : spec;
  const key = `${s.dataset}|${s.timDays ?? ''}|${s.evaluatedAt ?? ''}|${(s.extraRules ?? []).join(',')}`;
  let ev = cache.get(key);
  if (!ev) { ev = evaluate(datasetOf(s.dataset, s.evaluatedAt), rulesOf(s.timDays, s.extraRules)); cache.set(key, ev); }
  return ev;
}

/** Número de pasos del programa de un capítulo: reglas o celdas, columnas perfiladas u operaciones DML. */
export function stepsFor(chapter: Chapter, variantId: string | null, evaluation: Evaluation, requestedMl?: Partial<ExperimentConfig>): number {
  const variant = variantOf(chapter, variantId);
  if (chapter.program === 'ml') return mlSteps(requestedMl ?? variant?.ml ?? {});
  if (chapter.program === 'generator') return GENERATOR_STEPS;
  if (chapter.program === 'profile') return profileSteps(variant);
  if (chapter.program === 'integrity') return INTEGRITY_STEPS;
  if (chapter.program === 'cause') return causeSteps(variant, evaluation);
  if (chapter.program === 'remediation') return remediationSteps(variant);
  if (chapter.program === 'governance') return GOVERNANCE_STEPS;
  return checkpoints(evaluation, programOf(chapter, variantId).granularity).length - 1;
}
const startOf = (start: StartAt, steps: number): number => (start === 'begin' ? 0 : start === 'end' ? steps : Math.max(0, Math.min(steps, Math.round(start))));
const natural = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

const first = chapterById(1);
const specOf = (chapter: Chapter, variantId: string | null): EvalSpec => { const p = programOf(chapter, variantId); return { dataset: p.dataset, timDays: p.timDays, evaluatedAt: p.evaluatedAt, extraRules: p.extraRules }; };
const firstEval = evaluationOf(specOf(first, null));
const ML_KEYS = new Set<string>(Object.keys(DEFAULT_CONFIG));
const GEN_KEYS = new Set<string>(Object.keys(DEFAULT_PARAMS));
/** Descarta claves desconocidas y valores que no son número ni lógico ni texto (la columna del cambio de esquema). */
const known = <T extends object>(patch: Partial<T>, keys: ReadonlySet<string>): Partial<T> => Object.fromEntries(Object.entries(patch ?? {}).filter(([k, v]) => keys.has(k) && (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string'))) as Partial<T>;

export const useDq = create<DqState>((set, get) => {
  /** Carga el programa de un capítulo y variante: evaluación, número de pasos y posición inicial. */
  const load = (chapterId: number, variantId: string | null): void => {
    const chapter = chapterById(chapterId);
    const program = programOf(chapter, variantId);
    const variant = variantOf(chapter, variantId);
    const mlRequested = { ...variant?.ml };
    const genRequested = { ...variant?.generator };
    const evaluation = chapter.program === 'generator' ? generatorRunOf(genRequested).evaluation : evaluationOf(specOf(chapter, variantId));
    set({ chapterId: chapter.id, variantId, evaluation, selected: null, question: null, page: 0, mlRequested, genRequested, genUnit: variant?.unit ?? 'pair', indexConfig: sanitizeIndexConfig({ ...INDEX_DEFAULTS, ...variant?.index }) });
    const steps = stepsFor(chapter, variantId, evaluation, mlRequested);
    playback.setSteps(steps);
    playback.seek(startOf(program.start, steps));
  };

  return {
    chapterId: first.id, variantId: null, evaluation: firstEval, indexConfig: INDEX_DEFAULTS, mlRequested: {}, genRequested: {}, genUnit: 'pair',
    view: first.view, selected: null, filter: 'all', group: false, multi: false, page: 0, table: 'ventas', tablePage: 0,
    showSide: true, sideTab: 'code', showMetrics: false, teacher: false, teacherTab: 'questions', fontScale: 1, motion: 'auto', question: null,

    set: (patch) => {
      if (patch === null || typeof patch !== 'object') return;
      const clean: Partial<DqState> = {};
      if ('view' in patch && patch.view !== undefined && viewsOf(chapterById(get().chapterId)).includes(patch.view)) clean.view = patch.view;
      if ('filter' in patch && MATRIX_FILTERS.includes(patch.filter as MatrixFilter)) clean.filter = patch.filter;
      if ('group' in patch) clean.group = Boolean(patch.group);
      if ('multi' in patch) clean.multi = Boolean(patch.multi);
      if ('page' in patch) clean.page = natural(patch.page);
      if ('table' in patch && typeof patch.table === 'string' && Object.hasOwn(get().evaluation.dataset.tables, patch.table)) { clean.table = patch.table; clean.tablePage = 0; }
      if ('tablePage' in patch) clean.tablePage = natural(patch.tablePage);
      if ('showSide' in patch) clean.showSide = Boolean(patch.showSide);
      if ('showMetrics' in patch) clean.showMetrics = Boolean(patch.showMetrics);
      if ('teacher' in patch) clean.teacher = Boolean(patch.teacher);
      if ('sideTab' in patch && (['code', 'explain', 'history'] as const).includes(patch.sideTab as SideTab)) clean.sideTab = patch.sideTab;
      if ('teacherTab' in patch && (['questions', 'notes'] as const).includes(patch.teacherTab as TeacherTab)) clean.teacherTab = patch.teacherTab;
      // La tipografía se acota al rango de la interfaz (85–140 %); un valor no numérico se ignora.
      if ('fontScale' in patch && typeof patch.fontScale === 'number' && Number.isFinite(patch.fontScale)) clean.fontScale = Math.min(1.4, Math.max(0.85, patch.fontScale));
      if ('motion' in patch) clean.motion = sanitizeMotion(patch.motion);
      if ('question' in patch) clean.question = patch.question ?? null;
      set(clean);
    },
    setIndex: (patch) => set((s) => {
      if (patch === null || typeof patch !== 'object') return s;
      return { indexConfig: sanitizeIndexConfig({ ...s.indexConfig, ...patch, weights: { ...s.indexConfig.weights, ...patch.weights }, thresholds: { ...s.indexConfig.thresholds, ...patch.thresholds } }) };
    }),
    setMl: (patch) => {
      const mlRequested = { ...get().mlRequested, ...known<ExperimentConfig>(patch, ML_KEYS) };
      set({ mlRequested });
      const chapter = chapterById(get().chapterId);
      if (chapter.program === 'ml') playback.setSteps(stepsFor(chapter, get().variantId, get().evaluation, mlRequested));
    },
    setGen: (patch) => {
      const genRequested = { ...get().genRequested, ...known<GeneratorParams>(patch, GEN_KEYS) };
      const chapter = chapterById(get().chapterId);
      // Fuera del laboratorio de generación solo se guarda lo pedido: no se genera nada.
      if (chapter.program !== 'generator') { set({ genRequested }); return; }
      set({ genRequested, evaluation: generatorRunOf(genRequested).evaluation, selected: null, page: 0, tablePage: 0 });
    },
    setUnit: (unit) => {
      if (unit !== 'pair' && unit !== 'record') return false;
      set({ genUnit: unit });
      return true;
    },
    select: (selection) => {
      if (selection === null) { set({ selected: null }); return true; }
      const ev = get().evaluation;
      const { record, rule } = selection;
      if (record === null && rule === null) { set({ selected: null }); return true; }
      if (record !== null && !ev.records.includes(record)) return false;
      if (rule !== null && !ev.rules.some((r) => r.id === rule)) return false;
      set({ selected: { record, rule } });
      return true;
    },
    setChapter: (id) => {
      if (!hasChapter(id)) return false;
      const chapter = chapterById(id);
      set({ view: chapter.view, filter: 'all', table: 'ventas', tablePage: 0, group: false, multi: false });
      load(id, chapter.variants?.[0].id ?? null);
      return true;
    },
    setVariant: (id) => {
      const chapter = chapterById(get().chapterId);
      if (!chapter.variants?.some((v) => v.id === id)) return false;
      set({ filter: 'all', table: 'ventas', tablePage: 0 });
      load(chapter.id, variantOf(chapter, id)?.id ?? null);
      return true;
    },
  };
});

playback.setSteps(stepsFor(first, null, firstEval));

// Acceso para las pruebas E2E, solo en desarrollo: la compilación de producción no lo incluye.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_dq: unknown }).__dvl_dq = { store: useDq, playback, modes };
}
