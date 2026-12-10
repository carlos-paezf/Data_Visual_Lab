/**
 * B1 · rendimiento del motor (`runPipeline`). SOLO INFORMA: no fija umbrales (los fija el benchmark, A12); la única
 * afirmación es que cada ejecución es válida y que no se pasa de una cota holgada para detectar bloqueos.
 * Semilla distinta por repetición (sin aciertos de caché). `performance.now()` es válido aquí: es una prueba, no el dominio.
 */
import { describe, expect, it } from 'vitest';
import { canonicalJson, runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { genConfig } from './dl-b1-gen';

const REPS = 3;
/**
 * Cota por tamaño: ≈ 25 × la mediana medida en `bench/dl-engine.bench.ts` (1 000: 35 ms; 5 000: 180 ms; 10 000: 360 ms) para
 * absorber la carga de la suite completa sin dejar pasar una regresión de orden de magnitud. La medición fina vive en el benchmark.
 */
const BOUND_MS: Readonly<Record<number, number>> = { 1000: 1_000, 5000: 5_000, 10000: 10_000 };
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

describe('rendimiento del motor (medianas de 3 repeticiones, semillas distintas)', () => {
  it.each([1000, 5000, 10000])('N = %i filas de Ventas', (n) => {
    // calentamiento (compilación JIT) con otra semilla y un tamaño pequeño
    runPipeline(genConfig(1, { sales: 200, customers: 20 }));
    const ms: number[] = [];
    const genMs: number[] = [];
    let last: ReturnType<typeof runPipeline> | null = null;
    for (let rep = 0; rep < REPS; rep++) {
      const g0 = performance.now();
      const cfg = genConfig(100 + rep * 9973 + n, { sales: n, customers: Math.min(200, Math.max(10, n / 50)), cities: 12 });
      genMs.push(performance.now() - g0);
      const t0 = performance.now();
      const r = runPipeline(cfg);
      ms.push(performance.now() - t0);
      expect(r.status).toBe('ok');
      last = r;
    }
    // El tamaño canónico se calcula UNA vez (es lo más caro de esta prueba y no forma parte de lo medido).
    let stats = '';
    if (last?.status === 'ok') {
      const run = last.run;
      stats = `ejecuciones=${run.runs.length} aristas=${run.emitted.edges.length} procedencia=${run.provenance.length} pares=${run.provenance.reduce((a, p) => a + p.slots.length, 0)} canónico=${(canonicalJson(run).length / 1e6).toFixed(2)} MB`;
    }
    console.log(`[dl-b1-perf] N=${n}: runPipeline mediana ${median(ms).toFixed(1)} ms (mín ${Math.min(...ms).toFixed(1)}, máx ${Math.max(...ms).toFixed(1)}); generación ${median(genMs).toFixed(1)} ms; ${stats}`);
    expect(median(ms)).toBeLessThan(BOUND_MS[n]);
  });

  it('con épocas y reprocesos (N = 2000, 3 épocas) para ver el costo del versionado', () => {
    const cfg = genConfig(77, { sales: 2000, customers: 50, epochs: 3 });
    const t0 = performance.now();
    const r = runPipeline(cfg);
    const dt = performance.now() - t0;
    expect(r.status).toBe('ok');
    console.log(`[dl-b1-perf] N=2000 con 3 épocas: ${dt.toFixed(1)} ms; ejecuciones=${r.status === 'ok' ? r.run.runs.length : 0}`);
  });
});
