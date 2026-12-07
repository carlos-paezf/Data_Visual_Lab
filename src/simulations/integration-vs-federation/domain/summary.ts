import type { Relation } from './types';

export interface Totals { transacciones: number; ventas: number }

/** Totales del indicador (suma de transacciones y ventas de todos los grupos). Un NULL suma 0 y se declara aparte. */
export function totalsOf(rel: Relation): Totals {
  return rel.rows.reduce<Totals>((a, r) => ({ transacciones: a.transacciones + Number(r.transacciones ?? 0), ventas: a.ventas + Number(r.ventas ?? 0) }), { transacciones: 0, ventas: 0 });
}
