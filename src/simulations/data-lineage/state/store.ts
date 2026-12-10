import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';
import { ROLES, type Role } from '../domain';
import { DEFAULT_COLUMN, DEFAULT_RUN } from '../content/chapters/common';
import { chapterById, CHAPTERS, isAvailableChapter, variantOf, variantsOf, type StageId } from '../content/chapters';
import { QUESTIONS } from '../content/questions';
import { isStageId } from '../content/stages';
import { experienceOf } from './experiences';
import { cellChoices, columnChoices, DEPTHS, isGraphNode, recordChoices, runChoices, type CellSelection, type ColumnSelection, type Direction, type GraphSelection, type RecordSelection } from './model';
import { traceRunFor } from './runs';
import { HYPOTHESIS_PRESETS, MAX_DIAGNOSIS, choiceProblem, evaluateDiagnosis, labTruth, type Diagnosis } from './lab';
import { INCIDENT_IDS, LAB_PREDICTIONS, comboProblem, type LabPrediction } from '../domain';

export const MODULE_ID = 'data-lineage';
export const SPEEDS = [0.5, 1, 2] as const;

/** Laboratorio (cap. 16): selección del estudiante y, tras el envío, la corrección. Nada de esto contiene la respuesta antes de enviar. */
export interface LabState {
  readonly draft: readonly number[];
  readonly submitted: Diagnosis | null;
  readonly preset: string;
  readonly predict: LabPrediction;
  readonly checked: boolean;
}
export const LAB_INITIAL: LabState = { draft: [], submitted: null, preset: HYPOTHESIS_PRESETS[0].id, predict: 'changes', checked: false };

export type SideTab = 'explain' | 'history';
export type TeacherTab = 'questions' | 'guide' | 'notes';
const SIDE_TABS: readonly SideTab[] = ['explain', 'history'];
const TEACHER_TABS: readonly TeacherTab[] = ['questions', 'guide', 'notes'];

export interface DlState {
  chapterId: number;
  variantId: string;
  role: Role;
  graph: GraphSelection;
  record: RecordSelection;
  cell: CellSelection;
  column: ColumnSelection;
  /** Ejecución elegida en la línea de tiempo (R5). */
  run: string;
  /** Arista elegida para ver su evidencia (id), o `null`. */
  edge: string | null;
  stage: StageId;
  showSide: boolean;
  sideTab: SideTab;
  teacher: boolean;
  teacherTab: TeacherTab;
  fontScale: number;
  motion: MotionPref;
  question: { id: string; revealed: boolean } | null;
  notice: string | null;
  lab: LabState;
  /** Envíos de diagnóstico por caso (variante): se conserva al cambiar de caso y al reiniciar el diagnóstico; solo la sesión lo borra. */
  labAttempts: Readonly<Record<string, number>>;

  set: (patch: Partial<Pick<DlState, 'showSide' | 'sideTab' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question' | 'notice' | 'stage'>>) => void;
  setChapter: (id: number) => boolean;
  setVariant: (id: string) => boolean;
  setRole: (role: Role) => boolean;
  selectNode: (id: string) => boolean;
  selectEdge: (id: string | null) => void;
  setDirection: (direction: Direction) => boolean;
  setDepth: (depth: number | null) => boolean;
  setScope: (scope: GraphSelection['scope']) => boolean;
  setRecord: (sel: RecordSelection) => boolean;
  setCell: (sel: CellSelection) => boolean;
  setColumn: (sel: ColumnSelection) => boolean;
  setRun: (runId: string) => boolean;
  labToggle: (id: number) => boolean;
  labSubmit: () => boolean;
  labReset: () => void;
  labExperiment: (patch: { preset?: string; predict?: LabPrediction; checked?: boolean }) => boolean;
}

export const playback = createStepPlayback({
  steps: 0, intervalMs: 1100, capabilities: { speeds: SPEEDS }, unit: { singular: 'paso', plural: 'pasos' },
});
export const modes = createModeSession(MODULE_ID, { modes: ['presentation', 'exploration', 'evaluation'] });

/** Número de pasos de la ejecución de una variante (un paso por evento del motor). */
export function stepsFor(chapterId: number, variantId: string): number {
  const chapter = chapterById(chapterId);
  return experienceOf(chapter).build({ chapter, variant: variantOf(chapter, variantId) }).steps.length;
}

/** Mueve la reproducción al abrir un capítulo o una variante: al inicio o al final según el capítulo. */
function resync(chapterId: number, variantId: string): void {
  const chapter = chapterById(chapterId);
  const steps = stepsFor(chapterId, variantId);
  playback.setSteps(steps);
  playback.seek(experienceOf(chapter).opensAt({ chapter, variant: variantOf(chapter, variantId) }, steps));
}

/** Selecciones con las que abre una variante. */
const selectionsOf = (chapterId: number, variantId: string) => {
  const v = variantOf(chapterById(chapterId), variantId);
  return { graph: v.graph, record: v.record, cell: v.cell, column: v.column ?? DEFAULT_COLUMN, run: v.run ?? DEFAULT_RUN };
};

const first = CHAPTERS[0];

export const useDl = create<DlState>((set, get) => ({
  chapterId: first.id, variantId: variantsOf(first)[0].id, role: 'analista', ...selectionsOf(first.id, variantsOf(first)[0].id), edge: null,
  stage: first.stages[0], showSide: true, sideTab: 'explain', teacher: false, teacherTab: 'questions', fontScale: 1, motion: 'auto', question: null, notice: null, lab: LAB_INITIAL, labAttempts: {},

  set: (patch) => {
    if (patch === null || typeof patch !== 'object') return;
    const clean: Partial<DlState> = {};
    const own = <K extends keyof DlState>(k: K): boolean => Object.hasOwn(patch, k);
    if (own('showSide')) clean.showSide = Boolean(patch.showSide);
    if (own('teacher')) clean.teacher = Boolean(patch.teacher);
    if (own('sideTab') && SIDE_TABS.includes(patch.sideTab as SideTab)) clean.sideTab = patch.sideTab;
    if (own('teacherTab') && TEACHER_TABS.includes(patch.teacherTab as TeacherTab)) clean.teacherTab = patch.teacherTab;
    if (own('fontScale') && typeof patch.fontScale === 'number' && Number.isFinite(patch.fontScale)) clean.fontScale = Math.min(1.4, Math.max(0.85, patch.fontScale));
    if (own('motion')) clean.motion = sanitizeMotion(patch.motion);
    if (own('stage') && isStageId(patch.stage) && chapterById(get().chapterId).stages.includes(patch.stage)) clean.stage = patch.stage;
    if (own('notice')) clean.notice = typeof patch.notice === 'string' ? patch.notice : null;
    if (own('question')) {
      const q = patch.question;
      if (q === null) clean.question = null;
      else if (q && typeof q === 'object' && typeof q.id === 'string' && QUESTIONS.some((x) => x.id === q.id)) clean.question = { id: q.id, revealed: q.revealed === true };
    }
    set(clean);
  },

  setChapter: (id) => {
    if (!isAvailableChapter(id)) {
      set({ notice: `El capítulo ${typeof id === 'number' ? id : '(no válido)'} todavía no está disponible. Disponibles: ${CHAPTERS.map((c) => c.id).join(', ')}.` });
      return false;
    }
    const chapter = chapterById(id);
    const variant = variantsOf(chapter)[0];
    set({ chapterId: id, variantId: variant.id, ...selectionsOf(id, variant.id), edge: null, stage: chapter.stages[0], question: null, notice: null, lab: LAB_INITIAL });
    resync(id, variant.id);
    return true;
  },

  setVariant: (id) => {
    const s = get();
    const chapter = chapterById(s.chapterId);
    if (typeof id !== 'string' || !variantsOf(chapter).some((v) => v.id === id)) return false;
    set({ variantId: id, ...selectionsOf(s.chapterId, id), edge: null, question: null, notice: null, lab: LAB_INITIAL });
    resync(s.chapterId, id);
    return true;
  },

  setRole: (role) => {
    if (!ROLES.includes(role) || role === get().role) return false;
    set({ role });
    return true;
  },

  selectNode: (id) => {
    const s = get();
    const t = traceRunFor(variantOf(chapterById(s.chapterId), s.variantId).scenario);
    if (typeof id !== 'string' || !isGraphNode(t, id)) return false;
    set({ graph: { ...s.graph, node: id }, edge: null });
    return true;
  },

  selectEdge: (id) => set({ edge: typeof id === 'string' ? id : null }),

  setDirection: (direction) => {
    const s = get();
    if ((direction !== 'upstream' && direction !== 'downstream') || direction === s.graph.direction) return false;
    set({ graph: { ...s.graph, direction }, edge: null });
    return true;
  },

  setDepth: (depth) => {
    const s = get();
    if (!DEPTHS.includes(depth) || depth === s.graph.depth) return false;
    set({ graph: { ...s.graph, depth }, edge: null });
    return true;
  },

  setScope: (scope) => {
    const s = get();
    if ((scope !== 'node' && scope !== 'all') || scope === s.graph.scope) return false;
    set({ graph: { ...s.graph, scope }, edge: null });
    return true;
  },

  setRecord: (sel) => {
    const s = get();
    if (sel === null || typeof sel !== 'object') return false;
    const t = traceRunFor(variantOf(chapterById(s.chapterId), s.variantId).scenario);
    const ok = recordChoices(t).some((c) => c.dataset === sel.dataset && c.rows.some((r) => r.ordinal === sel.ordinal));
    if (!ok) return false;
    set({ record: { dataset: sel.dataset, ordinal: sel.ordinal } });
    return true;
  },

  setCell: (sel) => {
    const s = get();
    if (sel === null || typeof sel !== 'object') return false;
    const t = traceRunFor(variantOf(chapterById(s.chapterId), s.variantId).scenario);
    const hit = cellChoices(t).find((c) => c.dataset === sel.dataset && c.rowKey === sel.rowKey && c.column === sel.column);
    if (!hit) return false;
    set({ cell: { dataset: hit.dataset, rowKey: hit.rowKey, column: hit.column } });
    return true;
  },

  setColumn: (sel) => {
    const s = get();
    if (sel === null || typeof sel !== 'object') return false;
    const t = traceRunFor(variantOf(chapterById(s.chapterId), s.variantId).scenario);
    const ok = columnChoices(t).some((c) => c.dataset === sel.dataset && c.columns.includes(sel.column));
    if (!ok) return false;
    set({ column: { dataset: sel.dataset, column: sel.column } });
    return true;
  },

  setRun: (runId) => {
    const s = get();
    const t = traceRunFor(variantOf(chapterById(s.chapterId), s.variantId).scenario);
    if (typeof runId !== 'string' || !runChoices(t).includes(runId)) return false;
    set({ run: runId });
    return true;
  },
  labToggle: (id) => {
    const s = get();
    if (!Number.isInteger(id) || s.lab.submitted !== null) return false;
    const cur = s.lab.draft;
    if (cur.includes(id)) { set({ lab: { ...s.lab, draft: cur.filter((x) => x !== id) } }); return true; }
    if (choiceProblem(cur, id) !== null || !INCIDENT_IDS.includes(id)) return false;
    set({ lab: { ...s.lab, draft: [...cur, id].sort((a, b) => a - b) } });
    return true;
  },

  labSubmit: () => {
    const s = get();
    const d = s.lab.draft;
    if (s.lab.submitted !== null || d.length === 0) return false;
    // Se revalida el borrador entero (no solo lo que labToggle dejó pasar): ids del catálogo, sin repetidos y sin pares incompatibles.
    // Un diagnóstico nunca tiene más de dos incidentes (ningún caso del laboratorio activa más de dos).
    if (d.length > MAX_DIAGNOSIS) return false;
    if (!d.every((x) => Number.isInteger(x) && INCIDENT_IDS.includes(x)) || new Set(d).size !== d.length || comboProblem([...d]) !== null) return false;
    const v = variantOf(chapterById(s.chapterId), s.variantId);
    set({ lab: { ...s.lab, submitted: evaluateDiagnosis(labTruth(v.scenario), d) }, labAttempts: { ...s.labAttempts, [v.id]: (s.labAttempts[v.id] ?? 0) + 1 } });
    return true;
  },

  // Reiniciar el diagnóstico NO borra el experimento de predicción (preajuste, predicción y comprobación) ni el contador de intentos.
  labReset: () => set((s) => ({ lab: { ...LAB_INITIAL, preset: s.lab.preset, predict: s.lab.predict, checked: s.lab.checked } })),

  labExperiment: (patch) => {
    const s = get();
    if (typeof patch !== 'object' || patch === null) return false;
    if ((patch.preset !== undefined && typeof patch.preset !== 'string') || (patch.checked !== undefined && typeof patch.checked !== 'boolean')) return false;
    const preset = patch.preset ?? s.lab.preset;
    const predict = patch.predict ?? s.lab.predict;
    if (!HYPOTHESIS_PRESETS.some((p) => p.id === preset) || !LAB_PREDICTIONS.includes(predict)) return false;
    const changedInput = preset !== s.lab.preset || predict !== s.lab.predict;
    set({ lab: { ...s.lab, preset, predict, checked: patch.checked ?? (changedInput ? false : s.lab.checked) } });
    return true;
  },
}));

{
  const s = useDl.getState();
  resync(s.chapterId, s.variantId);
}

// Los intentos del laboratorio se cuentan por modo: al cambiar de modo (por ejemplo, al entrar en Evaluación) el contador y el diagnóstico en curso vuelven a cero.
{
  let lastMode = modes.getState().mode;
  modes.subscribe(() => {
    const mode = modes.getState().mode;
    if (mode === lastMode) return;
    lastMode = mode;
    useDl.setState({ labAttempts: {}, lab: LAB_INITIAL });
  });
}

// Acceso para las pruebas E2E, solo en desarrollo o en la compilación de medición: la de producción no lo incluye.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_dl: unknown }).__dvl_dl = { store: useDl, playback, modes };
}
