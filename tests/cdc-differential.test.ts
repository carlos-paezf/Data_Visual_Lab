/**
 * Pruebas diferenciales motor ↔ oráculo independiente (I16, I17, atomicidad I9 y políticas incorrectas).
 * El oráculo (`reference.ts`) no usa el motor; aquí solo se invoca la API pública del motor para compararla con él.
 */
import { describe, expect, it } from 'vitest';
import {
  ABORTED_SCRIPT,
  BASE_SCRIPT,
  INCIDENTS,
  SCRIPTS,
  consumerLog,
  metricsAt,
  reconcileAt,
  runScenario,
  stateAt,
  validateScript,
} from '../src/simulations/change-data-capture/domain';
import type { PipelineConfig, Reconciliation, Run, SourceScript, SourceTx, Statement } from '../src/simulations/change-data-capture/domain';
import {
  checkAtomicity,
  compareWithExpected,
  expectedState,
  type Comparison,
  type DestCommit,
  type ExpectedState,
  type OracleScript,
  type TargetRow as OracleTarget,
} from '../src/simulations/change-data-capture/domain/reference';
import { createRng } from '../src/shared/random/rng';
import type { Rng } from '../src/shared/random/rng';

/* ------------------------------ utilidades ------------------------------ */

const lastEnd = (s: SourceScript): number => s.transactions.reduce((m, t) => Math.max(m, t.endAt), s.initialAt);
const cutOf = (s: SourceScript, cfg: PipelineConfig): number => (cfg as { cut?: { at?: number } | null }).cut?.at ?? lastEnd(s);
const oracleOf = (s: SourceScript, cfg: PipelineConfig): ExpectedState => expectedState(s as unknown as OracleScript, { at: cutOf(s, cfg) });

function targetAt(run: Run, k: number = run.operations.length): OracleTarget[] {
  const rows = stateAt(run, k).target.rows;
  const out: OracleTarget[] = [];
  for (const key of Object.keys(rows)) {
    for (const r of rows[key]) out.push({ txn: key, cliente: r.cliente as string, importe: typeof r.importe === 'number' ? r.importe : Number.NaN, rowVersion: r.rowVersion ?? undefined });
  }
  return out;
}

const compareFinal = (run: Run, exp: ExpectedState): Comparison => compareWithExpected(exp, targetAt(run));

const run0 = (s: SourceScript, cfg: PipelineConfig): Run => {
  const r = runScenario(s, cfg);
  expect(r.status, JSON.stringify(r.reasons)).toBe('ok');
  return r;
};

/** Categorías del motor (reconcileAt) frente a las del oráculo (compareWithExpected), clave a clave. */
function categoriesAgree(run: Run, k: number, exp: ExpectedState): string | null {
  const eng: Reconciliation = reconcileAt(run, k, exp.rows);
  if (eng.verdict === 'not-evaluable') return null;
  const mine = compareWithExpected(exp, targetAt(run, k));
  const engMap = new Map(eng.rows.map((r) => [r.key, r.status]));
  for (const [key, v] of Object.entries(mine.perKey)) {
    const e = engMap.get(key) ?? 'match';
    if (e === 'pending') continue;
    if (e !== v.status) return `clave ${key}: motor=${e} oráculo=${v.status}`;
  }
  for (const key of engMap.keys()) if (!(key in mine.perKey)) return `clave ${key} solo en el motor`;
  if (eng.aggregates && eng.counts && eng.counts.pending === 0) {
    if (eng.aggregates.actualRows !== mine.targetRows || eng.aggregates.expectedRows !== mine.expectedRows) return 'filas agregadas distintas';
    if (eng.aggregates.diffCOP !== mine.difference) return `diffCOP motor=${eng.aggregates.diffCOP} oráculo=${mine.difference}`;
    if (eng.aggregates.expectedSum !== mine.expectedTotal) return 'suma esperada distinta';
  }
  return null;
}

/**
 * Registro de commits del destino derivado de las operaciones (`target.commit`). Los efectos de una transacción en un
 * commit son sus eventos aplicados en él más los que el consumidor descartó por obsoletos (la clave ya tenía una
 * versión posterior, I10): ambos están resueltos dentro de la misma unidad atómica.
 */
function commitLogOf(run: Run): DestCommit[] {
  const out: DestCommit[] = [];
  let unit: number[] = [];
  for (const op of run.operations) {
    if (op.actor === 'consumer' && op.kind === 'apply') unit = (op.detail?.offsets as number[] | undefined) ?? [];
    if (!(op.actor === 'target' && op.kind === 'commit' && op.detail?.offsets)) continue;
    const applied = (op.detail.offsets as number[]).filter((o) => run.events[o - 1].transactionId !== null);
    if (applied.length === 0) continue;
    const txIds = [...new Set(applied.map((o) => run.events[o - 1].transactionId as string))];
    const log = consumerLog(run, op.index);
    const staleOffsets = new Set(log.filter((e) => e.outcome === 'skipped-stale').map((e) => e.offset));
    const effects: Array<{ txId: string; key: string }> = [];
    for (const ev of run.events) {
      if (ev.transactionId === null || !txIds.includes(ev.transactionId)) continue;
      if (applied.includes(ev.offset) || unit.includes(ev.offset) || staleOffsets.has(ev.offset)) effects.push({ txId: ev.transactionId, key: ev.businessKey });
    }
    out.push({ commitId: `op${op.index}`, txIds, effects });
  }
  return out;
}

const CDC: PipelineConfig = { strategy: 'log-cdc' };

/* ------------------------------ generador de guiones ------------------------------ */

interface Open {
  endAt: number;
  commit: boolean;
  inserted: string[];
  deleted: string[];
  touched: string[];
}

/** Guion aleatorio válido: abortadas, transacciones intercaladas (claves disjuntas), borrados y reinserciones de claves. */
function genScript(seed: number): SourceScript {
  const rng: Rng = createRng(seed * 7919 + 13);
  const pool = Array.from({ length: 10 }, (_, i) => `K${String(i + 1).padStart(2, '0')}`);
  const nInit = rng.int(2, 6);
  const initial = pool.slice(0, nInit).map((txn) => ({ txn, cliente: `C${rng.int(1, 5)}`, importe: rng.int(1, 200) * 500, updatedAt: 1 }));
  const avail = new Set(initial.map((r) => r.txn)); // presentes y sin bloquear
  const free = new Set(pool.slice(nInit)); // ausentes y sin bloquear (insertables)
  const open: Open[] = [];
  const used = new Set<number>();
  const txs: SourceTx[] = [];
  const n = rng.int(3, 16);
  let t = 20_000;
  const finalize = (now: number): void => {
    for (let i = open.length - 1; i >= 0; i--) {
      const o = open[i];
      if (o.endAt > now) continue;
      for (const k of o.touched) if (!(o.commit && o.deleted.includes(k))) avail.add(k);
      if (o.commit) {
        for (const k of o.inserted) avail.add(k);
        for (const k of o.deleted) free.add(k);
      } else for (const k of o.inserted) free.add(k);
      open.splice(i, 1);
    }
  };
  const take = (set: Set<string>): string | null => {
    const l = [...set];
    if (l.length === 0) return null;
    const k = l[rng.int(0, l.length - 1)];
    set.delete(k);
    return k;
  };
  for (let i = 0; i < n; i++) {
    finalize(t);
    const commit = rng.random() >= 0.22;
    const o: Open = { endAt: 0, commit, inserted: [], deleted: [], touched: [] };
    const mine = new Set<string>(); // presentes dentro de la transacción (propias)
    const stmts: Statement[] = [];
    const size = rng.int(1, 4);
    for (let j = 0; j < size; j++) {
      const at = t + j * 100;
      const roll = rng.random();
      if (roll < 0.3 && free.size > 0) {
        const k = take(free) as string;
        o.inserted.push(k);
        mine.add(k);
        stmts.push({ kind: 'insert', at, row: { txn: k, cliente: `C${rng.int(1, 5)}`, importe: rng.int(1, 200) * 500 } });
      } else {
        let k: string | null = mine.size > 0 && rng.random() < 0.4 ? [...mine][rng.int(0, mine.size - 1)] : take(avail);
        if (k === null && mine.size > 0) k = [...mine][0];
        if (k === null) {
          const f = take(free);
          if (f === null) continue;
          o.inserted.push(f);
          mine.add(f);
          stmts.push({ kind: 'insert', at, row: { txn: f, cliente: `C${rng.int(1, 5)}`, importe: rng.int(1, 200) * 500 } });
          continue;
        }
        if (!mine.has(k)) {
          o.touched.push(k);
          mine.add(k);
        }
        if (rng.random() < 0.35) {
          mine.delete(k);
          if (!o.inserted.includes(k)) o.deleted.push(k);
          else o.inserted.splice(o.inserted.indexOf(k), 1); // insertar y borrar en la misma transacción: sin efecto neto sobre claves
          stmts.push({ kind: 'delete', at, key: k });
        } else {
          const set: { importe: number; cliente?: string } = { importe: rng.int(1, 200) * 500 };
          if (rng.random() < 0.3) set.cliente = `C${rng.int(1, 5)}`;
          stmts.push({ kind: 'update', at, key: k, set });
        }
      }
    }
    if (stmts.length === 0) continue;
    const long = rng.random() < 0.3;
    let endAt = t + (size - 1) * 100 + (long ? rng.int(2500, 9000) : rng.int(50, 400));
    while (used.has(endAt)) endAt++;
    used.add(endAt);
    o.endAt = endAt;
    // Claves insertadas y borradas dentro de la misma transacción vuelven a estar libres tras su fin.
    open.push(o);
    txs.push({ txId: `G${String(txs.length + 1).padStart(3, '0')}`, statements: stmts, outcome: commit ? 'commit' : 'rollback', endAt });
    t += rng.int(800, 1500);
  }
  return { id: `rnd-${seed}`, initial, initialAt: 0, resolutionMs: 1, transactions: txs };
}

const SEEDS = Array.from({ length: 320 }, (_, i) => i + 1);

/* ------------------------------ 1 · I16 ------------------------------ */

describe('CDC diferencial · I16 · Full Load y CDC correctos frente al oráculo', () => {
  for (const script of [BASE_SCRIPT, ABORTED_SCRIPT]) {
    it(`guion ${script.id}: Full Load y las cuatro garantías CDC coinciden con el oráculo y entre sí`, () => {
      const cfgs: Record<string, PipelineConfig> = {
        'full-load': { strategy: 'full-load' },
        'cdc-defaults': CDC,
        'consistent-cut': { strategy: 'log-cdc', connector: { snapshot: { mode: 'consistent-cut' } } },
        'commit-only': { strategy: 'log-cdc', connector: { emitMode: 'commit-only' } },
        'versioned-upsert': { strategy: 'log-cdc', consumer: { applyPolicy: 'versioned-upsert' } },
        'after-commit': { strategy: 'log-cdc', consumer: { checkpointPolicy: 'after-commit' } },
        'cdc-todas': { strategy: 'log-cdc', connector: { emitMode: 'commit-only', snapshot: { mode: 'consistent-cut' } }, consumer: { applyPolicy: 'versioned-upsert', checkpointPolicy: 'after-commit' } },
      };
      const exp = expectedState(script as unknown as OracleScript, { at: lastEnd(script) });
      expect(exp.count).toBe(5);
      expect(exp.total).toBe(290000);
      const finals: string[] = [];
      for (const [name, cfg] of Object.entries(cfgs)) {
        const run = run0(script, cfg);
        const c = compareFinal(run, exp);
        expect(c.converged, `${name}: ${JSON.stringify(c.perKey)}`).toBe(true);
        expect(c.targetRows).toBe(5);
        expect(c.targetTotal).toBe(290000);
        expect(categoriesAgree(run, run.operations.length, exp)).toBeNull();
        finals.push(JSON.stringify(targetAt(run).sort((a, b) => a.txn.localeCompare(b.txn))));
      }
      expect(new Set(finals).size).toBe(1); // idénticos entre sí (claves, cliente, importe, rowVersion)
      expect(targetAt(run0(script, CDC)).find((r) => r.txn === 'T001')?.rowVersion).toBe(2);
    });
  }
});

/* ------------------------------ 2 · I17 ------------------------------ */

describe('CDC diferencial · I17 · incremental sin detección de borrados', () => {
  it('base: 6 filas, 365000, T003 extra, diferencia +75000', () => {
    const cfg: PipelineConfig = { strategy: 'incremental', writeMode: 'upsert', deleteHandling: 'none' };
    const run = run0(BASE_SCRIPT, cfg);
    const exp = oracleOf(BASE_SCRIPT, cfg);
    const c = compareFinal(run, exp);
    expect(c.targetRows).toBe(6);
    expect(c.targetTotal).toBe(365000);
    expect(c.extra).toEqual(['T003']);
    expect(c.missing).toEqual([]);
    expect(c.different).toEqual([]);
    expect(c.difference).toBe(75000);
    expect(categoriesAgree(run, run.operations.length, exp)).toBeNull();
  });
});

/* ------------------------------ 3 · Propiedad diferencial ------------------------------ */

describe('CDC diferencial · propiedad con guiones aleatorios', () => {
  it('los guiones generados son válidos y variados', () => {
    let aborted = 0;
    let deletes = 0;
    let reinserts = 0;
    let overlapping = 0;
    for (const seed of SEEDS) {
      const s = genScript(seed);
      const v = validateScript(s);
      expect(v.valid, `semilla ${seed}: ${v.errors.join('; ')}`).toBe(true);
      aborted += s.transactions.filter((t) => t.outcome === 'rollback').length;
      const sorted = [...s.transactions].sort((a, b) => a.endAt - b.endAt);
      const deleted = new Set<string>();
      for (const t of sorted) {
        if (t.outcome !== 'commit') continue;
        for (const st of t.statements) {
          if (st.kind === 'delete') {
            deletes++;
            deleted.add(st.key);
          } else if (st.kind === 'insert' && deleted.has(st.row.txn)) reinserts++;
        }
      }
      for (const a of s.transactions) for (const b of s.transactions) if (a !== b && a.statements[0].at < b.endAt && b.statements[0].at < a.endAt) overlapping++;
    }
    expect(aborted).toBeGreaterThan(30);
    expect(deletes).toBeGreaterThan(30);
    expect(reinserts).toBeGreaterThan(5);
    expect(overlapping).toBeGreaterThan(50);
  });

  it('CDC correcto (duplicados, reordenamientos, crashes after-commit, reinicio del conector, cortes) converge exactamente', () => {
    const failures: string[] = [];
    for (const seed of SEEDS) {
      const s = genScript(seed);
      const rng = createRng(seed + 99);
      const committed = s.transactions.filter((t) => t.outcome === 'commit');
      const cfg: Record<string, unknown> = { strategy: 'log-cdc' };
      const consumer: Record<string, unknown> = { checkpointPolicy: rng.pick(['after-commit', 'same-transaction']), dedupPolicy: rng.pick(['none', 'event-id', 'position']) };
      if (rng.random() < 0.3) consumer.txBoundary = 'per-event';
      if (committed.length > 0 && rng.random() < 0.5) {
        const point = rng.pick(['after-target-commit', 'before-target-commit', 'between-events']);
        consumer.crash = { at: point, txId: rng.pick(committed).txId, eventIndex: 1, restartAfterMs: rng.int(100, 3000) };
      }
      cfg.consumer = consumer;
      if (rng.random() < 0.5) cfg.queue = { random: { seed: rng.int(1, 10_000), duplicatePct: rng.int(0, 40), reorderPct: rng.int(0, 40) } };
      if (rng.random() < 0.3) cfg.connector = { restart: { at: lastEnd(s) + 1000, rewindTransactions: rng.int(1, 3) } };
      if (rng.random() < 0.3) {
        const ends = s.transactions.map((t) => t.endAt);
        cfg.cut = { at: rng.pick(ends) + rng.int(0, 1) };
      }
      const pc = cfg as unknown as PipelineConfig;
      const run = runScenario(s, pc);
      if (run.status !== 'ok') {
        failures.push(`semilla ${seed}: config rechazada ${run.reasons.join('|')}`);
        continue;
      }
      const exp = oracleOf(s, pc);
      if (exp.error) {
        failures.push(`semilla ${seed}: oráculo con error ${exp.error.reason}`);
        continue;
      }
      const c = compareFinal(run, exp);
      if (!c.converged) failures.push(`semilla ${seed}: no converge cfg=${JSON.stringify(cfg)} missing=${c.missing} extra=${c.extra} different=${c.different} dup=${c.duplicates}`);
      const cat = categoriesAgree(run, run.operations.length, exp);
      if (cat) failures.push(`semilla ${seed}: categorías ${cat}`);
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('Full Load atomic-replace converge exactamente (con y sin corte)', () => {
    const failures: string[] = [];
    for (const seed of SEEDS) {
      const s = genScript(seed);
      const rng = createRng(seed + 5);
      const cfg: Record<string, unknown> = { strategy: 'full-load', writeMode: 'atomic-replace' };
      if (rng.random() < 0.4) cfg.cut = { at: rng.pick(s.transactions.map((t) => t.endAt)) };
      const pc = cfg as unknown as PipelineConfig;
      const run = runScenario(s, pc);
      if (run.status !== 'ok') {
        failures.push(`semilla ${seed}: rechazada`);
        continue;
      }
      const c = compareFinal(run, oracleOf(s, pc));
      if (!c.converged) failures.push(`semilla ${seed}: ${JSON.stringify(cfg)} ${JSON.stringify(c.perKey)}`);
    }
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it('incremental sin detección de borrados: solo `extra` de claves borradas o casos A3 de transacciones largas', () => {
    let extras = 0;
    let a3 = 0;
    const unexplained: string[] = [];
    for (const seed of SEEDS) {
      const s = genScript(seed);
      for (const cursorKind of ['timestamp', 'sequence'] as const) {
        const cfg: PipelineConfig = { strategy: 'incremental', cursorKind, deleteHandling: 'none', writeMode: 'upsert' };
        const run = runScenario(s, cfg);
        if (run.status !== 'ok') {
          unexplained.push(`semilla ${seed}: rechazada`);
          continue;
        }
        const exp = oracleOf(s, cfg);
        const c = compareFinal(run, exp);
        // Claves tocadas por una transacción «tardía» (A3): confirma después de que otra, con instantes de sentencia
        // posteriores, ya hubiera movido el cursor más allá de las sentencias de esta transacción.
        const committed = s.transactions.filter((t) => t.outcome === 'commit');
        const lateKeys = new Set<string>();
        for (const t of committed) {
          const minAt = Math.min(...t.statements.map((x) => x.at));
          const overtaken = committed.some((u) => u !== t && u.endAt < t.endAt && Math.max(...u.statements.map((x) => x.at)) >= minAt);
          if (overtaken) for (const st of t.statements) lateKeys.add(st.kind === 'insert' ? st.row.txn : st.key);
        }
        for (const [key, v] of Object.entries(c.perKey)) {
          if (v.status === 'match') continue;
          if (v.status === 'extra' && !(key in exp.rows)) {
            extras++;
            continue;
          }
          if (lateKeys.has(key) && (v.status === 'missing' || v.status === 'different')) {
            a3++;
            continue;
          }
          unexplained.push(`semilla ${seed} ${cursorKind}: ${key} ${v.status} ${JSON.stringify(v.fields ?? '')}`);
        }
        const cat = categoriesAgree(run, run.operations.length, exp);
        if (cat) unexplained.push(`semilla ${seed} ${cursorKind}: categorías ${cat}`);
      }
    }
    expect(unexplained.slice(0, 8)).toEqual([]);
    expect(extras).toBeGreaterThan(20);
    expect(a3).toBeGreaterThan(0); // el caso A3 existe en el conjunto y está clasificado, no oculto
  });
});

/* ------------------------------ 4 · Atomicidad ------------------------------ */

describe('CDC diferencial · atomicidad (I9)', () => {
  it('txBoundary atomic: ningún commit del destino viola la atomicidad (con duplicados, reorden y crashes)', () => {
    const violations: string[] = [];
    let commits = 0;
    for (const seed of SEEDS) {
      const s = genScript(seed);
      const rng = createRng(seed + 31);
      const committed = s.transactions.filter((t) => t.outcome === 'commit');
      const consumer: Record<string, unknown> = { txBoundary: 'atomic' };
      if (committed.length > 0 && rng.random() < 0.5) consumer.crash = { at: rng.pick(['after-target-commit', 'before-target-commit']), txId: rng.pick(committed).txId, restartAfterMs: 500 };
      const cfg = { strategy: 'log-cdc', consumer, queue: { random: { seed, duplicatePct: rng.int(0, 30), reorderPct: rng.int(0, 30) } } } as unknown as PipelineConfig;
      const run = run0(s, cfg);
      const log = commitLogOf(run);
      commits += log.length;
      for (const v of checkAtomicity(log, s as unknown as OracleScript)) violations.push(`semilla ${seed}: ${JSON.stringify(v)}`);
    }
    expect(commits).toBeGreaterThan(300);
    expect(violations.slice(0, 5)).toEqual([]);
  });

  it('atomic + crash en C104: el destino solo pasa por estados de prefijo de transacciones (nunca parcial)', () => {
    const cfg: PipelineConfig = { strategy: 'log-cdc', consumer: { txBoundary: 'atomic', crash: { at: 'between-events', txId: 'C104', eventIndex: 1, restartAfterMs: 5000 } } };
    const run = run0(BASE_SCRIPT, cfg);
    const prefixes = [0, ...BASE_SCRIPT.transactions.map((t) => t.endAt)].map((at) => expectedState(BASE_SCRIPT as unknown as OracleScript, { at }));
    let loaded = false; // la carga del snapshot es gradual (evento por fila); se comprueba desde que el destino contiene el estado inicial
    for (let k = 0; k <= run.operations.length; k++) {
      const t = targetAt(run, k);
      if (!loaded) loaded = compareWithExpected(prefixes[0], t).converged;
      if (!loaded) continue;
      expect(
        prefixes.some((p) => compareWithExpected(p, t).converged),
        `posición ${k}: estado del destino no es un prefijo de transacciones`,
      ).toBe(true);
    }
    expect(checkAtomicity(commitLogOf(run), BASE_SCRIPT as unknown as OracleScript)).toEqual([]);
  });

  it('per-event + crash entre eventos de C104: el oráculo detecta el estado parcial y la reentrega lo repara', () => {
    const cfg: PipelineConfig = { strategy: 'log-cdc', consumer: { txBoundary: 'per-event', crash: { at: 'between-events', txId: 'C104', eventIndex: 1, restartAfterMs: 5000 } } };
    const run = run0(BASE_SCRIPT, cfg);
    const crashAt = run.operations.find((o) => o.actor === 'consumer' && o.kind === 'crash');
    expect(crashAt).toBeDefined();
    const full = expectedState(BASE_SCRIPT as unknown as OracleScript, { at: 42_000 });
    const partial = compareWithExpected(full, targetAt(run, (crashAt as { index: number }).index));
    expect(partial.converged).toBe(false);
    expect(partial.missing).toEqual(['T009']);
    expect(partial.perKey.T001.status).toBe('match'); // la mitad de la transacción ya es visible
    expect(partial.difference).toBe(-40000);
    expect(categoriesAgree(run, (crashAt as { index: number }).index, full)).toBeNull();
    const v = checkAtomicity(commitLogOf(run), BASE_SCRIPT as unknown as OracleScript);
    expect(v.some((x) => x.txId === 'C104' && x.kind === 'partial-transaction' && x.keys.includes('T009'))).toBe(true);
    expect(compareFinal(run, full).converged).toBe(true); // converge tras la reentrega
  });
});

/* ------------------------------ 5 · Políticas incorrectas e incidentes ------------------------------ */

function verdictOf(scriptId: string, cfg: PipelineConfig): { run: Run; c: Comparison; exp: ExpectedState; notEvaluable: boolean } {
  const script = SCRIPTS[scriptId];
  const run = run0(script, cfg);
  const exp = oracleOf(script, cfg);
  const eng = reconcileAt(run, run.operations.length, exp.rows);
  return { run, c: compareFinal(run, exp), exp, notEvaluable: eng.verdict === 'not-evaluable' };
}

describe('CDC diferencial · políticas incorrectas: ninguna divergencia oculta', () => {
  const mustDiverge: Array<[string, string, PipelineConfig]> = [
    ['blind-upsert + reorden', 'hotkey', { strategy: 'log-cdc', queue: { reorderOffsets: [6, 7] }, consumer: { applyPolicy: 'blind-upsert' } }],
    ['append + duplicado', 'base', { strategy: 'log-cdc', queue: { duplicateOffsets: [5] }, consumer: { applyPolicy: 'append' } }],
    ['as-read + A201', 'aborted', { strategy: 'log-cdc', connector: { emitMode: 'as-read' }, consumer: { txBoundary: 'per-event' } }],
    ['before-commit + crash', 'base', { strategy: 'log-cdc', consumer: { checkpointPolicy: 'before-commit', crash: { at: 'before-target-commit', txId: 'C102' } } }],
    ['retención perdida', 'base', { strategy: 'log-cdc', disconnect: { from: 15000, to: 45000 }, retention: { keepLast: 3 } }],
  ];
  for (const [name, scriptId, cfg] of mustDiverge) {
    it(`${name}: el oráculo no converge o el motor declara no evaluable`, () => {
      const v = verdictOf(scriptId, cfg);
      expect(v.c.converged || !v.notEvaluable ? !v.c.converged : true).toBe(true);
      if (!v.notEvaluable) expect(v.c.converged).toBe(false);
      expect(categoriesAgree(v.run, v.run.operations.length, v.exp)).toBeNull();
    });
  }

  it('retención perdida: el motor declara recovery-required / not-evaluable (no «convergido»)', () => {
    const v = verdictOf('base', mustDiverge[4][2]);
    expect(stateAt(v.run, v.run.operations.length).connector.status).toBe('recovery-required');
    expect(v.notEvaluable).toBe(true);
    expect(v.c.converged).toBe(false);
  });

  it('as-read + A201: T007 diverge con 99000 (valor nunca confirmado)', () => {
    const v = verdictOf('aborted', mustDiverge[2][2]);
    expect(v.c.perKey.T007.status).toBe('different');
    expect(v.c.perKey.T007.fields?.[0]).toEqual({ field: 'importe', expected: 55000, actual: 99000 });
  });

  it('append + duplicado: T008 aparece duplicado', () => {
    const v = verdictOf('base', mustDiverge[1][2]);
    expect(v.c.duplicates.length).toBeGreaterThan(0);
  });

  it('catálogo de incidentes: la activación diverge (o no es evaluable); la recuperación converge', () => {
    const selfHealing = new Set([9, 15]);
    // 12: la activación solo es parcial en posiciones intermedias (se comprueba aparte); al final la reentrega converge.
    const convergesAtEnd = new Set([12]);
    const hiddenDivergence: string[] = [];
    const summary: string[] = [];
    for (const inc of INCIDENTS) {
      const act = verdictOf(inc.activation.scriptId, inc.activation.config);
      const eng = reconcileAt(act.run, act.run.operations.length, act.exp.rows);
      const engineClaimsOk = eng.verdict === 'evaluated' && eng.rows.every((r) => r.status === 'match');
      if (selfHealing.has(inc.id)) {
        expect(act.c.converged, `incidente ${inc.id} debe recuperarse solo`).toBe(true);
      } else if (!convergesAtEnd.has(inc.id) && !act.notEvaluable && act.c.converged) {
        hiddenDivergence.push(`incidente ${inc.id} (${inc.key}): la activación converge con el oráculo`);
      }
      if (engineClaimsOk !== (act.c.converged && !act.notEvaluable)) hiddenDivergence.push(`incidente ${inc.id}: motor=${engineClaimsOk} oráculo=${act.c.converged}`);
      const cat = categoriesAgree(act.run, act.run.operations.length, act.exp);
      if (cat) hiddenDivergence.push(`incidente ${inc.id}: ${cat}`);
      summary.push(`${inc.id}:${act.notEvaluable ? 'NE' : act.c.converged ? 'ok' : 'div'}`);
      if (inc.recoveryScenario) {
        const rec = verdictOf(inc.recoveryScenario.scriptId, inc.recoveryScenario.config);
        if (inc.id === 19) {
          // Con `append` cada UPDATE añade una fila por diseño (T001, T002); lo que la deduplicación por posición debe evitar es la re-captura de T009.
          expect(rec.c.perKey.T009?.status, 'incidente 19 recuperación').toBe('match');
          expect(act.c.perKey.T009?.status, 'incidente 19 activación').toBe('duplicate');
        } else if (rec.notEvaluable || !rec.c.converged) hiddenDivergence.push(`incidente ${inc.id}: la recuperación no converge (${rec.notEvaluable ? 'no evaluable' : JSON.stringify(rec.c.perKey)})`);
      }
    }
    expect(hiddenDivergence, summary.join(' ')).toEqual([]);
  });

  it('barrido aleatorio con políticas incorrectas: el motor nunca declara convergido lo que el oráculo no confirma', () => {
    let diverged = 0;
    const problems: string[] = [];
    for (const seed of SEEDS.slice(0, 160)) {
      const s = genScript(seed);
      const rng = createRng(seed + 777);
      const committed = s.transactions.filter((t) => t.outcome === 'commit');
      const consumer: Record<string, unknown> = { applyPolicy: rng.pick(['blind-upsert', 'append', 'versioned-upsert']) };
      if (committed.length > 0 && rng.random() < 0.6) consumer.crash = { at: rng.pick(['before-target-commit', 'after-target-commit']), txId: rng.pick(committed).txId };
      if (rng.random() < 0.5) consumer.checkpointPolicy = 'before-commit';
      const cfgObj: Record<string, unknown> = { strategy: 'log-cdc', consumer, queue: { random: { seed, duplicatePct: rng.int(0, 40), reorderPct: rng.int(0, 40) } } };
      if (rng.random() < 0.4) cfgObj.connector = { emitMode: 'as-read' };
      const cfg = cfgObj as unknown as PipelineConfig;
      const run = runScenario(s, cfg);
      if (run.status !== 'ok') continue;
      const exp = oracleOf(s, cfg);
      const eng = reconcileAt(run, run.operations.length, exp.rows);
      const mine = compareFinal(run, exp);
      const engineConverged = eng.verdict === 'evaluated' && eng.rows.every((r) => r.status === 'match');
      if (!mine.converged) diverged++;
      if (engineConverged !== mine.converged && eng.verdict === 'evaluated') problems.push(`semilla ${seed}: motor=${engineConverged} oráculo=${mine.converged} cfg=${JSON.stringify(cfg)}`);
      const cat = categoriesAgree(run, run.operations.length, exp);
      if (cat) problems.push(`semilla ${seed}: ${cat}`);
    }
    expect(problems.slice(0, 5)).toEqual([]);
    expect(diverged).toBeGreaterThan(10); // la prueba no es vacía
  });
});

describe('CDC diferencial · sensibilidad (mutaciones del motor)', () => {
  it('el oráculo detecta las garantías desactivadas con MutationHooks', () => {
    const hooks: Array<[string, { breakVersionCheck?: boolean; breakCommitOnly?: boolean }]> = [
      ['breakVersionCheck', { breakVersionCheck: true }],
      ['breakCommitOnly', { breakCommitOnly: true }],
    ];
    for (const [name, h] of hooks) {
      let detected = 0;
      for (const seed of SEEDS.slice(0, 120)) {
        const s = genScript(seed);
        const cfg: PipelineConfig = { strategy: 'log-cdc', queue: { random: { seed, duplicatePct: 20, reorderPct: 40 } } };
        const run = runScenario(s, cfg, h);
        if (run.status === 'ok' && !compareFinal(run, oracleOf(s, cfg)).converged) detected++;
      }
      expect(detected, name).toBeGreaterThan(0);
    }
  });
});

/* ------------------------------ 6 · Reconciliación del motor ------------------------------ */

describe('CDC diferencial · reconcileAt coincide con compareWithExpected', () => {
  it('categoría a categoría en todas las posiciones intermedias de varias ejecuciones', () => {
    const cases: Array<[SourceScript, PipelineConfig]> = [
      [BASE_SCRIPT, CDC],
      [ABORTED_SCRIPT, { strategy: 'log-cdc', connector: { emitMode: 'as-read' }, consumer: { txBoundary: 'per-event' } }],
      [BASE_SCRIPT, { strategy: 'incremental', deleteHandling: 'none' }],
      [BASE_SCRIPT, { strategy: 'full-load', writeMode: 'append', loadAts: [10_000, 30_000] }],
      [SCRIPTS.hotkey, { strategy: 'log-cdc', queue: { reorderOffsets: [6, 7] }, consumer: { applyPolicy: 'blind-upsert' } }],
    ];
    for (const [s, cfg] of cases) {
      const run = run0(s, cfg);
      const exp = oracleOf(s, cfg);
      for (let k = 0; k <= run.operations.length; k += 1) {
        expect(categoriesAgree(run, k, exp), `${s.id}/${(cfg as { strategy: string }).strategy} posición ${k}`).toBeNull();
      }
    }
  });

  it('las métricas reconcile.* del motor coinciden con el oráculo', () => {
    const cfg: PipelineConfig = { strategy: 'incremental', deleteHandling: 'none' };
    const run = run0(BASE_SCRIPT, cfg);
    const exp = oracleOf(BASE_SCRIPT, cfg);
    const c = compareFinal(run, exp);
    const m = new Map(metricsAt(run, run.operations.length, exp.rows).map((x) => [x.id, x.value]));
    expect(m.get('reconcile.extra')).toBe(c.extra.length);
    expect(m.get('reconcile.missing')).toBe(c.missing.length);
    expect(m.get('reconcile.different')).toBe(c.different.length);
    expect(m.get('reconcile.duplicate')).toBe(c.duplicates.length);
    expect(m.get('reconcile.diffCOP')).toBe(c.difference);
  });
});
