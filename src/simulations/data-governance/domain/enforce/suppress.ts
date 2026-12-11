/**
 * Supresión de grupos pequeños (especificación §5.3, I14): cuenta titulares DISTINTOS por grupo, no filas.
 * Los grupos suprimidos desaparecen del resultado y no se nombran; solo se cuenta cuántos fueron.
 */
export interface Holders {
  readonly holders: readonly string[];
}

export function suppressSmallGroups<T extends Holders>(groups: readonly T[], k: number): { readonly kept: T[]; readonly suppressed: number } {
  const kept = groups.filter((g) => new Set(g.holders).size >= k);
  return { kept, suppressed: groups.length - kept.length };
}
