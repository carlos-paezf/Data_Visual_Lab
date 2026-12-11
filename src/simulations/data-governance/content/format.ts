/**
 * Rótulos y formato de los valores del dominio. Solo texto: el significado (decisión, razones, obligaciones) lo calcula el dominio.
 * Ningún estado se comunica solo con color: cada uno lleva un glifo y un texto.
 */
import type { Obligation, Outcome, ReasonCode, RuleStatus, Scalar } from '../domain';

export const MASKED_TEXT = 'Oculto durante la evaluación';

export const fmtInt = (n: number): string => n.toLocaleString('es-CO');
export const plural = (n: number, one: string, many: string): string => `${fmtInt(n)} ${n === 1 ? one : many}`;
export const list = (items: readonly string[], empty = 'ninguna'): string => (items.length === 0 ? empty : items.length === 1 ? items[0] : `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`);

export const OUTCOME_LABEL: Readonly<Record<Outcome, string>> = { PERMIT: 'Permitir', 'PERMIT+O': 'Permitir con obligaciones', DENY: 'Denegar' };
export const OUTCOME_GLYPH: Readonly<Record<Outcome, string>> = { PERMIT: '✓', 'PERMIT+O': '✓+', DENY: '✗' };

/** Estado de una política frente a la solicitud: tres valores más «no aplica» (el objetivo no coincide). */
export const STATUS_LABEL: Readonly<Record<RuleStatus, string>> = { aplica: 'Aplica', 'no-aplica': 'No aplica', 'condicion-falsa': 'Condición falsa', indeterminada: 'Indeterminada' };
export const STATUS_GLYPH: Readonly<Record<RuleStatus, string>> = { aplica: '✓', 'no-aplica': '–', 'condicion-falsa': '✗', indeterminada: '?' };
export const TRUTH_LABEL: Readonly<Record<'verdadera' | 'falsa' | 'indeterminada', string>> = { verdadera: 'Verdadera', falsa: 'Falsa', indeterminada: 'Indeterminada' };
export const TRUTH_GLYPH: Readonly<Record<'verdadera' | 'falsa' | 'indeterminada', string>> = { verdadera: '✓', falsa: '✗', indeterminada: '?' };

export const REASON_LABEL: Readonly<Record<ReasonCode, string>> = {
  'rule-permit': 'Una política lo permite',
  'exception-permit': 'Una excepción lo permite',
  'rule-deny': 'Una política de denegación aplica',
  'default-deny': 'Ninguna política lo permite: denegación por defecto',
  indeterminate: 'Una condición no se puede evaluar',
  'condition-false': 'La condición de la política es falsa',
  'missing-grant': 'Falta la autorización temporal',
  'grant-expired': 'La autorización venció',
  'grant-revoked': 'La autorización fue revocada',
  'grant-not-yet-valid': 'La autorización aún no rige',
  'sod-violation': 'Quien aprueba es quien solicita',
  'unauthorized-approver': 'Quien aprueba no es el Owner',
  'out-of-scope': 'Fuera del alcance de la excepción',
  'exception-expired': 'La excepción venció',
  'exception-rejected': 'Excepción rechazada',
  'structural-deny': 'Prohibición estructural',
  'indirect-use': 'Uso indirecto de una columna fuera de alcance',
  'differencing-blocked': 'Bloqueada por diferenciación',
  'obligation-unfulfillable': 'Una obligación no se puede cumplir',
  'obligation-incompatible': 'Una obligación es incompatible con la operación',
  'legal-hold': 'Conservación justificada',
  'invalid-request': 'Solicitud no válida',
};

export const OPERATION_LABEL: Readonly<Record<string, string>> = {
  read: 'lectura', 'read-aggregate': 'lectura agregada', export: 'exportación', publish: 'publicación', delete: 'supresión', 'grant-approve': 'aprobación', 'catalog-view': 'consulta de catálogo',
};

export const ATTRIBUTE_LABEL: Readonly<Record<string, string>> = { area: 'área', formacion_privacidad: 'formación en privacidad', vinculo: 'vínculo' };

export const ROLE_LABEL: Readonly<Record<string, string>> = {
  owner: 'Owner', steward: 'Steward', custodian: 'Custodian', engineer: 'ingeniería', scientist: 'ciencia de datos', analyst: 'analista', auditor: 'auditoría', marketing: 'marketing',
};

export const fmtScalar = (v: Scalar): string => (v === null ? '—' : typeof v === 'number' ? fmtInt(v) : typeof v === 'boolean' ? (v ? 'sí' : 'no') : v);

/** Texto de una obligación: lo que el punto de aplicación hace antes de entregar. */
export function obligationText(o: Obligation): string {
  switch (o.kind) {
    case 'project-only': return `Entregar solo las columnas ${o.columns.join(', ')}`;
    case 'mask': return `Enmascarar ${o.column} (${o.method})`;
    case 'pseudonymize': return `Seudonimizar ${o.column} (${o.mode})`;
    case 'generalize': return `Generalizar ${o.column} (nivel ${o.level})`;
    case 'suppress-small-groups': return `Suprimir grupos con menos de ${o.k} titulares`;
    case 'row-filter': return `Entregar solo filas con ${o.column} = ${fmtScalar(o.equals)}`;
    case 'no-export': return 'No exportar el resultado';
    case 'watermark': return 'Marcar el resultado con una marca de agua';
    case 'redact-metadata': return 'Ocultar las estadísticas de las columnas';
  }
}

/** Código compacto de una razón: `rule-deny(D-FINALIDAD, correo)`. */
export function reasonCode(r: { code: string; ruleId?: string; column?: string; usage?: string; attribute?: string; grantId?: string; exceptionId?: string; holdId?: string }): string {
  const args = [r.ruleId, r.column, r.usage, r.attribute, r.grantId, r.exceptionId, r.holdId].filter((x): x is string => typeof x === 'string');
  return args.length > 0 ? `${r.code}(${args.join(', ')})` : r.code;
}
