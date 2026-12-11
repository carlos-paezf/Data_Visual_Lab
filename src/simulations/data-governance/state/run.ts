/**
 * Ejecuciones del módulo. Cada guion de capítulo es una configuración propia (§4.3) que declara el propio `ChapterModule`
 * (`script`) y se ejecuta UNA sola vez (`state/script.ts` memoiza el resultado congelado de `runScenario`). Este archivo no
 * necesita edición al añadir un capítulo: lo deriva todo de `CHAPTER_MODULES`. Las vistas leen el resultado y nunca recalculan (I16).
 */
import type { RunResult, ScenarioEvent } from '../domain';
import { CHAPTER_MODULES } from '../content/chapters';
import { eventsOf, runScript, scenarioKeyOf, type ChapterScript, type ScenarioKey } from './script';

export { runExecutions } from './script';
export type { ScenarioKey } from './script';

/** Claves de guion de los capítulos con contenido. */
export const scenarioKeys = (): ScenarioKey[] => CHAPTER_MODULES.map((m) => scenarioKeyOf(m.chapter.id));

function scriptOf(key: ScenarioKey): ChapterScript {
  const found = CHAPTER_MODULES.find((m) => scenarioKeyOf(m.chapter.id) === key);
  if (!found) throw new Error(`Guion desconocido: ${key}`);
  return found.script;
}

export const scenarioEvents = (key: ScenarioKey): readonly ScenarioEvent[] => eventsOf(scriptOf(key));

/** Ejecución congelada del guion de un capítulo: se calcula la primera vez y la misma referencia se devuelve después. */
export const runFor = (key: ScenarioKey): RunResult => runScript(scriptOf(key));
