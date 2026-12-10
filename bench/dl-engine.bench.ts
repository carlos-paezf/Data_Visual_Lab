import { writeFileSync, mkdirSync } from 'node:fs';
import { it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { queryLineage } from '../src/simulations/data-lineage/domain/query';
import { formatRecordId, formatTableId } from '../src/simulations/data-lineage/domain/ids';
import type { Change, LineageQuery, PipelineConfig, PipelineRun, QueryContext } from '../src/simulations/data-lineage/domain';
import { genConfig } from '../tests/dl-b1-gen';

/**
 * Benchmark del motor de Data Lineage y de sus consultas, SIN aciertos de caché: cada repetición usa una semilla nueva
 * (configuración distinta ⇒ ejecución distinta ⇒ las memorias por ejecución empiezan vacías). Mediana de REPS repeticiones.
 * Salida: `bench-results/dl-engine.txt` (o `DL_BENCH_OUT`). Se documenta en docs/benchmarks.md.
 */
const SIZES = [1000, 5000, 10000];
const REPS = 5;
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ctx: QueryContext = { role: 'custodio', rerun: (c) => runPipeline(c) };
const q = (run: PipelineRun, query: unknown): { status: string } => {
  const r = queryLineage(run, query as LineageQuery, ctx) as { status: string };
  if (r.status !== 'ok') throw new Error(`consulta ${JSON.stringify(query).slice(0, 90)}: ${r.status} ${(r as { reason?: string }).reason ?? ''}`);
  return r;
};
const time = <T>(f: () => T): [T, number] => {
  const t = performance.now();
  const r = f();
  return [r, performance.now() - t];
};

it('benchmark del motor de Data Lineage', () => {
  const rows: string[] = [];
  runPipeline(genConfig(1, { sales: 300, customers: 20 })); // calentamiento (JIT)
  for (const n of SIZES) {
    const acc: Record<string, number[]> = {};
    const add = (k: string, ms: number): void => void (acc[k] ??= []).push(ms);
    for (let rep = 0; rep < REPS; rep++) {
      const cfg = genConfig(1000 + rep * 7919 + n, { sales: n, customers: Math.min(200, Math.max(10, n / 50)), cities: 12 });
      const [res, tRun] = time(() => runPipeline(cfg));
      add('runPipeline', tRun);
      if (res.status !== 'ok') throw new Error('configuración rechazada');
      const run = res.run;
      const silver = run.versions.filter((v) => v.dataset === 'silver.ventas').pop();
      const ref = { dataset: 'silver.ventas' as const, version: silver?.version ?? 1, ordinal: Math.max(1, Math.floor(n / 2)) };
      const cityTotal = { dataset: 'gold.ventas_ciudad', rowKey: 'Ciudad 4', column: 'total_cop' };
      const total = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' };
      const set = (value: number): Change => ({ kind: 'set-cell', source: 'ventas', row: { key: String((cfg.sources.ventas.rows[10] as Record<string, unknown>)['txn']) }, column: 'importe_cop', value }) as Change;
      add('capa completa (upstream de la tabla del indicador)', time(() => q(run, { kind: 'upstream', from: formatTableId('ind.total_ventas'), maxDepth: 12 }))[1]);
      add('upstream de un registro', time(() => q(run, { kind: 'upstream', from: formatRecordId(ref), maxDepth: 12 }))[1]);
      add('impacto potencial', time(() => q(run, { kind: 'impact', change: set(123), mode: 'potential' }))[1]);
      add('impacto efectivo', time(() => q(run, { kind: 'impact', change: set(124), mode: 'effective' }))[1]);
      add('rootCause con línea base', time(() => q(run, { kind: 'rootCause', cell: total, baseline: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } }))[1]);
      add('contributions (celda de Gold)', time(() => q(run, { kind: 'contributions', cell: cityTotal }))[1]);
      // Caso difícil: una época con una regla más estricta (miles de filas rechazadas) y el desvío del total frente a la v1.
      const cfgRule: PipelineConfig = { ...cfg, epochs: [{ label: 'regla', at: 100_000, changes: [{ kind: 'set-rule', rule: { id: 'importe-positivo', version: 2, column: 'importe_cop', min: 95_000, inclusive: false } }], reprocess: true }] };
      const resRule = runPipeline(cfgRule);
      if (resRule.status !== 'ok') throw new Error('configuración con regla rechazada');
      add('rootCause con filas retiradas (regla min = 95 000)', time(() => q(resRule.run, { kind: 'rootCause', cell: total, baseline: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } }))[1]);
      add('contributions tras la época de regla', time(() => q(resRule.run, { kind: 'contributions', cell: cityTotal }))[1]);
    }
    for (const [k, v] of Object.entries(acc)) rows.push(`N=${n} | ${k} | mediana ${median(v).toFixed(1)} ms | mín ${Math.min(...v).toFixed(1)} | máx ${Math.max(...v).toFixed(1)}`);
  }
  const out = process.env.DL_BENCH_OUT ?? 'bench-results/dl-engine.txt';
  mkdirSync('bench-results', { recursive: true });
  writeFileSync(out, `${rows.join('\n')}\n`);
  console.log(rows.join('\n'));
}, 900_000);
