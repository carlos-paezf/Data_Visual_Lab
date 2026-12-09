/**
 * Escenarios de los capítulos 6 y 8 (Incremento D): `D6-formats` (formatos de archivo y Parquet ≠ formato de tabla) y `D8-metadata`
 * (catálogo, metadatos de tabla y evolución de esquema por `fieldId`). Todo sale del motor real (B1 + B2) y del oráculo; ninguna cifra
 * se escribe a mano. Nada lanza: un parámetro inválido es `{ status: 'rejected', reason }` (I15).
 */
import type { DataFile, FileFormat, Row, RowChange, Schema } from '../domain/contract';
import { isDataFile } from '../domain/contract';
import { EMPTY_CATALOG, inspectCatalog, registerFromStore, type Catalog } from '../domain/catalog';
import type { OracleSource, SchemaChange as OracleSchemaChange } from '../domain/reference';
import { toJson, type Json, type JsonObject, type StepSpec } from '../domain/run';
import { FACT_SCHEMA, S0_INITIAL_ROWS, S0_MASTER, S1_CHANGES, S2_ROWS, S2_SCHEMA, S2_TABLE } from '../domain/scenario';
import { stepFromTraceEvent, lakeWriteStep } from '../domain/steps';
import { traitsOf } from '../domain/storage/formats';
import { createStore, putObject, type ClockedStore } from '../domain/storage/objectStore';
import { extensionOf } from '../domain/storage/partitioning';
import { evolveSchema, publish, stage } from '../domain/table';
import type { TableWriteRequest } from '../domain/table';
import type { Query } from '../domain/types';
import { catalogEntryJson, fileDetail, lakeObsRich, schemaJson } from './d-common';
import { richLakeEngine, richTableEngine } from './d-common';
import type { DBuilders } from './scenarios-d';
import type { Engine, RunResult, ScenarioOptions, Sink } from './scenarios-run';
import { checkCommon, DEFAULT_SEED, guard, io, Session } from './scenarios-run';
import type { ProfileId } from '../domain/contract';

/** Prefijo que `state/runs.ts` usa para reconocer una lectura intermedia de un trabajo no atómico. */
const INTERMEDIATE = 'lectura intermedia';

const insert = (rows: readonly Row[]): RowChange[] => rows.map((row) => ({ op: 'insert' as const, row }));
const FORMATS: readonly FileFormat[] = ['csv', 'json', 'avro', 'parquet'];

/* ───────────── Consultas ───────────── */

/** Mismo filtro para los cuatro formatos: ventas por ciudad con importe ≥ 100000 (sobre las 24 filas de S2, sin partición). */
const Q_FORMATS: Query = { table: S2_TABLE, select: ['ciudad'], filters: [{ column: 'importe', op: '>=', value: 100000 }], groupBy: ['ciudad'], aggregates: [{ fn: 'sum', column: 'importe' }] };
const Q_SUM_S2: Query = { table: S2_TABLE, select: [], filters: [], groupBy: [], aggregates: [{ fn: 'sum', column: 'importe' }] };
const Q_FACT_IMPORTE: Query = { table: 'fact_ventas', select: [], filters: [], groupBy: [], aggregates: [{ fn: 'sum', column: 'importe' }] };
const Q_FACT_MONTO: Query = { table: 'fact_ventas', select: [], filters: [], groupBy: [], aggregates: [{ fn: 'sum', column: 'monto' }] };

/* ───────────── Variantes ───────────── */

const D6_VARIANTS: Readonly<Record<string, readonly ProfileId[]>> = { 'mismo-contenido': ['lake'], 'parquet-no-tabla': ['lake', 'lakehouse'] };
const D8_VARIANTS: Readonly<Record<string, readonly ProfileId[]>> = { 'catalogo-tabla': ['lakehouse'], 'evolucion-fieldid': ['lakehouse', 'lake'] };

function pickVariant(opts: ScenarioOptions, table: Readonly<Record<string, readonly ProfileId[]>>): { id: string } | string {
  const id = opts.variantId ?? Object.keys(table)[0];
  if (!Object.hasOwn(table, id)) return `variante desconocida «${String(id)}»`;
  if (!table[id].includes(opts.profile)) return `la variante «${id}» corresponde a los perfiles ${table[id].join(' o ')}, no a ${String(opts.profile)}`;
  return { id };
}

const codeJson = (o: unknown): { language: 'json'; text: string } => ({ language: 'json', text: JSON.stringify(o, null, 2) });

function inspectStep(f: DataFile, schema: Schema, why: string): StepSpec {
  const t = traitsOf(f.format);
  const traits = [t.columnar ? 'por columnas' : 'por filas', t.typed ? 'con tipos' : 'sin tipos (todo texto)', t.fieldIds ? 'con identificador de campo' : 'sin identificador de campo (se lee por nombre)', t.groupStats ? 'con estadísticas por grupo en el pie' : 'sin estadísticas por grupo'].join(', ');
  return {
    kind: 'inspect', location: 'storage', component: 'file-reader',
    input: { path: f.path, format: f.format }, 
    output: { path: f.path, format: f.format, footerBytes: t.fixedBytes, groups: f.groups.length, rows: f.rowCount, sizeBytes: f.sizeBytes, columnar: t.columnar, typed: t.typed, fieldIds: t.fieldIds, groupStats: t.groupStats },
    metadataUsed: [], metrics: { footerBytes: t.fixedBytes, groups: f.groups.length, sizeBytes: f.sizeBytes },
    codeRef: codeJson({ path: f.path, ...fileDetail(f, schema) }),
    explanation: `Se lee lo que el archivo dice de sí mismo: ${traits}. ${why}`,
    limitation: 'No hay codificación binaria ni compresión real: tamaños y bytes son SIMULADOS con los anchos declarados de la especificación (D.3).',
  };
}

/* ───────────── D6 · formatos ───────────── */

/** Motor del Lake con una carpeta por formato; la consulta lista la carpeta activa y usa su formato como pista. */
function formatsEngine(): { eng: Engine; state: { store: ClockedStore; folder: string; fmt: FileFormat } } {
  const state = { store: createStore() as ClockedStore, folder: 'lake/formats/', fmt: 'parquet' as FileFormat };
  const eng: Engine = {
    profile: 'lake',
    get format() { return state.fmt; },
    ctx: () => ({ profile: 'lake', store: state.store, lake: { kind: 'listing', location: state.folder, schema: S2_SCHEMA, partitionSpec: [] } }),
    observe: () => {
      const first = [...state.store.objects.values()].find(isDataFile);
      return lakeObsRich(state.store, 'lake/formats/', S2_SCHEMA, first ? io.read(first, S2_SCHEMA) : [], state.store.clock);
    },
    write: () => ({ ok: false, reason: 'D6 carga sus archivos directamente' }),
  };
  return { eng, state };
}

function buildD6Same(opts: ScenarioOptions): RunResult {
  const { eng, state } = formatsEngine();
  const seed = opts.seed ?? DEFAULT_SEED;
  const s = new Session({ scenarioId: 'D6-formats', profile: 'lake', seed, params: { variantId: 'mismo-contenido' }, keyframeEvery: opts.keyframeEvery }, eng);
  const oracle: OracleSource = { kind: 'history', history: { schema: S2_SCHEMA, initial: S2_ROWS, entries: [] } };
  const files = FORMATS.map((format, i) => io.build({ path: `lake/formats/${format}/ventas.${extensionOf(format)}`, format, schema: S2_SCHEMA, rows: S2_ROWS, partitionSpec: [], rowsPerGroup: 6, fileVersion: 1, writtenAt: i + 1 }));
  files.forEach((f, i) => {
    const r = putObject(state.store, f);
    if (!r.ok) throw new Error(r.reason);
    state.store = r.store;
    s.emit({
      ...lakeWriteStep({ put: true, rewrite: false, path: f.path, rows: f.rowCount, bytes: f.sizeBytes, done: i + 1, total: files.length, codeText: JSON.stringify({ path: f.path, format: f.format, rows: f.rowCount, groups: f.groups.length, sizeBytesSimulated: f.sizeBytes }, null, 2) }),
      explanation: `Se pone el archivo ${f.format.toUpperCase()} con las mismas ${f.rowCount} filas (${f.groups.length} grupo${f.groups.length === 1 ? '' : 's'}). El tamaño simulado depende de cómo el formato codifica filas, tipos y pie.`,
    }, {}, true);
  });
  files.forEach((f) => s.emit(inspectStep(f, S2_SCHEMA, 'Lo que declara el archivo decide qué puede hacer el lector sin leer los datos.'), {}, false));
  for (const f of files) {
    state.folder = `lake/formats/${f.format}/`;
    state.fmt = f.format;
    s.query(Q_FORMATS, `consulta · ${f.format}`, oracle);
  }
  return { status: 'ok', run: s.b.build() };
}

function buildD6NoTable(opts: ScenarioOptions): RunResult {
  const first = S2_ROWS.slice(0, 8);
  const change = S2_ROWS.slice(8);
  const oracle: OracleSource = { kind: 'history', history: { schema: S2_SCHEMA, initial: first, entries: [{ kind: 'data', changes: insert(change) }] } };
  const profile = opts.profile;
  const seed = opts.seed ?? DEFAULT_SEED;
  const init = { tableId: S2_TABLE, folder: 'lake/ventas_lectura', schema: S2_SCHEMA, rowsPerFile: 8, rowsPerGroup: 4 };
  const lakehouse = profile === 'lakehouse';
  const eng = lakehouse ? richTableEngine('lakehouse', init) : richLakeEngine(init);
  if (typeof eng === 'string') return { status: 'rejected', reason: eng };
  const s = new Session({ scenarioId: 'D6-formats', profile, seed, params: { variantId: opts.variantId ?? '' }, keyframeEvery: opts.keyframeEvery }, eng);
  const noSink = (version: number): Sink => ({
    step: (spec, withObs) => s.emit(spec, {}, withObs),
    midJob: ({ done, total }) => { s.query(Q_SUM_S2, `${INTERMEDIATE} ${done}/${total} de E1`, oracle, { oracleVersion: version }); },
  });
  const w1 = eng.write(insert(first), { kind: 'append', mode: 'cow', label: 'V1 carga inicial' }, noSink(1));
  if (!w1.ok) return { status: 'rejected', reason: `la carga inicial falló: ${w1.reason}` };
  s.query(Q_SUM_S2, 'V1 · total', oracle, { oracleVersion: 1 });
  if (!lakehouse) {
    const w2 = eng.write(insert(change), { kind: 'append', mode: 'cow', label: 'E1' }, noSink(2));
    if (!w2.ok) return { status: 'rejected', reason: `E1 falló: ${w2.reason}` };
  } else {
    // El mismo cambio, publicado por el formato de tabla: los archivos candidatos se ven al listar pero NO están en ninguna versión.
    const req: TableWriteRequest = { tableId: S2_TABLE, writerId: 'etl', baseVersion: 1, kind: 'append', mode: 'cow', changes: insert(change), policy: 'abort' };
    const code = codeJson(req);
    const withCode = (ev: Parameters<typeof stepFromTraceEvent>[0]): StepSpec => stepFromTraceEvent(ev, { input: { write: 'E1', operation: ev.operation } as JsonObject, codeRef: code });
    const st = eng.tableState?.();
    if (!st) return { status: 'rejected', reason: 'el motor no expone su estado' };
    const staged = stage(st, req, io);
    eng.patch?.(() => staged.state);
    staged.trace.forEach((ev, i) => s.emit(withCode(ev), {}, i === 0));
    s.query(Q_SUM_S2, 'lector durante la escritura · total', oracle, { oracleVersion: 1 });
    const pub = publish(staged.state, staged.handle);
    eng.patch?.(() => pub.state);
    if (pub.outcome.status !== 'committed') return { status: 'rejected', reason: pub.outcome.detail };
    pub.trace.forEach((ev) => s.emit(withCode(ev), {}, ev.operation === 'cas-current'));
  }
  s.query(Q_SUM_S2, 'E1 · total (V2)', oracle, { oracleVersion: 2 });
  return { status: 'ok', run: s.b.build() };
}

export function buildD6Formats(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const bad = checkCommon(opts);
    if (bad) return { status: 'rejected', reason: bad };
    const v = pickVariant(opts, D6_VARIANTS);
    if (typeof v === 'string') return { status: 'rejected', reason: v };
    return v.id === 'mismo-contenido' ? buildD6Same(opts) : buildD6NoTable({ ...opts, variantId: v.id });
  });
}

/* ───────────── D8 · catálogo, metadatos y evolución de esquema ───────────── */

const findingsJson = (catalog: Catalog, state: import('../domain/table').TableState): Json => {
  const cur = state.meta.versions.find((v) => v.id === state.meta.current);
  return toJson(inspectCatalog({ catalog, tableId: state.meta.tableId, store: state.store, currentVersion: state.meta.current, snapshotPaths: cur ? cur.manifest.map((f) => f.path) : [] }).map((f) => ({ kind: f.kind, detail: f.detail, paths: f.paths })));
};

function buildD8Catalog(opts: ScenarioOptions): RunResult {
  let catalog: Catalog = EMPTY_CATALOG;
  const eng = richTableEngine('lakehouse', { tableId: 'fact_ventas', schema: FACT_SCHEMA, rowsPerFile: 2, rowsPerGroup: 2 }, (state) => ({ catalog: catalogEntryJson(catalog.entries[0]), catalogFindings: findingsJson(catalog, state) }));
  if (typeof eng === 'string') return { status: 'rejected', reason: eng };
  const s = new Session({ scenarioId: 'D8-metadata', profile: 'lakehouse', seed: opts.seed ?? DEFAULT_SEED, params: { variantId: 'catalogo-tabla' }, keyframeEvery: opts.keyframeEvery }, eng);
  const oracle: OracleSource = { kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries: [{ kind: 'data', changes: S1_CHANGES[0] }] }, dimensions: S0_MASTER };
  const sink: Sink = { step: (spec, withObs) => s.emit(spec, {}, withObs), midJob: () => undefined };
  const state = (): import('../domain/table').TableState => eng.tableState!();
  const register = (why: string): void => {
    const st = state();
    catalog = registerFromStore(catalog, st.store, { tableId: 'fact_ventas', location: 'fact_ventas/', schema: FACT_SCHEMA, tableFormat: 'educativo', registeredVersion: st.meta.current, versions: st.meta.versions.map((v) => v.id), owner: 'Data Owner · Ventas', steward: 'Data Steward · Comercial' }, st.clock);
    const entry = catalog.entries[0];
    s.emit({
      kind: 'catalog', location: 'catalog', component: 'technical-catalog', input: { operation: 'registrar', table: 'fact_ventas', version: st.meta.current },
      output: { operation: 'registrar', registeredVersion: entry.registeredVersion, files: entry.activeFiles.length, partitions: entry.registeredPartitions.length },
      metadataUsed: ['manifest', 'schema'], metrics: { filesRegistered: entry.activeFiles.length, registeredVersion: entry.registeredVersion },
      codeRef: codeJson(catalogEntryJson(entry)),
      explanation: `${why} El catálogo guarda ubicación, esquema, archivos activos, versión conocida, propietario y responsable (steward).`,
      limitation: 'Es un catálogo TÉCNICO: no decide políticas, calidad ni acceso; esa es la gobernanza, que es más que el catálogo.',
    }, {}, true);
  };
  const inspect = (why: string): void => {
    const st = state();
    const cur = st.meta.versions.find((v) => v.id === st.meta.current);
    const findings = inspectCatalog({ catalog, tableId: 'fact_ventas', store: st.store, currentVersion: st.meta.current, snapshotPaths: cur ? cur.manifest.map((f) => f.path) : [] });
    s.emit({
      kind: 'inspect', location: 'catalog', component: 'technical-catalog', input: { operation: 'inspeccionar', table: 'fact_ventas', currentVersion: st.meta.current },
      output: { findings: toJson(findings.map((f) => ({ kind: f.kind, detail: f.detail, paths: f.paths }))), catalogVersion: catalog.entries[0]?.registeredVersion ?? null, currentVersion: st.meta.current },
      metadataUsed: ['catalog', 'manifest'], metrics: { findings: findings.length, stale: findings.filter((f) => f.kind === 'stale-catalog').length },
      codeRef: codeJson(findings), explanation: why,
      limitation: 'La inspección compara el catálogo con el almacén y el snapshot vigente; no valida calidad ni permisos.',
    }, {}, true);
  };
  const w1 = eng.write(insert(S0_INITIAL_ROWS), { kind: 'append', mode: 'cow', label: 'V1 carga inicial' }, sink);
  if (!w1.ok) return { status: 'rejected', reason: w1.reason };
  inspect('Antes de registrar, el motor de tabla ya lee la tabla, pero el catálogo todavía no la conoce.');
  register('Se registra la tabla en la versión vigente.');
  inspect('Inspección tras registrar: el catálogo y el almacén coinciden.');
  s.query(Q_FACT_IMPORTE, 'V1 · total', oracle, { oracleVersion: 1 });
  const w2 = eng.write(S1_CHANGES[0], { kind: 'append', mode: 'cow', label: 'E1' }, sink);
  if (!w2.ok) return { status: 'rejected', reason: w2.reason };
  inspect('Se publicó una versión nueva y nadie actualizó el catálogo: el catálogo conoce una versión anterior.');
  s.query(Q_FACT_IMPORTE, 'E1 · total (V2)', oracle, { oracleVersion: 2 });
  register('Se vuelve a registrar la tabla con la versión vigente.');
  inspect('Inspección tras actualizar: el catálogo vuelve a coincidir con la versión vigente.');
  return { status: 'ok', run: s.b.build() };
}

const RENAME: OracleSchemaChange = { op: 'rename', id: 3, name: 'monto' };
const oracleRename = (): OracleSource => ({ kind: 'history', history: { schema: FACT_SCHEMA, initial: S0_INITIAL_ROWS, entries: [{ kind: 'schema', change: RENAME }] }, dimensions: S0_MASTER });

function buildD8RenameFieldId(opts: ScenarioOptions): RunResult {
  const eng = richTableEngine('lakehouse', { tableId: 'fact_ventas', schema: FACT_SCHEMA, rowsPerFile: 2, rowsPerGroup: 2 });
  if (typeof eng === 'string') return { status: 'rejected', reason: eng };
  const s = new Session({ scenarioId: 'D8-metadata', profile: 'lakehouse', seed: opts.seed ?? DEFAULT_SEED, params: { variantId: 'evolucion-fieldid' }, keyframeEvery: opts.keyframeEvery }, eng);
  const oracle = oracleRename();
  const w1 = eng.write(insert(S0_INITIAL_ROWS), { kind: 'append', mode: 'cow', label: 'V1 carga inicial' }, { step: (spec, withObs) => s.emit(spec, {}, withObs), midJob: () => undefined });
  if (!w1.ok) return { status: 'rejected', reason: w1.reason };
  s.query(Q_FACT_IMPORTE, 'V1 · total por «importe»', oracle, { oracleVersion: 1 });
  const st = eng.tableState!();
  const r = evolveSchema(st, io, { writerId: 'etl', baseVersion: st.meta.current ?? 0, change: { op: 'rename', fieldId: 3, to: 'monto' } });
  eng.patch?.(() => r.state);
  if (r.outcome.status !== 'committed') return { status: 'rejected', reason: r.outcome.detail };
  const code = codeJson({ op: 'rename', fieldId: 3, to: 'monto', baseVersion: st.meta.current });
  const specs = r.trace.map((ev) => stepFromTraceEvent(ev, {
    input: { operation: ev.operation, change: 'renombrar el campo 3' } as JsonObject, codeRef: code,
    ...(ev.operation === 'build-candidate-version' ? { kind: 'schema-change' as const } : {}),
  }));
  const rewritten = specs.reduce((a, sp) => a + (sp.kind === 'write-files' ? Number(sp.metrics?.['filesWritten'] ?? 0) : 0), 0);
  specs.forEach((sp, i) => s.emit(sp.kind === 'schema-change' ? { ...sp, metrics: { ...sp.metrics, filesRewritten: rewritten }, output: { ...sp.output, operation: 'renombrar', fieldId: 3, to: 'monto', filesRewritten: rewritten } } : sp, {}, r.trace[i].operation === 'cas-current'));
  s.query(Q_FACT_MONTO, 'V2 · total por «monto»', oracle, { oracleVersion: 2 });
  return { status: 'ok', run: s.b.build() };
}

function buildD8RenameByName(opts: ScenarioOptions): RunResult {
  const state = { store: createStore() as ClockedStore, read: FACT_SCHEMA as Schema };
  const eng: Engine = {
    profile: 'lake', format: 'csv',
    ctx: () => ({ profile: 'lake', store: state.store, lake: { kind: 'listing', location: 'lake/fact_ventas/', schema: state.read, partitionSpec: [] } }),
    observe: () => {
      const files = [...state.store.objects.values()].filter(isDataFile);
      return lakeObsRich(state.store, 'lake/fact_ventas/', state.read, files.flatMap((f) => io.read(f, state.read)), state.store.clock, { schemas: [schemaJson(state.read)], currentSchemaId: state.read.id, consumerSchema: true });
    },
    write: () => ({ ok: false, reason: 'D8 carga sus archivos directamente' }),
  };
  const s = new Session({ scenarioId: 'D8-metadata', profile: 'lake', seed: opts.seed ?? DEFAULT_SEED, params: { variantId: 'evolucion-fieldid' }, keyframeEvery: opts.keyframeEvery }, eng);
  const oracle = oracleRename();
  const files = [S0_INITIAL_ROWS.slice(0, 2), S0_INITIAL_ROWS.slice(2)].map((rows, i) => io.build({ path: `lake/fact_ventas/part-0000${i + 1}.csv`, format: 'csv', schema: FACT_SCHEMA, rows, partitionSpec: [], rowsPerGroup: 2, fileVersion: 1, writtenAt: i + 1 }));
  files.forEach((f, i) => {
    const r = putObject(state.store, f);
    if (r.ok) state.store = r.store;
    s.emit(lakeWriteStep({ put: true, rewrite: false, path: f.path, rows: f.rowCount, bytes: f.sizeBytes, done: i + 1, total: files.length, codeText: JSON.stringify({ path: f.path, format: 'csv', columnas: f.fileSchema.map((c) => c.name) }, null, 2) }), {}, true);
  });
  s.query(Q_FACT_IMPORTE, 'V1 · total por «importe»', oracle, { oracleVersion: 1 });
  const renamed: Schema = { ...FACT_SCHEMA, fields: FACT_SCHEMA.fields.map((f) => (f.id === 3 ? { ...f, name: 'monto' } : f)) };
  state.read = renamed;
  s.emit({
    kind: 'schema-change', location: 'metadata', component: 'read-schema', input: { operation: 'renombrar en el esquema de lectura', fieldId: 3, to: 'monto' },
    output: { operation: 'renombrar', fieldId: 3, to: 'monto', filesRewritten: 0, filesColumns: files[0].fileSchema.map((c) => c.name) },
    metadataUsed: [], metrics: { filesRewritten: 0 }, codeRef: codeJson({ readSchema: schemaJson(renamed), fileColumns: files[0].fileSchema }),
    explanation: 'El consumidor cambia el nombre de la columna en SU esquema de lectura. Los archivos CSV no tienen identificador de campo: solo conservan el nombre antiguo en su encabezado.',
    limitation: 'Sin metadatos de tabla no hay `fieldId` que enlace el nombre nuevo con la columna antigua del archivo.',
  }, {}, true);
  s.query(Q_FACT_MONTO, 'V2 · total por «monto»', oracle, { oracleVersion: 2 });
  return { status: 'ok', run: s.b.build() };
}

export function buildD8Metadata(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const bad = checkCommon(opts);
    if (bad) return { status: 'rejected', reason: bad };
    const v = pickVariant(opts, D8_VARIANTS);
    if (typeof v === 'string') return { status: 'rejected', reason: v };
    return v.id === 'catalogo-tabla' ? buildD8Catalog(opts) : opts.profile === 'lake' ? buildD8RenameByName(opts) : buildD8RenameFieldId(opts);
  });
}

export const D_BUILDERS_B: DBuilders = { 'D6-formats': buildD6Formats, 'D8-metadata': buildD8Metadata };
