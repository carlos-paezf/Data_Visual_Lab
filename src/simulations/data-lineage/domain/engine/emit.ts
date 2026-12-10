/**
 * Emisión de linaje (línea B1): plantillas de aristas por operación, almacén de aristas con evidencia, nodos,
 * clasificación propagada y catálogo declarado.
 *
 * Las plantillas (`opEdges`) dependen solo de la operación, los esquemas y la regla: son la «semántica» de cada
 * operación. El MISMO código produce las aristas confirmadas (cuando una ejecución las emite con evidencia) y el catálogo
 * declarado del pipeline nominal (época 0, sin pérdidas ni brechas): así el catálogo coincide con lo emitido salvo que el
 * escenario lo altere. El linaje de registro no se materializa aquí (lo hace B2 desde `RowProvenance`).
 */
import { CLASSIFICATION_RANK, DATASET_KIND_OF } from '../contract';
import type { CatalogEdgeSpec, Cardinality, Classification, DatasetId, EdgeKind, EdgeRole, Level, RuleSpec } from '../contract';
import {
  formatColumnId,
  formatEdgeId,
  formatRuleNodeId,
  formatRunNodeId,
  formatTableId,
  formatVersionNodeId,
  parseNodeId,
} from '../ids';
import type { CatalogEdge, DeclaredCatalog, EvidenceRef, LineageEdge, LineageNode, NodeId, OpId, RunId, VersionRef } from '../types';
import { dedupeKeyOf, goldSchemaOf, IND_CITY_SCHEMA, IND_TOTAL_SCHEMA, SILVER_SCHEMA, processSpecs } from './specs';
import type { OpSpec, ProcessSpec } from './specs';

/* ------------------------------------------------------------------------------------------------------------------ */
/* Plantillas de aristas                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface StructEdge {
  readonly from: NodeId;
  readonly to: NodeId;
  readonly kind: EdgeKind;
  readonly role: EdgeRole;
  readonly level: 'table' | 'column';
  readonly cardinality: Cardinality;
}
export type SchemaOf = (dataset: DatasetId) => readonly string[] | undefined;

const tbl = (a: DatasetId, b: DatasetId, role: EdgeRole = 'copy', cardinality: Cardinality = '1:1'): StructEdge => ({
  from: formatTableId(a),
  to: formatTableId(b),
  kind: 'value',
  role,
  level: 'table',
  cardinality,
});
const col = (
  da: DatasetId,
  ca: string,
  db: DatasetId,
  cb: string,
  kind: EdgeKind = 'value',
  role: EdgeRole = 'copy',
  cardinality: Cardinality = '1:1',
): StructEdge => ({ from: formatColumnId(da, ca), to: formatColumnId(db, cb), kind, role, level: 'column', cardinality });

/** Aristas de tabla y de columna que implica la semántica de una operación (la «tabla de emisión» del motor). */
export function opEdges(proc: ProcessSpec, op: OpSpec, schemaOf: SchemaOf, rule: RuleSpec): StructEdge[] {
  const out: StructEdge[] = [];
  const has = (ds: DatasetId, c: string): boolean => schemaOf(ds)?.includes(c) === true;
  const [a, b] = proc.inputs;
  const o = proc.outputs[0];
  switch (op.kind) {
    case 'ingest':
    case 'validate':
    case 'dedupe': {
      out.push(tbl(a, o));
      if (op.kind === 'validate') {
        out.push({ from: formatRuleNodeId(rule.id, rule.version), to: formatTableId(o), kind: 'control', role: 'rule', level: 'table', cardinality: '1:N' });
      }
      for (const c of schemaOf(a) ?? []) out.push(col(a, c, o, c));
      if (op.kind === 'validate' && has(a, rule.column)) out.push(col(a, rule.column, o, rule.column, 'filter', 'predicate', 'N:1'));
      // La clave de deduplicación decide la pertenencia de OTRAS filas (cuál sobrevive): es una clave de agrupación
      // (A4, I7). Cambiarla puede mover cualquier fila del destino, así que alcanza a todas sus columnas.
      if (op.kind === 'dedupe') {
        const key = dedupeKeyOf(proc);
        if (has(a, key)) for (const c of schemaOf(a) ?? []) out.push(col(a, key, o, c, 'integration', 'group-key', 'N:1'));
      }
      break;
    }
    case 'join': {
      out.push(tbl(a, o, 'copy', '1:N'), tbl(b, o, 'copy', '1:N'));
      if (has(a, 'cliente')) out.push(col(a, 'cliente', o, 'cliente_id', 'integration', 'join-key', 'N:1'));
      if (has(b, 'cliente')) out.push(col(b, 'cliente', o, 'cliente_id', 'integration', 'join-key', 'N:1'));
      break;
    }
    case 'project': {
      if (has(a, 'txn')) out.push(col(a, 'txn', o, 'txn'));
      if (has(a, 'cliente')) out.push(col(a, 'cliente', o, 'cliente_id', 'value', 'rename'));
      if (has(a, 'importe_cop')) out.push(col(a, 'importe_cop', o, 'importe_cop'));
      if (has(a, 'fecha')) {
        out.push(col(a, 'fecha', o, 'fecha'));
        out.push(col(a, 'fecha', o, 'mes', 'value', 'compute'));
      }
      if (has(b, 'ciudad')) out.push(col(b, 'ciudad', o, 'ciudad'));
      if (has(b, 'documento')) out.push(col(b, 'documento', o, 'documento'));
      break;
    }
    case 'aggregate': {
      out.push(tbl(a, o, 'aggregate', 'N:1'));
      if (has(a, 'importe_cop')) out.push(col(a, 'importe_cop', o, 'total_cop', 'value', 'aggregate', 'N:1'));
      if (has(a, 'txn')) out.push(col(a, 'txn', o, 'n_ventas', 'value', 'aggregate', 'N:1'));
      // La clave de grupo decide en qué celda cae el valor (A4): alcanza a la propia clave y a cada medida del grupo.
      if (has(a, 'ciudad')) {
        out.push(col(a, 'ciudad', o, 'ciudad', 'integration', 'group-key', 'N:1'));
        for (const m of ['total_cop', 'n_ventas', 'documento']) if (has(o, m)) out.push(col(a, 'ciudad', o, m, 'integration', 'group-key', 'N:1'));
      }
      // `restrictedToGold` (incidente 10): el atributo restringido llega a Gold por una arista value (mínimo del grupo).
      if (has(a, 'documento') && has(o, 'documento')) out.push(col(a, 'documento', o, 'documento', 'value', 'aggregate', 'N:1'));
      break;
    }
    case 'compute': {
      if (op.name === 'total') {
        out.push(tbl(a, proc.outputs[0], 'aggregate', 'N:1'));
        if (has(a, 'total_cop')) out.push(col(a, 'total_cop', proc.outputs[0], 'total_cop', 'value', 'aggregate', 'N:1'));
      } else {
        out.push(tbl(a, proc.outputs[1]));
        if (has(a, 'total_cop')) out.push(col(a, 'total_cop', proc.outputs[1], 'total_cop'));
        if (has(a, 'ciudad')) out.push(col(a, 'ciudad', proc.outputs[1], 'ciudad'));
      }
      break;
    }
    case 'consume': {
      const consumer: DatasetId = op.name === 'consume-reporte' ? 'consumer.reporte' : 'consumer.tablero';
      for (const i of op.name === 'consume-reporte' ? proc.inputs.slice(0, 1) : proc.inputs) out.push(tbl(i, consumer));
      break;
    }
    default:
      break;
  }
  return out;
}

/** Esquemas del pipeline nominal: derivados solo de los esquemas de las dos fuentes. */
export function nominalSchemaOf(ventasSchema: readonly string[], clientesSchema: readonly string[], restrictedToGold = false): SchemaOf {
  const m: Partial<Record<DatasetId, readonly string[]>> = {
    'crm.clientes': clientesSchema,
    'ventas.transacciones': ventasSchema,
    'raw.clientes': clientesSchema,
    'raw.transacciones': ventasSchema,
    'val.transacciones': ventasSchema,
    'dedup.transacciones': ventasSchema,
    'dedup.clientes': clientesSchema,
    'silver.ventas': SILVER_SCHEMA,
    'gold.ventas_ciudad': goldSchemaOf(restrictedToGold),
    'ind.total_ventas': IND_TOTAL_SCHEMA,
    'ind.ventas_por_ciudad': IND_CITY_SCHEMA,
  };
  return (d) => m[d];
}

function uniqueById(edges: readonly StructEdge[]): StructEdge[] {
  const seen = new Set<string>();
  const out: StructEdge[] = [];
  for (const e of edges) {
    const id = formatEdgeId(e);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(e);
  }
  return out;
}

/** Todas las aristas estructurales del pipeline nominal (época 0, sin pérdidas): base del catálogo declarado. */
export function nominalEdges(ventasSchema: readonly string[], clientesSchema: readonly string[], dimensionDedupe: boolean, rule: RuleSpec, restrictedToGold = false): StructEdge[] {
  const schemaOf = nominalSchemaOf(ventasSchema, clientesSchema, restrictedToGold);
  const all: StructEdge[] = [];
  for (const proc of processSpecs(dimensionDedupe)) for (const op of proc.ops) all.push(...opEdges(proc, op, schemaOf, rule));
  return uniqueById(all);
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Clasificación (propagada por aristas `value`)                                                                      */
/* ------------------------------------------------------------------------------------------------------------------ */

export type ClassMap = Map<string, Classification>;
const classKey = (dataset: string, column: string): string => `${dataset}.${column}`;

/** Clasificación inicial: `crm.clientes.documento` es restringida; todo lo demás es interno por omisión. */
export function initialClasses(): ClassMap {
  return new Map<string, Classification>([[classKey('crm.clientes', 'documento'), 'restricted']]);
}
export function classOf(m: ClassMap, dataset: string, column: string): Classification {
  return m.get(classKey(dataset, column)) ?? 'internal';
}
/** La clasificación de una columna derivada es la máxima de las columnas de las que recibe `value`. */
export function propagateClasses(m: ClassMap, edges: readonly StructEdge[]): void {
  for (const e of edges) {
    if (e.kind !== 'value' || e.level !== 'column') continue;
    const f = parseNodeId(e.from);
    const t = parseNodeId(e.to);
    if (f?.kind !== 'col' || t?.kind !== 'col') continue;
    const fc = classOf(m, f.dataset, f.column);
    const tc = classOf(m, t.dataset, t.column);
    if (CLASSIFICATION_RANK[fc] > CLASSIFICATION_RANK[tc]) m.set(classKey(t.dataset, t.column), fc);
  }
}
export function classificationOfSchema(m: ClassMap, dataset: string, schema: readonly string[]): Record<string, Classification> {
  const out: Record<string, Classification> = {};
  for (const c of schema) out[c] = classOf(m, dataset, c);
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Almacén de aristas                                                                                                 */
/* ------------------------------------------------------------------------------------------------------------------ */

interface MutableEdge {
  id: LineageEdge['id'];
  from: NodeId;
  to: NodeId;
  kind: EdgeKind;
  role: EdgeRole;
  level: Level;
  cardinality?: Cardinality;
  evidence: EvidenceRef[];
}

export class EdgeStore {
  private readonly map = new Map<string, MutableEdge>();

  private put(e: { from: NodeId; to: NodeId; kind: EdgeKind; role: EdgeRole; level: Level; cardinality?: Cardinality }, ev: EvidenceRef): void {
    const id = formatEdgeId(e);
    const prev = this.map.get(id);
    if (prev) {
      const last = prev.evidence[prev.evidence.length - 1];
      if (!(last.runId === ev.runId && last.opId === ev.opId)) prev.evidence.push(ev);
      return;
    }
    this.map.set(id, { id, ...e, evidence: [ev] });
  }

  addStruct(e: StructEdge, runId: RunId, opId: OpId, rule?: RuleSpec): void {
    const ev: EvidenceRef = e.kind === 'control' && rule ? { runId, opId, ruleId: rule.id, ruleVersion: rule.version } : { runId, opId };
    this.put(e, ev);
  }

  addExecution(inputs: readonly VersionRef[], outputs: readonly VersionRef[], runId: RunId, opId: OpId): void {
    const run = formatRunNodeId(runId);
    for (const i of inputs) this.put({ from: formatVersionNodeId(i), to: run, kind: 'execution', role: 'consumed', level: 'run' }, { runId, opId });
    for (const o of outputs) this.put({ from: run, to: formatVersionNodeId(o), kind: 'execution', role: 'produced', level: 'run' }, { runId, opId });
  }

  toEdges(): LineageEdge[] {
    return [...this.map.values()].map((e) => ({
      id: e.id,
      from: e.from,
      to: e.to,
      kind: e.kind,
      role: e.role,
      level: e.level,
      status: 'confirmed' as const,
      reason: 'run-evidence' as const,
      ...(e.cardinality ? { cardinality: e.cardinality } : {}),
      evidence: e.evidence,
    }));
  }
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Nodos y catálogo                                                                                                   */
/* ------------------------------------------------------------------------------------------------------------------ */

function labelOf(id: NodeId): string {
  const p = parseNodeId(id);
  if (!p) return 'nodo';
  switch (p.kind) {
    case 'tbl':
      return p.dataset;
    case 'col':
      return `${p.dataset}.${p.column}`;
    case 'rec':
      return `${p.dataset} v${p.version} #${p.ordinal}`;
    case 'ver':
      return `${p.dataset} v${p.version}`;
    case 'run':
      return `Ejecución ${p.runId}`;
    case 'rule':
      return `Regla ${p.ruleId} v${p.version}`;
    case 'dec':
      return `Decisión ${p.opId} #${p.ordinal}`;
    case 'unk':
      return `Desconocido: ${p.dataset}`;
  }
}

export function nodeOf(id: NodeId, classes: ClassMap): LineageNode | null {
  const p = parseNodeId(id);
  if (!p) return null;
  const level: Level = p.kind === 'col' ? 'column' : p.kind === 'rec' || p.kind === 'dec' ? 'record' : p.kind === 'run' || p.kind === 'ver' ? 'run' : 'table';
  return {
    id,
    level,
    label: labelOf(id),
    ...('dataset' in p ? { dataset: p.dataset } : {}),
    ...(p.kind === 'col' ? { column: p.column, classification: classOf(classes, p.dataset, p.column) } : {}),
    ...(p.kind === 'ver' || p.kind === 'rec' ? { version: p.version } : {}),
    ...(p.kind === 'rec' || p.kind === 'dec' ? { ordinal: p.ordinal } : {}),
  };
}

/** Nodos de los extremos de las aristas dadas, ordenados por id (determinista). */
export function nodesOf(edges: readonly { readonly from: NodeId; readonly to: NodeId }[], classes: ClassMap): LineageNode[] {
  const ids = new Set<NodeId>();
  for (const e of edges) {
    ids.add(e.from);
    ids.add(e.to);
  }
  const out: LineageNode[] = [];
  for (const id of [...ids].sort()) {
    const n = nodeOf(id, classes);
    if (n) out.push(n);
  }
  return out;
}

/**
 * Catálogo declarado = aristas del pipeline nominal, menos `remove` (incidente 2) más `extra` (incidentes 1 y 8).
 * Las cadenas de `extra`/`remove` ya vienen validadas por `parsePipelineConfig`; aquí se convierten una sola vez.
 */
export function buildCatalog(
  nominal: readonly StructEdge[],
  extra: readonly CatalogEdgeSpec[],
  remove: readonly CatalogEdgeSpec[],
  classes: ClassMap,
  datasets: readonly { readonly dataset: DatasetId; readonly schema: readonly string[] }[],
): DeclaredCatalog {
  const key = (e: { from: string; to: string; level: string; kind: string; role: string }): string => `${e.from}|${e.kind}|${e.role}|${e.to}|${e.level}`;
  const removed = new Set(remove.map(key));
  const edges: CatalogEdge[] = [];
  const seen = new Set<string>();
  const push = (e: { from: NodeId; to: NodeId; level: 'table' | 'column'; kind: CatalogEdge['kind']; role: EdgeRole }): void => {
    const k = key(e);
    if (removed.has(k) || seen.has(k)) return;
    seen.add(k);
    edges.push(e);
  };
  for (const e of nominal) {
    if (e.kind === 'execution' || e.kind === 'informative') continue;
    push({ from: e.from, to: e.to, level: e.level, kind: e.kind, role: e.role });
  }
  for (const x of extra) {
    const f = parseNodeId(x.from);
    const t = parseNodeId(x.to);
    if (f === null || t === null) continue;
    push({ from: x.from as NodeId, to: x.to as NodeId, level: x.level, kind: x.kind, role: x.role });
  }
  const classification: Record<string, Classification> = {};
  for (const d of datasets) {
    if (DATASET_KIND_OF[d.dataset] === 'consumer') continue;
    for (const c of d.schema) classification[classKey(d.dataset, c)] = classOf(classes, d.dataset, c);
  }
  return { edges, classification };
}
