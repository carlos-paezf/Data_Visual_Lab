/**
 * Control de concurrencia optimista (D.6 + Apéndice A5). La regla de conflicto compara la huella de la escritura que
 * intenta publicar (H) con la de cada versión publicada desde su base (F):
 *  1. claves actualizadas/borradas por H que F también tocó (o insertó);
 *  2. archivos reescritos (CoW, overwrite, compactación) o archivos objetivo de borrados MoR en común;
 *  3. overwrite (de H o de F) contra cualquier escritura en la misma partición (o en toda la tabla);
 *  4. dos cambios de esquema; rollback conflicta con todo.
 * MoR es CONSERVADOR por archivo objetivo: dos borrados/actualizaciones MoR sobre el mismo archivo de datos conflictúan
 * aunque sus claves sean disjuntas (los archivos de borrado por posición apuntan al mismo objetivo).
 * Un append puro no conflicta con otro append: sus claves repetidas las detecta la revalidación de invariantes tras el
 * rebase (el segundo aborta por `invariant`). No se fusiona automáticamente; no se declara serializabilidad.
 */
import type { ConflictPolicy } from '../contract';
import type { Footprint, Version } from './types';

export const POLICIES: readonly ConflictPolicy[] = ['abort', 'retry', 'fail-on-any'];

const inter = (a: readonly string[], b: readonly string[]): string[] => {
  const s = new Set(b);
  return a.filter((x) => s.has(x));
};
const touchedFiles = (f: Footprint): string[] => [...f.removedFiles, ...f.targetFiles];
const isEmptyEffect = (f: Footprint): boolean => f.kind === 'create';

export function conflictBetween(h: Footprint, f: Footprint): string[] {
  if (isEmptyEffect(f)) return [];
  const out: string[] = [];
  for (const k of inter(h.writeKeys, [...f.writeKeys, ...f.insertKeys])) out.push(`clave ${k}`);
  // R1-05 (A5): dos escrituras que insertan la MISMA clave nueva conflictúan por clave, salvo append contra append (esa la detecta la
  // revalidación de invariantes tras el rebase y aborta por `invariant`).
  if (!(h.kind === 'append' && f.kind === 'append')) for (const k of inter(h.insertKeys, f.insertKeys)) out.push(`clave ${k}`);
  for (const p of inter(touchedFiles(h), touchedFiles(f))) out.push(`archivo ${p}`);
  if (h.overwrite || f.overwrite) {
    if (h.partitions === 'all' || f.partitions === 'all') out.push('partición *');
    else for (const p of inter(h.partitions, f.partitions)) out.push(`partición ${p === '' ? '(sin particionar)' : p}`);
  }
  if (h.schemaChange && f.schemaChange) out.push('esquema');
  return [...new Set(out)];
}

/**
 * Conflictos por la regla de overwrite/partición (regla 3) de `h` contra las versiones intercaladas. Tras un rebase por retry, las
 * claves y archivos en común se resuelven volviendo a planificar sobre la versión vigente (es precisamente lo que hace el rebase),
 * pero el solape de un overwrite con otra escritura en la misma partición no se puede reconciliar automáticamente: se evalúa con la
 * huella REBASADA (calculada contra el snapshot nuevo) y, si aparece, el commit aborta por conflicto.
 */
export function overwriteConflictsSince(h: Footprint, intervening: readonly Version[]): string[] {
  return conflictsSince(h, intervening).filter((c) => c.startsWith('partición'));
}

/** Conflictos de `h` contra todas las versiones publicadas después de su base. `null` = historial intermedio no disponible. */
export function conflictsSince(h: Footprint, intervening: readonly Version[]): string[] {
  return [...new Set(intervening.flatMap((v) => conflictBetween(h, v.footprint)))];
}
