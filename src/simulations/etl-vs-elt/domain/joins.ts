import type { PipelineState, Value } from './types';

export type JoinType = 'inner' | 'left' | 'right' | 'full';
export type Cardinality = '1:1' | '1:N' | 'N:1' | 'N:M';

export interface JoinRow { id: string; key: Value; label: string; amount?: number }
export interface JoinPair { left: string | null; right: string | null; key: Value }

export interface JoinResult {
  type: JoinType;
  /** Filas del resultado, en orden: cada una empareja una fila izquierda con una derecha (o con nada). */
  pairs: readonly JoinPair[];
  /** Emparejamientos reales (clave igual en ambos lados), con independencia del tipo de JOIN. */
  matches: readonly JoinPair[];
  leftOnly: readonly string[];
  rightOnly: readonly string[];
  cardinality: Cardinality;
  /** Filas izquierdas de más por claves repetidas a la derecha. */
  multiplied: number;
  /** Suma de `amount` de las filas izquierdas del resultado (para ver cómo un join infla un indicador). */
  sum: number;
  /** Suma de `amount` de la tabla izquierda antes del JOIN. */
  sumBefore: number;
}

/**
 * JOIN por igualdad sobre una clave. Una clave nula no coincide con nada (como en SQL).
 * El resultado conserva el orden de la tabla izquierda y, al final, las filas derechas sin pareja.
 */
export function join(left: readonly JoinRow[], right: readonly JoinRow[], type: JoinType): JoinResult {
  const matches: JoinPair[] = [];
  const pairs: JoinPair[] = [];
  const leftOnly: string[] = [];
  const usedRight = new Set<string>();
  let multiplied = 0;
  for (const l of left) {
    const hits = l.key === null ? [] : right.filter((r) => r.key === l.key);
    if (!hits.length) {
      leftOnly.push(l.id);
      if (type === 'left' || type === 'full') pairs.push({ left: l.id, right: null, key: l.key });
      continue;
    }
    multiplied += hits.length - 1;
    for (const r of hits) {
      usedRight.add(r.id);
      const pair = { left: l.id, right: r.id, key: l.key };
      matches.push(pair);
      pairs.push(pair);
    }
  }
  const rightOnly = right.filter((r) => !usedRight.has(r.id)).map((r) => r.id);
  if (type === 'right' || type === 'full') for (const id of rightOnly) pairs.push({ left: null, right: id, key: right.find((r) => r.id === id)?.key ?? null });
  const perKey = (rows: readonly JoinRow[]) => {
    const m = new Map<Value, number>();
    rows.forEach((r) => { if (r.key !== null) m.set(r.key, (m.get(r.key) ?? 0) + 1); });
    return m;
  };
  const [lk, rk] = [perKey(left), perKey(right)];
  const shared = [...lk.keys()].filter((k) => rk.has(k));
  const manyLeft = shared.some((k) => (lk.get(k) ?? 0) > 1);
  const manyRight = shared.some((k) => (rk.get(k) ?? 0) > 1);
  const amountOf = (id: string | null) => left.find((l) => l.id === id)?.amount ?? 0;
  return {
    type, pairs, matches, leftOnly, rightOnly, multiplied,
    cardinality: manyLeft && manyRight ? 'N:M' : manyRight ? '1:N' : manyLeft ? 'N:1' : '1:1',
    sum: pairs.reduce((s, p) => s + amountOf(p.left), 0),
    sumBefore: left.reduce((s, l) => s + (l.amount ?? 0), 0),
  };
}

/**
 * Tablas del JOIN de enriquecimiento tal como llegan a él: las transacciones que superaron las reglas
 * anteriores (incluidas las que la validación referencial aparta) y el catálogo de clientes.
 */
export function joinInputs(state: PipelineState): { left: JoinRow[]; right: JoinRow[] } {
  const reaches = state.records.filter((r) => r.status === 'active' || r.status === 'published' || r.status === 'dropped'
    || r.issue?.ruleId === 'FK_CUSTOMER' || r.issue?.ruleId === 'CATALOG_UNIQUE');
  return {
    left: reaches.filter((r) => 'customer_id' in r.values).map((r) => ({
      id: r.rid, key: r.values.customer_id, label: `${r.values.transaction_id} · ${r.values.customer_id}`,
      amount: typeof r.values.amount === 'number' ? r.values.amount : 0,
    })),
    right: state.catalog.map((c) => ({ id: c.key, key: c.customer_id, label: `${c.customer_id} · ${c.city}` })),
  };
}
