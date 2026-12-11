/**
 * Ejecuciones del módulo. Cada guion de capítulo es una configuración propia (§4.3: el guion del capítulo no es la ejecución
 * continua del escenario completo) y se ejecuta UNA sola vez: `runFor` memoiza el resultado congelado de `runScenario`.
 * Las vistas leen ese resultado y nunca recalculan (I16).
 */
import { MATRIX, runScenario, type RunResult, type ScenarioEvent } from '../domain';

/** Un guion por capítulo (Incremento D añade los demás). */
export type ScenarioKey = 'ch1';

/** Casos de la matriz (§4.3) cuyas solicitudes forman el guion de cada capítulo. Los eventos salen de `MATRIX`, nunca se copian. */
const SCRIPT: Readonly<Record<ScenarioKey, readonly string[]>> = { ch1: ['M01', 'M02', 'M03', 'M21'] };

export const SCENARIO_KEYS = Object.keys(SCRIPT) as ScenarioKey[];

export function scenarioEvents(key: ScenarioKey): readonly ScenarioEvent[] {
  const wanted = SCRIPT[key];
  return MATRIX.filter((c) => wanted.includes(c.id)).flatMap((c) => c.events);
}

const cache = new Map<ScenarioKey, RunResult>();
let executions = 0;

/** Ejecución congelada del guion: se calcula la primera vez y la misma referencia se devuelve después. */
export function runFor(key: ScenarioKey): RunResult {
  const hit = cache.get(key);
  if (hit) return hit;
  executions += 1;
  const run = runScenario({ events: scenarioEvents(key) });
  cache.set(key, run);
  return run;
}

/** Cuántas veces se ejecutó `runScenario` desde este módulo (lo comprueban las pruebas: una vez por guion). */
export const runExecutions = (): number => executions;
