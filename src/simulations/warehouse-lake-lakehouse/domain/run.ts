/**
 * Modelo de ejecución reproducible (K3, Apéndice A14). Una ejecución (`Run`) es una lista de pasos (`Step`); cada paso
 * lleva un `delta` del estado observable (bruto / lógico / físico / metadatos / analítico / contadores) y la
 * posición de reproducción ES el paso: `stateAt(run, p)` (ver `replay.ts`) reconstruye el estado tras `p` pasos con
 * keyframes cada `keyframeEvery` pasos. Todo es JSON congelado: ninguna vista recalcula reglas (K2).
 *
 * Este archivo es puro: no importa de `table/` (línea B2); los escenarios que usan ambas líneas viven en
 * `../integration/`. Sin reloj ni aleatoriedad (K1).
 */
import type { ProfileId, TraceLocation } from './contract';
import { deepFreeze } from './util';

/* ───────────── JSON ───────────── */

export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };
export type JsonObject = { readonly [key: string]: Json };

/** Copia profunda a JSON puro (descarta `undefined`, funciones y ciclos no soportados). Nunca lanza: lo no serializable → `null`. */
export function toJson(value: unknown): Json {
  try {
    const text = JSON.stringify(value);
    return text === undefined ? null : (JSON.parse(text) as Json);
  } catch {
    return null;
  }
}

/* ───────────── Estado reproducible ───────────── */

export const SECTIONS = ['raw', 'logical', 'physical', 'metadata', 'analytic', 'counters'] as const;
export type Section = (typeof SECTIONS)[number];
export type SectionData = Readonly<Record<string, Json>>;

/**
 * Estado en una posición. Estratos que no se confunden (D.1): `raw` (bruto: estado de cada registro recibido),
 * `logical` (filas que expone la tabla/carpeta), `physical` (archivos/segmentos y su estado), `metadata` (versión
 * vigente, versiones, listado), `analytic` (resultados de consultas y veredictos) y `counters` (métricas acumuladas).
 */
export interface RunState {
  readonly position: number;
  readonly raw: SectionData;
  readonly logical: SectionData;
  readonly physical: SectionData;
  readonly metadata: SectionData;
  readonly analytic: SectionData;
  readonly counters: SectionData;
}

/** Cambio de un paso: por sección, clave → valor nuevo; `null` = la clave desaparece. */
export type StateDelta = { readonly [S in Section]?: Readonly<Record<string, Json | null>> };

export function emptyRunState(): RunState {
  return deepFreeze({ position: 0, raw: {}, logical: {}, physical: {}, metadata: {}, analytic: {}, counters: {} });
}

/** Aplica un delta sin mutar nada; devuelve un estado nuevo en la posición `position`. */
export function applyDelta(state: RunState, delta: StateDelta, position: number): RunState {
  const next: Record<string, unknown> = { position };
  for (const s of SECTIONS) {
    const d = delta[s];
    if (!d) {
      next[s] = state[s];
      continue;
    }
    const copy: Record<string, Json> = { ...state[s] };
    for (const k of Object.keys(d)) {
      const v = d[k];
      if (v === null || v === undefined) delete copy[k];
      else copy[k] = v;
    }
    next[s] = Object.freeze(copy);
  }
  return Object.freeze(next) as unknown as RunState;
}

/** Delta mínimo que lleva `before` a `after` (comparación estructural por JSON estable). */
export function diffSection(before: SectionData, after: SectionData): Record<string, Json | null> {
  const out: Record<string, Json | null> = {};
  for (const k of Object.keys(after)) {
    if (!(k in before) || JSON.stringify(before[k]) !== JSON.stringify(after[k])) out[k] = after[k];
  }
  for (const k of Object.keys(before)) if (!(k in after)) out[k] = null;
  return out;
}

/* ───────────── Paso ───────────── */

export type StepKind =
  | 'ingest'
  | 'validate'
  | 'create-table'
  | 'write-files'
  | 'build-version'
  | 'cas-publish'
  | 'cas-failed'
  | 'lake-put'
  | 'lake-remove'
  | 'maintenance'
  | 'query-operator'
  | 'query-unavailable'
  | 'query-error'
  | 'verdict'
  /* Pasos de los capítulos 2 a 8 (Incremento D). */
  | 'inspect'
  | 'catalog'
  | 'schema-reject'
  | 'schema-change'
  /* Pasos de los capítulos 14 a 16 (Incremento E). */
  | 'compute'
  | 'cost'
  | 'access'
  | 'lab-stage'
  | 'incident';

export interface CodeRef {
  readonly language: 'sql' | 'json' | 'text';
  /** Generado desde los objetos `Query`, `Plan`, `WriteRequest` o `TableMetadata` (K4), nunca escrito a mano por paso. */
  readonly text: string;
}

/** `Step` de K3, más `delta` (lo que cambia en el estado) y las referencias que hacen verificable I22. */
export interface Step {
  readonly id: string;
  readonly kind: StepKind;
  readonly location: TraceLocation;
  readonly component: string;
  readonly input: JsonObject;
  readonly output: JsonObject;
  readonly metadataUsed: readonly string[];
  /** `null` = no disponible; el motivo está en `metricReasons` (nunca 0). */
  readonly metrics: Readonly<Record<string, number | null>>;
  readonly metricReasons: Readonly<Record<string, string>>;
  readonly codeRef: CodeRef;
  readonly explanation: string;
  readonly limitation: string;
  /** Id del operador del PLAN que originó el paso (pasos de consulta); I22 lo compara con el id del TRACE en `output.traceOperatorId`. */
  readonly operatorId: string | null;
  /** Identificador de la consulta ejecutada a la que pertenece el paso (`q1`, `q2`, …). */
  readonly queryId: string | null;
  readonly delta: StateDelta;
}

/** Paso sin identificador ni delta: lo que producen los generadores de pasos (`steps.ts`). */
export type StepSpec = Omit<Step, 'id' | 'delta' | 'operatorId' | 'queryId' | 'metricReasons'> & {
  readonly operatorId?: string | null;
  readonly queryId?: string | null;
  readonly metricReasons?: Readonly<Record<string, string>>;
};

export interface Keyframe {
  readonly position: number;
  readonly state: RunState;
}

/** Escenarios del núcleo (Incrementos B y C). */
export type CoreScenarioId = 'S0-load' | 'S1-evolution' | 'S2-read';
/**
 * Escenarios de extensión de los capítulos (`D2-storage`, `E11-concurrency`…): se construyen en `integration/` con el motor real.
 * Añadir un escenario no exige tocar este tipo: basta que su identificador tenga la forma `D<capítulo>-<nombre>` o `E<capítulo>-<nombre>`.
 */
export type ExtensionScenarioId = `${'D' | 'E'}${number}-${string}`;
export type ScenarioId = CoreScenarioId | ExtensionScenarioId;

export interface Run {
  readonly scenarioId: ScenarioId;
  readonly profile: ProfileId;
  readonly seed: number;
  /** Parámetros efectivos con los que se construyó (reproducibilidad, I20). */
  readonly params: JsonObject;
  readonly steps: readonly Step[];
  readonly keyframeEvery: number;
  readonly initial: RunState;
  /** Posiciones 0, k, 2k, … (siempre incluye 0). */
  readonly keyframes: readonly Keyframe[];
}

export const DEFAULT_KEYFRAME_EVERY = 16;

/* ───────────── Constructor ───────────── */

export type NextSections = { readonly [S in Section]?: SectionData };

export interface RunBuilder {
  /** Estado tras los pasos añadidos hasta ahora. */
  current(): RunState;
  /**
   * Añade un paso. `next` trae el contenido COMPLETO nuevo de las secciones que el paso cambia; el delta se calcula
   * por diferencia con el estado actual (el estado es siempre lo observado en el motor, no una copia paralela).
   */
  add(spec: StepSpec, next?: NextSections): Step;
  build(): Run;
}

const pad = (n: number, w: number): string => String(n).padStart(w, '0');

export function createRunBuilder(meta: {
  scenarioId: ScenarioId;
  profile: ProfileId;
  seed: number;
  params: unknown;
  initial?: RunState;
  keyframeEvery?: number;
}): RunBuilder {
  const k = Number.isSafeInteger(meta.keyframeEvery) && (meta.keyframeEvery as number) >= 1 ? (meta.keyframeEvery as number) : DEFAULT_KEYFRAME_EVERY;
  const initial = meta.initial ?? emptyRunState();
  let cur: RunState = initial;
  const steps: Step[] = [];
  const keyframes: Keyframe[] = [{ position: 0, state: initial }];
  return {
    current: () => cur,
    add(spec, next = {}) {
      const delta: Record<string, Record<string, Json | null>> = {};
      for (const s of SECTIONS) {
        const after = next[s];
        if (!after) continue;
        const d = diffSection(cur[s], after);
        if (Object.keys(d).length > 0) delta[s] = d;
      }
      const step: Step = deepFreeze({
        ...spec,
        id: `${meta.scenarioId}.${meta.profile}.${pad(steps.length + 1, 3)}`,
        operatorId: spec.operatorId ?? null,
        queryId: spec.queryId ?? null,
        metricReasons: spec.metricReasons ?? {},
        delta: delta as StateDelta,
      });
      steps.push(step);
      cur = applyDelta(cur, step.delta, steps.length);
      if (steps.length % k === 0) keyframes.push({ position: steps.length, state: cur });
      return step;
    },
    build() {
      return deepFreeze({
        scenarioId: meta.scenarioId,
        profile: meta.profile,
        seed: meta.seed,
        params: toJson(meta.params) as JsonObject,
        steps: steps.slice(),
        keyframeEvery: k,
        initial,
        keyframes: keyframes.slice(),
      }) as Run;
    },
  };
}
