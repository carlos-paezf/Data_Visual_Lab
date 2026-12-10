/**
 * Contribuciones a una celda (I1, I2, I5) y reconstrucción de la cadena de procedencia.
 *
 * `buildChain` sube desde la fila de la celda por la procedencia por fila (solo bit `VALUE` y solo desde los datasets que
 * el linaje de COLUMNA de la medida declara como entrada), acumulando la multiplicidad por camino. Se detiene en el primer
 * dataset del nivel pedido (`silver`, `raw` o `source`). Reglas:
 *
 *  - Cada salto exige procedencia presente Y aristas de columna `confirmed` hacia esa salida; si no, la cadena está rota
 *    y la reconstrucción es `not-evaluable` con el primer eslabón roto (nunca se fuerza, I1).
 *  - Las filas rechazadas, duplicadas y huérfanas NO contribuyen: salen aparte en `related` (I2). Solo la multiplicidad
 *    declarada de un join (fan-out) hace que una fila aporte más de una vez (`multiplicity > 1`).
 *  - `Σ valor × multiplicidad` se compara con el valor de la celda: `exact` o `mismatch`.
 *  - Medida: SUM si la columna de origen es numérica; COUNT si no lo es (cada fila aporta 1).
 */
import { DATASET_KIND_OF, ROW_ROLE, SINGLE_ROW_KEY } from '../contract';
import type { DatasetId, EdgeRole, LinkStatus } from '../contract';
import { formatRecordId, formatVersionNodeId, isDatasetId, isPositiveInt } from '../ids';
import { getGraphIndex } from '../graph/adjacency';
import type { LayerIndex } from '../graph/adjacency';
import { nodeFor } from '../graph/nodes';
import { checkedAdd, checkedMul } from '../../../../shared/numeric';
import type { CellRef, CellState, Contribution, ContributionsResult, LineageNode, LineageQuery, LineageResult, NodeId, PipelineRun, RecordRef, Truncation } from '../types';
import { lookupOf, tableOf, versionKeys } from './datasets';
import type { VersionPlan } from './asOf';
import { resolveAsOf } from './asOf';
import { invalid } from './graphQueries';
import type { ResolvedContext } from './policy';

export type ChainLevel = 'silver' | 'raw' | 'source';
const STOP_KIND: Readonly<Record<ChainLevel, 'silver' | 'raw' | 'source'>> = { silver: 'silver', raw: 'raw', source: 'source' };
const STATUS_ORDER: readonly LinkStatus[] = ['unknown', 'inferred', 'declared', 'confirmed'];
const MAX_HOPS = 12;

export interface CellResolved {
  readonly dataset: DatasetId;
  readonly version: number;
  /** Ordinal 1-based de la fila, o `null` si la fila no existe (celda ausente). */
  readonly ordinal: number | null;
  readonly column: string;
  readonly columnIndex: number;
  readonly state: CellState;
  readonly key: string;
}

export type CellOutcome =
  | { readonly ok: true; readonly cell: CellResolved }
  | { readonly ok: false; readonly status: 'invalid' | 'not-evaluable'; readonly reason: string };

/** Valida y resuelve una celda en la versión que fija el plan (o la explícita de la celda). Nunca lanza. */
export function resolveCell(run: PipelineRun, cell: CellRef, plan: VersionPlan): CellOutcome {
  if (typeof cell !== 'object' || cell === null || !isDatasetId(cell.dataset)) return { ok: false, status: 'invalid', reason: 'el dataset de la celda no es válido' };
  if (typeof cell.rowKey !== 'string' || typeof cell.column !== 'string') return { ok: false, status: 'invalid', reason: 'la clave de fila y la columna deben ser cadenas' };
  if (cell.version !== undefined && !isPositiveInt(cell.version)) return { ok: false, status: 'invalid', reason: 'la versión de la celda no es válida' };
  const version = cell.version ?? plan.versionOf.get(cell.dataset);
  if (version === undefined) return { ok: false, status: 'not-evaluable', reason: 'el dataset no tenía ninguna versión en ese momento' };
  const v = lookupOf(run).versionByKey.get(`${cell.dataset}@${version}`);
  const rows = tableOf(run, cell.dataset, version);
  if (!v || !rows) return { ok: false, status: 'not-evaluable', reason: 'la versión de la celda no existe' };
  const columnIndex = v.schema.indexOf(cell.column);
  if (columnIndex < 0) return { ok: false, status: 'invalid', reason: 'la columna no existe en esa versión' };
  const keys = versionKeys(run, v);
  const i = keys.indexOf(cell.rowKey);
  if (i < 0) return { ok: true, cell: { dataset: cell.dataset, version, ordinal: null, column: cell.column, columnIndex, state: { kind: 'absent', reason: 'no-group-rows' }, key: cell.rowKey } };
  const raw = rows[i][columnIndex];
  const state: CellState = typeof raw === 'number' && Number.isSafeInteger(raw) ? { kind: 'value', value: raw } : { kind: 'unavailable', reason: 'la celda no es un entero seguro' };
  return { ok: true, cell: { dataset: cell.dataset, version, ordinal: i + 1, column: cell.column, columnIndex, state, key: keys[i] } };
}

interface Closure {
  /** Columnas alcanzadas aguas arriba (por aristas de valor de columna), por dataset. */
  readonly cols: ReadonlyMap<DatasetId, ReadonlySet<string>>;
  /** Datasets de entrada admitidos para el salto que produce cada dataset. */
  readonly inputs: ReadonlyMap<DatasetId, ReadonlySet<DatasetId>>;
  /** Estado más débil de las aristas que llegan a cada dataset dentro de la clausura. */
  readonly hop: ReadonlyMap<DatasetId, number>;
}

function columnClosure(layer: LayerIndex, startId: string): Closure | null {
  const s = layer.nodeIndex.get(startId);
  if (s === undefined) return null;
  const g = layer.csr;
  const seen = new Uint8Array(g.n);
  seen[s] = 1;
  const queue = [s];
  const cols = new Map<DatasetId, Set<string>>();
  const inputs = new Map<DatasetId, Set<DatasetId>>();
  const hop = new Map<DatasetId, number>();
  const addCol = (n: LineageNode): void => {
    if (!n.dataset || n.column === undefined) return;
    const set = cols.get(n.dataset);
    if (set) set.add(n.column);
    else cols.set(n.dataset, new Set([n.column]));
  };
  addCol(layer.nodes[s]);
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi];
    for (let i = g.inStart[u]; i < g.inStart[u + 1]; i++) {
      const e = layer.edges[g.inEdges[i]];
      if (e.kind !== 'value' || e.level !== 'column') continue;
      const from = g.edgeFrom[g.inEdges[i]];
      const to = layer.nodes[u];
      const src = layer.nodes[from];
      if (!to.dataset || !src.dataset) continue;
      const rank = STATUS_ORDER.indexOf(e.status);
      hop.set(to.dataset, Math.min(hop.get(to.dataset) ?? 3, rank));
      const ins = inputs.get(to.dataset);
      if (ins) ins.add(src.dataset);
      else inputs.set(to.dataset, new Set([src.dataset]));
      if (seen[from] === 0) {
        seen[from] = 1;
        addCol(src);
        queue.push(from);
      }
    }
  }
  return { cols, inputs, hop };
}

export interface SourceAgg {
  readonly dataset: DatasetId;
  readonly version: number;
  readonly ordinal: number;
  readonly mult: number;
  /** Camino desde la fila de origen hasta la celda (ids de registro). */
  readonly via: readonly NodeId[];
}
export interface Related {
  readonly id: NodeId;
  readonly relation: EdgeRole;
}
export interface Chain {
  readonly level: ChainLevel;
  readonly sources: readonly SourceAgg[];
  readonly srcColumn: string;
  readonly measure: 'sum' | 'count';
  readonly related: readonly Related[];
}
export type ChainOutcome = { readonly ok: true; readonly chain: Chain } | { readonly ok: false; readonly reason: string; readonly brokenAt: NodeId | null };

export interface ChainOptions {
  readonly naive: boolean;
  readonly includeInformative: boolean;
}

const verNode = (ds: DatasetId, version: number): NodeId => formatVersionNodeId({ dataset: ds, version });

export function buildChain(run: PipelineRun, cell: CellResolved, level: ChainLevel, plan: VersionPlan, opts: ChainOptions): ChainOutcome {
  if (cell.ordinal === null) return { ok: false, reason: 'la celda está ausente: no hay filas que la produzcan', brokenAt: null };
  const idx = getGraphIndex(run);
  const colId = `col:${cell.dataset}.${cell.column}`;
  const closure = columnClosure(idx.structural, colId);
  if (closure === null) return { ok: false, reason: 'la columna no tiene linaje de columna en el grafo', brokenAt: null };
  const stopKind = STOP_KIND[level];
  const stopSet = new Set<DatasetId>([...closure.cols.keys()].filter((d) => DATASET_KIND_OF[d] === stopKind));
  if (stopSet.size === 0) return { ok: false, reason: 'el linaje de columna no llega al nivel pedido', brokenAt: null };

  type Node = { ds: DatasetId; v: number; o: number; mult: number; via: NodeId[] };
  const keyOf = (n: { ds: DatasetId; v: number; o: number }): string => `${n.ds}@${n.v}#${n.o}`;
  const mk = (ds: DatasetId, v: number, o: number, mult: number, below: readonly NodeId[]): Node => ({ ds, v, o, mult, via: [formatRecordId({ dataset: ds, version: v, ordinal: o }), ...below] });
  const start = mk(cell.dataset, cell.version, cell.ordinal, 1, []);
  const terminal = new Map<string, Node>();
  let frontier = new Map<string, Node>();
  const addTo = (m: Map<string, Node>, n: Node): boolean => {
    const k = keyOf(n);
    const cur = m.get(k);
    if (!cur) {
      m.set(k, n);
      return true;
    }
    const sum = checkedAdd(cur.mult, n.mult);
    if (!sum.ok) return false;
    cur.mult = sum.value;
    return true;
  };
  if (stopSet.has(start.ds)) terminal.set(keyOf(start), start);
  else frontier.set(keyOf(start), start);

  const related = new Map<string, Related>();
  const visitedProv = new Set<object>();
  for (let hops = 0; frontier.size > 0; hops++) {
    if (hops >= MAX_HOPS) return { ok: false, reason: 'la cadena supera la profundidad máxima', brokenAt: null };
    const next = new Map<string, Node>();
    for (const node of frontier.values()) {
      const status = closure.hop.get(node.ds);
      const provs = idx.prov.byOutput.get(`${node.ds}@${node.v}`);
      if (status !== 3 || !provs || provs.length === 0) {
        return { ok: false, reason: status !== 3 && provs ? 'un eslabón del linaje de columna no está confirmado' : 'falta la procedencia por fila de este eslabón', brokenAt: verNode(node.ds, node.v) };
      }
      const P = provs[0];
      const allowed = closure.inputs.get(node.ds) ?? new Set<DatasetId>();
      const i = node.o - 1;
      if (i < 0 || i + 1 >= P.offsets.length) return { ok: false, reason: 'la procedencia por fila no cubre la fila pedida', brokenAt: verNode(node.ds, node.v) };
      for (let j = P.offsets[i]; j < P.offsets[i + 1]; j++) {
        const inRef = P.inputs[P.slots[j]];
        if (!allowed.has(inRef.dataset) || (P.roleMasks[j] & ROW_ROLE.VALUE) === 0) continue;
        const version = opts.naive ? (plan.versionOf.get(inRef.dataset) ?? inRef.version) : inRef.version;
        const child = mk(inRef.dataset, version, P.ordinals[j], node.mult, node.via);
        if (!addTo(stopSet.has(inRef.dataset) ? terminal : next, child)) return { ok: false, reason: 'la multiplicidad supera el entero seguro', brokenAt: null };
      }
      if (!visitedProv.has(P)) {
        visitedProv.add(P);
        P.dispositions.forEach((col, slot) => {
          const inRef = P.inputs[slot];
          if (!allowed.has(inRef.dataset)) return;
          col.forEach((d, k) => {
            if (d.kind === 'passed' || d.kind === 'failed' || d.kind === 'skipped') return;
            const id = formatRecordId({ dataset: inRef.dataset, version: inRef.version, ordinal: k + 1 });
            const relation: EdgeRole = d.kind === 'rejected' ? 'rejected-by' : d.kind === 'duplicate' ? 'duplicate-of' : 'orphan-of';
            related.set(id, { id, relation });
            // Gancho de mutación: seguir las relaciones informativas como si fueran de valor (viola I2).
            if (opts.includeInformative) addTo(stopSet.has(inRef.dataset) ? terminal : next, mk(inRef.dataset, inRef.version, k + 1, node.mult, node.via));
          });
        });
      }
    }
    frontier = next;
  }

  // Valores de las filas de origen.
  const stopDs = [...terminal.values()].map((n) => n.ds)[0];
  const colSet = stopDs ? closure.cols.get(stopDs) : undefined;
  const srcColumn = colSet ? [...colSet].sort()[0] : undefined;
  if (stopDs === undefined || srcColumn === undefined) return { ok: false, reason: 'no hay filas de origen en ese nivel', brokenAt: null };
  let numeric = 0;
  let other = 0;
  for (const n of terminal.values()) {
    const v = lookupOf(run).versionByKey.get(`${n.ds}@${n.v}`);
    const rows = tableOf(run, n.ds, n.v);
    const c = v ? v.schema.indexOf(srcColumn) : -1;
    const cellv = rows && c >= 0 && n.o >= 1 && n.o <= rows.length ? rows[n.o - 1][c] : undefined;
    if (typeof cellv === 'number') numeric++;
    else other++;
  }
  if (numeric > 0 && other > 0) return { ok: false, reason: 'la columna de origen mezcla números y otros valores: no es una medida aditiva', brokenAt: null };
  const sources: SourceAgg[] = [...terminal.values()].map((n) => ({ dataset: n.ds, version: n.v, ordinal: n.o, mult: n.mult, via: n.via }));
  sources.sort((a, b) => (a.dataset < b.dataset ? -1 : a.dataset > b.dataset ? 1 : a.version - b.version || a.ordinal - b.ordinal));
  return { ok: true, chain: { level, sources, srcColumn, measure: numeric > 0 ? 'sum' : 'count', related: [...related.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) } };
}

/** Valor de la medida de una fila de origen (SUM: el número de la columna; COUNT: 1). `null` si no es un entero seguro. */
export function sourceValue(run: PipelineRun, chain: Chain, s: SourceAgg): number | null {
  if (chain.measure === 'count') return 1;
  const v = lookupOf(run).versionByKey.get(`${s.dataset}@${s.version}`);
  const rows = tableOf(run, s.dataset, s.version);
  const c = v ? v.schema.indexOf(chain.srcColumn) : -1;
  const x = rows && c >= 0 ? rows[s.ordinal - 1]?.[c] : undefined;
  return typeof x === 'number' && Number.isSafeInteger(x) ? x : null;
}

/** Σ valor × multiplicidad con aritmética comprobada; `null` si algún valor no es seguro o la suma desborda. */
export function reconstructSum(run: PipelineRun, chain: Chain): number | null {
  let total = 0;
  for (const s of chain.sources) {
    const v = sourceValue(run, chain, s);
    if (v === null) return null;
    const p = checkedMul(v, s.mult);
    if (!p.ok) return null;
    const t = checkedAdd(total, p.value);
    if (!t.ok) return null;
    total = t.value;
  }
  return total;
}

/** Ciudad del PRIMER registro de CRM de cada cliente (la semántica de find), indexada una vez por tabla: antes era O(clientes) por fila relacionada. */
const ownerIndex = new WeakMap<object, Map<unknown, unknown>>();
function cityOwners(rows: readonly (readonly unknown[])[], kc: number, cc: number): Map<unknown, unknown> {
  let m = ownerIndex.get(rows);
  if (!m) {
    m = new Map();
    for (const r of rows) if (!m.has(r[kc])) m.set(r[kc], r[cc]);
    ownerIndex.set(rows, m);
  }
  return m;
}

/**
 * ¿Esta fila apartada (rechazada, duplicada u huérfana) estaría en el grupo de la celda si hubiera continuado? Las celdas por ciudad
 * (`gold.ventas_ciudad`, `ind.ventas_por_ciudad`) solo se relacionan con filas cuyo cliente es de esa ciudad; una huérfana no tiene
 * cliente en CRM, así que no pertenece a ninguna ciudad. Las celdas de una sola fila (total) se relacionan con todas. Si la fila no
 * trae cliente (otro esquema) no se descarta: no se oculta lo que no se sabe clasificar.
 */
function relatesToCell(run: PipelineRun, cell: { dataset: DatasetId; rowKey: string }, id: NodeId, plan: VersionPlan): boolean {
  if (cell.rowKey === SINGLE_ROW_KEY || (cell.dataset !== 'gold.ventas_ciudad' && cell.dataset !== 'ind.ventas_por_ciudad')) return true;
  const m = /^rec:(.+)@(\d+)#(\d+)$/.exec(id);
  if (!m || !isDatasetId(m[1])) return true;
  const lk = lookupOf(run);
  const v = lk.versionByKey.get(`${m[1]}@${m[2]}`);
  const rows = tableOf(run, m[1], Number(m[2]));
  const col = v ? v.schema.indexOf('cliente') : -1;
  if (!v || !rows || col < 0) return true;
  const client = rows[Number(m[3]) - 1]?.[col];
  // La versión de CRM es la que leyó la ejecución consultada (as of), no la última: si no, un cambio posterior de ciudad reasigna la fila.
  const crmVersion = plan.versionOf.get('crm.clientes');
  const crm = crmVersion === undefined ? lk.latest.get('crm.clientes') : (lk.versionByKey.get(`crm.clientes@${crmVersion}`) ?? lk.latest.get('crm.clientes'));
  const crmRows = crm ? tableOf(run, 'crm.clientes', crm.version) : null;
  if (!crm || !crmRows) return true;
  const kc = crm.schema.indexOf('cliente');
  const cc = crm.schema.indexOf('ciudad');
  if (kc < 0 || cc < 0) return true;
  const owner = cityOwners(crmRows, kc, cc);
  return client !== undefined && owner.has(client) && owner.get(client) === cell.rowKey;
}

export const MAX_PAGE_SIZE = 10_000;

function recordRefOf(run: PipelineRun, s: SourceAgg): RecordRef {
  const v = lookupOf(run).versionByKey.get(`${s.dataset}@${s.version}`);
  const key = v ? (versionKeys(run, v)[s.ordinal - 1] ?? '') : '';
  return { dataset: s.dataset, version: s.version, ordinal: s.ordinal, key };
}

function emptyTruncation(): Truncation {
  return { totalNodes: 0, shownNodes: 0, hiddenNodes: 0, totalEdges: 0, shownEdges: 0, hiddenEdges: 0, atDepth: null };
}

export function runContributions(run: PipelineRun, q: Extract<LineageQuery, { kind: 'contributions' }>, ctx: ResolvedContext): LineageResult<ContributionsResult> {
  if (q.level !== undefined && q.level !== 'silver' && q.level !== 'raw') return invalid('`level` debe ser silver o raw');
  const page = q.page ?? { cursor: 0, size: ctx.limits.maxNodes };
  if (typeof page !== 'object' || page === null || !Number.isSafeInteger(page.cursor) || page.cursor < 0 || !isPositiveInt(page.size) || page.size > MAX_PAGE_SIZE) return invalid('la paginación debe tener un cursor entero ≥ 0 y un tamaño entero ≥ 1');
  const asOf = resolveAsOf(run, q.asOf, ctx.resolution);
  if (!asOf.ok) return invalid(asOf.reason);
  const resolved = resolveCell(run, q.cell, asOf.plan);
  if (!resolved.ok) return resolved.status === 'invalid' ? invalid(resolved.reason) : { status: 'not-evaluable', reason: resolved.reason };
  const cell = resolved.cell;
  const echo: CellRef = { dataset: cell.dataset, rowKey: q.cell.rowKey, column: cell.column, version: cell.version };
  const base = (reconstruction: ContributionsResult['reconstruction']): ContributionsResult => ({ cell: echo, value: cell.state, contributions: [], distinctSources: 0, reconstruction, related: [], truncation: emptyTruncation() });
  if (cell.state.kind !== 'value') return { status: 'ok', query: q, data: base({ kind: 'not-evaluable', reason: cell.state.kind === 'absent' ? 'la celda está ausente: no hay filas que la produzcan' : 'la celda no es una medida numérica', brokenAt: null }) };

  const opts: ChainOptions = { naive: ctx.resolution === 'naive-latest', includeInformative: ctx.hooks.includeInformativeInContributions === true };
  const levels: ChainLevel[] = q.level ? [q.level] : ['raw', 'silver'];
  let outcome: ChainOutcome | null = null;
  for (const l of levels) {
    const o = buildChain(run, cell, l, asOf.plan, opts);
    // Sin nivel pedido, el primer fallo informado es el del nivel MÁS SUPERFICIAL (el primer eslabón roto desde la celda).
    if (o.ok || outcome === null || l === 'silver') outcome = o;
    if (o.ok) break;
  }
  if (outcome === null || !outcome.ok) return { status: 'ok', query: q, data: base({ kind: 'not-evaluable', reason: outcome === null ? 'sin cadena' : outcome.reason, brokenAt: outcome === null ? null : outcome.brokenAt }) };

  const chain = outcome.chain;
  const sum = reconstructSum(run, chain);
  const all: Contribution[] = [];
  for (const s of chain.sources) {
    all.push({ source: recordRefOf(run, s), via: s.via, value: sourceValue(run, chain, s) ?? 0, multiplicity: s.mult, status: 'confirmed' });
  }
  const reconstruction: ContributionsResult['reconstruction'] = sum === null ? { kind: 'not-evaluable', reason: 'la suma no es un entero seguro', brokenAt: null } : sum === cell.state.value ? { kind: 'exact', sum, level: chain.level === 'raw' ? 'raw' : 'silver' } : { kind: 'mismatch', sum, expected: cell.state.value };
  const shown = all.slice(page.cursor, page.cursor + page.size);
  const rel: { node: LineageNode; relation: EdgeRole }[] = [];
  for (const r of chain.related) {
    if (!relatesToCell(run, { dataset: cell.dataset, rowKey: q.cell.rowKey }, r.id, asOf.plan)) continue;
    const n = nodeFor(r.id);
    if (n) rel.push({ node: n, relation: r.relation });
  }
  const relShown = rel.slice(0, ctx.limits.maxNodes);
  const data: ContributionsResult = {
    cell: echo,
    value: cell.state,
    contributions: shown,
    distinctSources: all.length,
    reconstruction,
    related: relShown,
    truncation: { totalNodes: all.length, shownNodes: shown.length, hiddenNodes: all.length - shown.length, totalEdges: rel.length, shownEdges: relShown.length, hiddenEdges: rel.length - relShown.length, atDepth: null },
  };
  return { status: 'ok', query: q, data };
}
