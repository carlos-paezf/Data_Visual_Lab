import { useMemo, useSyncExternalStore } from 'react';
import { answersLocked } from '../../../shared/modes/modes';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { chapterById, NODE_IDS, SUBPROCESSES, variantOf, variantsOf, type Chapter, type ChapterVariant, type NodeId, type Subprocess } from '../content/chapters';
import { describeOp, narrate, type Narrative } from '../content/narrative';
import { NOT_AVAILABLE } from '../content/format';
import { stateAt } from '../domain/pipeline';
import type { Metric, Operation, RunView } from '../domain/types';
import { RECORDS, runVariant, type MedRun } from './scenario';
import { modes, playback, useMed } from './store';

/**
 * Rótulo neutro de una variante bajo el candado (R4-04): el nombre de la variante («reentrega sin idempotencia», «renombrar la
 * columna») puede ser la respuesta de una pregunta. Coincide con el del selector de la cabecera («Variante A»).
 */
export function variantTag(chapter: Chapter, variantId: string): string {
  const i = Math.max(0, variantsOf(chapter).findIndex((v) => v.id === variantId));
  return `Variante ${String.fromCharCode(65 + i)}`;
}

/** Modo docente del módulo y candado de evaluación. */
export function useMode() {
  const state = useSyncExternalStore(modes.subscribe, modes.getState, modes.getState);
  return { ...state, locked: answersLocked(state) };
}

export type FichaStatus = 'waiting' | 'bronze' | 'accepted' | 'rejected' | 'duplicate' | 'held' | 'gold' | 'published';

export interface Ficha {
  readonly recordId: string;
  readonly txn: string;
  readonly sourceId: string;
  readonly status: FichaStatus;
  readonly node: NodeId;
  /** Columna de Silver: aceptadas a la izquierda, cuarentena y retenidas a la derecha. */
  readonly column: 'main' | 'quarantine';
  readonly slot: number;
  /** Ranura del registro en Bronze (el registro se conserva allí aunque avance). */
  readonly bronzeSlot: number | null;
  /** Motivo del bloqueo, tal como lo registró la operación (evidencia del motor). */
  readonly reason: string | null;
  readonly ruleId: string | null;
  readonly active: boolean;
}

export type ConnectorState = 'idle' | 'active' | 'passed' | 'blocked';

export interface MetricsView {
  readonly received: Metric;
  readonly persisted: Metric;
  readonly accepted: Metric;
  readonly rejected: Metric;
  readonly duplicates: Metric;
  readonly goldRows: Metric;
  readonly goldTransactions: Metric;
  readonly goldTotal: Metric;
  readonly goldAverage: Metric;
  readonly coverage: Metric;
  readonly gates: readonly { gate: string; decision: string; ok: boolean }[];
  readonly outcome: string;
}

/** Lo que se ve en un instante: función pura de (ejecución, posición). Ir y volver da el mismo resultado. */
export interface MedView {
  readonly chapter: Chapter;
  readonly variant: ChapterVariant;
  readonly mr: MedRun;
  readonly position: number;
  readonly total: number;
  readonly runView: RunView;
  readonly op: Operation | null;
  readonly narrative: Narrative | null;
  readonly fichas: readonly Ficha[];
  readonly activeNodes: ReadonlySet<NodeId>;
  readonly connectors: readonly ConnectorState[];
  readonly metrics: MetricsView;
  readonly published: boolean;
  /** Eventos de ingestión aplicados y último evento. */
  readonly events: { count: number; last: Operation | null };
}

/** Nodos del diagrama que intervienen en una operación. */
export function nodesOf(op: Operation): NodeId[] {
  switch (op.kind) {
    case 'ingest-event': return op.state === 'applied' ? ['sources', 'ingest', 'bronze'] : ['sources', 'ingest'];
    case 'apply-correction': case 'dedupe': case 'validate': case 'quarantine': case 'resume-checkpoint': return ['silver'];
    case 'promote-silver': return ['bronze', 'silver'];
    case 'gate-decision': {
      const gate = String(op.input.gate);
      return gate === 'silver→gold' ? ['silver', 'gold'] : gate === 'gold→consumo' ? ['gold', 'consumption'] : ['bronze', 'silver'];
    }
    case 'aggregate': case 'compute-indicator': case 'build-detail': return ['gold'];
    case 'publish': case 'publish-failed': return ['gold', 'consumption'];
    case 'noop': return ['consumption'];
  }
}

/**
 * Nodos que intervienen en una operación sin depender de su resultado: una recepción que falla se dibuja igual que una que
 * persiste. Es lo que el diagrama muestra bajo el candado (VC-01): el nodo activo no debe delatar si la operación pasó o falló.
 */
export function neutralNodesOf(op: Operation): NodeId[] {
  return op.kind === 'ingest-event' ? ['sources', 'ingest', 'bronze'] : nodesOf(op);
}

/** Subprocesos de un nodo que la operación activa pone en marcha. */
export function activeSubprocesses(node: NodeId, op: Operation | null): ReadonlySet<string> {
  if (!op) return new Set();
  const gate = op.kind === 'gate-decision' ? String(op.input.gate) : '';
  const out = new Set<string>();
  for (const s of SUBPROCESSES[node]) {
    const byKind = s.kinds?.includes(op.kind) ?? false;
    const byRule = Boolean(s.ruleId) && s.ruleId === op.ruleId && (op.kind === 'validate' || op.kind === 'quarantine' || op.kind === 'dedupe');
    if (s.id === 'gate') {
      const mine = node === 'silver' ? 'bronze→silver' : node === 'gold' ? 'silver→gold' : node === 'consumption' ? 'gold→consumo' : '';
      if (gate === mine) out.add(s.id);
    } else if (byKind || byRule) out.add(s.id);
  }
  return out;
}

const RULE_SHORT: Readonly<Record<string, string>> = {
  'R-OBLIGATORIOS': 'obligatorios', 'R-IMPORTE-FORMATO': 'formato importe', 'R-IMPORTE-NO-NEGATIVO': 'no negativo', 'R-FECHA-ESTRICTA': 'fecha',
  'R-CIUDAD-NORMALIZADA': 'ciudad', 'R-REFERENCIAL-CLIENTE': 'referencial', 'R-DEDUP-TXN': 'duplicado',
};
export const ruleShort = (ruleId: string): string => RULE_SHORT[ruleId] ?? ruleId;

const PENDING = (why: string): Metric => ({ value: null, reason: why });

function metricsAt(mr: MedRun, applied: readonly Operation[], rv: RunView): MetricsView {
  const total = mr.run.operations.length;
  const atEnd = rv.position === total;
  const nonResult = mr.run.outcome === 'failed' || mr.run.outcome === 'blocked' || mr.run.outcome === 'review-required';
  const m = mr.metrics;
  const ingested = applied.some((o) => o.kind === 'ingest-event');
  const silverSeen = applied.some((o) => o.layer === 'silver');
  const indicator = (id: string): Operation | undefined => applied.find((o) => o.kind === 'compute-indicator' && o.input.indicator === id);
  const fromIndicator = (id: string, why: string): Metric => {
    if (nonResult) return atEnd ? (id === 'promedio' ? m.goldAverage : m.goldTotal) : PENDING('La ejecución aún no termina: el resultado se conoce al final');
    const o = indicator(id);
    if (!o) return PENDING(why);
    return o.output.value === null ? { value: null, reason: String(o.output.reason ?? 'no calculable') } : { value: Number(o.output.value) };
  };
  const tally = (v: number, why: string): Metric => (nonResult ? (atEnd ? PENDING(why) : PENDING('La ejecución aún no termina: el resultado se conoce al final')) : silverSeen ? { value: v } : PENDING(why));
  const gates = applied.filter((o) => o.kind === 'gate-decision').map((o) => ({ gate: String(o.input.gate), decision: String(o.output.decision), ok: o.state === 'applied' }));
  const c = rv.counters;
  const noSilver = 'Silver todavía no evalúa registros';
  const result = (real: Metric, running: Metric): Metric => (nonResult ? (atEnd ? real : running) : running);
  return {
    received: ingested ? { value: c.received } : PENDING('Aún no se ha ingerido ningún evento'),
    persisted: ingested ? { value: c.persisted } : PENDING('Aún no se ha ingerido ningún evento'),
    accepted: result(m.accepted, tally(c.accepted, noSilver)),
    rejected: result(m.rejected, tally(c.rejected, noSilver)),
    duplicates: result(m.duplicates, tally(c.duplicates, noSilver)),
    goldRows: result(m.goldRows, applied.some((o) => o.kind === 'aggregate') ? { value: c.goldRows } : PENDING('Gold todavía no agrega')),
    goldTransactions: fromIndicator('transacciones', 'Gold todavía no calcula las transacciones'),
    goldTotal: fromIndicator('total', 'Gold todavía no calcula el total'),
    goldAverage: fromIndicator('promedio', 'Gold todavía no calcula el promedio'),
    coverage: atEnd ? m.coverage : PENDING('La cobertura se conoce al terminar la ejecución'),
    gates,
    outcome: atEnd ? mr.run.outcome : 'en curso',
  };
}

export function viewAt(chapter: Chapter, variantId: string | null, position: number): MedView {
  const variant = variantOf(chapter, variantId);
  const mr = runVariant(variant);
  const ops = mr.run.operations;
  const total = ops.length;
  const at = Number.isFinite(position) ? Math.max(0, Math.min(total, Math.round(position))) : 0;
  const rv = stateAt(mr.run, at);
  const applied = ops.slice(0, at);
  const published = applied.some((o) => o.kind === 'publish' && o.state === 'applied');
  const last = rv.lastOperation;
  const touched = new Set(last?.effect.recordIds ?? []);

  const order = RECORDS.map((r) => r.recordId);
  const statusOf = (id: string): { status: FichaStatus; reason: string | null; ruleId: string | null } => {
    const loc = rv.locations[id];
    const block = applied.find((o) => (o.kind === 'quarantine' || o.kind === 'dedupe') && o.effect.recordIds.includes(id));
    if (loc === 'quarantine') return { status: block?.kind === 'dedupe' ? 'duplicate' : 'rejected', reason: block?.evidence ?? null, ruleId: block?.ruleId ?? null };
    if (loc === 'held') return { status: 'held', reason: applied.find((o) => o.kind === 'promote-silver' && o.state === 'blocked' && o.effect.recordIds.includes(id))?.evidence ?? null, ruleId: null };
    if (loc === 'silver') return { status: 'accepted', reason: null, ruleId: null };
    if (loc === 'gold') return { status: published ? 'published' : 'gold', reason: null, ruleId: null };
    if (loc === 'bronze') return { status: 'bronze', reason: null, ruleId: null };
    return { status: 'waiting', reason: null, ruleId: null };
  };
  const base = RECORDS.map((r) => ({ r, ...statusOf(r.recordId) }));
  const rank = (pred: (s: FichaStatus) => boolean) => base.filter((b) => pred(b.status)).map((b) => b.r.recordId).sort();
  const accepted = rank((s) => s === 'accepted');
  const blocked = rank((s) => s === 'rejected' || s === 'duplicate' || s === 'held');
  const gold = rank((s) => s === 'gold');
  const pub = rank((s) => s === 'published');
  const fichas: Ficha[] = base.map(({ r, status, reason, ruleId }) => {
    const id = r.recordId;
    const node: NodeId = status === 'waiting' ? 'sources' : status === 'bronze' ? 'bronze' : status === 'gold' ? 'gold' : status === 'published' ? 'consumption' : 'silver';
    const slot = status === 'waiting' || status === 'bronze' ? order.indexOf(id) : status === 'accepted' ? accepted.indexOf(id) : status === 'gold' ? gold.indexOf(id) : status === 'published' ? pub.indexOf(id) : blocked.indexOf(id);
    return {
      recordId: id, txn: r.payload.txn, sourceId: r.sourceId, status, node, column: blocked.includes(id) ? 'quarantine' : 'main', slot,
      bronzeSlot: status === 'waiting' || status === 'bronze' ? null : order.indexOf(id), reason, ruleId, active: touched.has(id),
    };
  });

  const active = new Set<NodeId>(last ? nodesOf(last) : []);
  const has = (pred: (o: Operation) => boolean) => applied.some(pred);
  const gateOf = (gate: string) => applied.find((o) => o.kind === 'gate-decision' && o.input.gate === gate);
  const gateBlocked = (gate: string) => { const g = gateOf(gate); return g !== undefined && g.state !== 'applied'; };
  const at2 = (a: NodeId, b: NodeId) => active.has(a) && active.has(b);
  const connectors: ConnectorState[] = [
    has((o) => o.kind === 'ingest-event') ? (at2('sources', 'ingest') ? 'active' : 'passed') : 'idle',
    has((o) => o.kind === 'ingest-event' && o.state === 'applied') ? (at2('ingest', 'bronze') ? 'active' : 'passed') : 'idle',
    gateBlocked('bronze→silver') ? 'blocked' : has((o) => o.kind === 'promote-silver' && o.state === 'applied') ? (at2('bronze', 'silver') ? 'active' : 'passed') : 'idle',
    gateBlocked('silver→gold') ? 'blocked' : has((o) => o.kind === 'aggregate') ? (at2('silver', 'gold') ? 'active' : 'passed') : at2('silver', 'gold') ? 'active' : 'idle',
    gateBlocked('gold→consumo') || has((o) => o.kind === 'publish-failed') ? 'blocked' : has((o) => o.kind === 'publish' && o.state === 'applied') ? (at2('gold', 'consumption') ? 'active' : 'passed') : at2('gold', 'consumption') ? 'active' : 'idle',
  ];
  const ingestOps = applied.filter((o) => o.kind === 'ingest-event');
  return {
    chapter, variant, mr, position: at, total, runView: rv, op: last, narrative: last ? narrate(last, at, total, mr.state, mr.run) : null, fichas, activeNodes: active, connectors,
    metrics: metricsAt(mr, applied, rv), published, events: { count: ingestOps.length, last: ingestOps[ingestOps.length - 1] ?? null },
  };
}

export function useView(): MedView {
  const chapterId = useMed((s) => s.chapterId);
  const variantId = useMed((s) => s.variantId);
  const snapshot = usePlaybackSnapshot(playback);
  return useMemo(() => viewAt(chapterById(chapterId), variantId, snapshot.position), [chapterId, variantId, snapshot.position]);
}

/** Descripción de una línea del instante actual (anuncio y detalle de la línea de progreso). */
export function describe(view: MedView): string {
  if (!view.op) return 'Ejecución sin iniciar: avance para aplicar la primera operación.';
  return describeOp(view.op, view.position, view.total);
}

export { NODE_IDS, NOT_AVAILABLE };
export type { Subprocess };
