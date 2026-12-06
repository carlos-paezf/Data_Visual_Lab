import { ruleById } from './rules';
import type { OpResult, PipelineState, Scenario, Trace } from './types';

/**
 * Linaje con alcance pedagógico: un grafo dirigido de dependencias por capas (fuentes → elementos de origen →
 * operaciones → elementos de destino → indicadores). No es un catálogo de datos.
 */
export type LineageSelection =
  | { type: 'record'; rid: string }
  | { type: 'column'; column: string }
  | { type: 'rule'; ruleId: string }
  | { type: 'table'; table: 'analytics' | 'quarantine' }
  | { type: 'indicator'; id: string };

export type LineageKind = 'source' | 'origin' | 'op' | 'target' | 'indicator';
export interface LineageNode { id: string; kind: LineageKind; label: string; detail: string }
export interface LineageEdge { from: string; to: string }
export interface LineageGraph {
  title: string;
  /** Capas en orden de flujo; cada una, una lista de nodos. */
  layers: readonly (readonly LineageNode[])[];
  edges: readonly LineageEdge[];
  /** Reglas aplicadas, con su versión. */
  rules: readonly { id: string; label: string; version: number }[];
  /** Registros de origen que contribuyen al elemento seleccionado. */
  contributors: readonly string[];
}

const SOURCE_LABEL: Record<string, string> = { web: 'Tienda web (JSON)', pos: 'Tiendas físicas (CSV)', crm: 'CRM: clientes (SQL)', api: 'API de segmentos' };

/** Columnas de la tabla analítica: de qué campos de origen salen y por qué operaciones pasan. */
export const COLUMN_LINEAGE: Record<string, { from: readonly string[]; ops: readonly string[] }> = {
  transaction_id: { from: ['web.order.id', 'pos.id_venta'], ops: ['standardize', 'dedupe', 'check-output'] },
  customer_id: { from: ['web.order.customer.id', 'pos.cod_cliente'], ops: ['standardize', 'check-customer'] },
  amount: { from: ['web.order.total', 'pos.valor'], ops: ['standardize', 'cast-amount', 'check-amount'] },
  date: { from: ['web.order.createdAt', 'pos.fecha'], ops: ['standardize', 'cast-date'] },
  city: { from: ['crm.clientes.city'], ops: ['clean-catalog', 'check-customer', 'enrich'] },
  segment: { from: ['api.segmentos.segment'], ops: ['enrich'] },
};

/** Registros (rid) cuyas filas publicadas alimentan un indicador. */
export function contributorsOf(state: PipelineState, indicator: string): string[] {
  const rows = indicator.startsWith('city:') ? state.target.filter((t) => (t.city ?? '(sin ciudad)') === indicator.slice(5)) : state.target;
  return [...new Set(rows.map((t) => t.rid))];
}

export function lineageOf(scenario: Scenario, trace: Trace, position: number, sel: LineageSelection): LineageGraph {
  const at = Math.max(0, Math.min(trace.states.length - 1, position));
  const state = trace.states[at];
  const ops = trace.ops.slice(0, at).filter((op) => op.status !== 'skipped');
  const nodes = new Map<string, LineageNode>();
  const edges: LineageEdge[] = [];
  const add = (n: LineageNode) => { if (!nodes.has(n.id)) nodes.set(n.id, n); return n.id; };
  const link = (from: string, to: string) => { if (from !== to && !edges.some((e) => e.from === from && e.to === to)) edges.push({ from, to }); };
  const opNode = (op: OpResult) => add({ id: `op:${op.index}`, kind: 'op', label: op.title, detail: op.where });
  const sourceNode = (id: string) => add({ id: `src:${id}`, kind: 'source', label: SOURCE_LABEL[id] ?? id, detail: 'Fuente' });
  const rules = new Map<string, number>();
  const useRule = (id: string | null, version = 1) => { if (id) rules.set(id, Math.max(rules.get(id) ?? 0, version)); };
  let title = '';
  let rids: string[] = [];
  let opFilter: (op: OpResult) => boolean = () => true;

  if (sel.type === 'record') { rids = [sel.rid]; title = `Registro ${sel.rid}`; }
  else if (sel.type === 'indicator') {
    rids = contributorsOf(state, sel.id);
    title = sel.id.startsWith('city:') ? `Ventas de ${sel.id.slice(5)}` : sel.id === 'average' ? 'Promedio por transacción' : 'Valor total de ventas';
  } else if (sel.type === 'table') {
    rids = state.records.filter((r) => (sel.table === 'analytics' ? r.status === 'published' : r.status === 'quarantined')).map((r) => r.rid);
    title = sel.table === 'analytics' ? 'Tabla analytics.ventas' : 'Cuarentena';
  } else if (sel.type === 'rule') {
    rids = state.records.filter((r) => r.issue?.ruleId === sel.ruleId || r.changes.some((c) => c.ruleId === sel.ruleId)).map((r) => r.rid);
    opFilter = (op) => op.ruleId === sel.ruleId || op.changes.some((c) => c.ruleId === sel.ruleId) || op.issues.some((i) => i.issue.ruleId === sel.ruleId);
    title = `Regla: ${ruleById(sel.ruleId).label}`;
  } else {
    const col = COLUMN_LINEAGE[sel.column];
    rids = state.records.filter((r) => r.status === 'published').map((r) => r.rid);
    opFilter = (op) => Boolean(col?.ops.includes(op.of ?? op.kind));
    title = `Columna ${sel.column}`;
  }

  const recs = state.records.filter((r) => rids.includes(r.rid));
  const usesCatalog = sel.type !== 'column' || sel.column === 'city';
  for (const r of recs) {
    const origin = add({ id: `rec:${r.rid}`, kind: 'origin', label: r.rid, detail: `${String(r.values.transaction_id ?? '')} · lote ${r.batchId}` });
    link(sourceNode(r.sourceId), origin);
    let last = origin;
    for (const op of ops.filter((x) => x.affected.includes(r.rid) && opFilter(x) && x.phase !== 'E' && x.kind !== 'land')) {
      const id = opNode(op);
      link(last, id);
      last = id;
      op.changes.filter((c) => c.rid === r.rid).forEach((c) => useRule(c.ruleId, c.ruleVersion));
      useRule(op.ruleId);
    }
    if (r.issue) useRule(r.issue.ruleId, r.issue.ruleVersion);
    const targets = state.target.filter((t) => t.rid === r.rid);
    if (targets.length) {
      for (const t of targets) {
        const tn = add({ id: `tgt:${t.targetId}`, kind: 'target', label: t.targetId, detail: `${t.transaction_id} · ${t.city ?? 'sin ciudad'}` });
        link(last, tn);
        if (state.aggregates) {
          link(tn, add({ id: `ind:city:${t.city ?? '(sin ciudad)'}`, kind: 'indicator', label: `Ventas de ${t.city ?? '(sin ciudad)'}`, detail: 'Agregado por ciudad' }));
          link(tn, add({ id: 'ind:total', kind: 'indicator', label: 'Valor total de ventas', detail: 'Suma de amount' }));
        }
      }
    } else if (r.status !== 'active') {
      const label = r.status === 'duplicate' ? `Duplicado de ${r.issue?.related[0] ?? '—'}` : r.status === 'dropped' ? 'Descartado sin registro' : 'Cuarentena';
      link(last, add({ id: `out:${r.status}:${r.rid}`, kind: 'target', label, detail: r.issue ? ruleById(r.issue.ruleId).label : 'INNER JOIN sin validación' }));
    }
    if (usesCatalog && r.catalogKey) {
      const c = state.catalog.find((x) => x.key === r.catalogKey);
      const cn = add({ id: `cat:${r.catalogKey}`, kind: 'origin', label: `${c?.customer_id ?? ''} (catálogo)`, detail: `«${c?.original ?? ''}» → «${c?.city ?? ''}»` });
      link(sourceNode('crm'), cn);
      const clean = ops.find((op) => op.kind === 'clean-catalog');
      const enrich = ops.find((op) => op.kind === 'enrich');
      if (clean && enrich && opFilter(clean)) {
        link(cn, opNode(clean));
        link(opNode(clean), opNode(enrich));
        useRule('CITY_NORMALIZE', scenario.options.ruleVersion);
      } else if (enrich && opFilter(enrich)) link(cn, opNode(enrich));
    }
  }
  // Los duplicados apartados también forman parte de la procedencia del registro que prevaleció.
  for (const r of state.records.filter((x) => x.status === 'duplicate' && x.issue?.related.some((w) => rids.includes(w)))) {
    const origin = add({ id: `rec:${r.rid}`, kind: 'origin', label: r.rid, detail: `duplicado de ${r.issue?.related[0]}` });
    link(sourceNode(r.sourceId), origin);
    const dedupe = ops.find((op) => op.kind === 'dedupe');
    if (dedupe && opFilter(dedupe)) link(origin, opNode(dedupe));
  }

  const order: LineageKind[] = ['source', 'origin', 'op', 'target', 'indicator'];
  const all = [...nodes.values()];
  const layers = order.map((kind) => all.filter((n) => n.kind === kind).sort((a, b) => (kind === 'op' ? Number(a.id.slice(3)) - Number(b.id.slice(3)) : a.id.localeCompare(b.id))));
  return {
    title, layers, edges,
    rules: [...rules].map(([id, version]) => ({ id, label: ruleById(id).label, version })),
    contributors: recs.map((r) => r.rid),
  };
}
