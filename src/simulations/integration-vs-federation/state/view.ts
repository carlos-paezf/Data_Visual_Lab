import { useMemo, useSyncExternalStore } from 'react';
import { answersLocked } from '../../../shared/modes/modes';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { chapterById, variantOf, type Chapter, type ChapterVariant, type JoinChoice } from '../content/chapters';
import { LOCATION_LABEL, OP_STATE, shortName, type OpState } from '../content/format';
import { totalsOf, type Totals } from '../domain/summary';
import type { Location, PlanNode, RunMetrics, RunResult, Strategy, TraceStep } from '../domain/types';
import { CATALOG, runFor } from './scenario';
import { modes, playback, useIvf } from './store';

/** Modo docente del módulo y candado de evaluación. */
export function useMode() {
  const state = useSyncExternalStore(modes.subscribe, modes.getState, modes.getState);
  return { ...state, locked: answersLocked(state) };
}

/** Zona del diagrama (columna): en la fuente, en la red o en el motor que combina (federado o DWH). */
export type Zone = 'source' | 'network' | 'engine';
export const zoneOf = (location: Location): Zone => (location === 'source' ? 'source' : location === 'network' ? 'network' : 'engine');

export interface OpView {
  /** Posición del operador en la traza (base 0). */
  index: number;
  step: TraceStep;
  state: OpState;
  zone: Zone;
  /** Fuente de la que cuelga el operador, o `common` si combina varias ramas. */
  branch: string;
  name: string;
  /** Es entrada del operador activo. */
  isInput: boolean;
}

export interface DiagramRow { id: string; label: string; sub: string; zones: Record<Zone, OpView[]> }
export interface DiagramGroup { id: 'load' | 'query' | 'all'; title: string; rows: DiagramRow[] }

export interface ResultRow { label: string; transacciones: number; ventas: number }
export interface ResultView { rows: ResultRow[]; totals: Totals }

export interface Observed { rowsRead: number; rowsTransferred: number; bytesTransferred: number; loadBytes: number; queryBytes: number; operators: number; sourcesRead: number }

/**
 * Lo que se ve en un instante. Es función pura de (traza, posición): el motor ya calculó todo, la vista solo decide
 * cuánto de la traza se muestra. Saltar a la posición n equivale a reproducir hasta n.
 */
export interface IvfView {
  chapter: Chapter;
  variant: ChapterVariant;
  join: JoinChoice;
  strategy: Strategy;
  run: RunResult;
  position: number;
  steps: number;
  ops: readonly OpView[];
  /** Operador activo (el último completado), o null antes del primero. */
  active: OpView | null;
  groups: readonly DiagramGroup[];
  /** Resultado final: solo cuando el operador raíz ya se completó. */
  result: ResultView | null;
  /** Observado hasta la posición (suma de la traza); al final coincide con `run.metrics.observed`. */
  observed: Observed;
  /** Estimado por el modelo para el plan completo (no depende de la posición). */
  estimated: RunMetrics['estimated'];
}

const sourceName = (id: string): string => CATALOG.sources.find((s) => s.id === id)?.name ?? id;
const sourceEngine = (id: string): string => CATALOG.sources.find((s) => s.id === id)?.engine ?? '';

/** Fuente de la que cuelga cada nodo (ramas con una sola fuente de origen). En la fase de consulta de una integración todo es común. */
export function branchesOf(run: RunResult): Map<string, string> {
  const nodes = new Map(run.plan.nodes.map((n) => [n.id, n]));
  const roots = new Map<string, Set<string>>();
  const rootsOf = (n: PlanNode): Set<string> => {
    let r = roots.get(n.id);
    if (r) return r;
    r = n.op === 'scan' && n.location === 'source' ? new Set([String(n.params.source)]) : new Set(n.inputs.flatMap((i) => [...rootsOf(nodes.get(i)!)]));
    roots.set(n.id, r);
    return r;
  };
  return new Map(run.plan.nodes.map((n) => {
    const r = rootsOf(n);
    return [n.id, run.plan.strategy === 'integration' && n.phase === 'query' ? 'common' : r.size === 1 ? [...r][0] : 'common'];
  }));
}

function stateOf(step: TraceStep, index: number, position: number, steps: number): OpState {
  if (index >= position) return 'pending';
  if (step.status === 'failed') return 'failed';
  if (step.status === 'skipped') return 'skipped';
  return index === position - 1 && position < steps ? 'current' : 'done';
}

function groupsOf(run: RunResult, ops: readonly OpView[]): DiagramGroup[] {
  const integration = run.plan.strategy === 'integration';
  const engine = integration ? 'DWH' : 'Motor federado';
  const make = (list: readonly OpView[], commonSub: string): DiagramRow[] => {
    const order = [...new Set(list.map((o) => o.branch).filter((b) => b !== 'common'))];
    const ids = list.some((o) => o.branch === 'common') ? [...order, 'common'] : order;
    return ids.map((id) => ({
      id, label: id === 'common' ? engine : sourceName(id), sub: id === 'common' ? commonSub : sourceEngine(id),
      zones: { source: list.filter((o) => o.branch === id && o.zone === 'source'), network: list.filter((o) => o.branch === id && o.zone === 'network'), engine: list.filter((o) => o.branch === id && o.zone === 'engine') },
    }));
  };
  if (!integration) return [{ id: 'all', title: 'Consulta federada', rows: make(ops, 'combina las ramas') }];
  const load = ops.filter((o) => o.step.node.phase === 'load');
  const query = ops.filter((o) => o.step.node.phase === 'query');
  return [
    { id: 'load', title: 'Fase de carga (al sincronizar)', rows: make(load, 'unifica y materializa') },
    { id: 'query', title: 'Fase de consulta (sobre la copia)', rows: make(query, 'consulta la copia') },
  ].filter((g) => g.rows.length > 0) as DiagramGroup[];
}

/** Métricas observadas en un prefijo de la traza. Al final coinciden con las del motor (lo comprueban las pruebas). */
export function observedAt(run: RunResult, position: number): Observed {
  const done = run.steps.slice(0, Math.max(0, Math.min(run.steps.length, position))).filter((s) => s.status === 'ok');
  const sources = new Set<string>();
  const o: Observed = { rowsRead: 0, rowsTransferred: 0, bytesTransferred: 0, loadBytes: 0, queryBytes: 0, operators: done.length, sourcesRead: 0 };
  for (const s of done) {
    if (s.node.op === 'scan' && s.node.location === 'source') { o.rowsRead += s.output.rows.length; sources.add(String(s.node.params.source)); }
    if (s.node.op === 'transfer') {
      o.rowsTransferred += s.input[0]?.rows.length ?? 0;
      if (s.node.phase === 'load') o.loadBytes += s.bytes; else o.queryBytes += s.bytes;
    }
  }
  o.bytesTransferred = o.loadBytes + o.queryBytes;
  o.sourcesRead = sources.size;
  return o;
}

/** Resultado por grupo (etiqueta, transacciones, ventas) y totales, a partir de la relación final del motor. */
export function resultOf(run: RunResult): ResultView {
  const label = run.result.columns[0]?.name ?? '';
  return {
    rows: run.result.rows.map((r) => ({ label: String(r[label] ?? ''), transacciones: Number(r.transacciones ?? 0), ventas: Number(r.ventas ?? 0) })),
    totals: totalsOf(run.result),
  };
}

export function viewAt(chapter: Chapter, variantId: string | null, join: JoinChoice, position: number): IvfView {
  const variant = variantOf(chapter, variantId);
  const run = runFor(variant.strategy, join, variant.pushdown, variant.shape);
  const steps = run.steps.length;
  const at = Number.isFinite(position) ? Math.max(0, Math.min(steps, Math.round(position))) : 0;
  const branches = branchesOf(run);
  const activeNode = at > 0 ? run.steps[at - 1].node : null;
  const ops: OpView[] = run.steps.map((step, index) => ({
    index, step, state: stateOf(step, index, at, steps), zone: zoneOf(step.node.location), branch: branches.get(step.node.id) ?? 'common',
    name: shortName(step.node), isInput: !!activeNode && activeNode.inputs.includes(step.node.id),
  }));
  const rootIndex = run.steps.findIndex((s) => s.node.id === run.plan.root);
  return {
    chapter, variant, join, strategy: run.plan.strategy, run, position: at, steps, ops,
    active: at > 0 ? ops[at - 1] : null, groups: groupsOf(run, ops),
    result: rootIndex >= 0 && at > rootIndex && run.status !== 'failed' ? resultOf(run) : null,
    observed: observedAt(run, at), estimated: run.metrics.estimated,
  };
}

export function useView(): IvfView {
  const chapterId = useIvf((s) => s.chapterId);
  const variantId = useIvf((s) => s.variantId);
  const join = useIvf((s) => s.join);
  const snapshot = usePlaybackSnapshot(playback);
  return useMemo(() => viewAt(chapterById(chapterId), variantId, join, snapshot.position), [chapterId, variantId, join, snapshot.position]);
}

/** Descripción de una línea del instante actual (anuncio, progreso): solo datos de la traza, sin texto pedagógico. */
export function describe(view: IvfView): string {
  const a = view.active;
  if (!a) return 'Plan sin ejecutar: avance para completar el primer operador.';
  const n = a.step.node;
  const done = OP_STATE[a.state].label;
  return `Operador ${a.index + 1} de ${view.steps}: ${n.label}. ${LOCATION_LABEL[n.location]}${n.pushed ? ', delegado a la fuente' : ''}. ${done}. ${a.step.note}`;
}
