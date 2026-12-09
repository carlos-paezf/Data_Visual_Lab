/**
 * Piezas comunes de los capítulos 2 a 5 (Incremento D, fork A): cifras derivadas de las ejecuciones del dominio (nunca escritas a mano) y las claves
 * de elementos de la vista de almacenamiento. Las ejecuciones son las mismas que ve el estudiante (`runFor` con la variante del capítulo).
 */
import type { Json, ProfileId, ScenarioId } from '../../domain';
import { asText, metricsAt, runFor, stateOf, totalsOf, type QueryRecord, type Verdict } from '../../state/runs';
import { profileFacts, type ProfileFacts } from '../../state/facts';
import { storageObjects, type StorageObject } from '../../state/models-d';
import { fmtInt, VERDICT_LABEL } from '../format';

export const factsOf = (scenario: ScenarioId, variantId: string, profile: ProfileId): ProfileFacts => profileFacts(runFor(scenario, { profile, variantId }));

/** Consulta de la ejecución cuyo rótulo contiene el texto dado (los rótulos los fija el escenario). */
export function queryLike(f: ProfileFacts, text: string): ProfileFacts['final'][number] {
  const hit = f.final.find((x) => x.query.label.includes(text));
  if (!hit) throw new Error(`consulta «${text}» no encontrada en ${f.run.scenarioId}`);
  return hit;
}

export const verdictWord = (v: Verdict): string => VERDICT_LABEL[v.kind] ?? v.kind;
export const counter = (q: QueryRecord, key: keyof ReturnType<typeof totalsOf>): number => totalsOf(q.operators)[key];
/** Valor del resultado de una consulta de un solo valor, o `null` si la suma no tiene filas que sumar. */
export const money = (n: number | null): string => (n === null ? 'sin valor (no hay filas que sumar)' : fmtInt(n));

export const endPosition = (f: ProfileFacts): number => f.run.steps.length;
export const endObjects = (f: ProfileFacts): readonly StorageObject[] => storageObjects(stateOf(f.run, endPosition(f)), { includeRaw: true });
export const endMetadata = (f: ProfileFacts, key: string): Json => stateOf(f.run, endPosition(f)).metadata[key] ?? null;
export const endMetric = (f: ProfileFacts, id: string): number | null => metricsAt(f.run, endPosition(f)).find((m) => m.id === id)?.value ?? null;
export const endStatusCount = (f: ProfileFacts, status: string): number => endObjects(f).filter((o) => o.status === status).length;
export const stepOfKind = (f: ProfileFacts, kind: string, nth = 0) => f.run.steps.filter((s) => s.kind === kind)[nth];
export const outText = (f: ProfileFacts, kind: string, key: string, nth = 0): string => asText(stepOfKind(f, kind, nth)?.output[key]);

/** Elementos del candado que enmascaran lo que un paso, una consulta o una métrica revelan (contadores, resultados, veredictos y código). */
export const ANSWER_SURFACES = ['code:active', 'narrative:result', 'narrative:metrics', 'narrative:explanation', 'history:results', 'inspector:step', 'metrics:query'] as const;

/** Claves de elementos de la vista de almacenamiento (los capítulos 2 a 5 las comparten; el texto debe ser idéntico en todos). */
export const STORAGE_KEYS: Readonly<Record<string, string>> = {
  'storage:tree': 'Evidencia · árbol por carpeta con totales de objetos, filas y bytes SIMULADOS',
  'storage:objects': 'Evidencia · tabla de objetos (ruta, estructura, formato, ¿tabular?, filas, bytes SIMULADOS y estado)',
  'storage:decisions': 'Conclusión · qué hizo la última consulta terminada con cada archivo (abierto o descartado y mecanismo)',
};

/** Claves de la vista de metadatos que esta vista de los capítulos 3 a 5 usa (el texto coincide con el de `ch08`, que las define primero). */
export const META_KEYS: Readonly<Record<string, string>> = {
  'meta:reads': 'Conclusión · resultado y veredicto de cada consulta de la ejecución',
  'meta:catalog': 'Conclusión · entrada del catálogo técnico (versión registrada, archivos, propietario, administrador)',
  'meta:findings': 'Conclusión · resultado de la inspección del catálogo contra el almacén',
};

/** Todo lo que revela el resultado de una consulta en los capítulos con vista de almacenamiento y de metadatos. */
export const RESULT_SURFACES = [...ANSWER_SURFACES, 'storage:decisions', 'meta:reads'] as const;
