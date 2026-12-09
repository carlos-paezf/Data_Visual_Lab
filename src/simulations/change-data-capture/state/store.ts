import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';
import { CODE_KINDS, type CodeKind } from '../domain/code';
import { availableText, AVAILABLE_CHAPTERS, chapterById, chapterOptionLabel, CHAPTERS, isAvailableChapter, stageOf, variantOf, variantsOf, type ChapterVariant } from '../content/chapters';
import { QUESTIONS } from '../content/questions';
import { stepsOf } from './scenario';

export const MODULE_ID = 'change-data-capture';
export const SPEEDS = [0.5, 1, 2] as const;

export type SideTab = 'explain' | 'code' | 'event' | 'history';
export type TeacherTab = 'questions' | 'notes';
const SIDE_TABS: readonly SideTab[] = ['explain', 'code', 'event', 'history'];
const TEACHER_TABS: readonly TeacherTab[] = ['questions', 'notes'];
export type CodeChoice = CodeKind | 'auto';

export interface CdcState {
  chapterId: number;
  variantId: string;
  /** Vista del escenario seleccionada (pestaña). Si el capítulo no la ofrece, se muestra la primera de sus vistas. */
  stage: string;
  showSide: boolean;
  sideTab: SideTab;
  codeKind: CodeChoice;
  showMetrics: boolean;
  teacher: boolean;
  teacherTab: TeacherTab;
  fontScale: number;
  motion: MotionPref;
  question: { id: string; revealed: boolean } | null;
  /** Aviso visible cuando se elige un capítulo que todavía está en preparación. */
  notice: string | null;

  /** Cambia preferencias de interfaz. Los valores fuera de dominio se descartan en silencio. */
  set: (patch: Partial<Pick<CdcState, 'showSide' | 'sideTab' | 'codeKind' | 'showMetrics' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question' | 'notice' | 'stage'>>) => void;
  /** Devuelve false (sin cambiar el capítulo) si no existe o está en preparación; en ese caso deja un aviso. */
  setChapter: (id: number) => boolean;
  /** Devuelve false si la variante no existe en el capítulo actual. */
  setVariant: (id: string) => boolean;
}

/** Reproducción por pasos: la posición lógica es el número de operaciones aplicadas de la ejecución. */
export const playback = createStepPlayback({
  steps: 0, intervalMs: 1500, capabilities: { speeds: SPEEDS }, unit: { singular: 'operación', plural: 'operaciones' },
});
export const modes = createModeSession(MODULE_ID);

const first = AVAILABLE_CHAPTERS[0];

export const useCdc = create<CdcState>((set, get) => ({
  chapterId: first.id, variantId: variantsOf(first)[0].id, stage: stageOf(first),
  showSide: true, sideTab: 'explain', codeKind: 'auto', showMetrics: true, teacher: false, teacherTab: 'questions', fontScale: 1, motion: 'auto', question: null, notice: null,

  set: (patch) => {
    if (patch === null || typeof patch !== 'object') return;
    const clean: Partial<CdcState> = {};
    const own = <K extends keyof CdcState>(k: K): boolean => Object.hasOwn(patch, k);
    if (own('showSide')) clean.showSide = Boolean(patch.showSide);
    if (own('showMetrics')) clean.showMetrics = Boolean(patch.showMetrics);
    if (own('teacher')) clean.teacher = Boolean(patch.teacher);
    if (own('sideTab') && SIDE_TABS.includes(patch.sideTab as SideTab)) clean.sideTab = patch.sideTab;
    if (own('codeKind') && (patch.codeKind === 'auto' || CODE_KINDS.includes(patch.codeKind as CodeKind))) clean.codeKind = patch.codeKind;
    if (own('teacherTab') && TEACHER_TABS.includes(patch.teacherTab as TeacherTab)) clean.teacherTab = patch.teacherTab;
    if (own('fontScale') && typeof patch.fontScale === 'number' && Number.isFinite(patch.fontScale)) clean.fontScale = Math.min(1.4, Math.max(0.85, patch.fontScale));
    if (own('motion')) clean.motion = sanitizeMotion(patch.motion);
    if (own('stage') && typeof patch.stage === 'string' && patch.stage.length > 0 && patch.stage.length <= 40) clean.stage = patch.stage;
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
      const c = CHAPTERS.find((x) => x.id === id);
      set({ notice: c ? `${chapterOptionLabel(c)}: todavía no está disponible. Los capítulos ${availableText()} están completos.` : null });
      return false;
    }
    const chapter = chapterById(id);
    const variant = variantsOf(chapter)[0];
    set({ chapterId: id, variantId: variant.id, stage: stageOf(chapter), question: null, notice: null });
    playback.setSteps(stepsOf(variant));
    playback.seek(0);
    return true;
  },

  setVariant: (id) => {
    const chapter = chapterById(get().chapterId);
    if (typeof id !== 'string' || !variantsOf(chapter).some((v) => v.id === id)) return false;
    const variant: ChapterVariant = variantOf(chapter, id);
    set({ variantId: id, question: null, notice: null });
    playback.setSteps(stepsOf(variant));
    playback.seek(0);
    return true;
  },
}));

playback.setSteps(stepsOf(variantsOf(first)[0]));

// Acceso para las pruebas E2E, solo en desarrollo o en la compilación de medición: la de producción no lo incluye.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_cdc: unknown }).__dvl_cdc = { store: useCdc, playback, modes };
}
