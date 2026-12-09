/**
 * Perfil Lake SIN protocolo de tabla (D.6, Apéndice A7): escribir = poner objetos; no hay versión, ni puntero, ni CAS.
 * Un trabajo es una lista de pasos (poner/reescribir/quitar archivo) que se ejecutan uno a uno: cada paso es visible al
 * listar apenas termina, de modo que un lector que lista a mitad del trabajo ve un estado intermedio (p. ej. E4 con
 * T001 ya en 110000 y T009 aún ausente). No se impone unicidad de clave (los duplicados son posibles: incidente 3).
 */
import { checkBoundedInt } from '../../../../shared/numeric';
import type { DataFile, FileFormat, FileIO, ObjectStore, Row, RowChange, Scalar, Schema } from '../contract';
import { isDataFile } from '../contract';
import { emptyStore, keyNames, keyTupleString, normalizeRow, putObjects, removeObjects, rowKeyString, validateSchema } from './metadata';

export interface LakeFolder {
  readonly folder: string;
  readonly schema: Schema;
  readonly store: ObjectStore;
  /** Reloj lógico: un tick por paso de trabajo (cada escritura de objeto es un evento). */
  readonly clock: number;
  readonly nextSeq: number;
  readonly rowsPerFile: number;
  readonly rowsPerGroup: number;
  readonly format: FileFormat;
}

export type LakeStep =
  | { readonly kind: 'put'; readonly file: DataFile; readonly rewrite: boolean }
  | { readonly kind: 'remove'; readonly path: string };

export interface LakeJob {
  readonly steps: readonly LakeStep[];
  readonly done: number;
}

export function createLakeFolder(o: { folder: string; schema: Schema; store?: ObjectStore; rowsPerFile?: number; rowsPerGroup?: number; format?: FileFormat }):
  { status: 'ok'; lake: LakeFolder } | { status: 'rejected'; reason: string } {
  if (o === null || typeof o !== 'object' || typeof o.folder !== 'string' || o.folder === '') return { status: 'rejected', reason: 'carpeta inválida' };
  const bad = validateSchema(o.schema, []);
  if (bad !== null) return { status: 'rejected', reason: bad };
  const rpf = checkBoundedInt(o.rowsPerFile ?? 1000, 1, 1_000_000);
  if (!rpf.ok) return { status: 'rejected', reason: `rowsPerFile ${rpf.reason}` };
  const rpg = checkBoundedInt(o.rowsPerGroup ?? 1000, 1, 1_000_000);
  if (!rpg.ok) return { status: 'rejected', reason: `rowsPerGroup ${rpg.reason}` };
  return {
    status: 'ok',
    lake: { folder: o.folder, schema: o.schema, store: o.store ?? emptyStore(), clock: 0, nextSeq: 1, rowsPerFile: rpf.value, rowsPerGroup: rpg.value, format: o.format ?? 'parquet' },
  };
}

/** Lo que ve un lector que LISTA la carpeta (sin catálogo): todos los archivos de datos, publicados o no. */
export function listLake(lake: LakeFolder): DataFile[] {
  const prefix = `${lake.folder}/`;
  return [...lake.store.objects.values()].filter((o): o is DataFile => isDataFile(o) && o.path.startsWith(prefix)).sort((a, b) => (a.path < b.path ? -1 : 1));
}

export function readLake(lake: LakeFolder, io: FileIO): Row[] {
  return listLake(lake).flatMap((f) => io.read(f, lake.schema));
}

export type LakePlanResult = { status: 'ok'; job: LakeJob } | { status: 'rejected'; reason: string };

/** Planifica un trabajo desde el listado actual. Primero reescribe/quita archivos afectados; los archivos nuevos van al final. */
export function planLakeJob(lake: LakeFolder, io: FileIO, changes: readonly RowChange[]): LakePlanResult {
  try {
    if (!Array.isArray(changes) || changes.length === 0) return { status: 'rejected', reason: 'trabajo sin cambios' };
    const names = keyNames(lake.schema);
    const files = listLake(lake);
    const perFile = new Map<string, Row[]>(files.map((f) => [f.path, [...io.read(f, lake.schema)]]));
    const dirty = new Set<string>();
    const inserts: Row[] = [];
    for (const c of changes) {
      if (c === null || typeof c !== 'object') return { status: 'rejected', reason: 'cambio inválido' };
      if (c.op === 'insert') {
        const n = normalizeRow(c.row, lake.schema);
        if (!n.ok) return { status: 'rejected', reason: n.detail };
        inserts.push(n.row);
        continue;
      }
      if (names.length === 0) return { status: 'rejected', reason: 'sin clave lógica no se puede actualizar ni borrar' };
      if (!Array.isArray(c.key) || c.key.length !== names.length) return { status: 'rejected', reason: 'clave inválida' };
      const k = keyTupleString(c.key as readonly Scalar[]);
      for (const [path, rows] of perFile) {
        const next: Row[] = [];
        for (const r of rows) {
          if (rowKeyString(r, names) !== k) { next.push(r); continue; }
          if (c.op === 'delete') { dirty.add(path); continue; }
          const m = normalizeRow({ ...r, ...c.set }, lake.schema);
          if (!m.ok) return { status: 'rejected', reason: m.detail };
          dirty.add(path); next.push(m.row);
        }
        perFile.set(path, next);
      }
    }
    if (dirty.size === 0 && inserts.length === 0) return { status: 'rejected', reason: 'ningún cambio efectivo' };
    const steps: LakeStep[] = [];
    let seq = lake.nextSeq;
    for (const f of files) {
      if (!dirty.has(f.path)) continue;
      const rows = perFile.get(f.path) as Row[];
      if (rows.length === 0) { steps.push({ kind: 'remove', path: f.path }); continue; }
      steps.push({
        kind: 'put', rewrite: true,
        file: io.build({ path: f.path, format: f.format, schema: lake.schema, rows, partitionSpec: [], rowsPerGroup: lake.rowsPerGroup, fileVersion: f.fileVersion + 1, writtenAt: 0 }),
      });
    }
    for (let i = 0; i < inserts.length; i += lake.rowsPerFile) {
      const path = `${lake.folder}/part-${String(seq++).padStart(5, '0')}.${lake.format === 'segment' ? 'seg' : lake.format}`;
      steps.push({
        kind: 'put', rewrite: false,
        file: io.build({ path, format: lake.format, schema: lake.schema, rows: inserts.slice(i, i + lake.rowsPerFile), partitionSpec: [], rowsPerGroup: lake.rowsPerGroup, fileVersion: 1, writtenAt: 0 }),
      });
    }
    return { status: 'ok', job: { steps, done: 0 } };
  } catch (e) {
    return { status: 'rejected', reason: `error inesperado: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Ejecuta hasta `maxSteps` pasos pendientes (por defecto todos). Cada paso es visible de inmediato al listar. */
export function runLakeJob(lake: LakeFolder, job: LakeJob, maxSteps = Number.POSITIVE_INFINITY): { lake: LakeFolder; job: LakeJob; finished: boolean } {
  let cur = lake;
  let done = job.done;
  const end = Math.min(job.steps.length, maxSteps === Number.POSITIVE_INFINITY ? job.steps.length : job.done + Math.max(0, Math.trunc(maxSteps)));
  for (; done < end; done++) {
    const s = job.steps[done] as LakeStep;
    const clock = cur.clock + 1;
    if (s.kind === 'put') {
      const seqUsed = /part-(\d+)/.exec(s.file.path);
      cur = { ...cur, clock, store: putObjects(cur.store, [{ ...s.file, writtenAt: clock }]), nextSeq: seqUsed ? Math.max(cur.nextSeq, Number(seqUsed[1]) + 1) : cur.nextSeq };
    } else {
      cur = { ...cur, clock, store: removeObjects(cur.store, [s.path]) };
    }
  }
  return { lake: cur, job: { steps: job.steps, done }, finished: done >= job.steps.length };
}

