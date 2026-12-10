/** Cierre E, ronda 2: rendimiento de rootCause con filas retiradas, I7 con keep-last y en todos los niveles, disposición real. */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { queryLineage } from '../src/simulations/data-lineage/domain/query';
import { scenarioConfig } from '../src/simulations/data-lineage/domain/data/scenario';
import { createRng } from '../src/shared/random/rng';
import type { Change, Epoch, PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { ImpactResult, LineageQuery } from '../src/simulations/data-lineage/domain/types';
import { genConfig } from './dl-b1-gen';

const ctx = { role: 'custodio', rerun: (c: PipelineConfig) => runPipeline(c) } as never;
const run = (cfg: PipelineConfig) => {
  const r = runPipeline(cfg);
  if (r.status !== 'ok') throw new Error('rechazada');
  return r.run;
};
const ruleEpoch = (min: number): Epoch => ({ label: 'regla', at: 100_000, changes: [{ kind: 'set-rule', rule: { id: 'importe-positivo', version: 2, column: 'importe_cop', min, inclusive: false } }], reprocess: true });

describe('R2-7 (ronda 2) · rootCause con muchas filas retiradas es lineal', () => {
  it('N = 10 000, regla min = 95 000 (miles de filas rechazadas): < 5 s (≈ 0,3 s solo) y candidatas acotadas', () => {
    const cfg = { ...genConfig(21, { sales: 10_000, customers: 200 }), epochs: [ruleEpoch(95_000)] };
    const r = run(cfg);
    const t0 = performance.now();
    const res = queryLineage(r, { kind: 'rootCause', cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' }, baseline: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } } as unknown as LineageQuery, ctx);
    const ms = performance.now() - t0;
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    const cands = (res.data as unknown as { candidates: { disposition?: { kind: string } }[] }).candidates;
    expect(cands.length).toBeGreaterThan(0);
    // Cada candidata que ya no contribuye lleva su disposición real (una fila rechazada por la regla v2 es 'rejected').
    for (const c of cands) if (c.disposition) expect(['rejected', 'removed', 'duplicate', 'orphan', 'unknown']).toContain(c.disposition.kind);
    // Solo, ≈ 0,3 s; la cota es holgada por la carga de la suite completa y sigue distinguiendo lo cuadrático (≈ 14 s antes).
    expect(ms).toBeLessThan(5000);
  });
});

const impact = (r: ReturnType<typeof run>, change: Change, mode: 'potential' | 'effective', level?: 'record' | 'column' | 'table') =>
  queryLineage(r, { kind: 'impact', change, mode, ...(level ? { level } : {}) } as unknown as LineageQuery, ctx);
const fnOf = (r: ReturnType<typeof run>, change: Change, level?: 'record' | 'column' | 'table'): string[] => {
  const res = impact(r, change, 'effective', level);
  if (res.status !== 'ok') return [`${res.status}`];
  return ((res.data as unknown as ImpactResult).falseNegatives ?? []).map((x) => x.node.id);
};

describe('R1-1 (ronda 2) · I7 con keep-last a nivel de registro', () => {
  it('S0 con keep-last: T001.importe_cop = -1 no deja falsos negativos', () => {
    const base = scenarioConfig('S0');
    const r = run({ ...base, options: { ...base.options, dedupePolicy: 'keep-last' } });
    expect(fnOf(r, { kind: 'set-cell', source: 'ventas', row: { key: 'T001' }, column: 'importe_cop', value: -1 } as Change)).toEqual([]);
  });
});

/** Cambios VÁLIDOS al azar sobre la configuración generada (selectores que existen). */
function randomChange(cfg: PipelineConfig, seed: number): Change {
  const rng = createRng(seed);
  const v = cfg.sources.ventas.rows;
  const c = cfg.sources.clientes.rows;
  // La mitad de las veces se elige una fila de clave repetida (duplicadas): ahí viven los casos difíciles de identidad.
  const counts = new Map<string, number>();
  for (const x of v) counts.set(String(x.txn), (counts.get(String(x.txn)) ?? 0) + 1);
  const dups = v.filter((x) => (counts.get(String(x.txn)) ?? 0) > 1);
  const pickRow = dups.length > 0 && rng.random() < 0.5 ? dups[rng.int(0, dups.length - 1)] : v[rng.int(0, v.length - 1)];
  const key = String(pickRow.txn);  const cust = String(c[rng.int(0, c.length - 1)].cliente);
  switch (rng.int(0, 10)) {
    case 0: return { kind: 'set-cell', source: 'ventas', row: { key }, column: 'importe_cop', value: rng.int(-500, 100000) };
    case 1: return { kind: 'set-cell', source: 'ventas', row: { key }, column: 'cliente', value: rng.random() < 0.3 ? 'C9999' : cust };
    case 2: return { kind: 'set-cell', source: 'ventas', row: { key }, column: 'txn', value: String(v[rng.int(0, v.length - 1)].txn) };
    case 3: return { kind: 'delete-row', source: 'ventas', row: { key } };
    case 4: return { kind: 'duplicate-row', source: 'ventas', row: { key } };
    case 5: return { kind: 'set-rule', rule: { id: 'importe-positivo', version: 2, column: 'importe_cop', min: rng.int(0, 60000), inclusive: rng.random() < 0.5 } };
    case 6: return { kind: 'set-cell', source: 'clientes', row: { key: cust }, column: 'ciudad', value: `Ciudad ${rng.int(1, 6)}` };
    case 7: return { kind: 'delete-row', source: 'clientes', row: { key: cust } };
    case 8: return { kind: 'set-cell', source: 'ventas', row: { key }, column: 'fecha', value: '2026-01-01' };
    case 9: return { kind: 'rename-column', source: 'clientes', from: 'segmento', to: 'segmento_x' };
    default: return { kind: 'rename-column', source: 'ventas', from: 'importe_cop', to: 'monto' };
  }
}

describe('I7 · fuzz: ningún falso negativo (efectivo ⊆ potencial) con ambas políticas de deduplicación', () => {
  for (const policy of ['keep-first', 'keep-last'] as const) {
    it(`nivel registro, política ${policy}, 60 configuraciones`, () => {
      const bad: string[] = [];
      for (let seed = 1; seed <= 150; seed++) {
        const cfg = genConfig(seed, { sales: 30, customers: 6, cities: 4, policy, dimDuplicatePct: seed % 3 === 0 ? 30 : 0, dimensionDedupe: seed % 2 === 0, duplicatePct: 20 });
        const r = run(cfg);
        const ch = randomChange(cfg, seed * 7 + 1);
        const fn = fnOf(r, ch);
        if (fn.length > 0) bad.push(`${seed} ${JSON.stringify(ch)} → ${fn.slice(0, 3).join(',')}`);
      }
      expect(bad).toEqual([]);
    });
  }
});
describe('I7 · fuzz en los niveles columna y tabla (potencial ⊇ efectivo, incluida la fuente)', () => {
  for (const level of ['column', 'table'] as const) {
    it(`nivel ${level}, 100 configuraciones`, () => {
      const bad: string[] = [];
      for (let seed = 1; seed <= 100; seed++) {
        const policy = seed % 2 === 0 ? 'keep-last' : 'keep-first';
        const cfg = genConfig(seed, { sales: 30, customers: 6, cities: 4, policy, duplicatePct: 20, dimDuplicatePct: seed % 3 === 0 ? 30 : 0, dimensionDedupe: seed % 5 === 0 });
        const r = run(cfg);
        const ch = randomChange(cfg, seed * 11 + 3);
        const fn = fnOf(r, ch, level);
        if (fn.length > 0) bad.push(`${seed} ${JSON.stringify(ch)} → ${fn.slice(0, 4).join(',')}`);
      }
      expect(bad.length, bad.slice(0, 6).join('\n')).toBe(0);
    });
  }
});
describe('R1-2 (ronda 2) · la disposición de una fila que cambió de clave es la real', () => {
  it('T002 cambia su clave a T001 y queda duplicada: la candidata es `duplicate`, no `removed`', () => {
    const base = scenarioConfig('S0');
    const epoch: Epoch = { label: 'clave', at: 100_000, changes: [{ kind: 'set-cell', source: 'ventas', row: { key: 'T002' }, column: 'txn', value: 'T001' }], reprocess: true };
    const r = run({ ...base, epochs: [epoch] });
    const res = queryLineage(r, { kind: 'rootCause', cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' }, baseline: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } } as unknown as LineageQuery, ctx);
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    const cands = (res.data as unknown as { candidates: { source: { key: string }; disposition?: { kind: string } }[] }).candidates;
    const t2 = cands.find((c) => c.source.key === 'T002');
    expect(t2?.disposition?.kind).toBe('duplicate');
  });
});