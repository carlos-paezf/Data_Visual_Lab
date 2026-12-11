/**
 * Supresión por unidades (§5.6, A.13). Un `delete` se descompone, en el orden del catálogo de activos, en:
 *  - por cada activo de clientes (con las columnas de contacto): `contacto` y `resto`;
 *  - por cada otro activo con titulares (ventas): `fila`.
 * Está DIFERIDA (`legal-hold`) toda unidad `fila` de un activo que cubre una conservación vigente en `t`, y las unidades
 * `resto` del mismo titular (los agregados de las ventas retenidas dependen de ellas). `contacto` se ejecuta de inmediato
 * salvo que la conservación cubra directamente ese activo. Las demás se ejecutan.
 */
import { CONTACT_COLUMNS } from '../data/scenario';
import { matchesAny } from '../ids';
import type { Asset, AssetId, DataSubjectId, DecisionContext, DeletionUnit, HoldId, LegalHold } from '../types';

export type UnitKind = 'contacto' | 'resto' | 'fila';

const isClientesLike = (a: Asset): boolean => CONTACT_COLUMNS.every((c) => a.columns.some((x) => x.id === c));

export function unitKind(u: Pick<DeletionUnit, 'columns'>): UnitKind {
  if (u.columns === 'row') return 'fila';
  const isContact = u.columns.length === CONTACT_COLUMNS.length && CONTACT_COLUMNS.every((c) => (u.columns as readonly string[]).includes(c));
  return isContact ? 'contacto' : 'resto';
}

/** Notación de la matriz: `asset:C05:contacto|resto|fila`. */
export function unitKey(u: Pick<DeletionUnit, 'asset' | 'dataSubject' | 'columns'>): string {
  return `${u.asset}:${u.dataSubject}:${unitKind(u)}`;
}

/** Conservaciones vigentes en `t` que cubren al titular. */
export function activeHolds(holds: readonly LegalHold[], dataSubject: DataSubjectId, t: number): LegalHold[] {
  return holds.filter((h) => h.from <= t && (h.liftedAt === undefined || t < h.liftedAt) && h.dataSubjects.includes(dataSubject));
}

export interface UnitPlan {
  readonly units: readonly DeletionUnit[];
  readonly deferred: readonly DeletionUnit[];
  readonly executed: readonly DeletionUnit[];
  /** Conservación que difiere algo (la primera). */
  readonly holdId?: HoldId;
}

/** Plan de unidades. Con `honorHolds = false` (D-HOLD desactivada, incidente 8) todo se ejecuta. */
export function planDeletion(patterns: readonly string[], dataSubject: DataSubjectId, t: number, ctx: Pick<DecisionContext, 'assets' | 'holds'>, honorHolds: boolean): UnitPlan {
  const matched = ctx.assets.filter((a) => a.dataSubjectColumn !== null && matchesAny(patterns, a.id));
  const holds = honorHolds ? activeHolds(ctx.holds, dataSubject, t) : [];
  const holdOf = (asset: AssetId): LegalHold | undefined => holds.find((h) => matchesAny(h.assets, asset));
  // A.18 (R1-4, I9): cualquier conservación en vigor sobre el titular, aunque la solicitud no nombre el activo retenido.
  const titularHold = holds[0];

  const units: DeletionUnit[] = [];
  const defer = (asset: AssetId, columns: DeletionUnit['columns'], hold: LegalHold | undefined): DeletionUnit =>
    hold ? { asset, dataSubject, columns, status: 'deferred', holdId: hold.id } : { asset, dataSubject, columns, status: 'executed' };

  for (const a of matched) {
    const direct = holdOf(a.id);
    if (isClientesLike(a)) {
      units.push(defer(a.id, [...CONTACT_COLUMNS], direct));
      units.push(
        defer(
          a.id,
          a.columns.map((c) => c.id).filter((c) => !CONTACT_COLUMNS.includes(c)),
          direct ?? titularHold,
        ),
      );
    } else {
      units.push(defer(a.id, 'row', direct));
    }
  }
  const deferred = units.filter((u) => u.status === 'deferred');
  return { units, deferred, executed: units.filter((u) => u.status === 'executed'), ...(deferred[0]?.holdId !== undefined ? { holdId: deferred[0].holdId } : {}) };
}
