/**
 * Vista efectiva y D-FINALIDAD (S-10, §5.2). Una columna NO está expuesta si la proyección la elimina, si tiene
 * `mask(total)` o si tiene `pseudonymize(con-clave)`. D-FINALIDAD solo juzga lo que sí queda expuesto, con la clasificación
 * VIGENTE de `ctx.assets` (un incidente de reclasificación cambia el activo).
 */
import { classificationRank, type Purpose } from '../contract';
import type { Asset, ColumnId, ColumnRef, Obligation } from '../types';

/** Intersección de todos los `project-only`, o `null` si no hay ninguno. */
export function projectionOf(obligations: readonly Obligation[]): ReadonlySet<ColumnId> | null {
  let acc = null as Set<ColumnId> | null;
  for (const o of obligations) {
    if (o.kind !== 'project-only') continue;
    acc = acc === null ? new Set(o.columns) : new Set([...acc].filter((c) => o.columns.includes(c)));
  }
  return acc;
}

/** Columnas cuyo valor deja de existir para el solicitante: `mask(total)` o `pseudonymize(con-clave)`. */
export function neutralizedColumns(obligations: readonly Obligation[]): ReadonlySet<ColumnId> {
  const out = new Set<ColumnId>();
  for (const o of obligations) {
    if (o.kind === 'mask' && o.method === 'total') out.add(o.column);
    else if (o.kind === 'pseudonymize' && o.mode === 'con-clave') out.add(o.column);
  }
  return out;
}

export interface EffectiveView {
  /** Columnas que el solicitante recibe de verdad. */
  readonly exposed: readonly ColumnRef[];
  readonly droppedByProjection: readonly ColumnRef[];
  readonly neutralized: readonly ColumnRef[];
}

export function effectiveView(refs: readonly ColumnRef[], obligations: readonly Obligation[]): EffectiveView {
  const projection = projectionOf(obligations);
  const neutral = neutralizedColumns(obligations);
  const exposed: ColumnRef[] = [];
  const droppedByProjection: ColumnRef[] = [];
  const neutralized: ColumnRef[] = [];
  for (const r of refs) {
    if (projection !== null && !projection.has(r.column)) droppedByProjection.push(r);
    else if (neutral.has(r.column)) neutralized.push(r);
    else exposed.push(r);
  }
  return { exposed, droppedByProjection, neutralized };
}

/**
 * Columnas expuestas con clasificación ≥ confidencial cuya lista `purposes` no contiene la finalidad. Una lista vacía no
 * admite ninguna finalidad (falla cerrado). Con finalidad `null` toda columna sensible incumple.
 */
export function purposeViolations(exposed: readonly ColumnRef[], assets: readonly Asset[], purpose: Purpose | null): ColumnRef[] {
  const floor = classificationRank('confidencial');
  const out: ColumnRef[] = [];
  for (const r of exposed) {
    const spec = assets.find((a) => a.id === r.asset)?.columns.find((c) => c.id === r.column);
    if (!spec || classificationRank(spec.classification) < floor) continue;
    if (purpose === null || !spec.purposes.includes(purpose)) out.push(r);
  }
  return out;
}

