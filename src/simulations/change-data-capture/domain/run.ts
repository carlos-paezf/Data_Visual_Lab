import { validateConfig } from './config';
import { buildKeyframes, emptyState, initialState } from './state';
import type { SourceScript } from './script';
import { cloneScriptData, defaultCutAt, validateScriptData } from './script';
import { buildTimeline } from './source';
import { runFullLoad } from './fullLoad';
import { runIncremental } from './incremental';
import { runTriggers } from './triggers';
import { minKeepLast, retentionOps, runLogCdc } from './logCdc';
import type { PendingOp } from './ops';
import { finalizeOps, sourceOps, toSourceView } from './ops';
import type { ResolvedConfig, ChangeEvent, ConsumerLogEntry, DeliveryKind, DeliveryOutcome, MutationHooks, Operation, PipelineConfig, Run, SourceView } from './types';
import { deepFreeze, isRecord } from './util';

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
  let scriptId = '(inválido)';
  try {
    // Una sola lectura de la entrada: se trabaja sobre una copia estructural (sin getters ni Proxy) ya validada (R4-04).
    const copy = cloneScriptData(script);
    const sv = validateScriptData(copy);
    if (isRecord(copy) && typeof copy.id === 'string') scriptId = copy.id;
    if (!sv.valid) return rejectedRun(scriptId, sv.errors.map((e) => `guion: ${e}`));
    return execute(copy as SourceScript, config, hooks, scriptId);
  } catch (e) {
    if (e instanceof Error && /^CDC: límite de tareas/.test(e.message)) return rejectedRun(scriptId, [`rechazado: ${e.message}`]);
    return rejectedRun(scriptId, ['rechazado: la entrada no se pudo procesar de forma segura (propiedad que lanza o estructura no admisible)']);
  }
}

/** Cota del volumen total de operaciones de una ejecución (R4-05): mantiene la ejecución en pocos segundos y la memoria acotada. */
export const MAX_TOTAL_OPERATIONS = 2_000_000;

/** Estimación (por exceso) de las operaciones que generará una ejecución, antes de ejecutarla. */
export function estimateOperations(script: SourceScript, cfg: ResolvedConfig): number {
  let statements = 0;
  for (const t of script.transactions) statements += t.statements.length;
  const rows = script.initial.length + statements;
  const base = statements + script.transactions.length * 2 + script.initial.length;
  if (cfg.strategy === 'full-load') return base + rows * 2 * (cfg.loadAts?.length ?? 1) * (cfg.retryOnFail ? 2 : 1);
  if (cfg.strategy === 'incremental') {
    const n = cfg.schedule?.length ?? script.transactions.length + 1;
    const rereads = cfg.lookbackMs > 0 || cfg.comparison === 'inclusive' || cfg.watermarkFrom === 'extraction-time';
    return base + (rereads ? rows * n : rows + statements * 2) + n * 2;
  }
  if (cfg.strategy === 'trigger') return base + rows + (cfg.schedule?.length ?? script.transactions.length + 1) * 2;
  // log-cdc: unas 6 operaciones por registro del log y 8 por fila de snapshot, más ~4 por entrega duplicada (queue.duplicate, deliver, skip/apply):
  // los duplicados aleatorios (hasta 100 %) y los fijados por offset entran en la fórmula; el desorden solo reordena (≈0 operaciones extra) y la capacidad
  // del consumidor cambia cuándo, no cuántas, operaciones se emiten (medido en F8-G04).
  const dupFrac = (cfg.queue.random?.duplicatePct ?? 0) / 100;
  return base * 6 + script.initial.length * 8 + Math.ceil(statements * 4 * dupFrac) + cfg.queue.duplicateOffsets.length * 4;
}

function execute(script: SourceScript, config: PipelineConfig, hooks: MutationHooks | undefined, scriptId: string): Run {
  const vc = validateConfig(config);
  if (vc.status === 'rejected' || vc.config === null) return rejectedRun(scriptId, vc.reasons);
  const cfg = vc.config;
  const estimate = estimateOperations(script, cfg);
  if (estimate > MAX_TOTAL_OPERATIONS) {
    return rejectedRun(scriptId, [`rechazado: la ejecución generaría unas ${estimate.toLocaleString('es-CO')} operaciones (filas × cargas o extracciones + operaciones del guion); el máximo del simulador es ${MAX_TOTAL_OPERATIONS.toLocaleString('es-CO')}`]);
  }
  const cutAt = cfg.cut?.at ?? defaultCutAt(script);
  const tl = buildTimeline(script, { appSkipsUpdatedAt: cfg.source.appSkipsUpdatedAt }, cutAt);
  const srcOps = sourceOps(tl, cfg.strategy === 'trigger');
  const pipe: PendingOp[] = [];
  const events: ChangeEvent[] = [];
  const reasons = [...vc.reasons];
  if (cfg.strategy === 'full-load') runFullLoad(tl, cfg, pipe);
  else if (cfg.strategy === 'incremental') runIncremental(tl, cfg, pipe);
  else if (cfg.strategy === 'trigger') runTriggers(tl, cfg, pipe);
  else {
    const { keepLast, keepMs } = cfg.retention;
    if (keepLast !== null) {
      const min = minKeepLast(tl, cfg.connector.latencyMs);
      if (keepLast < min) {
        reasons.push(`normalizado: retention.keepLast=${keepLast} es menor que las posiciones que el log acumula durante la latencia mínima del conector (${cfg.connector.latencyMs} ms); se usa ${min}`);
        cfg.retention.keepLast = min;
      }
    }
    const checks = runLogCdc(tl, cfg, pipe, events, hooks);
    if (keepLast !== null || keepMs !== null) pipe.unshift(...retentionOps(tl, cfg, checks));
  }
  const operations = deepFreeze(finalizeOps(srcOps, pipe));
  const initialRows = new Map<string, SourceView>(tl.initialRows.map((r) => [r.txn, toSourceView(r)]));
  const initial = initialState(initialRows);
  return {
    version: 1,
    status: 'ok',
    reasons,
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
