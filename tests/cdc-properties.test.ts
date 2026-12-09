import { describe, expect, it } from 'vitest';
import { createRng } from '../src/shared/random/rng';
import { LAB_DEFAULTS, consumerLog, generateScript, metricsAt, replayState, stateAt, validateScript } from '../src/simulations/change-data-capture/domain';
import type { PipelineConfig, SourceScript } from '../src/simulations/change-data-capture/domain';
import { expectedOf, finalRecon, go, opsOf } from './cdc-helpers';

/**
 * Propiedades sobre secuencias aleatorias con semilla: transacciones abortadas e intercaladas, duplicados, reordenamientos,
 * caídas del consumidor y reinicios. La configuración correcta debe converger al estado confirmado del origen.
 */
const CASES = 320;

interface Case {
  seed: number;
  script: SourceScript;
  config: PipelineConfig;
  hasCrash: boolean;
}

function makeCase(seed: number, correct = true): Case {
  const rng = createRng(seed * 7919 + 13);
  const p = { ...LAB_DEFAULTS, seed, operations: rng.int(6, 36), initialRecords: rng.int(3, 12), txSize: rng.int(1, 4), abortPct: rng.int(0, 40), changeEveryMs: rng.pick([300, 1000, 2000]) };
  const script = generateScript(p);
  const committed = script.transactions.filter((t) => t.outcome === 'commit');
  const offs = (n: number) => Array.from(new Set(Array.from({ length: n }, () => rng.int(1, 25)))).sort((a, b) => a - b);
  const queue: Record<string, unknown> = {};
  if (rng.random() < 0.6) queue.duplicateOffsets = offs(rng.int(1, 5));
  if (rng.random() < 0.6) queue.reorderOffsets = offs(rng.int(2, 5));
  if (rng.random() < 0.3) queue.random = { seed: rng.int(1, 999), duplicatePct: rng.int(0, 40), reorderPct: rng.int(0, 40) };
  const consumer: Record<string, unknown> = { capacity: rng.pick([1, 2, 5, 1000]), cycleMs: rng.pick([100, 1000]) };
  let hasCrash = false;
  if (committed.length && rng.random() < 0.5) {
    hasCrash = true;
    consumer.crash = { at: rng.pick(['before-target-commit', 'after-target-commit', 'between-events']), txId: rng.pick(committed).txId, restartAfterMs: rng.pick([0, 500, 4000]) };
  }
  const config: Record<string, unknown> = { strategy: 'log-cdc', queue, consumer: { ...consumer, applyPolicy: 'versioned-upsert', checkpointPolicy: rng.pick(['after-commit', 'same-transaction']), txBoundary: 'atomic' }, connector: { emitMode: 'commit-only' } };
  if (rng.random() < 0.3) config.disconnect = { from: 22000 + rng.int(0, 5000), to: 40000 + rng.int(0, 20000) };
  if (rng.random() < 0.3) (config.connector as Record<string, unknown>).snapshot = { startAt: rng.int(0, 60000), rowIntervalMs: 0 };
  void correct;
  return { seed, script, config: config as PipelineConfig, hasCrash };
}

const cases = Array.from({ length: CASES }, (_, i) => makeCase(i + 1));

describe('propiedades con secuencias aleatorias (semilla)', () => {
  it('los guiones generados son válidos y contienen transacciones abortadas e intercaladas', () => {
    let aborted = 0;
    let interleaved = 0;
    for (const c of cases) {
      expect(validateScript(c.script)).toEqual({ valid: true, errors: [] });
      aborted += c.script.transactions.filter((t) => t.outcome === 'rollback').length;
      const tx = c.script.transactions;
      for (let i = 1; i < tx.length; i++) if (tx[i].statements[0].at < tx[i - 1].endAt) interleaved++;
    }
    expect(aborted).toBeGreaterThan(20);
    expect(interleaved).toBeGreaterThan(20);
    expect(cases.filter((c) => c.hasCrash).length).toBeGreaterThan(100);
  });

  it('I3 aleatorio: la configuración correcta converge al estado confirmado del origen en las 320 secuencias', () => {
    let evaluated = 0;
    for (const c of cases) {
      const { script, run } = go(c.script, c.config);
      expect(run.status, `semilla ${c.seed}`).not.toBe('rejected');
      const rec = finalRecon(script, run);
      if (rec.verdict === 'not-evaluable') continue;
      evaluated++;
      expect(rec.rows.filter((r) => r.status !== 'match'), `semilla ${c.seed}`).toEqual([]);
    }
    expect(evaluated).toBeGreaterThan(CASES * 0.9);
  });

  it('I18 aleatorio: conservación de entregas en posiciones muestreadas', () => {
    for (const c of cases.slice(0, 120)) {
      const { run } = go(c.script, c.config);
      const n = run.operations.length;
      const rng = createRng(c.seed);
      for (const k of [0, n, ...Array.from({ length: 12 }, () => rng.int(0, n))]) {
        const s = stateAt(run, k);
        const log = consumerLog(run, k);
        const ct = s.counters;
        const accounted = (ct.applied ?? 0) + (ct.skippedDuplicate ?? 0) + (ct.skippedStale ?? 0) + (ct.rejected ?? 0) + (ct.superseded ?? 0) + s.consumer.buffered + s.queue.pending;
        expect(accounted, `semilla ${c.seed} k=${k}`).toBe(ct.deliveries ?? 0);
        expect(log.length).toBe(ct.deliveries ?? 0);
        expect(log.filter((e) => e.outcome === 'pending').length).toBe(s.queue.pending);
      }
    }
  });

  it('I11 aleatorio: stateAt == reproducción completa en posiciones aleatorias', () => {
    for (const c of cases.slice(0, 100)) {
      const { run } = go(c.script, c.config);
      const rng = createRng(c.seed + 5);
      for (let i = 0; i < 6; i++) {
        const k = rng.int(0, run.operations.length);
        expect(stateAt(run, k), `semilla ${c.seed} k=${k}`).toEqual(replayState(run, k));
      }
    }
  });

  it('I13 aleatorio: determinismo (JSON.stringify idéntico) y serializabilidad', () => {
    for (const c of cases.slice(0, 80)) {
      const a = JSON.stringify(go(c.script, c.config).run);
      const b = JSON.stringify(go(c.script, c.config).run);
      expect(a, `semilla ${c.seed}`).toBe(b);
      expect(JSON.stringify(JSON.parse(a))).toBe(a);
    }
  });

  it('I8/I10/I19 aleatorio: una fila por clave, estado sin cambios en descartes, offsets crecientes', () => {
    for (const c of cases.slice(0, 80)) {
      const { run } = go(c.script, c.config);
      run.events.forEach((e, i) => expect(e.offset).toBe(i + 1));
      run.log.forEach((r, i) => expect(r.lsn).toBe(i + 1));
      for (const o of run.operations.filter((x) => x.actor === 'consumer' && (x.kind === 'skip-stale' || x.kind === 'skip-duplicate'))) {
        expect(stateAt(run, o.index).target.rows, `semilla ${c.seed}`).toEqual(stateAt(run, o.index - 1).target.rows);
      }
      const end = stateAt(run, run.operations.length);
      for (const rows of Object.values(end.target.rows)) expect(rows.length).toBeLessThanOrEqual(1);
    }
  });

  it('I2/I9 aleatorio: lo abortado no llega al destino y cada commit contiene transacciones completas', () => {
    for (const c of cases.slice(0, 100)) {
      const { script, run } = go(c.script, c.config);
      const aborted = new Set(script.transactions.filter((t) => t.outcome === 'rollback').map((t) => t.txId));
      expect(run.events.filter((e) => e.transactionId && aborted.has(e.transactionId))).toEqual([]);
      const commitsOfTx = new Map<string, Set<number>>();
      for (const cm of opsOf(run, 'target.commit').filter((o) => o.detail?.offsets)) {
        for (const off of cm.detail!.offsets as number[]) {
          const tx = run.events[off - 1].transactionId;
          if (tx) commitsOfTx.set(tx, (commitsOfTx.get(tx) ?? new Set<number>()).add(cm.index));
        }
      }
      for (const [tx, idx] of commitsOfTx) expect(idx.size, `semilla ${c.seed} ${tx} repartida en varios commits`).toBe(1);
    }
  });

  it('I15 aleatorio: value === null si y solo si hay motivo', () => {
    for (const c of cases.slice(0, 40)) {
      const { script, run } = go(c.script, c.config);
      const exp = expectedOf(script, run);
      for (const k of [0, Math.floor(run.operations.length / 2), run.operations.length]) {
        for (const m of metricsAt(run, k, exp)) expect(m.value === null).toBe(m.reason !== undefined);
      }
    }
  });
});

describe('pruebas de mutación: una garantía rota hace fallar las propiedades', () => {
  const diverges = (c: Case, hooks: Parameters<typeof go>[2], over: Partial<Record<string, unknown>> = {}) => {
    const { script, run } = go(c.script, { ...c.config, ...over } as PipelineConfig, hooks);
    const rec = finalRecon(script, run);
    return rec.verdict === 'not-evaluable' ? false : rec.rows.some((r) => r.status !== 'match');
  };

  it('aplicación versionada rota (breakVersionCheck) con reordenamiento: la convergencia falla', () => {
    const hot = go('hotkey', { strategy: 'log-cdc', queue: { reorderOffsets: [6, 7] } });
    expect(finalRecon(hot.script, hot.run).rows.every((r) => r.status === 'match')).toBe(true);
    const broken = go('hotkey', { strategy: 'log-cdc', queue: { reorderOffsets: [6, 7] } }, { breakVersionCheck: true });
    expect(finalRecon(broken.script, broken.run).rows.some((r) => r.status !== 'match')).toBe(true);
    let failures = 0;
    for (const c of cases.slice(0, 120)) if (diverges(c, { breakVersionCheck: true })) failures++;
    expect(failures).toBeGreaterThan(0);
    // y sin la rotura, ninguna diverge (ya cubierto por I3 aleatorio)
    expect(cases.slice(0, 120).filter((c) => diverges(c, undefined)).length).toBe(0);
  });

  it('commit-only roto (breakCommitOnly): lo abortado llega al destino y la propiedad I2 falla', () => {
    const ok = go('aborted', { strategy: 'log-cdc' });
    expect(ok.run.events.some((e) => e.transactionId === 'A201')).toBe(false);
    const broken = go('aborted', { strategy: 'log-cdc' }, { breakCommitOnly: true });
    expect(broken.run.events.some((e) => e.transactionId === 'A201')).toBe(true);
    expect(finalRecon(broken.script, broken.run).rows.some((r) => r.status !== 'match')).toBe(true);
    let failures = 0;
    for (const c of cases.filter((x) => x.script.transactions.some((t) => t.outcome === 'rollback')).slice(0, 80)) if (diverges(c, { breakCommitOnly: true })) failures++;
    expect(failures).toBeGreaterThan(0);
  });

  it('detección de huecos rota (breakGapDetection): el conector avanza sobre un hueco y I6 falla', () => {
    const cfg: PipelineConfig = { strategy: 'log-cdc', disconnect: { from: 15000, to: 45000 }, retention: { keepLast: 3 } };
    const ok = go('base', cfg);
    expect(opsOf(ok.run, 'connector.recovery-required')).toHaveLength(1);
    const broken = go('base', cfg, { breakGapDetection: true });
    expect(opsOf(broken.run, 'connector.recovery-required')).toHaveLength(0);
    const rec = finalRecon(broken.script, broken.run);
    expect(rec.verdict).toBe('evaluated');
    expect(rec.rows.some((r) => r.status !== 'match')).toBe(true);
  });

  it('política equivocada simulada: blind-upsert, append y as-read se detectan con las mismas propiedades', () => {
    expect(diverges(makeCase(1), undefined, { consumer: { applyPolicy: 'append', dedupPolicy: 'none' }, queue: { duplicateOffsets: [1, 2, 3] } })).toBe(true);
    const hot = go('hotkey', { strategy: 'log-cdc', queue: { reorderOffsets: [6, 7] }, consumer: { applyPolicy: 'blind-upsert' } });
    expect(finalRecon(hot.script, hot.run).rows.some((r) => r.status === 'different')).toBe(true);
    const asRead = go('aborted', { strategy: 'log-cdc', connector: { emitMode: 'as-read' }, consumer: { txBoundary: 'per-event' } });
    expect(finalRecon(asRead.script, asRead.run).rows.some((r) => r.status === 'different')).toBe(true);
  });
});
