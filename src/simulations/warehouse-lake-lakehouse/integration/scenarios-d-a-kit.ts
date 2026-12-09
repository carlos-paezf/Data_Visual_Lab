/**
 * Piezas comunes de los escenarios de los capítulos 2 a 5 (Incremento D, fork A). Todo cálculo sale del motor real (B1/B2): este archivo solo
 * valida las opciones, arma pasos con la forma K3 y traduce las trazas de B2 a pasos.
 */
import type { FileFormat, ProfileId, RowChange, Schema, TraceEvent, TraceLocation, WriteKind } from '../domain/contract';
import type { JsonObject, StepKind, StepSpec } from '../domain/run';
import { toJson } from '../domain/run';
import { stepFromTraceEvent } from '../domain/steps';
import type { ExecContext } from '../domain/query/executor';
import { readTable, renderTableJson, type TableState, type TableWriteRequest } from '../domain/table';
import type { Json, SectionData } from '../domain/run';
import { tableObsRich } from './d-common';
import type { Engine, Obs, RunResult, ScenarioOptions } from './scenarios-run';
import { checkCommon, DEFAULT_SEED, io, logicalOf, Session } from './scenarios-run';

export interface StepParts {
  readonly kind: StepKind;
  readonly location: TraceLocation;
  readonly component: string;
  readonly input: Record<string, unknown>;
  readonly output: Record<string, unknown>;
  readonly metadataUsed?: readonly string[];
  readonly metrics?: Readonly<Record<string, number | null>>;
  readonly metricReasons?: Readonly<Record<string, string>>;
  /** Objeto REAL del motor del que sale el código mostrado (se serializa tal cual; un texto ya serializado se usa sin cambios). */
  readonly code: unknown;
  readonly explanation: string;
  readonly limitation: string;
}

/** Paso con la forma de K3: entrada, ubicación, componente, operación, metadatos, resultado, métrica, código, explicación y limitación. */
export function stepOf(p: StepParts): StepSpec {
  return {
    kind: p.kind, location: p.location, component: p.component,
    input: toJson(p.input) as JsonObject, output: toJson(p.output) as JsonObject,
    metadataUsed: p.metadataUsed ?? [], metrics: p.metrics ?? {}, metricReasons: p.metricReasons ?? {},
    codeRef: { language: 'json', text: typeof p.code === 'string' ? p.code : JSON.stringify(p.code, null, 2) },
    explanation: p.explanation, limitation: p.limitation,
  };
}

export const SIM_LIMIT = 'Bytes y tiempos son SIMULADOS con los anchos declarados de la especificación; los objetos opacos y los datos son sintéticos.';

/** Valida las opciones comunes, el perfil esperado de la variante y la variante; devuelve el motivo del rechazo (nunca lanza). */
export function prepare(opts: ScenarioOptions, variants: Readonly<Record<string, ProfileId>>): { readonly seed: number; readonly variant: string } | string {
  const bad = checkCommon(opts);
  if (bad) return bad;
  const ids = Object.keys(variants);
  const variant = opts.variantId ?? ids[0];
  if (!Object.hasOwn(variants, variant)) return `variante desconocida «${String(variant)}»`;
  if (opts.profile !== variants[variant]) return `la variante «${variant}» se ejecuta solo en el perfil ${variants[variant]}`;
  return { seed: opts.seed ?? DEFAULT_SEED, variant };
}

/** Motor de guion: el escenario escribe por su cuenta; solo expone el contexto de consulta y la observación. */
export function scriptedEngine(p: { profile: ProfileId; format: FileFormat; ctx: () => ExecContext; observe: () => Obs }): Engine {
  return { ...p, write: () => ({ ok: false, reason: 'este escenario escribe con su propio guion' }) };
}

export const reqOf = (tableId: string, writerId: string, baseVersion: number, kind: WriteKind, changes: readonly RowChange[], over: Partial<TableWriteRequest> = {}): TableWriteRequest =>
  ({ tableId, writerId, baseVersion, kind, mode: 'cow', policy: 'abort', changes, ...over });

const requestCode = (req: TableWriteRequest): string => JSON.stringify({ ...req, changes: req.changes.map((c) => ({ ...c })) }, null, 2);

/** Traduce las trazas de B2 a pasos; la observación se adjunta en el CAS y en el último evento. */
export function traceSteps(s: Session, trace: readonly TraceEvent[], req: TableWriteRequest, label: string, obs: 'cas' | 'all' = 'cas'): void {
  const code = { language: 'json' as const, text: requestCode(req) };
  trace.forEach((ev, i) => {
    const spec = stepFromTraceEvent(ev, { input: { write: label, kind: req.kind, mode: req.mode, baseVersion: req.baseVersion, operation: ev.operation } as JsonObject, codeRef: code });
    s.emit(spec, {}, obs === 'all' || ev.operation === 'cas-current' || i === trace.length - 1);
  });
}

/** Observación de tablas gestionadas: archivos y metadatos de `states[main]`; el estrato lógico sale de leer la versión vigente de `logicalFrom`. */
export function managedObs(states: readonly TableState[], main: number, logicalFrom: TableState | null, extra: Record<string, Json> = {}): Obs {
  const o = tableObsRich(states, main, extra);
  let logical: SectionData = {};
  if (logicalFrom) {
    const r = readTable(logicalFrom, 'current', io);
    if (r.status === 'ok') logical = logicalOf(r.rows);
  }
  return { ...o, logical };
}

/** Pasos de la creación de una tabla (trazas de B2); el código es el JSON de metadatos REAL de la tabla creada. */
export function createSteps(s: Session, trace: readonly TraceEvent[], state: TableState): void {
  const code = { language: 'json' as const, text: renderTableJson(state) };
  trace.forEach((ev, i) => s.emit(stepFromTraceEvent(ev, { input: { table: state.meta.tableId, operation: ev.operation } as JsonObject, codeRef: code }), {}, i === trace.length - 1));
}

/** Cierra un `RunResult` con la ejecución construida. */
export const done = (s: Session): RunResult => ({ status: 'ok', run: s.b.build() });

/** Esquema como lista de columnas (para el código mostrado). */
export const columnsOf = (schema: Schema): readonly { readonly id: number; readonly name: string; readonly type: string; readonly required: boolean }[] =>
  schema.fields.map((f) => ({ id: f.id, name: f.name, type: f.type, required: f.required }));

export { io };
