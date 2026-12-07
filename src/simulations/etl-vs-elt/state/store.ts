import { create } from 'zustand';
import { createModeSession } from '../../../shared/modes/modes';
import { createStepPlayback } from '../../../shared/playback/stepPlayback';
import { chapterById, variantOf, type Chapter, type LensId } from '../content/chapters';
import { COST_DEFAULTS, sanitizeCost, type CostParams } from '../domain/cost';
import { compare } from '../domain/engine';
import { EXTRACTION_STEPS, type ExtractStrategy } from '../domain/extraction';
import type { JoinType } from '../domain/joins';
import type { LineageSelection } from '../domain/lineage';
import { checkScenario, generateScenario, INCIDENT_IDS, LAB_DEFAULTS, MAX_TEXT, sanitizeLab, sanitizeOptions, withIncidents, type LabParams } from '../domain/scenario';
import type { RowStatus, TableId } from '../domain/tables';
import { CANONICAL, type CanonicalField, type Comparison, type Correction, type Decision, type DecisionAction, type OpKind, type Options, type Scenario, type Strategy } from '../domain/types';
import { sanitizeMotion, type MotionPref } from '../../../shared/ui/motion';

export const MODULE_ID = 'etl-vs-elt';
export const SPEEDS = [0.5, 1, 2] as const;

export type SideTab = 'code' | 'explain' | 'history';
export type TeacherTab = 'scenario' | 'incidents' | 'questions' | 'notes';
export interface Selection { rid: string; field: string | null }
/** Acción del docente sobre el escenario: deja constancia para la auditoría. */
export interface AuditEntry { n: number; action: string; detail: string }

export interface EtlState {
  chapterId: number;
  variantId: string | null;
  /** Escenario efectivo (capítulo + variante + opciones del laboratorio + incidentes + correcciones) y su traza. */
  scenario: Scenario;
  comparison: Comparison;
  /** Defectos de la última configuración rechazada; vacío si la vigente es válida. */
  errors: readonly string[];
  lab: LabParams;
  /** Opciones cambiadas por el docente en modo Laboratorio sobre las del capítulo. */
  overrides: Partial<Options>;
  incidents: readonly string[];
  corrections: readonly Correction[];
  decisions: readonly Decision[];
  audit: readonly AuditEntry[];
  hypothesis: string;

  lens: LensId;
  /** Tubería que muestran las vistas de una sola tubería. */
  focus: Strategy;
  selected: Selection | null;
  table: TableId;
  filter: RowStatus | 'all';
  page: number;
  joinType: JoinType;
  joinKey: string | null;
  lineage: LineageSelection;
  cost: CostParams;

  showSide: boolean;
  sideTab: SideTab;
  showMetrics: boolean;
  teacher: boolean;
  teacherTab: TeacherTab;
  fontScale: number;
  /** Preferencia de movimiento del docente (auto = sistema); el valor efectivo lo calcula useReducedMotion. */
  motion: MotionPref;
  question: { id: string; revealed: boolean } | null;

  set: (patch: Partial<Pick<EtlState, 'lens' | 'focus' | 'selected' | 'table' | 'filter' | 'page' | 'joinType' | 'joinKey' | 'lineage' | 'showSide' | 'sideTab' | 'showMetrics' | 'teacher' | 'teacherTab' | 'fontScale' | 'motion' | 'question'>>) => void;
  setChapter: (id: number) => void;
  setVariant: (id: string) => void;
  setOption: (patch: Partial<Options>) => void;
  setLab: (patch: Partial<LabParams>) => void;
  setCost: (patch: Partial<CostParams>) => void;
  setHypothesis: (text: string) => void;
  toggleIncident: (id: string) => void;
  correct: (rid: string, field: string, value: string, note: string) => boolean;
  decide: (rid: string, action: DecisionAction, note: string) => void;
  resetScenario: () => void;
}

/** Reproducción por pasos: la posición lógica es el número de pasos globales aplicados. */
export const playback = createStepPlayback({ steps: 0, intervalMs: 1700, capabilities: { speeds: SPEEDS }, unit: { singular: 'paso', plural: 'pasos' } });
export const modes = createModeSession(MODULE_ID);

type Config = Pick<EtlState, 'chapterId' | 'variantId' | 'lab' | 'overrides' | 'incidents' | 'corrections' | 'decisions'>;

/** Escenario efectivo de una configuración. Función pura: la misma configuración da el mismo escenario. */
export function scenarioOf(c: Config): Scenario {
  const chapter = chapterById(c.chapterId);
  const variant = variantOf(chapter, c.variantId);
  const base = chapter.lab ? generateScenario(c.lab) : chapter.scenario();
  const options = sanitizeOptions({ ...base.options, ...variant?.options, ...c.overrides });
  const scenario = withIncidents({ ...base, options }, [...(variant?.incidents ?? []), ...c.incidents]);
  const known = new Set(scenario.batches.flatMap((b) => b.records.map((r) => r.rid)));
  return { ...scenario, corrections: c.corrections.filter((x) => known.has(x.rid)), decisions: c.decisions.filter((x) => known.has(x.rid)) };
}

export const stepsOf = (chapter: Chapter, comparison: Comparison): number => (chapter.script === 'extraction' ? EXTRACTION_STEPS : comparison.positions.length - 1);

/** Paso en el que empieza una operación (su índice): la reproducción se sitúa justo antes de ejecutarla. */
export function stepOfKind(comparison: Comparison, kind: OpKind, last = false): number {
  const ops = comparison.etl.ops;
  const at = last ? ops.map((o) => o.kind).lastIndexOf(kind) : ops.findIndex((o) => o.kind === kind);
  return at < 0 ? 0 : at;
}
const startOf = (chapter: Chapter, comparison: Comparison): number =>
  (chapter.script ? 0 : chapter.start === 'end' ? comparison.positions.length - 1 : chapter.start ? stepOfKind(comparison, chapter.start) : 0);

/** Tramo de pasos que estudia el capítulo, para destacarlo en la línea de progreso. */
export function segmentOf(chapter: Chapter, comparison: Comparison): readonly [number, number] | undefined {
  if (!chapter.focus || chapter.script) return undefined;
  return [stepOfKind(comparison, chapter.focus[0]), stepOfKind(comparison, chapter.focus[1], true) + 1];
}

const initial: Config = { chapterId: 1, variantId: null, lab: LAB_DEFAULTS, overrides: {}, incidents: [], corrections: [], decisions: [] };
const DEFAULT_LINEAGE: LineageSelection = { type: 'indicator', id: 'total' };
const firstScenario = scenarioOf(initial);

const hasRecord = (scenario: Scenario, rid: string): boolean => scenario.batches.some((b) => b.records.some((r) => r.rid === rid));
/** Regla por la que un registro quedó apartado al final de la ejecución (igual en ETL y en ELT). */
const issueOf = (c: Comparison, rid: string): string | null => c.etl.states[c.etl.states.length - 1].records.find((r) => r.rid === rid)?.issue?.ruleId ?? null;

export const useEtl = create<EtlState>((set, get) => {
  /** Recalcula escenario y traza. Una configuración inválida se rechaza y se conserva la vigente. */
  const rebuild = (patch: Partial<Config>, audit?: { action: string; detail: string }, seek?: 'start' | 'keep'): boolean => {
    const s = get();
    const config: Config = { chapterId: s.chapterId, variantId: s.variantId, lab: s.lab, overrides: s.overrides, incidents: s.incidents, corrections: s.corrections, decisions: s.decisions, ...patch };
    const scenario = scenarioOf(config);
    const errors = checkScenario(scenario);
    if (errors.length) { set({ errors }); return false; }
    const comparison = compare(scenario);
    const chapter = chapterById(config.chapterId);
    set({
      // Correcciones y decisiones de registros que ya no existen se descartan: no deben reaparecer solas más tarde.
      ...config, corrections: [...scenario.corrections], decisions: [...scenario.decisions], scenario, comparison, errors: [],
      // La bitácora conserva las últimas 200 entradas; la numeración sigue siendo la real.
      audit: audit ? [...s.audit, { n: (s.audit[s.audit.length - 1]?.n ?? 0) + 1, ...audit }].slice(-200) : s.audit,
      selected: s.selected && scenario.batches.some((b) => b.records.some((r) => r.rid === s.selected?.rid)) ? s.selected : null,
    });
    // Política ante un cambio de escenario: la traza se reconstruye entera y la posición se conserva, acotada al nuevo final.
    playback.setSteps(stepsOf(chapter, comparison));
    if (seek === 'start') playback.seek(startOf(chapter, comparison));
    return true;
  };

  /** La vista JOIN arranca con el tipo que usa el pipeline, para que su texto y su tabla no se contradigan. */
  const syncJoin = () => set({ joinType: get().scenario.options.joinMode === 'left' ? 'left' : 'inner', joinKey: null });

  return {
    ...initial, scenario: firstScenario, comparison: compare(firstScenario), errors: [], audit: [], hypothesis: '',
    lens: chapterById(1).lens, focus: 'etl', selected: null, table: 'work', filter: 'all', page: 0, joinType: 'inner', joinKey: null,
    lineage: DEFAULT_LINEAGE, cost: COST_DEFAULTS,
    showSide: true, sideTab: 'code', showMetrics: false, teacher: false, teacherTab: 'questions', fontScale: 1, motion: 'auto', question: null,

    set: (patch) => set('motion' in patch ? { ...patch, motion: sanitizeMotion(patch.motion) } : patch),
    setChapter: (id) => {
      const chapter = chapterById(id);
      set({ lens: chapter.lens, selected: null, question: null, page: 0, filter: 'all', joinKey: null, lineage: DEFAULT_LINEAGE, audit: [], hypothesis: '', table: 'work' });
      set({ cost: sanitizeCost({ ...COST_DEFAULTS, ...chapter.variants?.[0].cost }) });
      rebuild({ chapterId: chapter.id, variantId: chapter.variants?.[0].id ?? null, overrides: {}, incidents: [], corrections: [], decisions: [] }, undefined, 'start');
      syncJoin();
    },
    setVariant: (id) => {
      const chapter = chapterById(get().chapterId);
      if (!chapter.variants?.some((v) => v.id === id)) return;
      set({ question: null, cost: sanitizeCost({ ...COST_DEFAULTS, ...chapter.variants.find((v) => v.id === id)?.cost }) });
      rebuild({ variantId: id, overrides: {}, corrections: [], decisions: [] }, undefined, 'start');
      syncJoin();
    },
    setOption: (patch) => {
      const clean = sanitizeOptions({ ...get().scenario.options, ...patch });
      const overrides = { ...get().overrides, ...Object.fromEntries(Object.keys(patch).filter((k) => k in clean).map((k) => [k, clean[k as keyof Options]])) } as Partial<Options>;
      if ('joinMode' in patch) queueMicrotask(syncJoin);
      rebuild({ overrides }, { action: 'Opción del pipeline', detail: Object.entries(patch).map(([k, v]) => `${k} = ${typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v)}`).join(', ') });
    },
    setLab: (patch) => {
      const lab = sanitizeLab({ ...get().lab, ...patch });
      rebuild({ lab, corrections: [], decisions: [] }, { action: 'Parámetros del laboratorio', detail: `${lab.records} registros, semilla ${lab.seed}` });
    },
    setCost: (patch) => set({ cost: sanitizeCost({ ...get().cost, ...patch }) }),
    setHypothesis: (text) => set({ hypothesis: String(text ?? '').slice(0, 240) }),
    toggleIncident: (id) => {
      if (!(INCIDENT_IDS as readonly string[]).includes(id)) return;
      const on = get().incidents.includes(id);
      rebuild({ incidents: on ? get().incidents.filter((x) => x !== id) : [...get().incidents, id] }, { action: on ? 'Incidente retirado' : 'Incidente inyectado', detail: id });
    },
    correct: (rid, field, value, note) => {
      // Lo que escribe el docente es un dato: se acota y se guarda como texto, nunca se evalúa.
      const text = String(value ?? '').trim().slice(0, MAX_TEXT);
      if (!text || !(CANONICAL as readonly string[]).includes(field) || !hasRecord(get().scenario, rid)) return false;
      note = String(note ?? '');
      const corrections = [...get().corrections.filter((c) => !(c.rid === rid && c.field === field)), { rid, field: field as CanonicalField, value: text, note: note.trim().slice(0, 120) }];
      return rebuild({ corrections }, { action: 'Corrección manual', detail: `${rid}.${field} = «${text}»${note.trim() ? ` (${note.trim().slice(0, 120)})` : ''}` });
    },
    decide: (rid, action, note) => {
      note = String(note ?? '');
      // Solo decisiones conocidas sobre registros existentes. La excepción documentada solo aplica a la integridad
      // referencial: es la única regla cuyo incumplimiento se puede publicar sin falsear el dato.
      if (!(['keep', 'exclude', 'exception'] as const).includes(action) || !hasRecord(get().scenario, rid)) return;
      if (action === 'exception' && issueOf(get().comparison, rid) !== 'FK_CUSTOMER') return;
      const decisions = [...get().decisions.filter((d) => d.rid !== rid), { rid, action, note: note.trim().slice(0, 120) }];
      const label = action === 'keep' ? 'Mantener en cuarentena' : action === 'exclude' ? 'Excluir de la publicación' : 'Excepción documentada';
      rebuild({ decisions }, { action: label, detail: `${rid}${note.trim() ? ` (${note.trim().slice(0, 120)})` : ''}` });
    },
    resetScenario: () => { set({ audit: [], hypothesis: '' }); rebuild({ overrides: {}, incidents: [], corrections: [], decisions: [], lab: LAB_DEFAULTS }, undefined, 'start'); },
  };
});

playback.setSteps(stepsOf(chapterById(1), useEtl.getState().comparison));

/** Estrategia de extracción que estudia la variante del capítulo 3. */
export const extractStrategyOf = (variantId: string | null): ExtractStrategy => (variantId === 'incremental' || variantId === 'cdc' ? variantId : 'full');

// Acceso para las pruebas E2E, solo en desarrollo: la compilación de producción no lo incluye.
if (typeof window !== 'undefined' && (import.meta.env.DEV || import.meta.env.VITE_DVL_BENCH === '1')) {
  (window as unknown as { __dvl_etl: unknown }).__dvl_etl = { store: useEtl, playback, modes };
}
