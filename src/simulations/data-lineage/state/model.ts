/**
 * Modelos de vista (funciones PURAS de la ejecución, la selección, el rol y la posición; sin React).
 *
 * Reglas que las pruebas fijan (`tests/dl-c-view.test.ts`):
 *  - I15 · plan = evidencia: las aristas del modelo de grafo son un subconjunto de las del resultado de `queryLineage`, con el mismo estado
 *    y los mismos motivos, y en la última posición son exactamente ese conjunto. La interfaz no dibuja ni afirma nada que el motor no emitiera.
 *  - I9 · saltar da el mismo modelo que avanzar: la posición solo filtra por prefijo (`seq ≤ k`), nunca acumula estado.
 *  - Nunca ocultar sin contar: lo que el recorrido no muestra se cuenta aparte (`hiddenByDepth`, `hiddenByBudget`, `pendingEdges`).
 *  - Todo valor de celda pasa por `resolveValue` del dominio con el rol vigente.
 */
import {
  DATASET_IDS, DATASET_KIND_OF, REASON_ES, STATUS_ES, formatColumnId, formatRecordId, formatTableId, isDatasetId, lookupOf, resolveValue, rowKeys,
  type CellRef, type CellState, type Classification, type Disposition, type DatasetId, type EdgeKind, type EdgeRole, type LineageEdge, type LinkStatus, type NodeId, type Reconstruction, type Role, type ValueView,
} from '../domain';
import { bearsValue, NODE_TONE_LABEL, qual, shortName, transformationLabel, type NodeTone } from '../content/format';
import { edgeSeq, lineage, nodeTone, type TraceRun } from './runs';

export type Direction = 'upstream' | 'downstream';
export const DEPTHS: readonly (number | null)[] = [1, 2, 3, null];

export interface GraphSelection {
  /** Nodo de partida (`tbl:…` o `rule:…`). Con `scope: 'all'` no se usa. */
  readonly node: string;
  readonly direction: Direction;
  /** Profundidad máxima (1–3) o `null` para todo el recorrido. */
  readonly depth: number | null;
  /** `node`: recorrido desde el nodo. `all`: el grafo completo de tablas, desde los consumidores hacia atrás. */
  readonly scope: 'node' | 'all';
}

export interface ViewNode {
  readonly id: string;
  readonly label: string;
  /** Nombre corto para el dibujo (sin la capa). */
  readonly name: string;
  readonly tone: NodeTone;
  readonly layer: number;
  readonly row: number;
  /** Distancia al nodo de partida (0 = partida; `null` en el grafo completo). */
  readonly depth: number | null;
  readonly selected: boolean;
  /** Vecinos que el recorrido no muestra detrás de este nodo (solo en el borde de la profundidad). */
  readonly hiddenBeyond: number;
}

export interface ViewEdge {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly kind: EdgeKind;
  readonly role: EdgeRole;
  readonly status: LinkStatus;
  readonly reason: string;
  readonly discrepancy: string | null;
  /** Operaciones que la emitieron (vacío en aristas declaradas o desconocidas). */
  readonly evidence: readonly string[];
  /** La emite la operación del paso activo. */
  readonly active: boolean;
}

export interface PathLine { readonly terminal: string; readonly nodeIds: readonly string[]; readonly edgeIds: readonly string[] }

export interface GraphCounts {
  /** Nodos y aristas del resultado de la consulta (independiente de la posición). */
  readonly reachedNodes: number;
  readonly reachedEdges: number;
  /** Los que se dibujan en la posición actual. */
  readonly shownNodes: number;
  readonly shownEdges: number;
  /** Nodos que la profundidad elegida deja fuera del recorrido. */
  readonly hiddenByDepth: number;
  /** Aristas que la profundidad deja fuera (las cuenta el dominio). */
  readonly hiddenEdgesByDepth: number;
  /** Primera profundidad no mostrada (`null` si la profundidad no recorta). */
  readonly atDepth: number | null;
  /** Nodos y aristas que la cota de consulta del dominio dejó fuera (`Truncation`). */
  readonly hiddenByBudget: number;
  /** Aristas del resultado que aún no se emiten en esta posición. */
  readonly pendingEdges: number;
}

export interface GraphModel {
  readonly status: 'ok' | 'invalid' | 'not-evaluable';
  readonly reason: string | null;
  readonly selection: GraphSelection;
  readonly position: number;
  readonly nodes: readonly ViewNode[];
  readonly edges: readonly ViewEdge[];
  /** Nodos y aristas del resultado que la reproducción aún no ha emitido (se dibujan atenuados). NO son un estado del linaje. */
  readonly ghostNodes: readonly ViewNode[];
  readonly ghostEdges: readonly ViewEdge[];
  readonly paths: readonly PathLine[];
  readonly counts: GraphCounts;
  readonly byStatus: Readonly<Record<LinkStatus, number>>;
  readonly cycles: number;
  /** Ids de las aristas del resultado de la consulta (I15). */
  readonly resultEdgeIds: readonly string[];
  readonly layers: number;
  readonly rows: number;
  readonly kindsOfLayer: readonly (readonly NodeTone[])[];
}

const EMPTY_STATUS: Readonly<Record<LinkStatus, number>> = { confirmed: 0, declared: 0, inferred: 0, unknown: 0 };
const MAX_PATH_LINES = 8;

/** Consumidores del grafo (nodos `tbl:` cuyo tipo es `consumer`), en orden estable. */
export function consumerNodes(t: TraceRun): string[] {
  return [...t.layout.layerOf.keys()].filter((id) => id.startsWith('tbl:') && DATASET_KIND_OF[id.slice(4) as DatasetId] === 'consumer').sort();
}
/** Todos los nodos de tabla y de regla del grafo, ordenados por capa y fila (orden de lectura y de teclado). */
export function tableNodes(t: TraceRun): string[] {
  return [...t.layout.layerOf.keys()].sort((a, b) => (t.layout.layerOf.get(a)! - t.layout.layerOf.get(b)!) || (t.layout.rowOf.get(a)! - t.layout.rowOf.get(b)!) || (a < b ? -1 : 1));
}
/** Todas las aristas de tabla del grafo (sin repetir), en orden por id: el recorrido ascendente desde cada consumidor. */
export function wholeTableEdges(t: TraceRun): LineageEdge[] {
  const byId = new Map<string, LineageEdge>();
  for (const c of consumerNodes(t)) {
    const r = lineage(t, { kind: 'upstream', from: c as NodeId, levels: ['table'] }, 'analista');
    if (r.status === 'ok') for (const e of r.data.edges) byId.set(e.id, e);
  }
  return [...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}
export const isGraphNode = (t: TraceRun, id: string): boolean => t.layout.layerOf.has(id);

function emptyGraph(t: TraceRun, selection: GraphSelection, position: number, status: GraphModel['status'], reason: string | null): GraphModel {
  return {
    status, reason, selection, position, nodes: [], edges: [], ghostNodes: [], ghostEdges: [], paths: [], byStatus: EMPTY_STATUS, cycles: 0, resultEdgeIds: [], layers: t.layout.layers, rows: t.layout.rows,
    kindsOfLayer: t.layout.kindsOfLayer,
    counts: { reachedNodes: 0, reachedEdges: 0, shownNodes: 0, shownEdges: 0, hiddenByDepth: 0, hiddenEdgesByDepth: 0, atDepth: null, hiddenByBudget: 0, pendingEdges: 0 },
  };
}

/** Modelo del grafo de tablas en una posición. Nunca lanza: una consulta rechazada produce un modelo vacío con su motivo. */
export function graphModel(t: TraceRun, selection: GraphSelection, role: Role, position: number): GraphModel {
  const at = Math.max(0, Math.min(t.steps.length, Math.trunc(position)));
  const layer = t.layout.layerOf;
  const nodeOfId = new Map<string, { id: string; label: string }>();
  const edgeOfId = new Map<string, LineageEdge>();
  const depthOf = new Map<string, number>();
  let cycles = 0;
  let hiddenByBudget = 0;
  let hiddenByDepth = 0;
  let hiddenEdgesByDepth = 0;
  let atDepth: number | null = null;
  const startId = selection.scope === 'node' ? selection.node : null;

  const queries = selection.scope === 'all'
    ? consumerNodes(t).map((c) => ({ kind: 'upstream' as const, from: c as NodeId, levels: ['table' as const] }))
    : [{ kind: selection.direction, from: selection.node as NodeId, levels: ['table' as const], ...(selection.depth !== null ? { maxDepth: selection.depth } : {}) }];
  if (selection.scope === 'node' && !isGraphNode(t, selection.node)) return emptyGraph(t, selection, at, 'invalid', 'el nodo elegido no pertenece al grafo de tablas');

  for (const q of queries) {
    const r = lineage(t, q, role);
    if (r.status !== 'ok') return emptyGraph(t, selection, at, r.status, r.reason);
    for (const n of r.data.nodes) nodeOfId.set(n.id, { id: n.id, label: n.label });
    for (const e of r.data.edges) edgeOfId.set(e.id, e);
    for (const x of r.data.reached) depthOf.set(x.node.id, Math.min(depthOf.get(x.node.id) ?? Infinity, x.depth));
    cycles += r.data.cycles.length;
    // El truncamiento lo cuenta el dominio (I18). Si el recorte es por profundidad (`atDepth = maxDepth + 1`) se informa como tal;
    // cualquier otro recorte (cota de consulta) va al presupuesto.
    const tr = r.data.truncation;
    const byDepth = selection.scope === 'node' && selection.depth !== null && tr.atDepth === selection.depth + 1;
    if (byDepth) { hiddenByDepth += tr.hiddenNodes; hiddenEdgesByDepth += tr.hiddenEdges; atDepth = tr.atDepth; } else hiddenByBudget += tr.hiddenNodes + tr.hiddenEdges;
  }
  if (startId !== null) depthOf.set(startId, 0);

  const resultEdges = [...edgeOfId.values()];
  const resultEdgeIds = resultEdges.map((e) => e.id as string);

  // Cuántos nodos quedan detrás de CADA nodo de la frontera (la insignia «+n»): el dominio da el total, no el reparto por nodo.
  const hiddenBeyond = new Map<string, number>();
  if (selection.scope === 'node' && selection.depth !== null) {
    const full = lineage(t, { kind: selection.direction, from: selection.node as NodeId, levels: ['table' as const] }, role);
    if (full.status === 'ok') {
      const shown = new Set(nodeOfId.keys());
      const beyond = new Map<string, Set<string>>();
      for (const e of full.data.edges) {
        const near = selection.direction === 'upstream' ? e.to : e.from;
        const far = selection.direction === 'upstream' ? e.from : e.to;
        if (shown.has(near) && !shown.has(far)) beyond.set(near, (beyond.get(near) ?? new Set<string>()).add(far));
      }
      for (const [k, v] of beyond) hiddenBeyond.set(k, v.size);
    }
  }

  const visible = resultEdges.filter((e) => edgeSeq(t, e) <= at);
  const nodeIds = new Set<string>();
  if (startId !== null) nodeIds.add(startId);
  for (const e of visible) { nodeIds.add(e.from); nodeIds.add(e.to); }
  const activeOp = at > 0 && t.run.events[at - 1]?.kind === 'op' ? (t.run.events[at - 1] as { opId: string }).opId : null;

  const viewNode = (id: string): ViewNode => {
    const info = nodeOfId.get(id);
    return {
      id, label: info?.label ?? id, name: id.startsWith('tbl:') ? shortName(id.slice(4)) : (info?.label ?? id).replace(/^Regla\s+/, '').replace(/@\d+$/, ''), tone: nodeTone(id),
      layer: layer.get(id)!, row: t.layout.rowOf.get(id)!, depth: selection.scope === 'node' ? (depthOf.get(id) ?? null) : null,
      selected: id === selection.node, hiddenBeyond: hiddenBeyond.get(id) ?? 0,
    };
  };
  const viewEdge = (e: LineageEdge): ViewEdge => ({
    id: e.id, from: e.from, to: e.to, kind: e.kind, role: e.role, status: e.status, reason: e.reason, discrepancy: e.discrepancy ?? null,
    evidence: e.evidence.map((v) => v.opId), active: activeOp !== null && e.evidence.some((v) => v.opId === activeOp),
  });
  const byLayout = (a: ViewNode, b: ViewNode) => a.layer - b.layer || a.row - b.row;
  const nodes: ViewNode[] = [...nodeIds].filter((id) => layer.has(id)).map(viewNode).sort(byLayout);

  const edges: ViewEdge[] = visible.filter((e) => nodeIds.has(e.from) && nodeIds.has(e.to)).map(viewEdge).sort((a, b) => (a.id < b.id ? -1 : 1));

  // «Pendiente en este paso»: lo que el resultado contiene pero la reproducción aún no emitió. Es una POSICIÓN, no un estado del linaje.
  const pending = resultEdges.filter((e) => edgeSeq(t, e) > at);
  const ghostEdges: ViewEdge[] = pending.map((e) => ({ ...viewEdge(e), active: false })).sort((a, b) => (a.id < b.id ? -1 : 1));
  const ghostIds = new Set<string>();
  for (const e of pending) for (const id of [e.from, e.to]) if (!nodeIds.has(id) && layer.has(id)) ghostIds.add(id);
  const ghostNodes: ViewNode[] = [...ghostIds].map(viewNode).sort(byLayout);

  const byStatus = { ...EMPTY_STATUS } as Record<LinkStatus, number>;
  for (const e of edges) byStatus[e.status]++;

  // Alternativa textual: un camino por extremo del recorrido (solo si todas sus aristas ya son visibles).
  const paths: PathLine[] = [];
  if (startId !== null) {
    const toward = selection.direction === 'upstream' ? 'to' : 'from';
    const hasNext = new Set<string>(resultEdges.map((e) => e[toward] as string));
    const visibleIds = new Set(edges.map((e) => e.id as string));
    const terminals = [...nodeOfId.keys()].filter((id) => id !== startId && !hasNext.has(id) && layer.has(id as NodeId)).sort();
    for (const term of terminals.slice(0, MAX_PATH_LINES)) {
      const r = lineage(t, { kind: 'explainPath', from: (selection.direction === 'upstream' ? term : startId) as NodeId, to: (selection.direction === 'upstream' ? startId : term) as NodeId, maxPaths: 1 }, role);
      const first = r.status === 'ok' ? r.data.paths[0] : undefined;
      if (!first || !first.every((id) => visibleIds.has(id))) continue;
      const ordered = selection.direction === 'upstream' ? [...first].reverse() : [...first];
      const nodeSeq = [startId];
      for (const id of ordered) { const e = edgeOfId.get(id); if (e) nodeSeq.push(selection.direction === 'upstream' ? e.from : e.to); }
      paths.push({ terminal: term, nodeIds: nodeSeq, edgeIds: ordered });
    }
  }

  return {
    status: 'ok', reason: null, selection, position: at, nodes, edges, ghostNodes, ghostEdges, paths, byStatus, cycles, resultEdgeIds,
    layers: t.layout.layers, rows: t.layout.rows, kindsOfLayer: t.layout.kindsOfLayer,
    counts: { reachedNodes: nodeOfId.size, reachedEdges: resultEdges.length, shownNodes: nodes.length, shownEdges: edges.length, hiddenByDepth, hiddenEdgesByDepth, atDepth, hiddenByBudget, pendingEdges: resultEdges.length - visible.length },
  };
}

/** Etiqueta legible de una capa del dibujo: el tipo de nodo más frecuente de esa columna. */
export const layerLabel = (kinds: readonly NodeTone[] | undefined): string => (kinds && kinds.length > 0 ? NODE_TONE_LABEL[kinds[0]] : '');

/* ------------------------------------------------------------------------------------------------------------------ */
/* Inspector de registros                                                                                             */
/* ------------------------------------------------------------------------------------------------------------------ */

export const RECORD_DATASETS: readonly DatasetId[] = ['ventas.transacciones', 'crm.clientes', 'silver.ventas'];
export interface RecordSelection { readonly dataset: DatasetId; readonly ordinal: number }

export interface RecordChoice {
  readonly dataset: DatasetId;
  readonly rows: readonly { readonly ordinal: number; readonly identity: string }[];
}
export type Fate = 'passed' | 'rejected' | 'duplicate' | 'orphan' | 'derived' | 'pending';
export interface EvidenceLine {
  readonly edgeId: string;
  readonly kind: EdgeKind;
  readonly role: EdgeRole;
  readonly status: LinkStatus;
  readonly from: string;
  readonly to: string;
  readonly ops: readonly string[];
  readonly conflict: boolean;
}
export interface RecordColumn { readonly name: string; readonly classification: Classification; readonly view: ValueView }
export interface RecordModel {
  readonly status: 'ok' | 'pending' | 'invalid';
  readonly reason: string | null;
  readonly selection: RecordSelection;
  readonly position: number;
  readonly choices: readonly RecordChoice[];
  readonly version: number | null;
  readonly identity: string | null;
  readonly nodeId: string | null;
  readonly columns: readonly RecordColumn[];
  readonly fate: Fate;
  /** Definición de la regla de validación que se aplica a esta fuente (evidencia: dice la condición, no qué filas rechaza), o 
ull. */
  readonly rule: string | null;
  readonly evidence: readonly EvidenceLine[];
  /** Filas de las fuentes de las que procede una fila derivada (procedencia por justificación). */
  readonly sources: readonly { readonly dataset: DatasetId; readonly ordinal: number; readonly identity: string }[];
  /** Cuántas filas más hay detrás, que el recorrido no lista. */
  readonly reachesSilver: boolean;
}

/** `T001#2`: clave y aparición, para distinguir filas con la misma clave. */
export function identitiesOf(keys: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return keys.map((k) => { const n = (seen.get(k) ?? 0) + 1; seen.set(k, n); return `${k}#${n}`; });
}

/** Opciones de selección: las filas de cada dataset inspeccionable en su última versión. */
export function recordChoices(t: TraceRun): RecordChoice[] {
  const lk = lookupOf(t.run);
  return RECORD_DATASETS.flatMap((dataset) => {
    const v = lk.latest.get(dataset);
    if (!v) return [];
    return [{ dataset, rows: identitiesOf(rowKeys(t.run, v)).map((identity, i) => ({ ordinal: i + 1, identity })) }];
  });
}

const FATE_ROLES: Readonly<Record<string, Fate>> = { 'rejected-by': 'rejected', 'duplicate-of': 'duplicate', 'orphan-of': 'orphan' };

export function recordModel(t: TraceRun, selection: RecordSelection, role: Role, position: number): RecordModel {
  const at = Math.max(0, Math.min(t.steps.length, Math.trunc(position)));
  const choices = recordChoices(t);
  const base = { selection, position: at, choices, version: null, identity: null, nodeId: null, columns: [], fate: 'pending' as Fate, rule: null as string | null, evidence: [], sources: [], reachesSilver: false };
  const choice = choices.find((c) => c.dataset === selection.dataset);
  const row = choice?.rows.find((r) => r.ordinal === selection.ordinal);
  const v = lookupOf(t.run).latest.get(selection.dataset);
  if (!choice || !row || !v) return { ...base, status: 'invalid', reason: 'la fila elegida no existe en esta ejecución' };
  const born = DATASET_KIND_OF[selection.dataset] === 'source' ? 0 : (t.replay.findIndex((s) => s.versions.includes(`${v.dataset}@${v.version}`)));
  if (born < 0 || at < born) return { ...base, status: 'pending', version: v.version, identity: row.identity, reason: `${v.dataset} v${v.version} se crea en el paso ${born < 0 ? '—' : born}` };
  const node = formatRecordId({ dataset: v.dataset, version: v.version, ordinal: row.ordinal }) as string;
  const columns: RecordColumn[] = v.schema.map((name) => ({
    name, classification: v.classification[name] ?? 'internal',
    view: resolveValue(t.run, { dataset: v.dataset, version: v.version, ordinal: row.ordinal, column: name }, role) ?? { visibility: 'hidden' },
  }));
  const isSource = DATASET_KIND_OF[v.dataset] === 'source';
  const q = lineage(t, isSource ? { kind: 'downstream', from: node as NodeId, includeInformative: true } : { kind: 'upstream', from: node as NodeId }, role);
  if (q.status !== 'ok') return { ...base, status: 'ok', version: v.version, identity: row.identity, nodeId: node, columns, reason: q.reason };
  const seen = q.data.edges.filter((e) => edgeSeq(t, e) <= at);
  const label = (id: string) => q.data.nodes.find((n) => n.id === id)?.label ?? id;
  const evidence: EvidenceLine[] = seen.filter((e) => e.kind === 'filter' || e.kind === 'informative').map((e) => ({
    edgeId: e.id, kind: e.kind, role: e.role, status: e.status, from: label(e.from), to: label(e.to), ops: e.evidence.map((x) => x.opId), conflict: e.conflict === true,
  })).sort((a, b) => (a.edgeId < b.edgeId ? -1 : 1));
  const reachesSilver = isSource && seen.some((e) => e.to.startsWith('rec:silver.ventas@') || e.to === 'tbl:silver.ventas' || e.to === 'ver:silver.ventas@1');
  let fate: Fate = 'pending';
  if (!isSource) fate = 'derived';
  else {
    const decided = seen.filter((e) => e.kind === 'informative' && FATE_ROLES[e.role] !== undefined).sort((a, b) => edgeSeq(t, a) - edgeSeq(t, b))[0];
    if (decided) fate = FATE_ROLES[decided.role];
    else if (reachesSilver) fate = 'passed';
  }
  const lk = lookupOf(t.run);
  const sources = isSource ? [] : q.data.nodes.flatMap((n) => {
    const ds = n.dataset;
    if (ds === undefined || n.ordinal === undefined || n.version === undefined || DATASET_KIND_OF[ds] !== 'source') return [];
    const sv = lk.versionByKey.get(`${ds}@${n.version}`);
    const identity = sv ? identitiesOf(rowKeys(t.run, sv))[n.ordinal - 1] : undefined;
    return identity === undefined ? [] : [{ dataset: ds, ordinal: n.ordinal, identity }];
  }).sort((a, b) => (a.dataset < b.dataset ? -1 : a.dataset > b.dataset ? 1 : a.ordinal - b.ordinal));
  // Regla vigente al final de la ejecución: la última set-rule de las épocas (o la inicial). El inspector muestra la última versión de cada dataset.
  const r = t.run.config.epochs.flatMap((e) => e.changes).reduce((acc, c) => (c.kind === 'set-rule' ? c.rule : acc), t.run.config.rule);
  const rule = selection.dataset === 'ventas.transacciones' ? `Regla de validación ${r.id}@${r.version}: ${r.column} ${r.inclusive ? '≥' : '>'} ${r.min}.` : null;
  return { ...base, status: 'ok', reason: null, version: v.version, identity: row.identity, nodeId: node, columns, fate, rule, evidence, sources, reachesSilver };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Contribuciones a una celda                                                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface CellChoice { readonly dataset: DatasetId; readonly rowKey: string; readonly column: string; readonly label: string }
export type CellSelection = Pick<CellRef, 'dataset' | 'rowKey' | 'column'>;

export interface ContributionItem {
  readonly dataset: DatasetId;
  readonly ordinal: number;
  readonly identity: string;
  /** Importe de UNA fila de Silver de esta fuente. */
  readonly amount: number;
  readonly multiplicity: number;
  /** `amount × multiplicity`: lo que aporta a la celda. */
  readonly contribution: number;
  readonly status: LinkStatus;
}
export interface ContributionsModel {
  readonly status: 'ok' | 'pending' | 'invalid' | 'not-evaluable';
  readonly reason: string | null;
  readonly position: number;
  readonly choices: readonly CellChoice[];
  readonly cell: CellSelection;
  readonly version: number | null;
  readonly value: CellState | null;
  readonly items: readonly ContributionItem[];
  /** Σ de las multiplicidades: cuántas veces aportan las filas de origen. */
  readonly contributions: number;
  /** Filas de origen distintas. */
  readonly distinct: number;
  /** Σ de `contribution`; coincide con la reconstrucción si es exacta (I1). */
  readonly sum: number | null;
  readonly reconstruction: Reconstruction | null;
  /** Filas apartadas que habrían contribuido a esta celda: su clave, su relación y el motivo, agrupadas por fila de origen. */
  readonly related: readonly RelatedRow[];
}

export interface RelatedRow {
  /** `T004` o `T001#2`: clave y aparición. */
  readonly identity: string;
  readonly relation: EdgeRole;
  /** Qué le pasó (relación en lenguaje natural). */
  readonly headline: string;
  /** Por qué: regla, fila de la que es duplicado o cliente que falta. */
  readonly reason: string;
  /** Datasets en los que el motor la apartó. */
  readonly where: readonly DatasetId[];
}

export const CELL_COLUMN = 'total_cop';
/** Columna de Gold que cuenta ventas (COUNT): depende de la pertenencia de las filas, no de sus importes. */
export const COUNT_COLUMN = 'n_ventas';

export function cellChoices(t: TraceRun): CellChoice[] {
  const lk = lookupOf(t.run);
  const gold = lk.latest.get('gold.ventas_ciudad');
  const cities = gold ? rowKeys(t.run, gold) : [];
  const count = gold?.schema.includes(COUNT_COLUMN) === true;
  return [
    ...cities.map((c) => ({ dataset: 'gold.ventas_ciudad' as DatasetId, rowKey: c, column: CELL_COLUMN, label: `Gold · ${c}` })),
    ...(count ? cities.map((c) => ({ dataset: 'gold.ventas_ciudad' as DatasetId, rowKey: c, column: COUNT_COLUMN, label: `Gold · ${c} · número de ventas` })) : []),
    ...(lk.latest.has('ind.total_ventas') ? [{ dataset: 'ind.total_ventas' as DatasetId, rowKey: '*', column: CELL_COLUMN, label: 'Indicador · total de ventas' }] : []),
  ];
}

export function contributionsModel(t: TraceRun, selection: CellSelection, role: Role, position: number): ContributionsModel {
  const at = Math.max(0, Math.min(t.steps.length, Math.trunc(position)));
  const choices = cellChoices(t);
  const base = { position: at, choices, cell: selection, version: null, value: null, items: [], contributions: 0, distinct: 0, sum: null, reconstruction: null, related: [] };
  if (!isDatasetId(selection.dataset) || !choices.some((c) => c.dataset === selection.dataset && c.rowKey === selection.rowKey && c.column === selection.column)) {
    return { ...base, status: 'invalid', reason: 'la celda elegida no existe en esta ejecución' };
  }
  const v = lookupOf(t.run).latest.get(selection.dataset);
  const born = v ? t.replay.findIndex((s) => s.versions.includes(`${v.dataset}@${v.version}`)) : -1;
  if (!v || born < 0 || at < born) return { ...base, status: 'pending', version: v?.version ?? null, reason: v && born > 0 ? `${v.dataset} v${v.version} se crea en el paso ${born}` : 'la celda todavía no existe' };
  const r = lineage(t, { kind: 'contributions', cell: { dataset: selection.dataset, rowKey: selection.rowKey, column: selection.column } }, role);
  if (r.status !== 'ok') return { ...base, status: r.status, reason: r.reason, version: v.version };
  const d = r.data;
  const lk = lookupOf(t.run);
  const items: ContributionItem[] = d.contributions.map((c) => {
    const sv = lk.versionByKey.get(`${c.source.dataset}@${c.source.version}`);
    const identity = sv ? identitiesOf(rowKeys(t.run, sv))[c.source.ordinal - 1] : undefined;
    return {
      dataset: c.source.dataset, ordinal: c.source.ordinal, identity: identity ?? `${c.source.key}#?`, amount: c.value, multiplicity: c.multiplicity,
      contribution: c.value * c.multiplicity, status: c.status,
    };
  });
  return {
    ...base, status: 'ok', reason: null, version: v.version, value: d.value, items,
    contributions: items.reduce((a, i) => a + i.multiplicity, 0), distinct: d.distinctSources, sum: items.reduce((a, i) => a + i.contribution, 0),
    reconstruction: d.reconstruction, related: relatedRows(t, d.related.map((x) => ({ id: x.node.id, relation: x.relation }))),
  };
}

/**
 * Filas relacionadas con una celda, con su clave y el motivo que registró la ejecución (disposición de la fila de entrada). Se agrupan
 * por fila de origen (identidad + relación): si el motor la hubiera apartado en varios datasets saldría una sola vez.
 */
function relatedRows(t: TraceRun, related: readonly { id: string; relation: EdgeRole }[]): RelatedRow[] {
  const groups = new Map<string, { row: RelatedRow; where: DatasetId[] }>();
  for (const r of related) {
    const m = /^rec:(.+)@(\d+)#(\d+)$/.exec(r.id);
    if (!m || !isDatasetId(m[1])) continue;
    const dataset = m[1];
    const version = Number(m[2]);
    const ordinal = Number(m[3]);
    const v = lookupOf(t.run).versionByKey.get(`${dataset}@${version}`);
    if (!v) continue;
    const keys = rowKeys(t.run, v);
    const ids = identitiesOf(keys).map((s, i) => (keys.filter((k) => k === keys[i]).length > 1 ? s : keys[i]));
    const identity = ids[ordinal - 1] ?? `fila ${ordinal}`;
    let disposition: Disposition | undefined;
    for (const p of t.run.provenance) {
      const slot = p.inputs.findIndex((i) => i.dataset === dataset && i.version === version);
      const d = slot >= 0 ? p.dispositions[slot]?.[ordinal - 1] : undefined;
      if (d && d.kind !== 'passed') { disposition = d; break; }
    }
    let headline = relationText(r.relation);
    let reason = 'sin motivo registrado';
    if (disposition?.kind === 'rejected') { headline = 'Rechazada'; reason = `no cumple la regla ${disposition.ruleId}@${disposition.ruleVersion}`; }
    else if (disposition?.kind === 'duplicate') { headline = 'Duplicado'; reason = `repite a ${ids[disposition.ofOrdinal - 1] ?? `la fila ${disposition.ofOrdinal}`}, que sí continúa`; }
    else if (disposition?.kind === 'orphan') { headline = 'Huérfana'; reason = `su cliente ${disposition.key} no existe en CRM, así que no tiene ciudad`; }
    const key = `${identity}|${r.relation}`;
    const hit = groups.get(key);
    if (hit) { if (!hit.where.includes(dataset)) hit.where.push(dataset); continue; }
    const where: DatasetId[] = [dataset];
    groups.set(key, { row: { identity, relation: r.relation, headline, reason, where }, where });
  }
  return [...groups.values()].map((g) => g.row).sort((a, b) => (a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0));
}

const relationText = (r: EdgeRole): string => (r === 'rejected-by' ? 'Rechazada' : r === 'duplicate-of' ? 'Duplicado' : r === 'orphan-of' ? 'Huérfana' : 'Relacionada');

export const nodeToneLabel = (id: string): string => NODE_TONE_LABEL[nodeTone(id)];
export { formatTableId };

/* ------------------------------------------------------------------------------------------------------------------ */
/* Metadatos y procedencia de un nodo                                                                                  */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface NodeMetadata {
  readonly id: string;
  readonly dataset: DatasetId | null;
  readonly label: string;
  readonly tone: NodeTone;
  /** El nodo ya existe en la posición actual (la versión se creó o es una fuente). */
  readonly exists: boolean;
  /** Paso en que nace la versión (0 si es una fuente). `null` si no se crea nunca. */
  readonly bornAt: number | null;
  readonly technical: {
    readonly version: number;
    readonly rowCount: number;
    readonly columns: readonly { readonly name: string; readonly classification: Classification }[];
  } | null;
  readonly operational: {
    readonly createdAt: number;
    readonly runId: string | 'source';
    readonly process: string | null;
    readonly status: string | null;
    readonly startedAt: number | null;
    readonly finishedAt: number | null;
    readonly fingerprint: string;
  } | null;
  readonly provenance: {
    readonly runId: string;
    readonly process: string;
    readonly inputs: readonly string[];
    readonly ops: readonly { readonly opId: string; readonly op: string; readonly rowsIn: number; readonly rowsOut: number }[];
  } | null;
  /** Aristas de entrada y de salida del nodo en el grafo de tablas (todas las emitidas hasta el final). */
  readonly inEdges: number;
  readonly outEdges: number;
}

/** Metadatos técnicos, operativos y de procedencia de un nodo de tabla en una posición. Los de negocio los declara el catálogo (contenido). */
export function nodeMetadata(t: TraceRun, id: string, position: number): NodeMetadata | null {
  if (!isGraphNode(t, id)) return null;
  const at = Math.max(0, Math.min(t.steps.length, Math.trunc(position)));
  const tone = nodeTone(id);
  const whole = wholeTableEdges(t);
  let inEdges = 0;
  let outEdges = 0;
  for (const e of whole) { if (e.to === id) inEdges++; if (e.from === id) outEdges++; }
  const base = { id, label: id, tone, inEdges, outEdges, technical: null, operational: null, provenance: null };
  if (!id.startsWith('tbl:')) return { ...base, dataset: null, exists: whole.some((e) => e.from === id && edgeSeq(t, e) <= at), bornAt: null };
  const dataset = id.slice(4) as DatasetId;
  const v = lookupOf(t.run).latest.get(dataset);
  if (!v) return { ...base, dataset, exists: false, bornAt: null };
  const isSource = v.producedBy === 'source';
  const bornAt = isSource ? 0 : t.replay.findIndex((s) => s.versions.includes(`${dataset}@${v.version}`));
  const exists = bornAt >= 0 && at >= bornAt;
  const producer = isSource ? undefined : t.run.runs.find((r) => r.runId === v.producedBy);
  return {
    ...base, dataset, exists, bornAt: bornAt < 0 ? null : bornAt,
    technical: exists ? { version: v.version, rowCount: v.rowCount, columns: v.schema.map((name) => ({ name, classification: v.classification[name] ?? 'internal' })) } : null,
    operational: exists ? {
      createdAt: v.createdAt, runId: v.producedBy, process: producer?.processId ?? null, status: producer?.status ?? null, startedAt: producer?.startedAt ?? null,
      finishedAt: producer?.finishedAt ?? null, fingerprint: v.contentHash,
    } : null,
    provenance: exists && producer ? {
      runId: producer.runId, process: producer.processId, inputs: producer.inputs.map((i) => `${i.dataset} v${i.version}`),
      ops: producer.ops.map((o) => ({ opId: o.opId, op: o.op, rowsIn: o.inputRows, rowsOut: o.outputRows })),
    } : null,
  };
}
/* ------------------------------------------------------------------------------------------------------------------ */
/* Explorador de columnas (capítulos 4, 6 y 8)                                                                        */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface ColumnSelection { readonly dataset: DatasetId; readonly column: string }
export interface ColumnChoice { readonly dataset: DatasetId; readonly columns: readonly string[] }

/** Arista entre columnas con la transformación que expresa y si transporta valor. */
export interface ColumnEdgeRow {
  readonly id: string;
  /** Nombres calificados sin prefijo: `raw.transacciones.importe_cop`. */
  readonly from: string;
  readonly to: string;
  readonly kind: EdgeKind;
  readonly role: EdgeRole;
  /** Copia, renombre, cálculo, agregado, clave, clave de grupo o filtro. */
  readonly transformation: string;
  readonly bearsValue: boolean;
  readonly status: LinkStatus;
}
export interface ColumnHop extends ColumnEdgeRow { readonly depth: number }
export interface ColumnChain {
  readonly hops: readonly ColumnHop[];
  readonly nodes: number;
  /** Columnas en el extremo del recorrido: las fuentes (ascendente) o los últimos consumidores (descendente). */
  readonly ends: readonly string[];
}
export interface ColumnOverviewRow { readonly column: string; readonly classification: Classification; readonly incoming: readonly ColumnEdgeRow[] }
/** Dependencia de TABLA de entrada del dataset elegido (la regla de validación es una de ellas). */
export interface TableDep { readonly id: string; readonly from: string; readonly to: string; readonly kind: EdgeKind; readonly role: EdgeRole; readonly transformation: string; readonly bearsValue: boolean; readonly status: LinkStatus }

export interface ColumnsModel {
  readonly status: 'ok' | 'pending' | 'invalid';
  readonly reason: string | null;
  readonly selection: ColumnSelection;
  readonly position: number;
  readonly choices: readonly ColumnChoice[];
  readonly overview: readonly ColumnOverviewRow[];
  readonly tableDeps: readonly TableDep[];
  readonly incoming: readonly ColumnEdgeRow[];
  readonly outgoing: readonly ColumnEdgeRow[];
  readonly up: ColumnChain;
  readonly down: ColumnChain;
  /** Aristas de columna de los recorridos que aún no se emiten en esta posición. */
  readonly pendingEdges: number;
}

const EMPTY_CHAIN: ColumnChain = { hops: [], nodes: 0, ends: [] };

/** Columnas de cada dataset con versión (su última versión). */
export function columnChoices(t: TraceRun): ColumnChoice[] {
  const lk = lookupOf(t.run);
  return DATASET_IDS.flatMap((dataset) => {
    const v = lk.latest.get(dataset);
    return v && v.schema.length > 0 ? [{ dataset, columns: [...v.schema] }] : [];
  });
}

const colNode = (s: ColumnSelection): string => formatColumnId(s.dataset, s.column) as string;
const toRow = (e: LineageEdge): ColumnEdgeRow => ({
  id: e.id, from: qual(e.from), to: qual(e.to), kind: e.kind, role: e.role, transformation: transformationLabel(e.kind, e.role), bearsValue: bearsValue(e.kind), status: e.status,
});

export function columnsModel(t: TraceRun, selection: ColumnSelection, role: Role, position: number): ColumnsModel {
  const at = Math.max(0, Math.min(t.steps.length, Math.trunc(position)));
  const choices = columnChoices(t);
  const base = { selection, position: at, choices, overview: [], tableDeps: [], incoming: [], outgoing: [], up: EMPTY_CHAIN, down: EMPTY_CHAIN, pendingEdges: 0 };
  const choice = choices.find((c) => c.dataset === selection.dataset);
  const v = lookupOf(t.run).latest.get(selection.dataset);
  if (!choice || !v || !choice.columns.includes(selection.column)) return { ...base, status: 'invalid', reason: 'la columna elegida no existe en esta ejecución' };
  const born = DATASET_KIND_OF[selection.dataset] === 'source' ? 0 : t.replay.findIndex((s) => s.versions.includes(`${v.dataset}@${v.version}`));
  if (born < 0 || at < born) return { ...base, status: 'pending', reason: `${v.dataset} v${v.version} se crea en el paso ${born < 0 ? '—' : born}` };
  let pending = 0;
  const visible = (e: LineageEdge): boolean => {
    if (edgeSeq(t, e) <= at) return true;
    pending++;
    return false;
  };
  const direct = (dataset: DatasetId, column: string): ColumnEdgeRow[] => {
    const r = lineage(t, { kind: 'upstream', from: formatColumnId(dataset, column), levels: ['column'], maxDepth: 1 }, role);
    return r.status === 'ok' ? r.data.edges.filter((e) => e.to === formatColumnId(dataset, column)).filter((e) => edgeSeq(t, e) <= at).map(toRow).sort((a, b) => (a.id < b.id ? -1 : 1)) : [];
  };
  const overview: ColumnOverviewRow[] = v.schema.map((column) => ({ column, classification: v.classification[column] ?? 'internal', incoming: direct(selection.dataset, column) }));
  const node = colNode(selection);

  const chain = (dir: 'upstream' | 'downstream'): { chain: ColumnChain; edges: LineageEdge[] } => {
    const r = lineage(t, { kind: dir, from: node as NodeId, levels: ['column'] }, role);
    if (r.status !== 'ok') return { chain: EMPTY_CHAIN, edges: [] };
    const depthOf = new Map(r.data.reached.map((x) => [x.node.id as string, x.depth]));
    const seen = r.data.edges.filter(visible);
    const hops: ColumnHop[] = seen.map((e) => ({ ...toRow(e), depth: depthOf.get(dir === 'upstream' ? e.from : e.to) ?? 1 })).sort((a, b) => a.depth - b.depth || (a.id < b.id ? -1 : 1));
    const nearEnd = dir === 'upstream' ? 'from' : 'to';
    const farEnd = dir === 'upstream' ? 'to' : 'from';
    const hasMore = new Set(seen.map((e) => e[farEnd] as string));
    const ends = [...new Set(seen.map((e) => e[nearEnd] as string))].filter((id) => !hasMore.has(id)).map(qual).sort();
    return { chain: { hops, nodes: new Set(seen.flatMap((e) => [e.from, e.to])).size, ends }, edges: seen };
  };
  const up = chain('upstream');
  const down = chain('downstream');

  const tbl = formatTableId(selection.dataset) as string;
  const td = isGraphNode(t, tbl) ? lineage(t, { kind: 'upstream', from: tbl as NodeId, levels: ['table'], maxDepth: 1 }, role) : null;
  const tableDeps: TableDep[] = td && td.status === 'ok'
    ? td.data.edges.filter((e) => e.to === tbl && edgeSeq(t, e) <= at).map((e) => ({ id: e.id as string, from: qual(e.from), to: qual(e.to), kind: e.kind, role: e.role, transformation: transformationLabel(e.kind, e.role), bearsValue: bearsValue(e.kind), status: e.status })).sort((a, b) => (a.id < b.id ? -1 : 1))
    : [];

  return {
    status: 'ok', reason: null, selection, position: at, choices, overview, tableDeps,
    incoming: overview.find((o) => o.column === selection.column)?.incoming ?? [],
    outgoing: down.chain.hops.filter((h) => h.depth === 1),
    up: up.chain, down: down.chain, pendingEdges: pending,
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Procesos y ejecuciones (capítulo 9)                                                                                */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface RunSelection { readonly runId: string }
export type RunState = 'pendiente' | 'en curso' | 'terminada';
export interface RunRow {
  readonly runId: string;
  readonly process: string;
  readonly epoch: number;
  /** Estado final registrado por el motor, en español (`exitosa`, `fallida`, `omitida`). */
  readonly status: string;
  /** Motivo registrado cuando la ejecución se omitió o falló (en español), o null. */
  readonly reason: string | null;
  /** Dónde está la reproducción respecto de la ejecución. */
  readonly state: RunState;
  readonly startedAt: number;
  readonly finishedAt: number;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly ops: readonly { readonly opId: string; readonly op: string; readonly rowsIn: number; readonly rowsOut: number }[];
  readonly evidence: boolean;
}
export interface ExecutionEdge {
  readonly id: string;
  readonly role: 'consumed' | 'produced';
  /** `ver:` o `run:` en lenguaje corriente: «crm.clientes v1», «ejecución R1». */
  readonly from: string;
  readonly to: string;
  readonly status: LinkStatus;
}
export interface RunsModel {
  readonly status: 'ok' | 'invalid';
  readonly reason: string | null;
  readonly selection: RunSelection;
  readonly position: number;
  readonly choices: readonly string[];
  readonly rows: readonly RunRow[];
  readonly selected: RunRow | null;
  /** Aristas `execution` de la ejecución elegida visibles en esta posición. */
  readonly edges: readonly ExecutionEdge[];
  /** Nodos `ver:` distintos que tocan las ejecuciones ya iniciadas. */
  readonly versionNodes: number;
  readonly counts: { readonly runs: number; readonly started: number; readonly ended: number };
}

const versionLabel = (id: string): string => {
  const m = /^ver:(.+)@(\d+)$/.exec(id);
  return m ? `${m[1]} v${m[2]}` : id.startsWith('run:') ? `ejecución ${id.slice(4)}` : id;
};

export function runChoices(t: TraceRun): string[] { return t.run.runs.map((r) => r.runId as string); }

export function runsModel(t: TraceRun, selection: RunSelection, role: Role, position: number): RunsModel {
  const at = Math.max(0, Math.min(t.steps.length, Math.trunc(position)));
  const state = t.replay[at];
  const choices = runChoices(t);
  const rows: RunRow[] = t.run.runs.map((r) => ({
    runId: r.runId, process: r.processId, epoch: r.epoch, status: STATUS_ES[r.status] ?? r.status, reason: r.reason ? (REASON_ES[r.reason] ?? r.reason) : null,
    state: state.runsEnded.includes(r.runId) ? 'terminada' : state.runsStarted.includes(r.runId) ? 'en curso' : 'pendiente',
    startedAt: r.startedAt, finishedAt: r.finishedAt,
    inputs: r.inputs.map((i) => `${i.dataset} v${i.version}`), outputs: r.outputs.map((o) => `${o.dataset} v${o.version}`),
    ops: r.ops.map((o) => ({ opId: o.opId, op: o.op, rowsIn: o.inputRows, rowsOut: o.outputRows })), evidence: r.evidencePresent,
  }));
  const base = { selection, position: at, choices, rows, selected: null, edges: [], versionNodes: 0, counts: { runs: rows.length, started: state.runsStarted.length, ended: state.runsEnded.length } };
  const row = rows.find((r) => r.runId === selection.runId);
  if (!row) return { ...base, status: 'invalid', reason: 'la ejecución elegida no existe en esta ejecución del motor' };
  const node = `run:${row.runId}` as NodeId;
  const edgeMap = new Map<string, LineageEdge>();
  for (const dir of ['upstream', 'downstream'] as const) {
    const r = lineage(t, { kind: dir, from: node, levels: ['run'], maxDepth: 1 }, role);
    if (r.status === 'ok') for (const e of r.data.edges) if (e.kind === 'execution') edgeMap.set(e.id, e);
  }
  const started = state.runsStarted.includes(row.runId as never);
  const edges: ExecutionEdge[] = [...edgeMap.values()].filter((e) => {
    if (e.role === 'consumed') return started;
    const m = /^ver:(.+)@(\d+)$/.exec(e.to);
    return m !== null && state.versions.includes(`${m[1]}@${m[2]}`);
  }).map((e) => ({ id: e.id as string, role: e.role as 'consumed' | 'produced', from: versionLabel(e.from), to: versionLabel(e.to), status: e.status })).sort((a, b) => (a.role === b.role ? (a.id < b.id ? -1 : 1) : a.role === 'consumed' ? -1 : 1));
  const touched = new Set<string>();
  for (const r of t.run.runs) if (state.runsStarted.includes(r.runId)) for (const v of [...r.inputs, ...r.outputs]) touched.add(`${v.dataset}@${v.version}`);
  return { ...base, status: 'ok', reason: null, selected: row, edges, versionNodes: touched.size };
}
