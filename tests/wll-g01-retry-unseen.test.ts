/**
 * G01-D1 · con política retry, un delete/update/merge NO puede borrar ni modificar una fila que el escritor no vio en su base
 * (llegó por un append concurrente). Corrección: la huella registra las claves PEDIDAS aunque no existan en la base (writeKeys), de modo
 * que chocan con las insertKeys del append; tras el rebase se revalida además que el plan no afecte claves no pedidas.
 * Sin falsos positivos: un append de otra clave o de otra partición no impide el retry legítimo.
 */
import { describe, expect, it } from 'vitest';
import type { ConflictPolicy, Row } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { publish, stage } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { StageHandle, TableState, TableWriteRequest } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { S0_ROWS, byTxn, del, ins, mk, ok, reqOf, rowsAt, testIO, upd } from './wll-b2-helpers';

const key = (txn: string): string => JSON.stringify([txn]);
const row = (txn: string, cliente: string, importe: number): Row => ({ txn, cliente, importe, fecha: '2026-12-01' });

const MODES: readonly { name: string; extra: Pick<TableWriteRequest, 'mode'> & { deleteKind?: 'position' | 'equality' } }[] = [
  { name: 'CoW', extra: { mode: 'cow' } },
  { name: 'MoR posición', extra: { mode: 'mor', deleteKind: 'position' } },
  { name: 'MoR igualdad', extra: { mode: 'mor', deleteKind: 'equality' } },
];

const v1 = (spec: readonly string[] = []): TableState => ok(mk({ rowsPerFile: 2, partitionSpec: spec }), { kind: 'append', changes: S0_ROWS.map(ins) });

/** Escritor W prepara su cambio sobre V1; otro escritor A publica un append antes; luego W publica. */
function race(spec: readonly string[], w: Partial<TableWriteRequest> & Pick<TableWriteRequest, 'kind' | 'changes'>, appended: Row) {
  const s1 = v1(spec);
  const sw = stage(s1, reqOf({ baseVersion: 1, writerId: 'W', policy: 'retry', ...w }), testIO);
  const sa = stage(sw.state, reqOf({ kind: 'append', baseVersion: 1, writerId: 'A', policy: 'abort', changes: [ins(appended)] }), testIO);
  const pa = publish(sa.state, sa.handle);
  expect(pa.outcome.status).toBe('committed');
  const pw = publish(pa.state, sw.handle);
  return { sw, pw, state: pw.state };
}

describe('G01-D1 · el retry no toca filas que el escritor no vio', () => {
  for (const m of MODES) {
    for (const kind of ['delete', 'update'] as const) {
      const changes = (k: string) => (kind === 'delete' ? [del('T001'), del(k)] : [upd('T001', 1), upd(k, 5)]);
      describe(`${m.name} · ${kind}`, () => {
        it('append de la MISMA clave concurrente: aborta por conflicto con la clave como evidencia y la fila nueva queda intacta', () => {
          const { pw, state } = race([], { kind, changes: changes('A9'), ...m.extra }, row('A9', 'C01', 777));
          expect(pw.outcome.status).toBe('aborted');
          if (pw.outcome.status !== 'aborted') return;
          expect(pw.outcome.reason).toBe('conflict');
          expect(pw.outcome.conflictKeys).toContain(`clave ${key('A9')}`);
          expect(pw.outcome.detail).toContain(key('A9'));
          expect(state.meta.current).toBe(2);
          expect(byTxn(rowsAt(state, 'current'))['A9']).toBe(777);
          expect(byTxn(rowsAt(state, 'current'))['T001']).toBe(100000); // el abort no aplica NINGÚN cambio del lote
        });
        it('append de OTRA clave: el retry legítimo se confirma (sin falso positivo) y no toca la clave ajena', () => {
          const { pw, state } = race([], { kind, changes: changes('A9'), ...m.extra }, row('A10', 'C01', 777));
          expect(pw.outcome).toMatchObject({ status: 'committed', retries: 1 });
          const now = byTxn(rowsAt(state, 'current'));
          expect(now['A10']).toBe(777);
          expect(now['A9']).toBeUndefined();
          if (kind === 'delete') expect(now['T001']).toBeUndefined();
          else expect(now['T001']).toBe(1);
        });
        it('append en OTRA partición (otro cliente) con claves distintas: el retry se confirma', () => {
          const { pw, state } = race(['cliente'], { kind, changes: changes('A9'), ...m.extra }, row('A10', 'C07', 777));
          expect(pw.outcome).toMatchObject({ status: 'committed', retries: 1 });
          expect(byTxn(rowsAt(state, 'current'))['A10']).toBe(777);
        });
        it('append de la misma clave en otra partición: también aborta (la clave manda, no la partición)', () => {
          const { pw } = race(['cliente'], { kind, changes: changes('A9'), ...m.extra }, row('A9', 'C07', 777));
          expect(pw.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
        });
      });
    }
    it(`${m.name} · merge: actualizar o insertar una clave que otro append publicó antes aborta (conflictKeys con la clave); otra clave confirma`, () => {
      // Decisión de Opus: también el merge (un upd de una clave no vista aborta). Cambia la expectativa de R2-02.
      const same = race([], { kind: 'merge', changes: [upd('T001', 1), upd('A9', 5)], ...m.extra }, row('A9', 'C01', 777));
      expect(same.pw.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
      if (same.pw.outcome.status === 'aborted') expect(same.pw.outcome.conflictKeys).toContain(`clave ${key('A9')}`);
      expect(byTxn(rowsAt(same.state, 'current'))['T001']).toBe(100000);
      const insSame = race([], { kind: 'merge', changes: [upd('T001', 1), ins(row('A9', 'C01', 5))], ...m.extra }, row('A9', 'C01', 777));
      expect(insSame.pw.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
      const other = race([], { kind: 'merge', changes: [upd('T001', 1), upd('A9', 5)], ...m.extra }, row('A10', 'C01', 777));
      expect(other.pw.outcome).toMatchObject({ status: 'committed', retries: 1 });
    });
  }

  it('la huella registra las claves pedidas ausentes (writeKeys) y no las confunde con insertKeys', () => {
    const s1 = v1();
    const st = stage(s1, reqOf({ kind: 'delete', baseVersion: 1, writerId: 'W', policy: 'retry', changes: [del('T001'), del('A9')] }), testIO);
    expect(st.handle.footprint.writeKeys).toEqual(expect.arrayContaining([key('T001'), key('A9')]));
    expect(st.handle.footprint.insertKeys).toEqual([]);
  });

  it('un delete de una clave ausente sin otro efecto sigue rechazándose al preparar (sin cambio efectivo)', () => {
    const st = stage(v1(), reqOf({ kind: 'delete', baseVersion: 1, writerId: 'W', policy: 'retry', changes: [del('A9')] }), testIO);
    expect(st.handle.status).toBe('rejected');
  });

  it('política abort y fail-on-any no cambian: abortan ante la base cambiada', () => {
    for (const policy of ['abort', 'fail-on-any'] as const) {
      const { pw } = race([], { kind: 'delete', changes: [del('T001'), del('A9')], policy }, row('A10', 'C01', 1));
      expect(pw.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
    }
  });
});

/* ───────────── fuzz contra un modelo serial ───────────── */

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const EXISTING = ['T001', 'T002', 'T003', 'T007'];
const ABSENT = ['A1', 'A2', 'A3', 'A4', 'A5'];

interface FuzzStats { retryCommits: number; aborts: number; unseenAttempts: number }

/** Devuelve las violaciones: un commit con retry que modificó/borró una fila que su base (V1) no contenía. */
function fuzzCase(seed: number, stats: FuzzStats): string[] {
  const rnd = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  const violations: string[] = [];
  const spec = rnd() < 0.5 ? [] : ['cliente'];
  let s = v1(spec);
  const n = 2 + Math.floor(rnd() * 2);
  const handles: StageHandle[] = [];
  for (let i = 0; i < n; i++) {
    const kind = pick(['append', 'delete', 'update', 'merge', 'delete', 'update'] as const);
    const m = pick(MODES).extra;
    const keys = (xs: readonly string[]) => [...new Set(Array.from({ length: 1 + Math.floor(rnd() * 2) }, () => pick(xs)))];
    const anyKeys = keys([...EXISTING, ...ABSENT, ...ABSENT]);
    const r = (k: string): Row => row(k, pick(['C01', 'C02', 'C07']), 10 + Math.floor(rnd() * 90));
    const changes = kind === 'append' ? keys(ABSENT).map((k) => ins(r(k)))
      : kind === 'delete' ? anyKeys.map(del)
      : kind === 'update' ? anyKeys.map((k) => upd(k, 5 + Math.floor(rnd() * 5)))
      : [upd(pick(anyKeys), 3), ...keys(ABSENT).map((k) => ins(r(k)))];
    const staged = stage(s, reqOf({ kind, baseVersion: 1, writerId: `W${i}`, policy: pick<ConflictPolicy>(['retry', 'retry', 'retry', 'abort']), changes, ...m }), testIO);
    s = staged.state;
    handles.push(staged.handle);
  }
  const order = handles.map((h, i) => ({ h, o: rnd() + i * 0 })).sort((a, b) => a.o - b.o).map((x) => x.h);
  const baseKeys = new Set(rowsAt(v1(spec), 1).map((x) => x['txn'] as string));
  for (const h of order) {
    const p = publish(s, h);
    s = p.state;
    if (p.outcome.status === 'aborted') { stats.aborts++; continue; }
    if (p.outcome.retries === 0 || h.req.kind === 'append') continue;
    stats.retryCommits++;
    const v = s.meta.versions.find((x) => x.id === (p.outcome as { versionId: number }).versionId)!;
    const before = new Map(rowsAt(s, v.parent as number).map((x) => [x['txn'] as string, JSON.stringify(x)]));
    const after = new Map(rowsAt(s, v.id).map((x) => [x['txn'] as string, JSON.stringify(x)]));
    for (const [k, js] of before) {
      if ((!after.has(k) || after.get(k) !== js) && !baseKeys.has(k)) violations.push(`seed ${seed}: ${h.req.kind}/${h.req.mode} de ${h.req.writerId} afectó ${k}, que no existía en su base`);
    }
  }
  return violations;
}

describe('G01-D1 · fuzz (≥300 semillas) contra el modelo serial: ningún commit con retry afecta filas no visibles en su base', () => {
  it('300 semillas sin violaciones y con retries reales (no vacuo)', () => {
    const stats: FuzzStats = { retryCommits: 0, aborts: 0, unseenAttempts: 0 };
    const bad: string[] = [];
    for (let seed = 1; seed <= 300; seed++) bad.push(...fuzzCase(seed, stats));
    expect(bad).toEqual([]);
    expect(stats.retryCommits).toBeGreaterThan(20);
    expect(stats.aborts).toBeGreaterThan(20);
  });
});
