import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';
import { HYPOTHESIS_METRICS, INCIDENT_IDS, PROFILES, type LabHypothesis, type ProfileId } from '../domain';
import { chapterById, CHAPTERS, isAvailableChapter, variantOf, variantsOf, type StageId } from '../content/chapters';
import { QUESTIONS } from '../content/questions';
import { isStageId } from '../content/stages';
import { S2_DEFAULT, S2_FORMATS, S2_OPTIMIZATION_IDS, type S2Config } from './facts';
import { EXPERIENCES, experienceOf, s2ConfigFor, type ExperienceCtx, type S2Selection } from './experiences';
import { defer, labDefaultsFor, type LabSelection } from './lab';

export type { S2Selection, LabSelection };

/** Borrador del formulario del laboratorio (capítulo 16): escribirlo NO ejecuta nada; solo `runLab` lo convierte en la selección vigente. */
export interface LabDraft { readonly params: Readonly<Record<string, unknown>>; readonly hypothesis: LabHypothesis | null }

export const MODULE_ID = 'warehouse-lake-lakehouse';
export const SPEEDS = [0.5, 1, 2] as const;

export type SideTab = 'explain' | 'code' | 'inspector' | 'history';
export type TeacherTab = 'questions' | 'notes';
export type CodeChoice = 'step' | 'sql' | 'plan';
const SIDE_TABS: readonly SideTab[] = ['explain', 'code', 'inspector', 'history'];
const TEACHER_TABS: readonly TeacherTab[] = ['questions', 'notes'];
const CODE_CHOICES: readonly CodeChoice[] = ['step', 'sql', 'plan'];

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
  /** Capítulo 16: selección vigente (la que produjo la ejecución mostrada), borrador del formulario y bandera «Ejecutando…». */
  lab: LabSelection;
  labDraft: LabDraft;
  labRunning: boolean;

  set: (patch: Partial<Pick<WllState, 'showSide' | 'sideTab' | 'codeChoice' | 'showMetrics' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question' | 'notice' | 'stage'>>) => void;
  setChapter: (id: number) => boolean;
  setVariant: (id: string) => boolean;
  setFocus: (profile: ProfileId) => boolean;
  setS2: (patch: Partial<S2Selection>) => boolean;
  /** Edita el borrador del laboratorio (`undefined` en un parámetro lo quita). No ejecuta. */
  setLabDraft: (patch: { params?: Readonly<Record<string, unknown>>; hypothesis?: LabHypothesis | null }) => void;
  /** Ejecuta el laboratorio con el borrador: cede el hilo para pintar «Ejecutando…», calcula (acotado por el límite declarado) y salta al final. */
  runLab: () => Promise<void>;
  /** Vuelve al borrador y a la ejecución por defecto de la variante. */
  resetLab: () => void;
  /** Elige el incidente que muestra la variante de incidentes (1–18). */
  setIncident: (id: number) => boolean;
}

export const playback = createStepPlayback({
  steps: 0, intervalMs: 1200, capabilities: { speeds: SPEEDS }, unit: { singular: 'paso', plural: 'pasos' },
});
export const modes = createModeSession(MODULE_ID);

/** Configuración S2 efectiva: la selección más la variante de estadísticas y la política de la variante (capítulo de consulta). */
export function s2ConfigOf(variantId: string, sel: S2Selection): S2Config {
  const chapter = CHAPTERS.find((c) => c.experience === 'query') ?? chapterById(9);
  return s2ConfigFor(variantOf(chapter, variantId), sel);
}

/** Contexto con el que una experiencia construye las ejecuciones de un capítulo. */
export function ctxOf(chapterId: number, variantId: string, focus: ProfileId, s2: S2Selection, lab?: LabSelection): ExperienceCtx {
  const chapter = chapterById(chapterId);
  return { chapter, variant: variantOf(chapter, variantId), focus, s2, ...(lab ? { lab } : {}) };
}

/** Número de pasos de la ejecución que conduce la reproducción con la selección dada. */
export function stepsFor(chapterId: number, variantId: string, focus: ProfileId, sel: S2Selection, lab?: LabSelection): number {
  const ctx = ctxOf(chapterId, variantId, focus, sel, lab);
  const built = experienceOf(ctx.chapter).build(ctx);
  return built.runs[built.driver].steps.length;
}

/** Texto seguro de un valor desconocido para mensajes: nunca lanza (un objeto con 	oString hostil no rompe el aviso). */
function safeText(v: unknown): string {
  try {
    return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? String(v) : `(valor de tipo ${typeof v})`;
  } catch {
    return '(valor no válido)';
  }
}

/** Hipótesis aceptable del borrador: métrica de la lista propia (Object.hasOwn) y expectativa válida; cualquier otra cosa se descarta. */
function sanitizeHypothesis(h: unknown): LabHypothesis | null {
  try {
    if (h === null || typeof h !== 'object') return null;
    const o = h as Record<string, unknown>;
    const metric = Object.hasOwn(o, 'metric') ? o['metric'] : undefined;
    const expect = Object.hasOwn(o, 'expect') ? o['expect'] : undefined;
    if (typeof metric !== 'string' || !HYPOTHESIS_METRICS.includes(metric as LabHypothesis['metric'])) return null;
    if (expect !== 'lower' && expect !== 'higher' && expect !== 'equal') return null;
    return { metric: metric as LabHypothesis['metric'], expect };
  } catch {
    return null;
  }
}

/** Época del laboratorio: cambia al cambiar de capítulo/variante o reiniciar; una ejecución diferida de otra época se descarta (R4-06). */
let labEpoch = 0;

const first = CHAPTERS[0];
/** Selección por defecto del laboratorio de una variante (solo la usa el capítulo 16; para los demás es inocua). */
const labOf = (chapterId: number, variantId: string): LabSelection => labDefaultsFor(variantOf(chapterById(chapterId), variantId));
const draftOf = (l: LabSelection): LabDraft => ({ params: { ...l.params }, hypothesis: l.hypothesis });
const stageOf = (chapterId: number): StageId => chapterById(chapterId).stages[0];

/** Mueve la reproducción tras un cambio de selección: al fin si estaba al final, o a la misma posición equivalente. */
function resync(chapterId: number, variantId: string, focus: ProfileId, sel: S2Selection, keep: 'start' | 'end-or-same' | { position: number }, lab?: LabSelection): void {
  const before = playback.getSnapshot();
  const steps = stepsFor(chapterId, variantId, focus, sel, lab);
  const atEnd = before.max > 0 && before.position >= before.max;
  playback.setSteps(steps);
  if (keep === 'start') playback.seek(0);
  else if (typeof keep === 'object') playback.seek(keep.position);
  else if (atEnd) playback.seek(steps);
}

export const useWll = create<WllState>((set, get) => ({
  chapterId: first.id, variantId: variantsOf(first)[0].id, focus: variantsOf(first)[0].focus, s2: { profile: S2_DEFAULT.profile, format: S2_DEFAULT.format, optimization: S2_DEFAULT.optimization },
  lab: labOf(first.id, variantsOf(first)[0].id), labDraft: draftOf(labOf(first.id, variantsOf(first)[0].id)), labRunning: false,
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
      set({ notice: `El capítulo ${safeText(id)} todavía no está disponible. Disponibles: ${CHAPTERS.map((c) => c.id).join(', ')}.` });
      return false;
    }
    labEpoch++;
    const chapter = chapterById(id);
    const variant = variantsOf(chapter)[0];
    const s = get();
    const next = experienceOf(chapter).adapt({ chapter, variant, focus: s.focus, s2: s.s2 });
    const lab = labOf(id, variant.id);
    set({ chapterId: id, variantId: variant.id, focus: next.focus, s2: next.s2, stage: stageOf(id), question: null, notice: null, lab, labDraft: draftOf(lab), labRunning: false });
    resync(id, variant.id, next.focus, next.s2, 'start', lab);
    return true;
  },

  setVariant: (id) => {
    const s = get();
    const chapter = chapterById(s.chapterId);
    if (typeof id !== 'string' || !variantsOf(chapter).some((v) => v.id === id)) return false;
    const exp = experienceOf(chapter);
    const next = exp.adapt({ chapter, variant: variantOf(chapter, id), focus: s.focus, s2: s.s2 });
    labEpoch++;
    const lab = labOf(s.chapterId, id);
    set({ variantId: id, focus: next.focus, s2: next.s2, question: null, notice: null, lab, labDraft: draftOf(lab), labRunning: false });
    resync(s.chapterId, id, next.focus, next.s2, exp.onVariant, lab);
    return true;
  },

  setFocus: (profile) => {
    const s = get();
    const chapter = chapterById(s.chapterId);
    const exp = experienceOf(chapter);
    if (!PROFILES.includes(profile) || !exp.focusable || profile === s.focus) return false;
    const position = exp.refocus ? exp.refocus(ctxOf(s.chapterId, s.variantId, s.focus, s.s2), s.focus, profile, playback.getSnapshot().position) : playback.getSnapshot().position;
    set({ focus: profile });
    resync(s.chapterId, s.variantId, profile, s.s2, { position }, s.lab);
    return true;
  },

  setS2: (patch) => {
    const s = get();
    if (patch === null || typeof patch !== 'object' || !experienceOf(chapterById(s.chapterId)).selectable) return false;
    const next: S2Selection = {
      profile: patch.profile !== undefined && PROFILES.includes(patch.profile) ? patch.profile : s.s2.profile,
      format: patch.format !== undefined && S2_FORMATS.includes(patch.format) ? patch.format : s.s2.format,
      optimization: patch.optimization !== undefined && S2_OPTIMIZATION_IDS.includes(patch.optimization) ? patch.optimization : s.s2.optimization,
    };
    if (next.profile === s.s2.profile && next.format === s.s2.format && next.optimization === s.s2.optimization) return false;
    set({ s2: next });
    resync(s.chapterId, s.variantId, s.focus, next, 'end-or-same', s.lab);
    return true;
  },

  setLabDraft: (patch) => {
    if (patch === null || typeof patch !== 'object') return;
    try {
      const d = get().labDraft;
      const params: Record<string, unknown> = { ...d.params };
      if (patch.params && typeof patch.params === 'object') for (const [k, v] of Object.entries(patch.params)) { if (v === undefined) delete params[k]; else params[k] = v; }
      set({ labDraft: { params, hypothesis: Object.hasOwn(patch, 'hypothesis') ? sanitizeHypothesis(patch.hypothesis) : d.hypothesis } });
    } catch {
      // R4-08: un parche hostil (getter o Proxy que lanza) no cambia el borrador ni rompe la interfaz.
    }
  },

  runLab: () => new Promise<void>((resolve) => {
    const s0 = get();
    if (s0.labRunning || experienceOf(chapterById(s0.chapterId)) !== EXPERIENCES.lab || s0.variantId === undefined) { resolve(); return; }
    set({ labRunning: true });
    const epoch = labEpoch;
    const chapterAtPress = s0.chapterId;
    const variantAtPress = s0.variantId;
    defer(() => {
      // R4-06: si cambió el capítulo/variante o se reinició el laboratorio mientras esperaba, el resultado se descarta sin tocar la reproducción.
      const sNow = get();
      if (epoch !== labEpoch || sNow.chapterId !== chapterAtPress || sNow.variantId !== variantAtPress) { resolve(); return; }
      try {
        const s = sNow;
        const next: LabSelection = { params: { ...s.labDraft.params }, hypothesis: s.labDraft.hypothesis, incidentId: s.lab.incidentId };
        const steps = stepsFor(s.chapterId, s.variantId, s.focus, s.s2, next); // el cálculo (acotado por el estimador) ocurre aquí, una sola vez
        set({ lab: next });
        playback.setSteps(steps);
        playback.seek(steps);
      } finally {
        set({ labRunning: false });
        resolve();
      }
    });
  }),

  resetLab: () => {
    const s = get();
    labEpoch++;
    const lab = labOf(s.chapterId, s.variantId);
    set({ lab, labDraft: draftOf(lab), labRunning: false, question: null });
    resync(s.chapterId, s.variantId, s.focus, s.s2, 'start', lab);
  },

  setIncident: (id) => {
    const s = get();
    if (!Number.isSafeInteger(id) || !INCIDENT_IDS.includes(id) || id === s.lab.incidentId) return false;
    const lab: LabSelection = { ...s.lab, incidentId: id };
    set({ lab, question: null });
    resync(s.chapterId, s.variantId, s.focus, s.s2, 'start', lab);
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
