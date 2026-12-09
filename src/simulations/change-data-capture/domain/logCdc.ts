import { createRng, deriveSeed } from '../../../shared/random/rng';
import type { CodeRef } from './codeRefs';
import type { Actor, ChangeEvent, ConnectorStatus, ConsumerStatus, DbRow, DeleteMarker, Delta, Json, LastApplied, LogCdcCfg, LogRecord, MutationHooks, TargetRow, Ver } from './types';
import type { HistoryEntry, SourceTimeline, TxInfo } from './source';
import { entryAtLsn, entryAtTime, lastCommitAtOrBefore, liveKeys } from './source';
import { adaptEvent, schemaKindsAt, schemaVersionAt, shapeRow } from './schema';
import { TargetModel } from './target';
import type { PendingOp } from './ops';
import { lastAppliedOf, manualEditOp, mkOp, toTargetRow } from './ops';
import { MinHeap, cmpVer, firstIndex } from './util';

/** Primera posición del log que sigue disponible en el instante `t` (D.8, I14: función de `t`, no mutación). */
export function retainedFromAt(tl: SourceTimeline, retention: LogCdcCfg['retention'], t: number): number {
  const last = tl.lastLsnAt(t);
  let from = 1;
  if (retention.keepLast !== null) from = Math.max(from, last - retention.keepLast + 1);
  if (retention.keepMs !== null) from = Math.max(from, firstIndex(tl.log, (r) => r.at >= t - (retention.keepMs as number)) + 1);
  return Math.min(from, last + 1);
}

/**
 * Posiciones mínimas que debe conservar `keepLast` para que el conector pueda leer cada registro tras su latencia mínima
 * (R2-07): al leer el registro `p` en `at + latencyMs`, el log ya tiene `lastLsnAt(at + latencyMs)` posiciones.
 */
export function minKeepLast(tl: SourceTimeline, latencyMs: number): number {
  let need = 1;
  for (const r of tl.log) {
    if (r.lsn > tl.cutLsn) break;
    need = Math.max(need, tl.lastLsnAt(r.at + latencyMs) - r.lsn + 1);
  }
  return need;
}

/**
 * Operaciones `retention.advance`: una por cada cambio de `retainedFrom`, evaluado en los instantes del log y en los instantes
 * en que el conector verificó la retención (`checks`), con la misma función (`retainedFromAt`) que usa el conector (R2-06).
 */
export function retentionOps(tl: SourceTimeline, cfg: LogCdcCfg, checks: readonly number[]): PendingOp[] {
  const instants = new Set<number>(checks);
  for (const r of tl.log) {
    if (r.lsn > tl.cutLsn) break;
    instants.add(r.at);
  }
  const ops: PendingOp[] = [];
  let prev = 1;
  for (const t of [...instants].sort((a, b) => a - b)) {
    const from = retainedFromAt(tl, cfg.retention, t);
    if (from !== prev) {
      ops.push(mkOp(t, 'retention', 'advance', 'pseudo.retention.advance', { lsn: from }, `retainedFrom avanza a ${from}: las posiciones anteriores dejan de estar disponibles para leer (el historial no cambia)`, { retainedFrom: from }));
      prev = from;
    }
  }
  return ops;
}

interface Entry {
  offset: number;
  eventId: string;
  kind: 'original' | 'duplicate' | 'redelivery';
}
interface Group {
  members: number[];
  held: Entry[];
  released: boolean;
}
interface Buf {
  size: number;
  entries: Entry[];
  skipped: Set<number>;
}

/** Eventos distintos (por offset) ya resueltos en la transacción: una reentrega no cuenta dos veces para completarla. */
const haveOf = (b: Buf): number => new Set([...b.entries.map((e) => e.offset), ...b.skipped]).size;
interface Task {
  t: number;
  prio: number;
  seq: number;
  fn: () => void;
}
type SkipOutcome = 'skipped-duplicate' | 'skipped-stale';
type ConnPatch = NonNullable<Delta['conn']>;

const MAX_TASKS = 5_000_000;
/** Máximo de ciclos recovery-required → resnapshot antes de declarar el fallo final (R2-01/R4-02). */
const MAX_RECOVERY_CYCLES = 50;
const posKey = (ev: ChangeEvent): string => `${ev.businessKey}|${ev.version[0]}|${ev.version[1]}`;

/** CDC basado en log (D.4.4): snapshot inicial, conector, cola, consumidor, destino y checkpoints en un planificador de eventos discretos. */
export function runLogCdc(tl: SourceTimeline, cfg: LogCdcCfg, out: PendingOp[], events: ChangeEvent[], hooks: MutationHooks = {}): number[] {
  const cc = cfg.connector;
  const qc = cfg.queue;
  const kc = cfg.consumer;
  const log = tl.log;
  const cutLsn = tl.cutLsn;
  const model = new TargetModel();
  const heap = new MinHeap<Task>((a, b) => (a.t - b.t || a.prio - b.prio || a.seq - b.seq) < 0);
  let tseq = 0;
  const schedule = (t: number, prio: number, fn: () => void): void => heap.push({ t, prio, seq: tseq++, fn });

  // ── restartLsn (A2, revisado): menor BEGIN entre (a) las transacciones ABIERTAS (BEGIN ya leído y desenlace aún no leído),
  //    sea cual sea su desenlace final, como haría un conector real, y (b) las confirmadas en origen cuyo commitLsn supera lo
  //    confirmado por el consumidor. Si no hay ninguna, la posición siguiente al último registro leído. Una transacción
  //    abortada deja de anclar cuando su ROLLBACK ya fue leído; las ya aplicadas tampoco anclan. ──
  const retentionChecks = new Set<number>();
  const retained = (t: number): number => {
    retentionChecks.add(t);
    return retainedFromAt(tl, cfg.retention, t);
  };
  const commitTxs: TxInfo[] = tl.txs.filter((x) => x.commitLsn !== null && x.commitLsn <= cutLsn).sort((a, b) => (a.commitLsn as number) - (b.commitLsn as number));
  const sufMin: number[] = new Array(commitTxs.length + 1).fill(Number.MAX_SAFE_INTEGER);
  for (let i = commitTxs.length - 1; i >= 0; i--) sufMin[i] = Math.min(sufMin[i + 1], commitTxs[i].beginLsn);
  const byEnd: TxInfo[] = [...tl.txs].sort((a, b) => a.endLsn - b.endLsn);
  const sufMinEnd: number[] = new Array(byEnd.length + 1).fill(Number.MAX_SAFE_INTEGER);
  for (let i = byEnd.length - 1; i >= 0; i--) sufMinEnd[i] = Math.min(sufMinEnd[i + 1], byEnd[i].beginLsn);
  const restartLsnFor = (confirmedLsn: number, nowRead: number): number => {
    let best = nowRead + 1;
    const idx = firstIndex(commitTxs, (x) => (x.commitLsn as number) > confirmedLsn);
    if (idx < commitTxs.length && sufMin[idx] <= nowRead) best = Math.min(best, sufMin[idx]);
    const j = firstIndex(byEnd, (x) => x.endLsn > nowRead); // transacciones cuyo desenlace aún no se leyó
    if (j < byEnd.length && sufMinEnd[j] <= nowRead) best = Math.min(best, sufMinEnd[j]);
    return best;
  };

  // ── estado del conector ──
  let gen = 0;
  let snapGen = 0;
  let cStatus: ConnectorStatus = 'idle';
  let readLsn = 0;
  let skipCommit = 0;
  let confirmed = 0;
  const confirmedHist: number[] = [];
  const txBuf = new Map<string, LogRecord[]>();
  const txLastOffset = new Map<string, number>();
  const completed: Array<{ commitLsn: number; lastOffset: number }> = [];
  let compPtr = 0;
  let evSeq = 0;
  let offSeq = 0;
  let discAnnounced = false;
  let discDone = false;

  // ── estado de la cola ──
  const ready: Entry[] = [];
  const groups: Group[] = [];
  const groupOf = new Map<number, Group>();
  const dupSet = new Set<number>(qc.duplicateOffsets);
  const dupFlag = new Set<number>();
  const deliveredOnce = new Set<number>();
  const rngD = qc.random ? createRng(deriveSeed(qc.random.seed, 1)) : null;
  const rngR = qc.random ? createRng(deriveSeed(qc.random.seed, 2)) : null;
  if (qc.reorderOffsets.length >= 2) {
    const g: Group = { members: [...qc.reorderOffsets], held: [], released: false };
    groups.push(g);
    for (const o of g.members) groupOf.set(o, g);
  }

  // ── estado del consumidor ──
  let consumerDown = false;
  let blocked = false;
  let cycleScheduled = false;
  let crashFired = false;
  let cStatusShown: ConsumerStatus = 'idle';
  const buffers = new Map<string, Buf>();
  const done = { prefix: 0, extra: new Set<number>() };
  let persisted = { offset: 0, commitLsn: 0 };
  /** Último aplicado = el de mayor `commitLsn` (no retrocede con la entrega desordenada; R2-05). */
  let bestApplied: LastApplied | null = null;
  const advanceApplied = (la: LastApplied | undefined): LastApplied | undefined => {
    if (!la) return undefined;
    if (bestApplied !== null && (bestApplied.commitLsn ?? 0) > (la.commitLsn ?? 0)) return undefined;
    bestApplied = la;
    return la;
  };
  let inflight: Entry[] = [];
  let prematureOutstanding = 0;

  /** Eventos retenidos por grupos de desorden aún no liberados: contador incremental (antes se recorrían todos los grupos en cada operación: O(grupos × operaciones)). */
  let heldCount = 0;
  const heldTotal = (): number => heldCount;
  const holdingTotal = (): number => {
    let n = inflight.length;
    for (const b of buffers.values()) n += b.entries.length;
    return n;
  };
  let lastPendingG = 0;
  let lastBufferedG = 0;
  /** Añade a cada operación las medidas absolutas de cola y de entregas en poder del consumidor (independientes de los contadores, para I18). */
  const push = (op: PendingOp): void => {
    const p = ready.length + heldTotal();
    const b = holdingTotal();
    if (p !== lastPendingG) {
      op.delta.queue = { ...op.delta.queue, pending: p };
      lastPendingG = p;
    }
    if (b !== lastBufferedG) {
      op.delta.cons = { ...op.delta.cons, buffered: b };
      lastBufferedG = b;
    }
    out.push(op);
  };
  const cdelta = (extra: ConnPatch = {}): Delta => ({ conn: { status: cStatus, readLsn, ...extra } });

  // ───────────────────────── cola ─────────────────────────
  const wake = (t: number): void => {
    if (cycleScheduled || consumerDown || blocked) return;
    cycleScheduled = true;
    const tc = t + qc.latencyMs;
    schedule(tc, 1, () => cycle(tc));
  };

  const dupOp = (e: Entry, t: number): void => {
    const ev = events[e.offset - 1];
    ready.push({ offset: e.offset, eventId: e.eventId, kind: 'duplicate' });
    push(
      mkOp(t, 'queue', 'duplicate', 'pseudo.queue.duplicate', { offset: e.offset, eventId: e.eventId, key: ev.businessKey }, `Entrega duplicada de ${e.eventId} (offset ${e.offset})`, { ctr: { deliveries: 1 }, pend: [[ev.businessKey, 1]] }, {
        note: 'Reentrega exacta: mismo eventId y mismo offset',
      }),
    );
  };

  const releaseGroup = (g: Group, t: number): void => {
    if (g.released || g.held.length === 0) return;
    g.released = true;
    const entries = [...g.held].reverse();
    heldCount -= g.held.length;
    g.held = [];
    for (const e of entries) ready.push(e);
    push(
      mkOp(t, 'queue', 'reorder', 'pseudo.queue.reorder', { offset: entries[0].offset }, `Entrega fuera de orden: offsets ${entries.map((e) => e.offset).join(', ')} (orden inverso al de emisión)`, {}, {
        detail: { offsets: entries.map((e) => e.offset) as Json },
      }),
    );
    for (const e of entries) if (dupFlag.has(e.offset)) dupOp(e, t);
    wake(t);
  };

  /** Registra un evento recién creado: lo coloca en la cola (o lo retiene si pertenece a un grupo de desorden) y emite la operación. */
  const register = (ev: ChangeEvent, t: number, actor: Actor, kind: string, code: CodeRef, effect: string, refs: { lsn?: number; txId?: string }, detail: Record<string, Json>, extraCtr: Record<string, number> = {}): void => {
    events.push(ev);
    const key = ev.businessKey;
    const entry: Entry = { offset: ev.offset, eventId: ev.eventId, kind: 'original' };
    const rd = rngD ? rngD.random() * 100 : 100;
    const rr = rngR ? rngR.random() * 100 : 100;
    if (dupSet.has(ev.offset) || (qc.random && rd < qc.random.duplicatePct)) dupFlag.add(ev.offset);
    let g = groupOf.get(ev.offset);
    if (!g && qc.random && rr < qc.random.reorderPct && !groupOf.has(ev.offset + 1)) {
      g = { members: [ev.offset, ev.offset + 1], held: [], released: false };
      groups.push(g);
      groupOf.set(ev.offset, g);
      groupOf.set(ev.offset + 1, g);
    }
    const held = !!g && !g.released;
    if (held) {
      (g as Group).held.push(entry);
      heldCount++;
    }
    else ready.push(entry);
    push(mkOp(t, actor, kind, code, { ...refs, eventId: ev.eventId, key, offset: ev.offset }, effect, { queue: { emitted: ev.offset }, ctr: { captured: 1, deliveries: 1, ...extraCtr }, pend: [[key, 1]] }, { detail }));
    if (held) {
      const gg = g as Group;
      if (gg.held.length >= gg.members.length) releaseGroup(gg, t);
    } else {
      if (dupFlag.has(ev.offset)) dupOp(entry, t);
      wake(t);
    }
  };

  // ───────────────────────── eventos ─────────────────────────
  type Commit = { commitLsn: number; commitAt: number; size: number };
  const eventFromRecord = (rec: LogRecord, t: number, commit: Commit | null): ChangeEvent => {
    const kinds = schemaKindsAt(cfg.schemaChanges, rec.lsn);
    const op = rec.type === 'INSERT' ? 'c' : rec.type === 'UPDATE' ? 'u' : 'd';
    const version: Ver = commit ? [commit.commitLsn, rec.seqInTx] : [rec.lsn, rec.seqInTx];
    return {
      eventId: `ev-${++evSeq}`,
      sourceId: 'ventas-db',
      table: 'ventas',
      businessKey: rec.key as string,
      transactionId: rec.txId,
      operation: op,
      before: shapeRow(rec.before, kinds, cc.beforeImage === 'key-only'),
      after: shapeRow(rec.after, kinds, false),
      logPosition: rec.lsn,
      snapshotLsn: null,
      transactionSequence: rec.seqInTx,
      transactionSize: commit ? commit.size : null,
      commitTime: commit ? commit.commitAt : null,
      modifiedAt: rec.at,
      capturedAt: t,
      schemaVersion: schemaVersionAt(cfg.schemaChanges, rec.lsn),
      version,
      offset: ++offSeq,
    };
  };

  const emitRecord = (rec: LogRecord, t: number, commit: Commit | null): void => {
    const ev = eventFromRecord(rec, t, commit);
    txLastOffset.set(rec.txId, ev.offset);
    register(
      ev,
      t,
      'connector',
      'emit',
      'pseudo.connector.emit',
      `Emite ${ev.eventId} (${ev.operation} ${ev.businessKey}) al offset ${ev.offset}${commit ? '' : ' sin esperar al COMMIT'}`,
      { lsn: rec.lsn, txId: rec.txId },
      { operation: ev.operation, version: [ev.version[0], ev.version[1]], transactionSize: ev.transactionSize },
    );
  };

  // ───────────────────────── conector: lectura del log ─────────────────────────
  let lastResnapNeeded: number | null = null;
  let recoveryCycles = 0;
  let lastResnapAt: number | null = null;
  const recoveryRequired = (t: number, needed: number, first: number): void => {
    gen++;
    cStatus = 'recovery-required';
    const resnap = cc.onRecoveryRequired === 'resnapshot';
    // Guarda de progreso (R2-01, R4-02): un nuevo snapshot que no recupera la posición necesaria no se repite sin fin.
    const noProgress = resnap && lastResnapNeeded !== null && needed <= lastResnapNeeded;
    const exhausted = resnap && recoveryCycles >= MAX_RECOVERY_CYCLES;
    if (noProgress || exhausted) {
      const why = noProgress
        ? `la posición necesaria ${needed} no avanzó respecto de la del intento anterior (${lastResnapNeeded}) y sigue sin estar retenida (primera disponible: ${first})`
        : `se alcanzó el máximo de ${MAX_RECOVERY_CYCLES} recuperaciones sin recuperar la posición ${needed} (primera disponible: ${first})`;
      push(
        mkOp(t, 'connector', 'recovery-required', 'pseudo.connector.recovery', { lsn: needed }, `recovery-required final: el re-snapshot no recupera la posición: ${why}; el conector se detiene`, { ...cdelta({ restartLsn: needed }), ctr: { recoveryRequired: 1 } }, {
          detail: { needed, firstAvailable: first, final: true, previousNeeded: lastResnapNeeded, resnapshotAt: lastResnapAt },
          note: 'Fallo final: repetir el snapshot no ayuda; hay que ampliar la retención o reducir el retraso y volver a empezar',
        }),
      );
      return;
    }
    push(
      mkOp(t, 'connector', 'recovery-required', 'pseudo.connector.recovery', { lsn: needed }, `recovery-required: la posición necesaria ${needed} ya no existe (primera disponible: ${first}); el conector se detiene`, { ...cdelta({ restartLsn: needed }), ctr: { recoveryRequired: 1 } }, {
        detail: { needed, firstAvailable: first },
        note: 'No continúa silenciosamente: se requiere un nuevo snapshot consistente y reconciliación',
      }),
    );
    if (resnap) {
      lastResnapNeeded = needed;
      recoveryCycles++;
      const tr = t + 1000;
      lastResnapAt = tr;
      schedule(tr, 0, () => doResnapshot(tr, 'recuperación tras recovery-required'));
    }
  };

  const beginStreaming = (t: number, fromReadLsn: number, skip: number): void => {
    readLsn = fromReadLsn;
    skipCommit = skip;
    txBuf.clear();
    cStatus = 'streaming';
    gen++;
    scheduleStream(t, gen);
  };

  const scheduleStream = (t: number, g: number): void => {
    const p = readLsn + 1;
    if (p > cutLsn) {
      schedule(t, 0, () => {
        if (g === gen) for (const gr of groups) releaseGroup(gr, t);
      });
      return;
    }
    const tn = Math.max(t, log[p - 1].at + cc.latencyMs);
    schedule(tn, 0, () => stepStream(tn, g));
  };

  /** Mutación (solo pruebas): continúa silenciosamente sobre el hueco, perdiendo lo no retenido. */
  const skipGap = (first: number): void => {
    readLsn = Math.max(readLsn, first - 1);
    txBuf.clear();
  };

  const reconnect = (t: number, g: number): void => {
    if (g !== gen) return;
    discDone = true;
    const needed = restartLsnFor(confirmed, readLsn);
    const first = retained(t);
    if (needed < first && !hooks.breakGapDetection) {
      recoveryRequired(t, needed, first);
      return;
    }
    if (needed < first) skipGap(first); // solo con la mutación breakGapDetection
    cStatus = 'streaming';
    push(
      mkOp(t, 'connector', 'reconnect', 'pseudo.connector.reconnect', { lsn: needed }, `Reconecta: la posición necesaria ${needed} sigue retenida (primera disponible: ${first}); retraso recuperable`, cdelta({ restartLsn: needed }), {
        detail: { needed, firstAvailable: first },
      }),
    );
    scheduleStream(t, g);
  };

  const stepStream = (t: number, g: number): void => {
    if (g !== gen) return;
    const D = cfg.disconnect;
    if (D && !discDone && t >= D.from) {
      if (t < D.to) {
        if (!discAnnounced) {
          discAnnounced = true;
          cStatus = 'disconnected';
          push(mkOp(D.from, 'connector', 'disconnect', 'pseudo.connector.disconnect', {}, `El conector se desconecta (${D.from}–${D.to} ms); el origen sigue escribiendo`, cdelta()));
        }
        schedule(D.to, 0, () => reconnect(D.to, g));
        return;
      }
      discDone = true;
    }
    let p = readLsn + 1;
    if (p > cutLsn) return;
    const first = retained(t);
    if (p < first && !hooks.breakGapDetection) {
      recoveryRequired(t, p, first);
      return;
    }
    if (p < first) {
      skipGap(first);
      p = readLsn + 1;
    }
    const rec = log[p - 1];
    readLsn = p;
    processRecord(rec, t);
    scheduleStream(t, g);
  };

  const processRecord = (rec: LogRecord, t: number): void => {
    const refs = { lsn: rec.lsn, txId: rec.txId, ...(rec.key ? { key: rec.key } : {}) };
    const asRead = cc.emitMode === 'as-read';
    const read = (effect: string): void => push(mkOp(t, 'connector', 'read', 'pseudo.connector.read', refs, effect, cdelta(), { detail: { type: rec.type } }));
    if (rec.type === 'BEGIN') {
      read(`Lee BEGIN ${rec.txId} (lsn ${rec.lsn})`);
      if (!asRead) txBuf.set(rec.txId, []);
    } else if (rec.type === 'INSERT' || rec.type === 'UPDATE' || rec.type === 'DELETE') {
      if (asRead) {
        read(`Lee ${rec.type} ${rec.key} (lsn ${rec.lsn}) y lo emite sin esperar al COMMIT`);
        emitRecord(rec, t, null);
      } else {
        read(`Lee ${rec.type} ${rec.key} (lsn ${rec.lsn}); lo retiene hasta conocer el desenlace de ${rec.txId}`);
        let l = txBuf.get(rec.txId);
        if (!l) txBuf.set(rec.txId, (l = []));
        l.push(rec);
      }
    } else if (rec.type === 'COMMIT') {
      read(`Lee COMMIT ${rec.txId} (lsn ${rec.lsn})`);
      const recs = txBuf.get(rec.txId) ?? [];
      txBuf.delete(rec.txId);
      if (rec.lsn <= skipCommit) {
        push(mkOp(t, 'connector', 'discard', 'pseudo.connector.discard', { lsn: rec.lsn, txId: rec.txId }, `Descarta ${rec.txId}: su COMMIT (lsn ${rec.lsn}) ya está incluido en el snapshot o confirmado`, cdelta(), { detail: { reason: 'ya-incluida' } }));
        return;
      }
      if (!asRead) recs.forEach((r) => emitRecord(r, t, { commitLsn: rec.lsn, commitAt: rec.at, size: recs.length }));
      completed.push({ commitLsn: rec.lsn, lastOffset: txLastOffset.get(rec.txId) ?? offSeq });
    } else {
      read(`Lee ROLLBACK ${rec.txId} (lsn ${rec.lsn})`);
      const recs = txBuf.get(rec.txId) ?? [];
      txBuf.delete(rec.txId);
      if (hooks.breakCommitOnly && !asRead) {
        recs.forEach((r) => emitRecord(r, t, { commitLsn: rec.lsn, commitAt: rec.at, size: recs.length }));
        completed.push({ commitLsn: rec.lsn, lastOffset: txLastOffset.get(rec.txId) ?? offSeq });
      } else if (asRead) {
        let emitted = 0;
        for (const e of events) if (e.transactionId === rec.txId) emitted++;
        push(
          mkOp(t, 'connector', 'rollback-seen', 'pseudo.connector.discard', { lsn: rec.lsn, txId: rec.txId }, `ROLLBACK de ${rec.txId}: ${emitted} evento(s) ya emitido(s) no se retiran (antipatrón as-read)`, cdelta(), { detail: { alreadyEmitted: emitted } }),
        );
      } else {
        push(
          mkOp(t, 'connector', 'discard', 'pseudo.connector.discard', { lsn: rec.lsn, txId: rec.txId }, `Descarta ${recs.length} cambio(s) de ${rec.txId}: la transacción abortó`, { ...cdelta(), ctr: { discardedByRollback: recs.length } }, { detail: { reason: 'rollback', changes: recs.length } }),
        );
      }
    }
  };

  // ───────────────────────── snapshot ─────────────────────────
  const snapshotEvent = (key: string, entry: HistoryEntry, t: number, L0: number): ChangeEvent => {
    const row = entry.row as DbRow;
    const kinds = schemaKindsAt(cfg.schemaChanges, L0);
    return {
      eventId: `ev-${++evSeq}`,
      sourceId: 'ventas-db',
      table: 'ventas',
      businessKey: key,
      transactionId: null,
      operation: 'r',
      before: null,
      after: shapeRow(row, kinds, false),
      logPosition: null,
      snapshotLsn: L0,
      transactionSequence: 0,
      transactionSize: null,
      commitTime: entry.commitLsn > 0 ? entry.commitAt : null,
      modifiedAt: row.updated_at,
      capturedAt: t,
      schemaVersion: schemaVersionAt(cfg.schemaChanges, L0),
      version: [entry.commitLsn, entry.seqInTx],
      offset: ++offSeq,
    };
  };

  /** Claves que algún intento de snapshot ya emitió hacia el destino (para reemplazar, no mezclar, al reiniciar; R4-01). */
  const snapKeysAll = new Set<string>();

  const cleanupEvent = (key: string, entry: HistoryEntry, t: number, L: number): ChangeEvent => ({
    eventId: `ev-${++evSeq}`,
    sourceId: 'ventas-db',
    table: 'ventas',
    businessKey: key,
    transactionId: null,
    operation: 'd',
    before: null,
    after: null,
    logPosition: null,
    snapshotLsn: L,
    transactionSequence: 0,
    transactionSize: null,
    commitTime: entry.commitAt,
    modifiedAt: entry.commitAt,
    capturedAt: t,
    schemaVersion: schemaVersionAt(cfg.schemaChanges, L),
    version: [entry.commitLsn, entry.seqInTx],
    offset: ++offSeq,
  });

  const startSnapshot = (t0: number, attempt: number): void => {
    const sg = ++snapGen;
    const emittedNow = new Set<string>();
    const mode = cc.snapshot.mode;
    cStatus = 'snapshotting';
    const L0 = Math.min(tl.lastLsnAt(t0), cutLsn);
    const consistent = mode === 'consistent-cut';
    const keys = consistent ? liveKeys(tl, (k) => entryAtLsn(tl, k, L0)) : liveKeys(tl, (k) => entryAtTime(tl, k, t0));
    push(
      mkOp(t0, 'snapshot', 'start', 'pseudo.snapshot.start', { lsn: L0 }, `Inicia el snapshot ${mode} (intento ${attempt + 1}): posición registrada ${L0}, ${keys.length} fila(s)`, { ...cdelta({ snapshotLsn: L0 }), ctr: { snapshots: 1 } }, {
        detail: { mode, position: L0, rows: keys.length, attempt },
      }),
    );
    const interval = cc.snapshot.rowIntervalMs;
    let resumed = false;
    let interrupted = false;
    const step = (i: number, t: number): void => {
      if (sg !== snapGen) return;
      if (i >= keys.length) {
        endSnapshot(t, L0, resumed, emittedNow);
        return;
      }
      const key = keys[i];
      const entry = consistent && !resumed ? entryAtLsn(tl, key, L0) : entryAtTime(tl, key, t);
      if (entry && entry.row) {
        const ev = snapshotEvent(key, entry, t, L0);
        emittedNow.add(key);
        snapKeysAll.add(key);
        register(ev, t, 'snapshot', 'row', 'pseudo.snapshot.row', `Lee ${key} (importe ${entry.row.importe}) y emite ${ev.eventId} (r)`, {}, { version: [ev.version[0], ev.version[1]], readMode: consistent && !resumed ? 'consistente' : 'fuzzy' }, { rowsRead: 1 });
      } else {
        push(mkOp(t, 'snapshot', 'row', 'pseudo.snapshot.row', { key }, `Lee ${key}: la fila ya no existe en ese instante; no se emite evento`, {}));
      }
      if (attempt === 0 && !interrupted && cc.snapshot.interruptAfterRows !== null && i + 1 === cc.snapshot.interruptAfterRows) {
        interrupted = true;
        push(mkOp(t, 'snapshot', 'interrupt', 'pseudo.snapshot.interrupt', {}, `El snapshot se interrumpe tras ${i + 1} fila(s)`, { ctr: { snapshotInterruptions: 1 } }));
        const tr = t + cc.snapshot.restartDelayMs;
        if (cc.snapshot.onInterrupt === 'restart') {
          schedule(tr, 0, () => startSnapshot(tr, 1));
        } else {
          schedule(tr, 0, () => {
            if (sg !== snapGen) return;
            resumed = true;
            push(mkOp(tr, 'snapshot', 'resume', 'pseudo.snapshot.resume', {}, 'Reanuda el snapshot sin registrar un corte nuevo: las filas restantes se leen en otro instante', {}, { note: 'Reanudación incorrecta: mezcla filas de cortes distintos' }));
            schedule(tr + interval, 0, () => step(i + 1, tr + interval));
          });
        }
        return;
      }
      schedule(t + interval, 0, () => step(i + 1, t + interval));
    };
    schedule(t0 + interval, 0, () => step(0, t0 + interval));
  };

  const endSnapshot = (t: number, L0: number, resumed: boolean, emittedNow: ReadonlySet<string>): void => {
    const mode = cc.snapshot.mode;
    const Lstream = mode === 'fuzzy-from-end' || resumed ? Math.min(tl.lastLsnAt(t), cutLsn) : L0;
    const skip = lastCommitAtOrBefore(tl, Lstream);
    const from = restartLsnFor(skip, Lstream) - 1;
    // R4-01: el snapshot del nuevo corte reemplaza lo aplicado por intentos anteriores. Las claves que ya no existen en la
    // posición del nuevo corte reciben un borrado (con la versión de su eliminación) por la misma cola que las filas.
    const stale = [...snapKeysAll].filter((k) => !emittedNow.has(k)).sort();
    let purged = 0;
    for (const key of stale) {
      const entry = entryAtLsn(tl, key, Lstream);
      if (!entry || entry.row !== null) continue;
      const ev = cleanupEvent(key, entry, t, Lstream);
      purged++;
      register(ev, t, 'connector', 'emit', 'pseudo.connector.emit', `Reemplazo del snapshot: ${key} ya no existe en el nuevo corte (posición ${Lstream}); emite ${ev.eventId} (d) para retirarla del destino`, {}, { operation: 'd', version: [ev.version[0], ev.version[1]], reason: 'snapshot-reemplazo' });
    }
    for (const k of emittedNow) snapKeysAll.add(k);
    confirmed = skip;
    persisted = { offset: persisted.offset, commitLsn: Math.max(persisted.commitLsn, skip) };
    cStatus = 'streaming';
    push(
      mkOp(t, 'snapshot', 'end', 'pseudo.snapshot.end', { lsn: Lstream }, `Fin del snapshot: el streaming continúa desde la posición ${from + 1}`, { ...cdelta({ readLsn: from, snapshotLsn: Lstream, confirmedCommitLsn: skip, restartLsn: from + 1 }), cons: { checkpoint: persisted } }, {
        detail: { streamFrom: from + 1, skipCommitsUpTo: skip, mode, ...(purged > 0 ? { replacedKeys: purged } : {}) },
      }),
    );
    beginStreaming(t, from, skip);
  };

  // ───────────────────────── nuevo snapshot (recuperación) ─────────────────────────
  const doResnapshot = (t: number, why: string): void => {
    gen++;
    snapGen++;
    supersedeAll(t, why, false);
    blocked = false;
    const L = Math.min(tl.lastLsnAt(t), cutLsn);
    const keys = liveKeys(tl, (k) => entryAtLsn(tl, k, L));
    push(mkOp(t, 'snapshot', 'start', 'pseudo.snapshot.start', { lsn: L }, `Nuevo snapshot consistente en la posición ${L} (${why}): ${keys.length} fila(s)`, { ctr: { snapshots: 1, rowsRead: keys.length } }, { detail: { recovery: true, position: L, rows: keys.length } }));
    const prev = model.keyCount();
    model.clear();
    const meta: Array<{ commitLsn: number; commitAt: number }> = [];
    for (const k of keys) {
      const e = entryAtLsn(tl, k, L) as HistoryEntry;
      model.setRows(k, [toTargetRow(e.row as DbRow)]);
      model.lastVer.set(k, [e.commitLsn, e.seqInTx]);
      meta.push({ commitLsn: e.commitLsn, commitAt: e.commitAt });
    }
    model.seenIds.clear();
    model.seenPos.clear();
    model.inconsistent = false;
    const la = lastAppliedOf(meta, t);
    bestApplied = la ?? null;
    push(mkOp(t + 1, 'target', 'commit', 'sql.fullload.swap', {}, `Reemplaza el destino por el snapshot (${keys.length} fila(s)); reinicia metadatos y marcadores`, { tgt: { ...model.takePatch(), ...(la ? { lastApplied: la } : {}) }, ctr: { tgtInserted: keys.length, tgtDeleted: prev } }));
    const skip = lastCommitAtOrBefore(tl, L);
    confirmed = skip;
    confirmedHist.push(skip);
    persisted = { offset: offSeq, commitLsn: skip };
    done.prefix = offSeq;
    done.extra.clear();
    compPtr = completed.length;
    cStatusShown = 'running';
    const from = restartLsnFor(skip, L) - 1;
    cStatus = 'streaming';
    push(
      mkOp(t + 1, 'checkpoint', 'persist', 'pseudo.checkpoint.persist', { offset: offSeq }, `Checkpoint reiniciado en el offset ${offSeq} (commitLsn ${skip}) tras el nuevo snapshot`, {
        cons: { checkpoint: persisted, status: 'running' },
        conn: { status: cStatus, readLsn: from, confirmedCommitLsn: skip, restartLsn: from + 1, snapshotLsn: L },
        ctr: { checkpoints: 1 },
      }),
    );
    beginStreaming(t + 2, from, skip);
  };

  // ───────────────────────── consumidor ─────────────────────────
  const markDone = (offset: number): void => {
    if (offset === done.prefix + 1) done.prefix++;
    else if (offset > done.prefix) done.extra.add(offset);
  };

  const advanceCheckpoint = (): { cons: NonNullable<Delta['cons']>; conn: ConnPatch } | null => {
    while (done.extra.has(done.prefix + 1)) {
      done.extra.delete(done.prefix + 1);
      done.prefix++;
    }
    let conf = persisted.commitLsn;
    while (compPtr < completed.length && completed[compPtr].lastOffset <= done.prefix) {
      conf = Math.max(conf, completed[compPtr].commitLsn);
      compPtr++;
    }
    if (done.prefix === persisted.offset && conf === persisted.commitLsn) return null;
    persisted = { offset: done.prefix, commitLsn: conf };
    if (conf > confirmed) {
      confirmed = conf;
      if (confirmedHist.length === 0 || confirmedHist[confirmedHist.length - 1] < confirmed) confirmedHist.push(confirmed);
    }
    return {
      cons: { checkpoint: persisted, prematureCheckpoint: prematureOutstanding > 0 },
      conn: { confirmedCommitLsn: confirmed, restartLsn: restartLsnFor(confirmed, readLsn) },
    };
  };

  const persistCheckpoint = (t: number, premature: boolean): void => {
    const piece = advanceCheckpoint();
    if (!piece) return;
    push(
      mkOp(
        t,
        'checkpoint',
        'persist',
        'pseudo.checkpoint.persist',
        { offset: persisted.offset },
        `Persiste checkpoint: offset ${persisted.offset}, commitLsn ${persisted.commitLsn}; restartLsn ${piece.conn.restartLsn}${premature ? ' (PREMATURO: el efecto aún no está confirmado)' : ''}`,
        { cons: piece.cons, conn: piece.conn, ctr: { checkpoints: 1 } },
        { detail: { offset: persisted.offset, commitLsn: persisted.commitLsn, premature } },
      ),
    );
  };

  const precheck = (ev: ChangeEvent): { outcome: SkipOutcome; reason: string } | null => {
    if (kc.dedupPolicy === 'event-id' && model.seenIds.has(ev.eventId)) return { outcome: 'skipped-duplicate', reason: `eventId ${ev.eventId} ya visto` };
    if (kc.dedupPolicy === 'position' && model.seenPos.has(posKey(ev))) return { outcome: 'skipped-duplicate', reason: `posición (${ev.version[0]},${ev.version[1]}) ya aplicada para ${ev.businessKey}` };
    if (kc.applyPolicy === 'versioned-upsert' && !hooks.breakVersionCheck) {
      const last = model.lastVer.get(ev.businessKey);
      if (last) {
        const c = cmpVer(ev.version, last);
        if (c === 0) return { outcome: 'skipped-duplicate', reason: `versión (${last[0]},${last[1]}) ya aplicada` };
        if (c < 0) return { outcome: 'skipped-stale', reason: `versión (${ev.version[0]},${ev.version[1]}) < última aplicada (${last[0]},${last[1]})` };
      }
    }
    return null;
  };

  const skipOp = (entry: Entry, ev: ChangeEvent, outcome: SkipOutcome, reason: string, t: number, withCounters: boolean): void => {
    const delta: Delta = withCounters ? { ctr: { [outcome === 'skipped-duplicate' ? 'skippedDuplicate' : 'skippedStale']: 1 }, pend: [[ev.businessKey, -1]] } : {};
    push(
      mkOp(
        t,
        'consumer',
        outcome === 'skipped-duplicate' ? 'skip-duplicate' : 'skip-stale',
        'pseudo.consumer.skip',
        { offset: entry.offset, eventId: ev.eventId, key: ev.businessKey, ...(ev.transactionId ? { txId: ev.transactionId } : {}) },
        `Descarta ${ev.eventId} (offset ${entry.offset}): ${reason}`,
        delta,
        { detail: { delivery: entry.kind, reason } },
      ),
    );
  };

  const commitInfo = (ev: ChangeEvent): { commitLsn: number; commitAt: number } | null => {
    if (ev.operation === 'r') return ev.version[0] > 0 ? { commitLsn: ev.version[0], commitAt: ev.commitTime ?? 0 } : null;
    const info = ev.transactionId ? tl.txById.get(ev.transactionId) : undefined;
    return info && info.commitLsn !== null ? { commitLsn: info.commitLsn, commitAt: info.endAt } : null;
  };

  interface Skipped {
    entry: Entry;
    ev: ChangeEvent;
    outcome: SkipOutcome;
    reason: string;
  }

  /** Aplica una unidad (un evento o una transacción completa) al destino interno. */
  const applyUnit = (entries: Entry[]): { applied: Entry[]; skipped: Skipped[]; ctr: Record<string, number>; pend: Array<[string, number]>; info: Array<{ commitLsn: number; commitAt: number }> } => {
    const applied: Entry[] = [];
    const skipped: Skipped[] = [];
    const ctr: Record<string, number> = {};
    const pend: Array<[string, number]> = [];
    const info: Array<{ commitLsn: number; commitAt: number }> = [];
    const bump = (k: string, n = 1): void => {
      ctr[k] = (ctr[k] ?? 0) + n;
    };
    for (const entry of entries) {
      const ev = events[entry.offset - 1];
      const pre = precheck(ev);
      if (pre) {
        skipped.push({ entry, ev, outcome: pre.outcome, reason: pre.reason });
        bump(pre.outcome === 'skipped-duplicate' ? 'skippedDuplicate' : 'skippedStale');
        pend.push([ev.businessKey, -1]);
        continue;
      }
      const ad = adaptEvent(kc.schema, kc.knownSchemaVersion, ev);
      const key = ev.businessKey;
      const existing = model.rows.get(key);
      if (ev.operation === 'd' || (ad.ok && ad.row === null)) {
        if (existing) bump('tgtDeleted');
        model.setRows(key, null);
        if (kc.applyPolicy === 'versioned-upsert') {
          model.lastVer.set(key, ev.version);
          const mk: DeleteMarker = { version: ev.version, deletedAt: ev.commitTime ?? ev.modifiedAt };
          model.setMarker(key, mk);
        }
      } else if (ad.ok && ad.row) {
        let row: TargetRow = ad.row;
        if (ad.keepCliente) row = { ...row, cliente: existing && existing.length > 0 ? existing[0].cliente : null };
        if (kc.applyPolicy === 'append') {
          model.setRows(key, [...(existing ?? []), row]);
          bump('tgtInserted');
        } else {
          model.setRows(key, [row]);
          bump(existing ? 'tgtUpdated' : 'tgtInserted');
          if (kc.applyPolicy === 'versioned-upsert') {
            model.lastVer.set(key, ev.version);
            model.setMarker(key, null);
          }
        }
      }
      if (kc.dedupPolicy === 'event-id') model.seenIds.add(ev.eventId);
      if (kc.dedupPolicy === 'position') model.seenPos.add(posKey(ev));
      applied.push(entry);
      bump('applied');
      pend.push([key, -1]);
      if (ev.transactionId && tl.txById.get(ev.transactionId)?.outcome === 'rollback') bump('uncommittedApplied');
      const ci = commitInfo(ev);
      if (ci) info.push(ci);
    }
    return { applied, skipped, ctr, pend, info };
  };

  const maybeCrash = (point: 'before-target-commit' | 'after-target-commit' | 'between-events', evs: ChangeEvent[], t: number): boolean => {
    const c = kc.crash;
    if (!c || crashFired || c.at !== point) return false;
    const match =
      point === 'between-events'
        ? evs.some((e) => e.transactionId !== null && (c.txId === null || e.transactionId === c.txId) && e.transactionSequence === c.eventIndex)
        : c.txId === null || evs.some((e) => e.transactionId === c.txId);
    if (!match) return false;
    crashFired = true;
    doCrash(t, point);
    return true;
  };

  /** Todo lo que aún no tiene resultado terminal pasa a `superseded` (con su motivo). */
  const supersedeAll = (t: number, why: string, emitCrash: boolean, point?: string): void => {
    const lost: Entry[] = [...ready, ...inflight];
    for (const g of groups) {
      lost.push(...g.held);
      heldCount -= g.held.length;
      g.held = [];
      g.released = true;
    }
    for (const b of buffers.values()) lost.push(...b.entries);
    ready.length = 0;
    inflight = [];
    buffers.clear();
    cycleScheduled = false;
    const pend: Array<[string, number]> = lost.map((e) => [events[e.offset - 1].businessKey, -1]);
    if (lost.length > 0 || emitCrash) {
      const delta: Delta = { ctr: { superseded: lost.length }, pend };
      if (emitCrash) {
        delta.cons = { status: 'down' };
        delta.ctr = { ...delta.ctr, crashes: 1 };
      }
      push(
        mkOp(
          t,
          'consumer',
          emitCrash ? 'crash' : 'supersede',
          'pseudo.consumer.crash',
          {},
          emitCrash ? `Fallo del consumidor (${point}): se pierde lo que estaba en memoria (${lost.length} entrega(s) sustituida(s))` : `Se sustituyen ${lost.length} entrega(s) pendientes (${why})`,
          delta,
          { detail: { point: point ?? null, superseded: lost.length, offsets: lost.map((e) => e.offset) } },
        ),
      );
    }
  };

  const doCrash = (t: number, point: string): void => {
    consumerDown = true;
    cStatusShown = 'down';
    supersedeAll(t, 'fallo', true, point);
    const tr = t + (kc.crash as NonNullable<typeof kc.crash>).restartAfterMs;
    schedule(tr, 0, () => restartConsumer(tr));
  };

  const restartConsumer = (t: number): void => {
    consumerDown = false;
    cStatusShown = 'running';
    done.extra.clear();
    done.prefix = persisted.offset;
    push(mkOp(t, 'consumer', 'retry', 'pseudo.consumer.retry', {}, `El consumidor se reinicia y reanuda desde el checkpoint (offset ${persisted.offset})`, { cons: { status: 'running' } }));
    // R2-04: lo que llegó a la cola mientras el consumidor estaba caído se sustituye por la reentrega única y ordenada
    // desde el checkpoint (sin entregas dobles ni orden roto); lo retenido por un grupo de desorden se libera aparte.
    if (ready.length > 0) {
      const stale = ready.splice(0);
      push(
        mkOp(t, 'consumer', 'supersede', 'pseudo.consumer.crash', {}, `Se sustituyen ${stale.length} entrega(s) pendientes (reinicio: la cola se reconstruye desde el checkpoint)`, { ctr: { superseded: stale.length }, pend: stale.map((e) => [events[e.offset - 1].businessKey, -1] as [string, number]) }, {
          detail: { point: null, superseded: stale.length, offsets: stale.map((e) => e.offset) },
        }),
      );
    }
    const heldOffsets = new Set<number>();
    for (const g of groups) if (!g.released) for (const e of g.held) heldOffsets.add(e.offset);
    const pend: Array<[string, number]> = [];
    const offsets: number[] = [];
    for (let o = persisted.offset + 1; o <= offSeq; o++) {
      if (heldOffsets.has(o)) continue;
      ready.push({ offset: o, eventId: events[o - 1].eventId, kind: deliveredOnce.has(o) ? 'redelivery' : 'original' });
      pend.push([events[o - 1].businessKey, 1]);
      offsets.push(o);
    }
    if (offsets.length > 0) {
      push(
        mkOp(t, 'queue', 'redeliver', 'pseudo.queue.redeliver', { offset: offsets[0] }, `Reentrega ${offsets.length} evento(s) desde el offset ${offsets[0]} (entrega al menos una vez)`, { ctr: { deliveries: offsets.length, redeliveries: offsets.length }, pend }, {
          detail: { offsets: offsets as Json },
        }),
      );
    }
    wake(t);
  };

  const commitUnit = (entries: Entry[], t: number): void => {
    inflight = entries;
    const evs = entries.map((e) => events[e.offset - 1]);
    const policy = kc.checkpointPolicy;
    push(
      mkOp(
        t,
        'consumer',
        'apply',
        'pseudo.consumer.apply',
        { offset: entries[0].offset, eventId: evs[0].eventId, key: evs[0].businessKey, ...(evs[0].transactionId ? { txId: evs[0].transactionId } : {}) },
        `Decide aplicar ${entries.length} evento(s)${evs[0].transactionId ? ` de la transacción ${evs[0].transactionId}` : ''} en un commit del destino`,
        {},
        { detail: { offsets: entries.map((e) => e.offset) as Json } },
      ),
    );
    let premature = false;
    if (policy === 'before-commit') {
      entries.forEach((e) => markDone(e.offset));
      prematureOutstanding++;
      premature = true;
      persistCheckpoint(t, true);
    }
    if (maybeCrash('before-target-commit', evs, t)) return;
    const res = applyUnit(entries);
    entries.forEach((e) => markDone(e.offset));
    let cpPiece: ReturnType<typeof advanceCheckpoint> = null;
    if (policy === 'same-transaction') cpPiece = advanceCheckpoint();
    if (premature) prematureOutstanding--;
    inflight = [];
    if (res.applied.length > 0) {
      const la = advanceApplied(lastAppliedOf(res.info, t));
      const delta: Delta = { tgt: { ...model.takePatch(), ...(la ? { lastApplied: la } : {}) }, ctr: res.ctr, pend: res.pend };
      if (cpPiece) {
        delta.cons = { ...cpPiece.cons };
        delta.conn = cpPiece.conn;
        delta.ctr = { ...delta.ctr, checkpoints: 1 };
      }
      if (policy === 'before-commit') delta.cons = { ...delta.cons, prematureCheckpoint: prematureOutstanding > 0 };
      push(
        mkOp(
          t,
          'target',
          'commit',
          'sql.target.commit',
          { offset: res.applied[0].offset, eventId: events[res.applied[0].offset - 1].eventId, key: events[res.applied[0].offset - 1].businessKey, ...(evs[0].transactionId ? { txId: evs[0].transactionId } : {}) },
          `COMMIT en el destino: ${res.applied.length} evento(s) aplicado(s)${cpPiece ? `; checkpoint en el mismo commit (offset ${persisted.offset})` : ''}`,
          delta,
          { detail: { offsets: res.applied.map((e) => e.offset) as Json, eventIds: res.applied.map((e) => e.eventId) as Json } },
        ),
      );
      for (const s of res.skipped) skipOp(s.entry, s.ev, s.outcome, s.reason, t, false);
    } else {
      res.skipped.forEach((s, i) => {
        skipOp(s.entry, s.ev, s.outcome, s.reason, t, false);
        if (i === 0) {
          const first = out[out.length - 1];
          first.delta.ctr = res.ctr;
          first.delta.pend = res.pend;
          // R2-02: con todo el lote obsoleto el checkpoint `same-transaction` también avanza (y se emite su delta).
          if (cpPiece) {
            first.delta.cons = { ...first.delta.cons, ...cpPiece.cons };
            first.delta.conn = cpPiece.conn;
            first.delta.ctr = { ...first.delta.ctr, checkpoints: 1 };
          }
        }
      });
    }
    if (policy === 'after-commit') {
      if (maybeCrash('after-target-commit', evs, t)) return;
      persistCheckpoint(t, false);
    } else if (maybeCrash('after-target-commit', evs, t)) return;
    maybeCrash('between-events', evs, t);
  };

  const ensureBuf = (txId: string, size: number): Buf => {
    let b = buffers.get(txId);
    if (!b) buffers.set(txId, (b = { size, entries: [], skipped: new Set<number>() }));
    return b;
  };

  const handle = (entry: Entry, t: number): void => {
    const ev = events[entry.offset - 1];
    const key = ev.businessKey;
    inflight = [entry];
    const dd: Delta = { ctr: { delivered: 1 } };
    if (cStatusShown !== 'running') {
      cStatusShown = 'running';
      dd.cons = { status: 'running' };
    }
    push(mkOp(t, 'queue', 'deliver', 'pseudo.queue.deliver', { offset: entry.offset, eventId: ev.eventId, key, ...(ev.transactionId ? { txId: ev.transactionId } : {}) }, `Entrega ${ev.eventId} (offset ${entry.offset}, ${entry.kind})`, dd, { detail: { delivery: entry.kind } }));
    deliveredOnce.add(entry.offset);
    const ad = adaptEvent(kc.schema, kc.knownSchemaVersion, ev);
    if (!ad.ok) {
      blocked = true;
      cStatusShown = 'blocked';
      inflight = [];
      push(
        mkOp(t, 'consumer', 'reject', 'pseudo.consumer.reject', { offset: entry.offset, eventId: ev.eventId, key }, `Rechaza ${ev.eventId}: ${ad.reason}; la replicación se bloquea y el checkpoint no avanza`, { ctr: { rejected: 1 }, pend: [[key, -1]], cons: { status: 'blocked' } }, {
          detail: { delivery: entry.kind, reason: ad.reason },
        }),
      );
      return;
    }
    const atomic = kc.txBoundary === 'atomic' && ev.transactionId !== null && ev.transactionSize !== null;
    const pre = precheck(ev);
    if (pre) {
      inflight = [];
      let completeBuf: Buf | null = null;
      if (atomic) {
        const b = ensureBuf(ev.transactionId as string, ev.transactionSize as number);
        const inBuffer = b.entries.some((e) => e.eventId === ev.eventId);
        if (!inBuffer) b.skipped.add(entry.offset);
        if (!inBuffer && b.entries.length > 0 && haveOf(b) >= b.size) completeBuf = b;
        else if (!inBuffer && b.entries.length === 0 && b.skipped.size >= b.size) buffers.delete(ev.transactionId as string);
        skipOp(entry, ev, pre.outcome, pre.reason, t, true);
        if (!inBuffer) markDone(entry.offset);
      } else {
        skipOp(entry, ev, pre.outcome, pre.reason, t, true);
        markDone(entry.offset);
      }
      if (completeBuf) {
        buffers.delete(ev.transactionId as string);
        commitUnit(completeBuf.entries, t);
      } else persistCheckpoint(t, false);
      return;
    }
    if (atomic) {
      const b = ensureBuf(ev.transactionId as string, ev.transactionSize as number);
      b.entries.push(entry);
      inflight = [];
      const complete = haveOf(b) >= b.size;
      push(
        mkOp(t, 'consumer', 'buffer', 'pseudo.consumer.buffer', { offset: entry.offset, eventId: ev.eventId, key, txId: ev.transactionId as string }, `Retiene ${ev.eventId} en el búfer de ${ev.transactionId} (${haveOf(b)}/${b.size})`, {}, {
          detail: { delivery: entry.kind },
        }),
      );
      if (complete) {
        buffers.delete(ev.transactionId as string);
        commitUnit(b.entries, t);
      } else maybeCrash('between-events', [ev], t);
      return;
    }
    commitUnit([entry], t);
  };

  const cycle = (t: number): void => {
    cycleScheduled = false;
    if (consumerDown || blocked) return;
    let budget = kc.capacity;
    while (budget > 0 && ready.length > 0 && !blocked && !consumerDown) {
      const entry = ready.shift() as Entry;
      budget--;
      handle(entry, t);
    }
    if (!blocked && !consumerDown && ready.length > 0) {
      cycleScheduled = true;
      const tn = t + kc.cycleMs;
      schedule(tn, 1, () => cycle(tn));
    }
  };

  // ───────────────────────── arranque ─────────────────────────
  if (cc.snapshot.mode === 'none') {
    schedule(0, 0, () => beginStreaming(0, 0, 0));
  } else {
    const t0 = cc.snapshot.startAt;
    schedule(t0, 0, () => startSnapshot(t0, 0));
  }
  if (cc.restart) {
    const tr = cc.restart.at;
    const n = cc.restart.rewindTransactions;
    schedule(tr, 0, () => {
      if (cStatus !== 'streaming' && cStatus !== 'disconnected') return;
      const idx = confirmedHist.length - 1 - n;
      const conf = idx >= 0 ? confirmedHist[idx] : 0;
      const needed = restartLsnFor(conf, readLsn);
      const first = retained(tr);
      if (needed < first && !hooks.breakGapDetection) {
        recoveryRequired(tr, needed, first);
        return;
      }
      cStatus = 'streaming';
      push(
        mkOp(tr, 'connector', 'restart', 'pseudo.connector.restart', { lsn: needed }, `El conector se reinicia desde un checkpoint anterior (commitLsn ${conf}) y vuelve a leer desde ${needed}: re-captura con eventId nuevos`, cdelta({ readLsn: needed - 1, restartLsn: needed }), {
          detail: { restartFrom: needed, rewoundConfirmed: conf, rewindTransactions: n },
        }),
      );
      beginStreaming(tr, needed - 1, conf);
    });
  }
  if (cc.resnapshotAt !== null) {
    const tr = cc.resnapshotAt;
    schedule(tr, 0, () => doResnapshot(tr, 'a petición del operador'));
  }
  if (cfg.manualTargetEdit) {
    const edit = cfg.manualTargetEdit;
    schedule(edit.at, 1, () => push(manualEditOp(model, edit)));
  }
  let guard = 0;
  for (let task = heap.pop(); task; task = heap.pop()) {
    if (++guard > MAX_TASKS) throw new Error('CDC: límite de tareas excedido');
    task.fn();
  }
  return [...retentionChecks].sort((a, b) => a - b);
}
