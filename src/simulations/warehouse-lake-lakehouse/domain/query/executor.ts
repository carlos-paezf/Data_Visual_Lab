/**
 * Ejecutor de consultas (D.8, Apéndice A3/A4). Sigue el plan operador por operador y registra los contadores en un
 * `ExecTrace` con los mismos ids que el plan (I22). Nunca lanza: devuelve `ok | unavailable | error`.
 *
 *  - Lake: lee por listado del almacén o por catálogo; `OpenFile(pie) → RowGroupSkip`.
 *  - Lakehouse/Warehouse: lee una instantánea (`TableReader`); `FileSkip` usa estadísticas de metadatos de tabla y solo
 *    si describen la versión actual del archivo (política segura, Apéndice A1).
 *  - `mes` (columna de partición) se materializa desde la ruta (Apéndice A2).
 *  - Un archivo necesario que no existe es un error `missing-file`: nunca un resultado parcial.
 */
import type { Catalog } from '../catalog';
import { findEntry } from '../catalog';
import type { ColumnStats, DataFile, DeleteFileRef, Field, FileFormat, FileRef, MutationHooks, ObjectStore, ProfileId, Scalar, Schema, TableReader } from '../contract';
import { isDataFile } from '../contract';
import { aggregateValues } from '../numeric';
import type { ColumnSource } from '../storage/formats';
import { coerceValue, locateColumn, rowBytes, traitsOf, typesCompatible } from '../storage/formats';
import { getObject, listObjects } from '../storage/objectStore';
import { partitionFromPath } from '../storage/partitioning';
import type {
  ClientRow,
  ExecTrace,
  FileDecision,
  OperatorKind,
  OperatorTrace,
  Optimizations,
  Plan,
  PlanSource,
  Predicate,
  QueryCounters,
  QueryError,
  QueryErrorKind,
  QueryResult,
  QueryUnavailable,
  QueryUnavailableReason,
  Ratio,
  ResultCell,
  ResultRow,
} from '../types';
import { OPTIMIZATIONS_ALL } from '../types';
import { compareScalars, compareTuples, deepFreeze, errMessage, tupleKey } from '../util';
import { planQuery } from './planner';
import { sourceFitsProfile } from './profiles';
import { aggregateLabel, outputColumns, validateQueryAgainstSchema, validateQueryShape } from './validate';

/* ───────────── Contexto ───────────── */

export interface LakeListingSource {
  readonly kind: 'listing';
  /** Prefijo de ruta de la «carpeta» de la tabla. */
  readonly location: string;
  /** Esquema de lectura (schema-on-read / contrato del consumidor). */
  readonly schema: Schema;
  readonly partitionSpec: readonly string[];
}
export interface LakeCatalogSource {
  readonly kind: 'catalog';
  readonly catalog: Catalog;
  readonly tableId: string;
}
export type LakeSource = LakeListingSource | LakeCatalogSource;

export interface AccessRequest {
  readonly table: string;
  readonly columns: readonly string[];
}
export interface ExecContext {
  readonly profile: ProfileId;
  readonly store: ObjectStore;
  /** Lakehouse y Warehouse. */
  readonly reader?: TableReader;
  /** Lake. */
  readonly lake?: LakeSource;
  readonly dimensions?: { readonly dim_cliente?: readonly ClientRow[] };
  /** Mutaciones focalizadas (solo pruebas). */
  readonly hooks?: MutationHooks;
  /** Decisión de acceso simulada (gobernanza). Rechazo → error `unauthorized`. */
  readonly authorize?: (req: AccessRequest) => { readonly allowed: boolean; readonly reason: string };
}

export interface RunOptions {
  readonly optimizations?: Optimizations;
  readonly formatHint?: FileFormat | null;
}

export function planSourceOf(ctx: ExecContext): PlanSource | null {
  if (ctx.profile !== 'lake') return 'table';
  if (!ctx.lake) return null;
  return ctx.lake.kind === 'catalog' ? 'lake-catalog' : 'lake-listing';
}

/* ───────────── Traza ───────────── */

const COUNTER_KEYS: Readonly<Record<OperatorKind, readonly string[]>> = {
  ResolveTable: ['tablesResolved'],
  ResolveMetadata: ['metadataObjects', 'deleteFilesDeclared'],
  ListOrSelectFiles: ['filesCandidates'],
  PartitionPrune: ['filesSkippedByPartition'],
  FileSkip: ['filesSkippedByStats', 'statsIgnoredStale'],
  OpenFile: ['filesOpened', 'footersRead', 'bytesSimulated'],
  RowGroupSkip: ['groupsSkipped'],
  Scan: ['groupsRead', 'columnsRead', 'rowsExamined', 'rowsAfterPushdown', 'deleteFilesRead', 'bytesSimulated'],
  Filter: ['rowsIn', 'rowsOut'],
  Join: ['rowsIn', 'rowsOut'],
  Aggregate: ['rowsIn', 'groupsOut'],
  Sort: ['rowsIn'],
  Result: ['rowsReturned'],
};

/** Decisión mutable por archivo mientras se ejecuta; se congela al construir la traza. */
interface MutableDecision {
  path: string;
  partition: Readonly<Record<string, string>> | null;
  opened: boolean;
  mechanism: FileDecision['mechanism'];
  groupsRead: number;
  groupsSkipped: number;
  statsIgnored: boolean;
}

class Tracer {
  private readonly data = new Map<string, Record<string, number>>();
  private readonly decisions = new Map<string, MutableDecision>();
  /** Registra los candidatos (ListOrSelectFiles) en su orden. */
  candidates(files: readonly FileRef[]): void {
    for (const f of files) this.decisions.set(f.path, { path: f.path, partition: f.partition, opened: false, mechanism: 'none', groupsRead: 0, groupsSkipped: 0, statsIgnored: false });
  }
  decide(path: string): MutableDecision | undefined {
    return this.decisions.get(path);
  }
  constructor(private readonly plan: Plan) {
    for (const op of plan.operators) {
      const c: Record<string, number> = {};
      for (const k of COUNTER_KEYS[op.kind]) c[k] = 0;
      this.data.set(op.id, c);
    }
  }
  has(kind: OperatorKind): boolean {
    return this.plan.operators.some((o) => o.kind === kind);
  }
  idOf(kind: OperatorKind): string | null {
    return this.plan.operators.find((o) => o.kind === kind)?.id ?? null;
  }
  add(kind: OperatorKind, key: string, n = 1): void {
    const id = this.idOf(kind);
    if (id === null) return;
    const c = this.data.get(id)!;
    c[key] = (c[key] ?? 0) + n;
  }
  build(): ExecTrace {
    const operators: OperatorTrace[] = this.plan.operators.map((o) => ({ id: o.id, kind: o.kind, counters: { ...this.data.get(o.id)! } }));
    const sum = (key: string): number => operators.reduce((a, o) => a + (o.counters[key] ?? 0), 0);
    const totals: QueryCounters = {
      filesCandidates: sum('filesCandidates'),
      filesOpened: sum('filesOpened'),
      footersRead: sum('footersRead'),
      filesSkippedByPartition: sum('filesSkippedByPartition'),
      filesSkippedByStats: sum('filesSkippedByStats'),
      statsIgnoredStale: sum('statsIgnoredStale'),
      groupsRead: sum('groupsRead'),
      groupsSkipped: sum('groupsSkipped'),
      columnsRead: sum('columnsRead'),
      rowsExamined: sum('rowsExamined'),
      rowsAfterPushdown: sum('rowsAfterPushdown'),
      rowsReturned: sum('rowsReturned'),
      deleteFilesRead: sum('deleteFilesRead'),
      bytesSimulated: sum('bytesSimulated'),
    };
    const files: FileDecision[] = [...this.decisions.values()].map((d) => ({
      path: d.path, partition: d.partition, opened: d.opened, decision: d.groupsRead > 0 ? 'read' : 'discarded', mechanism: d.mechanism,
      groupsRead: d.groupsRead, groupsSkipped: d.groupsSkipped, statsIgnored: d.statsIgnored,
    }));
    return { operators, totals, files };
  }
}

/* ───────────── Evaluación de predicados y estadísticas ───────────── */

export function evalPredicate(p: Predicate, v: Scalar): boolean {
  if (v === null) return false;
  if (p.op === 'in') return Array.isArray(p.value) && (p.value as readonly Scalar[]).some((x) => x !== null && x === v);
  const w = p.value as Scalar;
  if (w === null) return false;
  switch (p.op) {
    case '=':
      return v === w;
    case '!=':
      return v !== w;
    default: {
      if (typeof v !== typeof w || typeof v === 'boolean') return false;
      const c = compareScalars(v, w);
      return p.op === '<' ? c < 0 : p.op === '<=' ? c <= 0 : p.op === '>' ? c > 0 : c >= 0;
    }
  }
}

/** `true` si las estadísticas prueban que NINGUNA fila del grupo/archivo puede cumplir el predicado. */
export function statsExclude(st: ColumnStats | undefined, p: Predicate, rows: number): boolean {
  if (!st) return false;
  const { min, max, nullCount } = st;
  if (nullCount !== null && rows > 0 && nullCount === rows) return true;
  if (min === null || max === null) return false;
  const comparable = (v: Scalar): boolean => v !== null && typeof v === typeof min && typeof v === typeof max;
  if (p.op === 'in') {
    const vals = p.value as readonly Scalar[];
    return vals.every((v) => comparable(v) && (compareScalars(v, min) < 0 || compareScalars(v, max) > 0));
  }
  const v = p.value as Scalar;
  if (!comparable(v)) return false;
  switch (p.op) {
    case '=':
      return compareScalars(v, min) < 0 || compareScalars(v, max) > 0;
    case '!=':
      return min === v && max === v;
    case '<':
      return compareScalars(min, v) >= 0;
    case '<=':
      return compareScalars(min, v) > 0;
    case '>':
      return compareScalars(max, v) <= 0;
    case '>=':
      return compareScalars(max, v) < 0;
  }
  return false;
}

/* ───────────── Resultados de error ───────────── */

class Stop extends Error {
  constructor(readonly result: QueryResult) {
    super('stop');
  }
}

const UNAVAILABLE_TEXT: Readonly<Record<string, string>> = {
  expired: 'la versión expiró por retención; no se devuelve el estado vigente ni cero',
  'unknown-version': 'la versión no existe',
  'unknown-table': 'la tabla no existe en el formato de tabla',
  'store-lost': 'el almacén se perdió: no hay archivos que leer',
};

function errorResult(plan: Plan | null, kind: QueryErrorKind, detail: string, failedAt: string | null, problems?: readonly string[], path?: string): QueryError {
  const r: QueryError = { status: 'error', kind, detail, failedAt, plan, ...(problems ? { problems } : {}), ...(path !== undefined ? { path } : {}) };
  return deepFreeze(r);
}

function unavailableResult(plan: Plan, reason: QueryUnavailableReason, detail: string): QueryUnavailable {
  return deepFreeze({ status: 'unavailable', reason, detail, plan });
}

/* ───────────── Entrada principal ───────────── */

/** Valida, planifica y ejecuta. Nunca lanza. */
export function runQuery(query: unknown, ctx: ExecContext, opts: RunOptions = {}): QueryResult {
  try {
    const shape = validateQueryShape(query);
    if (!shape.ok) return errorResult(null, 'invalid-query', `consulta inválida: ${shape.problems.join('; ')}`, null, shape.problems);
    const source = planSourceOf(ctx);
    if (source === null || !sourceFitsProfile(ctx.profile, source)) {
      return errorResult(null, 'invalid-query', 'el contexto no define la fuente de lectura del perfil (falta lake o reader)', null, ['fuente de lectura ausente']);
    }
    const plan = planQuery(shape.value, { profile: ctx.profile, source, optimizations: opts.optimizations ?? OPTIMIZATIONS_ALL, format: opts.formatHint ?? null });
    return executePlan(plan, ctx);
  } catch (e) {
    return errorResult(null, 'invalid-query', `fallo interno controlado: ${errMessage(e)}`, null);
  }
}

export function executePlan(plan: Plan, ctx: ExecContext): QueryResult {
  try {
    return exec(plan, ctx);
  } catch (e) {
    if (e instanceof Stop) return e.result;
    return errorResult(plan, 'invalid-query', `fallo interno controlado: ${errMessage(e)}`, null);
  }
}

/* ───────────── Ejecución ───────────── */

interface Resolved {
  readonly schema: Schema;
  readonly partitionSpec: readonly string[];
  readonly files: readonly FileRef[];
  readonly deletes: readonly DeleteFileRef[];
  readonly snapshotVersion: number | null;
  readonly metadataObjects: number;
}

interface OpenFileEntry {
  readonly ref: FileRef;
  readonly file: DataFile;
  readonly keptGroups: readonly { readonly index: number; readonly offset: number }[];
}

type RowObj = Record<string, Scalar>;
type Stopper = (kind: QueryErrorKind, detail: string, at: OperatorKind | null, path?: string, problems?: readonly string[]) => never;
type EqDelete = Extract<DeleteFileRef, { kind: 'equality' }>;

function exec(plan: Plan, ctx: ExecContext): QueryResult {
  const q = plan.query;
  const tr = new Tracer(plan);
  const stop: Stopper = (kind, detail, at, path, problems) => {
    throw new Stop(errorResult(plan, kind, detail, at ? tr.idOf(at) : null, problems, path));
  };

  if (plan.profile !== ctx.profile) stop('invalid-query', `el plan es del perfil ${plan.profile} y el contexto del perfil ${ctx.profile}`, null);
  if (planSourceOf(ctx) !== plan.source) stop('invalid-query', 'la fuente del plan no coincide con la del contexto', null);

  /* ── ResolveTable ── */
  const resolved = resolve(plan, ctx, stop);
  tr.add('ResolveTable', 'tablesResolved', 1);

  /* ── ResolveMetadata ── */
  const valid = validateQueryAgainstSchema(q, resolved.schema, { partitionSpec: resolved.partitionSpec });
  if (!valid.ok) stop('invalid-query', `consulta inválida: ${valid.problems.join('; ')}`, 'ResolveMetadata', undefined, valid.problems);
  const schema = resolved.schema;
  const partitionSpec = resolved.partitionSpec;
  const fieldByName = new Map<string, Field>(schema.fields.map((f) => [f.name, f]));
  if (ctx.authorize) {
    const cols = [...new Set([...outputColumns(q), ...q.filters.map((f) => f.column)])];
    const d = ctx.authorize({ table: q.table, columns: cols });
    if (!d.allowed) stop('unauthorized', `acceso rechazado: ${d.reason}`, 'ResolveMetadata');
  }
  let dim: Map<string, string> | null = null;
  if (q.join) {
    const dimRows = ctx.dimensions?.dim_cliente;
    if (!dimRows) stop('invalid-query', 'la consulta usa dim_cliente y el contexto no la provee', 'ResolveMetadata');
    dim = new Map((dimRows ?? []).map((r) => [r.cliente, r.ciudad]));
  }
  tr.add('ResolveMetadata', 'metadataObjects', resolved.metadataObjects);
  tr.add('ResolveMetadata', 'deleteFilesDeclared', resolved.deletes.length);

  /* ── ListOrSelectFiles ── */
  let files: readonly FileRef[] = resolved.files;
  tr.add('ListOrSelectFiles', 'filesCandidates', files.length);
  tr.candidates(files);

  const partitionPreds = q.filters.filter((f) => partitionSpec.includes(f.column));
  const statPreds = q.filters.filter((f) => !partitionSpec.includes(f.column));

  /* ── PartitionPrune ── */
  if (tr.has('PartitionPrune')) {
    const kept: FileRef[] = [];
    for (const f of files) {
      let skip = false;
      for (const p of partitionPreds) {
        const raw = f.partition?.[p.column];
        const field = fieldByName.get(p.column);
        if (raw === undefined || !field) continue;
        const c = coerceValue(raw, 'text', field.type);
        if (c.ok && !evalPredicate(p, c.value)) {
          skip = true;
          break;
        }
      }
      if (skip) {
        tr.add('PartitionPrune', 'filesSkippedByPartition', 1);
        const d = tr.decide(f.path);
        if (d) d.mechanism = 'partition';
      } else kept.push(f);
    }
    files = kept;
  }

  /* ── FileSkip (solo metadatos de tabla; no abre archivos) ── */
  if (tr.has('FileSkip')) {
    const trust = plan.effective.statsPolicy === 'trust-stale' || ctx.hooks?.skipStatsVersionCheck === true;
    const kept: FileRef[] = [];
    for (const f of files) {
      let usable = f.stats !== null;
      if (usable && !trust && f.statsFileVersion !== f.fileVersion) {
        usable = false;
        tr.add('FileSkip', 'statsIgnoredStale', 1);
        const d = tr.decide(f.path);
        if (d) d.statsIgnored = true;
      }
      let skip = false;
      if (usable && f.stats) {
        for (const p of statPreds) {
          const field = fieldByName.get(p.column);
          if (field && statsExclude(f.stats[field.id], p, f.rowCount)) {
            skip = true;
            break;
          }
        }
      }
      if (skip) {
        tr.add('FileSkip', 'filesSkippedByStats', 1);
        const d = tr.decide(f.path);
        if (d) d.mechanism = 'stats';
      } else kept.push(f);
    }
    files = kept;
  }

  /* ── Columnas necesarias ── */
  const neededNames = new Set<string>();
  const addNeeded = (c: string): void => {
    if (fieldByName.has(c)) neededNames.add(c);
  };
  q.select.forEach(addNeeded);
  q.groupBy.forEach(addNeeded);
  q.filters.forEach((f) => addNeeded(f.column));
  q.aggregates.forEach((a) => a.column !== '*' && addNeeded(a.column));
  if (q.join) addNeeded(q.join.on);
  const eqDeletes = resolved.deletes.filter((d): d is EqDelete => d.kind === 'equality');
  const eqCols = new Map<string, string[]>();
  for (const d of eqDeletes) {
    const names: string[] = [];
    for (const id of d.keyFieldIds) {
      const f = schema.fields.find((x) => x.id === id);
      if (!f) return stop('schema-incompatible', `el archivo de borrado ${d.path} referencia el campo ${id}, que no existe en el esquema de la versión`, 'ResolveMetadata', d.path);
      names.push(f.name);
    }
    eqCols.set(d.path, names);
  }
  const eqApplies = (d: EqDelete, ref: FileRef): boolean => ref.addedInVersion < d.appliesBeforeVersion;
  if (files.some((f) => eqDeletes.some((d) => eqApplies(d, f)))) {
    for (const d of eqDeletes) for (const n of eqCols.get(d.path) ?? []) neededNames.add(n);
  }
  const needed: Field[] = schema.fields.filter((f) => neededNames.has(f.name));

  /* ── OpenFile ── */
  const opened: { ref: FileRef; file: DataFile }[] = [];
  for (const ref of files) {
    const obj = getObject(ctx.store, ref.path);
    if (obj === undefined) return stop('missing-file', `el archivo ${ref.path} está referenciado pero no existe en el almacén`, 'OpenFile', ref.path);
    if (!isDataFile(obj)) return stop('corrupt-file', `el objeto ${ref.path} no es un archivo tabular`, 'OpenFile', ref.path);
    if (obj.corrupt) return stop('corrupt-file', `el archivo ${ref.path} está corrupto y no se puede leer`, 'OpenFile', ref.path);
    for (const f of needed) {
      const src = locateColumn(obj, f);
      if (src.kind === 'file' && !typesCompatible(src.type, f.type)) {
        return stop('schema-incompatible', `${ref.path}: la columna «${src.name}» es ${src.type} en el archivo y el esquema de lectura espera ${f.type}`, 'OpenFile', ref.path);
      }
    }
    const t = traitsOf(obj.format);
    tr.add('OpenFile', 'filesOpened', 1);
    const opening = tr.decide(ref.path);
    if (opening) opening.opened = true;
    if (t.fixedBytes > 0) {
      tr.add('OpenFile', 'footersRead', 1);
      tr.add('OpenFile', 'bytesSimulated', t.fixedBytes);
    }
    opened.push({ ref, file: obj });
  }

  /* ── RowGroupSkip ── */
  const entries: OpenFileEntry[] = [];
  for (const { ref, file } of opened) {
    const t = traitsOf(file.format);
    const kept: { index: number; offset: number }[] = [];
    let offset = 0;
    file.groups.forEach((g, index) => {
      let skip = false;
      if (tr.has('RowGroupSkip') && t.groupStats && g.stats) {
        for (const p of statPreds) {
          const field = fieldByName.get(p.column);
          if (field && statsExclude(g.stats[field.id], p, g.rowCount)) {
            skip = true;
            break;
          }
        }
      }
      if (skip) {
        tr.add('RowGroupSkip', 'groupsSkipped', 1);
        const d = tr.decide(ref.path);
        if (d) { d.groupsSkipped += 1; d.mechanism = 'stats'; }
      } else kept.push({ index, offset });
      offset += g.rowCount;
    });
    entries.push({ ref, file, keptGroups: kept });
  }

  /* ── Scan ── */
  const scanOp = plan.operators.find((o) => o.kind === 'Scan')!;
  const projection = scanOp.params.projection !== '*';
  const pushdown = scanOp.params.pushdown === true;
  const physicalRead = new Set<string>();
  const scanned: RowObj[] = [];
  const deleteRead = new Set<string>();

  for (const e of entries) {
    if (e.keptGroups.length === 0) continue;
    const t = traitsOf(e.file.format);
    const sources: { field: Field; src: ColumnSource }[] = needed.map((f) => ({ field: f, src: locateColumn(e.file, f) }));
    const posDel = new Set<number>();
    const eqSets: { names: string[]; keys: Set<string> }[] = [];
    for (const d of resolved.deletes) {
      if (d.kind === 'position') {
        if (d.target === e.file.path) {
          d.positions.forEach((x) => posDel.add(x));
          deleteRead.add(d.path);
        }
      } else if (eqApplies(d, e.ref)) {
        eqSets.push({ names: eqCols.get(d.path) ?? [], keys: new Set(d.keys.map((k) => tupleKey(k))) });
        deleteRead.add(d.path);
      }
    }
    // Bytes y columnas físicas leídas: columnar + proyección → solo las necesarias; si no, filas completas.
    const readNames = t.columnar && projection ? sources.flatMap((s) => (s.src.kind === 'file' ? [s.src.name] : [])) : e.file.fileSchema.map((f) => f.name);
    const readFields = e.file.fileSchema.filter((f) => readNames.includes(f.name));
    readNames.forEach((n) => physicalRead.add(n));
    const perRow = rowBytes(e.file.format, readFields);
    for (const kg of e.keptGroups) {
      const g = e.file.groups[kg.index];
      tr.add('Scan', 'groupsRead', 1);
      const reading = tr.decide(e.file.path);
      if (reading) reading.groupsRead += 1;
      tr.add('Scan', 'bytesSimulated', g.rowCount * perRow);
      tr.add('Scan', 'rowsExamined', g.rowCount);
      for (let i = 0; i < g.rowCount; i++) {
        if (posDel.has(kg.offset + i)) continue;
        const row: RowObj = {};
        for (const { field, src } of sources) {
          let v: Scalar;
          if (src.kind === 'file') {
            const raw = g.columns[src.name]?.[i];
            const c = coerceValue(raw === undefined ? null : raw, src.type, field.type);
            if (!c.ok) return stop('schema-incompatible', `${e.file.path}: columna «${src.name}», fila ${kg.offset + i + 1}: ${c.reason}`, 'Scan', e.file.path);
            v = c.value;
          } else if (src.kind === 'partition') {
            const c = coerceValue(src.value, 'text', field.type);
            v = c.ok ? c.value : null;
          } else {
            v = field.defaultValue === undefined ? null : field.defaultValue;
          }
          row[field.name] = v;
        }
        if (eqSets.some((s) => s.keys.has(tupleKey(s.names.map((n) => row[n] ?? null))))) continue;
        if (pushdown && !q.filters.every((p) => evalPredicate(p, row[p.column] ?? null))) continue;
        scanned.push(row);
      }
    }
  }
  for (const d of resolved.deletes) {
    if (deleteRead.has(d.path)) {
      tr.add('Scan', 'deleteFilesRead', 1);
      tr.add('Scan', 'bytesSimulated', d.sizeBytes);
    }
  }
  tr.add('Scan', 'columnsRead', physicalRead.size);
  tr.add('Scan', 'rowsAfterPushdown', scanned.length);

  /* ── Filter ── */
  let rows: RowObj[] = scanned;
  if (tr.has('Filter')) {
    tr.add('Filter', 'rowsIn', rows.length);
    rows = rows.filter((r) => q.filters.every((p) => evalPredicate(p, r[p.column] ?? null)));
    tr.add('Filter', 'rowsOut', rows.length);
  }

  /* ── Join ── */
  if (q.join && dim) {
    tr.add('Join', 'rowsIn', rows.length);
    const joined: RowObj[] = [];
    for (const r of rows) {
      const key = r[q.join.on];
      const city = typeof key === 'string' ? dim.get(key) : undefined;
      if (city !== undefined) joined.push({ ...r, ciudad: city });
    }
    rows = joined;
    tr.add('Join', 'rowsOut', rows.length);
  }

  /* ── Aggregate / proyección ── */
  const cols = outputColumns(q);
  interface OutRow {
    row: Record<string, ResultCell>;
    key: readonly Scalar[];
    reasons: { column: string; reason: string }[];
  }
  let out: OutRow[] = [];
  const grouped = q.groupBy.length > 0 || q.aggregates.length > 0;
  if (grouped) {
    tr.add('Aggregate', 'rowsIn', rows.length);
    const groups = new Map<string, { key: Scalar[]; rows: RowObj[] }>();
    for (const r of rows) {
      const key = q.groupBy.map((c) => r[c] ?? null);
      const k = tupleKey(key);
      let g = groups.get(k);
      if (!g) {
        g = { key, rows: [] };
        groups.set(k, g);
      }
      g.rows.push(r);
    }
    if (q.groupBy.length === 0 && groups.size === 0) groups.set('[]', { key: [], rows: [] });
    for (const g of groups.values()) {
      const row: Record<string, ResultCell> = {};
      const reasons: { column: string; reason: string }[] = [];
      q.groupBy.forEach((c, i) => (row[c] = g.key[i]));
      for (const a of q.aggregates) {
        const label = aggregateLabel(a);
        const vals: Scalar[] = a.column === '*' ? g.rows.map(() => 1) : g.rows.map((r) => r[a.column] ?? null);
        const res = aggregateValues(a.fn, vals, a.column === '*');
        row[label] = res.value as Scalar | Ratio;
        if (res.reason) reasons.push({ column: label, reason: res.reason });
      }
      out.push({ row, key: g.key, reasons });
    }
    out.sort((a, b) => compareTuples(a.key, b.key));
    tr.add('Aggregate', 'groupsOut', out.length);
  } else {
    out = rows.map((r) => ({ row: Object.fromEntries(q.select.map((c) => [c, r[c] ?? null])), key: [], reasons: [] }));
  }

  /* ── Sort ── */
  if (tr.has('Sort') && q.orderBy) {
    tr.add('Sort', 'rowsIn', out.length);
    const order = q.orderBy;
    const val = (c: ResultCell): Scalar => (c !== null && typeof c === 'object' ? c.num / c.den : c);
    out = out
      .map((o, i) => ({ o, i }))
      .sort((x, y) => {
        for (const s of order) {
          const a = val(x.o.row[s.column]);
          const b = val(y.o.row[s.column]);
          if (a === null || b === null) {
            if (a === b) continue;
            return (a === null ? 1 : -1) * (s.direction === 'asc' ? 1 : -1);
          }
          const c = compareScalars(a, b);
          if (c !== 0) return s.direction === 'asc' ? c : -c;
        }
        return x.i - y.i;
      })
      .map((x) => x.o);
  }

  tr.add('Result', 'rowsReturned', out.length);
  const nullReasons: { row: number; column: string; reason: string }[] = [];
  out.forEach((o, i) => o.reasons.forEach((r) => nullReasons.push({ row: i, column: r.column, reason: r.reason })));
  const result: QueryResult = {
    status: 'ok',
    columns: cols,
    rows: out.map((o) => o.row as ResultRow),
    nullReasons,
    plan,
    trace: tr.build(),
    snapshotVersion: resolved.snapshotVersion,
  };
  return deepFreeze(result);
}

/* ───────────── Resolución de la fuente ───────────── */

function fileRefOf(f: DataFile): FileRef {
  return { path: f.path, fileVersion: f.fileVersion, addedInVersion: 0, partition: f.partition, rowCount: f.rowCount, sizeBytes: f.sizeBytes, stats: null, statsFileVersion: null };
}

function resolve(plan: Plan, ctx: ExecContext, stop: Stopper): Resolved {
  const q = plan.query;
  const version = q.version ?? 'current';
  if (plan.source === 'table') {
    if (!ctx.reader) return stop('invalid-query', 'el perfil necesita un lector de tablas (TableReader)', 'ResolveTable');
    const look = ctx.reader.snapshotOf(q.table, version);
    if (look.status === 'unavailable') {
      throw new Stop(unavailableResult(plan, look.reason, `${q.table}@${String(version)}: ${UNAVAILABLE_TEXT[look.reason] ?? look.reason}`));
    }
    const s = look.snapshot;
    return { schema: s.schema, partitionSpec: s.partitionSpec, files: s.files, deletes: s.deleteFiles, snapshotVersion: s.versionId, metadataObjects: 1 };
  }
  if (version !== 'current') {
    throw new Stop(unavailableResult(plan, 'versioning-not-supported', `el perfil Lake no conserva historial de versiones: no se puede leer la versión ${String(version)} (ni se devuelve el estado vigente)`));
  }
  const lake = ctx.lake;
  if (!lake) return stop('invalid-query', 'falta la fuente del Lake', 'ResolveTable');
  if (lake.kind === 'listing') {
    const files = listObjects(ctx.store, lake.location).filter(isDataFile).filter((f) => f.role !== 'delete');
    return { schema: lake.schema, partitionSpec: lake.partitionSpec, files: files.map(fileRefOf), deletes: [], snapshotVersion: null, metadataObjects: 0 };
  }
  const entry = findEntry(lake.catalog, lake.tableId);
  if (!entry || entry.schema === null) {
    throw new Stop(unavailableResult(plan, 'no-table-metadata', `la tabla ${lake.tableId} no tiene metadatos suficientes en el catálogo (sin esquema registrado)`));
  }
  const refs: FileRef[] = entry.activeFiles.map((p) => {
    const o = getObject(ctx.store, p);
    if (o && isDataFile(o)) return fileRefOf(o);
    return { path: p, fileVersion: 0, addedInVersion: 0, partition: partitionFromPath(p), rowCount: 0, sizeBytes: 0, stats: null, statsFileVersion: null };
  });
  return { schema: entry.schema, partitionSpec: entry.partitionSpec, files: refs, deletes: [], snapshotVersion: null, metadataObjects: 1 };
}
