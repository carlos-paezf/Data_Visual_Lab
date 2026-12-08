import {
  scenarioException, scenarioNonIdempotent, scenarioOnlyAppendUnprotected, scenarioOnlyIngestUnprotected, scenarioPublishFailure, scenarioPublishRecovery,
  scenarioStrict, scenarioV1, scenarioV2, scenarioV3, scenarioV3Retry, type ScenarioOptions, type ScenarioResult,
} from '../domain/scenarios';
import type { ExceptionGrant } from '../domain/types';
import { CHAPTER_SCENARIOS } from '../content/chapters';

/**
 * Registro de escenarios: cada variante de un capítulo nombra un escenario (`scenarioId`) y las opciones que ese escenario
 * acepta. Es la única puerta entre la interfaz y las funciones de `domain/scenarios.ts`: la interfaz no llama al dominio por
 * su cuenta. Añadir un escenario es una entrada aquí (dominio) o en el `scenarios` del módulo de capítulo (`chNN-…`).
 */

/** Opciones declarativas de una variante. Cada escenario declara cuáles acepta (`accepts`); el resto se ignora. */
export interface ScenarioRunOptions extends ScenarioOptions {
  /** Concesiones de excepción autorizada (solo el escenario `exception`). */
  readonly grants?: readonly ExceptionGrant[];
}
export type ScenarioOptionKey = keyof ScenarioRunOptions;

export interface ScenarioSpec {
  readonly label: string;
  /** Opciones que el escenario honra. Declarar otra en una variante es un defecto (lo comprueba una prueba). */
  readonly accepts: readonly ScenarioOptionKey[];
  readonly run: (options: ScenarioRunOptions) => ScenarioResult;
}

/** Escenarios del dominio (`domain/scenarios.ts`), por identificador. */
export type CoreScenarioId = 'v1' | 'v2' | 'v3' | 'v3-retry' | 'strict' | 'exception' | 'publish-failure' | 'publish-recovery' | 'non-idempotent' | 'only-ingest-unprotected' | 'only-append-unprotected';
/** Escenario propio de un capítulo: lleva su número (`ch11-restore`). */
export type ChapterScenarioId = `ch${number}-${string}`;
export type ScenarioId = CoreScenarioId | ChapterScenarioId;

const PROTECTIONS: readonly ScenarioOptionKey[] = ['policy', 'idempotentIngest', 'silverWriteMode'];

export const CORE_SCENARIOS: Readonly<Record<CoreScenarioId, ScenarioSpec>> = {
  v1: { label: 'v1 · ocho ventas, Silver 4/3/1, ventas_por_ciudad@1 (280.000)', accepts: PROTECTIONS, run: (o) => scenarioV1(o) },
  v2: { label: 'v2 · reproceso con COR-001 y cat-v2, @2 (400.000)', accepts: PROTECTIONS, run: (o) => scenarioV2(o) },
  v3: { label: 'v3 · ingestión incremental de R09, @3 (420.000)', accepts: PROTECTIONS, run: (o) => scenarioV3(o) },
  'v3-retry': { label: 'v3 · reentrega de EV-0009 (420.000 con idempotencia)', accepts: PROTECTIONS, run: (o) => scenarioV3Retry(o) },
  strict: { label: 'v1 con política block-all: bloqueo sin publicación', accepts: [], run: () => scenarioStrict() },
  exception: { label: 'v1 con la concesión GR-001 (excepción autorizada, 320.000)', accepts: ['grants'], run: (o) => scenarioException(o.grants) },
  'publish-failure': { label: 'v2 con fallo de publicación: la versión @1 sigue vigente', accepts: [], run: () => scenarioPublishFailure() },
  'publish-recovery': { label: 'reintento tras el fallo de publicación (reanuda desde el checkpoint)', accepts: [], run: () => scenarioPublishRecovery() },
  'non-idempotent': { label: 'v3 sin protecciones de idempotencia (440.000)', accepts: [], run: () => scenarioNonIdempotent() },
  'only-ingest-unprotected': { label: 'v3 sin idempotencia en la ingestión, con escritura merge (420.000)', accepts: [], run: () => scenarioOnlyIngestUnprotected() },
  'only-append-unprotected': { label: 'v3 con idempotencia en la ingestión y escritura append (420.000)', accepts: [], run: () => scenarioOnlyAppendUnprotected() },
};

/** Especificación de un escenario: primero los del dominio y después los de los capítulos. `undefined` si no existe. */
export function scenarioSpec(id: string): ScenarioSpec | undefined {
  if (Object.hasOwn(CORE_SCENARIOS, id)) return CORE_SCENARIOS[id as CoreScenarioId];
  return Object.hasOwn(CHAPTER_SCENARIOS, id) ? CHAPTER_SCENARIOS[id as ChapterScenarioId] : undefined;
}

/** Identificadores registrados (dominio y capítulos). */
export const scenarioIds = (): readonly string[] => [...Object.keys(CORE_SCENARIOS), ...Object.keys(CHAPTER_SCENARIOS)];
