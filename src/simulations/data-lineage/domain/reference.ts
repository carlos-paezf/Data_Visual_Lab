/**
 * Oráculo INDEPENDIENTE de Data Lineage (I10, línea B3). Recalcula de forma directa y sencilla, desde los datos de origen
 * y la configuración, lo mismo que el motor: agregados por ciudad y total, contribuyentes con su multiplicidad,
 * disposición de cada fila, el efecto de cada `Change` y el impacto efectivo como diferencia de celdas.
 *
 * Independencia (la vigila tests/dl-imports.test.ts): solo `import type` de `./contract` y `./types`; nada del motor,
 * del grafo ni de las consultas, nada de `shared`, sin reloj ni azar. El algoritmo es deliberadamente distinto del
 * motor: un recorrido directo fila por fila con mapas y sin estructuras de procedencia comprimidas (CSR).
 *
 * Supuestos declarados (a confirmar con B1 en la integración):
 *  - `duplicate-row` AÑADE la copia al final de la fuente (un reenvío llega después; con `keep-first` sobrevive el original).
 *  - `drop-source` deja la fuente con esquema vacío; el oráculo informa fallo en la ingesta (`source-unavailable`).
 *  - El nombre de las columnas que el pipeline necesita está fijo: `txn`, `cliente`, `importe_cop` (Ventas) y
 *    `cliente`, `ciudad` (CRM). La columna de la regla es `RuleSpec.column`.
 *  - Sin grupos (ninguna fila contribuye), `ind.total_ventas` es «ausente», nunca 0 (I14).
 * Ningún mensaje contiene valores de celda: solo nombres de columna, ordinales y enumeraciones (I13).
 */
import type { Change, DedupePolicy, PipelineConfig, RowSel, RuleSpec, Scalar, SourceId, SourceRow, SourceSet, SourceVersion } from './contract';
import type { CellRef, CellState, PipelineRun, VersionRef } from './types';

/* ------------------------------------------------------------------------------------------------------------------ */
/* Tipos                                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface OracleOptions {
  readonly dedupePolicy: DedupePolicy;
  readonly dimensionDedupe: boolean;
}

export type OracleDisposition = 'passed' | 'rejected' | 'duplicate' | 'orphan';
export type OracleStage = 'ingest' | 'validate' | 'dedupe' | 'join' | 'aggregate';

export interface OracleContributor {
  readonly txn: string;
  /** Aparición (1-based) de la clave `txn` en Ventas: «T001#2» es el reenvío. */
  readonly occurrence: number;
  readonly ordinal: number;
  /** Importe de UNA fila de Silver de esta fuente. */
  readonly amount: number;
  /** Filas de Silver de esa fuente dentro de la celda (> 1 solo por fan-out declarado del join, I2). */
  readonly multiplicity: number;
  /** `amount × multiplicity`: lo que aporta a la celda. */
  readonly contribution: number;
}

export interface OracleCity {
  readonly city: string;
  readonly total: number;
  /** Filas de Silver del grupo (n_ventas). */
  readonly count: number;
  readonly contributors: readonly OracleContributor[];
}

export interface OracleRowFate {
  readonly txn: string;
  readonly occurrence: number;
  readonly ordinal: number;
  readonly disposition: OracleDisposition;
  /** Solo `duplicate`: ordinal del superviviente. */
  readonly ofOrdinal?: number;
  /** Solo `duplicate`: `false` si el contenido difiere (duplicado contradictorio). */
  readonly exact?: boolean;
  /** Solo `passed`: filas de Silver que produce (1 salvo fan-out). */
  readonly silverRows?: number;
}

export interface OracleCounts {
  readonly rowsIn: number;
  readonly passed: number;
  readonly rejected: number;
  readonly duplicates: number;
  readonly orphans: number;
  readonly conflictingDuplicates: number;
  /** Filas de Silver adicionales por multiplicidad declarada del join. */
  readonly fanOutExtra: number;
  readonly silverRows: number;
}

export type OracleSummary =
  | {
      readonly status: 'ok';
      readonly cities: readonly OracleCity[];
      /** `null` cuando ninguna fila contribuye (ausente, no 0). */
      readonly total: number | null;
      readonly totalContributors: readonly OracleContributor[];
      readonly fates: readonly OracleRowFate[];
      /** `${txn}#${occurrence}` → disposición. */
      readonly dispositions: Readonly<Record<string, OracleDisposition>>;
      readonly counts: OracleCounts;
    }
  | { readonly status: 'failed'; readonly failedAt: OracleStage; readonly reason: 'column-not-found' | 'source-unavailable'; readonly column: string | null }
  | { readonly status: 'not-evaluable'; readonly reason: string };

export interface OracleDiff {
  /** Celdas presentes antes y después con valor distinto. Clave `dataset|rowKey|columna`. */
  readonly changed: readonly string[];
  /** Presentes antes y ausentes después (p. ej. Medellín en E2). */
  readonly removed: readonly string[];
  /** Ausentes antes y presentes después. */
  readonly added: readonly string[];
}

export type OracleImpact =
  | { readonly status: 'ok'; readonly diff: OracleDiff; readonly consumers: readonly string[] }
  /** El cambio no se puede aplicar (selector o columna inexistentes). */
  | { readonly status: 'invalid'; readonly reason: string }
  /** La reejecución falla (E5, fuente retirada): las salidas conservan su versión anterior, marcadas desactualizadas. */
  | { readonly status: 'failed'; readonly failedAt: OracleStage; readonly reason: string }
  | { readonly status: 'not-evaluable'; readonly reason: string };

export type Verdict =
  | { readonly kind: 'equivalent' }
  | { readonly kind: 'divergent'; readonly reason: string; readonly keys: readonly string[] }
  | { readonly kind: 'not-evaluable'; readonly reason: string };

export const ORACLE_GOLD = 'gold.ventas_ciudad';
export const ORACLE_TOTAL = 'ind.total_ventas';
export const ORACLE_BY_CITY = 'ind.ventas_por_ciudad';

/* ------------------------------------------------------------------------------------------------------------------ */
/* Utilidades locales (el oráculo no usa nada fuera de este archivo)                                                   */
/* ------------------------------------------------------------------------------------------------------------------ */

const KEY_VENTAS = 'txn';
const FK_VENTAS = 'cliente';
const AMOUNT = 'importe_cop';
const KEY_CRM = 'cliente';
const CITY = 'ciudad';

const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const textOf = (v: Scalar | undefined): string => (v === null || v === undefined ? '' : String(v));

function sameContent(a: SourceRow, b: SourceRow, schema: readonly string[]): boolean {
  for (const c of schema) if ((a[c] ?? null) !== (b[c] ?? null)) return false;
  return true;
}

function isUsableSource(v: SourceVersion | undefined): v is SourceVersion {
  return v !== undefined && v.schema.length > 0;
}

export function cellKey(dataset: string, rowKey: string, column: string): string {
  return `${dataset}|${rowKey}|${column}`;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Cambios                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

function keyColumnOf(source: SourceId): string {
  return source === 'ventas' ? KEY_VENTAS : KEY_CRM;
}

/** Índice (0-based) de la fila elegida por `sel` en `rows`, o -1. Misma convención que `resolveRowSel` (ocurrencia 1-based). */
function findRow(rows: readonly SourceRow[], keyColumn: string, sel: RowSel): number {
  const occurrence = sel.occurrence ?? 1;
  if (typeof sel.key !== 'string' || sel.key.length === 0 || !Number.isSafeInteger(occurrence) || occurrence < 1) return -1;
  let seen = 0;
  for (let i = 0; i < rows.length; i++) {
    if (textOf(rows[i][keyColumn]) === sel.key && ++seen === occurrence) return i;
  }
  return -1;
}

export type ApplyResult = { readonly ok: true; readonly sources: SourceSet } | { readonly ok: false; readonly reason: string };

const withSource = (s: SourceSet, id: SourceId, v: SourceVersion): SourceSet => (id === 'ventas' ? { ...s, ventas: v } : { ...s, clientes: v });
const sourceOf = (s: SourceSet, id: SourceId): SourceVersion => (id === 'ventas' ? s.ventas : s.clientes);

/** Aplica un cambio de DATOS a las fuentes con validación y motivo. Un `set-rule` no toca las fuentes (véase `oracleApplyRule`). */
export function oracleApplyChecked(sources: SourceSet, change: Change): ApplyResult {
  switch (change.kind) {
    case 'set-rule':
      return { ok: true, sources };
    case 'drop-source': {
      const v = sourceOf(sources, change.source);
      return { ok: true, sources: withSource(sources, change.source, { ...v, schema: [], rows: [] }) };
    }
    case 'rename-column': {
      const v = sourceOf(sources, change.source);
      if (!v.schema.includes(change.from)) return { ok: false, reason: `la columna ${change.from} no existe en ${change.source}` };
      if (change.from !== change.to && v.schema.includes(change.to)) return { ok: false, reason: `la columna ${change.to} ya existe en ${change.source}` };
      const rows = v.rows.map((r) => {
        const o: Record<string, Scalar> = {};
        for (const c of v.schema) o[c === change.from ? change.to : c] = r[c] ?? null;
        return o;
      });
      return { ok: true, sources: withSource(sources, change.source, { ...v, schema: v.schema.map((c) => (c === change.from ? change.to : c)), rows }) };
    }
    case 'set-cell': {
      const v = sourceOf(sources, change.source);
      if (!v.schema.includes(change.column)) return { ok: false, reason: `la columna ${change.column} no existe en ${change.source}` };
      const i = findRow(v.rows, keyColumnOf(change.source), change.row);
      if (i < 0) return { ok: false, reason: `la fila ${change.row.key}#${change.row.occurrence ?? 1} no existe en ${change.source}` };
      const rows = v.rows.map((r, j) => (j === i ? { ...r, [change.column]: change.value } : r));
      return { ok: true, sources: withSource(sources, change.source, { ...v, rows }) };
    }
    case 'delete-row': {
      const v = sourceOf(sources, change.source);
      const i = findRow(v.rows, keyColumnOf(change.source), change.row);
      if (i < 0) return { ok: false, reason: `la fila ${change.row.key}#${change.row.occurrence ?? 1} no existe en ${change.source}` };
      return { ok: true, sources: withSource(sources, change.source, { ...v, rows: v.rows.filter((_, j) => j !== i) }) };
    }
    case 'duplicate-row': {
      const v = sourceOf(sources, change.source);
      const i = findRow(v.rows, keyColumnOf(change.source), change.row);
      if (i < 0) return { ok: false, reason: `la fila ${change.row.key}#${change.row.occurrence ?? 1} no existe en ${change.source}` };
      const override = change.override ?? {};
      for (const c of Object.keys(override)) if (!v.schema.includes(c)) return { ok: false, reason: `la columna ${c} no existe en ${change.source}` };
      return { ok: true, sources: withSource(sources, change.source, { ...v, rows: [...v.rows, { ...v.rows[i], ...override }] }) };
    }
  }
}

/** `oracleApplyChecked` sin motivo: un cambio inaplicable devuelve las fuentes intactas. */
export function oracleApply(sources: SourceSet, change: Change): SourceSet {
  const r = oracleApplyChecked(sources, change);
  return r.ok ? r.sources : sources;
}

/** La regla tras un cambio (solo `set-rule` la modifica). */
export function oracleApplyRule(rule: RuleSpec, change: Change): RuleSpec {
  return change.kind === 'set-rule' ? change.rule : rule;
}

/** Fuentes y regla al final de la época `epoch` (0 = base; k ≥ 1 aplica `epochs[0..k-1]` acumulativamente). */
export function oracleStateAt(config: PipelineConfig, epoch: number): { readonly sources: SourceSet; readonly rule: RuleSpec } | null {
  if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch > config.epochs.length) return null;
  let sources = config.sources;
  let rule = config.rule;
  for (let k = 0; k < epoch; k++) {
    for (const ch of config.epochs[k].changes) {
      sources = oracleApply(sources, ch);
      rule = oracleApplyRule(rule, ch);
    }
  }
  return { sources, rule };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Resumen: algoritmo directo                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

const FAIL = (failedAt: OracleStage, reason: 'column-not-found' | 'source-unavailable', column: string | null): OracleSummary => ({ status: 'failed', failedAt, reason, column });
const NOT_EVAL = (reason: string): OracleSummary => ({ status: 'not-evaluable', reason });

interface Acc {
  total: number;
  count: number;
  perSource: Map<number, number>;
}

/** Recalcula agregados, contribuyentes, disposiciones y conservación desde las fuentes (sin mirar el motor). */
export function oracleSummary(sources: SourceSet, rule: RuleSpec, opts: OracleOptions): OracleSummary {
  const ventas = sources.ventas;
  const crm = sources.clientes;
  if (!isUsableSource(ventas) || !isUsableSource(crm)) return FAIL('ingest', 'source-unavailable', null);
  // Orden del pipeline: la primera operación que necesita una columna ausente falla; las demás quedan omitidas.
  if (!ventas.schema.includes(rule.column)) return FAIL('validate', 'column-not-found', rule.column);
  if (!ventas.schema.includes(KEY_VENTAS)) return FAIL('dedupe', 'column-not-found', KEY_VENTAS);
  for (const [schema, column] of [[ventas.schema, FK_VENTAS], [crm.schema, KEY_CRM], [crm.schema, CITY]] as const) {
    if (!schema.includes(column)) return FAIL('join', 'column-not-found', column);
  }
  if (!ventas.schema.includes(AMOUNT)) return FAIL('aggregate', 'column-not-found', AMOUNT);

  // 1. Validación: una pasada. Disposición única: el destino de la primera operación que excluye la fila.
  const n = ventas.rows.length;
  const txnOf = ventas.rows.map((r) => textOf(r[KEY_VENTAS]));
  const occurrenceOf: number[] = [];
  const seenKey = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const k = (seenKey.get(txnOf[i]) ?? 0) + 1;
    seenKey.set(txnOf[i], k);
    occurrenceOf.push(k);
  }
  const rejected: boolean[] = ventas.rows.map((r) => {
    const v = r[rule.column];
    return !(typeof v === 'number' && Number.isFinite(v) && (rule.inclusive ? v >= rule.min : v > rule.min));
  });

  // 2. Deduplicación entre filas VÁLIDAS por clave: superviviente según la política.
  const validByKey = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    if (rejected[i]) continue;
    const list = validByKey.get(txnOf[i]);
    if (list) list.push(i);
    else validByKey.set(txnOf[i], [i]);
  }
  const duplicateOf = new Map<number, { survivor: number; exact: boolean }>();
  for (const list of validByKey.values()) {
    const survivor = opts.dedupePolicy === 'keep-last' ? list[list.length - 1] : list[0];
    for (const i of list) if (i !== survivor) duplicateOf.set(i, { survivor, exact: sameContent(ventas.rows[i], ventas.rows[survivor], ventas.schema) });
  }

  // 3. Integración: dimensión indexada por clave (con o sin deduplicación previa de la dimensión).
  const dim = new Map<string, number[]>();
  for (let j = 0; j < crm.rows.length; j++) {
    const k = textOf(crm.rows[j][KEY_CRM]);
    const list = dim.get(k);
    if (!list) dim.set(k, [j]);
    else if (!opts.dimensionDedupe) list.push(j);
  }

  const fates: OracleRowFate[] = [];
  const dispositions: Record<string, OracleDisposition> = {};
  const cities = new Map<string, Acc>();
  const totalPerSource = new Map<number, number>();
  const counts = { passed: 0, rejected: 0, duplicates: 0, orphans: 0, conflictingDuplicates: 0, fanOutExtra: 0, silverRows: 0 };
  let total = 0;

  for (let i = 0; i < n; i++) {
    const ordinal = i + 1;
    const base = { txn: txnOf[i], occurrence: occurrenceOf[i], ordinal };
    const id = `${txnOf[i]}#${occurrenceOf[i]}`;
    if (rejected[i]) {
      counts.rejected++;
      fates.push({ ...base, disposition: 'rejected' });
      dispositions[id] = 'rejected';
      continue;
    }
    const dup = duplicateOf.get(i);
    if (dup) {
      counts.duplicates++;
      if (!dup.exact) counts.conflictingDuplicates++;
      fates.push({ ...base, disposition: 'duplicate', ofOrdinal: dup.survivor + 1, exact: dup.exact });
      dispositions[id] = 'duplicate';
      continue;
    }
    const matches = dim.get(textOf(ventas.rows[i][FK_VENTAS]));
    if (!matches || matches.length === 0) {
      counts.orphans++;
      fates.push({ ...base, disposition: 'orphan' });
      dispositions[id] = 'orphan';
      continue;
    }
    const amount = ventas.rows[i][AMOUNT];
    if (typeof amount !== 'number' || !Number.isSafeInteger(amount)) return NOT_EVAL(`el importe de la fila ${ordinal} no es un entero seguro`);
    counts.passed++;
    counts.silverRows += matches.length;
    counts.fanOutExtra += matches.length - 1;
    fates.push({ ...base, disposition: 'passed', silverRows: matches.length });
    dispositions[id] = 'passed';
    for (const j of matches) {
      const city = crm.rows[j][CITY];
      if (typeof city !== 'string') return NOT_EVAL(`la ciudad de la fila ${j + 1} de CRM no es texto`);
      let acc = cities.get(city);
      if (!acc) {
        acc = { total: 0, count: 0, perSource: new Map() };
        cities.set(city, acc);
      }
      acc.total += amount;
      acc.count += 1;
      acc.perSource.set(ordinal, (acc.perSource.get(ordinal) ?? 0) + 1);
      total += amount;
      totalPerSource.set(ordinal, (totalPerSource.get(ordinal) ?? 0) + 1);
      if (!Number.isSafeInteger(acc.total) || !Number.isSafeInteger(total)) return NOT_EVAL('la suma supera el entero seguro');
    }
  }

  const contributorsOf = (perSource: ReadonlyMap<number, number>): OracleContributor[] =>
    [...perSource.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([ordinal, multiplicity]) => {
        const amount = ventas.rows[ordinal - 1][AMOUNT] as number;
        return { txn: txnOf[ordinal - 1], occurrence: occurrenceOf[ordinal - 1], ordinal, amount, multiplicity, contribution: amount * multiplicity };
      });
  const cityList: OracleCity[] = [...cities.keys()]
    .sort(byCode)
    .map((city) => {
      const a = cities.get(city) as Acc;
      return { city, total: a.total, count: a.count, contributors: contributorsOf(a.perSource) };
    });

  return {
    status: 'ok',
    cities: cityList,
    total: cityList.length === 0 ? null : total,
    totalContributors: contributorsOf(totalPerSource),
    fates,
    dispositions,
    counts: { rowsIn: n, ...counts },
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Celdas                                                                                                             */
/* ------------------------------------------------------------------------------------------------------------------ */

const CELL_UNAVAILABLE = (reason: string): CellState => ({ kind: 'unavailable', reason });

/** Estado de una celda según el oráculo: valor, ausente (grupo sin filas) o no disponible con motivo. Nunca 0 por ausencia. */
export function oracleCell(summary: OracleSummary, cell: Pick<CellRef, 'dataset' | 'rowKey' | 'column'>): CellState {
  if (summary.status === 'failed') return CELL_UNAVAILABLE('la ejecución falla en la operación ' + summary.failedAt);
  if (summary.status === 'not-evaluable') return CELL_UNAVAILABLE(summary.reason);
  if (cell.dataset === ORACLE_TOTAL) {
    if (cell.rowKey !== '*' || cell.column !== 'total_cop') return CELL_UNAVAILABLE('celda no modelada por el oráculo');
    return summary.total === null ? { kind: 'absent', reason: 'no-group-rows' } : { kind: 'value', value: summary.total };
  }
  if (cell.dataset === ORACLE_GOLD || cell.dataset === ORACLE_BY_CITY) {
    const goldColumns = cell.dataset === ORACLE_GOLD ? ['total_cop', 'n_ventas'] : ['total_cop'];
    if (!goldColumns.includes(cell.column)) return CELL_UNAVAILABLE('celda no modelada por el oráculo');
    const c = summary.cities.find((x) => x.city === cell.rowKey);
    if (!c) return { kind: 'absent', reason: 'no-group-rows' };
    return { kind: 'value', value: cell.column === 'n_ventas' ? c.count : c.total };
  }
  return CELL_UNAVAILABLE('celda no modelada por el oráculo');
}

/** Todas las celdas del oráculo con valor, por clave `dataset|rowKey|columna`. */
export function oracleCells(summary: OracleSummary): Readonly<Record<string, number>> {
  const out: Record<string, number> = {};
  if (summary.status !== 'ok') return out;
  for (const c of summary.cities) {
    out[cellKey(ORACLE_GOLD, c.city, 'total_cop')] = c.total;
    out[cellKey(ORACLE_GOLD, c.city, 'n_ventas')] = c.count;
    out[cellKey(ORACLE_BY_CITY, c.city, 'total_cop')] = c.total;
  }
  if (summary.total !== null) out[cellKey(ORACLE_TOTAL, '*', 'total_cop')] = summary.total;
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Impacto efectivo = diff de una reejecución completa                                                                 */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Diferencia de celdas entre dos resúmenes `ok`. */
export function diffCells(before: OracleSummary, after: OracleSummary): OracleDiff {
  const a = oracleCells(before);
  const b = oracleCells(after);
  const changed: string[] = [];
  const removed: string[] = [];
  const added: string[] = [];
  for (const k of Object.keys(a)) {
    if (!(k in b)) removed.push(k);
    else if (a[k] !== b[k]) changed.push(k);
  }
  for (const k of Object.keys(b)) if (!(k in a)) added.push(k);
  return { changed: changed.sort(byCode), removed: removed.sort(byCode), added: added.sort(byCode) };
}

/** Consumidores afectados: el Tablero lee `total_ventas` y `ventas_por_ciudad`; el Reporte solo `total_ventas` (A6). */
export function consumersOf(diff: OracleDiff): readonly string[] {
  const touched = [...diff.changed, ...diff.removed, ...diff.added];
  const total = touched.some((k) => k.startsWith(ORACLE_TOTAL + '|'));
  const city = touched.some((k) => k.startsWith(ORACLE_BY_CITY + '|'));
  const out: string[] = [];
  if (total || city) out.push('consumer.tablero');
  if (total) out.push('consumer.reporte');
  return out;
}

export function oracleEffectiveImpact(sources: SourceSet, rule: RuleSpec, opts: OracleOptions, change: Change): OracleImpact {
  const before = oracleSummary(sources, rule, opts);
  if (before.status !== 'ok') return { status: 'not-evaluable', reason: 'la ejecución base no produce resultados comparables' };
  const applied = oracleApplyChecked(sources, change);
  if (!applied.ok) return { status: 'invalid', reason: applied.reason };
  const after = oracleSummary(applied.sources, oracleApplyRule(rule, change), opts);
  if (after.status === 'failed') return { status: 'failed', failedAt: after.failedAt, reason: after.reason };
  if (after.status === 'not-evaluable') return { status: 'not-evaluable', reason: after.reason };
  const diff = diffCells(before, after);
  return { status: 'ok', diff, consumers: consumersOf(diff) };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Comparación con un PipelineRun                                                                                      */
/* ------------------------------------------------------------------------------------------------------------------ */

interface TableView {
  readonly schema: readonly string[];
  readonly rows: readonly (readonly Scalar[])[];
}

function tableAt(run: PipelineRun, ref: VersionRef): TableView | null {
  const v = run.versions.find((x) => x.dataset === ref.dataset && x.version === ref.version);
  const rows = run.tables[`${ref.dataset}@${ref.version}`];
  return v && rows ? { schema: v.schema, rows } : null;
}

const outputOf = (run: PipelineRun, epoch: number, dataset: string): VersionRef | null => {
  for (const r of run.runs) {
    if (r.epoch !== epoch || r.status !== 'succeeded') continue;
    const o = r.outputs.find((x) => x.dataset === dataset);
    if (o) return o;
  }
  return null;
};

function numberAt(row: readonly Scalar[], schema: readonly string[], column: string): number | null {
  const i = schema.indexOf(column);
  const v = i < 0 ? null : row[i];
  return typeof v === 'number' ? v : null;
}

/**
 * ¿El resultado del motor en la época `epoch` coincide con el oráculo? Compara Gold por ciudad, los indicadores, los
 * conteos de rechazadas, duplicadas, huérfanas y fan-out, y el multiconjunto de filas de Silver (txn, ciudad, importe).
 * `not-evaluable` si la época no se reprocesó o el motor no entregó las tablas necesarias.
 */
export function compareWithOracle(run: PipelineRun, epoch: number): Verdict {
  const state = oracleStateAt(run.config, epoch);
  if (state === null) return { kind: 'not-evaluable', reason: `la época ${String(epoch)} no existe en la configuración` };
  const runsOfEpoch = run.runs.filter((r) => r.epoch === epoch);
  if (runsOfEpoch.length === 0) return { kind: 'not-evaluable', reason: `la época ${epoch} no tiene ejecuciones (no se reprocesó)` };
  const summary = oracleSummary(state.sources, state.rule, run.config.options);
  if (summary.status === 'not-evaluable') return { kind: 'not-evaluable', reason: summary.reason };

  const failedOps = runsOfEpoch.flatMap((r) => r.ops).filter((o) => o.status === 'failed');
  const engineFailed = failedOps.length > 0 || runsOfEpoch.some((r) => r.status === 'failed');
  if (summary.status === 'failed') {
    if (!engineFailed) return { kind: 'divergent', reason: `el oráculo falla en ${summary.failedAt} y el motor no`, keys: [`fail|${summary.failedAt}`] };
    const first = failedOps[0];
    if (first && first.op !== summary.failedAt) return { kind: 'divergent', reason: `el motor falla en ${first.op} y el oráculo en ${summary.failedAt}`, keys: [`fail|${summary.failedAt}`] };
    if (first?.reason !== undefined && first.reason !== summary.reason) return { kind: 'divergent', reason: `motivo de fallo distinto (${first.reason} frente a ${summary.reason})`, keys: [`fail|${summary.reason}`] };
    return { kind: 'equivalent' };
  }
  if (engineFailed) return { kind: 'divergent', reason: 'el motor falla y el oráculo no', keys: ['fail|engine'] };

  const keys: string[] = [];
  const goldRef = outputOf(run, epoch, ORACLE_GOLD);
  if (!goldRef) return { kind: 'not-evaluable', reason: 'el motor no produjo Gold en esa época' };
  const gold = tableAt(run, goldRef);
  if (!gold) return { kind: 'not-evaluable', reason: 'las filas de Gold no están disponibles en la ejecución' };

  const goldByCity = new Map<string, { total: number | null; n: number | null }>();
  const ci = gold.schema.indexOf(CITY);
  if (ci < 0) return { kind: 'not-evaluable', reason: 'Gold no tiene la columna ciudad' };
  for (const r of gold.rows) goldByCity.set(textOf(r[ci]), { total: numberAt(r, gold.schema, 'total_cop'), n: numberAt(r, gold.schema, 'n_ventas') });
  const wanted = new Set(summary.cities.map((c) => c.city));
  for (const c of summary.cities) {
    const g = goldByCity.get(c.city);
    if (!g || g.total !== c.total) keys.push(cellKey(ORACLE_GOLD, c.city, 'total_cop'));
    if (g && g.n !== null && g.n !== c.count) keys.push(cellKey(ORACLE_GOLD, c.city, 'n_ventas'));
  }
  for (const city of goldByCity.keys()) if (!wanted.has(city)) keys.push(cellKey(ORACLE_GOLD, city, 'total_cop'));

  const totalRef = outputOf(run, epoch, ORACLE_TOTAL);
  const totalTable = totalRef ? tableAt(run, totalRef) : null;
  if (totalTable) {
    const got = totalTable.rows.length === 0 ? null : numberAt(totalTable.rows[0], totalTable.schema, 'total_cop');
    if (got !== summary.total) keys.push(cellKey(ORACLE_TOTAL, '*', 'total_cop'));
  }
  const cityRef = outputOf(run, epoch, ORACLE_BY_CITY);
  const cityTable = cityRef ? tableAt(run, cityRef) : null;
  if (cityTable) {
    const idx = cityTable.schema.indexOf(CITY);
    const got = new Map<string, number | null>();
    if (idx >= 0) for (const r of cityTable.rows) got.set(textOf(r[idx]), numberAt(r, cityTable.schema, 'total_cop'));
    for (const c of summary.cities) if (got.get(c.city) !== c.total) keys.push(cellKey(ORACLE_BY_CITY, c.city, 'total_cop'));
    for (const city of got.keys()) if (!wanted.has(city)) keys.push(cellKey(ORACLE_BY_CITY, city, 'total_cop'));
  }

  // Conservación y disposiciones: contadores de las operaciones del motor frente a los del oráculo (a nivel de época).
  // La operación se localiza por el dataset que produce su ejecución (la deduplicación de la dimensión no es la de Ventas).
  const sumOf = (dataset: string, op: string, field: 'rejected' | 'duplicates' | 'orphans' | 'fanOutExtra'): number | null => {
    const ops = runsOfEpoch
      .filter((r) => r.status === 'succeeded' && r.outputs.some((o) => o.dataset === dataset))
      .flatMap((r) => r.ops)
      .filter((o) => o.op === op && o.status === 'succeeded');
    return ops.length === 0 ? null : ops.reduce((a, o) => a + o[field], 0);
  };
  const expectCount: readonly [string, string, string, 'rejected' | 'duplicates' | 'orphans' | 'fanOutExtra', number][] = [
    ['val.transacciones', 'validate', 'rejected', 'rejected', summary.counts.rejected],
    ['dedup.transacciones', 'dedupe', 'duplicates', 'duplicates', summary.counts.duplicates],
    ['silver.ventas', 'join', 'orphans', 'orphans', summary.counts.orphans],
    ['silver.ventas', 'join', 'fanOutExtra', 'fanOutExtra', summary.counts.fanOutExtra],
  ];
  for (const [dataset, op, label, field, want] of expectCount) {
    const got = sumOf(dataset, op, field);
    if (got !== null && got !== want) keys.push(`ops|${label}`);
  }

  // Contribuyentes por valor: filas de Silver (txn, ciudad, importe) como multiconjunto.
  const silverRef = outputOf(run, epoch, 'silver.ventas');
  const silver = silverRef ? tableAt(run, silverRef) : null;
  if (silver && ['txn', CITY, AMOUNT].every((c) => silver.schema.includes(c))) {
    const gotRows = silver.rows.map((r) => `${textOf(r[silver.schema.indexOf('txn')])}|${textOf(r[silver.schema.indexOf(CITY)])}|${textOf(r[silver.schema.indexOf(AMOUNT)])}`).sort(byCode);
    const wantRows: string[] = [];
    for (const c of summary.cities) for (const k of c.contributors) for (let m = 0; m < k.multiplicity; m++) wantRows.push(`${k.txn}|${c.city}|${k.amount}`);
    wantRows.sort(byCode);
    if (gotRows.length !== wantRows.length || gotRows.some((x, i) => x !== wantRows[i])) keys.push('silver.ventas|contributors');
  }

  if (keys.length > 0) return { kind: 'divergent', reason: `${keys.length} diferencia(s) entre el motor y el oráculo`, keys: [...new Set(keys)].sort(byCode) };
  return { kind: 'equivalent' };
}
