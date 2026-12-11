/**
 * Redacción (A6, I13): UN ÚNICO punto de salida, `redactResult`, por el que pasa todo resultado de `queryLineage`. El motor
 * y las consultas nunca concatenan valores restringidos en mensajes; aun así este paso:
 *
 *  1. oculta lo que depende de una columna restringida (valores, sumas, claves de fila) según la matriz del rol;
 *  2. barre TODAS las cadenas del resultado (incluido el eco de la consulta) buscando los literales restringidos de las
 *     tablas y los sustituye.
 *
 * Es una demostración pedagógica, no una medida de seguridad: los datos sintéticos viajan en el paquete de la aplicación.
 * El gancho `leakRestricted` desactiva el paso (mutación focalizada).
 */
import type { DatasetId, Role } from '../contract';
import { KEY_COLUMNS, lookupOf, measureColumnOf, tableOf } from './datasets';
import { classificationOf, effectiveClassification, visibilityOfColumn } from './policy';
import { visibilityFor } from '../contract';
import { isCacheable } from '../graph/adjacency';
import type { CellState, ContributionsResult, ImpactItem, ImpactResult, LineageData, LineageQuery, LineageResult, PipelineRun, QueryHooks, RootCauseResult, ValueRef, ValueView } from '../types';

export const REDACTED = '[restringido]';
/** Longitud mínima de un literal restringido para barrerlo en cadenas (evita sustituir fragmentos triviales). */
const MIN_LITERAL = 4;
const MAX_LITERALS = 20_000;

/** Máscara del auditor: oculta todo salvo los cuatro últimos caracteres (nunca el valor completo). */
export function maskText(value: string | number | null): string {
  const s = value === null ? '' : String(value);
  if (s.length <= 4) return '•'.repeat(Math.max(s.length, 1));
  return '•••••' + s.slice(-4);
}

/** Resuelve el valor de una celda por referencia y rol (`null` si la referencia no existe). Nunca devuelve el original si no es visible. */
export function resolveValue(run: PipelineRun, ref: ValueRef, role: Role): ValueView | null {
  const v = lookupOf(run).versionByKey.get(`${ref.dataset}@${ref.version}`);
  const rows = tableOf(run, ref.dataset, ref.version);
  if (!v || !rows) return null;
  const col = v.schema.indexOf(ref.column);
  if (col < 0 || !Number.isInteger(ref.ordinal) || ref.ordinal < 1 || ref.ordinal > rows.length) return null;
  const value = rows[ref.ordinal - 1][col];
  const vis = visibilityFor(classificationOf(run, ref.dataset, ref.column), role);
  if (vis === 'visible') return { visibility: 'visible', value };
  if (vis === 'masked') return { visibility: 'masked', text: maskText(value) };
  return { visibility: 'hidden' };
}

function computeLiterals(run: PipelineRun): readonly string[] {
  const eff = effectiveClassification(run);
  const out = new Set<string>();
  for (const v of run.versions) {
    const rows = tableOf(run, v.dataset, v.version);
    if (!rows) continue;
    v.schema.forEach((col, i) => {
      if (eff.get(`${v.dataset}.${col}`) !== 'restricted') return;
      for (const r of rows) {
        const x = r[i];
        if (typeof x === 'string' && x.length >= MIN_LITERAL && out.size < MAX_LITERALS) out.add(x);
      }
    });
  }
  return [...out].sort((a, b) => b.length - a.length || (a < b ? -1 : 1));
}
const litCache = new WeakMap<PipelineRun, readonly string[]>();
function restrictedLiterals(run: PipelineRun): readonly string[] {
  if (!isCacheable(run)) return computeLiterals(run);
  let l = litCache.get(run);
  if (!l) {
    l = computeLiterals(run);
    litCache.set(run, l);
  }
  return l;
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Copia profunda iterativa-segura (profundidad acotada por la forma de los resultados) que barre las cadenas. */
function scrubStrings<T>(value: T, re: RegExp | null): T {
  if (re === null) return value;
  const walk = (x: unknown, depth: number): unknown => {
    if (typeof x === 'string') return x.replace(re, REDACTED);
    if (depth > 64 || typeof x !== 'object' || x === null) return x;
    if (Array.isArray(x)) return x.map((y) => walk(y, depth + 1));
    const o: Record<string, unknown> = {};
    for (const [k, y] of Object.entries(x)) o[k.replace(re, REDACTED)] = walk(y, depth + 1);
    return o;
  };
  return walk(value, 0) as T;
}

const hiddenState = (): CellState => ({ kind: 'unavailable', reason: 'restringido' });

function redactContributions(run: PipelineRun, d: ContributionsResult, role: Role): ContributionsResult {
  const colVisible = visibilityOfColumn(run, d.cell.dataset, d.cell.column, role) === 'visible';
  const keyCol = KEY_COLUMNS[d.cell.dataset];
  const rowKeyVisible = keyCol === undefined || visibilityOfColumn(run, d.cell.dataset, keyCol, role) === 'visible';
  const cell = rowKeyVisible ? d.cell : { ...d.cell, rowKey: REDACTED };
  const keyOk = (ds: DatasetId): boolean => {
    const k = KEY_COLUMNS[ds];
    return k === undefined || visibilityOfColumn(run, ds, k, role) === 'visible';
  };
  if (!colVisible) {
    const t = d.truncation;
    return {
      ...d,
      cell,
      value: hiddenState(),
      contributions: [],
      reconstruction: { kind: 'not-evaluable', reason: 'la columna es restringida para este rol', brokenAt: null },
      truncation: { ...t, shownNodes: 0, hiddenNodes: t.totalNodes },
    };
  }
  return { ...d, cell, contributions: d.contributions.map((c) => (keyOk(c.source.dataset) ? c : { ...c, source: { ...c.source, key: REDACTED } })) };
}

function redactImpact(run: PipelineRun, d: ImpactResult, role: Role): ImpactResult {
  const fix = (it: ImpactItem): ImpactItem => {
    if (!it.change || !it.node.dataset) return it;
    const v = lookupOf(run).latest.get(it.node.dataset);
    const m = v ? measureColumnOf(v.schema) : null;
    return m !== null && visibilityOfColumn(run, it.node.dataset, m, role) !== 'visible' ? { ...it, change: { ...it.change, before: hiddenState(), after: hiddenState() } } : it;
  };
  const map = (l: readonly ImpactItem[] | undefined): readonly ImpactItem[] | undefined => l?.map(fix);
  return { ...d, potential: d.potential.map(fix), effective: map(d.effective), reachableUnchanged: map(d.reachableUnchanged), falseNegatives: map(d.falseNegatives) };
}

function redactRootCause(run: PipelineRun, d: RootCauseResult, role: Role, query: LineageQuery): RootCauseResult {
  if (query.kind !== 'rootCause') return d;
  const visible = visibilityOfColumn(run, query.cell.dataset, query.cell.column, role) === 'visible';
  return visible ? d : { ...d, candidates: [], totalCandidates: 0, truncated: false, alignment: 'none' };
}

function redactData(run: PipelineRun, data: LineageData, query: LineageQuery, role: Role): LineageData {
  switch (query.kind) {
    case 'contributions':
      return redactContributions(run, data as ContributionsResult, role);
    case 'impact':
      return redactImpact(run, data as ImpactResult, role);
    case 'rootCause':
      return redactRootCause(run, data as RootCauseResult, role, query);
    default:
      return data;
  }
}

/** Redacta el eco de la consulta: el valor de un `set-cell` sobre una columna restringida y el `expected` de una celda restringida. */
function redactQuery(run: PipelineRun, q: LineageQuery, role: Role): LineageQuery {
  if (q.kind === 'impact' && q.change.kind === 'set-cell') {
    const ds: DatasetId = q.change.source === 'ventas' ? 'ventas.transacciones' : 'crm.clientes';
    if (visibilityOfColumn(run, ds, q.change.column, role) !== 'visible') return { ...q, change: { ...q.change, value: REDACTED } };
  }
  if (q.kind === 'rootCause' && q.expected !== undefined && visibilityOfColumn(run, q.cell.dataset, q.cell.column, role) !== 'visible') {
    const { expected: _drop, ...rest } = q;
    void _drop;
    return rest;
  }
  return q;
}

/** Único punto de salida de los resultados. `custodio` ve todo; con `hooks.leakRestricted` el paso se omite (mutación). */
export function redactResult<D extends LineageData>(result: LineageResult<D>, run: PipelineRun, role: Role, hooks?: QueryHooks): LineageResult<D> {
  if (hooks?.leakRestricted === true) return result;
  if (role === 'custodio') return result;
  const lits = restrictedLiterals(run);
  const re = lits.length === 0 ? null : new RegExp(lits.map(escapeRe).join('|'), 'g');
  if (result.status !== 'ok') return scrubStrings(result, re);
  const query = redactQuery(run, result.query, role);
  const data = redactData(run, result.data, result.query, role) as D;
  return scrubStrings({ status: 'ok', query, data }, re) as LineageResult<D>;
}
