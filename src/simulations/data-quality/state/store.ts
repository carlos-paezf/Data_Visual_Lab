import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { chapterById, hasChapter, programOf, variantOf, VIEWS, type DatasetId, type StartAt, type ViewId } from '../content/chapters';
import { baseDataset } from '../domain/dataset';
import { checkpoints, evaluate } from '../domain/evaluate';
import { BASE_RULE_IDS, rulesById } from '../domain/rules';
import type { Dataset, Evaluation, ValidationState } from '../domain/types';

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
  reducedMotion: boolean;
  question: { id: string; revealed: boolean } | null;

  /** Cambia preferencias de interfaz. Los valores fuera de dominio se descartan en silencio (no alteran el estado). */
  set: (patch: Partial<Pick<DqState, 'view' | 'filter' | 'group' | 'multi' | 'page' | 'table' | 'tablePage' | 'showSide' | 'sideTab' | 'showMetrics' | 'teacher' | 'teacherTab' | 'fontScale' | 'reducedMotion' | 'question'>>) => void;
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

/** Conjuntos de datos de los capítulos. El de referencia caída no trae la tabla de facturación. */
export function datasetOf(id: DatasetId): Dataset {
  const base = baseDataset();
  if (id === 'base') return base;
  const { ventas, clientes } = base.tables;
  return { ...base, id: 'no-billing', label: 'Referencia caída · sin facturación', tables: { ventas, clientes } };
}

const cache = new Map<DatasetId, Evaluation>();
/** Evaluación del dataset (memorizada: la entrada es determinista). */
export function evaluationOf(id: DatasetId): Evaluation {
  let ev = cache.get(id);
  if (!ev) { ev = evaluate(datasetOf(id), rulesById(BASE_RULE_IDS)); cache.set(id, ev); }
  return ev;
}

const stepsOf = (ev: Evaluation, granularity: 'rule' | 'cell'): number => checkpoints(ev, granularity).length - 1;
const startOf = (start: StartAt, steps: number): number => (start === 'begin' ? 0 : start === 'end' ? steps : Math.max(0, Math.min(steps, Math.round(start))));
const isView = (v: unknown): v is ViewId => VIEWS.some((x) => x.id === v);
const natural = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0);

const first = chapterById(1);
const firstEval = evaluationOf(programOf(first, null).dataset);

export const useDq = create<DqState>((set, get) => {
  /** Carga el programa de un capítulo y variante: evaluación, número de pasos y posición inicial. */
  const load = (chapterId: number, variantId: string | null): void => {
    const chapter = chapterById(chapterId);
    const program = programOf(chapter, variantId);
    const evaluation = evaluationOf(program.dataset);
    set({ chapterId: chapter.id, variantId, evaluation, selected: null, question: null, page: 0 });
    const steps = stepsOf(evaluation, program.granularity);
    playback.setSteps(steps);
    playback.seek(startOf(program.start, steps));
  };

  return {
    chapterId: first.id, variantId: null, evaluation: firstEval,
    view: first.view, selected: null, filter: 'all', group: false, multi: false, page: 0, table: 'ventas', tablePage: 0,
    showSide: true, sideTab: 'code', showMetrics: false, teacher: false, teacherTab: 'questions', fontScale: 1, reducedMotion: false, question: null,

    set: (patch) => {
      const clean: Partial<DqState> = {};
      if ('view' in patch && isView(patch.view)) clean.view = patch.view;
      if ('filter' in patch && MATRIX_FILTERS.includes(patch.filter as MatrixFilter)) clean.filter = patch.filter;
      if ('group' in patch) clean.group = Boolean(patch.group);
      if ('multi' in patch) clean.multi = Boolean(patch.multi);
      if ('page' in patch) clean.page = natural(patch.page);
      if ('table' in patch && typeof patch.table === 'string' && patch.table in get().evaluation.dataset.tables) { clean.table = patch.table; clean.tablePage = 0; }
      if ('tablePage' in patch) clean.tablePage = natural(patch.tablePage);
      if ('showSide' in patch) clean.showSide = Boolean(patch.showSide);
      if ('showMetrics' in patch) clean.showMetrics = Boolean(patch.showMetrics);
      if ('teacher' in patch) clean.teacher = Boolean(patch.teacher);
      if ('sideTab' in patch && (['code', 'explain', 'history'] as const).includes(patch.sideTab as SideTab)) clean.sideTab = patch.sideTab;
      if ('teacherTab' in patch && (['questions', 'notes'] as const).includes(patch.teacherTab as TeacherTab)) clean.teacherTab = patch.teacherTab;
      // La tipografía se acota al rango de la interfaz (85–140 %); un valor no numérico se ignora.
      if ('fontScale' in patch && typeof patch.fontScale === 'number' && Number.isFinite(patch.fontScale)) clean.fontScale = Math.min(1.4, Math.max(0.85, patch.fontScale));
      if ('reducedMotion' in patch) clean.reducedMotion = Boolean(patch.reducedMotion);
      if ('question' in patch) clean.question = patch.question ?? null;
      set(clean);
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

playback.setSteps(stepsOf(firstEval, programOf(first, null).granularity));

// Acceso para las pruebas E2E, solo en desarrollo: la compilación de producción no lo incluye.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_dq: unknown }).__dvl_dq = { store: useDq, playback, modes };
}
