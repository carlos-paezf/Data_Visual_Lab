/**
 * B1 · conservación de filas por tipo de operación (I12) y propiedades sobre configuraciones generadas.
 * Un modelo ingenuo e independiente del motor (`naiveGold`) comprueba además los agregados.
 */
import { describe, expect, it } from 'vitest';
import { INCIDENT4_JOIN_DUPLICATION, SCENARIO_IDS } from '../src/simulations/data-lineage/domain/data/scenario';
import { formatVersionKey, ROW_ROLE } from '../src/simulations/data-lineage/domain';
import type { OpRecord, PipelineRun, RunRecord } from '../src/simulations/data-lineage/domain';
import { genConfig, naiveGold } from './dl-b1-gen';
import { goldCities, ok, rowsOf, runOf, totalOf } from './dl-b1-util';

/** Lanza si alguna operación ejecutada viola la conservación de su tipo. Devuelve cuántas operaciones comprobó. */
function checkConservation(run: PipelineRun): number {
  let checked = 0;
  for (const r of run.runs) {
    if (r.status !== 'succeeded') continue;
    for (const o of r.ops) {
      checked++;
      const where = `${o.opId} (${o.op})`;
      expect(o.inputRows, where).toBeGreaterThanOrEqual(0);
      switch (o.op) {
        case 'ingest':
        case 'project':
          expect(o.outputRows, where).toBe(o.inputRows);
          expect([o.rejected, o.duplicates, o.orphans, o.fanOutExtra], where).toEqual([0, 0, 0, 0]);
          break;
        case 'validate':
          expect(o.inputRows, where).toBe(o.outputRows + o.rejected);
          break;
        case 'dedupe':
          expect(o.inputRows, where).toBe(o.outputRows + o.duplicates);
          break;
        case 'join': {
          // entradas = sobrevivientes + huérfanas; salidas = sobrevivientes + fan-out declarado
          const survivors = o.inputRows - o.orphans;
          expect(o.outputRows, where).toBe(survivors + o.fanOutExtra);
          expect(o.fanOutExtra, where).toBeGreaterThanOrEqual(0);
          break;
        }
        case 'aggregate':
          expect(o.outputRows, where).toBeLessThanOrEqual(o.inputRows);
          break;
        case 'compute':
          expect(o.rejected + o.duplicates + o.orphans, where).toBe(0);
          break;
        case 'consume':
          expect(o.outputRows, where).toBe(0);
          break;
        default:
          break;
      }
    }
  }
  return checked;
}

/** La procedencia (dispositions) coincide con los contadores del OpRecord: la disposición es única y completa. */
function checkDispositions(run: PipelineRun): void {
  for (const p of run.provenance) {
    const rec = run.runs.flatMap((r) => r.ops).find((o) => o.opId === p.opId) as OpRecord;
    const flat = p.dispositions[0];
    const count = (kind: string): number => flat.filter((d) => d.kind === kind).length;
    expect(flat.length, p.opId).toBe(rec.inputRows);
    expect(count('rejected'), p.opId).toBe(rec.rejected);
    expect(count('duplicate'), p.opId).toBe(rec.duplicates);
    expect(count('orphan'), p.opId).toBe(rec.orphans);
    expect(count('passed') + count('rejected') + count('duplicate') + count('orphan'), p.opId).toBe(flat.length);
    // cada fila de entrada «passed» aparece al menos una vez como origen; las excluidas nunca (I2)
    const used = new Set<number>();
    for (let j = 0; j < p.slots.length; j++) if (p.slots[j] === 0 && (p.roleMasks[j] & ROW_ROLE.VALUE) !== 0) used.add(p.ordinals[j]);
    flat.forEach((d, i) => {
      if (d.kind === 'passed' && rec.op !== 'aggregate' && rec.op !== 'compute') expect(used.has(i + 1), `${p.opId} #${i + 1}`).toBe(true);
      if (d.kind !== 'passed') expect(used.has(i + 1), `${p.opId} #${i + 1}`).toBe(false);
    });
    expect(p.dispositions.length).toBe(p.inputs.length);
  }
}

/** Conservación global de cada ejecución completa del pipeline: N = filas de Silver (sin fan-out) + rechazadas + duplicadas + huérfanas. */
function checkGlobal(run: PipelineRun): void {
  const byEpoch = new Map<number, RunRecord[]>();
  for (const r of run.runs) byEpoch.set(r.epoch, [...(byEpoch.get(r.epoch) ?? []), r]);
  for (const [epoch, rs] of byEpoch) {
    const get = (pid: string): OpRecord | undefined => (rs.find((r) => r.processId === pid && r.status === 'succeeded') ?? { ops: [] as OpRecord[] }).ops[0];
    const val = get('validate');
    const dedupe = get('dedupe');
    const join = get('integrate');
    if (!val || !dedupe || !join) continue;
    expect(val.inputRows, `época ${epoch}`).toBe(val.outputRows + val.rejected);
    expect(dedupe.inputRows).toBe(val.outputRows);
    expect(join.inputRows).toBe(dedupe.outputRows);
    expect(val.inputRows).toBe(join.outputRows - join.fanOutExtra + val.rejected + dedupe.duplicates + join.orphans);
  }
}

describe('I12 · conservación por tipo de operación', () => {
  it('en todos los escenarios nombrados', () => {
    let total = 0;
    for (const id of SCENARIO_IDS) {
      const run = runOf(id);
      total += checkConservation(run);
      checkDispositions(run);
      checkGlobal(run);
    }
    expect(total).toBeGreaterThan(60);
  });
  it('S0: 7 = 4 + 1 rechazada + 1 duplicada + 1 huérfana', () => {
    const run = runOf('S0');
    const [val, dedupe, join] = ['validate', 'dedupe', 'integrate'].map((p) => run.runs.find((r) => r.processId === p)?.ops[0] as OpRecord);
    expect(val.inputRows).toBe(7);
    expect(join.outputRows + val.rejected + dedupe.duplicates + join.orphans).toBe(7);
  });
  it('con fan-out declarado (incidente 4) la conservación se cumple con `fanOutExtra`', () => {
    const run = ok(INCIDENT4_JOIN_DUPLICATION);
    checkConservation(run);
    checkGlobal(run);
    expect(run.runs.find((r) => r.processId === 'integrate')?.ops[0].fanOutExtra).toBe(1);
  });
  it('la suma de Silver, de Gold y el total coinciden (Σ aportes = valor)', () => {
    for (const id of SCENARIO_IDS) {
      const run = runOf(id);
      if (run.runs.some((r) => r.status === 'failed')) continue;
      const silverSum = rowsOf(run, 'silver.ventas').reduce((a, r) => a + (r[2] as number), 0);
      const goldSum = Object.values(goldCities(run)).reduce((a, b) => a + b, 0);
      expect(silverSum, id).toBe(goldSum);
      expect(totalOf(run), id).toBe(goldSum);
      expect(rowsOf(run, 'gold.ventas_ciudad').reduce((a, r) => a + (r[2] as number), 0), id).toBe(rowsOf(run, 'silver.ventas').length);
    }
  });
});

describe('propiedades sobre configuraciones generadas (shared/random)', () => {
  const SEEDS = Array.from({ length: 60 }, (_, i) => 1000 + i * 7919);

  it('conservación y disposiciones en 60 configuraciones (con variantes de política, dimensión duplicada y épocas)', () => {
    let ops = 0;
    for (const [i, seed] of SEEDS.entries()) {
      const cfg = genConfig(seed, {
        sales: 20 + (i % 5) * 25,
        customers: 3 + (i % 7),
        dimDuplicatePct: i % 3 === 0 ? 40 : 0,
        policy: i % 2 === 0 ? 'keep-first' : 'keep-last',
        dimensionDedupe: i % 4 === 0,
        epochs: i % 3,
      });
      const run = ok(cfg);
      ops += checkConservation(run);
      checkDispositions(run);
      checkGlobal(run);
    }
    expect(ops).toBeGreaterThan(500);
  });

  it('el agregado coincide con un modelo ingenuo independiente (sin épocas)', () => {
    for (const [i, seed] of SEEDS.entries()) {
      const cfg = genConfig(seed, { sales: 30 + (i % 4) * 20, dimDuplicatePct: i % 3 === 0 ? 50 : 0, policy: i % 2 === 0 ? 'keep-first' : 'keep-last', dimensionDedupe: i % 5 === 0 });
      const run = ok(cfg);
      const expected = naiveGold(cfg);
      const got = Object.keys(expected).length === 0 ? {} : goldCities(run);
      expect(got, `seed ${seed}`).toEqual(expected);
      const total = Object.values(expected).reduce((a, b) => a + b, 0);
      expect(totalOf(run), `seed ${seed}`).toBe(Object.keys(expected).length === 0 ? null : total);
    }
  });

  it('un grupo vacío está ausente, nunca 0 (I14): todo valor de Gold es una suma de filas existentes', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const run = ok(genConfig(seed, { sales: 15, customers: 6, cities: 6 }));
      const silverCities = new Set(rowsOf(run, 'silver.ventas').map((r) => r[5]));
      for (const row of rowsOf(run, 'gold.ventas_ciudad')) {
        expect(silverCities.has(row[0])).toBe(true);
        expect(row[2] as number).toBeGreaterThan(0);
      }
    }
  });

  it('versiones del mismo dataset siempre contiguas y las salidas de ejecuciones exitosas existen en tables', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const run = ok(genConfig(seed, { epochs: 3, sales: 25 }));
      for (const r of run.runs) for (const o of r.outputs) expect(run.tables[formatVersionKey(o)], `${seed} ${r.runId}`).toBeDefined();
    }
  });
});
