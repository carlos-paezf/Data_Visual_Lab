/**
 * Exportación de eventos de ejecución en un formato INSPIRADO EN OpenLineage (capítulo 15). Solo es un concepto didáctico: no es una
 * implementación de OpenLineage ni se valida contra su esquema; los nombres de campos siguen la idea (run, job, inputs, outputs, facetas),
 * no el contrato. Todo se genera desde el motor (registros de la ejecución y aristas emitidas). Los valores que lleva (la fila de muestra)
 * pasan por `resolveValue`, de modo que un rol sin permiso recibe la máscara o el texto «restringido», nunca el original (I13).
 */
import { getGraphIndex, lookupOf, resolveValue, type DatasetVersion, type Role, type RunRecord, type VersionRef } from '../domain';
import { viewText } from './analysis';
import type { TraceRun } from './runs';

export const EXPORT_NAMESPACE = 'data-visual-lab';
export const EXPORT_NOTICE = 'Formato inspirado en OpenLineage: es un concepto didáctico, no una implementación ni una validación contra su esquema.';

interface ColumnInput { readonly namespace: string; readonly name: string; readonly field: string; readonly transformation: { readonly type: string; readonly subtype: string }; readonly status: string }
interface DatasetFacets {
  readonly version: number;
  readonly schema: { readonly fields: readonly { readonly name: string; readonly classification: string }[] };
  readonly rowCount?: number;
  readonly contentHash?: string;
  readonly columnLineage?: { readonly fields: Readonly<Record<string, { readonly inputFields: readonly ColumnInput[] }>> };
  /** Extensión propia (no existe en OpenLineage): primera fila de la versión, redactada según el rol. */
  readonly sampleRow?: Readonly<Record<string, string>>;
}
interface EventDataset { readonly namespace: string; readonly name: string; readonly facets: DatasetFacets }

/**
 * Evento de INICIO: cuando la ejecución arranca todavía no hay estado final, ni evidencia, ni salidas. Solo lleva la identidad de la ejecución,
 * el proceso y las entradas que va a leer (R3-A3): el estado y la evidencia pertenecen únicamente al evento de FIN.
 */
export interface StartEvent {
  readonly eventType: 'START';
  readonly simulatedTimeMs: number;
  readonly run: { readonly runId: string; readonly facets: Readonly<Record<string, never>> };
  readonly job: { readonly namespace: string; readonly name: string };
  readonly inputs: readonly EventDataset[];
  readonly outputs: readonly [];
  readonly producer: string;
}
/** Evento de FIN (COMPLETE, FAIL u OTHER): lleva el estado final, el motivo, la evidencia y las salidas. */
export interface EndEvent {
  readonly eventType: 'COMPLETE' | 'FAIL' | 'OTHER';
  readonly simulatedTimeMs: number;
  readonly run: { readonly runId: string; readonly facets: { readonly evidence: { readonly present: boolean; readonly readsComplete: boolean }; readonly status: string; readonly reason?: string } };
  readonly job: { readonly namespace: string; readonly name: string };
  readonly inputs: readonly EventDataset[];
  readonly outputs: readonly EventDataset[];
  readonly producer: string;
}
export type LineageEvent = StartEvent | EndEvent;

export interface ExportModel {
  readonly status: 'ok' | 'invalid';
  readonly reason: string | null;
  readonly role: Role;
  readonly runId: string;
  readonly events: readonly LineageEvent[];
  readonly start: StartEvent | null;
  readonly end: EndEvent | null;
  readonly json: string;
  readonly counts: { readonly events: number; readonly inputs: number; readonly outputs: number; readonly columnFields: number; readonly declaredFields: number };
}

const versionOf = (lk: ReturnType<typeof lookupOf>, r: VersionRef): DatasetVersion | undefined => lk.versionByKey.get(`${r.dataset}@${r.version}`);

function transformationOf(kind: string, role: string): { type: string; subtype: string } {
  if (kind === 'value') return { type: 'DIRECT', subtype: role === 'copy' ? 'IDENTITY' : role === 'rename' ? 'RENAME' : role === 'aggregate' ? 'AGGREGATION' : 'TRANSFORMATION' };
  return { type: 'INDIRECT', subtype: kind === 'integration' ? (role === 'join-key' ? 'JOIN' : 'GROUP_BY') : kind === 'filter' ? 'FILTER' : 'CONTROL' };
}

export function exportModel(t: TraceRun, runId: string, role: Role): ExportModel {
  const lk = lookupOf(t.run);
  const r: RunRecord | undefined = lk.runById.get(runId);
  const empty = (reason: string): ExportModel => ({ status: 'invalid', reason, role, runId, events: [], start: null, end: null, json: '', counts: { events: 0, inputs: 0, outputs: 0, columnFields: 0, declaredFields: 0 } });
  if (!r) return empty('la ejecución elegida no existe');
  const colEdges = getGraphIndex(t.run).structural.edges.filter((e) => e.level === 'column');
  const splitCol = (id: string): { dataset: string; field: string } => { const q = id.slice(id.indexOf(':') + 1); const i = q.lastIndexOf('.'); return { dataset: q.slice(0, i), field: q.slice(i + 1) }; };
  let columnFields = 0;
  let declaredFields = 0;

  const dataset = (ref: VersionRef, withDetail: boolean): EventDataset => {
    const v = versionOf(lk, ref);
    const schema = { fields: (v?.schema ?? []).map((name) => ({ name, classification: v?.classification[name] ?? 'internal' })) };
    if (!withDetail || !v) return { namespace: EXPORT_NAMESPACE, name: ref.dataset, facets: { version: ref.version, schema } };
    const fields: Record<string, { inputFields: ColumnInput[] }> = {};
    for (const e of colEdges) {
      const to = splitCol(e.to);
      if (to.dataset !== v.dataset) continue;
      const from = splitCol(e.from);
      (fields[to.field] ??= { inputFields: [] }).inputFields.push({ namespace: EXPORT_NAMESPACE, name: from.dataset, field: from.field, transformation: transformationOf(e.kind, e.role), status: e.status });
      columnFields += 1;
      if (e.status !== 'confirmed') declaredFields += 1;
    }
    const sampleRow = v.rowCount > 0 ? Object.fromEntries(v.schema.map((name) => [name, viewText(resolveValue(t.run, { dataset: v.dataset, version: v.version, ordinal: 1, column: name }, role))])) : undefined;
    return { namespace: EXPORT_NAMESPACE, name: ref.dataset, facets: { version: ref.version, schema, rowCount: v.rowCount, contentHash: v.contentHash.slice(0, 8), ...(Object.keys(fields).length > 0 ? { columnLineage: { fields } } : {}), ...(sampleRow ? { sampleRow } : {}) } };
  };

  const common = { job: { namespace: EXPORT_NAMESPACE, name: r.processId }, producer: 'data-visual-lab/data-lineage (simulado)' } as const;
  const inputs = r.inputs.map((x) => dataset(x, false));
  const outputs = r.outputs.map((x) => dataset(x, true));
  const start: StartEvent = { eventType: 'START', simulatedTimeMs: r.startedAt, run: { runId: r.runId, facets: {} }, ...common, inputs, outputs: [] };
  const end: EndEvent = {
    eventType: r.status === 'succeeded' ? 'COMPLETE' : r.status === 'failed' ? 'FAIL' : 'OTHER', simulatedTimeMs: r.finishedAt,
    run: { runId: r.runId, facets: { evidence: { present: r.evidencePresent, readsComplete: r.readsComplete }, status: r.status, ...(r.reason ? { reason: r.reason } : {}) } },
    ...common, inputs, outputs,
  };
  const events: readonly LineageEvent[] = [start, end];
  const doc = { _aviso: EXPORT_NOTICE, events };
  return {
    status: 'ok', reason: null, role, runId, events, start, end, json: JSON.stringify(doc, null, 2),
    counts: { events: events.length, inputs: inputs.length, outputs: outputs.length, columnFields, declaredFields },
  };
}
