import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';
import { AVAILABLE_CHAPTERS, chapterById, isAvailableChapter, stagesOf, variantOf, variantsOf, type JoinChoice, type StageViewId } from '../content/chapters';
import type { DistJoinStrategy } from '../domain/joins';
import type { CachePolicy, MaterializationMode } from '../domain/cache';
import type { PushdownId } from '../content/chapters';
import type { LabVariantId } from '../domain/pushdownLab';
import type { Role } from '../domain/security';
import type { Strategy, UnavailablePolicy } from '../domain/types';
import { JOIN_CASE_IDS, JOIN_STRATEGIES } from './explore';
import {
  DEFAULT_LAB_REQUEST, HYBRID_CRITERION_IDS, LAB_CACHES, LAB_PUSHDOWNS, LAB_SOURCES, LAB_STRATEGIES, LAB_VARIANT_LABEL, LINEAGE_COLUMNS, LINEAGE_GROUPS, LINEAGE_SCENARIOS, SEC_REQUEST_IDS, SEC_ROLES,
  type HybridCriterion, type LabRequestValues, type LineageColumn, type LineageScenario,
} from './govern';
import { AVAIL_FACTOR, AVAIL_INCIDENTS, AVAIL_SOURCES, AVAIL_TIMEOUT, CACHE_POLICIES, COST_FIELDS, DEFAULT_COST_REQUEST, FRESHNESS_IDS, MATERIALIZATIONS, TTL_RANGE, availIncidents, type CostRequest } from './operate';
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
  /** Laboratorio de delegación (capítulo 6): porcentaje de filas que cumple el filtro y columnas proyectadas. */
  labSelectivity: number;
  labColumns: number;
  /** Visualizador de joins (capítulo 8): caso, estrategia y particiones. El tipo de join es `join`. */
  joinCase: string;
  joinStrategy: DistJoinStrategy;
  partitions: number;
  /** Capítulo 9: variante de vigencia. Capítulo 10: política de caché, TTL (s) y materialización. */
  freshnessId: string;
  cachePolicy: CachePolicy;
  cacheTtl: number;
  materialization: MaterializationMode;
  /** Capítulo 11: parámetros PEDIDOS (cualquier número finito). El modelo recibe los aceptados (`sanitizeCosts`). */
  costRequest: CostRequest;
  /** Capítulo 12: fuentes caídas, política, fuente lenta y su factor, tiempo máximo (0 = sin tiempo máximo) e incidente. */
  availDown: string[];
  availPolicy: UnavailablePolicy;
  availSlow: string;
  availFactor: number;
  availTimeout: number;
  incidentId: number;
  incidentPolicy: string;
  /** Capítulo 13: rol y solicitud. Capítulo 14: cifra elegida (grupo y columna) y estado de las fuentes. Capítulo 15: criterio. */
  secRole: Role;
  secRequest: string;
  lineageGroup: string;
  lineageColumn: LineageColumn;
  lineageScenario: LineageScenario;
  hybridCriterion: HybridCriterion;
  /** Capítulo 16: parámetros PEDIDOS, escenario, predicción registrada y si ya se ejecutó. Cambiar un parámetro invalida el registro. */
  labReq: LabRequestValues;
  labStrategy: Strategy;
  labPushdown: PushdownId;
  labDown: string[];
  labCache: CachePolicy;
  labPredRows: number | null;
  labPredBest: LabVariantId | null;
  labRegistered: boolean;
  labRan: boolean;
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
  set: (patch: Partial<Pick<IvfState, 'stage' | 'source' | 'labSelectivity' | 'labColumns' | 'joinCase' | 'joinStrategy' | 'partitions' | 'freshnessId' | 'cachePolicy' | 'cacheTtl' | 'materialization' | 'costRequest' | 'availDown' | 'availPolicy' | 'availSlow' | 'availFactor' | 'availTimeout' | 'incidentId' | 'incidentPolicy' | 'secRole' | 'secRequest' | 'lineageGroup' | 'lineageColumn' | 'lineageScenario' | 'hybridCriterion' | 'labReq' | 'labStrategy' | 'labPushdown' | 'labDown' | 'labCache' | 'labPredRows' | 'labPredBest' | 'labRegistered' | 'labRan' | 'showSide' | 'sideTab' | 'codeKind' | 'showMetrics' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question'>>) => void;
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
  return runFor(v.strategy, join, v.pushdown, v.shape);
}

export const useIvf = create<IvfState>((set, get) => ({
  chapterId: first.id, variantId: variantsOf(first)[0].id, join: 'left', stage: first.stage ?? 'plan', source: SCENARIO_SOURCES[0],
  labSelectivity: 10, labColumns: 5, joinCase: JOIN_CASE_IDS[0], joinStrategy: 'centralized', partitions: 4,
  freshnessId: FRESHNESS_IDS[0], cachePolicy: 'ttl', cacheTtl: TTL_RANGE.default, materialization: 'completa', costRequest: { ...DEFAULT_COST_REQUEST },
  availDown: [], availPolicy: 'fail', availSlow: '', availFactor: AVAIL_FACTOR.min, availTimeout: 0, incidentId: AVAIL_INCIDENTS[0], incidentPolicy: '',
  secRole: 'analista', secRequest: 'ventas', lineageGroup: 'Bogotá', lineageColumn: 'ventas', lineageScenario: 'base', hybridCriterion: 'bytes',
  labReq: { ...DEFAULT_LAB_REQUEST }, labStrategy: 'federation', labPushdown: 'none', labDown: [], labCache: 'ttl', labPredRows: null, labPredBest: null, labRegistered: false, labRan: false,
  showSide: true, sideTab: 'code', codeKind: 'sql', showMetrics: false, teacher: false, teacherTab: 'questions', fontScale: 1, motion: 'auto', question: null,

  set: (patch) => {
    if (patch === null || typeof patch !== 'object') return;
    const clean: Partial<IvfState> = {};
    // Se leen solo claves propias y conocidas: `__proto__` y similares no se copian al estado.
    const own = <K extends keyof IvfState>(k: K): boolean => Object.hasOwn(patch, k);
    // La pestaña debe existir en el capítulo actual (cada capítulo ofrece las suyas).
    if (own('stage') && stagesOf(chapterById(get().chapterId)).some((v) => v === patch.stage)) clean.stage = patch.stage;
    const int = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : null);
    if (own('labSelectivity')) { const v = int(patch.labSelectivity, 1, 100); if (v !== null) clean.labSelectivity = v; }
    if (own('labColumns')) { const v = int(patch.labColumns, 1, 5); if (v !== null) clean.labColumns = v; }
    if (own('partitions')) { const v = int(patch.partitions, 1, 8); if (v !== null) clean.partitions = v; }
    if (own('joinCase') && JOIN_CASE_IDS.includes(patch.joinCase as string)) clean.joinCase = patch.joinCase;
    if (own('joinStrategy') && JOIN_STRATEGIES.some((s) => s.id === patch.joinStrategy)) clean.joinStrategy = patch.joinStrategy;
    if (own('freshnessId') && FRESHNESS_IDS.includes(patch.freshnessId as string)) clean.freshnessId = patch.freshnessId;
    if (own('cachePolicy') && CACHE_POLICIES.some((p) => p.id === patch.cachePolicy)) clean.cachePolicy = patch.cachePolicy;
    if (own('cacheTtl')) { const v = int(patch.cacheTtl, TTL_RANGE.min, TTL_RANGE.max); if (v !== null) clean.cacheTtl = Math.round(v / TTL_RANGE.step) * TTL_RANGE.step; }
    if (own('materialization') && MATERIALIZATIONS.some((m) => m.id === patch.materialization)) clean.materialization = patch.materialization;
    if (own('costRequest') && patch.costRequest && typeof patch.costRequest === 'object') {
      // Se guarda lo PEDIDO (solo números finitos, acotados para no desbordar); el rango válido lo aplica `sanitizeCosts`.
      const next: CostRequest = { ...get().costRequest };
      for (const f of COST_FIELDS) {
        if (!Object.hasOwn(patch.costRequest, f.key)) continue;
        const v = (patch.costRequest as Record<string, unknown>)[f.key];
        if (typeof v === 'number' && Number.isFinite(v)) next[f.key] = Math.min(1e12, Math.max(-1e12, v));
      }
      clean.costRequest = next;
    }
    if (own('availDown') && Array.isArray(patch.availDown)) clean.availDown = AVAIL_SOURCES.filter((s) => (patch.availDown as unknown[]).includes(s));
    if (own('availPolicy') && (patch.availPolicy === 'fail' || patch.availPolicy === 'partial')) clean.availPolicy = patch.availPolicy;
    if (own('availSlow') && (patch.availSlow === '' || (AVAIL_SOURCES as readonly unknown[]).includes(patch.availSlow))) clean.availSlow = patch.availSlow;
    if (own('availFactor')) { const v = int(patch.availFactor, AVAIL_FACTOR.min, AVAIL_FACTOR.max); if (v !== null) clean.availFactor = v; }
    if (own('availTimeout')) { const v = int(patch.availTimeout, AVAIL_TIMEOUT.min, AVAIL_TIMEOUT.max); if (v !== null) clean.availTimeout = Math.round(v / AVAIL_TIMEOUT.step) * AVAIL_TIMEOUT.step; }
    if (own('incidentId') && AVAIL_INCIDENTS.includes(patch.incidentId as number)) { clean.incidentId = patch.incidentId; clean.incidentPolicy = ''; }
    if (own('incidentPolicy') && typeof patch.incidentPolicy === 'string') {
      const def = availIncidents().find((i) => i.id === (clean.incidentId ?? get().incidentId));
      if (patch.incidentPolicy === '' || def?.policies.some((p) => p === patch.incidentPolicy)) clean.incidentPolicy = patch.incidentPolicy;
    }
    if (own('secRole') && SEC_ROLES.includes(patch.secRole as Role)) clean.secRole = patch.secRole;
    if (own('secRequest') && SEC_REQUEST_IDS.includes(patch.secRequest as string)) clean.secRequest = patch.secRequest;
    if (own('lineageGroup') && LINEAGE_GROUPS.includes(patch.lineageGroup as string)) clean.lineageGroup = patch.lineageGroup;
    if (own('lineageColumn') && LINEAGE_COLUMNS.some((c) => c.id === patch.lineageColumn)) clean.lineageColumn = patch.lineageColumn;
    if (own('lineageScenario') && LINEAGE_SCENARIOS.some((c) => c.id === patch.lineageScenario)) clean.lineageScenario = patch.lineageScenario;
    if (own('hybridCriterion') && HYBRID_CRITERION_IDS.includes(patch.hybridCriterion as string)) clean.hybridCriterion = patch.hybridCriterion;
    // Capítulo 16: los parámetros se guardan como se PIDEN (números finitos acotados); el dominio los sanea al ejecutar.
    let labChanged = false;
    if (own('labReq') && patch.labReq && typeof patch.labReq === 'object') {
      const next: LabRequestValues = { ...get().labReq };
      for (const k of Object.keys(next) as (keyof LabRequestValues)[]) {
        if (!Object.hasOwn(patch.labReq, k)) continue;
        const v = (patch.labReq as Record<string, unknown>)[k];
        if (typeof v === 'number' && Number.isFinite(v)) next[k] = Math.min(1e12, Math.max(-1e12, v));
      }
      clean.labReq = next;
      labChanged = JSON.stringify(next) !== JSON.stringify(get().labReq);
    }
    if (own('labStrategy') && LAB_STRATEGIES.some((s) => s.id === patch.labStrategy)) { clean.labStrategy = patch.labStrategy; labChanged ||= patch.labStrategy !== get().labStrategy; }
    if (own('labPushdown') && LAB_PUSHDOWNS.some((s) => s.id === patch.labPushdown)) { clean.labPushdown = patch.labPushdown; labChanged ||= patch.labPushdown !== get().labPushdown; }
    if (own('labCache') && LAB_CACHES.some((s) => s.id === patch.labCache)) { clean.labCache = patch.labCache; labChanged ||= patch.labCache !== get().labCache; }
    if (own('labDown') && Array.isArray(patch.labDown)) {
      clean.labDown = LAB_SOURCES.filter((s) => (patch.labDown as unknown[]).includes(s));
      labChanged ||= JSON.stringify(clean.labDown) !== JSON.stringify(get().labDown);
    }
    if (own('labPredRows')) {
      const v = patch.labPredRows;
      clean.labPredRows = typeof v === 'number' && Number.isFinite(v) ? Math.min(1e9, Math.max(0, Math.round(v))) : null;
    }
    if (own('labPredBest')) clean.labPredBest = Object.hasOwn(LAB_VARIANT_LABEL, patch.labPredBest as string) ? (patch.labPredBest as LabVariantId) : null;
    if (own('labRegistered')) clean.labRegistered = patch.labRegistered === true;
    if (own('labRan')) clean.labRan = patch.labRan === true;
    if (labChanged && !(own('labRegistered') && patch.labRegistered === true)) { clean.labRegistered = false; clean.labRan = false; }
    if (own('labRegistered') || own('labRan') || own('labPredRows') || own('labPredBest') || labChanged) {
      const rows = clean.labPredRows !== undefined ? clean.labPredRows : get().labPredRows;
      const best = clean.labPredBest !== undefined ? clean.labPredBest : get().labPredBest;
      if (rows === null || best === null) { clean.labRegistered = false; clean.labRan = false; }
      const reg = clean.labRegistered ?? get().labRegistered;
      if ((clean.labRan ?? get().labRan) && !reg) clean.labRan = false;
      // Una predicción ya registrada no se edita: hay que reiniciar (labRegistered: false) antes de cambiarla.
      if (get().labRegistered && reg && (own('labPredRows') || own('labPredBest')) && !(own('labRegistered') && patch.labRegistered === false)) { delete clean.labPredRows; delete clean.labPredBest; }
    }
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
    set({ chapterId: id, variantId: variant.id, stage: chapter.stage ?? 'plan', codeKind: chapter.codeKind ?? 'sql', question: null });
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
