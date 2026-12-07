import { DIM_TABLE, FACT_TABLE } from './planner';
import type { Aggregate, Plan, PlanNode, Predicate, Query, Strategy, TableRef } from './types';

/**
 * Código sincronizado: SQL ilustrativo, pandas y plan tipo EXPLAIN, todos generados desde la consulta tipada (`Query`)
 * y el plan (`Plan`). Nunca se escribe el texto a mano por escenario: si la consulta cambia, el texto cambia.
 *
 * Ningún texto afirma que se ejecuta Trino, Spark ni PostgreSQL: son representaciones educativas.
 * Cada vista trae `marks` (etiquetas semánticas → líneas) y `nodeLineMap` las traduce a «id de nodo → líneas»
 * para resaltar el operador activo.
 */

export interface CodeView {
  /** Rótulo del formato (se muestra junto al código). */
  dialect: string;
  lines: string[];
  /** Etiqueta semántica → índices de línea (base 0). */
  marks: Record<string, number[]>;
}

export const SQL_DIALECT = 'SQL ilustrativo';
export const PYTHON_DIALECT = 'Python (pandas) ilustrativo';
export const EXPLAIN_DIALECT = 'Plan educativo (no es la salida de un motor real)';

const lit = (v: string | number): string => (typeof v === 'number' ? String(v) : `'${v.replace(/'/g, "''")}'`);
const pyLit = (v: string | number): string => (typeof v === 'number' ? String(v) : JSON.stringify(v));
const pyOp = (p: Predicate): string => p.op === '=' ? '==' : p.op;
/** Condición pandas con la semántica de SQL: NULL nunca cumple el predicado (en pandas, `NaN != v` es verdadero). */
const pyCond = (df: string, col: string, p: Predicate): string => {
  const base = `${df}["${col}"] ${pyOp(p)} ${pyLit(p.value)}`;
  return p.op === '!=' ? `(${base}) & ${df}["${col}"].notna()` : base;
};

class Writer {
  lines: string[] = [];
  marks: Record<string, number[]> = {};
  /** Añade una línea y la asocia a las etiquetas dadas. */
  add(text: string, ...tags: string[]): void {
    const i = this.lines.length;
    this.lines.push(text);
    for (const t of tags) (this.marks[t] ??= []).push(i);
  }
  view(dialect: string): CodeView { return { dialect, lines: this.lines, marks: this.marks }; }
}

const factColumns = (q: Query): string[] => Object.keys(q.facts[0].map);
const dimColumns = (q: Query): string[] => {
  if (!q.dimension || !q.join) return [];
  const cols = [q.join.dimKey];
  if (q.groupBy && q.groupBy in q.dimension.map && !q.facts.every((f) => q.groupBy! in f.map) && !cols.includes(q.groupBy)) cols.push(q.groupBy);
  return cols;
};
/** ¿El agrupamiento viene de la dimensión y el LEFT JOIN puede dejarlo en NULL? Entonces se usa COALESCE. */
const needsCoalesce = (q: Query): boolean =>
  !!q.groupBy && !!q.join && q.join.type === 'left' && !!q.dimension && q.groupBy in q.dimension.map && !q.facts.every((f) => q.groupBy! in f.map);

const joinWord = (q: Query) => (q.join?.type === 'inner' ? 'INNER JOIN' : 'LEFT JOIN');
const sqlOp = (p: Predicate): string => (p.op === '!=' ? '<>' : p.op);
/**
 * R4-06: el filtro de la dimensión se aplica ANTES del join (igual que la referencia y el ejecutor). En SQL va en el ON
 * (integración) o dentro del CTE de la dimensión (federación): en un LEFT JOIN, ponerlo en el WHERE cambiaría el resultado.
 */
const dimFilterOn = (q: Query): string => (q.dimFilter ? ` AND d.${q.dimFilter.column} ${sqlOp(q.dimFilter)} ${lit(q.dimFilter.value)}` : '');

/** Columna con calificador solo si el nombre existe en hechos y dimensión (evita ambigüedad). */
function colRef(q: Query, c: string): string {
  const inFacts = factColumns(q).includes(c);
  const inDim = dimColumns(q).includes(c);
  if (inFacts && inDim) return `h.${c}`;
  return c;
}

const aggSql = (q: Query, a: Aggregate): string => {
  const col = a.column ? colRef(q, a.column) : '*';
  switch (a.fn) {
    case 'count': return `COUNT(${col})`;
    case 'count_distinct': return `COUNT(DISTINCT ${col})`;
    default: return `${a.fn.toUpperCase()}(${col})`;
  }
};

function selectList(q: Query): string[] {
  const items: string[] = [];
  if (q.groupBy) items.push(needsCoalesce(q) ? `COALESCE(${colRef(q, q.groupBy)}, ${lit(q.unmatchedLabel)}) AS ${q.groupBy}` : colRef(q, q.groupBy));
  for (const a of q.aggregates) items.push(`${aggSql(q, a)} AS ${a.as}`);
  return items;
}

function groupExpr(q: Query): string {
  return needsCoalesce(q) ? `COALESCE(${colRef(q, q.groupBy!)}, ${lit(q.unmatchedLabel)})` : colRef(q, q.groupBy!);
}

const whereSql = (q: Query): string | null => {
  if (!q.filter) return null;
  const c = colRef(q, q.filter.column);
  return `WHERE ${c} ${sqlOp(q.filter)} ${lit(q.filter.value)}`;
};

function selectAs(ref: TableRef, canon: readonly string[]): string {
  return canon.map((c) => (ref.map[c] === c ? c : `${ref.map[c]} AS ${c}`)).join(', ');
}

/**
 * SQL ilustrativo generado desde la consulta tipada.
 * - Federación: `WITH hechos AS (SELECT … UNION ALL SELECT …)`, la dimensión renombrada a nombres canónicos, el join,
 *   el filtro, GROUP BY y ORDER BY. Los nombres reales de cada fuente se renombran a los canónicos.
 * - Integración: la misma consulta sobre `fact_sales` y `dim_customer` del almacén (la carga previa va como comentario).
 */
export function sqlFor(q: Query, strategy: Strategy): CodeView {
  const w = new Writer();
  const hasDim = !!(q.dimension && q.join);
  const joinOn = q.join ? `h.${q.join.factKey} = d.${q.join.dimKey}` : '';

  if (strategy === 'integration') {
    w.add('-- SQL ilustrativo (integración): la consulta corre sobre la copia consolidada en el DWH, no sobre las fuentes.', 'sql-header');
    w.add('-- Carga previa (ETL/ELT simulada): se copia cada fuente al modelo canónico del DWH.', 'load:all');
    for (const f of q.facts) w.add(`--   ${f.source}.${f.table}  ->  ${FACT_TABLE}   (${selectAs(f, factColumns(q))})`, `load:${f.source}`);
    if (q.dimension) w.add(`--   ${q.dimension.source}.${q.dimension.table}  ->  ${DIM_TABLE}   (${selectAs(q.dimension, Object.keys(q.dimension.map))})`, `load:${q.dimension.source}`);
    w.add(`SELECT ${selectList(q).join(', ')}`, 'agg');
    w.add(`FROM ${FACT_TABLE} h`, 'scan:fact');
    if (hasDim) w.add(`${joinWord(q)} ${DIM_TABLE} d ON ${joinOn}${dimFilterOn(q)}`, 'join', 'scan:dim', ...(q.dimFilter ? ['filter', 'dim-filter'] : []));
    const wh = whereSql(q);
    if (wh) w.add(wh, 'filter');
    if (q.groupBy) w.add(`GROUP BY ${groupExpr(q)}`, 'agg');
    if (q.orderBy) w.add(`ORDER BY ${q.orderBy.column} ${q.orderBy.dir.toUpperCase()};`, 'sort');
    else w.lines[w.lines.length - 1] += ';';
    return w.view(SQL_DIALECT);
  }

  w.add('-- SQL ilustrativo (federación): una sola consulta lógica sobre varias fuentes; ningún motor real la ejecuta aquí.', 'sql-header');
  w.add('WITH hechos AS (');
  q.facts.forEach((f, i) => {
    if (i > 0) w.add('  UNION ALL', 'union');
    w.add(`  SELECT ${selectAs(f, factColumns(q))}`, `src:${f.source}`);
    w.add(`  FROM ${f.source}.${f.table}`, `src:${f.source}`);
  });
  w.add(hasDim ? '),' : ')');
  if (hasDim) {
    const d = q.dimension!;
    w.add('dimension AS (', `src:${d.source}`);
    w.add(`  SELECT ${selectAs(d, dimColumns(q))}`, `src:${d.source}`);
    w.add(`  FROM ${d.source}.${d.table}`, `src:${d.source}`);
    if (q.dimFilter) w.add(`  WHERE ${d.map[q.dimFilter.column]} ${sqlOp(q.dimFilter)} ${lit(q.dimFilter.value)}`, `src:${d.source}`, 'filter', 'dim-filter');
    w.add(')', `src:${d.source}`);
  }
  w.add(`SELECT ${selectList(q).join(', ')}`, 'agg');
  w.add('FROM hechos h', 'union');
  if (hasDim) w.add(`${joinWord(q)} dimension d ON ${joinOn}`, 'join');
  const wh = whereSql(q);
  if (wh) w.add(wh, 'filter');
  if (q.groupBy) w.add(`GROUP BY ${groupExpr(q)}`, 'agg');
  if (q.orderBy) w.add(`ORDER BY ${q.orderBy.column} ${q.orderBy.dir.toUpperCase()};`, 'sort');
  else w.lines[w.lines.length - 1] += ';';
  return w.view(SQL_DIALECT);
}

const pyAgg = (q: Query, a: Aggregate): string => {
  const first = factColumns(q)[0];
  switch (a.fn) {
    case 'count': return a.column ? `${a.as}=("${a.column}", "count")` : `${a.as}=("${first}", "size")`;
    case 'count_distinct': return `${a.as}=("${a.column}", "nunique")`;
    default: return `${a.as}=("${a.column}", "${a.fn === 'avg' ? 'mean' : a.fn}")`;
  }
};

/** pandas equivalente, rotulado como ilustrativo. Supone un DataFrame por tabla de origen (`fuente_tabla`). */
export function pythonFor(q: Query): CodeView {
  const w = new Writer();
  w.add('# Python (pandas) ilustrativo: equivalente a la consulta tipada; esta aplicación no ejecuta Python.', 'py-header');
  w.add('import pandas as pd');
  w.add('');
  const names: string[] = [];
  for (const f of q.facts) {
    const df = `${f.source}_${f.table}`;
    const cols = factColumns(q);
    const renames = cols.filter((c) => f.map[c] !== c).map((c) => `"${f.map[c]}": "${c}"`);
    names.push(df);
    w.add(`${df} = ${df}[[${cols.map((c) => `"${f.map[c]}"`).join(', ')}]]${renames.length ? `.rename(columns={${renames.join(', ')}})` : ''}`, `src:${f.source}`);
  }
  w.add(names.length > 1 ? `hechos = pd.concat([${names.join(', ')}], ignore_index=True)  # UNION ALL` : `hechos = ${names[0]}`, 'union');
  if (q.filter) w.add(`hechos = hechos[${pyCond('hechos', q.filter.column, q.filter)}]`, 'filter');
  let frame = 'hechos';
  if (q.dimension && q.join) {
    const d = q.dimension;
    const df = `${d.source}_${d.table}`;
    const cols = dimColumns(q);
    const renames = cols.filter((c) => d.map[c] !== c).map((c) => `"${d.map[c]}": "${c}"`);
    const base = q.dimFilter ? `${df}[${pyCond(df, d.map[q.dimFilter.column], q.dimFilter)}]` : df;
    if (q.dimFilter) w.add('# El filtro de la dimensión se aplica antes del merge, como en la consulta tipada.', 'filter', 'dim-filter');
    w.add(`dimension = ${base}[[${cols.map((c) => `"${d.map[c]}"`).join(', ')}]]${renames.length ? `.rename(columns={${renames.join(', ')}})` : ''}`, `src:${d.source}`, ...(q.dimFilter ? ['filter', 'dim-filter'] : []));
    w.add('# Ojo: pandas empareja claves NaN entre sí; en SQL un NULL nunca encuentra pareja.', 'join');
    const on = q.join.factKey === q.join.dimKey ? `on="${q.join.factKey}"` : `left_on="${q.join.factKey}", right_on="${q.join.dimKey}"`;
    w.add(`unido = hechos.merge(dimension, how="${q.join.type}", ${on})`, 'join');
    frame = 'unido';
  }
  if (needsCoalesce(q)) w.add(`${frame}["${q.groupBy}"] = ${frame}["${q.groupBy}"].fillna(${pyLit(q.unmatchedLabel)})`, 'agg');
  const aggs = q.aggregates.map((a) => pyAgg(q, a)).join(', ');
  if (q.groupBy) w.add(`resultado = ${frame}.groupby("${q.groupBy}", dropna=False).agg(${aggs}).reset_index()`, 'agg');
  else {
    const item = (a: Aggregate) => `"${a.as}": ${a.column ? `${frame}["${a.column}"].${a.fn === 'count_distinct' ? 'nunique' : a.fn === 'avg' ? 'mean' : a.fn}()` : `len(${frame})`}`;
    w.add(`resultado = pd.DataFrame([{${q.aggregates.map(item).join(', ')}}])`, 'agg');
  }
  if (q.orderBy) w.add(`resultado = resultado.sort_values("${q.orderBy.column}", ascending=${q.orderBy.dir === 'asc' ? 'True' : 'False'})`, 'sort');
  return w.view(PYTHON_DIALECT);
}

const LOC_LABEL: Record<string, string> = { source: 'origen', 'federation-engine': 'motor federado', warehouse: 'DWH', network: 'red', cache: 'caché' };

function describeNode(n: PlanNode): string {
  const where = `${LOC_LABEL[n.location] ?? n.location}: ${n.system}`;
  const phase = n.phase === 'load' ? ' · carga' : '';
  const pushed = n.pushed ? ' · delegado a la fuente' : '';
  return `${n.label}  [${where}${phase}]${pushed}`;
}

/**
 * Plan tipo EXPLAIN: una línea por nodo, con su ubicación y la marca de delegación. El mapa ya viene por id de nodo.
 */
export function explainFor(plan: Plan): CodeView & { nodeLines: Record<string, number[]> } {
  const w = new Writer();
  w.add(EXPLAIN_DIALECT, 'explain-header');
  w.add(`Estrategia: ${plan.strategy === 'integration' ? 'integración (copia en DWH)' : 'federación (consulta en origen)'}`);
  const byId = new Map(plan.nodes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  const walk = (id: string, depth: number) => {
    const n = byId.get(id);
    if (!n || seen.has(id)) return;
    seen.add(id);
    w.add(`${'  '.repeat(depth)}${depth === 0 ? '' : '-> '}${describeNode(n)}`, id);
    for (const input of n.inputs) walk(input, depth + 1);
  };
  walk(plan.root, 0);
  // Nodos que no cuelgan de la raíz (no debería ocurrir con los planes del planificador): se listan igual.
  for (const n of plan.nodes) if (!seen.has(n.id)) walk(n.id, 0);
  if (plan.decisions.length) {
    w.add('');
    w.add('Decisiones del planificador:');
    for (const d of plan.decisions) w.add(`  * ${d}`);
  }
  const v = w.view(EXPLAIN_DIALECT);
  return { ...v, nodeLines: Object.fromEntries(plan.nodes.map((n) => [n.id, v.marks[n.id] ?? []])) };
}

/** Etiqueta semántica de un nodo de plan (para vistas SQL y pandas). */
function semanticKeys(nodeId: string): string[] {
  const m = /^(scan|project|xfer|filter|pagg):(.+)$/.exec(nodeId);
  if (m) {
    const [, kind, rest] = m;
    if (rest === 'fact') return kind === 'filter' ? ['filter'] : ['scan:fact'];
    if (rest === 'dim') return ['scan:dim'];
    return kind === 'filter' ? ['filter', `src:${rest}`] : [`src:${rest}`];
  }
  const l = /^load:(?:scan|xfer|project):(.+)$/.exec(nodeId);
  if (l) return [`load:${l[1]}`];
  if (nodeId.startsWith('load:')) return ['load:all'];
  if (nodeId === 'union') return ['union'];
  if (nodeId === 'join') return ['join'];
  if (nodeId === 'agg') return ['agg'];
  if (nodeId === 'sort') return ['sort'];
  return [];
}

/** Líneas de la vista que corresponden a un nodo (vacío si el nodo no tiene representación en ese formato). */
export function linesForNode(view: CodeView, nodeId: string): number[] {
  if (view.marks[nodeId]) return view.marks[nodeId];
  const keys = semanticKeys(nodeId);
  // Un filtro se ubica en su línea WHERE; si no hay (formato sin filtro), cae al bloque de su fuente.
  const hit = keys.find((k) => view.marks[k]);
  return hit ? [...view.marks[hit]] : [];
}

/** Mapa nodeId → índices de línea para cualquier formato (SQL, pandas o EXPLAIN). */
export function nodeLineMap(view: CodeView, plan: Plan): Record<string, number[]> {
  return Object.fromEntries(plan.nodes.map((n) => [n.id, linesForNode(view, n.id)]));
}
