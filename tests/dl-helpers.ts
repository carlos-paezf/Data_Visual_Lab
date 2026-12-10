/**
 * Ayudas de prueba de Data Lineage (línea B0).
 *
 * `miniRun()` devuelve un `PipelineRun` del escenario S0 CONSTRUIDO A MANO (sin motor): 7 filas de Ventas y 4 de CRM, con
 * las cifras de la spec §4.3 (Bogotá 175 000, Medellín 50 000, Cali 55 000, total 280 000). Sirve de fixture a B2 hasta
 * que aterrice el motor (B1) y como ejemplo ejecutable de los contratos. No es una especificación de emisión: simplifica
 * (p. ej. la proyección de Silver va dentro de la operación `join`) y B1 puede emitir más aristas.
 *
 * Contiene todo lo que un recorrido necesita: aristas de tabla, columna y ejecución, `RowProvenance` en CSR con
 * disposiciones (rechazada, duplicada, huérfana), versiones, eventos, catálogo declarado y huella.
 */
import {
  deepFreeze,
  DATASET_IDS,
  fingerprintOf,
  formatColumnId,
  formatDecisionId,
  formatEdgeId,
  formatOpId,
  formatRecordId,
  formatRowSel,
  formatRuleNodeId,
  formatRunId,
  formatRunNodeId,
  formatTableId,
  formatVersionKey,
  formatVersionNodeId,
  parseNodeId,
  parseRowSel,
  resolveRowSel,
  canonicalStringify,
  ROW_ROLE,
} from '../src/simulations/data-lineage/domain';
import type {
  CatalogEdge,
  CellRef,
  Classification,
  CustomerRow,
  DatasetId,
  DatasetVersion,
  Disposition,
  EdgeKind,
  EdgeRole,
  LineageEdge,
  LineageNode,
  Level,
  NodeId,
  OpId,
  OpRecord,
  OperationKind,
  PipelineConfig,
  PipelineRun,
  RecordRef,
  RowProvenance,
  RowSel,
  RunRecord,
  SalesRow,
  Scalar,
  TraceEvent,
  VersionRef,
} from '../src/simulations/data-lineage/domain';

/* ------------------------------------------------------------------------------------------------------------------ */
/* Datos del escenario S0 (spec §4.1)                                                                                 */
/* ------------------------------------------------------------------------------------------------------------------ */

export const VENTAS_SCHEMA = ['txn', 'cliente', 'importe_cop', 'fecha'] as const;
export const CRM_SCHEMA = ['cliente', 'nombre', 'ciudad', 'segmento', 'documento'] as const;
export const SILVER_SCHEMA = ['txn', 'cliente_id', 'importe_cop', 'fecha', 'mes', 'ciudad', 'documento'] as const;
export const GOLD_SCHEMA = ['ciudad', 'total_cop', 'n_ventas'] as const;

/** Ventas en el orden de la spec: el ordinal de fila es la posición (1-based). T004, la 2.ª T001 y T006 se excluyen. */
export const S0_SALES: readonly SalesRow[] = [
  { txn: 'T001', cliente: 'C01', importe_cop: 100000, fecha: '2026-11-02' },
  { txn: 'T002', cliente: 'C02', importe_cop: 50000, fecha: '2026-11-02' },
  { txn: 'T003', cliente: 'C03', importe_cop: 75000, fecha: '2026-11-03' },
  { txn: 'T004', cliente: 'C03', importe_cop: -20000, fecha: '2026-11-03' },
  { txn: 'T001', cliente: 'C01', importe_cop: 100000, fecha: '2026-11-02' },
  { txn: 'T006', cliente: 'C99', importe_cop: 30000, fecha: '2026-11-04' },
  { txn: 'T007', cliente: 'C07', importe_cop: 55000, fecha: '2026-11-04' },
];
export const S0_CUSTOMERS: readonly CustomerRow[] = [
  { cliente: 'C01', nombre: 'Cliente 01', ciudad: 'Bogotá', segmento: 'empresa', documento: '900100001' },
  { cliente: 'C02', nombre: 'Cliente 02', ciudad: 'Medellín', segmento: 'pyme', documento: '900100002' },
  { cliente: 'C03', nombre: 'Cliente 03', ciudad: 'Bogotá', segmento: 'pyme', documento: '900100003' },
  { cliente: 'C07', nombre: 'Cliente 07', ciudad: 'Cali', segmento: 'empresa', documento: '900100007' },
];

/** Cifras esperadas de S0 (spec §4.3), con selectores «clave#ocurrencia». */
export const S0_EXPECTED = {
  cities: { Bogotá: 175000, Medellín: 50000, Cali: 55000 } as Readonly<Record<string, number>>,
  total: 280000,
  contributors: ['T001#1', 'T002#1', 'T003#1', 'T007#1'] as readonly string[],
  rejected: ['T004#1'] as readonly string[],
  duplicates: ['T001#2'] as readonly string[],
  orphans: ['T006#1'] as readonly string[],
  /** 7 = 4 + 1 rechazada + 1 duplicada + 1 huérfana (I12). */
  conservation: { rowsIn: 7, passed: 4, rejected: 1, duplicates: 1, orphans: 1 },
} as const;

/** Documentos restringidos (para pruebas de fuga): ningún rol sin permiso debe ver estos literales. */
export const RESTRICTED_LITERALS: readonly string[] = S0_CUSTOMERS.map((c) => c.documento);

export function s0Config(): PipelineConfig {
  return {
    schemaVersion: 1,
    seed: 1,
    sources: {
      ventas: { version: 1, loadedAt: 0, schema: [...VENTAS_SCHEMA], rows: S0_SALES.map((r) => ({ ...r })) },
      clientes: { version: 1, loadedAt: 0, schema: [...CRM_SCHEMA], rows: S0_CUSTOMERS.map((r) => ({ ...r })) },
    },
    rule: { id: 'importe-positivo', version: 1, column: 'importe_cop', min: 0, inclusive: false },
    epochs: [],
    options: {
      dedupePolicy: 'keep-first',
      dimensionDedupe: false,
      catalog: { extra: [], remove: [] },
      evidenceLoss: [],
      emissionGaps: [],
      restrictedToGold: false,
      inference: false,
    },
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Construcción a mano del PipelineRun                                                                                */
/* ------------------------------------------------------------------------------------------------------------------ */

type Row = readonly Scalar[];
const PASSED: Disposition = { kind: 'passed' };
const passed = (n: number): Disposition[] => Array.from({ length: n }, () => PASSED);

const salesRows: Row[] = S0_SALES.map((r) => [r.txn, r.cliente, r.importe_cop, r.fecha]);
const crmRows: Row[] = S0_CUSTOMERS.map((r) => [r.cliente, r.nombre, r.ciudad, r.segmento, r.documento]);
const pick = (rows: readonly Row[], ordinals: readonly number[]): Row[] => ordinals.map((o) => rows[o - 1]);

const valRows = pick(salesRows, [1, 2, 3, 5, 6, 7]);
const dedupRows = pick(valRows, [1, 2, 3, 5, 6]);
const cityOfClient = new Map(S0_CUSTOMERS.map((c) => [c.cliente, c.ciudad]));
const docOfClient = new Map(S0_CUSTOMERS.map((c) => [c.cliente, c.documento]));
// Silver: filas de dedup con cliente existente (T006 es huérfana).
const silverRows: Row[] = dedupRows
  .filter((r) => cityOfClient.has(r[1] as string))
  .map((r) => [r[0], r[1], r[2], r[3], (r[3] as string).slice(0, 7), cityOfClient.get(r[1] as string) as string, docOfClient.get(r[1] as string) as string]);
const goldRows: Row[] = [
  ['Bogotá', 175000, 2],
  ['Medellín', 50000, 1],
  ['Cali', 55000, 1],
];
const indTotalRows: Row[] = [[280000]];
const indCityRows: Row[] = goldRows.map((r) => [r[0], r[1]]);

interface TableDef {
  readonly dataset: DatasetId;
  readonly schema: readonly string[];
  readonly rows: readonly Row[];
}
const TABLES: readonly TableDef[] = [
  { dataset: 'crm.clientes', schema: CRM_SCHEMA, rows: crmRows },
  { dataset: 'ventas.transacciones', schema: VENTAS_SCHEMA, rows: salesRows },
  { dataset: 'raw.clientes', schema: CRM_SCHEMA, rows: crmRows },
  { dataset: 'raw.transacciones', schema: VENTAS_SCHEMA, rows: salesRows },
  { dataset: 'val.transacciones', schema: VENTAS_SCHEMA, rows: valRows },
  { dataset: 'dedup.transacciones', schema: VENTAS_SCHEMA, rows: dedupRows },
  { dataset: 'silver.ventas', schema: SILVER_SCHEMA, rows: silverRows },
  { dataset: 'gold.ventas_ciudad', schema: GOLD_SCHEMA, rows: goldRows },
  { dataset: 'ind.total_ventas', schema: ['total_cop'], rows: indTotalRows },
  { dataset: 'ind.ventas_por_ciudad', schema: ['ciudad', 'total_cop'], rows: indCityRows },
];
const tableOf = (ds: DatasetId): TableDef => {
  const t = TABLES.find((x) => x.dataset === ds);
  if (!t) throw new Error(`fixture sin tabla ${ds}`);
  return t;
};

const RESTRICTED_COLUMNS = new Set(['documento']);
const classificationOf = (column: string): Classification => (RESTRICTED_COLUMNS.has(column) ? 'restricted' : 'internal');

/** Definición de una ejecución del fixture: proceso, entradas, salidas y operaciones. */
interface OpDef {
  readonly name: string;
  readonly op: OperationKind;
  readonly inputRows: number;
  readonly outputRows: number;
  readonly rejected?: number;
  readonly duplicates?: number;
  readonly orphans?: number;
  readonly rule?: { id: string; version: number };
}
interface RunDef {
  readonly processId: string;
  readonly inputs: readonly VersionRef[];
  readonly outputs: readonly VersionRef[];
  readonly ops: readonly OpDef[];
}
const v1 = (dataset: DatasetId): VersionRef => ({ dataset, version: 1 });
const RULE = { id: 'importe-positivo', version: 1 };

const RUN_DEFS: readonly RunDef[] = [
  { processId: 'ingest-crm', inputs: [v1('crm.clientes')], outputs: [v1('raw.clientes')], ops: [{ name: 'ingest', op: 'ingest', inputRows: 4, outputRows: 4 }] },
  { processId: 'ingest-ventas', inputs: [v1('ventas.transacciones')], outputs: [v1('raw.transacciones')], ops: [{ name: 'ingest', op: 'ingest', inputRows: 7, outputRows: 7 }] },
  { processId: 'validate', inputs: [v1('raw.transacciones')], outputs: [v1('val.transacciones')], ops: [{ name: 'validate', op: 'validate', inputRows: 7, outputRows: 6, rejected: 1, rule: RULE }] },
  { processId: 'dedupe', inputs: [v1('val.transacciones')], outputs: [v1('dedup.transacciones')], ops: [{ name: 'dedupe', op: 'dedupe', inputRows: 6, outputRows: 5, duplicates: 1 }] },
  { processId: 'integrate', inputs: [v1('dedup.transacciones'), v1('raw.clientes')], outputs: [v1('silver.ventas')], ops: [{ name: 'join', op: 'join', inputRows: 5, outputRows: 4, orphans: 1 }] },
  { processId: 'aggregate', inputs: [v1('silver.ventas')], outputs: [v1('gold.ventas_ciudad')], ops: [{ name: 'aggregate', op: 'aggregate', inputRows: 4, outputRows: 3 }] },
  {
    processId: 'indicators',
    inputs: [v1('gold.ventas_ciudad')],
    outputs: [v1('ind.total_ventas'), v1('ind.ventas_por_ciudad')],
    ops: [
      { name: 'total', op: 'compute', inputRows: 3, outputRows: 1 },
      { name: 'by-city', op: 'compute', inputRows: 3, outputRows: 3 },
    ],
  },
  {
    processId: 'consume',
    inputs: [v1('ind.total_ventas'), v1('ind.ventas_por_ciudad')],
    outputs: [],
    ops: [
      { name: 'consume-tablero', op: 'consume', inputRows: 4, outputRows: 0 },
      { name: 'consume-reporte', op: 'consume', inputRows: 1, outputRows: 0 },
    ],
  },
];

const STEP_MS = 1000;
const RUN_MS = 100;

function buildRuns(): { runs: RunRecord[]; events: TraceEvent[]; versions: DatasetVersion[] } {
  const runs: RunRecord[] = [];
  const events: TraceEvent[] = [];
  const versions: DatasetVersion[] = [];
  const versionOf = (ref: VersionRef, createdAt: number, producedBy: string): DatasetVersion => {
    const t = tableOf(ref.dataset);
    return {
      dataset: ref.dataset,
      version: ref.version,
      createdAt,
      producedBy,
      contentHash: fingerprintOf(canonicalStringify(t.rows)),
      rowCount: t.rows.length,
      schema: [...t.schema],
      classification: Object.fromEntries(t.schema.map((c) => [c, classificationOf(c)])),
    };
  };
  versions.push(versionOf(v1('crm.clientes'), 0, 'source'), versionOf(v1('ventas.transacciones'), 0, 'source'));
  let seq = 0;
  RUN_DEFS.forEach((def, i) => {
    const runId = formatRunId(i + 1);
    const startedAt = STEP_MS * (i + 1);
    const finishedAt = startedAt + RUN_MS;
    events.push({ seq: ++seq, kind: 'run-start', runId, at: startedAt });
    const ops: OpRecord[] = def.ops.map((o) => ({
      opId: formatOpId(runId, o.name),
      op: o.op,
      status: 'succeeded',
      inputRows: o.inputRows,
      outputRows: o.outputRows,
      rejected: o.rejected ?? 0,
      duplicates: o.duplicates ?? 0,
      orphans: o.orphans ?? 0,
      fanOutExtra: 0,
      ...(o.rule ? { rule: o.rule } : {}),
    }));
    for (const o of ops) events.push({ seq: ++seq, kind: 'op', opId: o.opId, at: startedAt + 1 });
    for (const out of def.outputs) {
      events.push({ seq: ++seq, kind: 'version', ref: out, at: finishedAt });
      versions.push(versionOf(out, finishedAt, runId));
    }
    events.push({ seq: ++seq, kind: 'run-end', runId, at: finishedAt });
    runs.push({
      runId,
      processId: def.processId,
      epoch: 0,
      startedAt,
      finishedAt,
      status: 'succeeded',
      inputs: def.inputs,
      outputs: def.outputs,
      ops,
      evidencePresent: true,
      readsComplete: true,
    });
  });
  return { runs, events, versions };
}

/** Una fila de salida: lista de (slot de entrada, ordinal, máscara de roles). */
type OutRow = readonly (readonly [slot: number, ordinal: number, mask: number])[];

function csr(opId: OpId, op: OperationKind, output: VersionRef, inputs: readonly VersionRef[], rows: readonly OutRow[], dispositions: readonly (readonly Disposition[])[]): RowProvenance {
  const offsets = [0];
  const slots: number[] = [];
  const ordinals: number[] = [];
  const roleMasks: number[] = [];
  for (const row of rows) {
    for (const [s, o, m] of row) {
      slots.push(s);
      ordinals.push(o);
      roleMasks.push(m);
    }
    offsets.push(slots.length);
  }
  return { opId, op, output, inputs, offsets, slots, ordinals, roleMasks, dispositions };
}

const V = ROW_ROLE.VALUE;
const oneToOne = (ordinals: readonly number[], mask: number): OutRow[] => ordinals.map((o) => [[0, o, mask]]);

function buildProvenance(runs: readonly RunRecord[]): RowProvenance[] {
  const op = (runIdx: number, name: string): OpId => formatOpId(runs[runIdx].runId, name);
  const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i + 1);
  const rejectedRule: Disposition = { kind: 'rejected', ruleId: RULE.id, ruleVersion: RULE.version };
  const dup: Disposition = { kind: 'duplicate', ofOrdinal: 1, exact: true };
  const orphan: Disposition = { kind: 'orphan', key: 'C99' };
  return [
    csr(op(0, 'ingest'), 'ingest', v1('raw.clientes'), [v1('crm.clientes')], oneToOne(range(4), V), [passed(4)]),
    csr(op(1, 'ingest'), 'ingest', v1('raw.transacciones'), [v1('ventas.transacciones')], oneToOne(range(7), V), [passed(7)]),
    csr(op(2, 'validate'), 'validate', v1('val.transacciones'), [v1('raw.transacciones')], oneToOne([1, 2, 3, 5, 6, 7], V | ROW_ROLE.FILTER), [[PASSED, PASSED, PASSED, rejectedRule, PASSED, PASSED, PASSED]]),
    csr(op(3, 'dedupe'), 'dedupe', v1('dedup.transacciones'), [v1('val.transacciones')], oneToOne([1, 2, 3, 5, 6], V), [[PASSED, PASSED, PASSED, dup, PASSED, PASSED]]),
    csr(
      op(4, 'join'),
      'join',
      v1('silver.ventas'),
      [v1('dedup.transacciones'), v1('raw.clientes')],
      [
        [[0, 1, V | ROW_ROLE.JOIN_KEY], [1, 1, V | ROW_ROLE.JOIN_KEY]],
        [[0, 2, V | ROW_ROLE.JOIN_KEY], [1, 2, V | ROW_ROLE.JOIN_KEY]],
        [[0, 3, V | ROW_ROLE.JOIN_KEY], [1, 3, V | ROW_ROLE.JOIN_KEY]],
        [[0, 5, V | ROW_ROLE.JOIN_KEY], [1, 4, V | ROW_ROLE.JOIN_KEY]],
      ],
      [[PASSED, PASSED, PASSED, orphan, PASSED], passed(4)],
    ),
    csr(
      op(5, 'aggregate'),
      'aggregate',
      v1('gold.ventas_ciudad'),
      [v1('silver.ventas')],
      [
        [[0, 1, V | ROW_ROLE.GROUP_KEY], [0, 3, V | ROW_ROLE.GROUP_KEY]],
        [[0, 2, V | ROW_ROLE.GROUP_KEY]],
        [[0, 4, V | ROW_ROLE.GROUP_KEY]],
      ],
      [passed(4)],
    ),
    csr(op(6, 'total'), 'compute', v1('ind.total_ventas'), [v1('gold.ventas_ciudad')], [[[0, 1, V], [0, 2, V], [0, 3, V]]], [passed(3)]),
    csr(op(6, 'by-city'), 'compute', v1('ind.ventas_por_ciudad'), [v1('gold.ventas_ciudad')], oneToOne([1, 2, 3], V), [passed(3)]),
  ];
}

interface EdgeIn {
  readonly from: NodeId;
  readonly to: NodeId;
  readonly kind: EdgeKind;
  readonly role: EdgeRole;
  readonly level: Level;
  readonly run: number; // índice 0-based en RUN_DEFS
  readonly op: string;
}

function buildEdges(runs: readonly RunRecord[]): LineageEdge[] {
  const t = formatTableId;
  const c = formatColumnId;
  const e: EdgeIn[] = [];
  const tbl = (run: number, op: string, from: DatasetId, to: DatasetId, role: EdgeRole = 'copy'): void => {
    e.push({ from: t(from), to: t(to), kind: 'value', role, level: 'table', run, op });
  };
  const col = (run: number, op: string, fd: DatasetId, fc: string, td: DatasetId, tc: string, kind: EdgeKind = 'value', role: EdgeRole = 'copy'): void => {
    e.push({ from: c(fd, fc), to: c(td, tc), kind, role, level: 'column', run, op });
  };
  // Tablas
  tbl(0, 'ingest', 'crm.clientes', 'raw.clientes');
  tbl(1, 'ingest', 'ventas.transacciones', 'raw.transacciones');
  tbl(2, 'validate', 'raw.transacciones', 'val.transacciones');
  e.push({ from: formatRuleNodeId(RULE.id, RULE.version), to: t('val.transacciones'), kind: 'control', role: 'rule', level: 'table', run: 2, op: 'validate' });
  tbl(3, 'dedupe', 'val.transacciones', 'dedup.transacciones');
  tbl(4, 'join', 'dedup.transacciones', 'silver.ventas');
  tbl(4, 'join', 'raw.clientes', 'silver.ventas');
  tbl(5, 'aggregate', 'silver.ventas', 'gold.ventas_ciudad', 'aggregate');
  tbl(6, 'total', 'gold.ventas_ciudad', 'ind.total_ventas', 'aggregate');
  tbl(6, 'by-city', 'gold.ventas_ciudad', 'ind.ventas_por_ciudad');
  tbl(7, 'consume-tablero', 'ind.total_ventas', 'consumer.tablero');
  tbl(7, 'consume-tablero', 'ind.ventas_por_ciudad', 'consumer.tablero');
  tbl(7, 'consume-reporte', 'ind.total_ventas', 'consumer.reporte');
  // Columnas
  for (const k of CRM_SCHEMA) col(0, 'ingest', 'crm.clientes', k, 'raw.clientes', k);
  for (const k of VENTAS_SCHEMA) col(1, 'ingest', 'ventas.transacciones', k, 'raw.transacciones', k);
  for (const k of VENTAS_SCHEMA) col(2, 'validate', 'raw.transacciones', k, 'val.transacciones', k);
  col(2, 'validate', 'raw.transacciones', 'importe_cop', 'val.transacciones', 'importe_cop', 'filter', 'predicate');
  for (const k of VENTAS_SCHEMA) col(3, 'dedupe', 'val.transacciones', k, 'dedup.transacciones', k);
  col(4, 'join', 'dedup.transacciones', 'txn', 'silver.ventas', 'txn');
  col(4, 'join', 'dedup.transacciones', 'cliente', 'silver.ventas', 'cliente_id', 'value', 'rename');
  col(4, 'join', 'dedup.transacciones', 'importe_cop', 'silver.ventas', 'importe_cop');
  col(4, 'join', 'dedup.transacciones', 'fecha', 'silver.ventas', 'fecha');
  col(4, 'join', 'dedup.transacciones', 'fecha', 'silver.ventas', 'mes', 'value', 'compute');
  col(4, 'join', 'raw.clientes', 'ciudad', 'silver.ventas', 'ciudad');
  col(4, 'join', 'raw.clientes', 'documento', 'silver.ventas', 'documento');
  col(4, 'join', 'dedup.transacciones', 'cliente', 'silver.ventas', 'cliente_id', 'integration', 'join-key');
  col(4, 'join', 'raw.clientes', 'cliente', 'silver.ventas', 'cliente_id', 'integration', 'join-key');
  col(5, 'aggregate', 'silver.ventas', 'importe_cop', 'gold.ventas_ciudad', 'total_cop', 'value', 'aggregate');
  col(5, 'aggregate', 'silver.ventas', 'txn', 'gold.ventas_ciudad', 'n_ventas', 'value', 'aggregate');
  col(5, 'aggregate', 'silver.ventas', 'ciudad', 'gold.ventas_ciudad', 'ciudad', 'integration', 'group-key');
  col(6, 'total', 'gold.ventas_ciudad', 'total_cop', 'ind.total_ventas', 'total_cop', 'value', 'aggregate');
  col(6, 'by-city', 'gold.ventas_ciudad', 'total_cop', 'ind.ventas_por_ciudad', 'total_cop');
  col(6, 'by-city', 'gold.ventas_ciudad', 'ciudad', 'ind.ventas_por_ciudad', 'ciudad');
  // Ejecución (extremos versionados)
  RUN_DEFS.forEach((def, i) => {
    const runNode = formatRunNodeId(runs[i].runId);
    const op = def.ops[0].name;
    for (const inp of def.inputs) e.push({ from: formatVersionNodeId(inp), to: runNode, kind: 'execution', role: 'consumed', level: 'run', run: i, op });
    for (const out of def.outputs) e.push({ from: runNode, to: formatVersionNodeId(out), kind: 'execution', role: 'produced', level: 'run', run: i, op });
  });

  const byId = new Map<string, LineageEdge>();
  for (const x of e) {
    const id = formatEdgeId({ from: x.from, kind: x.kind, role: x.role, to: x.to });
    const ev = { runId: runs[x.run].runId, opId: formatOpId(runs[x.run].runId, x.op), ...(x.kind === 'control' ? { ruleId: RULE.id, ruleVersion: RULE.version } : {}) };
    const prev = byId.get(id);
    if (prev) byId.set(id, { ...prev, evidence: [...prev.evidence, ev] });
    else byId.set(id, { id, from: x.from, to: x.to, kind: x.kind, role: x.role, level: x.level, status: 'confirmed', reason: 'run-evidence', evidence: [ev] });
  }
  return [...byId.values()];
}

function labelOf(id: NodeId): string {
  const p = parseNodeId(id);
  if (!p) throw new Error('nodo no canónico');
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

function nodeOf(id: NodeId): LineageNode {
  const p = parseNodeId(id);
  if (!p) throw new Error('nodo no canónico');
  const level: Level = p.kind === 'col' ? 'column' : p.kind === 'rec' || p.kind === 'dec' ? 'record' : p.kind === 'run' || p.kind === 'ver' ? 'run' : 'table';
  return {
    id,
    level,
    label: labelOf(id),
    ...('dataset' in p ? { dataset: p.dataset } : {}),
    ...(p.kind === 'col' ? { column: p.column, classification: classificationOf(p.column) } : {}),
    ...('version' in p && p.kind !== 'rule' ? { version: p.version } : {}),
  };
}

function buildRun(): PipelineRun {
  const { runs, events, versions } = buildRuns();
  const edges = buildEdges(runs);
  const ids = new Set<NodeId>();
  for (const x of edges) {
    ids.add(x.from);
    ids.add(x.to);
  }
  const nodes = [...ids].sort().map(nodeOf);
  const catalogEdges: CatalogEdge[] = edges
    .filter((x) => (x.level === 'table' || x.level === 'column') && x.kind !== 'execution' && x.kind !== 'informative')
    .map((x) => ({ from: x.from, to: x.to, level: x.level as 'table' | 'column', kind: x.kind as CatalogEdge['kind'], role: x.role }));
  const classification: Record<string, Classification> = {};
  for (const tdef of TABLES) for (const col of tdef.schema) classification[`${tdef.dataset}.${col}`] = classificationOf(col);
  const tables: Record<string, readonly Row[]> = {};
  for (const v of versions) tables[formatVersionKey(v)] = tableOf(v.dataset).rows;
  const withoutFingerprint = {
    config: s0Config(),
    versions,
    runs,
    provenance: buildProvenance(runs),
    emitted: { nodes, edges },
    catalog: { edges: catalogEdges, classification },
    events,
    tables,
  };
  return { ...withoutFingerprint, fingerprint: fingerprintOf(canonicalStringify(withoutFingerprint)) };
}

let cached: PipelineRun | null = null;
/** El fixture S0, congelado en profundidad (apto para pruebas de pureza). Se construye una sola vez. */
export function miniRun(): PipelineRun {
  cached ??= deepFreeze(buildRun());
  return cached;
}
/** Una copia NUEVA y sin congelar (para pruebas que necesitan mutar o degradar el fixture). */
export function buildMiniRun(): PipelineRun {
  return buildRun();
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Selección de filas (RowSel) y ayudas de nodos                                                                      */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Columna que hace de clave de negocio en cada dataset del fixture. */
export const KEY_COLUMN: Readonly<Partial<Record<DatasetId, string>>> = {
  'crm.clientes': 'cliente',
  'raw.clientes': 'cliente',
  'ventas.transacciones': 'txn',
  'raw.transacciones': 'txn',
  'val.transacciones': 'txn',
  'dedup.transacciones': 'txn',
  'silver.ventas': 'txn',
  'gold.ventas_ciudad': 'ciudad',
  'ind.ventas_por_ciudad': 'ciudad',
};

/** «T001#2» → selector. Lanza si el texto no es un selector válido (ayuda de pruebas). */
export function sel(text: string): RowSel {
  const p = parseRowSel(text);
  if (p === null) throw new Error(`selector inválido: ${text}`);
  return p;
}

/** Claves de negocio de las filas de una versión, en orden de ordinal (`'*'` en datasets de una sola fila). */
export function keysOf(run: PipelineRun, ref: VersionRef): string[] {
  const v = run.versions.find((x) => x.dataset === ref.dataset && x.version === ref.version);
  const rows = run.tables[formatVersionKey(ref)];
  if (!v || !rows) throw new Error(`versión inexistente ${formatVersionKey(ref)}`);
  const kc = KEY_COLUMN[ref.dataset];
  if (kc === undefined) return rows.map(() => '*');
  const idx = v.schema.indexOf(kc);
  return rows.map((r) => String(r[idx]));
}

/** Ordinal (1-based) de la fila elegida por `sel`; lanza si no existe (ayuda de pruebas). */
export function ordinalOf(run: PipelineRun, ref: VersionRef, selector: RowSel | string): number {
  const s = typeof selector === 'string' ? sel(selector) : selector;
  const o = resolveRowSel(keysOf(run, ref), s);
  if (o === null) throw new Error(`no existe la fila ${formatRowSel(s)} en ${formatVersionKey(ref)}`);
  return o;
}

export function recordRefOf(run: PipelineRun, ref: VersionRef, selector: RowSel | string): RecordRef {
  const ordinal = ordinalOf(run, ref, selector);
  return { dataset: ref.dataset, version: ref.version, ordinal, key: keysOf(run, ref)[ordinal - 1] };
}
export function recordIdOf(run: PipelineRun, ref: VersionRef, selector: RowSel | string): NodeId {
  return formatRecordId(recordRefOf(run, ref, selector));
}
export function decisionIdOf(run: PipelineRun, runIndex: number, opName: string, ordinal: number): NodeId {
  return formatDecisionId(formatOpId(run.runs[runIndex].runId, opName), ordinal);
}
export function cell(dataset: DatasetId, rowKey: string, column: string, version?: number): CellRef {
  return { dataset, rowKey, column, ...(version === undefined ? {} : { version }) };
}

/** Todos los ids de dataset presentes en el fixture (para recorridos exhaustivos). */
export const FIXTURE_DATASETS: readonly DatasetId[] = DATASET_IDS.filter((d) => d !== 'dedup.clientes');
