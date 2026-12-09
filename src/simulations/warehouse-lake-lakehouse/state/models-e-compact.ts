/**
 * Modelo tipado del Visor de compactación (capítulo 13): lo que `integration/scenarios-e13.ts` publica en `metadata.e13` y en `physical`
 * (archivos de datos y de borrado con su estado). Funciones puras de lo que el motor publicó; ninguna regla se recalcula.
 */
import type { Json, RunState } from '../domain';
import { storageObjects, type StorageObject } from './models-d';
import { asNum, asObject, asText, queriesOf, totalsOf, verdictOf, resultOf, type QueryRecord, type Verdict } from './runs';
import type { WllView } from './view';

export interface CompactionOp {
  readonly n: number;
  readonly table: string;
  readonly label: string;
  readonly kind: string;
  readonly mode: string;
  readonly status: 'committed' | 'aborted';
  readonly version: number | null;
  readonly reason: string | null;
  readonly filesAdded: number;
  readonly filesRemoved: number;
  readonly deleteFilesAdded: number;
  readonly bytesWritten: number;
  readonly orphans: number;
}

export interface CompactionTable {
  readonly id: string;
  readonly label: string;
  readonly mode: string;
  readonly deleteKind: string | null;
  readonly current: number | null;
  readonly files: readonly StorageObject[];
  readonly ops: readonly CompactionOp[];
  readonly count: {
    readonly activeData: number; readonly activeDelete: number; readonly small: number; readonly retained: number;
    readonly obsolete: number; readonly orphan: number; readonly candidate: number; readonly activeBytes: number; readonly totalBytes: number;
  };
}

export interface CompactionModel {
  readonly present: boolean;
  readonly main: string | null;
  readonly smallFileBytes: number;
  readonly targetFileBytes: number;
  readonly tables: readonly CompactionTable[];
}

const list = (v: Json | undefined): readonly Json[] => (Array.isArray(v) ? (v as readonly Json[]) : []);
const isDelete = (o: StorageObject): boolean => o.role === 'delete';
export const isSmallData = (o: StorageObject, limit: number): boolean => !isDelete(o) && o.bytes < limit;

function opOf(v: Json): CompactionOp {
  const o = asObject(v);
  return {
    n: asNum(o['n']) ?? 0, table: asText(o['table']), label: asText(o['label']), kind: asText(o['kind']), mode: asText(o['mode']), status: asText(o['status']) === 'committed' ? 'committed' : 'aborted',
    version: asNum(o['version']), reason: typeof o['reason'] === 'string' ? o['reason'] : null, filesAdded: asNum(o['filesAdded']) ?? 0, filesRemoved: asNum(o['filesRemoved']) ?? 0,
    deleteFilesAdded: asNum(o['deleteFilesAdded']) ?? 0, bytesWritten: asNum(o['bytesWritten']) ?? 0, orphans: asNum(o['orphans']) ?? 0,
  };
}

export function compactionModel(state: RunState): CompactionModel {
  const m = asObject(state.metadata['e13']);
  if (Object.keys(m).length === 0) return { present: false, main: null, smallFileBytes: 0, targetFileBytes: 0, tables: [] };
  const small = asNum(m['smallFileBytes']) ?? 0;
  const objects = storageObjects(state);
  const ops = list(m['ops']).map(opOf);
  const tables = list(m['tables']).map((t): CompactionTable => {
    const o = asObject(t);
    const id = asText(o['id']);
    const files = objects.filter((f) => f.table === id).sort((a, b) => (a.role === b.role ? (a.path < b.path ? -1 : 1) : a.role === 'delete' ? 1 : -1));
    const by = (status: string): number => files.filter((f) => f.status === status).length;
    const active = files.filter((f) => f.status === 'active');
    return {
      id, label: asText(o['label']), mode: asText(o['mode']), deleteKind: typeof o['deleteKind'] === 'string' ? o['deleteKind'] : null, current: asNum(o['current']), files,
      ops: ops.filter((p) => p.table === id),
      count: {
        activeData: active.filter((f) => !isDelete(f)).length, activeDelete: active.filter(isDelete).length, small: active.filter((f) => isSmallData(f, small)).length,
        retained: by('retained'), obsolete: by('obsolete'), orphan: by('orphan'), candidate: by('candidate'),
        activeBytes: active.reduce((a, f) => a + f.bytes, 0), totalBytes: files.reduce((a, f) => a + f.bytes, 0),
      },
    };
  });
  return { present: true, main: asText(m['main']) || null, smallFileBytes: small, targetFileBytes: asNum(m['targetFileBytes']) ?? 0, tables };
}

/** Lectura terminada de una consulta: cifras de la TRAZA ejecutada (archivos abiertos y de borrado leídos, bytes SIMULADOS), resultado y veredicto. */
export interface CompactionRead {
  readonly queryId: string;
  readonly label: string;
  readonly filesOpened: number;
  readonly deleteFilesRead: number;
  readonly filesSkippedByStats: number;
  readonly bytesSimulated: number;
  readonly total: number | null;
  readonly verdict: Verdict | null;
}

export function readsOf(view: WllView): readonly CompactionRead[] {
  return queriesOf(view.focus.run).filter((q) => completed(q, view.position)).map((q) => {
    const t = totalsOf(q.operators);
    const rows = resultOf(q)?.rows ?? [];
    const v = rows.length === 1 ? Object.values(rows[0]).find((x) => typeof x === 'number') : undefined;
    return {
      queryId: q.queryId, label: q.label, filesOpened: t.filesOpened, deleteFilesRead: t.deleteFilesRead, filesSkippedByStats: t.filesSkippedByStats,
      bytesSimulated: t.bytesSimulated, total: typeof v === 'number' ? v : null, verdict: q.verdictIndex !== null && q.verdictIndex < view.position ? verdictOf(q) : null,
    };
  });
}

const completed = (q: QueryRecord, position: number): boolean => (q.failure !== null ? q.failureIndex! < position : q.resultStep !== null && q.operators.every((o) => o.index < position));

/** Comparación por tabla gemela (solo si hay más de una): bytes escritos por UPDATE/DELETE, archivos de borrado y lectura de la última consulta de esa tabla. */
export interface CompactionCompareRow {
  readonly table: string;
  readonly label: string;
  readonly bytesWritten: number;
  readonly dataFilesWritten: number;
  readonly deleteFilesWritten: number;
  readonly activeDelete: number;
  readonly lastRead: CompactionRead | null;
}

export function compareOf(model: CompactionModel, reads: readonly CompactionRead[]): readonly CompactionCompareRow[] {
  if (model.tables.length < 2) return [];
  return model.tables.map((t) => {
    const dml = t.ops.filter((o) => o.status === 'committed' && (o.kind === 'update' || o.kind === 'delete'));
    const mine = reads.filter((r) => r.label.endsWith(`· ${t.label}`));
    return {
      table: t.id, label: t.label, bytesWritten: dml.reduce((a, o) => a + o.bytesWritten, 0), dataFilesWritten: dml.reduce((a, o) => a + o.filesAdded, 0),
      deleteFilesWritten: dml.reduce((a, o) => a + o.deleteFilesAdded, 0), activeDelete: t.count.activeDelete, lastRead: mine.length > 0 ? mine[mine.length - 1] : null,
    };
  });
}
