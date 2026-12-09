import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { LAB_DEFAULTS, labExecute, runScenario, stateAt, generateScript } from '../src/simulations/change-data-capture/domain';

/**
 * Benchmark del motor CDC con 100, 500, 2000, 5000 y 10000 operaciones de origen (solo informativo, sin umbrales).
 * Mide labExecute (guion + ejecución), runScenario sobre guion ya generado y stateAt al final. Mediana de 3 ejecuciones.
 */
const SIZES = [100, 500, 2000, 5000, 10000];
const RUNS = 3;
const PROFILES: Record<string, Record<string, unknown>> = {
  'log-cdc (por defecto)': {},
  'log-cdc (duplicados 10 %, desorden 10 %)': { duplicatePct: 10, reorderPct: 10 },
  incremental: { strategy: 'incremental' },
};
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

it('benchmark de CDC', () => {
  const rows: string[] = [];
  for (const [name, over] of Object.entries(PROFILES)) {
    for (const operations of SIZES) {
      const params = { ...LAB_DEFAULTS, ...over, operations, initialRecords: 50 };
      const lab: number[] = [];
      const run: number[] = [];
      const st: number[] = [];
      let ops = 0;
      let status = '';
      for (let i = 0; i < RUNS; i++) {
        let t = performance.now();
        const r = labExecute(params);
        lab.push(performance.now() - t);
        status = r.resolution.status;
        if (r.run && r.script && r.config) {
          ops = r.run.operations.length;
          t = performance.now();
          runScenario(r.script, r.config);
          run.push(performance.now() - t);
          t = performance.now();
          stateAt(r.run, Math.floor(ops * 0.9));
          st.push(performance.now() - t);
        }
      }
      void generateScript;
      rows.push(`${name} | ${operations} operaciones de origen | ${status} | operaciones del Run ${ops} | labExecute ${Math.round(median(lab))} ms | runScenario ${run.length ? Math.round(median(run)) : 'n/d'} ms | stateAt(90 %) ${st.length ? median(st).toFixed(1) : 'n/d'} ms`);
    }
  }
  mkdirSync('bench-results', { recursive: true });
  writeFileSync(process.env.CDC_BENCH_OUT ?? 'bench-results/cdc-lab.txt', `${rows.join('\n')}\n`);
}, 900_000);
