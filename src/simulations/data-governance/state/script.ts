/**
 * Guion de un capítulo y su ejecución memoizada. Este archivo depende solo del dominio (nunca de `content/`): los capítulos lo
 * importan al cargarse (para calcular sus cifras) sin crear ciclos con `state/run.ts`, que sí conoce el registro de capítulos.
 */
import { MATRIX, runScenario, type Base, type Hooks, type IncidentId, type RunResult, type ScenarioEvent } from '../domain';

/** Identificador de un caso de la matriz normativa (§4.3), p. ej. `M01`. Los eventos salen de `MATRIX`, nunca se copian. */
export type MatrixCaseId = string;

/** Clave de guion de un capítulo: `ch<N>`. La declaran las variantes (`Variant.scenario`). */
export type ScenarioKey = `ch${number}`;
export const scenarioKeyOf = (chapterId: number): ScenarioKey => `ch${chapterId}`;

/** Guion de un capítulo: una configuración de ejecución propia (§4.3: no es la ejecución continua del escenario completo). */
export interface ChapterScript {
  /** Casos de la matriz cuyos eventos forman el guion (se ejecutan en el orden de la matriz). */
  readonly cases: readonly MatrixCaseId[];
  /** Incidentes activos desde el inicio (p. ej. el 4 en el capítulo 4). */
  readonly incidents?: readonly IncidentId[];
  /** Eventos propios, añadidos tras los de los casos (p. ej. activar o recuperar un incidente en un instante dado). */
  readonly extraEvents?: readonly ScenarioEvent[];
  /** Otra base (política, activos, retención…): se mezcla sobre `DEFAULT_BASE`. */
  readonly base?: Partial<Base>;
  readonly hooks?: Hooks;
}

/** Declara un guion. La ejecución se memoiza por esta referencia: declárelo una sola vez por capítulo. */
export const defineScript = (script: ChapterScript): ChapterScript => script;

/** Eventos de un guion: los de sus casos de la matriz y luego los propios. */
export function eventsOf(script: ChapterScript): readonly ScenarioEvent[] {
  const wanted = script.cases;
  return [...MATRIX.filter((c) => wanted.includes(c.id)).flatMap((c) => c.events), ...(script.extraEvents ?? [])];
}

const cache = new Map<ChapterScript, RunResult>();
let executions = 0;

/** Ejecución congelada del guion: se calcula la primera vez y la misma referencia se devuelve después. */
export function runScript(script: ChapterScript): RunResult {
  const hit = cache.get(script);
  if (hit) return hit;
  executions += 1;
  const run = runScenario({ events: eventsOf(script), incidents: script.incidents, base: script.base, hooks: script.hooks });
  cache.set(script, run);
  return run;
}

/** Cuántas veces se ejecutó `runScenario` desde este módulo (lo comprueban las pruebas: una vez por guion). */
export const runExecutions = (): number => executions;
