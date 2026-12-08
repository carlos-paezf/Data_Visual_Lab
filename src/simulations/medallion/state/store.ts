import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';
import { CODE_KINDS, type CodeKind } from '../domain/code';
import { availableText, AVAILABLE_CHAPTERS, chapterById, chapterOptionLabel, CHAPTERS, isAvailableChapter, NODE_IDS, stageOf, variantOf, variantsOf, type ChapterVariant, type NodeId } from '../content/chapters';
import { QUESTIONS } from '../content/questions';
import { RECORD_IDS, runVariant } from './scenario';

export const MODULE_ID = 'medallion';
export const SPEEDS = [0.5, 1, 2] as const;

export type SideTab = 'explain' | 'code' | 'record' | 'history';
export type TeacherTab = 'questions' | 'notes' | 'lab';
const SIDE_TABS: readonly SideTab[] = ['explain', 'code', 'record', 'history'];
const TEACHER_TABS: readonly TeacherTab[] = ['questions', 'notes', 'lab'];

export interface MedState {
  chapterId: number;
  variantId: string;
  /** Vista del escenario seleccionada (pestaña). Si el capítulo no la ofrece, se muestra la primera de sus vistas. */
  stage: string;
  /** Capa expandida (muestra sus subprocesos); `null` = ninguna. */
  layer: NodeId | null;
  /** Registro seleccionado para el inspector. */
  record: string | null;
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
  /** Aviso visible cuando se elige un capítulo que todavía está en preparación. */
  notice: string | null;

  /** Cambia preferencias de interfaz. Los valores fuera de dominio se descartan en silencio (no alteran el estado). */
  set: (patch: Partial<Pick<MedState, 'layer' | 'record' | 'showSide' | 'sideTab' | 'codeKind' | 'showMetrics' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question' | 'notice' | 'stage'>>) => void;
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

export const stepsOf = (variant: ChapterVariant): number => runVariant(variant).run.operations.length;

export const useMed = create<MedState>((set, get) => ({
  chapterId: first.id, variantId: variantsOf(first)[0].id, stage: stageOf(first), layer: first.node ?? null, record: null,
  showSide: true, sideTab: 'explain', codeKind: 'sql', showMetrics: true, teacher: false, teacherTab: 'questions', fontScale: 1, motion: 'auto', question: null, notice: null,

  set: (patch) => {
    if (patch === null || typeof patch !== 'object') return;
    const clean: Partial<MedState> = {};
    // Se leen solo claves propias y conocidas: `__proto__` y similares no se copian al estado.
    const own = <K extends keyof MedState>(k: K): boolean => Object.hasOwn(patch, k);
    if (own('layer')) clean.layer = patch.layer === null ? null : NODE_IDS.includes(patch.layer as NodeId) ? (patch.layer as NodeId) : get().layer;
    if (own('record')) clean.record = patch.record === null ? null : RECORD_IDS.includes(patch.record as string) ? (patch.record as string) : get().record;
    if (own('showSide')) clean.showSide = Boolean(patch.showSide);
    if (own('showMetrics')) clean.showMetrics = Boolean(patch.showMetrics);
    if (own('teacher')) clean.teacher = Boolean(patch.teacher);
    if (own('sideTab') && SIDE_TABS.includes(patch.sideTab as SideTab)) clean.sideTab = patch.sideTab;
    if (own('codeKind') && CODE_KINDS.includes(patch.codeKind as CodeKind)) clean.codeKind = patch.codeKind;
    if (own('teacherTab') && TEACHER_TABS.includes(patch.teacherTab as TeacherTab)) clean.teacherTab = patch.teacherTab;
    // La tipografía se acota al rango de la interfaz (85–140 %); un valor no numérico se ignora.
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
    set({ chapterId: id, variantId: variant.id, stage: stageOf(chapter), layer: chapter.node ?? null, record: null, question: null, notice: null });
    playback.setSteps(stepsOf(variant));
    playback.seek(0);
    return true;
  },

  setVariant: (id) => {
    const chapter = chapterById(get().chapterId);
    if (typeof id !== 'string' || !variantsOf(chapter).some((v) => v.id === id)) return false;
    set({ variantId: id, question: null, notice: null });
    playback.setSteps(stepsOf(variantOf(chapter, id)));
    playback.seek(0);
    return true;
  },
}));

playback.setSteps(stepsOf(variantsOf(first)[0]));

// Acceso para las pruebas E2E, solo en desarrollo: la compilación de producción no lo incluye.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_med: unknown }).__dvl_med = { store: useMed, playback, modes };
}
