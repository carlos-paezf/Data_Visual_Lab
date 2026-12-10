/**
 * Prueba diferencial generativa del oráculo contra el motor (I10, cierre E): además de lo «normal», cubre claves nulas, tipos
 * mixtos (7 frente a '7'), keep-last en la dimensión y columnas ausentes que sólo `project` necesita (fecha, documento, ciudad).
 * El oráculo y el motor no comparten código. Un `divergent` es un defecto de uno de los dos.
 */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { compareWithOracle } from '../src/simulations/data-lineage/domain/reference';
import type { PipelineConfig, Scalar, SourceRow } from '../src/simulations/data-lineage/domain/contract';
import { createRng, deriveSeed } from '../src/shared/random/rng';
import { LAB_PREDICTIONS, labExecute } from '../src/simulations/data-lineage/domain/lab';
import { genConfig } from './dl-b1-gen';
import { realQueryLineage } from './dl-bint-deps';

type Rows = readonly SourceRow[];
const withRows = (c: PipelineConfig, side: 'ventas' | 'clientes', rows: Rows, schema?: readonly string[]): PipelineConfig => ({
  ...c,
  sources: { ...c.sources, [side]: { ...c.sources[side], rows, ...(schema ? { schema: [...schema] } : {}) } },
});
const set = (rows: Rows, i: number, col: string, v: Scalar): SourceRow[] => rows.map((r, j) => (j === i ? { ...r, [col]: v } : r));

function verdictOf(c: PipelineConfig): 'equivalent' | 'divergent' | 'not-evaluable' | 'rejected' {
  const r = runPipeline(c);
  if (r.status !== 'ok') return 'rejected';
  const v = compareWithOracle(r.run, 0);
  if (v.kind === 'divergent') throw new Error(`divergente: ${v.reason} ${v.keys.join(',')} (semilla ${c.seed})`);
  return v.kind;
}

describe('oráculo frente a motor · generador ampliado', () => {
  it('keep-last con deduplicación de la dimensión (la dimensión usa la misma política)', () => {
    let eq = 0;
    for (let s = 1; s <= 25; s++) {
      const c = genConfig(s, { policy: 'keep-last', dimensionDedupe: true, dimDuplicatePct: 60, customers: 6, sales: 30 });
      // Las filas repetidas de la dimensión traen otra ciudad: la superviviente decide.
      const clientes = c.sources.clientes.rows.map((r, i) => (i >= 6 ? { ...r, ciudad: `Otra ${i}` } : r));
      if (verdictOf(withRows(c, 'clientes', clientes)) === 'equivalent') eq++;
    }
    expect(eq).toBe(25);
  });

  it('claves nulas: un null no empareja en el join y los null de txn se deduplican entre sí', () => {
    let eq = 0;
    for (let s = 1; s <= 25; s++) {
      const rng = createRng(deriveSeed(s, 77));
      const c = genConfig(s, { sales: 30, customers: 6 });
      let ventas = c.sources.ventas.rows;
      let clientes = c.sources.clientes.rows;
      for (let k = 0; k < 4; k++) ventas = set(ventas, rng.int(0, ventas.length - 1), rng.random() < 0.5 ? 'txn' : 'cliente', null);
      clientes = set(clientes, rng.int(0, clientes.length - 1), 'cliente', null);
      const v = verdictOf(withRows(withRows(c, 'ventas', ventas), 'clientes', clientes));
      if (v === 'equivalent') eq++;
      else expect(v).not.toBe('divergent');
    }
    expect(eq).toBeGreaterThanOrEqual(20);
  });

  it("tipos mixtos: 7 y '7' son claves distintas (dedupe y join)", () => {
    let eq = 0;
    for (let s = 1; s <= 25; s++) {
      const rng = createRng(deriveSeed(s, 78));
      const c = genConfig(s, { sales: 24, customers: 6, policy: rng.random() < 0.5 ? 'keep-last' : 'keep-first' });
      let ventas = c.sources.ventas.rows;
      let clientes = c.sources.clientes.rows;
      // Claves numéricas y de texto con el mismo texto, repetidas.
      ventas = set(ventas, 0, 'txn', 7);
      ventas = set(ventas, 1, 'txn', '7');
      ventas = set(ventas, 2, 'txn', 7);
      clientes = set(clientes, 0, 'cliente', 7);
      clientes = set(clientes, 1, 'cliente', '7');
      ventas = set(ventas, 3, 'cliente', 7);
      ventas = set(ventas, 4, 'cliente', '7');
      ventas = set(ventas, 5, 'cliente', '8');
      const v = verdictOf(withRows(withRows(c, 'ventas', ventas), 'clientes', clientes));
      if (v === 'equivalent') eq++;
      else expect(v).not.toBe('divergent');
    }
    expect(eq).toBeGreaterThanOrEqual(20);
  });

  it('columnas que solo project necesita (renombradas en una época): el oráculo falla en la misma operación y con la misma columna que el motor', () => {
    for (const [source, column] of [['ventas', 'fecha'], ['clientes', 'documento'], ['clientes', 'ciudad'], ['ventas', 'importe_cop']] as const) {
      const base = genConfig(3, { sales: 12, customers: 4 });
      // importe_cop se retira de la regla para que la primera operación en fallar sea project, no validate.
      const rule = column === 'importe_cop' ? { ...base.rule, column: 'txn' } : base.rule;
      const c: PipelineConfig = { ...base, rule, epochs: [{ label: 'renombre', at: 100_000, reprocess: true, changes: [{ kind: 'rename-column', source, from: column, to: `${column}_x` }] }] };
      const r = runPipeline(c);
      expect(r.status, `${source}.${column}`).toBe('ok');
      if (r.status !== 'ok') continue;
      const failed = r.run.runs.filter((x) => x.epoch === 1).flatMap((x) => x.ops).find((o) => o.status === 'failed');
      expect(failed?.op, `${source}.${column}`).toBe('project');
      expect(compareWithOracle(r.run, 1), `${source}.${column}`).toEqual({ kind: 'equivalent' });
    }
  });
  it('el generador base con épocas sigue siendo equivalente', () => {
    for (let s = 1; s <= 20; s++) {
      const c = genConfig(s, { epochs: 3, policy: s % 2 ? 'keep-last' : 'keep-first', dimensionDedupe: s % 3 === 0, dimDuplicatePct: 30 });
      const r = runPipeline(c);
      if (r.status !== 'ok') continue;
      for (let e = 0; e <= c.epochs.length; e++) {
        const v = compareWithOracle(r.run, e);
        expect(v.kind, `semilla ${s} época ${e}`).not.toBe('divergent');
      }
    }
  });

  it('compareWithOracle no omite comprobaciones: si falta una tabla, es not-evaluable con motivo', () => {
    const r = runPipeline(genConfig(5, { sales: 20 }));
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(compareWithOracle(r.run, 0)).toEqual({ kind: 'equivalent' });
    for (const dataset of ['ind.total_ventas', 'ind.ventas_por_ciudad', 'silver.ventas']) {
      const key = Object.keys(r.run.tables).find((k) => k.startsWith(`${dataset}@`)) as string;
      const { [key]: _drop, ...rest } = r.run.tables;
      void _drop;
      const v = compareWithOracle({ ...r.run, tables: rest }, 0);
      expect(v.kind, dataset).toBe('not-evaluable');
      if (v.kind === 'not-evaluable') expect(v.reason).toContain(dataset);
    }
    // Sin la ejecución que produce el indicador de ciudad (conteo y tabla ausentes).
    const noRuns = { ...r.run, runs: r.run.runs.filter((x) => !x.outputs.some((o) => o.dataset === 'ind.ventas_por_ciudad')) };
    expect(compareWithOracle(noRuns, 0).kind).toBe('not-evaluable');
  });
  it('laboratorio: renombrar documento rompe project; predecir «unchanged» es incorrecto y el motor y el oráculo coinciden', () => {
    const h = { change: { kind: 'rename-column', source: 'clientes', from: 'documento', to: 'doc_x' }, cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' }, predict: 'unchanged' };
    const r = labExecute({ hypothesis: h }, { runPipeline, queryLineage: realQueryLineage });
    if (r.status !== 'ok' || !r.hypothesis) throw new Error('el laboratorio no ejecutó la hipótesis');
    expect(r.hypothesis.oracle.actual).toBe('blocked');
    expect(r.hypothesis.prediction).toBe('incorrect');
    expect(r.hypothesis.verdict).toEqual({ kind: 'equivalent' });
  });
  it('laboratorio: con resultado «blocked» la predicción «blocked» (se bloquea o falla) es la única correcta', () => {
    const mk = (predict: string) => ({ change: { kind: 'rename-column', source: 'clientes', from: 'documento', to: 'doc_x' }, cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' }, predict });
    const deps = { runPipeline, queryLineage: realQueryLineage };
    const outcomes = Object.fromEntries(LAB_PREDICTIONS.map((p) => [p, labExecute({ hypothesis: mk(p) }, deps)]));
    for (const p of LAB_PREDICTIONS) {
      const r = outcomes[p];
      if (r.status !== 'ok' || !r.hypothesis) throw new Error('el laboratorio no ejecutó la hipótesis ' + p);
      expect(r.hypothesis.prediction, p).toBe(p === 'blocked' ? 'correct' : 'incorrect');
    }
    expect(LAB_PREDICTIONS).toContain('blocked');
  });
});