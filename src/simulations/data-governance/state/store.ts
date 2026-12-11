import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';
import type { RunResult } from '../domain';
import { chapterById, CHAPTERS, isAvailableChapter, variantOf, variantsOf } from '../content/chapters';
import { QUESTIONS } from '../content/questions';
import { isStageId, type StageId } from '../content/stages';
import { DG_MODES } from '../links';
import { PHASE_COUNT } from './model';
import { runFor } from './run';

export const MODULE_ID = 'data-governance';
export const SPEEDS = [0.5, 1, 2] as const;

export type SideTab = 'explain' | 'history';
export type TeacherTab = 'questions' | 'guide' | 'notes';
const SIDE_TABS: readonly SideTab[] = ['explain', 'history'];
const TEACHER_TABS: readonly TeacherTab[] = ['questions', 'guide', 'notes'];

export interface DgState {
  chapterId: number;
  variantId: string;
  stage: StageId;
  showSide: boolean;
  sideTab: SideTab;
  teacher: boolean;
  teacherTab: TeacherTab;
  fontScale: number;
  motion: MotionPref;
  question: { id: string; revealed: boolean } | null;
  notice: string | null;

  set: (patch: Partial<Pick<DgState, 'showSide' | 'sideTab' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question' | 'notice' | 'stage'>>) => void;
  setChapter: (id: number) => boolean;
  setVariant: (id: string) => boolean;
}

/** Una fase de la cadena por paso: objetivo, condición, combinación, obligaciones, entrega y evidencia. */
export const playback = createStepPlayback({
  steps: PHASE_COUNT, intervalMs: 1100, capabilities: { speeds: SPEEDS }, unit: { singular: 'fase', plural: 'fases' },
});
export const modes = createModeSession(MODULE_ID, { modes: DG_MODES });

/** Mueve la reproducción al abrir un capítulo o una variante: al inicio o al final según el capítulo. */
function resync(chapterId: number): void {
  playback.setSteps(PHASE_COUNT);
  playback.seek(chapterById(chapterId).opens === 'end' ? PHASE_COUNT : 0);
}

const first = CHAPTERS[0];

export const useDg = create<DgState>((set, get) => ({
  chapterId: first.id, variantId: variantsOf(first)[0].id, stage: first.stages[0],
  showSide: true, sideTab: 'explain', teacher: false, teacherTab: 'questions', fontScale: 1, motion: 'auto', question: null, notice: null,

  set: (patch) => {
    if (patch === null || typeof patch !== 'object') return;
    const clean: Partial<DgState> = {};
    const own = <K extends keyof DgState>(k: K): boolean => Object.hasOwn(patch, k);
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
    set({ chapterId: id, variantId: variantsOf(chapter)[0].id, stage: chapter.stages[0], question: null, notice: null });
    resync(id);
    return true;
  },

  setVariant: (id) => {
    const s = get();
    const chapter = chapterById(s.chapterId);
    if (typeof id !== 'string' || !variantsOf(chapter).some((v) => v.id === id)) return false;
    set({ variantId: id, question: null, notice: null });
    resync(s.chapterId);
    return true;
  },
}));

/**
 * Selector de la ejecución: memoiza `runScenario` del guion de la variante activa (una sola ejecución por guion, `state/run.ts`).
 * Las vistas solo leen este resultado congelado.
 */
export const selectRun = (s: Pick<DgState, 'chapterId' | 'variantId'>): RunResult => runFor(variantOf(chapterById(s.chapterId), s.variantId).scenario);

{
  const s = useDg.getState();
  resync(s.chapterId);
}

// Acceso para las pruebas E2E, solo en desarrollo o en la compilación de medición: la de producción no lo incluye.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_dg: unknown }).__dvl_dg = { store: useDg, playback, modes };
}
