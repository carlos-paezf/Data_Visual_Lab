import { describe, expect, it } from 'vitest';
import { createStepPlayback } from '../src/shared/playback/stepPlayback';
import {
  ABORTED_SCRIPT, BASE_SCRIPT, CODE_REFS, KEYFRAME_EVERY, INCIDENTS, LAB_DEFAULTS, SCRIPTS, buildTimeline, consumerLog, generateScript, isUncommitted, metricsAt, reconcile, replayState,
  retainedFromAtRun, runScenario, stateAt, validateConfig, validateScript,
} from '../src/simulations/change-data-capture/domain';
import type { PipelineConfig, SourceScript } from '../src/simulations/change-data-capture/domain';
import { CDC, endState, expectedOf, finalRecon, go, opsOf, targetSummary } from './cdc-helpers';

type RunT = ReturnType<typeof go>['run'];
const lsns = (run: RunT, txId: string) => run.log.filter((r) => r.txId === txId).map((r) => r.lsn);

function labRun(over: Record<string, number>) {
  const p = { ...LAB_DEFAULTS, ...over };
  const script = generateScript(p);
  return { script, run: runScenario(script, { strategy: 'log-cdc' }) };
}

describe('resultados canónicos derivados del motor', () => {
  it('Full Load correcto: 5 filas, 290000 COP, coincide con el confirmado', () => {
    const { script, run } = go('base', { strategy: 'full-load' });
    expect(targetSummary(run)).toMatchObject({ rows: 5, sum: 290000 });
    expect(finalRecon(script, run).counts).toMatchObject({ match: 5, missing: 0, extra: 0, different: 0 });
  });

  it('incremental base (upsert, deleteHandling none): 6 filas, 365000 COP, divergencia 75000 con T003 extra', () => {
    const { script, run } = go('base', { strategy: 'incremental' });
    expect(targetSummary(run)).toMatchObject({ rows: 6, sum: 365000 });
    const rec = finalRecon(script, run);
    expect(rec.aggregates?.diffCOP).toBe(75000);
    expect(rec.rows.filter((r) => r.status === 'extra').map((r) => r.key)).toEqual(['T003']);
  });

  it('CDC correcto: 5 filas, 290000 COP', () => {
    const { script, run } = go('base', CDC);
    expect(targetSummary(run)).toMatchObject({ rows: 5, sum: 290000 });
    expect(finalRecon(script, run).counts).toMatchObject({ match: 5 });
  });

  it('C104 produce 2 eventos de una misma transacción, con tamaño 2 y el mismo commitTime', () => {
    const { run } = go('base', CDC);
    const evs = run.events.filter((e) => e.transactionId === 'C104');
    expect(evs).toHaveLength(2);
    expect(evs.map((e) => e.transactionSequence)).toEqual([1, 2]);
    expect(new Set(evs.map((e) => e.transactionSize))).toEqual(new Set([2]));
    expect(new Set(evs.map((e) => e.commitTime))).toEqual(new Set([42000]));
    expect(evs[1].offset).toBe(evs[0].offset + 1);
  });

  it('A13: LSN del guion base sin A201', () => {
    const { run } = go('base', CDC);
    expect(lsns(run, 'C101')).toEqual([1, 2, 3]);
    expect(lsns(run, 'C102')).toEqual([4, 5, 6]);
    expect(lsns(run, 'C103')).toEqual([7, 8, 9]);
    expect(lsns(run, 'C104')).toEqual([10, 11, 12, 13]);
    expect(run.log.map((r) => r.type).slice(9)).toEqual(['BEGIN', 'UPDATE', 'INSERT', 'COMMIT']);
  });

  it('A13: LSN del guion con A201', () => {
    const { run } = go('aborted', CDC);
    expect(lsns(run, 'A201')).toEqual([7, 8, 9]);
    expect(run.log.filter((r) => r.txId === 'A201').map((r) => r.type)).toEqual(['BEGIN', 'UPDATE', 'ROLLBACK']);
    expect(lsns(run, 'C103')).toEqual([10, 11, 12]);
    expect(lsns(run, 'C104')).toEqual([13, 14, 15, 16]);
  });

  it('A201 no altera el origen ni el destino con commit-only; sus sentencias sí están en el log', () => {
    const a = go('base', CDC);
    const b = go('aborted', CDC);
    expect(endState(b.run).source.rows).toEqual(endState(a.run).source.rows);
    expect(endState(b.run).target.rows).toEqual(endState(a.run).target.rows);
    expect(b.run.events.some((e) => e.transactionId === 'A201')).toBe(false);
    expect(b.run.log.some((r) => r.txId === 'A201' && r.type === 'UPDATE')).toBe(true);
    expect(opsOf(b.run, 'connector.discard').some((o) => o.refs.txId === 'A201')).toBe(true);
  });

  it('as-read aplica 99000 en T007 y lo marca como uncommitted (marca calculada, no mutada)', () => {
    const { script, run } = go('aborted', { strategy: 'log-cdc', connector: { emitMode: 'as-read' } });
    expect(endState(run).target.rows.T007[0].importe).toBe(99000);
    const rec = finalRecon(script, run);
    expect(rec.rows.find((r) => r.key === 'T007')?.status).toBe('different');
    const ev = run.events.find((e) => e.transactionId === 'A201');
    expect(ev).toBeDefined();
    expect(isUncommitted(run, ev!.eventId)).toBe(true);
    expect(Object.isFrozen(ev)).toBe(true);
    expect(ev!.commitTime).toBeNull();
    expect(ev!.transactionSize).toBeNull();
  });

  it('el trigger converge (captura los DELETE) y escribe de más en el origen', () => {
    const { script, run } = go('base', { strategy: 'trigger' });
    expect(finalRecon(script, run).counts).toMatchObject({ match: 5, extra: 0 });
    expect(endState(run).counters.triggerWrites).toBe(5);
  });
});

describe('origen: columnas, versiones y log', () => {
  it('estado inicial: 4 filas, 280000 COP, updated_at 1000/2000/3000/7000, row_version 1', () => {
    const tl = buildTimeline(BASE_SCRIPT, { appSkipsUpdatedAt: [] }, 42000);
    expect(tl.initialRows.map((r) => [r.txn, r.updated_at, r.row_version])).toEqual([
      ['T001', 1000, 1],
      ['T002', 2000, 1],
      ['T003', 3000, 1],
      ['T007', 7000, 1],
    ]);
    expect(tl.initialRows.reduce((s, r) => s + r.importe, 0)).toBe(280000);
  });

  it('row_version es por fila (+1 por UPDATE, 1 tras reinsertar) y change_seq es global y se asigna por sentencia', () => {
    const { run } = go('reinsert', CDC);
    const t003 = run.log.filter((r) => r.key === 'T003');
    expect(t003.map((r) => r.after?.row_version ?? null)).toEqual([2, null, 1]);
    const seqs = run.log.filter((r) => r.changeSeq !== null).map((r) => r.changeSeq);
    expect(seqs).toEqual([...seqs].sort((a, b) => (a as number) - (b as number)));
    expect(new Set(seqs).size).toBe(seqs.length);
  });

  it('A201 consume change_seq aunque aborte (hueco observable)', () => {
    const { run } = go('aborted', CDC);
    expect(run.log.find((r) => r.txId === 'A201' && r.type === 'UPDATE')?.changeSeq).toBe(3);
    expect(run.log.find((r) => r.txId === 'C103' && r.type === 'DELETE')?.changeSeq).toBe(4);
  });

  it('el estado confirmado del origen cambia solo en COMMIT', () => {
    const { run } = go('base', CDC);
    const idx = (id: string) => run.operations.findIndex((o) => `${o.actor}.${o.kind}` === id);
    const ins = idx('source.insert');
    expect(endState(run).source.rows.T008.importe).toBe(20000);
    expect(stateAt(run, ins + 1).source.rows.T008).toBeUndefined();
    const commit = idx('source.commit');
    expect(stateAt(run, commit + 1).source.rows.T008.importe).toBe(20000);
  });

  it('touchUpdatedAt=false y appSkipsUpdatedAt conservan updated_at', () => {
    const script: SourceScript = {
      ...BASE_SCRIPT,
      id: 'touch',
      transactions: [{ txId: 'U1', statements: [{ kind: 'update', at: 5000, key: 'T001', set: { importe: 1 }, touchUpdatedAt: false }, { kind: 'update', at: 5001, key: 'T002', set: { importe: 2 } }], outcome: 'commit', endAt: 6000 }],
    };
    const tl = buildTimeline(script, { appSkipsUpdatedAt: [] }, 6000);
    expect(tl.log.find((r) => r.key === 'T001' && r.type === 'UPDATE')?.after?.updated_at).toBe(1000);
    expect(tl.log.find((r) => r.key === 'T002' && r.type === 'UPDATE')?.after?.updated_at).toBe(5001);
    const tl2 = buildTimeline(script, { appSkipsUpdatedAt: ['U1'] }, 6000);
    expect(tl2.log.find((r) => r.key === 'T002' && r.type === 'UPDATE')?.after?.updated_at).toBe(2000);
  });

  it('el corte {at} se traduce a la última posición del log con at ≤ cut', () => {
    const tl = buildTimeline(BASE_SCRIPT, { appSkipsUpdatedAt: [] }, 25000);
    expect(tl.cutLsn).toBe(6);
    const { run } = go('base', { strategy: 'log-cdc', cut: { at: 25000 } });
    expect(run.cut).toEqual({ at: 25000, lsn: 6 });
    expect(targetSummary(run).sum).toBe(315000);
  });
});

describe('validateScript (A4)', () => {
  const base = (): SourceScript => JSON.parse(JSON.stringify(BASE_SCRIPT));
  it('acepta los guiones del catálogo', () => {
    for (const s of Object.values(SCRIPTS)) expect(validateScript(s)).toEqual({ valid: true, errors: [] });
  });
  it('rechaza dos transacciones abiertas que escriben la misma clave', () => {
    const s = base();
    s.transactions = [
      { txId: 'X1', statements: [{ kind: 'update', at: 100, key: 'T001', set: { importe: 1 } }], outcome: 'commit', endAt: 300 },
      { txId: 'X2', statements: [{ kind: 'update', at: 200, key: 'T001', set: { importe: 2 } }], outcome: 'commit', endAt: 400 },
    ];
    const v = validateScript(s);
    expect(v.valid).toBe(false);
    expect(v.errors.join(' ')).toMatch(/concurrentes escriben la misma clave T001/);
  });
  it('acepta transacciones consecutivas sobre la misma clave (intervalos semiabiertos)', () => {
    const s = base();
    s.transactions = [
      { txId: 'X1', statements: [{ kind: 'update', at: 100, key: 'T001', set: { importe: 1 } }], outcome: 'commit', endAt: 300 },
      { txId: 'X2', statements: [{ kind: 'update', at: 300, key: 'T001', set: { importe: 2 } }], outcome: 'commit', endAt: 400 },
    ];
    expect(validateScript(s).valid).toBe(true);
  });
  it('rechaza dos transacciones con el mismo endAt', () => {
    const s = base();
    s.transactions = [s.transactions[0], { ...s.transactions[1], endAt: s.transactions[0].endAt }, ...s.transactions.slice(2)];
    expect(validateScript(s).errors.join(' ')).toMatch(/mismo endAt/);
  });
  it('rechaza sentencias fuera de [beginAt, endAt)', () => {
    const s = base();
    (s.transactions[0] as { endAt: number }).endAt = 10_000; // = at de la sentencia
    expect(validateScript(s).errors.join(' ')).toMatch(/fuera de \[beginAt, endAt\)/);
  });
  it('rechaza UPDATE/DELETE de claves inexistentes e INSERT de claves existentes', () => {
    const s = base();
    s.transactions = [{ txId: 'X1', statements: [{ kind: 'update', at: 1, key: 'NOPE', set: { importe: 1 } }, { kind: 'insert', at: 2, row: { txn: 'T001', cliente: 'C', importe: 1 } }], outcome: 'commit', endAt: 10 }];
    const e = validateScript(s).errors.join(' ');
    expect(e).toMatch(/UPDATE de clave inexistente NOPE/);
    expect(e).toMatch(/INSERT de clave ya existente T001/);
  });
  it('considera lo escrito por la propia transacción (borrar y reinsertar la misma clave es válido)', () => {
    const s = base();
    s.transactions = [{ txId: 'X1', statements: [{ kind: 'delete', at: 1, key: 'T001' }, { kind: 'insert', at: 2, row: { txn: 'T001', cliente: 'C', importe: 1 } }, { kind: 'update', at: 3, key: 'T001', set: { importe: 5 } }], outcome: 'commit', endAt: 10 }];
    expect(validateScript(s).valid).toBe(true);
    const s2 = base();
    s2.transactions = [{ txId: 'X1', statements: [{ kind: 'delete', at: 1, key: 'T001' }, { kind: 'update', at: 2, key: 'T001', set: { importe: 5 } }], outcome: 'commit', endAt: 10 }];
    expect(validateScript(s2).valid).toBe(false);
  });
  it('una transacción abortada no crea claves para las siguientes', () => {
    const s = base();
    s.transactions = [
      { txId: 'X1', statements: [{ kind: 'insert', at: 1, row: { txn: 'N1', cliente: 'C', importe: 1 } }], outcome: 'rollback', endAt: 10 },
      { txId: 'X2', statements: [{ kind: 'update', at: 20, key: 'N1', set: { importe: 5 } }], outcome: 'commit', endAt: 30 },
    ];
    expect(validateScript(s).valid).toBe(false);
  });
});

describe('invariantes I1–I19', () => {
  // Reconstrucción independiente del confirmado a una posición L a partir SOLO del log del Run.
  const confirmedFromLog = (run: RunT, L: number, script: SourceScript): Map<string, number> => {
    const m = new Map<string, number>(script.initial.map((r) => [r.txn, r.importe]));
    const pending = new Map<string, Array<{ key: string; after: number | null }>>();
    for (const r of run.log) {
      if (r.lsn > L) break;
      if (r.type === 'BEGIN') pending.set(r.txId, []);
      else if (r.type === 'COMMIT') for (const c of pending.get(r.txId) ?? []) c.after === null ? m.delete(c.key) : m.set(c.key, c.after);
      else if (r.type !== 'ROLLBACK') pending.get(r.txId)?.push({ key: r.key as string, after: r.after ? r.after.importe : null });
    }
    return m;
  };

  it('I1: el snapshot consistente coincide con el confirmado del origen en su corte', () => {
    for (const startAt of [0, 9000, 10600, 15000, 25000, 31000, 45000]) {
      const { script, run } = go('aborted', { strategy: 'log-cdc', connector: { snapshot: { startAt } } });
      const L = run.operations.find((o) => o.actor === 'snapshot' && o.kind === 'start')!.refs.lsn!;
      const rows = new Map<string, number>();
      for (const e of run.events.filter((x) => x.operation === 'r')) rows.set(e.businessKey, e.after!.importe as number);
      expect([...rows.entries()].sort()).toEqual([...confirmedFromLog(run, L, script).entries()].sort());
      expect(run.events.filter((x) => x.operation === 'r').every((x) => x.snapshotLsn === L && x.logPosition === null)).toBe(true);
    }
  });

  it('I2a: una transacción abortada no altera el estado confirmado del origen (en ninguna posición)', () => {
    const a = go('base', CDC).run;
    const b = go('aborted', CDC).run;
    const afterRollback = b.operations.findIndex((o) => o.actor === 'source' && o.kind === 'rollback');
    const beforeBegin = b.operations.findIndex((o) => o.actor === 'source' && o.kind === 'begin' && o.refs.txId === 'A201');
    expect(stateAt(b, afterRollback + 1).source.rows).toEqual(stateAt(b, beforeBegin).source.rows);
    expect(endState(b).source.rows).toEqual(endState(a).source.rows);
  });

  it('I2b: con commit-only la transacción abortada no produce eventos ni efectos en el destino', () => {
    const { run } = go('aborted', CDC);
    expect(run.events.filter((e) => e.transactionId === 'A201')).toHaveLength(0);
    expect(run.operations.some((o) => o.actor === 'target' && o.refs.txId === 'A201')).toBe(false);
    expect(endState(run).target.rows.T007[0].importe).toBe(55000);
  });

  it('I3: el CDC correcto converge al confirmado con todos los eventos entregados', () => {
    for (const id of ['base', 'aborted', 'hotkey', 'reinsert', 'long-tx']) {
      const { script, run } = go(id, CDC);
      const rec = finalRecon(script, run);
      expect(rec.counts?.match, id).toBe(rec.aggregates!.expectedRows);
      expect(rec.rows.filter((r) => r.status !== 'match')).toEqual([]);
    }
  });

  it('I4: un evento duplicado no altera el resultado bajo versioned-upsert o dedup por posición', () => {
    const ref = endState(go('base', CDC).run).target.rows;
    for (const consumer of [{ applyPolicy: 'versioned-upsert' }, { applyPolicy: 'blind-upsert', dedupPolicy: 'position' }, { applyPolicy: 'append', dedupPolicy: 'position' }] as const) {
      const dup = go('base', { strategy: 'log-cdc', queue: { duplicateOffsets: [1, 5, 8, 9] }, consumer: { ...consumer } });
      expect(opsOf(dup.run, 'queue.duplicate')).toHaveLength(4);
      if (consumer.applyPolicy !== 'append') expect(endState(dup.run).target.rows).toEqual(ref);
      const nodup = go('base', { strategy: 'log-cdc', consumer: { ...consumer } });
      expect(endState(dup.run).target.rows).toEqual(endState(nodup.run).target.rows);
      expect(consumerLog(dup.run).filter((e) => e.outcome === 'skipped-duplicate')).toHaveLength(4);
    }
  });

  it('I5: bajo after-commit/same-transaction un checkpoint nunca acredita un offset sin efecto confirmado; before-commit lo marca como prematuro', () => {
    for (const policy of ['after-commit', 'same-transaction'] as const) {
      const { run } = go('aborted', { strategy: 'log-cdc', queue: { duplicateOffsets: [6] }, consumer: { checkpointPolicy: policy, crash: { at: 'after-target-commit', txId: 'C102' } } });
      for (const op of run.operations) {
        const cp = op.delta.cons?.checkpoint;
        if (!cp) continue;
        const before = consumerLog(run, op.index);
        for (let o = 1; o <= cp.offset; o++) {
          expect(before.some((e) => e.offset === o && ['applied', 'skipped-duplicate', 'skipped-stale'].includes(e.outcome)), `${policy} offset ${o} en op ${op.index}`).toBe(true);
        }
      }
    }
    const { script, run } = go('base', { strategy: 'log-cdc', consumer: { checkpointPolicy: 'before-commit', crash: { at: 'before-target-commit', txId: 'C102' } } });
    const persisted = opsOf(run, 'checkpoint.persist').filter((o) => o.detail?.premature === true);
    expect(persisted.length).toBeGreaterThan(0);
    expect(endState(run).consumer.prematureCheckpoint).toBe(true);
    expect(finalRecon(script, run).rows.find((r) => r.key === 'T002')?.status).toBe('different');
  });

  it('I6: el conector no avanza sobre un hueco irrecuperable: recovery-required, sin eventos posteriores', () => {
    const { script, run } = go('base', { strategy: 'log-cdc', disconnect: { from: 15000, to: 45000 }, retention: { keepLast: 3 } });
    const rr = opsOf(run, 'connector.recovery-required');
    expect(rr).toHaveLength(1);
    expect(rr[0].detail).toMatchObject({ needed: 4, firstAvailable: 11 });
    expect(run.operations.filter((o) => o.index > rr[0].index && o.actor === 'connector' && ['emit', 'read'].includes(o.kind))).toEqual([]);
    expect(endState(run).connector.status).toBe('recovery-required');
    expect(Math.max(...run.events.map((e) => e.logPosition ?? 0))).toBeLessThan(4);
    const rec = finalRecon(script, run);
    expect(rec.verdict).toBe('not-evaluable');
  });

  it('I7: una eliminación confirmada y aplicada retira la clave, salvo reinserción posterior confirmada', () => {
    const { run } = go('reinsert', { strategy: 'log-cdc', cut: { at: 45000 } });
    expect(endState(run).target.rows.T003).toBeUndefined();
    const full = go('reinsert', CDC).run;
    expect(endState(full).target.rows.T003).toEqual([{ cliente: 'C09', importe: 30000, rowVersion: 1 }]);
  });

  it('I8: bajo versioned-upsert o blind-upsert hay a lo sumo una fila por clave en toda posición', () => {
    for (const applyPolicy of ['versioned-upsert', 'blind-upsert'] as const) {
      const { run } = go('hotkey', { strategy: 'log-cdc', queue: { duplicateOffsets: [3, 6], reorderOffsets: [5, 7] }, consumer: { applyPolicy } });
      for (let k = 0; k <= run.operations.length; k += 3) {
        for (const rows of Object.values(stateAt(run, k).target.rows)) expect(rows.length).toBeLessThanOrEqual(1);
      }
    }
    const app = go('base', { strategy: 'log-cdc', consumer: { applyPolicy: 'append' } }).run;
    expect(Object.values(endState(app).target.rows).some((r) => r.length > 1)).toBe(true);
  });

  it('I9: con txBoundary=atomic cada commit del destino contiene exactamente transacciones de origen completas', () => {
    const { run } = go('aborted', { strategy: 'log-cdc', queue: { reorderOffsets: [8, 9], duplicateOffsets: [8] } });
    const commits = opsOf(run, 'target.commit').filter((o) => o.detail?.offsets);
    let multi = 0;
    for (const c of commits) {
      const evs = (c.detail!.offsets as number[]).map((o) => run.events[o - 1]);
      const byTx = new Map<string, number>();
      for (const e of evs) if (e.transactionId) byTx.set(e.transactionId, (byTx.get(e.transactionId) ?? 0) + 1);
      for (const [tx, n] of byTx) {
        const size = run.events.find((e) => e.transactionId === tx)!.transactionSize!;
        expect(n, `commit ${c.index} tx ${tx}`).toBe(size);
        if (size > 1) multi++;
      }
    }
    expect(multi).toBeGreaterThan(0);
    const pe = go('base', { strategy: 'log-cdc', consumer: { txBoundary: 'per-event' } }).run;
    expect(opsOf(pe, 'target.commit').filter((o) => o.refs.txId === 'C104')).toHaveLength(2);
  });

  it('I10: bajo versioned-upsert un evento con versión ≤ la última aplicada no modifica el destino', () => {
    const { run } = go('hotkey', { strategy: 'log-cdc', queue: { reorderOffsets: [6, 7], duplicateOffsets: [5] } });
    const stale = run.operations.filter((o) => o.actor === 'consumer' && (o.kind === 'skip-stale' || o.kind === 'skip-duplicate'));
    expect(stale.length).toBeGreaterThan(0);
    for (const o of stale) expect(stateAt(run, o.index).target.rows).toEqual(stateAt(run, o.index - 1).target.rows);
    expect(opsOf(run, 'consumer.skip-stale')).toHaveLength(1);
  });

  it('I11: stateAt(run, k) = reproducir k operaciones desde el inicio, para todo k', () => {
    const { run } = go('aborted', { strategy: 'log-cdc', queue: { duplicateOffsets: [2] }, consumer: { crash: { at: 'after-target-commit', txId: 'C102' } } });
    expect(run.operations.length).toBeGreaterThan(50);
    for (let k = 0; k <= run.operations.length; k++) expect(stateAt(run, k)).toEqual(replayState(run, k));
  });

  it('I11 (keyframes): con más de 512 operaciones, stateAt cruza keyframes y coincide con la reproducción completa', () => {
    const lab = labRun({ operations: 300, initialRecords: 30 });
    expect(lab.run.operations.length).toBeGreaterThan(2 * KEYFRAME_EVERY);
    expect(lab.run.keyframes.length).toBeGreaterThan(2);
    for (const k of [0, 1, 255, 256, 257, 511, 512, 513, lab.run.operations.length - 1, lab.run.operations.length]) expect(stateAt(lab.run, k)).toEqual(replayState(lab.run, k));
  });

  it('I12: stateAt es función pura de (run, k); distintas velocidades dan el mismo estado en la misma posición', () => {
    const { run } = go('aborted', CDC);
    const before = JSON.stringify(run);
    const a = stateAt(run, 20);
    stateAt(run, 70);
    expect(stateAt(run, 20)).toEqual(a);
    const snap = (speed: number) => {
      const pb = createStepPlayback({ steps: run.operations.length, intervalMs: 100, capabilities: { speeds: [1, 2, 4] } });
      pb.setSpeed(speed);
      pb.play();
      let guard = 0;
      while (pb.getSnapshot().position < 20 && guard++ < 10000) pb.tick(10, 10);
      pb.seek(20);
      return stateAt(run, pb.getSnapshot().position);
    };
    expect(snap(1)).toEqual(snap(4));
    expect(snap(2)).toEqual(a);
    expect(JSON.stringify(run)).toBe(before);
  });

  it('I13: el Run es serializable a JSON, sin Map ni Date, y reproducible con la misma configuración', () => {
    const cfg: PipelineConfig = { strategy: 'log-cdc', queue: { duplicateOffsets: [3], reorderOffsets: [6, 7] }, consumer: { crash: { at: 'before-target-commit', txId: 'C102' } } };
    const a = JSON.stringify(go('hotkey', cfg).run);
    const b = JSON.stringify(go('hotkey', cfg).run);
    expect(a).toBe(b);
    expect(a).not.toMatch(/\[object |"Invalid Date"/);
    const parsed = JSON.parse(a);
    expect(JSON.stringify(parsed)).toBe(a);
    const walk = (v: unknown): void => {
      expect(v instanceof Map || v instanceof Set || v instanceof Date).toBe(false);
      if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(go('hotkey', cfg).run);
  });

  it('I14: guion, log, eventos y operaciones están congelados; la retención es una función de t', () => {
    expect(Object.isFrozen(BASE_SCRIPT)).toBe(true);
    expect(Object.isFrozen(BASE_SCRIPT.transactions[0].statements)).toBe(true);
    const { run } = go('base', { strategy: 'log-cdc', retention: { keepLast: 2 } });
    expect(Object.isFrozen(run.log) && Object.isFrozen(run.log[0]) && Object.isFrozen(run.log[1].after ?? {})).toBe(true);
    expect(Object.isFrozen(run.events) && Object.isFrozen(run.events[0]) && Object.isFrozen(run.events[0].after)).toBe(true);
    expect(Object.isFrozen(run.operations) && Object.isFrozen(run.operations[0]) && Object.isFrozen(run.operations[0].delta)).toBe(true);
    expect(() => {
      (run.events[0] as { eventId: string }).eventId = 'x';
    }).toThrow();
    const before = JSON.stringify(run.log) + JSON.stringify(run.events);
    expect(retainedFromAtRun(run, 0)).toBe(1);
    expect(retainedFromAtRun(run, 45000)).toBe(12);
    expect(retainedFromAtRun(run, 10500)).toBe(2);
    expect(JSON.stringify(run.log) + JSON.stringify(run.events)).toBe(before);
    const adv = opsOf(run, 'retention.advance');
    expect(adv.length).toBeGreaterThan(0);
    expect(stateAt(run, adv[0].index).source.retainedFrom).toBeGreaterThan(1);
    expect(run.log).toHaveLength(13);
  });

  it('I15: ninguna métrica no disponible se convierte en 0: value === null ⇔ reason presente', () => {
    for (const cfg of [{ strategy: 'full-load' }, { strategy: 'incremental' }, { strategy: 'trigger' }, CDC, { strategy: 'log-cdc', connector: { snapshot: { mode: 'none' } } }] as PipelineConfig[]) {
      const { script, run } = go('aborted', cfg);
      for (let k = 0; k <= run.operations.length; k += 2) {
        for (const withExpected of [false, true]) {
          for (const m of metricsAt(run, k, withExpected ? expectedOf(script, run) : undefined)) {
            expect(m.value === null, `${m.id}@${k}`).toBe(m.reason !== undefined);
            if (m.value !== null) expect(Number.isFinite(m.value)).toBe(true);
          }
        }
      }
    }
    const { run } = go('base', { strategy: 'log-cdc', disconnect: { from: 15000, to: 45000 }, retention: { keepLast: 3 } });
    const m = metricsAt(run, run.operations.length);
    expect(m.find((x) => x.id === 'distance.positions')).toMatchObject({ value: null });
    expect(m.find((x) => x.id === 'lag.ms')).toMatchObject({ value: null });
    expect(m.find((x) => x.id === 'reconcile.missing')?.value).toBeNull();
  });

  it('I16: Full Load correcto y CDC correcto producen el mismo estado del destino en el mismo corte (y coinciden con el confirmado)', () => {
    for (const cutAt of [undefined, 10500, 20500, 30500, 25500]) {
      const cut = cutAt === undefined ? {} : { cut: { at: cutAt } };
      const f = go('aborted', { strategy: 'full-load', ...cut });
      const c = go('aborted', { strategy: 'log-cdc', ...cut });
      expect(endState(f.run).target.rows, `corte ${cutAt}`).toEqual(endState(c.run).target.rows);
      expect(finalRecon(f.script, f.run).rows.every((r) => r.status === 'match')).toBe(true);
    }
  });

  it('I17: el incremental sin detección de eliminaciones, en el guion base, produce 6 filas, 365000 COP y divergencia 75000 con T003 extra', () => {
    const { script, run } = go('base', { strategy: 'incremental', deleteHandling: 'none' });
    const rec = finalRecon(script, run);
    expect(targetSummary(run)).toMatchObject({ rows: 6, sum: 365000 });
    expect(rec.aggregates).toMatchObject({ expectedSum: 290000, actualSum: 365000, diffCOP: 75000 });
    expect(rec.counts).toMatchObject({ extra: 1, match: 5 });
    expect(rec.rows.find((r) => r.status === 'extra')).toMatchObject({ key: 'T003' });
  });

  it('I18: conservación de entregas en toda posición (contadores, ConsumerLog y medidas absolutas coinciden)', () => {
    const cfgs: PipelineConfig[] = [
      CDC,
      { strategy: 'log-cdc', queue: { duplicateOffsets: [2, 6], reorderOffsets: [5, 7] }, consumer: { crash: { at: 'before-target-commit', txId: 'C102', restartAfterMs: 3000 } } },
      { strategy: 'log-cdc', schemaChanges: [{ atLsn: 10, kind: 'add-optional' }], consumer: { schema: 'strict' } },
      { strategy: 'log-cdc', queue: { random: { seed: 3, duplicatePct: 40, reorderPct: 40 } }, consumer: { capacity: 2, txBoundary: 'atomic' } },
      { strategy: 'log-cdc', consumer: { txBoundary: 'per-event', crash: { at: 'between-events', txId: 'C104' } } },
    ];
    for (const cfg of cfgs) {
      const { run } = go('hotkey', cfg);
      for (let k = 0; k <= run.operations.length; k++) {
        const s = stateAt(run, k);
        const log = consumerLog(run, k);
        const c = s.counters;
        const n = (o: string) => log.filter((e) => e.outcome === o).length;
        const deliveries = c.deliveries ?? 0;
        expect(log.length, `k=${k}`).toBe(deliveries);
        expect(n('pending'), `pendientes k=${k}`).toBe(s.queue.pending);
        expect(n('delivered') + n('buffered'), `en poder del consumidor k=${k}`).toBe(s.consumer.buffered);
        expect(n('applied')).toBe(c.applied ?? 0);
        expect(n('skipped-duplicate')).toBe(c.skippedDuplicate ?? 0);
        expect(n('skipped-stale')).toBe(c.skippedStale ?? 0);
        expect(n('rejected')).toBe(c.rejected ?? 0);
        expect(n('superseded')).toBe(c.superseded ?? 0);
        expect(c.captured ?? 0).toBeLessThanOrEqual(deliveries);
        const sum = (c.applied ?? 0) + (c.skippedDuplicate ?? 0) + (c.skippedStale ?? 0) + (c.rejected ?? 0) + (c.superseded ?? 0) + s.consumer.buffered + s.queue.pending;
        expect(sum).toBe(deliveries);
      }
    }
  });

  it('I19: lsn estrictamente creciente (y consecutivo) en el log; offsets estrictamente crecientes', () => {
    for (const id of ['base', 'aborted', 'reinsert']) {
      const { run } = go(id, { strategy: 'log-cdc', queue: { duplicateOffsets: [1], reorderOffsets: [2, 3] } });
      run.log.forEach((r, i) => expect(r.lsn).toBe(i + 1));
      run.events.forEach((e, i) => expect(e.offset).toBe(i + 1));
      const emitted = run.operations.filter((o) => o.refs.offset !== undefined && (o.kind === 'emit' || (o.actor === 'snapshot' && o.kind === 'row'))).map((o) => o.refs.offset!);
      expect(emitted).toEqual([...emitted].sort((a, b) => a - b));
      expect(new Set(emitted).size).toBe(emitted.length);
    }
  });
});

describe('semántica del consumidor y de la reconciliación', () => {
  it('ConsumerLog: transiciones pending → delivered → buffered → applied', () => {
    const { run } = go('base', CDC);
    const log = consumerLog(run);
    expect(log).toHaveLength(9);
    expect(new Set(log.map((e) => e.outcome))).toEqual(new Set(['applied']));
    expect(consumerLog(run, 0)).toEqual([]);
    const mid = run.operations.findIndex((o) => o.actor === 'consumer' && o.kind === 'buffer' && o.refs.txId === 'C104');
    expect(consumerLog(run, mid + 1).find((e) => e.offset === 8)?.outcome).toBe('buffered');
    expect(consumerLog(run, mid + 1).find((e) => e.offset === 9)?.outcome).toBe('pending');
  });

  it('reconcile: match/missing/extra/different/duplicate/pending/not-evaluable con agregados', () => {
    const exp = new Map([
      ['A', { cliente: 'c', importe: 10, rowVersion: 1 }],
      ['B', { cliente: 'c', importe: 20, rowVersion: 1 }],
      ['C', { cliente: 'c', importe: 30, rowVersion: 1 }],
      ['D', { cliente: 'c', importe: 40, rowVersion: 1 }],
      ['E', { cliente: 'c', importe: 50, rowVersion: 1 }],
    ]);
    const tgt = {
      A: [{ cliente: 'c', importe: 10, rowVersion: 1 }],
      C: [{ cliente: 'c', importe: 31, rowVersion: 1 }],
      D: [
        { cliente: 'c', importe: 40, rowVersion: 1 },
        { cliente: 'c', importe: 40, rowVersion: 1 },
      ],
      X: [{ cliente: 'c', importe: 7, rowVersion: 1 }],
    };
    const r = reconcile(exp, tgt, { pendingKeys: ['E'] });
    expect(Object.fromEntries(r.rows.map((x) => [x.key, x.status]))).toEqual({ A: 'match', B: 'missing', C: 'different', D: 'duplicate', E: 'pending', X: 'extra' });
    expect(r.aggregates).toEqual({ expectedRows: 5, actualRows: 5, expectedSum: 150, actualSum: 128, diffCOP: -22 });
    expect(reconcile(exp, tgt, { notEvaluable: 'bloqueado' })).toMatchObject({ verdict: 'not-evaluable', counts: null, aggregates: null });
    expect(reconcile(Object.fromEntries(exp), tgt).counts).toMatchObject({ missing: 2, pending: 0, duplicate: 1, extra: 1, different: 1 });
  });

  it('reconcileAt marca pending durante el vuelo y not-evaluable con el destino bloqueado', async () => {
    const { reconcileAt } = await import('../src/simulations/change-data-capture/domain');
    const { script, run } = go('base', { strategy: 'log-cdc', consumer: { capacity: 1, cycleMs: 5000 } });
    const exp = expectedOf(script, run);
    const k = run.operations.findIndex((o) => o.actor === 'connector' && o.kind === 'emit' && o.refs.txId === 'C104') + 1;
    expect(reconcileAt(run, k, exp).counts!.pending).toBeGreaterThan(0);
    const blocked = go('base', { strategy: 'log-cdc', schemaChanges: [{ atLsn: 10, kind: 'rename' }], consumer: { schema: 'strict' } });
    expect(reconcileAt(blocked.run, blocked.run.operations.length, expectedOf(blocked.script, blocked.run)).verdict).toBe('not-evaluable');
  });

  it('el destino con append es un multiconjunto y la reconciliación lo marca duplicate', () => {
    const { script, run } = go('base', { strategy: 'log-cdc', consumer: { applyPolicy: 'append' } });
    expect(finalRecon(script, run).counts!.duplicate).toBeGreaterThan(0);
  });

  it('capacity limita lo procesado por ciclo y aumenta el retraso', () => {
    const fast = go('base', CDC).run;
    const slow = go('base', { strategy: 'log-cdc', consumer: { capacity: 1, cycleMs: 1000 } }).run;
    const lag = (r: RunT) => metricsAt(r, r.operations.length).find((m) => m.id === 'lag.ms')!.value!;
    expect(lag(slow)).toBeGreaterThan(lag(fast));
    expect(endState(slow).target.rows).toEqual(endState(fast).target.rows);
  });

  it('beforeImage key-only deja solo la clave en before; full lo entrega completo', () => {
    const k = go('base', { strategy: 'log-cdc', connector: { beforeImage: 'key-only' } }).run;
    const f = go('base', CDC).run;
    expect(k.events.find((e) => e.operation === 'u')!.before).toEqual({ txn: 'T002' });
    expect(f.events.find((e) => e.operation === 'u')!.before).toMatchObject({ txn: 'T002', importe: 50000 });
  });

  it('CODE_REFS: todos los codeRef de las operaciones están documentados', () => {
    const runs = [go('aborted', CDC).run, go('base', { strategy: 'incremental' }).run, go('base', { strategy: 'full-load', writeMode: 'truncate-insert', failAfterRows: 2 }).run, go('base', { strategy: 'trigger' }).run];
    for (const r of runs) for (const o of r.operations) expect(Object.keys(CODE_REFS), o.codeRef).toContain(o.codeRef);
    expect(INCIDENTS).toHaveLength(20);
    expect(validateConfig({ strategy: 'log-cdc' }).status).toBe('ok');
    expect(runScenario(ABORTED_SCRIPT, CDC).operations.every((o, i) => o.index === i + 1)).toBe(true);
  });
});
