import { stateAt } from './catalog';
import { compare } from './operators';
import type { Catalog, Query, RunResult, Value } from './types';

/**
 * Linaje distribuido de una celda del resultado. Distingue:
 * - procedencia: qué registros de origen contribuyen (y con qué fila de la dimensión se emparejaron);
 * - ejecución: qué operadores del plan los transformaron y dónde corrieron;
 * - versión: qué versión de cada tabla se leyó, cuándo se leyó y cuándo se había modificado.
 * Se reconstruye desde las versiones registradas en la ejecución, no desde el estado actual de las fuentes.
 */

export interface FactContribution { source: string; table: string; key: string; version: number; customer: Value; amount: Value; dimKey: string | null; dimVersion: number | null }

export interface Lineage {
  group: Value;
  value: { transacciones: Value; ventas: Value } | null;
  provenance: FactContribution[];
  dimensionRows: { source: string; table: string; key: string; version: number; city: Value }[];
  execution: { node: string; op: string; location: string; label: string; pushed: boolean }[];
  versions: { table: string; version: number; readAt: number; modifiedAt: number }[];
  excluded: readonly string[];
  status: RunResult['status'];
  evaluatedAt: number;
  /** La suma y el conteo de las contribuciones reconstruyen la celda. */
  reconstructs: boolean;
}

export function lineageOf(catalog: Catalog, q: Query, r: RunResult, group: Value): Lineage {
  const readTime = (key: string) => r.snapshot.readAt[key];
  const states = new Map<number, ReturnType<typeof stateAt>>();
  const tableAt = (source: string, table: string, t: number) => {
    if (!states.has(t)) states.set(t, stateAt(catalog, t));
    return states.get(t)!.find((s) => s.id === source)!.tables.find((x) => x.name === table)!;
  };
  const dimRef = q.dimension;
  const dimKey = dimRef ? `${dimRef.source}.${dimRef.table}` : null;
  const dimTable = dimRef && dimKey && readTime(dimKey) !== undefined ? tableAt(dimRef.source, dimRef.table, readTime(dimKey)) : null;
  const df = q.dimFilter ?? null;
  const dimRows = dimTable && dimRef
    ? dimTable.rows.filter((d) => !df || compare(d[dimRef.map[df.column]] ?? null, df.op, df.value))
    : [];

  // Índice de la dimensión por clave (con duplicados): el linaje es lineal en el número de hechos.
  const dimIndex = new Map<Value, typeof dimRows>();
  if (dimRef && q.join) for (const d of dimRows) {
    const k = d[dimRef.map[q.join.dimKey]] ?? null;
    if (k === null) continue;
    dimIndex.set(k, [...(dimIndex.get(k) ?? []), d]);
  }
  const provenance: FactContribution[] = [];
  for (const ref of q.facts) {
    const key = `${ref.source}.${ref.table}`;
    if (readTime(key) === undefined) continue; // fuente excluida o caída: no aporta y se declara en `excluded`
    const t = tableAt(ref.source, ref.table, readTime(key));
    for (const row of t.rows) {
      if (q.filter && !compare(row[ref.map[q.filter.column]] ?? null, q.filter.op, q.filter.value)) continue;
      const cust = row[ref.map[q.join?.factKey ?? 'customer_id']] ?? null;
      const base = { source: ref.source, table: ref.table, key: String(row[t.key]), version: t.version, customer: cust, amount: row[ref.map.amount] ?? null };
      const matches = dimRef && q.join && cust !== null ? dimIndex.get(cust) ?? [] : [];
      const groupOf = (d: (typeof dimRows)[number] | null): Value => {
        if (!q.groupBy) return 'total';
        if (!d) return q.unmatchedLabel;
        return d[dimRef!.map[q.groupBy]] ?? q.unmatchedLabel;
      };
      if (matches.length) {
        for (const d of matches) if (groupOf(d) === group) provenance.push({ ...base, dimKey: String(d[dimTable!.key]), dimVersion: dimTable!.version });
      } else if ((!q.join || q.join.type === 'left') && groupOf(null) === group) {
        provenance.push({ ...base, dimKey: null, dimVersion: null });
      }
    }
  }
  const cell = r.result.rows.find((x) => (q.groupBy ? x[q.groupBy] : 'total') === group) ?? null;
  const value = cell ? { transacciones: cell.transacciones ?? null, ventas: cell.ventas ?? null } : null;
  const sum = provenance.reduce((a, c) => a + (typeof c.amount === 'number' ? c.amount : 0), 0);
  const reconstructs = !!value && value.transacciones === provenance.length && value.ventas === (provenance.some((c) => typeof c.amount === 'number') ? sum : null);

  const usedDim = new Set(provenance.map((c) => c.dimKey).filter(Boolean));
  // R4-09: con join, la dimensión leída decide el grupo también por ausencia («Sin correspondencia»): su versión y sus
  // operadores forman parte del linaje aunque ninguna fila suya se haya emparejado.
  const dimDecides = !!(dimRef && q.join && dimTable && provenance.length);
  const contributingSources = new Set([...provenance.map((c) => c.source), ...((usedDim.size || dimDecides) && dimRef ? [dimRef.source] : [])]);
  // Ejecución: operadores de las ramas de las fuentes que contribuyen y los comunes (motor, DWH).
  const execution = r.steps.filter((s) => s.status === 'ok' && (s.node.location !== 'source' && s.node.location !== 'network' ? true : contributingSources.has(s.node.system)))
    .map((s) => ({ node: s.node.id, op: s.node.op, location: s.node.location, label: s.node.label, pushed: !!s.node.pushed }));
  const versions = Object.entries(r.snapshot.versions).filter(([k]) => contributingSources.has(k.split('.')[0]))
    .map(([table, version]) => ({ table, version, readAt: r.snapshot.readAt[table], modifiedAt: r.snapshot.modifiedAt[table] }));
  return {
    group, value, provenance,
    dimensionRows: dimRef && dimTable ? dimTable.rows.filter((d) => usedDim.has(String(d[dimTable.key]))).map((d) => ({ source: dimRef.source, table: dimRef.table, key: String(d[dimTable.key]), version: dimTable.version, city: d[dimRef.map.city ?? ''] ?? null })) : [],
    execution, versions, excluded: r.missing, status: r.status, evaluatedAt: r.snapshot.at, reconstructs,
  };
}
