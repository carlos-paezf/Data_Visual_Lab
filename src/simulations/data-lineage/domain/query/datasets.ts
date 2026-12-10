/**
 * Acceso a las tablas y versiones de una ejecución, con las claves de negocio de cada dataset. Sin efectos: solo lectura.
 * Si la ejecución está congelada el índice se guarda por identidad (`WeakMap`), como el de grafo.
 */
import { DATASET_KIND_OF, SINGLE_ROW_KEY } from '../contract';
import type { DatasetId, Scalar } from '../contract';
import { formatVersionKey, rowKeyText } from '../ids';
import { isCacheable } from '../graph/adjacency';
import type { DatasetVersion, PipelineRun, RunRecord } from '../types';

/** Columna que hace de clave de negocio en cada dataset (las comparaciones del impacto efectivo van por clave, no por ordinal). */
export const KEY_COLUMNS: Readonly<Partial<Record<DatasetId, string>>> = Object.freeze({
  'crm.clientes': 'cliente',
  'raw.clientes': 'cliente',
  'dedup.clientes': 'cliente',
  'ventas.transacciones': 'txn',
  'raw.transacciones': 'txn',
  'val.transacciones': 'txn',
  'dedup.transacciones': 'txn',
  'silver.ventas': 'txn',
  'gold.ventas_ciudad': 'ciudad',
  'ind.ventas_por_ciudad': 'ciudad',
});

/** Medidas numéricas candidatas, por orden de preferencia (la primera presente en el esquema). */
export const MEASURE_COLUMNS: readonly string[] = Object.freeze(['importe_cop', 'total_cop']);

export type Table = readonly (readonly Scalar[])[];

export interface RunLookup {
  readonly versionByKey: ReadonlyMap<string, DatasetVersion>;
  readonly latest: ReadonlyMap<DatasetId, DatasetVersion>;
  readonly versionsOf: ReadonlyMap<DatasetId, readonly DatasetVersion[]>;
  readonly runById: ReadonlyMap<string, RunRecord>;
}

function build(run: PipelineRun): RunLookup {
  const versionByKey = new Map<string, DatasetVersion>();
  const latest = new Map<DatasetId, DatasetVersion>();
  const versionsOf = new Map<DatasetId, DatasetVersion[]>();
  for (const v of run.versions) {
    let key: string;
    try {
      key = formatVersionKey(v);
    } catch {
      continue;
    }
    versionByKey.set(key, v);
    const cur = latest.get(v.dataset);
    if (!cur || v.version > cur.version) latest.set(v.dataset, v);
    const list = versionsOf.get(v.dataset);
    if (list) list.push(v);
    else versionsOf.set(v.dataset, [v]);
  }
  for (const list of versionsOf.values()) list.sort((a, b) => a.version - b.version);
  const runById = new Map<string, RunRecord>();
  for (const r of run.runs) if (!runById.has(r.runId)) runById.set(r.runId, r);
  return { versionByKey, latest, versionsOf, runById };
}

const cache = new WeakMap<PipelineRun, RunLookup>();
export function lookupOf(run: PipelineRun): RunLookup {
  if (!isCacheable(run)) return build(run);
  let l = cache.get(run);
  if (!l) {
    l = build(run);
    cache.set(run, l);
  }
  return l;
}

export function versionOf(run: PipelineRun, dataset: DatasetId, version: number): DatasetVersion | undefined {
  return lookupOf(run).versionByKey.get(`${dataset}@${version}`);
}
export function tableOf(run: PipelineRun, dataset: DatasetId, version: number): Table | null {
  return run.tables[`${dataset}@${version}`] ?? null;
}

/** Claves de negocio de las filas de una versión (`'*'` si el dataset tiene una sola fila sin clave). */
export function rowKeys(run: PipelineRun, v: DatasetVersion): string[] {
  const rows = tableOf(run, v.dataset, v.version) ?? [];
  const kc = KEY_COLUMNS[v.dataset];
  const idx = kc === undefined ? -1 : v.schema.indexOf(kc);
  if (idx >= 0) return rows.map((r) => rowKeyText(r[idx]));
  return rows.length === 1 ? [SINGLE_ROW_KEY] : rows.map((_, i) => String(i + 1));
}

const keysMemo = new WeakMap<PipelineRun, Map<string, readonly string[]>>();
const identitiesMemo = new WeakMap<PipelineRun, Map<string, readonly string[]>>();
function memoFor(store: WeakMap<PipelineRun, Map<string, readonly string[]>>, run: PipelineRun, v: DatasetVersion, make: () => readonly string[]): readonly string[] {
  if (!isCacheable(run)) return make();
  let m = store.get(run);
  if (!m) {
    m = new Map();
    store.set(run, m);
  }
  const k = `${v.dataset}@${v.version}`;
  let r = m.get(k);
  if (!r) {
    r = make();
    m.set(k, r);
  }
  return r;
}
/** `rowKeys` memoizada por (ejecución, versión) cuando la ejecución es inmutable: O(1) tras la primera llamada. Solo lectura. */
export function versionKeys(run: PipelineRun, v: DatasetVersion): readonly string[] {
  return memoFor(keysMemo, run, v, () => rowKeys(run, v));
}
/** `rowIdentities(rowKeys(...))` memoizada por (ejecución, versión). Solo lectura. */
export function versionIdentities(run: PipelineRun, v: DatasetVersion): readonly string[] {
  return memoFor(identitiesMemo, run, v, () => rowIdentities(versionKeys(run, v)));
}

/** Clave de fila con ocurrencia explícita (`T001#2`): identifica de forma única una fila aunque la clave se repita. */
export function rowIdentities(keys: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return keys.map((k) => {
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return `${k}#${n}`;
  });
}

export function measureColumnOf(schema: readonly string[]): string | null {
  for (const c of MEASURE_COLUMNS) if (schema.includes(c)) return c;
  return null;
}

export const isSourceKind = (d: DatasetId): boolean => DATASET_KIND_OF[d] === 'source';
