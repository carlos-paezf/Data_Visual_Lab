/**
 * Forma de la consulta: única fuente de los USOS de columnas (§5.4) y de las columnas solicitadas. La comparten el PDP
 * (D-USO-INDIRECTO, D-FINALIDAD) y el PEP sin importarse entre sí. El oráculo NO la importa: la recalcula.
 */
import type { Asset, ColumnRef, ColumnUse, QueryShape } from './types';

/** Usos en orden canónico: filtros, unión (izquierda, derecha), orden, agrupación. Sin duplicados (uso + columna). */
export function usesOf(shape: QueryShape): ColumnUse[] {
  const out: ColumnUse[] = [];
  const seen = new Set<string>();
  const add = (usage: ColumnUse['usage'], col: ColumnRef): void => {
    const key = `${usage}|${col.asset}|${col.column}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ usage, col });
  };
  for (const p of shape.predicates) add('filter', p.col);
  if (shape.join) {
    add('join', shape.join.left);
    add('join', shape.join.right);
  }
  for (const c of shape.sort ?? []) add('sort', c);
  for (const c of shape.aggregate?.groupBy ?? []) add('groupBy', c);
  return out;
}

/**
 * Columnas solicitadas para EXPOSICIÓN: la proyección explícita, o todas las de cada origen si es `'all'` (comodín,
 * `wildcard = true`). En una agregación, la exposición es la agrupación; las medidas no exponen valores de fila.
 */
export function requestedColumns(shape: QueryShape, assets: readonly Asset[]): { readonly columns: readonly ColumnRef[]; readonly wildcard: boolean } {
  if (shape.projection !== 'all') return { columns: shape.projection, wildcard: false };
  const columns: ColumnRef[] = [];
  for (const id of shape.source) {
    const a = assets.find((x) => x.id === id);
    for (const c of a?.columns ?? []) columns.push({ asset: id, column: c.id });
  }
  return { columns, wildcard: true };
}

/** Columnas medidas (valores de fila que entran en una agregación sin exponerse). */
export function measuredColumns(shape: QueryShape): ColumnRef[] {
  return (shape.aggregate?.measures ?? []).flatMap((m) => (m.col ? [m.col] : []));
}
