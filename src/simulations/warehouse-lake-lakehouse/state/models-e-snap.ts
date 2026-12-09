/**
 * Modelo de la vista Snapshot Explorer (capítulo 12): línea de versiones, archivos y lecturas por versión, calculados SOLO de lo que el motor publicó
 * (`RunState.metadata`/`physical`) y de las trazas de consulta. Ninguna regla se recalcula (K2).
 */
import type { Json, JsonObject, Run, RunState } from '../domain';
import { asNum, asObject, asText, queriesOf, resultOf, verdictOf, type QueryRecord, type Verdict } from './runs';
import { metadataModel, storageObjects, type MetadataModel, type SchemaModel, type StorageObject } from './models-d';

export type VersionState = 'current' | 'retained' | 'expired' | 'lost';

export interface SnapVersion {
  readonly id: number;
  readonly state: VersionState;
  /** Operación que la publicó; `null` si la versión expiró (sus metadatos ya no existen). */
  readonly operation: string | null;
  readonly parent: number | null;
  readonly schemaId: number | null;
  readonly rows: number | null;
  /** Archivos que referencia su manifiesto (datos y borrado); `null` si ya no hay manifiesto. */
  readonly paths: readonly string[] | null;
  /** Versión de la que se restauró el manifiesto (solo rollback). */
  readonly restoredFrom: number | null;
}

export interface SnapFile {
  readonly path: string;
  readonly name: string;
  readonly status: string;
  readonly rows: number | null;
  readonly bytes: number | null;
  readonly writtenAt: number | null;
}

export interface SnapshotModel {
  readonly versions: readonly SnapVersion[];
  readonly files: readonly SnapFile[];
  readonly schemas: readonly SchemaModel[];
  readonly meta: MetadataModel;
  readonly storeLost: boolean;
  /** El perfil no tiene versiones (Lake sin formato de tabla). */
  readonly versioned: boolean;
  readonly counts: { readonly retained: number; readonly expired: number; readonly lost: number; readonly current: number | null };
}

const list = (v: Json | undefined): readonly Json[] => (Array.isArray(v) ? (v as readonly Json[]) : []);

export function snapshotModel(state: RunState): SnapshotModel {
  const meta = metadataModel(state);
  const lost = state.metadata['storeLost'] === true;
  const rolled = asObject(state.metadata['rolledBackTo']);
  const lostIds = list(state.metadata['lostVersions']).map(Number);
  const retainedIds = meta.versions.map((v) => v.id);
  const ids = [...new Set([...retainedIds, ...meta.expired, ...lostIds])].sort((a, b) => a - b);
  const versions = ids.map((id): SnapVersion => {
    const v = meta.versions.find((x) => x.id === id);
    if (!v) return { id, state: lostIds.includes(id) ? 'lost' : 'expired', operation: null, parent: null, schemaId: null, rows: null, paths: null, restoredFrom: null };
    return { id, state: v.current ? 'current' : 'retained', operation: v.operation, parent: v.parent, schemaId: v.schemaId, rows: v.rows, paths: v.paths, restoredFrom: asNum(rolled[String(id)]) };
  });
  const present = storageObjects(state).filter((o: StorageObject) => o.role !== 'raw');
  const deleted = list(state.metadata['deletedFiles']).map(asText).filter((p) => !present.some((o) => o.path === p));
  const lostFiles = list(state.metadata['lostFiles']).map(asText).filter((p) => !present.some((o) => o.path === p));
  const files: SnapFile[] = [
    ...present.map((o): SnapFile => ({ path: o.path, name: o.name, status: o.status, rows: o.rows, bytes: o.bytes, writtenAt: o.writtenAt })),
    ...deleted.map((p): SnapFile => ({ path: p, name: p.slice(p.lastIndexOf('/') + 1), status: 'deleted', rows: null, bytes: null, writtenAt: null })),
    ...lostFiles.map((p): SnapFile => ({ path: p, name: p.slice(p.lastIndexOf('/') + 1), status: 'lost', rows: null, bytes: null, writtenAt: null })),
  ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const versioned = meta.hasTableMetadata || ids.length > 0 || lost;
  return {
    versions, files, schemas: meta.schemas, meta, storeLost: lost, versioned,
    counts: { retained: versions.filter((v) => v.state === 'current' || v.state === 'retained').length, expired: versions.filter((v) => v.state === 'expired').length, lost: versions.filter((v) => v.state === 'lost').length, current: meta.current },
  };
}

/* ───────────── Lecturas por versión ───────────── */

export interface SnapRead {
  readonly queryId: string;
  readonly label: string;
  /** Versión que pidió la consulta (`'current'` si no fijó ninguna). */
  readonly requested: number | 'current';
  /** Versión que el motor leyó; `null` si la consulta no está disponible o falló. */
  readonly readVersion: number | null;
  readonly outcome: 'ok' | 'unavailable' | 'error';
  readonly reason: string | null;
  readonly detail: string | null;
  readonly total: number | null;
  readonly resultRows: readonly Readonly<Record<string, Json>>[];
  readonly columns: readonly string[];
  readonly filesOpened: number | null;
  readonly verdict: Verdict | null;
}

function requestedOf(q: QueryRecord): number | 'current' {
  const raw: Json | undefined = q.failure ? q.failure.input['version'] : q.operators[0]?.params['version'];
  return typeof raw === 'number' ? raw : 'current';
}

/** Lecturas cuyo resultado (o fallo) ya se aplicó en `position`; el veredicto aparece cuando su paso ya se aplicó. */
export function readsAt(run: Run, position: number): readonly SnapRead[] {
  return queriesOf(run).filter((q) => (q.failure ? (q.failureIndex ?? Infinity) < position : q.resultStep !== null && q.operators.every((o) => o.index < position))).map((q): SnapRead => {
    const r = resultOf(q);
    const rows = r?.rows ?? [];
    const only = rows.length === 1 ? Object.values(rows[0]).find((x) => typeof x === 'number') : undefined;
    const f: JsonObject | null = q.failure ? asObject(q.failure.output) : null;
    const status = f ? asText(f['status']) : 'ok';
    const shown = q.verdictIndex !== null && q.verdictIndex < position;
    const opened = q.operators.reduce((a, o) => a + (o.counters['filesOpened'] ?? 0), 0);
    return {
      queryId: q.queryId, label: q.label, requested: requestedOf(q),
      readVersion: f ? null : asNum(q.resultStep?.output['snapshotVersion']),
      outcome: status === 'unavailable' ? 'unavailable' : status === 'error' ? 'error' : 'ok',
      reason: f ? asText(f['reason']) || asText(f['kind']) || null : null, detail: f ? asText(f['detail']) || null : null,
      total: typeof only === 'number' ? only : null, resultRows: rows, columns: r?.columns ?? [], filesOpened: f ? null : opened,
      verdict: shown ? verdictOf(q) : null,
    };
  });
}
