import { validateConfig } from './config';
import { buildKeyframes, emptyState, initialState } from './state';
import type { SourceScript } from './script';
import { defaultCutAt, validateScript } from './script';
import { buildTimeline } from './source';
import { runFullLoad } from './fullLoad';
import { runIncremental } from './incremental';
import { runTriggers } from './triggers';
import { retainedFromAt, runLogCdc } from './logCdc';
import type { PendingOp } from './ops';
import { finalizeOps, mkOp, sourceOps, toSourceView } from './ops';
import type { ChangeEvent, ConsumerLogEntry, DeliveryKind, DeliveryOutcome, MutationHooks, Operation, PipelineConfig, Run, SourceView } from './types';
import { deepFreeze } from './util';

function rejectedRun(scriptId: string, reasons: string[]): Run {
  const initial = emptyState();
  return {
    version: 1,
    status: 'rejected',
    reasons,
    scriptId,
    config: null,
    cut: { at: 0, lsn: 0 },
    log: [],
    events: [],
    operations: [],
    initial,
    keyframes: [{ position: 0, state: initial }],
    endAt: 0,
  };
}

/**
 * Motor: ejecuta un guion bajo una configuración y devuelve la secuencia inmutable de operaciones observables (D.1).
 * Función pura y determinista; nunca lanza ante entradas inválidas (devuelve un Run `rejected` con motivos).
 */
export function runScenario(script: SourceScript, config: PipelineConfig, hooks?: MutationHooks): Run {
  const sv = validateScript(script);
  const scriptId = typeof (script as { id?: unknown } | null)?.id === 'string' ? (script as SourceScript).id : '(inválido)';
  if (!sv.valid) return rejectedRun(scriptId, sv.errors.map((e) => `guion: ${e}`));
  const vc = validateConfig(config);
  if (vc.status === 'rejected' || vc.config === null) return rejectedRun(scriptId, vc.reasons);
  const cfg = vc.config;
  const cutAt = cfg.cut?.at ?? defaultCutAt(script);
  const tl = buildTimeline(script, { appSkipsUpdatedAt: cfg.source.appSkipsUpdatedAt }, cutAt);
  const srcOps = sourceOps(tl, cfg.strategy === 'trigger');
  const pipe: PendingOp[] = [];
  const events: ChangeEvent[] = [];
  if (cfg.strategy === 'full-load') runFullLoad(tl, cfg, pipe);
  else if (cfg.strategy === 'incremental') runIncremental(tl, cfg, pipe);
  else if (cfg.strategy === 'trigger') runTriggers(tl, cfg, pipe);
  else {
    runLogCdc(tl, cfg, pipe, events, hooks);
    const { keepLast, keepMs } = cfg.retention;
    if (keepLast !== null || keepMs !== null) {
      let prev = 1;
      for (const r of tl.log) {
        if (r.lsn > tl.cutLsn) break;
        const from = retainedFromAt(tl, cfg.retention, r.at);
        if (from !== prev) {
          pipe.push(mkOp(r.at, 'retention', 'advance', 'pseudo.retention.advance', { lsn: from }, `retainedFrom avanza a ${from}: las posiciones anteriores dejan de estar disponibles para leer (el historial no cambia)`, { retainedFrom: from }));
          prev = from;
        }
      }
    }
  }
  const operations = deepFreeze(finalizeOps(srcOps, pipe));
  const initialRows = new Map<string, SourceView>(tl.initialRows.map((r) => [r.txn, toSourceView(r)]));
  const initial = initialState(initialRows);
  return {
    version: 1,
    status: 'ok',
    reasons: vc.reasons,
    scriptId: script.id,
    config: deepFreeze(cfg),
    cut: { at: tl.cutAt, lsn: tl.cutLsn },
    log: deepFreeze(tl.log.slice()),
    events: deepFreeze(events),
    operations,
    initial,
    keyframes: buildKeyframes(initial, operations),
    endAt: operations.length > 0 ? operations[operations.length - 1].at : 0,
  };
}

interface MutEntry {
  offset: number;
  eventId: string;
  delivery: DeliveryKind;
  outcome: DeliveryOutcome;
  reason: string | null;
  opIndex: number;
}

/**
 * ConsumerLog derivado de las operaciones (A6): una entrada por entrega con las transiciones
 * `pending → delivered → (buffered →) applied | skipped-duplicate | skipped-stale | rejected` (más `superseded` tras un fallo).
 */
export function consumerLog(run: Run, k: number = run.operations.length): ConsumerLogEntry[] {
  const entries: MutEntry[] = [];
  const byOffset = new Map<number, MutEntry[]>();
  const n = Math.min(Math.max(0, Math.floor(k)), run.operations.length);
  const add = (offset: number, eventId: string, delivery: DeliveryKind, opIndex: number): void => {
    const e: MutEntry = { offset, eventId, delivery, outcome: 'pending', reason: null, opIndex };
    entries.push(e);
    let l = byOffset.get(offset);
    if (!l) byOffset.set(offset, (l = []));
    l.push(e);
  };
  const find = (offset: number, states: readonly DeliveryOutcome[]): MutEntry | undefined => byOffset.get(offset)?.find((e) => states.includes(e.outcome));
  const set = (e: MutEntry | undefined, outcome: DeliveryOutcome, reason: string | null, opIndex: number): void => {
    if (!e) return;
    e.outcome = outcome;
    e.reason = reason;
    e.opIndex = opIndex;
  };
  const offsetsOf = (op: Operation): number[] => ((op.detail?.offsets as number[] | undefined) ?? []).slice();
  for (let i = 0; i < n; i++) {
    const op = run.operations[i];
    const id = `${op.actor}.${op.kind}`;
    if ((id === 'connector.emit' || id === 'snapshot.row') && op.refs.offset !== undefined) add(op.refs.offset, op.refs.eventId as string, 'original', op.index);
    else if (id === 'queue.duplicate') add(op.refs.offset as number, op.refs.eventId as string, 'duplicate', op.index);
    else if (id === 'queue.redeliver') for (const o of offsetsOf(op)) add(o, run.events[o - 1].eventId, 'redelivery', op.index);
    else if (id === 'queue.deliver') set(find(op.refs.offset as number, ['pending']), 'delivered', null, op.index);
    else if (id === 'consumer.buffer') set(find(op.refs.offset as number, ['delivered']), 'buffered', null, op.index);
    else if (id === 'consumer.skip-duplicate') set(find(op.refs.offset as number, ['delivered', 'buffered']), 'skipped-duplicate', (op.detail?.reason as string) ?? null, op.index);
    else if (id === 'consumer.skip-stale') set(find(op.refs.offset as number, ['delivered', 'buffered']), 'skipped-stale', (op.detail?.reason as string) ?? null, op.index);
    else if (id === 'consumer.reject') set(find(op.refs.offset as number, ['delivered']), 'rejected', (op.detail?.reason as string) ?? null, op.index);
    else if (id === 'target.commit' && op.detail?.offsets) for (const o of offsetsOf(op)) set(find(o, ['delivered', 'buffered']), 'applied', null, op.index);
    else if (id === 'consumer.crash' || id === 'consumer.supersede') for (const o of offsetsOf(op)) set(find(o, ['pending', 'delivered', 'buffered']), 'superseded', id === 'consumer.crash' ? 'fallo del consumidor' : 'nuevo snapshot', op.index);
  }
  return entries;
}

/** Marca calculada (no mutada, A6): evento emitido por `as-read` cuya transacción terminó en ROLLBACK. */
export function isUncommitted(run: Run, eventId: string): boolean {
  const ev = run.events.find((e) => e.eventId === eventId);
  if (!ev || ev.transactionId === null) return false;
  return run.log.some((r) => r.type === 'ROLLBACK' && r.txId === ev.transactionId);
}

/** Primera posición del log disponible en `t` según la política de retención de la ejecución (I14). */
export function retainedFromAtRun(run: Run, t: number): number {
  if (run.config?.strategy !== 'log-cdc') return 1;
  const retention = run.config.retention;
  const last = run.log.filter((r) => r.at <= t).length;
  let from = 1;
  if (retention.keepLast !== null) from = Math.max(from, last - retention.keepLast + 1);
  if (retention.keepMs !== null) from = Math.max(from, run.log.filter((r) => r.at < t - (retention.keepMs as number)).length + 1);
  return Math.min(from, last + 1);
}
