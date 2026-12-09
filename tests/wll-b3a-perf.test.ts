/** B3a · rendimiento: construcción de los tres escenarios y `stateAt` aleatorio (100 posiciones). Mide con performance.now() (solo en pruebas). */
import { describe, expect, it } from 'vitest';
import { PROFILES } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { stateAt } from '../src/simulations/warehouse-lake-lakehouse/domain/replay';
import type { Run } from '../src/simulations/warehouse-lake-lakehouse/domain/run';
import { createRng } from '../src/shared/random/rng';
import { buildScenarioRun } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-run';
import type { ScenarioOptions } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-run';

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const IDS = ['S0-load', 'S1-evolution', 'S2-read'] as const;
const REPS = 15;

describe('rendimiento (medianas)', () => {
  const report: string[] = [];
  it('construcción de S0/S1/S2 por perfil y stateAt aleatorio (100 posiciones)', () => {
    for (const id of IDS) {
      for (const profile of PROFILES) {
        const o: ScenarioOptions = { profile };
        buildScenarioRun(id, o); // calentamiento
        const build: number[] = [];
        let run: Run | null = null;
        for (let i = 0; i < REPS; i++) {
          const t = performance.now();
          const r = buildScenarioRun(id, o);
          build.push(performance.now() - t);
          if (r.status === 'ok') run = r.run;
        }
        expect(run).not.toBeNull();
        const rr = run as Run;
        const rng = createRng(7);
        const batch: number[] = [];
        for (let i = 0; i < REPS; i++) {
          const positions = Array.from({ length: 100 }, () => rng.int(0, rr.steps.length));
          const t = performance.now();
          for (const p of positions) stateAt(rr, p);
          batch.push(performance.now() - t);
        }
        const mb = median(build);
        const ms = median(batch);
        report.push(`${id} ${profile}: ${rr.steps.length} pasos, ${rr.keyframes.length} keyframes · build mediana ${mb.toFixed(2)} ms · 100 stateAt mediana ${ms.toFixed(2)} ms (${(ms / 100).toFixed(3)} ms/llamada)`);
        expect(mb).toBeLessThan(500);
        expect(ms).toBeLessThan(250);
      }
    }
    process.stdout.write(`\n${report.join('\n')}\n`);
  });
});
