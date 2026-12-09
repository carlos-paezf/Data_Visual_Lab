/**
 * ORÁCULO independiente (D.9, Apéndice A8). Evalúa una `Query` sobre las FILAS LÓGICAS esperadas, reconstruidas por el
 * propio oráculo desde la definición del escenario: o bien registros brutos con SUS PROPIAS reglas (S0), o bien una
 * `LogicalHistory` declarada (entradas `data | noop | restore | schema`). No usa planificador, pruning, estadísticas,
 * archivos, manifiestos ni funciones del ejecutor; la aritmética es BigInt propia (distinta de la del motor).
 *
 * Importaciones permitidas: SOLO tipos (`./contract`, `./types`). Una prueba verifica que no importa de `query/`,
 * `storage/`, `rules.ts`, `numeric.ts`, `catalog.ts` ni `table/`.
 *
 * Aplicación incremental sobre un único mapa por clave; el estado de una versión se reconstruye solo cuando se
 * consulta (sin copias completas por cambio; `restore` recalcula el estado objetivo).
 */
import type { ColumnType, Field, ProfileId, Row, RowChange, Scalar, Schema } from './contract';
import type { ClientMaster, Query, QueryResult, RawRecord, Ratio, ResultCell, ResultRow } from './types';

/* ───────────── Historia lógica declarada ───────────── */

export type SchemaChange =
  | { readonly op: 'add'; readonly field: Field }
  | { readonly op: 'rename'; readonly id: number; readonly name: string }
  | { readonly op: 'drop'; readonly id: number }
  | { readonly op: 'widen'; readonly id: number; readonly type: ColumnType };

export type HistoryEntry =
  | { readonly kind: 'data'; readonly changes: readonly RowChange[] }
  | { readonly kind: 'noop' }
  | { readonly kind: 'restore'; readonly toVersion: number }
  | { readonly kind: 'schema'; readonly change: SchemaChange };

/** V1 = carga inicial; la entrada i (desde 0) produce la versión i + 2. */
export interface LogicalHistory {
  readonly schema: Schema;
  readonly initial: readonly Row[];
  readonly entries: readonly HistoryEntry[];
}

export type OracleSource =
  | { readonly kind: 'raw'; readonly records: readonly RawRecord[]; readonly master: ClientMaster }
  | { readonly kind: 'history'; readonly history: LogicalHistory; readonly dimensions?: ClientMaster };

/* ───────────── Reglas propias del oráculo (S0) ───────────── */

const S0_SCHEMA: Schema = {
  id: 1,
  fields: [
    { id: 1, name: 'txn', type: 'string', required: true },
    { id: 2, name: 'cliente', type: 'string', required: true },
    { id: 3, name: 'importe', type: 'long', required: true },
    { id: 4, name: 'fecha', type: 'date', required: true },
  ],
  keyIds: [1],
};

function calendarIso(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!m) return null;
  const d = +m[1];
  const mo = +m[2];
  const y = +m[3];
  const leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  const dim = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][mo - 1];
  if (!dim || d < 1 || d > dim) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export interface OracleS0Summary {
  readonly validIds: readonly string[];
  readonly rejected: readonly { readonly id: string; readonly rule: string }[];
  readonly duplicateIds: readonly string[];
}

function s0Evaluate(records: readonly RawRecord[], master: ClientMaster): { rows: Row[]; summary: OracleS0Summary } {
  const cities = new Set(master.map((c) => c.cliente));
  const seen = new Set<string>();
  const rows: Row[] = [];
  const validIds: string[] = [];
  const rejected: { id: string; rule: string }[] = [];
  const duplicateIds: string[] = [];
  for (const r of records) {
    const iso = calendarIso(r.fecha);
    const imp = r.importe;
    const impOk = typeof imp === 'number' && Number.isInteger(imp) && imp >= 0 && imp <= 100_000_000_000;
    const cliOk = typeof r.cliente === 'string' && cities.has(r.cliente);
    if (iso === null) rejected.push({ id: r.id, rule: 'R-FEC' });
    else if (!impOk) rejected.push({ id: r.id, rule: 'R-IMP' });
    else if (!cliOk) rejected.push({ id: r.id, rule: 'R-CLI' });
    else if (seen.has(r.txn)) duplicateIds.push(r.id);
    else {
      seen.add(r.txn);
      validIds.push(r.id);
      rows.push({ txn: r.txn, cliente: r.cliente, importe: imp as number, fecha: iso });
    }
  }
  return { rows, summary: { validIds, rejected, duplicateIds } };
}

/** Veredicto de calidad de S0 según las reglas del oráculo (para contrastar con el motor de reglas). */
export function oracleS0Summary(records: readonly RawRecord[], master: ClientMaster): OracleS0Summary {
  return s0Evaluate(records, master).summary;
}

/* ───────────── Estado lógico incremental ───────────── */

interface LState {
  fields: Field[];
  keyIds: number[];
  rows: Map<string, Map<number, Scalar>>;
}

const keyStr = (vals: readonly Scalar[]): string => JSON.stringify(vals);

function fromSchema(schema: Schema, initial: readonly Row[]): LState {
  const st: LState = { fields: schema.fields.map((f) => ({ ...f })), keyIds: schema.keyIds.slice(), rows: new Map() };
  for (const r of initial) insertRow(st, r);
  return st;
}

function insertRow(st: LState, r: Row): void {
  const byId = new Map<number, Scalar>();
  for (const f of st.fields) byId.set(f.id, r[f.name] === undefined ? (f.defaultValue === undefined ? null : f.defaultValue) : r[f.name]);
  const key = keyStr(st.keyIds.map((id) => byId.get(id) ?? null));
  if (!st.rows.has(key)) st.rows.set(key, byId);
}

function applyChange(st: LState, c: RowChange): void {
  if (c.op === 'insert') insertRow(st, c.row);
  else if (c.op === 'delete') st.rows.delete(keyStr(c.key));
  else {
    const row = st.rows.get(keyStr(c.key));
    if (!row) return;
    for (const f of st.fields) if (Object.prototype.hasOwnProperty.call(c.set, f.name)) row.set(f.id, c.set[f.name]);
  }
}

function applySchema(st: LState, ch: SchemaChange): void {
  if (ch.op === 'add') st.fields.push({ ...ch.field });
  else if (ch.op === 'drop') st.fields = st.fields.filter((f) => f.id !== ch.id);
  else if (ch.op === 'rename') st.fields = st.fields.map((f) => (f.id === ch.id ? { ...f, name: ch.name } : f));
  else st.fields = st.fields.map((f) => (f.id === ch.id ? { ...f, type: ch.type } : f));
}

function stateAt(h: LogicalHistory, version: number): LState {
  const st = fromSchema(h.schema, h.initial);
  let cur = st;
  for (let v = 2; v <= version; v++) {
    const e = h.entries[v - 2];
    if (e.kind === 'data') e.changes.forEach((c) => applyChange(cur, c));
    else if (e.kind === 'schema') applySchema(cur, e.change);
    else if (e.kind === 'restore') {
      if (Number.isInteger(e.toVersion) && e.toVersion >= 1 && e.toVersion < v) cur = stateAt(h, e.toVersion);
    }
  }
  return cur;
}

function materialize(st: LState): Row[] {
  const out: Row[] = [];
  for (const byId of st.rows.values()) {
    const r: Record<string, Scalar> = {};
    for (const f of st.fields) {
      const v = byId.get(f.id);
      r[f.name] = v === undefined ? (f.defaultValue === undefined ? null : f.defaultValue) : v;
    }
    out.push(r);
  }
  return out;
}

/* ───────────── Evaluación de consultas ───────────── */

export type OracleResult =
  | {
      readonly status: 'ok';
      readonly columns: readonly string[];
      readonly rows: readonly ResultRow[];
      readonly nullReasons: readonly { readonly row: number; readonly column: string }[];
    }
  | { readonly status: 'not-evaluable'; readonly reason: string };

const lab = (a: { fn: string; column: string; alias?: string }): string => a.alias ?? `${a.fn}(${a.column})`;

function cmp(a: Scalar, b: Scalar): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

function holds(f: Query['filters'][number], v: Scalar): boolean {
  if (v === null) return false;
  if (f.op === 'in') return (f.value as readonly Scalar[]).includes(v);
  const w = f.value as Scalar;
  if (w === null) return false;
  if (f.op === '=') return v === w;
  if (f.op === '!=') return v !== w;
  if (typeof v !== typeof w) return false;
  const c = cmp(v, w);
  return f.op === '<' ? c < 0 : f.op === '<=' ? c <= 0 : f.op === '>' ? c > 0 : c >= 0;
}

function bigGcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) [x, y] = [y, x % y];
  return x;
}

const SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const fitsSafe = (n: bigint): boolean => n <= SAFE && n >= -SAFE;

function aggregate(fn: string, vals: readonly Scalar[], star: boolean): { v: ResultCell; reason: string | null } {
  if (fn === 'count') return { v: star ? vals.length : vals.filter((x) => x !== null).length, reason: null };
  const present = vals.filter((x): x is Exclude<Scalar, null> => x !== null);
  if (present.length === 0) return { v: null, reason: 'sin valores' };
  if (fn === 'min' || fn === 'max') {
    let best = present[0];
    for (const x of present) if (fn === 'min' ? cmp(x, best) < 0 : cmp(x, best) > 0) best = x;
    return { v: best, reason: null };
  }
  let total = 0n;
  for (const x of present) {
    if (typeof x !== 'number' || !Number.isInteger(x)) return { v: null, reason: 'valor no numérico' };
    total += BigInt(x);
  }
  if (fn === 'sum') return fitsSafe(total) ? { v: Number(total), reason: null } : { v: null, reason: 'suma fuera de rango' };
  const den = BigInt(present.length);
  const g = bigGcd(total, den);
  const num = total === 0n ? 0n : total / g;
  const d = total === 0n ? 1n : den / g;
  if (!fitsSafe(num)) return { v: null, reason: 'promedio fuera de rango' };
  return { v: { num: Number(num), den: Number(d) } as Ratio, reason: null };
}

export function oracleEvaluate(query: Query, source: OracleSource): OracleResult {
  let fields: readonly Field[];
  let rows: Row[];
  let dimensions: ClientMaster | undefined;
  const version = query.version ?? 'current';
  if (source.kind === 'raw') {
    if (version !== 'current' && version !== 1) return { status: 'not-evaluable', reason: `la versión ${String(version)} no existe en el oráculo de S0 (solo hay V1)` };
    fields = S0_SCHEMA.fields;
    rows = s0Evaluate(source.records, source.master).rows;
    dimensions = source.master;
  } else {
    const h = source.history;
    const last = h.entries.length + 1;
    const v = version === 'current' ? last : version;
    if (!Number.isInteger(v) || v < 1 || v > last) return { status: 'not-evaluable', reason: `la versión ${String(version)} no existe en el oráculo (hay V1..V${last})` };
    const st = stateAt(h, v);
    fields = st.fields;
    rows = materialize(st);
    dimensions = source.dimensions;
  }

  /* validación propia mínima */
  const types = new Map<string, ColumnType>(fields.map((f) => [f.name, f.type]));
  const dimCols = query.join ? new Map<string, ColumnType>([['ciudad', 'string']]) : new Map<string, ColumnType>();
  const problems: string[] = [];
  const tOf = (c: string): ColumnType | undefined => types.get(c) ?? dimCols.get(c);
  for (const c of [...query.select, ...query.groupBy]) if (tOf(c) === undefined) problems.push(`columna «${c}» inexistente`);
  for (const f of query.filters) {
    if (!types.has(f.column)) problems.push(`filtro sobre columna «${f.column}» inexistente o de dimensión`);
  }
  for (const a of query.aggregates) {
    if (a.column === '*') continue;
    const t = tOf(a.column);
    if (t === undefined) problems.push(`agregado sobre columna «${a.column}» inexistente`);
    else if ((a.fn === 'sum' || a.fn === 'avg') && t !== 'int' && t !== 'long') problems.push(`${a.fn} sobre columna no numérica «${a.column}»`);
  }
  if (query.join && !types.has('cliente')) problems.push('join sin columna cliente');
  if (query.join && !dimensions) problems.push('join sin dimensión declarada en el oráculo');
  if (problems.length > 0) return { status: 'not-evaluable', reason: `consulta inválida para el oráculo: ${problems.join('; ')}` };

  /* filtrar → unir */
  let sel: Record<string, Scalar>[] = rows.filter((r) => query.filters.every((f) => holds(f, r[f.column]))).map((r) => ({ ...r }));
  if (query.join && dimensions) {
    const city = new Map(dimensions.map((d) => [d.cliente, d.ciudad]));
    const joined: Record<string, Scalar>[] = [];
    for (const r of sel) {
      const c = typeof r.cliente === 'string' ? city.get(r.cliente) : undefined;
      if (c !== undefined) joined.push({ ...r, ciudad: c });
    }
    sel = joined;
  }

  const grouped = query.groupBy.length > 0 || query.aggregates.length > 0;
  const columns = grouped ? [...query.groupBy, ...query.aggregates.map(lab)] : query.select.slice();
  const out: Record<string, ResultCell>[] = [];
  const nullReasons: { row: number; column: string }[] = [];
  if (grouped) {
    const groups = new Map<string, { key: Scalar[]; rows: Record<string, Scalar>[] }>();
    for (const r of sel) {
      const key = query.groupBy.map((c) => r[c]);
      const k = keyStr(key);
      const g = groups.get(k) ?? { key, rows: [] };
      g.rows.push(r);
      groups.set(k, g);
    }
    if (query.groupBy.length === 0 && groups.size === 0) groups.set('[]', { key: [], rows: [] });
    const ordered = [...groups.values()].sort((a, b) => {
      for (let i = 0; i < a.key.length; i++) {
        const c = cmp(a.key[i], b.key[i]);
        if (c !== 0) return c;
      }
      return 0;
    });
    for (const g of ordered) {
      const row: Record<string, ResultCell> = {};
      query.groupBy.forEach((c, i) => (row[c] = g.key[i]));
      for (const a of query.aggregates) {
        const r = aggregate(a.fn, a.column === '*' ? g.rows.map(() => 1) : g.rows.map((x) => x[a.column]), a.column === '*');
        row[lab(a)] = r.v;
        if (r.reason) nullReasons.push({ row: out.length, column: lab(a) });
      }
      out.push(row);
    }
  } else {
    for (const r of sel) out.push(Object.fromEntries(query.select.map((c) => [c, r[c]])));
  }
  return { status: 'ok', columns, rows: out, nullReasons };
}

/* ───────────── Veredicto motor vs. oráculo ───────────── */

export type Verdict =
  | { readonly kind: 'equivalent'; readonly notes?: readonly string[] }
  | { readonly kind: 'divergent'; readonly architecture: ProfileId | null; readonly reason: string; readonly keys: readonly string[] }
  | { readonly kind: 'not-evaluable'; readonly reason: string };

function isRatio(c: ResultCell): c is Ratio {
  return c !== null && typeof c === 'object';
}
function cellEq(a: ResultCell, b: ResultCell): boolean {
  if (isRatio(a) || isRatio(b)) return isRatio(a) && isRatio(b) && a.num === b.num && a.den === b.den;
  return a === b;
}
const cellText = (c: ResultCell): string => (isRatio(c) ? `${c.num}/${c.den}` : String(c));

/**
 * Compara el resultado del motor con el del oráculo por clave de grupo: filas, columnas, agregados, ausencia de
 * pérdidas y de duplicados. `architecture` solo rotula el veredicto.
 */
export function compareWithOracle(
  query: Query, source: OracleSource, engine: QueryResult, architecture: ProfileId | null = null,
  /** Enmascarador de la política (inyectado: el oráculo no importa la clasificación). Sin él, un resultado enmascarado no es comparable. */
  maskRows?: (rows: readonly ResultRow[], masked: readonly string[]) => readonly ResultRow[],
): Verdict {
  // R4-03: si el motor rechazó la consulta por inválida (validación contra el esquema), no hay nada que comparar: no es una divergencia.
  if (engine.status === 'error' && engine.kind === 'invalid-query') {
    return { kind: 'not-evaluable', reason: `la consulta no es válida para el esquema (${engine.detail}${engine.problems && engine.problems.length > 0 ? `: ${engine.problems.join('; ')}` : ''}); el oráculo no la evalúa` };
  }
  const exp = oracleEvaluate(query, source);
  if (exp.status === 'not-evaluable') return { kind: 'not-evaluable', reason: exp.reason };
  if (engine.status === 'unavailable') return { kind: 'not-evaluable', reason: `el motor informó «no disponible» (${engine.reason}): ${engine.detail}` };
  if (engine.status === 'error') {
    if (engine.kind === 'unauthorized') return { kind: 'not-evaluable', reason: 'el acceso fue rechazado por una política simulada; el oráculo no evalúa permisos' };
    return { kind: 'divergent', architecture, reason: `el motor devolvió el error ${engine.kind} («${engine.detail}») y el oráculo sí obtiene un resultado`, keys: [] };
  }
  if (engine.columns.join('|') !== exp.columns.join('|')) {
    return { kind: 'divergent', architecture, reason: `columnas distintas: motor [${engine.columns.join(', ')}], oráculo [${exp.columns.join(', ')}]`, keys: [] };
  }
  const grouped = query.groupBy.length > 0 || query.aggregates.length > 0;
  const keyCols = grouped ? query.groupBy : exp.columns;
  const keyOf = (r: ResultRow): string => (keyCols.length === 0 ? '(total)' : keyCols.map((c) => `${c}=${cellText(r[c])}`).join(', '));
  const bad: string[] = [];
  const notes: string[] = [];
  const mine = new Map<string, ResultRow[]>();
  for (const r of engine.rows) {
    const k = keyOf(r);
    mine.set(k, [...(mine.get(k) ?? []), r]);
  }
  const theirs = new Map<string, ResultRow[]>();
  // La decisión de acceso puede enmascarar columnas (R2-05) y suprimir grupos pequeños (R2-06): el oráculo se enmascara igual y
  // solo se admite la ausencia de tantos grupos como el motor declaró suprimidos (nunca una pérdida silenciosa).
  if (engine.masked && engine.masked.length > 0 && !maskRows) return { kind: 'not-evaluable', reason: 'el resultado llegó enmascarado y no se proveyó el enmascarador de la política para compararlo' };
  const expRows = engine.masked && engine.masked.length > 0 && maskRows ? maskRows(exp.rows, engine.masked) : exp.rows;
  let suppressedLeft = engine.suppressed?.groups ?? 0;
  for (const r of expRows) {
    const k = keyOf(r);
    theirs.set(k, [...(theirs.get(k) ?? []), r]);
  }
  for (const [k, rs] of theirs) {
    const m = mine.get(k);
    if (!m) {
      if (suppressedLeft >= rs.length) {
        suppressedLeft -= rs.length;
        continue;
      }
      bad.push(k);
      notes.push(`pérdida: falta ${k}`);
      continue;
    }
    if (m.length !== rs.length) {
      bad.push(k);
      notes.push(`${m.length > rs.length ? 'duplicado' : 'pérdida'}: ${k} aparece ${m.length} veces y se esperaba ${rs.length}`);
      continue;
    }
    for (let i = 0; i < rs.length; i++) {
      for (const c of exp.columns) {
        if (!cellEq(m[i][c], rs[i][c])) {
          bad.push(k);
          // Lenguaje para estudiantes: «la suma da sin valor (nulo)», nunca «sum(monto) = null».
          const shown = (x: ResultCell): string => (x === null ? 'sin valor (nulo)' : cellText(x));
          notes.push(`${k}: ${c} da ${shown(m[i][c])} y se esperaba ${shown(rs[i][c])}`);
        }
      }
    }
  }
  for (const k of mine.keys()) {
    if (!theirs.has(k)) {
      bad.push(k);
      notes.push(`fila sobrante: ${k}`);
    }
  }
  // R1-03: un archivo cuyo objeto cambió fuera del protocolo y SE ABRIÓ queda registrado; si se descartó sin abrir solo lo detecta el oráculo.
  const mism = engine.trace.versionMismatches ?? [];
  if (bad.length === 0) return mism.length > 0 ? { kind: 'equivalent', notes: mism.map((m) => `versión del archivo distinta de la declarada: ${m}`) } : { kind: 'equivalent' };
  return { kind: 'divergent', architecture, reason: [...notes, ...mism.map((m) => `versión del archivo distinta de la declarada: ${m}`)].join('; '), keys: [...new Set(bad)] };
}
