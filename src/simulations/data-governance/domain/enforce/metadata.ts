/**
 * Metadatos del catálogo (especificación §5.3, M22, M22b, M23): estadísticas por columna (distintos, mínimo, máximo,
 * ejemplos). `redact-metadata` las oculta (`stats: null`) en las columnas que el sujeto no recibe EN CLARO por ningún
 * permiso; el integrador inyecta cuáles son con `EnforceDeps.clearColumnsFor`.
 */
import { matchesAny } from '../ids';
import { compareScalars, hashKey } from '../query/relation';
import type { Asset, ColumnId, ColumnStatsView, PolicySet, Row, Scalar } from '../types';

const EXAMPLES = 3;

type Stats = NonNullable<ColumnStatsView['stats']>;

function statsOf(column: ColumnId, rows: readonly Row[]): Stats {
  const seen = new Set<string>();
  const distinct: Scalar[] = [];
  for (const r of rows) {
    const v = r[column] ?? null;
    if (v === null) continue;
    const h = hashKey(v);
    if (seen.has(h)) continue;
    seen.add(h);
    distinct.push(v);
  }
  const ordered = [...distinct].sort(compareScalars);
  return { distinct: distinct.length, min: ordered.length > 0 ? ordered[0] : null, max: ordered.length > 0 ? ordered[ordered.length - 1] : null, examples: distinct.slice(0, EXAMPLES) };
}

/**
 * Umbral `k` de un activo agregado (A.18, R1-5): el mayor `suppress-small-groups` de los permisos de la política cuyo objetivo cubre el activo.
 * Sin ninguno es 0 (no se descarta ningún grupo).
 */
export function groupThreshold(policy: PolicySet, assetId: string): number {
  let k = 0;
  for (const rule of policy.rules) {
    if (rule.effect !== 'permit' || !rule.target.resources.some((s) => matchesAny(s.assets, assetId))) continue;
    for (const o of rule.obligations) if (o.kind === 'suppress-small-groups') k = Math.max(k, o.k);
  }
  return k;
}

/** Vista del catálogo de un activo. `visible(col)` dice si las estadísticas de esa columna se muestran. */
export function catalogView(asset: Asset, rows: readonly Row[], visible: (column: ColumnId) => boolean): ColumnStatsView[] {
  return asset.columns.map((c) => ({ column: c.id, type: c.type, classification: c.classification, stats: visible(c.id) ? statsOf(c.id, rows) : null }));
}
