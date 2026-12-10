/**
 * Cifras de los capítulos 4 a 9 derivadas del motor (estándar §13: ninguna cifra escrita a mano). Cada función lee los modelos de vista en la
 * última posición de la ejecución, de modo que los textos y las respuestas dicen lo mismo que las vistas.
 */
import type { Variant } from '../content/chapters/common';
import { catalogModel, governanceModel, impactModel, rootCauseModel, versionsModel, type CatalogModel, type GovernanceModel, type ImpactModel, type RootCauseModel, type VersionsModel } from './analysis';
import { columnsModel, contributionsModel, graphModel, runsModel, type GraphSelection, type CellSelection, type ColumnEdgeRow, type ColumnHop, type ColumnSelection, type ContributionItem, type RelatedRow, type RunRow, type TableDep } from './model';
import type { Role } from '../domain';
import { exportModel, type ExportModel } from './lineageExport';
import { traceRunFor, type TraceKey } from './runs';

export interface ColumnFact { readonly column: string; readonly incoming: readonly ColumnEdgeRow[] }

/** Columnas de un dataset con las aristas de columna que llegan a cada una. */
export function datasetColumns(key: TraceKey, dataset: ColumnSelection['dataset']): readonly ColumnFact[] {
  const t = traceRunFor(key);
  const first = columnsModel(t, { dataset, column: '' }, 'analista', t.steps.length);
  const columns = first.choices.find((c) => c.dataset === dataset)?.columns ?? [];
  if (columns.length === 0) return [];
  const m = columnsModel(t, { dataset, column: columns[0] }, 'analista', t.steps.length);
  return m.overview.map((o) => ({ column: o.column, incoming: o.incoming }));
}

export interface ColumnTrail {
  readonly nodes: number;
  readonly hops: readonly ColumnHop[];
  readonly upEnds: readonly string[];
  readonly downEnds: readonly string[];
}
/** Recorrido de una columna hacia las fuentes y hacia los consumidores. */
export function columnTrail(key: TraceKey, sel: ColumnSelection): ColumnTrail {
  const t = traceRunFor(key);
  const m = columnsModel(t, sel, 'analista', t.steps.length);
  return { nodes: m.up.nodes + m.down.nodes, hops: m.up.hops, upEnds: m.up.ends, downEnds: m.down.ends };
}

export interface CellFacts {
  readonly value: number | null;
  readonly distinct: number;
  readonly contributions: number;
  readonly sum: number | null;
  readonly items: readonly ContributionItem[];
  readonly related: readonly RelatedRow[];
  readonly exact: boolean;
}
/** Valor de una celda y filas que la forman. */
export function cellFacts(key: TraceKey, cell: CellSelection): CellFacts {
  const t = traceRunFor(key);
  const m = contributionsModel(t, cell, 'analista', t.steps.length);
  return {
    value: m.value && m.value.kind === 'value' ? m.value.value : null, distinct: m.distinct, contributions: m.contributions, sum: m.sum, items: m.items, related: m.related,
    exact: m.reconstruction?.kind === 'exact',
  };
}

/** Ejecuciones del registro al final de la reproducción. */
export function runRows(key: TraceKey): readonly RunRow[] {
  const t = traceRunFor(key);
  return runsModel(t, { runId: t.run.runs[0].runId }, 'analista', t.steps.length).rows;
}
export const runById = (key: TraceKey, runId: string): RunRow => {
  const r = runRows(key).find((x) => x.runId === runId);
  if (!r) throw new Error(`la ejecución ${runId} no existe en ${key}`);
  return r;
};

/** Aristas de tabla de entrada de un dataset (la regla de validación es una de ellas). */
export function tableDeps(key: TraceKey, dataset: ColumnSelection['dataset']): readonly TableDep[] {
  const t = traceRunFor(key);
  const first = columnsModel(t, { dataset, column: '' }, 'analista', t.steps.length);
  const column = first.choices.find((c) => c.dataset === dataset)?.columns[0] ?? '';
  return columnsModel(t, { dataset, column }, 'analista', t.steps.length).tableDeps;
}

/** Modelos de los capítulos 10 a 13 en la variante dada (rol analista): las conclusiones y las respuestas citan exactamente lo que muestran las vistas. */
export const versionsFacts = (v: Variant): VersionsModel => versionsModel(traceRunFor(v.scenario), v, 'analista');
export const impactFacts = (v: Variant): ImpactModel => impactModel(traceRunFor(v.scenario), v, 'analista');
export const rootCauseFacts = (v: Variant): RootCauseModel => rootCauseModel(traceRunFor(v.scenario), v, 'analista');
export const catalogFacts = (v: Variant): CatalogModel => catalogModel(traceRunFor(v.scenario), v, 'analista');

/** Capítulos 14 y 15: gobierno por rol y exportación de eventos (el rol por omisión es el analista: el que menos ve). */
export const governanceFacts = (v: Variant, role: Role = 'analista'): GovernanceModel => governanceModel(traceRunFor(v.scenario), v, role);
export const exportFacts = (v: Variant, runId: string, role: Role = 'analista'): ExportModel => exportModel(traceRunFor(v.scenario), runId, role);

/** Insignias «+n» que lleva cada nodo de un recorrido (nodos que quedan más allá de la profundidad elegida): es lo que se lee en el lienzo. */
export function depthBadges(key: TraceKey, selection: GraphSelection): readonly { readonly name: string; readonly hidden: number }[] {
  const t = traceRunFor(key);
  return graphModel(t, selection, 'analista', t.steps.length).nodes.filter((n) => n.hiddenBeyond > 0).map((n) => ({ name: n.name, hidden: n.hiddenBeyond }));
}