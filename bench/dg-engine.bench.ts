import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { LAB_DEFAULTS, labEvents, labWorld, runLabEngine, runLabOracle, summarizeLab, validateLab } from '../src/simulations/data-governance/state/lab';

/**
 * Benchmark del motor de Gobernanza de datos (§18) con un lote sintético determinista (`createRng`), SIN aciertos de caché: cada repetición
 * usa una semilla nueva (mundo y solicitudes distintos, así que ninguna memoria por ejecución se reutiliza). Mediana de las repeticiones.
 *
 * Objetivo oficial: 1000 titulares, 50 reglas y 5000 solicitudes por lote en menos de 1 s. Experimental: 10 000 titulares y 20 000 solicitudes.
 * Los tamaños grandes se miden de forma escalonada y se detienen al superar el presupuesto de tiempo (`DG_BENCH_BUDGET_S`, 120 s por repetición):
 * lo que no se ejecuta se informa como «no medido», nunca se estima en silencio.
 * Salida: `bench-results/dg-engine.txt` (o `DG_BENCH_OUT`).
 */
const LADDER: readonly { readonly subjects: number; readonly requests: number; readonly rules: number; readonly label: string }[] = [
  { subjects: 50, requests: 200, rules: 24, label: 'pequeño' },
  { subjects: 200, requests: 500, rules: 24, label: 'medio' },
  { subjects: 200, requests: 2000, rules: 24, label: 'medio-largo' },
  { subjects: 1000, requests: 1000, rules: 50, label: 'oficial (1000 titulares, 50 reglas), 1000 solicitudes' },
  { subjects: 1000, requests: 5000, rules: 50, label: 'OFICIAL §18 (1000 titulares, 50 reglas, 5000 solicitudes)' },
  // Experimental: el tamaño completo solo se ejecuta con DG_BENCH_EXPERIMENTAL=1 (puede tardar decenas de minutos). Por omisión se miden
  // sondas con el mismo número de titulares y pocas solicitudes, para mostrar cómo escala el costo por solicitud.
  { subjects: 2000, requests: 500, rules: 50, label: 'sonda experimental (2000 titulares)' },
  { subjects: 10000, requests: 100, rules: 50, label: 'sonda EXPERIMENTAL (10 000 titulares, solo 100 solicitudes)' },
  ...(process.env.DG_BENCH_EXPERIMENTAL === '1' ? [{ subjects: 10000, requests: 20000, rules: 50, label: 'EXPERIMENTAL (10 000 titulares, 20 000 solicitudes)' }] : []),
];
const REPS = Number(process.env.DG_BENCH_REPS ?? 3);
const BUDGET_MS = Number(process.env.DG_BENCH_BUDGET_S ?? 120) * 1000;
const ORACLE_MAX_SUBJECTS = Number(process.env.DG_BENCH_ORACLE_MAX_SUBJECTS ?? 200);
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

it('benchmark del motor de Gobernanza de datos', () => {
  const rows: string[] = [];
  const warm = validateLab({ ...LAB_DEFAULTS, dataSubjects: 40, requests: 100 });
  if (!warm.ok) throw new Error(warm.error);
  runLabEngine(labWorld(warm.params), labEvents(warm.params)); // calentamiento (JIT)
  let stop = false;
  for (const size of LADDER) {
    if (stop) { rows.push(`${size.label} | titulares ${size.subjects} | solicitudes ${size.requests} | reglas ${size.rules} | NO MEDIDO: el escalón anterior superó el presupuesto de ${BUDGET_MS / 1000} s por repetición`); continue; }
    const engine: number[] = [];
    const oracle: number[] = [];
    let outcomes = '';
    for (let rep = 0; rep < REPS; rep++) {
      const v = validateLab({ ...LAB_DEFAULTS, seed: 1000 + rep * 7919 + size.requests, dataSubjects: size.subjects, requests: size.requests, rules: size.rules });
      if (!v.ok) throw new Error(v.error);
      const world = labWorld(v.params);
      const events = labEvents(v.params);
      let t = performance.now();
      const run = runLabEngine(world, events);
      const ms = performance.now() - t;
      engine.push(ms);
      outcomes = JSON.stringify(summarizeLab(run, size.rules).byOutcome);
      if (size.subjects <= ORACLE_MAX_SUBJECTS) { t = performance.now(); runLabOracle(world, events); oracle.push(performance.now() - t); }
      if (ms > BUDGET_MS) stop = true;
      if (ms > BUDGET_MS / 6) break; // una repetición ya es larga: no se repite
    }
    const target = size.subjects === 1000 && size.requests === 5000 ? ` | objetivo < 1000 ms: ${median(engine) < 1000 ? 'CUMPLE' : 'NO CUMPLE'}` : '';
    rows.push(`${size.label} | titulares ${size.subjects} | solicitudes ${size.requests} | reglas ${size.rules} | motor mediana ${median(engine).toFixed(0)} ms (mín ${Math.min(...engine).toFixed(0)}, máx ${Math.max(...engine).toFixed(0)}, n=${engine.length}) | por solicitud ${(median(engine) / size.requests).toFixed(2)} ms${oracle.length ? ` | oráculo mediana ${median(oracle).toFixed(0)} ms` : ' | oráculo no medido'} | ${outcomes}${target}`);
  }
  const out = process.env.DG_BENCH_OUT ?? 'bench-results/dg-engine.txt';
  mkdirSync('bench-results', { recursive: true });
  writeFileSync(out, `${rows.join('\n')}\n`);
  console.log(rows.join('\n'));
}, 3_600_000);
