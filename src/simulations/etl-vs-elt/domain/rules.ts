import type { DataType, IssueKind, Value } from './types';

/**
 * Reglas del escenario. Cada regla tiene identificador y versión: el linaje y la cuarentena las citan.
 * `technical`: validación de ingestión (estructura, formato, conteo de control).
 * `business`: decisión del negocio (qué es una venta válida, qué registro prevalece).
 */
export interface Rule {
  id: string;
  label: string;
  kind: 'technical' | 'business';
  field: string;
  statement: string;
  /** Qué tipo de problema produce su incumplimiento. */
  issue: IssueKind;
  remedy: string;
}

export const RULES: readonly Rule[] = [
  { id: 'CTRL_COUNT', label: 'Conteo de control del lote', kind: 'technical', field: '(lote)', issue: 'incomplete',
    statement: 'El número de registros recibidos coincide con el total declarado por la fuente.',
    remedy: 'Solicitar de nuevo el lote completo a la fuente; no publicar ventas parciales.' },
  { id: 'SCHEMA_FIELDS', label: 'Columnas esperadas', kind: 'technical', field: '(esquema)', issue: 'incomplete',
    statement: 'El registro trae las columnas acordadas con la fuente, con el tipo acordado.',
    remedy: 'Actualizar el contrato de esquema con la fuente o registrar el alias de la columna.' },
  { id: 'REQUIRED', label: 'Campos obligatorios', kind: 'technical', field: '(obligatorios)', issue: 'incomplete',
    statement: 'Transacción, cliente, importe y fecha tienen valor.',
    remedy: 'Pedir el dato a la fuente. Imputarlo es una decisión de negocio, no una corrección.' },
  { id: 'AMOUNT_FORMAT', label: 'Importe con formato colombiano', kind: 'technical', field: 'amount', issue: 'invalid',
    statement: 'El importe es un entero, con punto como separador de miles («100.000»).',
    remedy: 'Corregir el valor en la fuente o documentar una corrección manual.' },
  { id: 'AMOUNT_NON_NEGATIVE', label: 'Importe no negativo', kind: 'business', field: 'amount', issue: 'invalid',
    statement: 'Una venta no tiene importe negativo: este escenario no incluye devoluciones.',
    remedy: 'Confirmar con el negocio si es una devolución; no cambiarle el signo sin evidencia.' },
  { id: 'DATE_VALID', label: 'Fecha existente', kind: 'technical', field: 'date', issue: 'invalid',
    statement: 'La fecha tiene formato dd/mm/aaaa y existe en el calendario.',
    remedy: 'Consultar la fecha real en la fuente; no «ajustarla» al último día del mes.' },
  { id: 'DEDUP_EXACT', label: 'Duplicado exacto', kind: 'business', field: 'transaction_id', issue: 'duplicate',
    statement: 'Entre registros idénticos con la misma clave de negocio prevalece el primero adquirido.',
    remedy: 'Ninguna: se conserva como evidencia y no se publica dos veces.' },
  { id: 'DEDUP_CONFLICT', label: 'Duplicado contradictorio', kind: 'business', field: 'transaction_id', issue: 'ambiguous',
    statement: 'Dos registros con la misma clave de negocio y datos distintos no se resuelven sin una política.',
    remedy: 'Definir la fuente de verdad (sistema, fecha de actualización) y reprocesar.' },
  { id: 'CATALOG_UNIQUE', label: 'Clave única en el catálogo', kind: 'technical', field: 'customer_id', issue: 'ambiguous',
    statement: 'Cada cliente aparece una sola vez en el catálogo maestro.',
    remedy: 'Depurar el catálogo maestro: decidir qué fila es la vigente.' },
  { id: 'FK_CUSTOMER', label: 'Integridad referencial', kind: 'business', field: 'customer_id', issue: 'pending-review',
    statement: 'El cliente de la transacción existe en el catálogo maestro.',
    remedy: 'Dar de alta el cliente en el catálogo o corregir el código; después, revalidar.' },
  { id: 'CITY_NORMALIZE', label: 'Normalización de ciudad', kind: 'business', field: 'city', issue: 'invalid',
    statement: 'Las ciudades se escriben sin espacios sobrantes y con mayúscula inicial.',
    remedy: 'No aplica.' },
  { id: 'ENRICH_CITY', label: 'Enriquecimiento con el catálogo', kind: 'business', field: 'city', issue: 'pending-review',
    statement: 'La ciudad de la transacción es la del cliente en el catálogo maestro vigente.',
    remedy: 'No aplica.' },
  { id: 'OUT_CONSERVATION', label: 'Conciliación de conteos', kind: 'technical', field: '(salida)', issue: 'incomplete',
    statement: 'Todo registro adquirido tiene un destino conocido: publicado, en cuarentena o duplicado.',
    remedy: 'Buscar la operación que descarta registros sin registrarlos (por ejemplo, un INNER JOIN sin validación).' },
  { id: 'OUT_UNIQUE', label: 'Unicidad de la salida', kind: 'technical', field: 'transaction_id', issue: 'ambiguous',
    statement: 'Cada transacción aparece una sola vez en la tabla que se va a publicar.',
    remedy: 'Revisar el join y el catálogo: una fila multiplicada infla los indicadores.' },
  { id: 'MANUAL_FIX', label: 'Corrección manual documentada', kind: 'business', field: '(cualquiera)', issue: 'invalid',
    statement: 'Un responsable sustituye un valor y deja constancia del motivo.',
    remedy: 'No aplica.' },
  { id: 'IMPUTE_ZERO', label: 'Imputación de importe', kind: 'business', field: 'amount', issue: 'incomplete',
    statement: 'Un importe sin valor se sustituye por 0. Es una decisión de negocio que altera los promedios.',
    remedy: 'No aplica.' },
];

export const ruleById = (id: string): Rule => {
  const rule = RULES.find((r) => r.id === id);
  if (!rule) throw new Error(`Regla desconocida: ${id}`);
  return rule;
};

export const typeOf = (value: Value | undefined): DataType =>
  value === undefined ? 'ausente' : value === null ? 'nulo' : typeof value === 'number' ? 'entero' : 'texto';

export const isBlank = (value: Value | undefined): boolean => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/**
 * Importe en pesos colombianos: entero con punto como separador de miles («100.000», «-5.000»).
 * Devuelve `null` si el texto no cumple el formato. No acepta decimales: el escenario trabaja en pesos enteros.
 */
export function parseAmountCOP(value: Value | undefined): number | null {
  if (typeof value === 'number') return Number.isSafeInteger(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^-?(\d{1,3}(\.\d{3})+|\d+)$/.test(text)) return null;
  const n = Number(text.replace(/\./g, ''));
  return Number.isSafeInteger(n) ? n : null;
}

/** Fecha dd/mm/aaaa validada contra el calendario. Devuelve ISO 8601 (aaaa-mm-dd) o `null`. */
export function parseDateStrict(value: Value | undefined): string | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!m) return null;
  const [day, month, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (month < 1 || month > 12 || day < 1) return null;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (day > days) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

/**
 * Normalización de ciudad. v1: sin espacios sobrantes y con mayúscula inicial en cada palabra.
 * v2 añade la denominación oficial de la capital: sirve para mostrar el efecto de cambiar una regla.
 */
export function normalizeCity(value: string, version: 1 | 2 = 1): string {
  const clean = value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('es')
    .replace(/(^|[\s-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toLocaleUpperCase('es'));
  return version === 2 && clean === 'Bogotá' ? 'Bogotá, D. C.' : clean;
}

/** Enmascaramiento de un correo ficticio: conserva la inicial y el dominio. */
export const maskEmail = (email: string): string => email.replace(/^(.)[^@]*/, '$1***');

/** Importe como texto en pesos colombianos: «$280.000». */
export const cop = (n: number): string => `${n < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
