import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';
import { PROFILES, type ProfileId } from '../domain';
import { chapterById, CHAPTERS, isAvailableChapter, variantOf, variantsOf, type StageId } from '../content/chapters';
import { QUESTIONS } from '../content/questions';
import { S2_DEFAULT, S2_FORMATS, S2_OPTIMIZATION_IDS, s2Run, type S2Config, type S2Format } from './facts';
import { runsOf, translatePosition, runFor } from './runs';
import type { S2Optimization } from '../integration/scenarios-run';

export const MODULE_ID = 'warehouse-lake-lakehouse';
export const SPEEDS = [0.5, 1, 2] as const;

export type SideTab = 'explain' | 'code' | 'inspector' | 'history';
export type TeacherTab = 'questions' | 'notes';
export type CodeChoice = 'step' | 'sql' | 'plan';
const SIDE_TABS: readonly SideTab[] = ['explain', 'code', 'inspector', 'history'];
const TEACHER_TABS: readonly TeacherTab[] = ['questions', 'notes'];
const CODE_CHOICES: readonly CodeChoice[] = ['step', 'sql', 'plan'];
const STAGES: readonly StageId[] = ['comparator', 'plan', 'pruning'];

/** Selección del usuario sobre el escenario de consulta (capítulo 9): la variante fija la variante de estadísticas y la política. */
export interface S2Selection { readonly profile: ProfileId; readonly format: S2Format; readonly optimization: S2Optimization }

export interface WllState {
  chapterId: number;
  variantId: string;
  /** Perfil que conduce la reproducción del comparador (capítulo 1). */
  focus: ProfileId;
  s2: S2Selection;
  stage: StageId;
  showSide: boolean;
  sideTab: SideTab;
  codeChoice: CodeChoice;
  showMetrics: boolean;
  teacher: boolean;
  teacherTab: TeacherTab;
  fontScale: number;
  motion: MotionPref;
  question: { id: string; revealed: boolean } | null;
  notice: string | null;

  set: (patch: Partial<Pick<WllState, 'showSide' | 'sideTab' | 'codeChoice' | 'showMetrics' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question' | 'notice' | 'stage'>>) => void;
  setChapter: (id: number) => boolean;
  setVariant: (id: string) => boolean;
  setFocus: (profile: ProfileId) => boolean;
  setS2: (patch: Partial<S2Selection>) => boolean;
}

export const playback = createStepPlayback({
  steps: 0, intervalMs: 1200, capabilities: { speeds: SPEEDS }, unit: { singular: 'paso', plural: 'pasos' },
});
export const modes = createModeSession(MODULE_ID);

/** Configuración S2 efectiva: la selección más la variante de estadísticas y la política de la variante. */
export function s2ConfigOf(variantId: string, sel: S2Selection): S2Config {
  const v = variantOf(chapterById(9), variantId);
  return { ...sel, stats: v.stats ?? 'complete', policy: v.policy ?? 'safe' };
}

/** Número de pasos de la ejecución que conduce la reproducción con la selección dada. */
export function stepsFor(chapterId: number, variantId: string, focus: ProfileId, sel: S2Selection): number {
  const chapter = chapterById(chapterId);
  if (chapter.kind === 'query') return s2Run(s2ConfigOf(variantId, sel)).steps.length;
  return runFor(variantOf(chapter, variantId).scenario, { profile: focus }).steps.length;
}

const first = CHAPTERS[0];
const stageOf = (chapterId: number): StageId => chapterById(chapterId).stages[0];

/** Mueve la reproducción tras un cambio de selección: al fin si estaba al final, o a la misma posición equivalente. */
function resync(chapterId: number, variantId: string, focus: ProfileId, sel: S2Selection, keep: 'start' | 'end-or-same' | { position: number }): void {
  const before = playback.getSnapshot();
  const steps = stepsFor(chapterId, variantId, focus, sel);
  const atEnd = before.max > 0 && before.position >= before.max;
  playback.setSteps(steps);
  if (keep === 'start') playback.seek(0);
  else if (typeof keep === 'object') playback.seek(keep.position);
  else if (atEnd) playback.seek(steps);
}

export const useWll = create<WllState>((set, get) => ({
  chapterId: first.id, variantId: variantsOf(first)[0].id, focus: variantsOf(first)[0].focus, s2: { profile: S2_DEFAULT.profile, format: S2_DEFAULT.format, optimization: S2_DEFAULT.optimization },
  stage: stageOf(first.id), showSide: true, sideTab: 'explain', codeChoice: 'step', showMetrics: true, teacher: false, teacherTab: 'questions', fontScale: 1, motion: 'auto', question: null, notice: null,

  set: (patch) => {
    if (patch === null || typeof patch !== 'object') return;
    const clean: Partial<WllState> = {};
    const own = <K extends keyof WllState>(k: K): boolean => Object.hasOwn(patch, k);
    if (own('showSide')) clean.showSide = Boolean(patch.showSide);
    if (own('showMetrics')) clean.showMetrics = Boolean(patch.showMetrics);
    if (own('teacher')) clean.teacher = Boolean(patch.teacher);
    if (own('sideTab') && SIDE_TABS.includes(patch.sideTab as SideTab)) clean.sideTab = patch.sideTab;
    if (own('codeChoice') && CODE_CHOICES.includes(patch.codeChoice as CodeChoice)) clean.codeChoice = patch.codeChoice;
    if (own('teacherTab') && TEACHER_TABS.includes(patch.teacherTab as TeacherTab)) clean.teacherTab = patch.teacherTab;
    if (own('fontScale') && typeof patch.fontScale === 'number' && Number.isFinite(patch.fontScale)) clean.fontScale = Math.min(1.4, Math.max(0.85, patch.fontScale));
    if (own('motion')) clean.motion = sanitizeMotion(patch.motion);
    if (own('stage') && STAGES.includes(patch.stage as StageId) && chapterById(get().chapterId).stages.includes(patch.stage as StageId)) clean.stage = patch.stage;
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
      set({ notice: `El capítulo ${String(id)} todavía no está disponible. Disponibles: ${CHAPTERS.map((c) => c.id).join(' y ')}.` });
      return false;
    }
    const chapter = chapterById(id);
    const variant = variantsOf(chapter)[0];
    const s = get();
    const focus = chapter.kind === 'comparator' ? variant.focus : s.focus;
    const sel: S2Selection = chapter.kind === 'query' ? { ...s.s2, profile: variant.stats === 'stale' && s.s2.profile === 'lake' ? 'lakehouse' : s.s2.profile } : s.s2;
    set({ chapterId: id, variantId: variant.id, focus, s2: sel, stage: stageOf(id), question: null, notice: null });
    resync(id, variant.id, focus, sel, 'start');
    return true;
  },

  setVariant: (id) => {
    const s = get();
    const chapter = chapterById(s.chapterId);
    if (typeof id !== 'string' || !variantsOf(chapter).some((v) => v.id === id)) return false;
    const variant = variantOf(chapter, id);
    const focus = chapter.kind === 'comparator' ? variant.focus : s.focus;
    // La estadística desactualizada solo existe en metadatos de tabla: en el Lake no aplica, así que se pasa al Lakehouse.
    const sel: S2Selection = chapter.kind === 'query' && variant.stats === 'stale' && s.s2.profile === 'lake' ? { ...s.s2, profile: 'lakehouse' } : s.s2;
    set({ variantId: id, focus, s2: sel, question: null, notice: null });
    resync(s.chapterId, id, focus, sel, chapter.kind === 'query' ? 'end-or-same' : 'start');
    return true;
  },

  setFocus: (profile) => {
    const s = get();
    if (!PROFILES.includes(profile) || chapterById(s.chapterId).kind !== 'comparator' || profile === s.focus) return false;
    const variant = variantOf(chapterById(s.chapterId), s.variantId);
    const runs = runsOf(variant.scenario, {});
    const position = translatePosition(runs, s.focus, profile, playback.getSnapshot().position);
    set({ focus: profile });
    resync(s.chapterId, s.variantId, profile, s.s2, { position });
    return true;
  },

  setS2: (patch) => {
    const s = get();
    if (patch === null || typeof patch !== 'object' || chapterById(s.chapterId).kind !== 'query') return false;
    const next: S2Selection = {
      profile: patch.profile !== undefined && PROFILES.includes(patch.profile) ? patch.profile : s.s2.profile,
      format: patch.format !== undefined && S2_FORMATS.includes(patch.format) ? patch.format : s.s2.format,
      optimization: patch.optimization !== undefined && S2_OPTIMIZATION_IDS.includes(patch.optimization) ? patch.optimization : s.s2.optimization,
    };
    if (next.profile === s.s2.profile && next.format === s.s2.format && next.optimization === s.s2.optimization) return false;
    set({ s2: next });
    resync(s.chapterId, s.variantId, s.focus, next, 'end-or-same');
    return true;
  },
}));

{
  const s = useWll.getState();
  playback.setSteps(stepsFor(s.chapterId, s.variantId, s.focus, s.s2));
}

// Acceso para las pruebas E2E, solo en desarrollo o en la compilación de medición: la de producción no lo incluye.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_wll: unknown }).__dvl_wll = { store: useWll, playback, modes };
}
