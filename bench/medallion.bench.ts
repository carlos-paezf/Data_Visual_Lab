import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { LAB_DEFAULTS, labExecute } from '../src/simulations/medallion/domain/lab';
import type { LabParams } from '../src/simulations/medallion/domain/lab';

/**
 * Benchmark de `labExecute` (motor Medallion + referencia independiente) con 100, 500, 2000, 5000 y 10000 registros.
 * Mediana de 5 ejecuciones por tamaño. Dos perfiles: el predeterminado (un lote, merge) y uno multilote en APPEND.
 */
const SIZES = [100, 500, 2000, 5000, 10000];
const RUNS = 5;
const PROFILES: Record<string, Partial<LabParams>> = {
  'por defecto (1 lote, merge)': {},
  'multilote (4 lotes, append)': { batches: 4, writeMode: 'append' },
};

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

it('benchmark de labExecute', () => {
  const rows: string[] = [];
  for (const [name, over] of Object.entries(PROFILES)) {
    for (const records of SIZES) {
      const params = { ...LAB_DEFAULTS, ...over, records } as LabParams;
      labExecute(params); // calentamiento
      const times: number[] = [];
      let equivalent = true;
      for (let i = 0; i < RUNS; i++) {
        const t = performance.now();
        const r = labExecute(params);
        times.push(performance.now() - t);
        equivalent = equivalent && r.check.equivalent;
      }
      rows.push(`${name} | ${records} registros | mediana ${Math.round(median(times))} ms | equivalente a la referencia: ${equivalent}`);
    }
  }
  writeFileSync(process.env.MEDALLION_BENCH_OUT ?? 'bench-results/medallion-lab.txt', `${rows.join('\n')}\n`);
}, 600_000);
