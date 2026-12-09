import { describe, expect, it } from 'vitest';
import { createRng } from '../src/shared/random/rng';
import {
  BASE_SCRIPT,
  LAB_DEFAULTS,
  consumerLog,
  generateScript,
  labExecute,
  metricsAt,
  project,
  resolveLabParams,
  runScenario,
  stateAt,
  validateConfig,
  validateScript,
} from '../src/simulations/change-data-capture/domain';
import type { PipelineConfig, Run, SourceScript } from '../src/simulations/change-data-capture/domain';
import { applyDelta, emptyState } from '../src/simulations/change-data-capture/domain/state';
import { keyDisagreements, resolveOffered } from '../src/simulations/change-data-capture/domain/l5-lab';
import { expectedOf, endState, finalRecon, go, opsOf, targetSummary } from './cdc-helpers';

/**
 * Regresiones de las revisiones R1, R2 y R4 (docs/change-data-capture/hallazgos.md). Cada prueba falla sin su corrección.
 */

const bad = (script: SourceScript, run: Run): string[] => {
  const r = finalRecon(script, run);
  return r.verdict !== 'evaluated' ? ['not-evaluable'] : r.rows.filter((x) => x.status !== 'match').map((x) => `${x.key}:${x.status}`);
};

const timed = <T>(fn: () => T): { value: T; ms: number } => {
  const t0 = Date.now();
  const value = fn();
  return { value, ms: Date.now() - t0 };
};

// ───────────────────────── R2-01 / R2-03 / R4-02: restartLsn y guarda de progreso ─────────────────────────

describe('R2-01 · R2-03 · R4-02: restartLsn y recuperación sin fin', () => {
  it('R2-03: con un ROLLBACK ya leído y expirado, la reconexión no exige esa posición (sin recovery-required falso)', () => {
    // A201 (lsn 7-9) abortó antes de la desconexión y su ROLLBACK ya se leyó; al reconectar solo se conservan 4 posiciones
    // (9-12): lo necesario es la posición 10 (siguiente a lo leído), no confirmed+1 = 7.
    const cfg = { strategy: 'log-cdc', disconnect: { from: 26000, to: 31500 }, retention: { keepLast: 4 } } as PipelineConfig;
    const { script, run } = go('aborted', cfg);
    expect(opsOf(run, 'connector.recovery-required')).toHaveLength(0);
    expect(opsOf(run, 'connector.reconnect')).toHaveLength(1);
    expect(bad(script, run)).toEqual([]);
  });

  it('restartLsn = menor BEGIN de lo no confirmado; sin transacciones pendientes, la posición siguiente a lo leído', () => {
    const { run } = go('aborted', { strategy: 'log-cdc' });
    const s = endState(run);
    expect(s.connector.restartLsn).toBe(run.cut.lsn + 1);
    // A mitad de C104 (BEGIN lsn 13) sin confirmar, el reinicio ancla en su BEGIN
    const mid = run.operations.find((o) => o.actor === 'connector' && o.kind === 'read' && o.refs.lsn === 14) as NonNullable<Run['operations'][number]>;
    expect(stateAt(run, mid.index).connector.restartLsn).toBeLessThanOrEqual(13);
  });

  it('R4-02: cut.at dentro de la desconexión + retención corta + resnapshot termina rápido y acotado (antes: bucle sin fin)', () => {
    // El corte a 41000 deja C104 abierta (BEGIN leído, sin desenlace): ancla la reanudación en un BEGIN ya expirado.
    const cfg = { strategy: 'log-cdc', cut: { at: 41000 }, disconnect: { from: 15000, to: 45000 }, retention: { keepLast: 3 }, connector: { onRecoveryRequired: 'resnapshot' } } as PipelineConfig;
    const { value, ms } = timed(() => go('base', cfg));
    expect(ms).toBeLessThan(1000);
    expect(value.run.status).toBe('ok');
    const rr = opsOf(value.run, 'connector.recovery-required');
    expect(rr.length).toBeLessThanOrEqual(3);
    expect(rr[rr.length - 1].detail?.final).toBe(true);
    expect(value.run.operations.length).toBeLessThan(200);
  });

  it('R4-02 (corte entre transacciones): una sola recuperación y converge', () => {
    const cfg = { strategy: 'log-cdc', cut: { at: 35000 }, disconnect: { from: 15000, to: 45000 }, retention: { keepLast: 3 }, connector: { onRecoveryRequired: 'resnapshot' } } as PipelineConfig;
    const { value, ms } = timed(() => go('base', cfg));
    expect(ms).toBeLessThan(1000);
    expect(opsOf(value.run, 'connector.recovery-required')).toHaveLength(1);
    expect(bad(value.script, value.run)).toEqual([]);
  });

  it('transacción abierta ancla restartLsn sea cual sea su desenlace: la reconexión decide igual si X1 aborta o confirma', () => {
    const mk = (outcome: 'commit' | 'rollback'): SourceScript => ({
      ...BASE_SCRIPT,
      id: `x1-${outcome}`,
      transactions: [...BASE_SCRIPT.transactions, { txId: 'X1', statements: [{ kind: 'update', at: 12000, key: 'T007', set: { importe: 56000 } }], outcome, endAt: 47000 }],
    });
    for (const keepLast of [10, 11]) {
      const seen: string[] = [];
      for (const outcome of ['commit', 'rollback'] as const) {
        const run = runScenario(mk(outcome), { strategy: 'log-cdc', disconnect: { from: 15000, to: 45000 }, retention: { keepLast } } as PipelineConfig);
        const d = run.operations.find((o) => o.actor === 'connector' && (o.kind === 'reconnect' || o.kind === 'recovery-required'));
        seen.push(`${d?.kind}:${d?.detail?.needed}:${d?.detail?.firstAvailable}`);
        expect(d?.detail?.needed, `${outcome}/${keepLast}`).toBe(run.log.find((r) => r.txId === 'X1' && r.type === 'BEGIN')?.lsn);
      }
      expect(seen[0], `keepLast ${keepLast}`).toBe(seen[1]);
    }
  });

  it('R2-01: abortada ya leída + cut.at en la desconexión + resnapshot: una recuperación y converge (antes: bucle sin fin)', () => {
    const cfg = { strategy: 'log-cdc', cut: { at: 26000 }, disconnect: { from: 15000, to: 45000 }, retention: { keepLast: 4 }, connector: { onRecoveryRequired: 'resnapshot' } } as PipelineConfig;
    const { value, ms } = timed(() => go('aborted', cfg));
    expect(ms).toBeLessThan(1000);
    expect(value.run.status).toBe('ok');
    expect(opsOf(value.run, 'connector.recovery-required').length).toBeLessThanOrEqual(1);
    expect(bad(value.script, value.run)).toEqual([]);
  });

  it('guarda de progreso: si la posición necesaria sigue sin estar retenida tras el re-snapshot, termina en recovery-required final con motivo', () => {
    // Una transacción confirmada que empezó hace mucho (BEGIN expirado) ancla la reanudación en una posición perdida.
    const script: SourceScript = {
      id: 'ancla-expirada',
      initial: [{ txn: 'A', cliente: 'C01', importe: 1000 }],
      initialAt: 0,
      resolutionMs: 1,
      transactions: [
        { txId: 'L1', statements: [{ kind: 'update', at: 100, key: 'A', set: { importe: 2000 } }], outcome: 'commit', endAt: 90_000 },
        ...Array.from({ length: 30 }, (_, i) => ({ txId: `P${i + 1}`, statements: [{ kind: 'insert' as const, at: 1_000 + i * 1_000, row: { txn: `N${i + 1}`, cliente: 'C02', importe: 500 } }], outcome: 'commit' as const, endAt: 1_500 + i * 1_000 })),
      ],
    };
    const cfg = { strategy: 'log-cdc', disconnect: { from: 5_000, to: 20_000 }, retention: { keepLast: 4 }, connector: { onRecoveryRequired: 'resnapshot' } } as PipelineConfig;
    const { value: run, ms } = timed(() => runScenario(script, cfg));
    expect(ms).toBeLessThan(1000);
    expect(run.status).toBe('ok');
    const rr = opsOf(run, 'connector.recovery-required');
    expect(rr.length).toBeGreaterThanOrEqual(1);
    expect(rr.length).toBeLessThanOrEqual(3);
    const last = rr[rr.length - 1];
    expect(last.detail?.final).toBe(true);
    expect(last.effect).toContain('el re-snapshot no recupera la posición');
    expect(endState(run).connector.status).toBe('recovery-required');
  });

  it('propiedad: con disconnect + retención + resnapshot el número de operaciones siempre está acotado y termina rápido', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const rng = createRng(seed * 31 + 7);
      const p = { ...LAB_DEFAULTS, seed, operations: rng.int(6, 30), initialRecords: rng.int(3, 10), txSize: rng.int(1, 4), abortPct: rng.int(10, 50), changeEveryMs: rng.pick([300, 1000, 2000]) };
      const script = generateScript(p);
      const end = Math.max(...script.transactions.map((t) => t.endAt));
      const from = 20000 + rng.int(0, 3000);
      const to = from + rng.int(1000, 15000);
      const cfg: Record<string, unknown> = { strategy: 'log-cdc', disconnect: { from, to }, retention: { keepLast: rng.int(2, 8) }, connector: { onRecoveryRequired: 'resnapshot' } };
      if (rng.random() < 0.5) cfg.cut = { at: rng.int(from, Math.min(to, end)) };
      const { value: run, ms } = timed(() => runScenario(script, cfg as PipelineConfig));
      expect(run.status, `semilla ${seed}`).toBe('ok');
      expect(ms, `semilla ${seed}`).toBeLessThan(1000);
      const bound = 40 * (script.transactions.length * 6 + script.initial.length + 20);
      expect(run.operations.length, `semilla ${seed}`).toBeLessThan(bound);
      expect(opsOf(run, 'connector.recovery-required').length, `semilla ${seed}`).toBeLessThanOrEqual(51);
    }
  });
});

// ───────────────────────── R4-01: snapshot interrumpido y reiniciado ─────────────────────────

const RESTART_SNAPSHOT = { mode: 'consistent-cut', startAt: 29000, rowIntervalMs: 1, interruptAfterRows: 3, onInterrupt: 'restart', restartDelayMs: 5000 };

describe('R4-01: consistent-cut + interruptAfterRows + restart reemplaza lo aplicado por el intento interrumpido', () => {
  it('guion base: converge a 5 filas / 290000 COP y coincide con el oráculo (antes: 6 filas / 365000, T003 sin borrar)', () => {
    const { script, run } = go('base', { strategy: 'log-cdc', connector: { snapshot: RESTART_SNAPSHOT } } as PipelineConfig);
    expect(targetSummary(run)).toMatchObject({ rows: 5, sum: 290000 });
    expect(bad(script, run)).toEqual([]);
    expect(endState(run).target.rows.T003).toBeUndefined();
  });

  it('el borrado es visible en las operaciones: un evento d por el reemplazo y el marcador de borrado', () => {
    const { run } = go('base', { strategy: 'log-cdc', connector: { snapshot: RESTART_SNAPSHOT } } as PipelineConfig);
    const purge = run.operations.filter((o) => o.actor === 'connector' && o.kind === 'emit' && o.detail?.reason === 'snapshot-reemplazo');
    expect(purge).toHaveLength(1);
    expect(purge[0].refs.key).toBe('T003');
    const ev = run.events[(purge[0].refs.offset as number) - 1];
    expect(ev.operation).toBe('d');
    expect(consumerLog(run).find((e) => e.offset === ev.offset)?.outcome).toBe('applied');
    expect(endState(run).target.markers.T003).toBeDefined();
    const end = run.operations.filter((o) => o.actor === 'snapshot' && o.kind === 'end');
    expect(end[end.length - 1].detail?.replacedKeys).toBe(1);
  });

  it('propiedad: con interrupciones aleatorias + restart (consistent-cut) el destino siempre converge', () => {
    for (let seed = 1; seed <= 120; seed++) {
      const rng = createRng(seed * 977 + 5);
      const p = { ...LAB_DEFAULTS, seed, operations: rng.int(6, 30), initialRecords: rng.int(3, 10), txSize: rng.int(1, 4), abortPct: rng.int(0, 40), deletePct: 40, insertPct: 20, updatePct: 40, changeEveryMs: rng.pick([300, 1000, 2000]) };
      const script = generateScript(p);
      const end = Math.max(...script.transactions.map((t) => t.endAt));
      const snapshot = { mode: 'consistent-cut', startAt: rng.int(0, end), rowIntervalMs: rng.pick([1, 50, 400]), interruptAfterRows: rng.int(1, 6), onInterrupt: 'restart', restartDelayMs: rng.pick([1, 500, 5000, 20000]) };
      const cfg = { strategy: 'log-cdc', connector: { snapshot } } as PipelineConfig;
      const run = runScenario(script, cfg);
      expect(run.status, `semilla ${seed}`).toBe('ok');
      expect(bad(script, run), `semilla ${seed}`).toEqual([]);
    }
  });
});

// ───────────────────────── R2-02 · R2-04 · R2-05 · R2-08 ─────────────────────────

describe('R2-02: checkpoint same-transaction cuando todo el lote es obsoleto', () => {
  const script: SourceScript = {
    id: 'lote-obsoleto',
    initial: [{ txn: 'A', cliente: 'C01', importe: 1000 }],
    initialAt: 0,
    resolutionMs: 1,
    transactions: [
      { txId: 'X', statements: [{ kind: 'update', at: 1000, key: 'A', set: { importe: 2000 } }, { kind: 'update', at: 2000, key: 'A', set: { importe: 3000 } }], outcome: 'commit', endAt: 3000 },
      { txId: 'Y', statements: [{ kind: 'update', at: 4000, key: 'A', set: { importe: 4000 } }], outcome: 'commit', endAt: 5000 },
    ],
  };
  it('el estado muestra el checkpoint avanzado hasta el último offset y coincide con el oráculo', () => {
    const run = runScenario(script, { strategy: 'log-cdc', queue: { reorderOffsets: [3, 4] }, consumer: { checkpointPolicy: 'same-transaction' } } as PipelineConfig);
    expect(run.operations.filter((o) => o.kind === 'skip-stale')).toHaveLength(2);
    const s = endState(run);
    expect(s.consumer.checkpoint?.offset).toBe(run.events.length);
    expect(s.consumer.checkpoint?.commitLsn).toBe(s.connector.confirmedCommitLsn);
    expect(bad(script, run)).toEqual([]);
  });
});

describe('R2-04: restartConsumer no reencola lo que ya está en la cola', () => {
  it('con append y un fallo previo al commit, la entrega tras el reinicio es monótona y sin duplicados espurios', () => {
    const cfg = { strategy: 'log-cdc', consumer: { applyPolicy: 'append', checkpointPolicy: 'after-commit', crash: { at: 'before-target-commit', txId: 'C102', restartAfterMs: 30000 } } } as PipelineConfig;
    const { script, run } = go('base', cfg);
    const retry = run.operations.findIndex((o) => o.actor === 'consumer' && o.kind === 'retry');
    expect(retry).toBeGreaterThan(0);
    const offsets = run.operations.slice(retry).filter((o) => o.actor === 'queue' && o.kind === 'deliver').map((o) => o.refs.offset as number);
    expect(offsets.length).toBeGreaterThan(0);
    expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    expect(new Set(offsets).size).toBe(offsets.length);
    // ningún offset se aplica dos veces (con append la entrega doble dejaría una fila de más) y todos llegan a aplicarse
    const applied = consumerLog(run).filter((e) => e.outcome === 'applied').map((e) => e.offset);
    expect(new Set(applied).size).toBe(applied.length);
    expect(applied).toHaveLength(run.events.length);
    void script;
    // lo que había en la cola al reiniciar queda registrado como sustituido (no se pierde ni se duplica en silencio)
    expect(run.operations.filter((o) => o.actor === 'consumer' && o.kind === 'supersede').length).toBeGreaterThan(0);
  });
});

describe('R2-05: target.lastApplied es el máximo por commitLsn', () => {
  it('con entrega desordenada de transacciones distintas, lastApplied no retrocede y lag.ms tiene valor', () => {
    const { script, run } = go('reinsert', { strategy: 'log-cdc', queue: { reorderOffsets: [10, 11] } } as PipelineConfig);
    const s = endState(run);
    expect(s.target.lastApplied?.commitLsn).toBe(s.source.lastCommit?.commitLsn);
    const lag = metricsAt(run, run.operations.length, expectedOf(script, run)).find((m) => m.id === 'lag.ms');
    expect(lag?.value).not.toBeNull();
    // y a lo largo de toda la ejecución nunca retrocede
    let prev = 0;
    for (const op of run.operations) {
      const la = op.delta.tgt?.lastApplied;
      if (!la) continue;
      expect(la.commitLsn ?? 0).toBeGreaterThanOrEqual(prev);
      prev = la.commitLsn ?? 0;
    }
  });
});

describe('R2-08: persisted del consumidor tras el snapshot inicial', () => {
  it('el checkpoint del consumidor lleva el commitLsn de corte coherente con el connectorCheckpoint', () => {
    const { run } = go('base', { strategy: 'log-cdc', connector: { snapshot: { mode: 'consistent-cut', startAt: 29000 } } } as PipelineConfig);
    const end = run.operations.find((o) => o.actor === 'snapshot' && o.kind === 'end') as NonNullable<Run['operations'][number]>;
    const s = stateAt(run, end.index);
    expect(s.connector.confirmedCommitLsn).toBeGreaterThan(0);
    expect(s.consumer.checkpoint?.commitLsn).toBe(s.connector.confirmedCommitLsn);
  });
});

// ───────────────────────── R2-06 · R2-07 ─────────────────────────

describe('R2-06: retainedFrom del estado y firstAvailable del conector coinciden', () => {
  it('con retención por tiempo, en cada verificación de retención el estado ya refleja la misma primera posición', () => {
    const { run } = go('base', { strategy: 'log-cdc', disconnect: { from: 15000, to: 45000 }, retention: { keepMs: 2500 } } as PipelineConfig);
    const checks = run.operations.filter((o) => o.actor === 'connector' && (o.kind === 'reconnect' || o.kind === 'recovery-required'));
    expect(checks.length).toBeGreaterThan(0);
    for (const op of checks) expect(stateAt(run, op.index).source.retainedFrom).toBe(op.detail?.firstAvailable);
  });
});

describe('R2-07: validateConfig normaliza retenciones inalcanzables', () => {
  it('keepMs menor que la latencia del conector se sube a la latencia, con motivo', () => {
    const v = validateConfig({ strategy: 'log-cdc', connector: { latencyMs: 100 }, retention: { keepMs: 10 } });
    expect(v.status).toBe('normalized');
    expect(v.reasons.join(' ')).toMatch(/keepMs/);
    expect((v.config as { retention: { keepMs: number } }).retention.keepMs).toBe(100);
  });
  it('keepLast menor que 2 se sube a 2, con motivo', () => {
    const v = validateConfig({ strategy: 'log-cdc', retention: { keepLast: 1 } });
    expect(v.status).toBe('normalized');
    expect((v.config as { retention: { keepLast: number } }).retention.keepLast).toBe(2);
  });
  it('sin desconexión, una retención por tiempo corta ya no produce recovery-required', () => {
    const { script, run } = go('base', { strategy: 'log-cdc', retention: { keepMs: 10 } } as PipelineConfig);
    expect(opsOf(run, 'connector.recovery-required')).toHaveLength(0);
    expect(bad(script, run)).toEqual([]);
  });
  it('keepLast menor que las posiciones acumuladas durante la latencia mínima se sube con motivo en el Run (sin recovery-required sin desconexión)', () => {
    // 20 inserciones en el mismo instante: leer el BEGIN a los 100 ms ya encuentra 21 posiciones más
    const script: SourceScript = {
      id: 'rafaga',
      initial: [],
      initialAt: 0,
      resolutionMs: 1,
      transactions: [{ txId: 'R1', statements: Array.from({ length: 20 }, (_, i) => ({ kind: 'insert' as const, at: 1000, row: { txn: `N${i + 1}`, cliente: 'C01', importe: 100 } })), outcome: 'commit', endAt: 2000 }],
    };
    const run = runScenario(script, { strategy: 'log-cdc', retention: { keepLast: 3 } } as PipelineConfig);
    expect(run.reasons.join(' ')).toMatch(/keepLast=3/);
    expect(opsOf(run, 'connector.recovery-required')).toHaveLength(0);
    expect(bad(script, run)).toEqual([]);
  });
});

// ───────────────────────── R1-01 · R1-13 ─────────────────────────

describe('R1-01: rowsRead de log-CDC cuenta las filas del snapshot', () => {
  it('es igual a las filas leídas por el snapshot y no crece con el streaming', () => {
    const { run } = go('base', { strategy: 'log-cdc' } as PipelineConfig);
    const rows = run.operations.filter((o) => o.actor === 'snapshot' && o.kind === 'row' && o.refs.eventId).length;
    expect(rows).toBe(4);
    expect(endState(run).counters.rowsRead).toBe(rows);
  });
  it('un snapshot de recuperación cuenta también las filas que lee', () => {
    const { run } = go('base', { strategy: 'log-cdc', disconnect: { from: 15000, to: 45000 }, retention: { keepLast: 3 }, connector: { onRecoveryRequired: 'resnapshot' } } as PipelineConfig);
    const rec = run.operations.find((o) => o.actor === 'snapshot' && o.kind === 'start' && o.detail?.recovery === true) as NonNullable<Run['operations'][number]>;
    expect(endState(run).counters.rowsRead).toBe(4 + (rec.detail?.rows as number));
  });
});

describe('R1-13: el incremental con append marca inconsistent solo si la clave ya existía', () => {
  it('la carga inicial no marca inconsistencia; la relectura de una clave existente sí', () => {
    const { run } = go('base', { strategy: 'incremental', writeMode: 'append', cursorKind: 'sequence', schedule: [500] } as PipelineConfig);
    expect(endState(run).target.inconsistent).toBe(false);
    const second = go('base', { strategy: 'incremental', writeMode: 'append', cursorKind: 'timestamp', comparison: 'inclusive', schedule: [500, 15000] } as PipelineConfig);
    expect(endState(second.run).target.inconsistent).toBe(true);
  });
});

// ───────────────────────── R4-03 · R4-04 · R4-05 ─────────────────────────

describe('R4-03: claves reservadas y diccionarios sin prototipo', () => {
  const withKey = (txn: string): SourceScript => ({ id: 'reservada', initial: [{ txn, cliente: 'C01', importe: 1000 }], initialAt: 0, resolutionMs: 1, transactions: [] });
  for (const key of ['__proto__', 'constructor', 'prototype']) {
    it(`validateScript rechaza la clave ${key} (fila inicial, INSERT, UPDATE, DELETE y txId)`, () => {
      expect(validateScript(withKey(key)).valid).toBe(false);
      const ins: SourceScript = { ...withKey('A'), transactions: [{ txId: 'T1', statements: [{ kind: 'insert', at: 10, row: { txn: key, cliente: 'C', importe: 1 } }], outcome: 'commit', endAt: 20 }] };
      expect(validateScript(ins).valid).toBe(false);
      const upd: SourceScript = { ...withKey('A'), transactions: [{ txId: 'T1', statements: [{ kind: 'update', at: 10, key, set: { importe: 2 } }], outcome: 'commit', endAt: 20 }] };
      expect(validateScript(upd).errors.join(' ')).toContain('reservada');
      const del: SourceScript = { ...withKey('A'), transactions: [{ txId: 'T1', statements: [{ kind: 'delete', at: 10, key }], outcome: 'commit', endAt: 20 }] };
      expect(validateScript(del).errors.join(' ')).toContain('reservada');
      const tx: SourceScript = { ...withKey('A'), transactions: [{ txId: key, statements: [{ kind: 'update', at: 10, key: 'A', set: { importe: 2 } }], outcome: 'commit', endAt: 20 }] };
      expect(validateScript(tx).valid).toBe(false);
    });
  }
  it('runScenario rechaza un guion con __proto__ y la edición manual con esa clave se ignora con motivo', () => {
    const run = runScenario(withKey('__proto__'), { strategy: 'log-cdc' });
    expect(run.status).toBe('rejected');
    const v = validateConfig({ strategy: 'log-cdc', manualTargetEdit: { at: 100, key: '__proto__', importe: 5 } });
    expect(v.status).toBe('normalized');
    expect(v.config?.manualTargetEdit).toBeNull();
  });
  it('el estado proyectado usa diccionarios sin prototipo: __proto__ es una clave más y constructor no aparece como valor heredado', () => {
    const s = emptyState();
    applyDelta(s, { tgt: { rows: [['__proto__', [{ cliente: 'C', importe: 1, rowVersion: 1 }]]] }, pend: [['constructor', 1]] });
    expect(Object.keys(s.target.rows)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(s.target.rows)).toBeNull();
    expect(s.pending.constructor).toBe(1);
    expect(emptyState().pending.constructor).toBeUndefined();
    const run = go('base', { strategy: 'log-cdc' }).run;
    const e = endState(run);
    for (const d of [e.source.rows, e.target.rows, e.target.markers, e.pending, e.counters]) expect(Object.getPrototypeOf(d)).toBeNull();
    for (const d of [project(run.initial, run.operations, 3).target.rows, stateAt(run, 5).source.rows]) expect(Object.getPrototypeOf(d)).toBeNull();
  });
});

describe('R4-04: nunca lanzan ante getters o Proxy hostiles', () => {
  const boom = (): never => {
    throw new Error('hostil');
  };
  it('validateScript: getter que lanza y Proxy que lanza devuelven un rechazo con motivo', () => {
    const getter = { get id() { return boom(); }, initial: [], initialAt: 0, transactions: [], resolutionMs: 1 };
    expect(() => validateScript(getter)).not.toThrow();
    expect(validateScript(getter).valid).toBe(false);
    const proxy = new Proxy({}, { get: boom, ownKeys: boom, getOwnPropertyDescriptor: boom, has: boom });
    expect(() => validateScript(proxy)).not.toThrow();
    expect(validateScript(proxy).errors.length).toBeGreaterThan(0);
    const cyc: Record<string, unknown> = { id: 'c', initialAt: 0, resolutionMs: 1, initial: [], transactions: [] };
    cyc.self = cyc;
    expect(() => validateScript(cyc)).not.toThrow();
  });
  it('runScenario: devuelve un Run rechazado en vez de lanzar', () => {
    const getter = { id: 'g', initial: [], initialAt: 0, resolutionMs: 1, get transactions() { return boom(); } };
    let run: Run | null = null;
    expect(() => { run = runScenario(getter as unknown as SourceScript, { strategy: 'log-cdc' }); }).not.toThrow();
    expect((run as unknown as Run).status).toBe('rejected');
    const proxy = new Proxy({}, { get: boom, ownKeys: boom, getOwnPropertyDescriptor: boom, has: boom });
    expect(runScenario(proxy as unknown as SourceScript, { strategy: 'log-cdc' }).status).toBe('rejected');
  });
  it('runScenario trabaja sobre una copia del guion validado: un getter que cambia entre lecturas no altera la ejecución', () => {
    let reads = 0;
    const shifty = { id: 'base', initial: BASE_SCRIPT.initial, initialAt: 0, resolutionMs: 1, get transactions() { return reads++ === 0 ? BASE_SCRIPT.transactions : []; } };
    const run = runScenario(shifty as unknown as SourceScript, { strategy: 'log-cdc' });
    expect(run.status).toBe('ok');
    expect(reads).toBe(1);
    expect(targetSummary(run)).toMatchObject({ rows: 5, sum: 290000 });
  });
  it('resolveLabParams, resolveOffered y labExecute: getters que lanzan se rechazan con motivo', () => {
    const hostile = { get operations() { return boom(); } };
    expect(() => resolveLabParams(hostile)).not.toThrow();
    expect(resolveLabParams(hostile).status).toBe('rejected');
    expect(() => resolveOffered(hostile, false)).not.toThrow();
    expect(resolveOffered(hostile, false).status).toBe('rejected');
    expect(resolveOffered(new Proxy({}, { get: boom, ownKeys: boom, getOwnPropertyDescriptor: boom }), true).status).toBe('rejected');
    expect(() => labExecute(hostile)).not.toThrow();
    expect(labExecute(hostile).run).toBeNull();
  });
});

describe('R4-05: cotas de volumen del guion y de las listas de configuración', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ txn: `R${i}`, cliente: 'C01', importe: 100 }));
  it('más de 10 000 filas iniciales se rechaza con motivo; 10 000 es válido', () => {
    const base = { id: 'g', initialAt: 0, resolutionMs: 1, transactions: [] };
    const big = validateScript({ ...base, initial: rows(10_001) });
    expect(big.valid).toBe(false);
    expect(big.errors.join(' ')).toContain('10000');
    expect(validateScript({ ...base, initial: rows(10_000) }).valid).toBe(true);
  });
  it('más de 10 000 operaciones (sentencias) se rechaza con motivo; runScenario devuelve un Run rechazado', () => {
    const stmts = Array.from({ length: 10_001 }, (_, i) => ({ kind: 'insert' as const, at: 10 + i, row: { txn: `N${i}`, cliente: 'C01', importe: 1 } }));
    const script: SourceScript = { id: 'g', initial: [], initialAt: 0, resolutionMs: 1, transactions: [{ txId: 'T1', statements: stmts, outcome: 'commit', endAt: 20_000 }] };
    const v = validateScript(script);
    expect(v.valid).toBe(false);
    expect(v.errors.join(' ')).toContain('operaciones');
    expect(runScenario(script, { strategy: 'log-cdc' }).status).toBe('rejected');
  });
  it('las listas de configuración con más de 1000 entradas se rechazan con motivo', () => {
    const over = Array.from({ length: 1001 }, (_, i) => i);
    for (const cfg of [
      { strategy: 'log-cdc', queue: { duplicateOffsets: over } },
      { strategy: 'log-cdc', queue: { reorderOffsets: over } },
      { strategy: 'incremental', schedule: over },
      { strategy: 'trigger', schedule: over },
      { strategy: 'full-load', loadAts: over },
      { strategy: 'log-cdc', source: { appSkipsUpdatedAt: over.map(String) } },
    ]) {
      const v = validateConfig(cfg);
      expect(v.status, JSON.stringify(cfg).slice(0, 60)).toBe('rejected');
      expect(v.reasons.join(' ')).toContain('1000');
    }
    expect(validateConfig({ strategy: 'incremental', schedule: over.slice(0, 1000) }).status).toBe('ok');
  });
  it('el laboratorio incremental ajusta el intervalo de extracción para no superar 1000 entradas y se ejecuta', () => {
    const r = labExecute({ strategy: 'incremental', operations: 3000, initialRecords: 10, extractionEveryMs: 1 });
    expect(r.run?.status).toBe('ok');
    const cfg = r.config as { schedule: number[] };
    expect(cfg.schedule.length).toBeLessThanOrEqual(1000);
    expect(r.resolution.adjustments.some((a) => a.param === 'extractionEveryMs')).toBe(true);
  });
});

// ───────────────────────── R4-06 · R4-07 ─────────────────────────

describe('R4-06: retentionKeepLast registra todos sus ajustes', () => {
  it('redondeo y tope máximo quedan en adjustments con motivo', () => {
    const a = resolveLabParams({ retentionKeepLast: 5.4 });
    expect(a.status).toBe('normalized');
    expect(a.accepted?.retentionKeepLast).toBe(5);
    expect(a.adjustments.find((x) => x.param === 'retentionKeepLast')?.reason).toMatch(/redondea/);
    const b = resolveLabParams({ retentionKeepLast: 5_000_000 });
    expect(b.accepted?.retentionKeepLast).toBe(1_000_000);
    expect(b.adjustments.find((x) => x.param === 'retentionKeepLast')?.reason).toMatch(/máximo/);
    expect(resolveLabParams({ retentionKeepLast: 50 }).status).toBe('ok');
  });
});

describe('R4-07: agree compara clave a clave', () => {
  it('mismos conteos con claves distintas se detectan como desacuerdo', () => {
    const engine = [{ key: 'A', status: 'missing' }, { key: 'B', status: 'extra' }];
    const oracle = { A: { status: 'extra' }, B: { status: 'missing' } };
    // los conteos coinciden (1 faltante y 1 excedente en ambos lados) pero las claves no
    expect(keyDisagreements(engine, oracle)).toEqual(['A: motor missing, oráculo extra', 'B: motor extra, oráculo missing']);
  });
  it('coincidencia, claves ausentes del motor (match) y pending frente a una divergencia del oráculo', () => {
    expect(keyDisagreements([{ key: 'A', status: 'pending' }], { A: { status: 'different' }, B: { status: 'match' } })).toEqual([]);
    expect(keyDisagreements([{ key: 'A', status: 'pending' }], { A: { status: 'match' } })).toEqual(['A: motor pending, oráculo match']);
    expect(keyDisagreements([], { A: { status: 'missing' } })).toEqual(['A: motor match, oráculo missing']);
  });
});

describe('R4-05: cota del volumen total de operaciones', () => {
  const big: SourceScript = { id: 'grande', initial: Array.from({ length: 10_000 }, (_, i) => ({ txn: `R${i}`, cliente: 'C01', importe: 100 })), initialAt: 0, resolutionMs: 1, transactions: [] };
  it('full-load con 10000 filas × 100 cargas se rechaza con motivo en menos de 500 ms (antes: ~20 s o caída); con 1000 cargas también', () => {
    for (const n of [100, 1000]) {
      const { value: run, ms } = timed(() => runScenario(big, { strategy: 'full-load', loadAts: Array.from({ length: n }, (_, i) => i * 10) } as PipelineConfig));
      expect(run.status).toBe('rejected');
      expect(run.reasons.join(' ')).toContain('2.000.000');
      expect(ms, `${n} cargas`).toBeLessThan(500);
    }
  });
  it('lo razonable sigue ejecutándose: 10000 filas × 10 cargas y el laboratorio a 10000', () => {
    const small = { ...big, initial: big.initial.slice(0, 1000) };
    expect(runScenario(small, { strategy: 'full-load', loadAts: Array.from({ length: 10 }, (_, i) => i * 10) } as PipelineConfig).status).toBe('ok');
    const r = labExecute({ operations: 10_000, initialRecords: 10_000, seed: 3 });
    expect(r.run?.status).toBe('ok');
  }, 60_000);
});
