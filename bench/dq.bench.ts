import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { compareDetections } from '../src/simulations/data-quality/domain/detection';
import { checkpoints, evaluate } from '../src/simulations/data-quality/domain/evaluate';
import { generateDataset } from '../src/simulations/data-quality/domain/generator';
import { indicators, summary } from '../src/simulations/data-quality/domain/metrics';
import { runExperiment } from '../src/simulations/data-quality/domain/ml';
import { profileTable } from '../src/simulations/data-quality/domain/profiling';
import { INDEX_DEFAULTS, qualityIndex } from '../src/simulations/data-quality/domain/qindex';
import { BASE_RULE_IDS, RULES } from '../src/simulations/data-quality/domain/rules';

/**
 * Benchmark reproducible del dominio de Data Quality (sin navegador): lo que la interfaz recalcula al cambiar un
 * parámetro (generar + evaluar) y al mover un paso (indicadores, resumen, índice). Registros pedidos = N; las copias
 * de duplicados se suman encima (filas efectivas en la columna «filas»).
 */
const SIZES = [10, 100, 500, 2000, 5000, 10000];
const r = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const ms = (fn: () => void, times = 1): number => { const t = performance.now(); for (let i = 0; i < times; i++) fn(); return (performance.now() - t) / times; };
const base = RULES.filter((x) => BASE_RULE_IDS.includes(x.id));

it('benchmark del dominio de Data Quality', () => {
  const rows: Record<string, number>[] = [];
  for (const n of SIZES) {
    let g = generateDataset({ seed: 42, n });
    const tGen = ms(() => { g = generateDataset({ seed: 42, n }); }, 3);
    let ev = evaluate(g.dataset, base);
    const tEval = ms(() => { ev = evaluate(g.dataset, base); }, 3);
    const cells = ev.cells.length;
    const mid = Math.floor(cells / 2);
    const tStep = ms(() => { indicators(ev, mid); summary(ev, mid); qualityIndex(ev, INDEX_DEFAULTS, mid); }, 10);
    const tCheck = ms(() => { checkpoints(ev, 'rule'); }, 10);
    const main = g.dataset.tables[g.dataset.main];
    const tProfile = ms(() => { profileTable(main!); }, 3);
    const tTruth = ms(() => { compareDetections(ev, g.manifest, 'pair'); compareDetections(ev, g.manifest, 'record'); }, 3);
    const tMl = n >= 100 ? ms(() => { runExperiment({ n }); }, 1) : NaN;
    rows.push({
      registros: n, filas: main!.rows.length, celdas: cells,
      generar_ms: r(tGen), evaluar_ms: r(tEval), paso_ms: r(tStep, 3), checkpoints_ms: r(tCheck, 3),
      perfil_ms: r(tProfile), verdad_ms: r(tTruth), ml_ms: r(tMl),
    });
  }
  writeFileSync(`bench-results/${process.env.BENCH_LABEL ?? 'dq-dominio'}.json`, JSON.stringify(rows, null, 2));
  console.table(rows);
});
