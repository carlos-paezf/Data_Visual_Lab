import { stateAt } from './catalog';
import type { Catalog, CompareOp, Query, Value } from './types';

/**
 * Referencia independiente: calcula el resultado esperado de una consulta con bucles simples, sin planificador ni
 * operadores. Sirve para verificar que integración, federación y cualquier delegación dan el mismo resultado.
 * Devuelve un mapa grupo → agregados, sin orden.
 */
export function referenceResult(catalog: Catalog, q: Query, t: number): Map<Value, Record<string, Value>> {
  const sources = stateAt(catalog, t);
  const rowsOf = (source: string, table: string) => sources.find((s) => s.id === source)!.tables.find((x) => x.name === table)!.rows;

  const facts: Record<string, Value>[] = [];
  for (const ref of q.facts) {
    for (const r of rowsOf(ref.source, ref.table)) {
      const canon: Record<string, Value> = {};
      for (const [c, col] of Object.entries(ref.map)) canon[c] = r[col] ?? null;
      facts.push(canon);
    }
  }
  const test = (a: Value, op: CompareOp, b: Value): boolean => {
    if (a === null || b === null || typeof a !== typeof b) return false;
    return op === '=' ? a === b : op === '!=' ? a !== b : op === '>' ? a > b : op === '>=' ? a >= b : op === '<' ? a < b : a <= b;
  };
  const kept = q.filter ? facts.filter((f) => test(f[q.filter!.column], q.filter!.op, q.filter!.value)) : facts;

  let joined: Record<string, Value>[] = kept;
  if (q.dimension && q.join) {
    const df = q.dimFilter ?? null;
    const dim = rowsOf(q.dimension.source, q.dimension.table).map((r) => {
      const canon: Record<string, Value> = {};
      for (const [c, col] of Object.entries(q.dimension!.map)) canon[c] = r[col] ?? null;
      return canon;
    }).filter((d) => !df || test(d[df.column], df.op, df.value));
    joined = [];
    for (const f of kept) {
      let matched = false;
      for (const d of dim) {
        if (f[q.join.factKey] !== null && f[q.join.factKey] === d[q.join.dimKey]) {
          matched = true;
          joined.push({ ...d, ...f });
        }
      }
      if (!matched && q.join.type === 'left') joined.push({ ...f });
    }
  }

  const groups = new Map<Value, Record<string, Value>[]>();
  for (const r of joined) {
    const raw = q.groupBy ? r[q.groupBy] ?? null : 'total';
    const k = raw === null ? q.unmatchedLabel : raw;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  if (!q.groupBy && groups.size === 0) groups.set('total', []);

  const out = new Map<Value, Record<string, Value>>();
  for (const [k, rows] of groups) {
    const rec: Record<string, Value> = {};
    for (const a of q.aggregates) {
      const vals = a.column ? rows.map((r) => r[a.column!]).filter((v): v is string | number => v !== null && v !== undefined) : [];
      const nums = vals.filter((v): v is number => typeof v === 'number');
      if (a.fn === 'count') rec[a.as] = a.column ? vals.length : rows.length;
      else if (a.fn === 'sum') rec[a.as] = nums.length ? nums.reduce((x, y) => x + y, 0) : null;
      else if (a.fn === 'avg') rec[a.as] = nums.length ? nums.reduce((x, y) => x + y, 0) / nums.length : null;
      else if (a.fn === 'min') rec[a.as] = vals.length ? vals.reduce((x, y) => (y < x ? y : x)) : null;
      else if (a.fn === 'max') rec[a.as] = vals.length ? vals.reduce((x, y) => (y > x ? y : x)) : null;
      else rec[a.as] = new Set(vals).size;
    }
    out.set(k, rec);
  }
  return out;
}
