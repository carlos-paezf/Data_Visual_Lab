/**
 * Roles y autoridad para las acciones privilegiadas (R2-11). Módulo sin dependencias: lo usan la validación de concesiones
 * (`contracts`), la gobernanza (retención) y las versiones (restauración y rollback) sin crear ciclos de importación.
 *
 * El rol que ejecuta una acción privilegiada es un DATO que se valida: un texto libre («x», «nadie») no tiene autoridad.
 */

export const ROLES = ['data-owner', 'data-steward', 'data-engineer', 'data-custodian', 'data-quality-analyst', 'data-scientist', 'auditor', 'consumidor'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Readonly<Record<Role, string>> = {
  'data-owner': 'Data Owner', 'data-steward': 'Data Steward', 'data-engineer': 'Data Engineer', 'data-custodian': 'Data Custodian',
  'data-quality-analyst': 'Data Quality Analyst', 'data-scientist': 'Data Scientist', auditor: 'Auditor', consumidor: 'Consumidor',
};

export const PRIVILEGED_ACTIONS = ['authorize-exception', 'retention-delete-attributes', 'retention-purge', 'rollback', 'restore'] as const;
export type PrivilegedAction = (typeof PRIVILEGED_ACTIONS)[number];

/** Quién puede ejecutar cada acción. Auditor, consumidor y científico de datos nunca modifican el lago ni autorizan excepciones. */
const AUTHORITY: Readonly<Record<PrivilegedAction, readonly Role[]>> = {
  'authorize-exception': ['data-owner', 'data-steward'],
  'retention-delete-attributes': ['data-owner', 'data-custodian'],
  'retention-purge': ['data-owner', 'data-custodian', 'data-engineer'],
  rollback: ['data-owner', 'data-steward', 'data-engineer'],
  restore: ['data-owner', 'data-steward', 'data-engineer'],
};
export const ACTION_LABEL: Readonly<Record<PrivilegedAction, string>> = {
  'authorize-exception': 'autorizar una excepción', 'retention-delete-attributes': 'eliminar atributos restringidos de Bronze', 'retention-purge': 'purgar versiones por retención',
  rollback: 'hacer rollback de la publicación', restore: 'restaurar una versión',
};

/** Resuelve un texto al rol que designa: el identificador (`data-owner`) o su rótulo (`Data Owner`), exactos. `null` si no es un rol conocido. */
export function resolveRole(by: unknown): Role | null {
  if (typeof by !== 'string') return null;
  const t = by.trim();
  const byId = (ROLES as readonly string[]).includes(t) ? (t as Role) : null;
  if (byId) return byId;
  return ROLES.find((r) => ROLE_LABEL[r] === t) ?? null;
}

export interface PerformDecision { readonly allowed: boolean; readonly role: Role | null; readonly reason: string }

/** ¿Puede este rol (identificador o rótulo) ejecutar la acción privilegiada? Un rol desconocido o sin autoridad se deniega, con motivo. */
export function canPerform(role: unknown, action: PrivilegedAction): PerformDecision {
  const r = resolveRole(role);
  const shown = typeof role === 'string' ? role : typeof role;
  if (r === null) return { allowed: false, role: null, reason: `«${shown.length > 60 ? `${shown.slice(0, 60)}…` : shown}» no es un rol conocido: no puede ${ACTION_LABEL[action]}` };
  if (!AUTHORITY[action].includes(r)) return { allowed: false, role: r, reason: `${ROLE_LABEL[r]} no tiene autoridad para ${ACTION_LABEL[action]} (la tienen: ${AUTHORITY[action].map((x) => ROLE_LABEL[x]).join(', ')})` };
  return { allowed: true, role: r, reason: `${ROLE_LABEL[r]} puede ${ACTION_LABEL[action]}` };
}

/** Instante simulado válido: entero seguro no negativo (acotado a `Number.MAX_SAFE_INTEGER`, R4-11). `undefined` = «usar el reloj del lago». */
export const isValidTick = (at: unknown): boolean => at === undefined || (typeof at === 'number' && Number.isSafeInteger(at) && at >= 0);
export const TICK_ERROR = 'El instante (at) debe ser un entero no negativo y no superar Number.MAX_SAFE_INTEGER';
