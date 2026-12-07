import { useMemo, useSyncExternalStore } from 'react';
import { answersLocked } from '../../../shared/modes/modes';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { chapterById, programOf, variantOf, type Chapter, type ComparisonUnitId, type Granularity, type ProgramKind } from '../content/chapters';
import { causeBand, governanceBand, remediationBand, type CauseFacts, type GovernanceFacts, type RemediationFacts } from '../content/programs2';
import { integrityBand, profileBand, type IntegrityFacts, type ProfileFacts, type ProgramBand, type ProgramHistoryEntry } from '../content/programs';
import { shortText, stepFacts, type StepFacts } from '../content/explain';
import { generatorBand, GENERATOR_STEPS, mlBand, experimentOf, type GeneratorFacts, type MlFacts } from '../content/programs3';
import { checkpoints } from '../domain/evaluate';
import type { GeneratorParams } from '../domain/generator';
import type { ExperimentConfig } from '../domain/ml';
import { dimensionScores, indicators, summary, type DimensionScore, type Indicator, type Summary } from '../domain/metrics';
import type { CellResult, Evaluation, ValidationState } from '../domain/types';
import { modes, PAGE_SIZE, playback, useDq, type MatrixFilter } from './store';

/** Modo docente del módulo y candado de evaluación. */
export function useMode() {
  const state = useSyncExternalStore(modes.subscribe, modes.getState, modes.getState);
  return { ...state, locked: answersLocked(state) };
}

/**
 * Lo que se ve en un instante. Es función pura de (evaluación, granularidad, posición): `n` celdas evaluadas, las
 * métricas y el resumen se recalculan con `n`, y el paso describe lo ocurrido entre el punto de parada anterior y este.
 */
export interface DqView {
  chapter: Chapter;
  variantId: string | null;
  evaluation: Evaluation;
  granularity: Granularity;
  position: number;
  steps: number;
  /** Celdas evaluadas en esta posición y en la anterior: la celda `c` es «recién evaluada» si `prev ≤ c.at < n`. */
  n: number;
  prev: number;
  indicators: readonly Indicator[];
  previous: readonly Indicator[];
  summary: Summary;
  dimensions: readonly DimensionScore[];
  step: StepFacts | null;
  /** Programa del capítulo y unidad del reloj («Regla», «Celda», «Columna», «Operación»). */
  program: ProgramKind;
  unit: string;
  /** Banda de los programas de perfilamiento e integridad (en reglas es `null`: la banda sale de `step`). */
  band: ProgramBand | null;
  history: readonly ProgramHistoryEntry[] | null;
  profile: ProfileFacts | null;
  integrity: IntegrityFacts | null;
  cause: CauseFacts | null;
  remediation: RemediationFacts | null;
  governance: GovernanceFacts | null;
  ml: MlFacts | null;
  generator: GeneratorFacts | null;
}

/** Configuración del Laboratorio (capítulos 14 y 16): lo que pidió quien usa el simulador, antes de sanearse. */
export interface LabInput { ml?: Partial<ExperimentConfig>; generator?: Partial<GeneratorParams>; unit?: ComparisonUnitId }

export function viewAt(evaluation: Evaluation, chapter: Chapter, variantId: string | null, position: number, lab?: LabInput): DqView {
  if (chapter.program !== 'rules') return programView(evaluation, chapter, variantId, position, lab);
  const { granularity } = programOf(chapter, variantId);
  const cps = checkpoints(evaluation, granularity);
  const steps = cps.length - 1;
  const at = Math.max(0, Math.min(steps, Math.round(position)));
  const n = cps[at];
  const prev = cps[Math.max(0, at - 1)];
  const now = indicators(evaluation, n);
  const before = indicators(evaluation, prev);
  const sum = summary(evaluation, n);
  const step = stepFacts({ ev: evaluation, granularity, position: at, steps, n, prev, before, after: now, incidentsBefore: summary(evaluation, prev).incidents, incidentsAfter: sum.incidents });
  return {
    chapter, variantId, evaluation, granularity, position: at, steps, n, prev, indicators: now, previous: before, summary: sum, dimensions: dimensionScores(evaluation, n), step,
    program: 'rules', unit: granularity === 'rule' ? 'Regla' : 'Celda', band: null, history: null, profile: null, integrity: null, cause: null, remediation: null, governance: null, ml: null, generator: null,
  };
}

const NONE = { profile: null, integrity: null, cause: null, remediation: null, governance: null, ml: null, generator: null } as const;

/** Programas sin matriz (perfilamiento, integridad): los indicadores de reglas se muestran completos solo donde se usan. */
function programView(evaluation: Evaluation, chapter: Chapter, variantId: string | null, position: number, lab?: LabInput): DqView {
  const variant = variantOf(chapter, variantId);
  const all = evaluation.cells.length;
  const base = { chapter, variantId, evaluation, granularity: 'rule' as Granularity, n: all, prev: all, indicators: indicators(evaluation, all), previous: indicators(evaluation, all), summary: summary(evaluation, all), dimensions: dimensionScores(evaluation, all), step: null };
  if (chapter.program === 'profile') {
    const r = profileBand(variant, position);
    const steps = r.facts.table.columns.length;
    return { ...base, position: Math.max(0, Math.min(steps, Math.round(position))), steps, program: 'profile', unit: 'Columna', band: r.band, history: r.history, ...NONE, profile: r.facts };
  }
  if (chapter.program === 'ml') {
    const r = mlBand(variant, experimentOf(lab?.ml ?? variant?.ml ?? {}), position);
    return { ...base, position: r.facts.shown, steps: r.facts.pipelines.length, program: 'ml', unit: 'Tubería', band: r.band, history: r.history, ...NONE, ml: r.facts };
  }
  if (chapter.program === 'generator') {
    const unit = lab?.unit ?? variant?.unit ?? 'pair';
    const r = generatorBand(variant, lab?.generator ?? variant?.generator ?? {}, unit, position);
    const ev = r.facts.run.evaluation;
    const cells = ev.cells.length;
    return { ...base, evaluation: ev, n: cells, prev: cells, indicators: indicators(ev, cells), previous: indicators(ev, cells), summary: summary(ev, cells), dimensions: dimensionScores(ev, cells), position: r.facts.stage, steps: GENERATOR_STEPS, program: 'generator', unit: 'Etapa', band: r.band, history: r.history, ...NONE, generator: r.facts };
  }
  if (chapter.program === 'cause') {
    const r = causeBand(variant, evaluation, position);
    const steps = r.facts.mode === 'incidents' ? evaluation.incidents.length : r.facts.propagation.steps.length;
    return { ...base, position: Math.max(0, Math.min(steps, Math.round(position))), steps, program: 'cause', unit: r.band?.unit ?? (r.facts.mode === 'incidents' ? 'Incidencia' : 'Eslabón'), band: r.band, history: r.history, ...NONE, cause: r.facts };
  }
  if (chapter.program === 'remediation') {
    const r = remediationBand(variant, position);
    return { ...base, position: r.facts.states.indexOf(r.facts.state), steps: r.facts.states.length - 1, program: 'remediation', unit: 'Acción', band: r.band, history: r.history, ...NONE, remediation: r.facts };
  }
  if (chapter.program === 'governance') {
    const r = governanceBand(variant, position);
    return { ...base, position: Math.max(0, Math.min(10, Math.round(position))), steps: 10, program: 'governance', unit: 'Etapa', band: r.band, history: r.history, ...NONE, governance: r.facts };
  }
  const r = integrityBand(variant, position);
  return { ...base, position: r.facts.state.step, steps: r.facts.states.length - 1, program: 'integrity', unit: 'Operación', band: r.band, history: r.history, ...NONE, integrity: r.facts };
}

export function useView(): DqView {
  const evaluation = useDq((s) => s.evaluation);
  const chapterId = useDq((s) => s.chapterId);
  const variantId = useDq((s) => s.variantId);
  const mlRequested = useDq((s) => s.mlRequested);
  const genRequested = useDq((s) => s.genRequested);
  const genUnit = useDq((s) => s.genUnit);
  const snapshot = usePlaybackSnapshot(playback);
  return useMemo(() => viewAt(evaluation, chapterById(chapterId), variantId, snapshot.position, { ml: mlRequested, generator: genRequested, unit: genUnit }), [evaluation, chapterId, variantId, snapshot.position, mlRequested, genRequested, genUnit]);
}

/* ── Matriz: estado visible de una celda, filtro, columnas y paginación ── */

/** Estado de una celda a la posición `n`: lo que el motor todavía no ha recorrido es NOT_EVALUATED. */
export const stateAt = (cell: CellResult, n: number): ValidationState => (cell.at < n ? cell.state : 'NOT_EVALUATED');

/** Celda del registro `i` en la regla `r` (el orden de evaluación es regla a regla). */
export const cellAt = (ev: Evaluation, r: number, i: number): CellResult => ev.cells[r * ev.records.length + i];

/** Registros que cumplen el filtro con las primeras `n` celdas evaluadas. */
export function filterRecords(ev: Evaluation, n: number, filter: MatrixFilter): string[] {
  if (filter === 'all') return [...ev.records];
  const want: ValidationState = filter === 'incidents' ? 'FAIL' : filter;
  const hit = new Set<string>();
  for (const c of ev.cells) if (c.at < n && c.state === want) hit.add(c.recordId);
  return ev.records.filter((r) => hit.has(r));
}

/** Columnas de la matriz: en el orden de evaluación o agrupadas por dimensión (con el tramo de cada grupo). */
export function matrixColumns(ev: Evaluation, grouped: boolean): { index: number; id: string; dimension: Evaluation['rules'][number]['dimension'] }[] {
  const cols = ev.rules.map((r, index) => ({ index, id: r.id, dimension: r.dimension }));
  if (!grouped) return cols;
  const order = [...new Set(cols.map((c) => c.dimension))];
  return [...cols].sort((a, b) => order.indexOf(a.dimension) - order.indexOf(b.dimension) || a.index - b.index);
}

export interface PageInfo { page: number; pages: number; from: number; to: number; total: number; truncated: boolean }

/** Paginación del volumen lógico: `from`/`to` son posiciones (base 0, `to` exclusivo) del tramo que se dibuja. */
export function paginate(total: number, page: number, size = PAGE_SIZE): PageInfo {
  const pages = Math.max(1, Math.ceil(total / size));
  const p = Math.max(0, Math.min(pages - 1, Math.floor(Number.isFinite(page) ? page : 0)));
  const from = p * size;
  return { page: p, pages, from, to: Math.min(total, from + size), total, truncated: total > size };
}

/** Descripción de una línea del paso actual (progreso, anuncio): sin resultados con el candado. */
export const describe = (view: DqView, locked: boolean): string => (view.band ? (locked ? view.band.short : view.band.full) : shortText(view.step, locked));
