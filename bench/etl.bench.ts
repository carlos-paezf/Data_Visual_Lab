import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { compare, stateAt } from '../src/simulations/etl-vs-elt/domain/engine';
import { lineageOf } from '../src/simulations/etl-vs-elt/domain/lineage';
import { metricsOf } from '../src/simulations/etl-vs-elt/domain/metrics';
import { DEFAULT_OPTIONS, generateScenario } from '../src/simulations/etl-vs-elt/domain/scenario';
import { tableOf } from '../src/simulations/etl-vs-elt/domain/tables';

/**
 * Benchmark reproducible del motor de ETL vs. ELT (sin navegador).
 * Mide lo que la interfaz hace al cambiar un parámetro (generar + comparar) y al mover un paso
 * (estado, métricas, tabla y linaje). Los tiempos son del simulador, no de un motor de datos real.
 */
const SIZES = [8, 24, 100, 500, 1000, 2000];
const PROFILES = {
  limpio: { pNull: 0, pDuplicate: 0, pBadAmount: 0, pBadDate: 0, pOrphan: 0 },
  sucio: { pNull: 0.2, pDuplicate: 0.3, pBadAmount: 0.2, pBadDate: 0.2, pOrphan: 0.2 },
} as const;

const r = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const ms = (fn: () => void, times = 1): number => { const t = performance.now(); for (let i = 0; i < times; i++) fn(); return (performance.now() - t) / times; };

it('benchmark del motor ETL vs. ELT', () => {
  const rows: Record<string, number | string>[] = [];
  // «peor caso»: lote limpio (todo se publica), fallo de carga con reintento y segunda ejecución con APPEND: 18 pasos y tres cargas.
  const WORST = { ...DEFAULT_OPTIONS, loadStrategy: 'append', runs: 2, failure: { stage: 'load', atomic: false, retry: true } } as const;
  const cases = [...Object.entries(PROFILES).map(([perfil, p]) => ({ perfil, p, options: DEFAULT_OPTIONS })), { perfil: 'peor caso', p: PROFILES.limpio, options: WORST }];
  for (const { perfil, p, options } of cases) {
    for (const n of SIZES) {
      const params = { records: n, sources: 4, seed: 42, ...p };
      let scenario = generateScenario(params, options);
      const tGen = ms(() => { scenario = generateScenario(params, options); }, 5);
      let c = compare(scenario);
      const tCompare = ms(() => { c = compare(scenario); }, 5);
      const last = c.positions.length - 1;
      const end = stateAt(c, 'elt', last);
      const tMetrics = ms(() => { metricsOf(scenario, end, c.elt.ops); }, 20);
      const tTable = ms(() => { tableOf(scenario, 'elt', end, 'work'); tableOf(scenario, 'elt', end, 'analytics'); }, 20);
      const tLineage = ms(() => { lineageOf(scenario, c.elt, c.positions[last].elt, { type: 'indicator', id: 'total' }); }, 20);
      rows.push({
        perfil, registros: scenario.batches.reduce((s, b) => s + b.records.length, 0), pasos: last,
        generar_ms: r(tGen), comparar_ms: r(tCompare), metricas_ms: r(tMetrics, 3), tablas_ms: r(tTable, 3), linaje_ms: r(tLineage, 3),
      });
    }
  }
  writeFileSync(`bench-results/${process.env.BENCH_LABEL ?? 'etl-motor'}.json`, JSON.stringify(rows, null, 2));
  console.table(rows);
});
