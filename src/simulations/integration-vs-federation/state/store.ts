import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';
import { AVAILABLE_CHAPTERS, chapterById, isAvailableChapter, variantOf, variantsOf, STAGE_VIEWS, type JoinChoice, type StageViewId } from '../content/chapters';
import { QUESTIONS } from '../content/questions';
import { runFor, SCENARIO_SOURCES } from './scenario';

export const MODULE_ID = 'integration-vs-federation';
export const SPEEDS = [0.5, 1, 2] as const;

export type SideTab = 'code' | 'explain' | 'history';
export type CodeKind = 'sql' | 'python' | 'explain';
export type TeacherTab = 'questions' | 'notes';
const SIDE_TABS: readonly SideTab[] = ['code', 'explain', 'history'];
const CODE_KINDS: readonly CodeKind[] = ['sql', 'python', 'explain'];
const TEACHER_TABS: readonly TeacherTab[] = ['questions', 'notes'];
const JOINS: readonly JoinChoice[] = ['left', 'inner'];

export interface IvfState {
  chapterId: number;
  variantId: string;
  /** Tipo de join de la consulta. Cambiarlo vuelve a pedir la traza al motor; la posición se conserva. */
  join: JoinChoice;
  stage: StageViewId;
  source: string;
  showSide: boolean;
  sideTab: SideTab;
  codeKind: CodeKind;
  showMetrics: boolean;
  teacher: boolean;
  teacherTab: TeacherTab;
  fontScale: number;
  /** Preferencia de movimiento del docente (auto = sistema); el valor efectivo lo calcula useReducedMotion. */
  motion: MotionPref;
  question: { id: string; revealed: boolean } | null;

  /** Cambia preferencias de interfaz. Los valores fuera de dominio se descartan en silencio (no alteran el estado). */
  set: (patch: Partial<Pick<IvfState, 'stage' | 'source' | 'showSide' | 'sideTab' | 'codeKind' | 'showMetrics' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question'>>) => void;
  /** Devuelve false (sin cambiar nada) si el capítulo no existe o todavía no tiene interfaz. */
  setChapter: (id: number) => boolean;
  /** Devuelve false si la variante no existe en el capítulo actual. */
  setVariant: (id: string) => boolean;
  /** Devuelve false si no es `left` ni `inner`. */
  setJoin: (join: JoinChoice) => boolean;
}

/** Reproducción por pasos: la posición lógica es el número de operadores completados, en el orden de la traza. */
export const playback = createStepPlayback({
  steps: 0, intervalMs: 1400, capabilities: { speeds: SPEEDS }, unit: { singular: 'operador', plural: 'operadores' },
});
export const modes = createModeSession(MODULE_ID);

const first = AVAILABLE_CHAPTERS[0];

/** Traza de un capítulo, variante y join: es la que fija cuántos pasos tiene la reproducción. */
export function traceOf(chapterId: number, variantId: string | null, join: JoinChoice) {
  const chapter = chapterById(chapterId);
  const v = variantOf(chapter, variantId);
  return runFor(v.strategy, join, v.pushdown);
}

export const useIvf = create<IvfState>((set, get) => ({
  chapterId: first.id, variantId: variantsOf(first)[0].id, join: 'left', stage: first.stage ?? 'plan', source: SCENARIO_SOURCES[0],
  showSide: true, sideTab: 'code', codeKind: 'sql', showMetrics: false, teacher: false, teacherTab: 'questions', fontScale: 1, motion: 'auto', question: null,

  set: (patch) => {
    if (patch === null || typeof patch !== 'object') return;
    const clean: Partial<IvfState> = {};
    // Se leen solo claves propias y conocidas: `__proto__` y similares no se copian al estado.
    const own = <K extends keyof IvfState>(k: K): boolean => Object.hasOwn(patch, k);
    if (own('stage') && STAGE_VIEWS.some((v) => v.id === patch.stage)) clean.stage = patch.stage;
    if (own('source') && (SCENARIO_SOURCES as readonly unknown[]).includes(patch.source)) clean.source = patch.source;
    if (own('showSide')) clean.showSide = Boolean(patch.showSide);
    if (own('showMetrics')) clean.showMetrics = Boolean(patch.showMetrics);
    if (own('teacher')) clean.teacher = Boolean(patch.teacher);
    if (own('sideTab') && SIDE_TABS.includes(patch.sideTab as SideTab)) clean.sideTab = patch.sideTab;
    if (own('codeKind') && CODE_KINDS.includes(patch.codeKind as CodeKind)) clean.codeKind = patch.codeKind;
    if (own('teacherTab') && TEACHER_TABS.includes(patch.teacherTab as TeacherTab)) clean.teacherTab = patch.teacherTab;
    // La tipografía se acota al rango de la interfaz (85–140 %); un valor no numérico se ignora.
    if (own('fontScale') && typeof patch.fontScale === 'number' && Number.isFinite(patch.fontScale)) clean.fontScale = Math.min(1.4, Math.max(0.85, patch.fontScale));
    if (own('motion')) clean.motion = sanitizeMotion(patch.motion);
    if (own('question')) {
      const q = patch.question;
      if (q === null) clean.question = null;
      else if (q && typeof q === 'object' && typeof q.id === 'string' && QUESTIONS.some((x) => x.id === q.id)) clean.question = { id: q.id, revealed: q.revealed === true };
    }
    set(clean);
  },

  setChapter: (id) => {
    if (!isAvailableChapter(id)) return false;
    const chapter = chapterById(id);
    const variant = variantsOf(chapter)[0];
    set({ chapterId: id, variantId: variant.id, stage: chapter.stage ?? 'plan', question: null });
    playback.setSteps(traceOf(id, variant.id, get().join).steps.length);
    playback.seek(0);
    return true;
  },

  setVariant: (id) => {
    const chapter = chapterById(get().chapterId);
    if (typeof id !== 'string' || !variantsOf(chapter).some((v) => v.id === id)) return false;
    set({ variantId: id, question: null });
    playback.setSteps(traceOf(chapter.id, id, get().join).steps.length);
    playback.seek(0);
    return true;
  },

  setJoin: (join) => {
    if (!JOINS.includes(join)) return false;
    set({ join });
    // La posición se conserva: es el mismo plan con otro tipo de join (mismo número de operadores).
    playback.setSteps(traceOf(get().chapterId, get().variantId, join).steps.length);
    return true;
  },
}));

playback.setSteps(traceOf(first.id, variantsOf(first)[0].id, 'left').steps.length);

// Acceso para las pruebas E2E, solo en desarrollo: la compilación de producción no lo incluye.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_ivf: unknown }).__dvl_ivf = { store: useIvf, playback, modes };
}
