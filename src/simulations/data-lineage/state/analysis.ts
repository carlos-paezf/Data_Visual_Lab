/**
 * Modelos de las vistas de análisis de los capítulos 10 a 13 (funciones PURAS de la ejecución, la variante y el rol; sin React):
 *  - `versionsModel`  · comparador de versiones de un dataset (filas, celdas y aristas de ejecución que cambian; versiones reutilizadas).
 *  - `impactModel`    · impacto potencial (propagación ampliada) frente a efectivo (reejecución completa del dominio).
 *  - `rootCauseModel` · recorrido ascendente desde una celda anómala hasta las filas de origen candidatas.
 *  - `catalogModel`   · aristas declaradas por el catálogo frente a las observadas, con las inferidas, las desconocidas y las discrepancias.
 *
 * Toda cifra sale del dominio (`queryLineage`, `getGraphIndex`, `readCell`, los registros de la ejecución); la interfaz no calcula impacto,
 * causas ni discrepancias por su cuenta (I15). Todo valor de celda pasa por `resolveValue` con el rol vigente (I13).
 */
import {
  DATASET_KIND_OF, REASON_ES, formatRecordId, getGraphIndex, lookupOf, queryLineage, readCell, resolveValue, rowKeys, staleDatasets,
  ROLES, type Classification, type CellState, type Change, type ContributionsResult, type DatasetId, type DatasetVersion, type ImpactItem, type LineageNode, type NodeId, type Role, type RunRecord, type ValueView, type VersionRef,
} from '../domain';
import type { Variant } from '../content/chapters/common';
import { fmtInt, qual } from '../content/format';
import { identitiesOf, type CellSelection } from './model';
import { impactOf, lineage, traceRunFor, type TraceRun } from './runs';

export type Analysis = NonNullable<Variant['analysis']>;

const MAX_ROWS = 12;

/** Texto de un valor de celda tal como lo ve el rol (nunca el valor original de un campo restringido). */
export function viewText(v: ValueView | null): string {
  if (!v || v.visibility === 'hidden') return 'oculto';
  if (v.visibility === 'masked') return v.text;
  return v.value === null ? 'vacío' : typeof v.value === 'number' ? fmtInt(v.value) : String(v.value);
}
export function cellText(c: CellState | null | undefined): string {
  if (!c) return '—';
  if (c.kind === 'value') return fmtInt(c.value);
  return c.kind === 'absent' ? 'sin filas (≠ 0)' : 'no disponible';
}

const versionLabel = (r: VersionRef): string => `${r.dataset} v${r.version}`;
const processOf = (run: TraceRun['run'], runId: string): string | null => run.runs.find((r) => r.runId === runId)?.processId ?? null;

/* ------------------------------------------------------------------------------------------------------------------ */
/* Cap. 10 · comparador de versiones                                                                                  */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface VersionMeta { readonly version: number; readonly hash: string; readonly rows: number; readonly producedBy: string; readonly process: string | null; readonly createdAt: number }
export interface CellChange { readonly column: string; readonly before: string; readonly after: string }
export interface RowChange { readonly identity: string; readonly cells: readonly CellChange[] }
export interface EdgeDiff { readonly label: string; readonly side: 'both' | 'from' | 'to' }
export interface ReusedInput { readonly runId: string; readonly process: string; readonly input: string }
export interface SkippedRun { readonly runId: string; readonly process: string; readonly reason: string; /** Código del motor: `no-change` (nada que hacer) frente a `upstream-failed` (un fallo anterior). */ readonly cause: string }
/** Ejecución fallida: la que causa que las siguientes se omitan. */
export interface FailedRun { readonly runId: string; readonly process: string; readonly reason: string }
/** Un lado de la consulta histórica: la reconstrucción de la celda y los contribuyentes que usó. */
export interface AsOfSide {
  readonly kind: 'exact' | 'mismatch' | 'not-evaluable' | 'invalid';
  readonly reason: string | null;
  readonly sum: number | null;
  readonly expected: number | null;
  readonly contributors: readonly { readonly label: string; readonly value: number }[];
}
/** Consulta histórica (as-of) de una celda con las versiones que registró la ejecución, frente a la que usa la última versión de cada dato. */
export interface AsOfModel {
  readonly cell: string;
  readonly pinned: string;
  readonly recorded: AsOfSide;
  readonly latest: AsOfSide;
}

export interface VersionsModel {
  readonly status: 'ok' | 'invalid';
  readonly reason: string | null;
  readonly choices: readonly { readonly dataset: DatasetId; readonly versions: readonly number[] }[];
  readonly dataset: DatasetId | null;
  readonly from: VersionMeta | null;
  readonly to: VersionMeta | null;
  /** Misma huella de contenido: la versión no cambió. */
  readonly identical: boolean;
  readonly columns: { readonly added: readonly string[]; readonly removed: readonly string[] };
  readonly rowCounts: { readonly same: number; readonly changed: number; readonly added: number; readonly removed: number };
  readonly changedRows: readonly RowChange[];
  readonly addedRows: readonly string[];
  readonly removedRows: readonly string[];
  /** Filas cambiadas que el listado no muestra (nunca se oculta sin contar). */
  readonly moreChanged: number;
  readonly edges: readonly EdgeDiff[];
  readonly reused: readonly ReusedInput[];
  readonly skipped: readonly SkippedRun[];
  /** Ejecuciones fallidas (con su motivo, del motor). */
  readonly failed: readonly FailedRun[];
  /** Datasets desactualizados al final de la ejecución (`staleDatasets` del dominio): nunca se calculan a mano. */
  readonly stale: readonly DatasetId[];
  readonly asOf: AsOfModel | null;
}

const REASON_SKIP: Readonly<Record<string, string>> = { 'no-change': 'su entrada no cambió', 'upstream-failed': 'una ejecución anterior falló', 'source-removed': 'la fuente se retiró' };

function metaOf(run: TraceRun['run'], v: DatasetVersion): VersionMeta {
  return { version: v.version, hash: v.contentHash.slice(0, 8), rows: v.rowCount, producedBy: v.producedBy, process: v.producedBy === 'source' ? null : processOf(run, v.producedBy), createdAt: v.createdAt };
}

function producerOf(run: TraceRun['run'], v: DatasetVersion): RunRecord | undefined {
  return run.runs.find((r) => r.outputs.some((o) => o.dataset === v.dataset && o.version === v.version));
}

function emptyVersions(reason: string, choices: VersionsModel['choices']): VersionsModel {
  return { status: 'invalid', reason, choices, dataset: null, from: null, to: null, identical: false, columns: { added: [], removed: [] }, rowCounts: { same: 0, changed: 0, added: 0, removed: 0 }, changedRows: [], addedRows: [], removedRows: [], moreChanged: 0, edges: [], reused: [], skipped: [], failed: [], stale: [], asOf: null };
}

export function versionChoices(t: TraceRun): VersionsModel['choices'] {
  const lk = lookupOf(t.run);
  return [...lk.versionsOf.entries()].filter(([, list]) => list.length >= 2).map(([dataset, list]) => ({ dataset, versions: list.map((v) => v.version) }));
}

/** Versiones reutilizadas sin cambio: entradas de una ejecución posterior que ya leyó o produjo una ejecución de una época anterior. */
function reusedInputs(run: TraceRun['run']): { reused: ReusedInput[]; skipped: SkippedRun[]; failed: FailedRun[] } {
  const reused: ReusedInput[] = [];
  const skipped: SkippedRun[] = [];
  const failed: FailedRun[] = [];
  for (const r of run.runs) {
    if (r.status === 'failed') failed.push({ runId: r.runId, process: r.processId, reason: r.reason ? (REASON_ES[r.reason] ?? r.reason) : 'causa no informada' });
    if (r.epoch === 0) continue;
    if (r.status === 'skipped') { skipped.push({ runId: r.runId, process: r.processId, reason: REASON_SKIP[r.reason ?? ''] ?? 'omitida', cause: r.reason ?? '' }); continue; }
    const earlier = new Set(run.runs.filter((x) => x.epoch < r.epoch).flatMap((x) => [...x.inputs, ...x.outputs].map(versionLabel)));
    for (const ref of r.inputs) if (earlier.has(versionLabel(ref))) reused.push({ runId: r.runId, process: r.processId, input: versionLabel(ref) });
  }
  return { reused, skipped, failed };
}
export function versionsModel(t: TraceRun, variant: Variant, role: Role): VersionsModel {
  const choices = versionChoices(t);
  const cmp = variant.analysis?.compare;
  if (!cmp) return emptyVersions('la variante no define una comparación', choices);
  const lk = lookupOf(t.run);
  const a = lk.versionByKey.get(`${cmp.dataset}@${cmp.from}`);
  const b = lk.versionByKey.get(`${cmp.dataset}@${cmp.to}`);
  if (!a || !b) return emptyVersions(`${cmp.dataset} no tiene las versiones ${cmp.from} y ${cmp.to} en esta ejecución`, choices);
  const ta = t.run.tables[`${a.dataset}@${a.version}`] ?? [];
  const tb = t.run.tables[`${b.dataset}@${b.version}`] ?? [];
  const idA = identitiesOf(rowKeys(t.run, a));
  const idB = identitiesOf(rowKeys(t.run, b));
  const indexB = new Map(idB.map((id, i) => [id, i]));
  const common = a.schema.filter((c) => b.schema.includes(c));
  const changed: RowChange[] = [];
  let same = 0;
  const removed: string[] = [];
  idA.forEach((id, i) => {
    const j = indexB.get(id);
    if (j === undefined) { removed.push(id); return; }
    const cells: CellChange[] = [];
    for (const col of common) {
      if (ta[i]?.[a.schema.indexOf(col)] === tb[j]?.[b.schema.indexOf(col)]) continue;
      cells.push({
        column: col,
        before: viewText(resolveValue(t.run, { dataset: a.dataset, version: a.version, ordinal: i + 1, column: col }, role)),
        after: viewText(resolveValue(t.run, { dataset: b.dataset, version: b.version, ordinal: j + 1, column: col }, role)),
      });
    }
    if (cells.length === 0) same += 1;
    else changed.push({ identity: id, cells });
  });
  const inA = new Set(idA);
  const added = idB.filter((id) => !inA.has(id));
  // Aristas de ejecución: lo que cada versión consumió y produjo. Una entrada con la misma versión en ambos lados se reutiliza.
  const pa = producerOf(t.run, a);
  const pb = producerOf(t.run, b);
  const edges: EdgeDiff[] = [];
  const keyA = new Set((pa?.inputs ?? []).map(versionLabel));
  const keyB = new Set((pb?.inputs ?? []).map(versionLabel));
  for (const lbl of keyA) edges.push({ label: `${lbl} → ${pa?.runId} (consumida)`, side: keyB.has(lbl) ? 'both' : 'from' });
  for (const lbl of keyB) if (!keyA.has(lbl)) edges.push({ label: `${lbl} → ${pb?.runId} (consumida)`, side: 'to' });
  if (pa) edges.push({ label: `${pa.runId} → ${versionLabel(a)} (producida)`, side: 'from' });
  if (pb) edges.push({ label: `${pb.runId} → ${versionLabel(b)} (producida)`, side: 'to' });
  const { reused, skipped, failed } = reusedInputs(t.run);
  return {
    status: 'ok', reason: null, choices, dataset: a.dataset, from: metaOf(t.run, a), to: metaOf(t.run, b), identical: a.contentHash === b.contentHash,
    columns: { added: b.schema.filter((c) => !a.schema.includes(c)), removed: a.schema.filter((c) => !b.schema.includes(c)) },
    rowCounts: { same, changed: changed.length, added: added.length, removed: removed.length },
    changedRows: changed.slice(0, MAX_ROWS), addedRows: added, removedRows: removed, moreChanged: Math.max(0, changed.length - MAX_ROWS), edges, reused, skipped, failed, stale: staleDatasets(t.run),
    asOf: variant.analysis?.asOf ? asOfModel(t, variant.analysis.asOf, role) : null,
  };
}

function asOfSide(r: ReturnType<typeof queryLineage>, run: TraceRun['run']): AsOfSide {
  if (r.status !== 'ok') return { kind: 'invalid', reason: r.reason, sum: null, expected: null, contributors: [] };
  const d = r.data as ContributionsResult;
  const rc = d.reconstruction;
  const lk = lookupOf(run);
  return {
    kind: rc.kind, reason: rc.kind === 'not-evaluable' ? rc.reason : null,
    sum: rc.kind === 'not-evaluable' ? null : rc.sum, expected: rc.kind === 'mismatch' ? rc.expected : d.value.kind === 'value' ? d.value.value : null,
    contributors: d.contributions.map((c) => {
      const sv = lk.versionByKey.get(`${c.source.dataset}@${c.source.version}`);
      const identity = sv ? identitiesOf(rowKeys(run, sv))[c.source.ordinal - 1] : undefined;
      return { label: `${c.source.dataset} v${c.source.version} · ${identity ?? c.source.key}`, value: c.value * c.multiplicity };
    }),
  };
}

/** Cap. 10 · consulta histórica: la misma celda y la misma versión pedida, resuelta con las versiones que registró la ejecución y con la última de cada dato. */
export function asOfModel(t: TraceRun, a: NonNullable<Analysis['asOf']>, role: Role): AsOfModel {
  const query = { kind: 'contributions' as const, cell: a.cell, asOf: { kind: 'version' as const, dataset: a.pin.dataset, version: a.pin.version } };
  return {
    cell: `${a.cell.dataset} · ${a.cell.column} (v${a.cell.version ?? '?'})`, pinned: `${a.pin.dataset} v${a.pin.version}`,
    recorded: asOfSide(queryLineage(t.run, query, { role }), t.run),
    latest: asOfSide(queryLineage(t.run, query, { role, hooks: { ignoreRecordedVersions: true } }), t.run),
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Cap. 11 · impacto                                                                                                  */
/* ------------------------------------------------------------------------------------------------------------------ */

export type ImpactGroup = 'confirmed' | 'false-positive' | 'false-negative';
export interface ImpactRow {
  readonly id: string;
  readonly label: string;
  readonly dataset: string;
  readonly group: ImpactGroup;
  readonly narrowing: 'record' | 'column-wide';
  readonly before: string | null;
  readonly after: string | null;
  readonly delta: 'changed' | 'removed' | 'added' | null;
}
export interface ImpactByDataset { readonly dataset: string; readonly potential: number; readonly effective: number; readonly falsePositives: number; readonly falseNegatives: number }

export interface ImpactModel {
  readonly status: 'ok' | 'invalid';
  readonly reason: string | null;
  readonly changeText: string;
  readonly potential: number;
  readonly effective: number;
  readonly confirmed: number;
  readonly falsePositives: number;
  readonly falseNegatives: number;
  readonly precision: { readonly num: number; readonly den: number } | null;
  readonly rowsToReprocess: number;
  readonly rowsTotal: number;
  readonly byDataset: readonly ImpactByDataset[];
  readonly rows: readonly ImpactRow[];
  /** `restrictedToGold` activo en la ejecución: el atributo restringido llega hasta Gold. */
  readonly restrictedToGold: boolean;
}

/** Descripción del cambio hipotético; nunca imprime el valor nuevo de una columna restringida. */
export function changeText(run: TraceRun['run'], change: Change): string {
  if (change.kind === 'set-cell') {
    const ds = change.source === 'ventas' ? 'ventas.transacciones' : 'crm.clientes';
    const restricted = run.catalog.classification[`${ds}.${change.column}`] === 'restricted' || run.versions.some((v) => v.dataset === ds && v.classification[change.column] === 'restricted');
    return `En ${ds}, la columna ${change.column} de ${change.row.key} cambia${restricted ? ' a un valor restringido (no se muestra)' : ` a ${typeof change.value === 'number' ? fmtInt(change.value) : String(change.value)}`}.`;
  }
  if (change.kind === 'delete-row') return `Se elimina la fila ${change.row.key} de ${change.source === 'ventas' ? 'ventas.transacciones' : 'crm.clientes'}.`;
  if (change.kind === 'set-rule') return `La regla de validación pasa a la versión ${change.rule.version}: ${change.rule.column} ${change.rule.inclusive ? '≥' : '>'} ${fmtInt(change.rule.min)}.`;
  if (change.kind === 'rename-column') return `En ${change.source}, ${change.from} pasa a llamarse ${change.to}.`;
  if (change.kind === 'drop-source') return `Se retira la fuente ${change.source}.`;
  return `Se duplica la fila ${change.row.key} de ${change.source}.`;
}

const nodeDataset = (i: ImpactItem): string => i.node.dataset ?? qual(i.node.id);
const rowOf = (i: ImpactItem, group: ImpactGroup): ImpactRow => ({
  id: i.node.id, label: qual(i.node.id), dataset: nodeDataset(i), group, narrowing: i.narrowing,
  before: i.change ? cellText(i.change.before) : null, after: i.change ? cellText(i.change.after) : null, delta: i.change?.delta ?? null,
});

export function impactModel(t: TraceRun, variant: Variant, role: Role): ImpactModel {
  const change = variant.analysis?.change;
  const empty = (reason: string): ImpactModel => ({ status: 'invalid', reason, changeText: '', potential: 0, effective: 0, confirmed: 0, falsePositives: 0, falseNegatives: 0, precision: null, rowsToReprocess: 0, rowsTotal: 0, byDataset: [], rows: [], restrictedToGold: false });
  if (!change) return empty('la variante no define un cambio hipotético');
  const r = impactOf(t, change, 'effective', role);
  if (r.status !== 'ok') return empty(r.reason);
  const d = r.data;
  const falseNeg = d.falseNegatives ?? [];
  const fnIds = new Set(falseNeg.map((i) => i.node.id));
  const eff = d.effective ?? [];
  const confirmed = eff.filter((i) => !fnIds.has(i.node.id));
  const fp = d.reachableUnchanged ?? [];
  const rows: ImpactRow[] = [...confirmed.map((i) => rowOf(i, 'confirmed')), ...fp.map((i) => rowOf(i, 'false-positive')), ...falseNeg.map((i) => rowOf(i, 'false-negative'))];
  const by = new Map<string, { potential: number; effective: number; falsePositives: number; falseNegatives: number }>();
  const bucket = (ds: string) => { let b = by.get(ds); if (!b) { b = { potential: 0, effective: 0, falsePositives: 0, falseNegatives: 0 }; by.set(ds, b); } return b; };
  for (const i of d.potential) bucket(nodeDataset(i)).potential += 1;
  for (const i of eff) bucket(nodeDataset(i)).effective += 1;
  for (const i of fp) bucket(nodeDataset(i)).falsePositives += 1;
  for (const i of falseNeg) bucket(nodeDataset(i)).falseNegatives += 1;
  return {
    status: 'ok', reason: null, changeText: changeText(t.run, change), potential: d.potential.length, effective: eff.length, confirmed: confirmed.length, falsePositives: fp.length, falseNegatives: falseNeg.length,
    precision: d.precision ? { num: d.precision.effectiveInPotential, den: d.precision.potential } : null, rowsToReprocess: d.rowsToReprocess, rowsTotal: d.rowsTotal,
    byDataset: [...by.entries()].map(([dataset, b]) => ({ dataset, ...b })), rows, restrictedToGold: t.run.config.options.restrictedToGold,
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Cap. 12 · causa raíz                                                                                               */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface RootCandidate {
  readonly identity: string;
  readonly where: string;
  readonly column: string;
  readonly before: string;
  readonly after: string;
  readonly explains: boolean;
  readonly reaches: number;
}
export interface RootCauseModel {
  readonly status: 'ok' | 'invalid';
  readonly reason: string | null;
  readonly cell: CellSelection;
  readonly observed: string;
  readonly reference: { readonly kind: 'clean' | 'previous'; readonly text: string };
  readonly expected: string;
  readonly delta: number | null;
  readonly candidates: readonly RootCandidate[];
  /** Candidatas totales según el motor (antes del recorte) y si se recortó la lista. */
  readonly totalCandidates: number;
  readonly truncated: boolean;
  /** Recorrido ascendente por niveles de profundidad: de la celda anómala hacia las filas de origen. */
  readonly ascent: readonly { readonly depth: number; readonly labels: readonly string[] }[];
  readonly consumers: readonly string[];
  readonly propagatedNodes: number;
}

function cellNode(t: TraceRun, cell: CellSelection): NodeId | null {
  const v = lookupOf(t.run).latest.get(cell.dataset);
  if (!v) return null;
  const i = rowKeys(t.run, v).indexOf(cell.rowKey);
  return i < 0 ? null : formatRecordId({ dataset: v.dataset, version: v.version, ordinal: i + 1 });
}

export function rootCauseModel(t: TraceRun, variant: Variant, role: Role): RootCauseModel {
  const cell = variant.cell;
  const reference = variant.analysis?.reference ?? 'clean';
  const blank = (reason: string): RootCauseModel => ({ status: 'invalid', reason, cell, observed: '—', reference: { kind: reference, text: '' }, expected: '—', delta: null, candidates: [], totalCandidates: 0, truncated: false, ascent: [], consumers: [], propagatedNodes: 0 });
  const observed = readCell(t.run, cell);
  const clean = traceRunFor('S0');
  const expectedCell: CellState = reference === 'clean' ? readCell(clean.run, cell) : readCell(t.run, { ...cell, version: 1 });
  if (observed.kind !== 'value' || expectedCell.kind !== 'value') return blank('la celda no tiene un valor numérico para comparar');
  const query = reference === 'clean'
    ? ({ kind: 'rootCause', cell, expected: expectedCell.value } as const)
    : ({ kind: 'rootCause', cell, baseline: { kind: 'version', dataset: cell.dataset, version: 1 } } as const);
  const r = lineage(t, query, role);
  if (r.status !== 'ok') return blank(r.reason);
  const node = cellNode(t, cell);
  const up = node ? lineage(t, { kind: 'upstream', from: node, kinds: ['value'], levels: ['record'] }, role) : null;
  const lk = lookupOf(t.run);
  /** Nombre del nodo; en las fuentes añade la clave de negocio de la fila (p. ej. T007 junto a su posición). */
  const labelOf = (n: LineageNode): string => {
    const name = qual(n.id);
    if (!n.dataset || n.ordinal === undefined || n.version === undefined || DATASET_KIND_OF[n.dataset] !== 'source') return name;
    const v = lk.versionByKey.get(`${n.dataset}@${n.version}`);
    const key = v ? rowKeys(t.run, v)[n.ordinal - 1] : undefined;
    return key === undefined ? name : `${name} (${key})`;
  };
  const byDepth = new Map<number, string[]>();
  if (up && up.status === 'ok') for (const x of up.data.reached) byDepth.set(x.depth, [...(byDepth.get(x.depth) ?? []), labelOf(x.node)]);
  const prop = r.data.propagation.reached;
  return {
    status: 'ok', reason: null, cell, observed: cellText(observed),
    reference: { kind: reference, text: reference === 'clean' ? 'el valor de la ejecución limpia' : `la versión 1 de ${cell.dataset}` },
    expected: cellText(expectedCell), delta: observed.value - expectedCell.value,
    candidates: r.data.candidates.map((c) => ({
      identity: c.source.key, where: `${c.source.dataset} v${c.source.version}, fila ${c.source.ordinal}`, column: c.column,
      before: c.before === null ? 'sin referencia' : fmtInt(c.before), after: fmtInt(c.after), explains: c.explainsDelta, reaches: c.propagatedTo.length,
    })),
    totalCandidates: r.data.totalCandidates,
    truncated: r.data.truncated,
    ascent: [...byDepth.entries()].sort((a, b) => a[0] - b[0]).map(([depth, labels]) => ({ depth, labels })),
    consumers: prop.filter((x) => x.node.dataset?.startsWith('consumer.') === true).map((x) => x.node.dataset as string),
    propagatedNodes: prop.length,
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Cap. 13 · catálogo frente a observado                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

export type CatalogLevel = 'table' | 'column' | 'run';
export interface CatalogCell { readonly confirmed: number; readonly declared: number; readonly inferred: number; readonly unknown: number }
export interface CatalogEdgeRow { readonly id: string; readonly from: string; readonly to: string; readonly level: CatalogLevel; readonly kind: string; readonly status: string; readonly reason: string; readonly discrepancy: string | null }
export interface CatalogModel {
  readonly status: 'ok';
  readonly byLevel: Readonly<Record<CatalogLevel, CatalogCell>>;
  readonly total: number;
  readonly declaredInCatalog: number;
  readonly observedConfirmed: number;
  readonly discrepancies: { readonly notInCatalog: number; readonly contradicted: number; readonly unverifiable: number };
  readonly flagged: readonly CatalogEdgeRow[];
  readonly moreFlagged: number;
  readonly runsWithoutEvidence: readonly string[];
  readonly runsWithIncompleteReads: readonly string[];
  /** Nodos de fila `unknown` que el recorrido ascendente de la fila elegida encuentra (linaje por registro degradado). */
  readonly unknownRecord: { readonly node: string; readonly unknownEdges: number; readonly unknownNodes: readonly string[] } | null;
  /** Falsos negativos del impacto efectivo de C02 → Bogotá: señal de linaje incompleto (I7). */
  readonly falseNegatives: number | null;
}

const zero = (): { -readonly [K in keyof CatalogCell]: number } => ({ confirmed: 0, declared: 0, inferred: 0, unknown: 0 });
const LEVEL_ORDER: Readonly<Record<string, number>> = { table: 0, column: 1, run: 2 };

export const CATALOG_PROBE: Change = { kind: 'set-cell', source: 'clientes', row: { key: 'C02' }, column: 'ciudad', value: 'Bogotá' };

export function catalogModel(t: TraceRun, variant: Variant, role: Role): CatalogModel {
  const edges = getGraphIndex(t.run).structural.edges;
  const by = { table: zero(), column: zero(), run: zero() };
  const d = { notInCatalog: 0, contradicted: 0, unverifiable: 0 };
  const flagged: CatalogEdgeRow[] = [];
  for (const e of edges) {
    const lv = e.level === 'table' || e.level === 'column' || e.level === 'run' ? e.level : null;
    if (lv === null) continue;
    by[lv][e.status] += 1;
    if (e.discrepancy === 'not-in-catalog') d.notInCatalog += 1;
    else if (e.discrepancy === 'contradicted-by-run') d.contradicted += 1;
    else if (e.discrepancy === 'unverifiable') d.unverifiable += 1;
    if (e.status !== 'confirmed' || e.discrepancy) flagged.push({ id: e.id, from: qual(e.from), to: qual(e.to), level: lv, kind: e.kind, status: e.status, reason: e.reason, discrepancy: e.discrepancy ?? null });
  }
  flagged.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || (a.id < b.id ? -1 : 1));
  const shown = flagged.slice(0, MAX_ROWS);
  const lk = lookupOf(t.run);
  const v = lk.latest.get(variant.record.dataset);
  const node = v ? (formatRecordId({ dataset: v.dataset, version: v.version, ordinal: variant.record.ordinal }) as string) : null;
  let unknownRecord: CatalogModel['unknownRecord'] = null;
  if (node) {
    const q = lineage(t, { kind: 'upstream', from: node as NodeId, maxDepth: 2 }, role);
    if (q.status === 'ok') unknownRecord = { node: qual(node), unknownEdges: q.data.edges.filter((x) => x.status === 'unknown').length, unknownNodes: q.data.nodes.filter((n) => n.id.startsWith('unk:')).map((n) => qual(n.id)) };
  }
  const imp = impactOf(t, CATALOG_PROBE, 'effective', role);
  return {
    status: 'ok', byLevel: by, total: edges.length, declaredInCatalog: t.run.catalog.edges.length,
    observedConfirmed: by.table.confirmed + by.column.confirmed + by.run.confirmed, discrepancies: d, flagged: shown, moreFlagged: flagged.length - shown.length,
    runsWithoutEvidence: t.run.runs.filter((r) => !r.evidencePresent).map((r) => r.runId),
    runsWithIncompleteReads: t.run.runs.filter((r) => !r.readsComplete).map((r) => r.runId),
    unknownRecord, falseNegatives: imp.status === 'ok' ? (imp.data.falseNegatives ?? []).length : null,
  };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Cap. 14 · gobierno y redacción                                                                                     */
/* ------------------------------------------------------------------------------------------------------------------ */

export type RoleVisibility = 'visible' | 'masked' | 'hidden';
export interface GovColumn {
  readonly name: string;
  readonly classification: Classification;
  /** Valor ya redactado por el dominio para el rol vigente (`resolveValue`). */
  readonly own: ValueView | null;
  /** Qué clase de vista recibe cada rol (visible, enmascarada u oculta): nunca el valor. */
  readonly byRole: Readonly<Record<Role, RoleVisibility>>;
}
export interface GovernanceModel {
  readonly status: 'ok' | 'invalid';
  readonly reason: string | null;
  readonly role: Role;
  readonly record: string;
  readonly columns: readonly GovColumn[];
  readonly restrictedColumns: number;
  /** Columnas hacia las que se propaga la clasificación desde `silver.ventas.documento` (recorrido de valor, redactado por el dominio). */
  readonly propagation: readonly { readonly node: string; readonly classification: Classification | null }[];
  readonly restrictedInGold: number;
  /** Eco del valor restringido de una consulta de impacto tras `redactResult`. */
  readonly echo: string;
}

export function governanceModel(t: TraceRun, variant: Variant, role: Role): GovernanceModel {
  const lk = lookupOf(t.run);
  const v = lk.latest.get(variant.record.dataset);
  const blank = (reason: string): GovernanceModel => ({ status: 'invalid', reason, role, record: '', columns: [], restrictedColumns: 0, propagation: [], restrictedInGold: 0, echo: '' });
  if (!v || variant.record.ordinal < 1 || variant.record.ordinal > v.rowCount) return blank('la fila elegida no existe');
  const visibility = (name: string, r: Role): RoleVisibility => (resolveValue(t.run, { dataset: v.dataset, version: v.version, ordinal: variant.record.ordinal, column: name }, r)?.visibility ?? 'hidden');
  const columns: GovColumn[] = v.schema.map((name) => ({
    name, classification: v.classification[name] ?? 'internal',
    own: resolveValue(t.run, { dataset: v.dataset, version: v.version, ordinal: variant.record.ordinal, column: name }, role),
    byRole: Object.fromEntries(ROLES.map((r) => [r, visibility(name, r)])) as Record<Role, RoleVisibility>,
  }));
  const down = lineage(t, { kind: 'downstream', from: 'col:silver.ventas.documento' as NodeId, levels: ['column'], kinds: ['value'], maxDepth: 4 }, role);
  const propagation = down.status === 'ok' ? down.data.reached.map((x) => ({ node: qual(x.node.id), classification: x.node.classification ?? null })) : [];
  // Consulta que repite el literal restringido de C01: el dominio lo sustituye en el eco (redactResult).
  const crm = lk.latest.get('crm.clientes');
  // El literal sale de `resolveValue` con el rol que tiene permiso: la interfaz nunca lee la tabla en bruto.
  const own = crm && crm.schema.includes('documento') ? resolveValue(t.run, { dataset: crm.dataset, version: crm.version, ordinal: 1, column: 'documento' }, 'custodio') : null;
  const literal = own && own.visibility === 'visible' ? own.value : null;
  let echo = 'sin consulta';
  if (literal !== null && literal !== undefined) {
    const q = lineage(t, { kind: 'impact', change: { kind: 'set-cell', source: 'clientes', row: { key: 'C01' }, column: 'documento', value: literal }, mode: 'potential' }, role);
    const shown = q.status === 'ok' && q.query.kind === 'impact' && q.query.change.kind === 'set-cell' ? q.query.change.value : null;
    echo = q.status === 'ok' ? (shown === null ? 'sin valor' : viewText({ visibility: 'visible', value: shown })) : q.reason;
  }
  return {
    status: 'ok', reason: null, role, record: `${v.dataset} · fila ${variant.record.ordinal}`, columns, restrictedColumns: columns.filter((c) => c.classification === 'restricted').length,
    propagation, restrictedInGold: propagation.filter((p) => p.classification === 'restricted' && p.node.startsWith('gold.')).length, echo,
  };
}