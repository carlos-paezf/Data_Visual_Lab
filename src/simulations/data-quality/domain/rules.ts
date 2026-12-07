import { CITY_DOMAIN, MAX_AGE_DAYS } from './dataset';
import { column, type ColumnKind } from './table';
import type { Check, CheckOp, Dataset, PatternId, Role, RuleDef, Severity } from './types';
import { DIMENSIONS } from './types';

/**
 * Catálogo de reglas. Las siete primeras (`BASE_RULE_IDS`) son los controles del escenario base, en el orden en
 * que el motor los ejecuta. Las demás se usan en capítulos concretos.
 */
export const RULES: readonly RuleDef[] = [
  {
    id: 'CMP-01', name: 'Correo obligatorio', description: 'Toda venta debe tener el correo del cliente para notificar la compra.',
    dimension: 'completeness', kind: 'required', table: 'ventas', columns: ['email'], check: { op: 'notNull', column: 'email', emptyIsMissing: true },
    scope: 'celda', severity: 'alta', blocking: false, threshold: 0.95, policy: 'request-source', owner: 'business', steward: 'steward', version: 1,
  },
  {
    id: 'VAL-01', name: 'Importe no negativo', description: 'El importe de una venta es un entero mayor o igual que cero.',
    dimension: 'validity', kind: 'range', table: 'ventas', columns: ['amount'], check: { op: 'range', column: 'amount', min: 0 },
    scope: 'celda', severity: 'critica', blocking: true, threshold: 1, policy: 'quarantine', owner: 'owner', steward: 'steward', version: 1,
  },
  {
    id: 'UNQ-01', name: 'Venta única por atributos de negocio', description: 'No debe haber dos ventas con el mismo cliente, fecha, importe y canal. Sobrevive la primera en llegar.',
    dimension: 'uniqueness', kind: 'unique', table: 'ventas', columns: ['customer_id', 'order_date', 'amount', 'channel'],
    check: { op: 'unique', columns: ['customer_id', 'order_date', 'amount', 'channel'], precedence: 'first-ingested', orderColumn: 'ingest_seq' },
    scope: 'grupo', severity: 'alta', blocking: true, threshold: 1, policy: 'deduplicate', owner: 'owner', steward: 'engineer', version: 1,
  },
  {
    id: 'INT-01', name: 'Cliente existente en el CRM', description: 'El cliente de cada venta debe existir en el catálogo maestro de clientes.',
    dimension: 'integrity', kind: 'referential', table: 'ventas', columns: ['customer_id'], check: { op: 'exists', column: 'customer_id', ref: { table: 'clientes', column: 'customer_id' } },
    reference: 'Clientes (CRM)', scope: 'entre tablas', severity: 'alta', blocking: false, threshold: 0.98, policy: 'quarantine', owner: 'owner', steward: 'steward', version: 1,
  },
  {
    id: 'ACC-01', name: 'Importe igual al facturado', description: 'El importe de la venta coincide con el de la factura autorizada del mismo pedido.',
    dimension: 'accuracy', kind: 'accuracy', table: 'ventas', columns: ['amount'],
    check: { op: 'matchesReference', column: 'amount', key: 'order_id', ref: { table: 'facturacion', key: 'order_id', column: 'amount_billed' }, tolerance: 0 },
    reference: 'Facturación', scope: 'entre tablas', severity: 'critica', blocking: true, threshold: 1, policy: 'evidence-correction', owner: 'owner', steward: 'analyst', version: 1,
  },
  {
    id: 'TIM-01', name: `Actualizado hace ${MAX_AGE_DAYS} días o menos`, description: `La última actualización no supera ${MAX_AGE_DAYS} días en el instante de evaluación.`,
    dimension: 'timeliness', kind: 'timeliness', table: 'ventas', columns: ['updated_at'], check: { op: 'maxAge', column: 'updated_at', days: MAX_AGE_DAYS },
    scope: 'celda', severity: 'media', blocking: false, threshold: 0.9, policy: 'exception-allowed', owner: 'business', steward: 'custodian', version: 1,
  },
  {
    id: 'CON-01', name: 'Ciudad coherente con el CRM', description: 'La ciudad de la venta coincide con la ciudad registrada del cliente en el CRM (sin distinguir mayúsculas ni tildes).',
    dimension: 'consistency', kind: 'cross-table', table: 'ventas', columns: ['city'],
    check: { op: 'consistentWith', column: 'city', key: 'customer_id', ref: { table: 'clientes', key: 'customer_id', column: 'city' }, normalize: true },
    reference: 'Clientes (CRM)', scope: 'entre tablas', severity: 'media', blocking: false, threshold: 0.95, policy: 'review', owner: 'business', steward: 'steward', version: 1,
  },
  // ── Reglas de capítulos concretos ──
  {
    id: 'FMT-01', name: 'Formato de correo', description: 'Si hay correo, debe tener la forma usuario@dominio.tld.',
    dimension: 'validity', kind: 'format', table: 'ventas', columns: ['email'], check: { op: 'pattern', column: 'email', pattern: 'email' }, when: { column: 'email', is: 'notNull' },
    scope: 'celda', severity: 'media', blocking: false, threshold: 0.98, policy: 'request-source', owner: 'business', steward: 'steward', version: 1,
  },
  {
    id: 'FMT-02', name: 'Formato de teléfono (opcional)', description: 'El teléfono es opcional; si existe, es un móvil colombiano de 10 dígitos que empieza por 3.',
    dimension: 'validity', kind: 'conditional', table: 'ventas', columns: ['phone'], check: { op: 'pattern', column: 'phone', pattern: 'phone-co' }, when: { column: 'phone', is: 'notNull' },
    scope: 'celda', severity: 'baja', blocking: false, threshold: 0.9, policy: 'review', owner: 'business', steward: 'steward', version: 1,
  },
  {
    id: 'DOM-01', name: 'Ciudad del dominio permitido', description: 'La ciudad pertenece a la lista de ciudades con operación.',
    dimension: 'validity', kind: 'domain', table: 'ventas', columns: ['city'], check: { op: 'inSet', column: 'city', values: CITY_DOMAIN },
    scope: 'celda', severity: 'media', blocking: false, threshold: 0.98, policy: 'review', owner: 'business', steward: 'steward', version: 1,
  },
  {
    id: 'TYP-01', name: 'Importe entero', description: 'El importe es un número entero de pesos.',
    dimension: 'validity', kind: 'type', table: 'ventas', columns: ['amount'], check: { op: 'type', column: 'amount', type: 'integer' },
    scope: 'celda', severity: 'alta', blocking: true, threshold: 1, policy: 'quarantine', owner: 'owner', steward: 'engineer', version: 1,
  },
  {
    id: 'BUS-01', name: 'Actualización posterior al pedido', description: 'La fecha de actualización no puede ser anterior a la fecha del pedido.',
    dimension: 'integrity', kind: 'business', table: 'ventas', columns: ['updated_at', 'order_date'], check: { op: 'compare', left: 'updated_at', cmp: '>=', right: 'order_date' },
    scope: 'registro', severity: 'media', blocking: false, threshold: 1, policy: 'review', owner: 'owner', steward: 'engineer', version: 1,
  },
];

export const BASE_RULE_IDS = ['CMP-01', 'VAL-01', 'UNQ-01', 'INT-01', 'ACC-01', 'TIM-01', 'CON-01'] as const;

export const ruleById = (id: string): RuleDef | undefined => RULES.find((r) => r.id === id);
export const rulesById = (ids: readonly string[]): RuleDef[] => ids.map((id) => ruleById(id)).filter((r): r is RuleDef => Boolean(r));

/** Expresiones fijas de cada patrón. El usuario elige el identificador, nunca la expresión. */
export const PATTERNS: Readonly<Record<PatternId, { label: string; regex: RegExp }>> = {
  email: { label: 'usuario@dominio.tld', regex: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
  'phone-co': { label: 'móvil de 10 dígitos que empieza por 3', regex: /^3\d{9}$/ },
  'order-id': { label: 'O- seguido de 4 dígitos', regex: /^O-\d{4}$/ },
  'customer-id': { label: 'C seguido de 2 dígitos', regex: /^C\d{2}$/ },
};

const checkColumns = (c: Check): string[] => {
  switch (c.op) {
    case 'unique': return [...c.columns, c.orderColumn];
    case 'compare': return [c.left, c.right];
    case 'matchesReference': case 'consistentWith': return [c.column, c.key];
    default: return [c.column];
  }
};

/**
 * Defectos de configuración de una regla frente a un dataset. Una regla con defectos no se ejecuta: el laboratorio la
 * rechaza y el motor marca sus celdas como ERROR (fallo de la regla, no de los datos).
 */
const OPS: readonly CheckOp[] = ['notNull', 'type', 'pattern', 'range', 'inSet', 'unique', 'exists', 'matchesReference', 'consistentWith', 'maxAge', 'compare'];
const CMPS = ['<=', '>=', '=', '<', '>'];
const SEVERITIES: readonly Severity[] = ['baja', 'media', 'alta', 'critica'];
const ROLE_IDS: readonly Role[] = ['owner', 'steward', 'custodian', 'engineer', 'analyst', 'scientist', 'auditor', 'business'];
/** Tipos de columna que admite cada operador sobre su columna principal (DQ-07). */
const KINDS: Partial<Record<CheckOp, readonly ColumnKind[]>> = {
  pattern: ['string'], range: ['integer', 'decimal'], maxAge: ['date'], matchesReference: ['string', 'integer', 'decimal', 'date'],
};

/** Tabla propia del dataset: ignora claves heredadas (`toString`, `__proto__`) que no son tablas. */
const ownTable = (dataset: Dataset, name: unknown) =>
  typeof name === 'string' && Object.prototype.hasOwnProperty.call(dataset.tables, name) ? dataset.tables[name] : undefined;

export function validateRule(rule: RuleDef, dataset: Dataset): string[] {
  // D-6 (gate F5): una regla ausente o que no es un objeto es un defecto de configuración, nunca una excepción.
  if (!rule || typeof rule !== 'object') return ['La regla no es un objeto.'];
  const errors: string[] = [];
  if (typeof rule.id !== 'string' || !/^[A-Z]{3}-\d{2}$/.test(rule.id)) errors.push(`Identificador «${String(rule.id)}» con formato incorrecto (AAA-00).`);
  if (!DIMENSIONS.includes(rule.dimension)) errors.push(`Dimensión desconocida: ${String(rule.dimension)}.`);
  if (!Number.isInteger(rule.version) || rule.version < 1) errors.push('La versión debe ser un entero positivo.');
  if (!Number.isFinite(rule.threshold) || rule.threshold < 0 || rule.threshold > 1) errors.push('El umbral debe estar entre 0 y 1.');
  // DQ-08: metadatos de gobierno.
  if (!SEVERITIES.includes(rule.severity)) errors.push(`Severidad desconocida: ${String(rule.severity)}.`);
  if (typeof rule.blocking !== 'boolean') errors.push('«Bloqueante» debe ser sí o no.');
  if (!ROLE_IDS.includes(rule.owner)) errors.push(`Propietario desconocido: ${String(rule.owner)}.`);
  if (!ROLE_IDS.includes(rule.steward)) errors.push(`Steward desconocido: ${String(rule.steward)}.`);
  // QA-04: la comprobación debe ser un objeto con un operador conocido antes de leer sus campos.
  const c = rule.check;
  if (!c || typeof c !== 'object' || !OPS.includes(c.op)) return [...errors, `Operador desconocido: ${String((c as { op?: unknown } | undefined)?.op)}.`];
  // Ver5-2: campos estructurales antes de leerlos.
  if ((c.op === 'exists' || c.op === 'matchesReference' || c.op === 'consistentWith') && (!c.ref || typeof c.ref !== 'object' || typeof c.ref.table !== 'string')) return [...errors, 'La regla necesita una referencia (tabla y columnas).'];
  if (c.op === 'unique' && !Array.isArray(c.columns)) return [...errors, 'La unicidad necesita una lista de columnas.'];
  if (rule.when && (typeof rule.when !== 'object' || !['notNull', 'null', 'equals'].includes(rule.when.is))) errors.push(`Condición desconocida: ${String((rule.when as { is?: unknown }).is)}.`);
  const table = ownTable(dataset, rule.table);
  if (!table) return [...errors, `La tabla «${rule.table}» no existe.`];
  for (const name of checkColumns(c)) if (typeof name !== 'string' || !column(table, name)) errors.push(`La columna «${String(name)}» no existe en ${rule.table}.`);
  if (rule.when && !column(table, rule.when.column)) errors.push(`La condición usa la columna inexistente «${rule.when.column}».`);
  const kinds = KINDS[c.op];
  const mainCol = 'column' in c ? column(table, c.column) : undefined;
  if (kinds && mainCol && !kinds.includes(mainCol.kind)) errors.push(`El operador ${c.op} no admite la columna «${mainCol.name}» de tipo ${mainCol.kind}.`);
  if (c.op === 'compare' && !CMPS.includes(c.cmp)) errors.push(`Comparador desconocido: ${String(c.cmp)}.`);
  if (c.op === 'unique' && c.precedence !== 'first-ingested' && c.precedence !== 'last-updated') errors.push(`Precedencia desconocida: ${String(c.precedence)}.`);
  if (c.op === 'inSet' && (!Array.isArray(c.values) || c.values.some((v) => typeof v !== 'string'))) return [...errors, 'El dominio permitido debe ser una lista de textos.'];
  if (c.op === 'unique' && !Array.isArray(c.columns)) return [...errors, 'La unicidad necesita una lista de columnas.'];
  if (c.op === 'range') {
    if (c.min === undefined && c.max === undefined) errors.push('El rango necesita un mínimo o un máximo.');
    if ((c.min !== undefined && !Number.isFinite(c.min)) || (c.max !== undefined && !Number.isFinite(c.max))) errors.push('Los límites del rango deben ser números finitos.');
    if (c.min !== undefined && c.max !== undefined && c.min > c.max) errors.push('El mínimo supera al máximo.');
  }
  if (c.op === 'pattern' && !(c.pattern in PATTERNS)) errors.push(`Patrón desconocido: ${String(c.pattern)}.`);
  if (c.op === 'inSet' && !c.values.length) errors.push('El dominio permitido está vacío.');
  if (c.op === 'maxAge' && (!Number.isInteger(c.days) || c.days < 0)) errors.push('La antigüedad máxima debe ser un entero de días no negativo.');
  if (c.op === 'matchesReference' && (!Number.isFinite(c.tolerance) || c.tolerance < 0)) errors.push('La tolerancia debe ser un número no negativo.');
  if (c.op === 'unique' && !c.columns.length) errors.push('La unicidad necesita al menos una columna.');
  if (c.op === 'exists' || c.op === 'matchesReference' || c.op === 'consistentWith') {
    const ref = ownTable(dataset, c.ref.table);
    if (!ref) errors.push(`La referencia «${c.ref.table}» no está disponible.`);
    else {
      const cols = c.op === 'exists' ? [c.ref.column] : [c.ref.key, c.ref.column];
      for (const name of cols) if (!column(ref, name)) errors.push(`La columna «${name}» no existe en la referencia ${c.ref.table}.`);
    }
  }
  return errors;
}
