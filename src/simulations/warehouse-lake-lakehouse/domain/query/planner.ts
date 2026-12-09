/**
 * Planificador (D.8, Apéndice A3/A4). Produce un `Plan` inmutable SIN contadores: árbol (lista ordenada) de
 * operadores `ResolveTable → ResolveMetadata → ListOrSelectFiles → (PartitionPrune) → (FileSkip) → OpenFile →
 * (RowGroupSkip) → Scan → Filter → (Join) → Aggregate → Sort → Result`. El ejecutor sigue el plan.
 */
import type { FileFormat, ProfileId } from '../contract';
import type { Optimizations, OperatorKind, ParamValue, Plan, PlanOperator, PlanSource, Query } from '../types';
import { OPTIMIZATIONS_ALL } from '../types';
import { deepFreeze } from '../util';
import { resolveOptimizations } from './profiles';
import { aggregateLabel } from './validate';

export interface PlanInput {
  readonly profile: ProfileId;
  readonly source: PlanSource;
  readonly optimizations?: Optimizations;
  /** Formato de los archivos si se conoce (permite explicar optimizaciones no aplicables). */
  readonly format?: FileFormat | null;
  /** Columnas de partición de la tabla si se conocen: cada operador muestra solo los predicados que realmente usa (R1-04). */
  readonly partitionSpec?: readonly string[];
}

const predicateText = (p: Query['filters'][number]): string =>
  `${p.column} ${p.op} ${Array.isArray(p.value) ? `(${p.value.map(String).join(', ')})` : String(p.value)}`;

/** Columnas de la consulta (para la proyección del Scan); se resuelven contra el esquema en la ejecución. */
export function queryColumns(q: Query): readonly string[] {
  const s = new Set<string>();
  q.select.forEach((c) => s.add(c));
  q.groupBy.forEach((c) => s.add(c));
  q.filters.forEach((f) => s.add(f.column));
  q.aggregates.forEach((a) => a.column !== '*' && s.add(a.column));
  if (q.join) s.add(q.join.on);
  return [...s];
}

export function planQuery(query: Query, input: PlanInput): Plan {
  const requested = input.optimizations ?? OPTIMIZATIONS_ALL;
  const { effective, ignored } = resolveOptimizations(input.profile, input.format ?? null, requested);
  const tableProfile = input.source === 'table';
  const ops: { kind: OperatorKind; description: string; params: Record<string, ParamValue> }[] = [];
  const add = (kind: OperatorKind, description: string, params: Record<string, ParamValue> = {}): void => {
    ops.push({ kind, description, params });
  };

  add('ResolveTable', `Resolver la tabla ${query.table}${tableProfile ? ' y fijar la versión (snapshot)' : ''}`, {
    table: query.table,
    version: query.version ?? 'current',
  });
  add('ResolveMetadata', tableProfile ? 'Leer esquema, particiones, manifiesto y archivos de borrado de la versión' : input.source === 'lake-catalog' ? 'Leer la entrada del catálogo' : 'Usar el esquema de lectura declarado (sin metadatos de tabla)', { source: input.source });
  add('ListOrSelectFiles', tableProfile ? 'Seleccionar archivos del manifiesto' : input.source === 'lake-catalog' ? 'Seleccionar los archivos activos registrados en el catálogo' : 'Listar la carpeta del almacén', {
    mode: tableProfile ? 'manifest' : input.source === 'lake-catalog' ? 'catalog' : 'listing',
  });
  // Sin conocer la partición se listan todos los filtros (comportamiento anterior); con ella, cada operador solo los suyos.
  const spec = input.partitionSpec;
  const allFilters = query.filters.map(predicateText);
  const partitionFilters = spec ? query.filters.filter((f) => spec.includes(f.column)).map(predicateText) : allFilters;
  const statFilters = spec ? query.filters.filter((f) => !spec.includes(f.column)).map(predicateText) : allFilters;
  if (effective.partitionPruning) add('PartitionPrune', 'Descartar archivos por el valor de partición de la ruta (sin abrirlos)', { predicates: partitionFilters });
  if (effective.dataSkipping && tableProfile) {
    add('FileSkip', 'Descartar archivos con estadísticas de metadatos de tabla (sin abrirlos; solo si describen la versión actual del archivo)', {
      statsPolicy: effective.statsPolicy,
      predicates: statFilters,
    });
  }
  add('OpenFile', 'Abrir los archivos restantes y leer su pie o cabecera', {});
  if (effective.dataSkipping) add('RowGroupSkip', 'Descartar grupos de filas con las estadísticas del pie', { predicates: statFilters });
  add('Scan', 'Leer grupos y columnas; aplicar archivos de borrado', {
    projection: effective.projectionPruning ? queryColumns(query) : '*',
    pushdown: effective.predicatePushdown,
  });
  if (query.filters.length > 0) add('Filter', 'Descartar las filas que no cumplen la conjunción de filtros', { predicates: allFilters });
  if (query.join) add('Join', `Unir con ${query.join.dim} por ${query.join.on}`, { dim: query.join.dim, on: query.join.on });
  if (query.groupBy.length > 0 || query.aggregates.length > 0) {
    add('Aggregate', 'Agrupar y agregar', { groupBy: query.groupBy, aggregates: query.aggregates.map(aggregateLabel) });
  }
  if (query.orderBy && query.orderBy.length > 0) add('Sort', 'Ordenar', { orderBy: query.orderBy.map((o) => `${o.column} ${o.direction}`) });
  add('Result', 'Entregar el resultado', {});

  const operators: PlanOperator[] = ops.map((o, i) => ({ id: `op${i + 1}`, kind: o.kind, description: o.description, params: o.params }));
  return deepFreeze({ profile: input.profile, source: input.source, query, requested, effective, ignored, operators });
}
