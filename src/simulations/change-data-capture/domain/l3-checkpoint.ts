import { consumerLog } from './run';
import { stateAt } from './state';
import type { ChangeEvent, ConsumerLogEntry, Operation, Run } from './types';

/**
 * Derivaciones puras de L3 (capítulo 11, Checkpoints e idempotencia): qué offsets acredita el checkpoint, cuáles tienen efecto en el
 * destino y la línea de tiempo de fallo, reintento, reentrega, recuperación y confirmación. Solo leen el `Run`.
 */

export type OffsetState = 'effect' | 'discarded' | 'no-effect' | 'in-flight' | 'pending';

export const OFFSET_STATE_TEXT: Readonly<Record<OffsetState, { glyph: string; text: string }>> = {
  effect: { glyph: '✓', text: 'con efecto en el destino' },
  discarded: { glyph: '⊘', text: 'descartado por el consumidor' },
  'no-effect': { glyph: '✕', text: 'sin efecto en el destino' },
  'in-flight': { glyph: '…', text: 'en proceso' },
  pending: { glyph: '○', text: 'aún no entregado' },
};

export interface OffsetCell {
  readonly offset: number;
  readonly key: string;
  readonly txId: string | null;
  readonly state: OffsetState;
  /** El checkpoint del consumidor ya lo acredita (offset ≤ checkpoint). */
  readonly credited: boolean;
  /** Número de veces que se aplicó su efecto en el destino. */
  readonly applications: number;
}

export interface CheckpointFacts {
  /** Última posición del log leída por el conector. */
  readonly readLsn: number;
  readonly restartLsn: number | null;
  readonly confirmedCommitLsn: number | null;
  readonly consumerOffset: number | null;
  readonly consumerCommitLsn: number | null;
  /** Mayor offset con efecto en el destino. */
  readonly appliedOffset: number | null;
  /** `commitLsn` de la última transacción aplicada en el destino. */
  readonly appliedCommitLsn: number | null;
  readonly emitted: number;
  readonly cells: readonly OffsetCell[];
  /** Offsets que el checkpoint acredita sin que tengan efecto (checkpoint prematuro, con su evidencia). */
  readonly creditedWithoutEffect: readonly OffsetCell[];
  /** Aplicaciones del mismo cambio (misma clave y versión) por encima de la primera. */
  readonly repeatedEffects: number;
  readonly applications: number;
  readonly crashes: number;
  readonly policy: string | null;
}

const clampK = (run: Run, k: number): number => Math.min(Math.max(0, Math.floor(k)), run.operations.length);

const POLICY_TEXT: Readonly<Record<string, string>> = {
  'after-commit': 'checkpoint después del commit del destino',
  'same-transaction': 'checkpoint en el mismo commit del destino',
  'before-commit': 'checkpoint antes del commit del destino',
};

export function checkpointAt(run: Run, k: number): CheckpointFacts {
  const n = clampK(run, k);
  const s = stateAt(run, n);
  const byOffset = new Map<number, ChangeEvent>();
  for (const e of run.events) byOffset.set(e.offset, e);
  const entries = consumerLog(run, n);
  const last = new Map<number, ConsumerLogEntry>();
  const applied = new Map<number, number>();
  const identities = new Map<string, number>();
  for (const en of entries) {
    last.set(en.offset, en);
    if (en.outcome === 'applied') {
      applied.set(en.offset, (applied.get(en.offset) ?? 0) + 1);
      const ev = byOffset.get(en.offset);
      if (ev) {
        const id = `${ev.businessKey}|${ev.version[0]}|${ev.version[1]}`;
        identities.set(id, (identities.get(id) ?? 0) + 1);
      }
    }
  }
  const offsets = new Set<number>();
  for (let i = 0; i < n; i++) {
    const op = run.operations[i];
    if ((op.actor === 'connector' && op.kind === 'emit') || (op.actor === 'snapshot' && op.kind === 'row')) if (op.refs.offset !== undefined) offsets.add(op.refs.offset);
  }
  const ckpt = s.consumer.checkpoint;
  const cells: OffsetCell[] = [...offsets].sort((a, b) => a - b).map((offset) => {
    const en = last.get(offset);
    const ev = byOffset.get(offset);
    const hasEffect = (applied.get(offset) ?? 0) > 0;
    const state: OffsetState = hasEffect ? 'effect'
      : en === undefined ? 'pending'
        : en.outcome === 'skipped-duplicate' || en.outcome === 'skipped-stale' ? 'discarded'
          : en.outcome === 'superseded' || en.outcome === 'rejected' ? 'no-effect'
            : en.outcome === 'pending' ? 'pending' : 'in-flight';
    return { offset, key: ev?.businessKey ?? '', txId: ev?.transactionId ?? null, state, credited: ckpt !== null && offset <= ckpt.offset, applications: applied.get(offset) ?? 0 };
  });
  const appliedOffsets = cells.filter((c) => c.state === 'effect').map((c) => c.offset);
  let repeated = 0;
  let applications = 0;
  for (const v of identities.values()) { applications += v; repeated += v - 1; }
  const cfg = run.config?.strategy === 'log-cdc' ? run.config.consumer.checkpointPolicy : null;
  return {
    readLsn: s.connector.readLsn, restartLsn: s.connector.restartLsn, confirmedCommitLsn: s.connector.confirmedCommitLsn,
    consumerOffset: ckpt?.offset ?? null, consumerCommitLsn: ckpt?.commitLsn ?? null,
    appliedOffset: appliedOffsets.length ? Math.max(...appliedOffsets) : null, appliedCommitLsn: s.target.lastApplied?.commitLsn ?? null,
    emitted: offsets.size, cells, creditedWithoutEffect: cells.filter((c) => c.credited && (c.state === 'no-effect' || c.state === 'in-flight' || c.state === 'pending')),
    repeatedEffects: repeated, applications, crashes: run.operations.slice(0, n).filter((o) => o.actor === 'consumer' && o.kind === 'crash').length,
    policy: cfg === null ? null : POLICY_TEXT[cfg] ?? cfg,
  };
}

// ───────────────────────── Línea de tiempo de recuperación ─────────────────────────

export type Phase = 'failure' | 'retry' | 'redelivery' | 'recapture' | 'restart' | 'duplicate' | 'reorder' | 'arrival' | 'recovery' | 'discard' | 'confirmation';

export const PHASE_TEXT: Readonly<Record<Phase, { glyph: string; text: string }>> = {
  failure: { glyph: '↯', text: 'Fallo' },
  retry: { glyph: '↻', text: 'Reintento' },
  redelivery: { glyph: '⟲', text: 'Reentrega' },
  restart: { glyph: '⏻', text: 'Reinicio del conector' },
  recapture: { glyph: '⧉', text: 'Re-captura' },
  duplicate: { glyph: '⧉', text: 'Entrega duplicada' },
  reorder: { glyph: '⇄', text: 'Entrega en otro orden' },
  arrival: { glyph: '→', text: 'Llegada' },
  recovery: { glyph: '✓', text: 'Recuperación: efecto aplicado' },
  discard: { glyph: '⊘', text: 'Recuperación: descartado' },
  confirmation: { glyph: '◆', text: 'Confirmación' },
};

export interface TimelineItem {
  readonly opIndex: number;
  readonly at: number;
  readonly phase: Phase;
  readonly text: string;
}

const PHASE_OF: Readonly<Record<string, Phase>> = {
  'consumer.crash': 'failure', 'consumer.retry': 'retry', 'queue.redeliver': 'redelivery', 'connector.restart': 'restart', 'queue.duplicate': 'duplicate', 'queue.reorder': 'reorder',
  'queue.deliver': 'arrival', 'target.commit': 'recovery', 'consumer.skip-duplicate': 'discard', 'consumer.skip-stale': 'discard', 'checkpoint.persist': 'confirmation',
};

const cache = new WeakMap<Run, readonly TimelineItem[]>();

const lastIndex = (ops: readonly Operation[], from: number, pred: (o: Operation) => boolean, fallback: number): number => {
  for (let i = from; i < ops.length; i++) if (pred(ops[i])) return i;
  return fallback;
};

/** Ventanas (índices 0-based, inclusivas) alrededor de cada fallo, reinicio, entrega duplicada o entrega en otro orden. */
function windowsOf(ops: readonly Operation[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  ops.forEach((o, i) => {
    const id = `${o.actor}.${o.kind}`;
    if (id === 'consumer.crash') {
      let start = i;
      for (let j = i - 1; j >= Math.max(0, i - 8); j--) if (ops[j].actor === 'consumer' && ops[j].kind === 'apply') { start = j; break; }
      const retry = lastIndex(ops, i, (x) => x.actor === 'consumer' && x.kind === 'retry', i);
      out.push([start, lastIndex(ops, retry, (x) => x.actor === 'checkpoint' && x.kind === 'persist', ops.length - 1)]);
    } else if (id === 'connector.restart') out.push([i, ops.length - 1]);
    else if (id === 'queue.duplicate') {
      let end = i;
      ops.forEach((x, j) => { if (j > i && x.refs.offset === o.refs.offset) end = j; });
      out.push([i, end]);
    } else if (id === 'queue.reorder') {
      const top = Math.max(...((o.detail?.offsets as number[] | undefined) ?? [o.refs.offset ?? 0]));
      out.push([i, lastIndex(ops, i, (x) => x.actor === 'checkpoint' && x.kind === 'persist' && Number(x.detail?.offset ?? x.refs.offset ?? 0) >= top, i)]);
    }
  });
  return out;
}

function timelineOf(run: Run): readonly TimelineItem[] {
  const hit = cache.get(run);
  if (hit) return hit;
  const ops = run.operations;
  const marked = new Set<number>();
  for (const [a, b] of windowsOf(ops)) for (let i = a; i <= b; i++) marked.add(i);
  const items: TimelineItem[] = [];
  let afterRestart = false;
  ops.forEach((o, i) => {
    const id = `${o.actor}.${o.kind}`;
    if (id === 'connector.restart') afterRestart = true;
    if (!marked.has(i)) return;
    const phase: Phase | undefined = id === 'connector.emit' ? (afterRestart ? 'recapture' : undefined) : PHASE_OF[id];
    if (phase) items.push({ opIndex: o.index, at: o.at, phase, text: o.effect });
  });
  cache.set(run, items);
  return items;
}

/** Pasos ya ocurridos hasta la operación `k` (los futuros no se adelantan). */
export function recoveryAt(run: Run, k: number): readonly TimelineItem[] {
  const n = clampK(run, k);
  return timelineOf(run).filter((i) => i.opIndex <= n);
}
