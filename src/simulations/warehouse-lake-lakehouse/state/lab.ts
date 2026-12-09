/**
 * Capa de datos del capítulo 16 (laboratorio e incidentes): construye y cachea las ejecuciones del laboratorio. Calcular un experimento puede costar
 * hasta el límite declarado (`LAB_REJECT_MS`), así que el resultado se guarda por selección: el modelo de vista se reconstruye en cada paso de la
 * reproducción y nunca debe volver a ejecutar `labExecute`. No recalcula ninguna regla del dominio.
 */
import { resolveLabParams, type Run } from '../domain';
import type { Variant } from '../content/chapters/common';
import { buildIncidentRun, buildLabRun, defaultsOf, type LabSelection } from '../integration/scenarios-e16';

export type { LabSelection } from '../integration/scenarios-e16';

const cache = new Map<string, Run>();

/** Selección por defecto de una variante del capítulo 16 (la de `variant.options.variantId`). */
export const labDefaultsFor = (variant: Variant): LabSelection => defaultsOf(variant.options?.variantId ?? '');

/** Variante de incidentes: el capítulo la reconoce por el identificador de su escenario. */
export const isIncidentVariant = (variant: Variant): boolean => variant.scenario === 'E16-incident';

/**
 * Clave de caché (R4-08): se normaliza ANTES de serializar. `resolveLabParams` nunca lanza y devuelve los parámetros solicitados ya como
 * primitivos (texto, número, booleano o null), así que ningún valor hostil (BigInt, ciclos, getters) llega a `JSON.stringify`.
 */
function cacheKeyOf(s: LabSelection): string {
  try {
    const r = resolveLabParams(s.params);
    let h = 'none';
    const hyp = s.hypothesis;
    if (hyp !== null && hyp !== undefined) {
      const m = (hyp as { metric?: unknown }).metric;
      const e = (hyp as { expect?: unknown }).expect;
      h = `${typeof m === 'string' ? m : '?'}/${typeof e === 'string' ? e : '?'}`;
    }
    return JSON.stringify([r.status, r.requested, r.reasons, h]);
  } catch {
    return 'sin-clave';
  }
}

/** Ejecución del capítulo 16 para una variante y una selección (en caché). Un rechazo del dominio es un error de programación. */
export function labRunFor(variant: Variant, sel: LabSelection | undefined): Run {
  const s = sel ?? labDefaultsFor(variant);
  const variantId = variant.options?.variantId ?? '';
  const incident = isIncidentVariant(variant);
  const key = incident ? `inc|${s.incidentId}` : `lab|${variantId}|${cacheKeyOf(s)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = incident ? buildIncidentRun(s.incidentId) : buildLabRun(s, variantId);
  if (result.status !== 'ok') throw new Error(`Ejecución rechazada por el dominio: ${result.reason}`);
  if (cache.size > 24) cache.clear();
  cache.set(key, result.run);
  return result.run;
}

/** Cede el hilo para que la interfaz pinte «Ejecutando…» antes de un cálculo largo (sin `requestAnimationFrame`, un `setTimeout`). */
export const defer = (f: () => void): void => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(f, 0));
  else setTimeout(f, 0);
};
