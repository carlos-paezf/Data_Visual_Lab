/**
 * Acumulación y orden canónico de obligaciones (§5.3). Aquí solo se fija el ORDEN y se eliminan las duplicadas idénticas:
 * la escala de fuerza por columna y el orden de aplicación son del PEP (`enforce/`), no del PDP.
 *
 * Orden canónico: por tipo según `OBLIGATION_KINDS`, después por columna, después por `ruleId`.
 */
import { OBLIGATION_KINDS } from '../contract';
import { compareIds } from '../ids';
import type { Obligation } from '../types';

export interface SourcedObligation {
  readonly obligation: Obligation;
  /** Regla, excepción u origen (`~origen`) de la que procede. */
  readonly ruleId: string;
}

function columnKey(o: Obligation): string {
  switch (o.kind) {
    case 'mask':
    case 'pseudonymize':
    case 'generalize':
    case 'row-filter':
      return o.column;
    case 'project-only':
      return o.columns.join(',');
    default:
      return '';
  }
}

/** Clave de identidad estable: dos obligaciones con la misma clave son idénticas. */
export function obligationKey(o: Obligation): string {
  const rec = o as unknown as Record<string, unknown>;
  return JSON.stringify(Object.keys(rec).sort().map((k) => [k, rec[k]]));
}

export function canonicalObligations(items: readonly SourcedObligation[]): Obligation[] {
  const kindIndex = (o: Obligation): number => OBLIGATION_KINDS.indexOf(o.kind);
  const sorted = [...items].sort(
    (a, b) =>
      kindIndex(a.obligation) - kindIndex(b.obligation) ||
      compareIds(columnKey(a.obligation), columnKey(b.obligation)) ||
      compareIds(a.ruleId, b.ruleId) ||
      compareIds(obligationKey(a.obligation), obligationKey(b.obligation)),
  );
  const seen = new Set<string>();
  const out: Obligation[] = [];
  for (const s of sorted) {
    const k = obligationKey(s.obligation);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(s.obligation);
  }
  return out;
}
