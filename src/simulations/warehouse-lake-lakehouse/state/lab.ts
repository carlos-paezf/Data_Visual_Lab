/**
 * Capa de datos del capítulo 16 (laboratorio e incidentes): construye y cachea las ejecuciones del laboratorio. Calcular un experimento puede costar
 * hasta el límite declarado (`LAB_REJECT_MS`), así que el resultado se guarda por selección: el modelo de vista se reconstruye en cada paso de la
 * reproducción y nunca debe volver a ejecutar `labExecute`. No recalcula ninguna regla del dominio.
 */
import type { Run } from '../domain';
import type { Variant } from '../content/chapters/common';
import { buildIncidentRun, buildLabRun, defaultsOf, type LabSelection } from '../integration/scenarios-e16';

export type { LabSelection } from '../integration/scenarios-e16';

const cache = new Map<string, Run>();

/** Selección por defecto de una variante del capítulo 16 (la de `variant.options.variantId`). */
export const labDefaultsFor = (variant: Variant): LabSelection => defaultsOf(variant.options?.variantId ?? '');

/** Variante de incidentes: el capítulo la reconoce por el identificador de su escenario. */
export const isIncidentVariant = (variant: Variant): boolean => variant.scenario === 'E16-incident';

/** Ejecución del capítulo 16 para una variante y una selección (en caché). Un rechazo del dominio es un error de programación. */
export function labRunFor(variant: Variant, sel: LabSelection | undefined): Run {
  const s = sel ?? labDefaultsFor(variant);
  const variantId = variant.options?.variantId ?? '';
  const incident = isIncidentVariant(variant);
  const key = incident ? `inc|${s.incidentId}` : `lab|${variantId}|${JSON.stringify({ p: s.params, h: s.hypothesis })}`;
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
