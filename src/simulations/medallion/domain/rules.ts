import { deepFreeze } from './freeze';
import { RULE_KINDS } from './types';
import type { CatalogVersion, CheckResult, ConfigError, RuleDef, RuleSet, Severity, Validated } from './types';

/**
 * Reglas declarativas y su evaluación. Una regla es un dato (`RuleDef`) con un `kind` de un enumerado cerrado; no hay
 * `eval` ni código de usuario: la configuración se valida y cada `kind` tiene una implementación fija.
 */

// ---------------------------------------------------------------------------------------------------------------
// Primitivas observables
// ---------------------------------------------------------------------------------------------------------------

/** «100.000» → 100000, «-5.000» → -5000. Solo enteros con «.» como separador de miles; cualquier otro formato → null. */
export function parseAmount(text: string | undefined | null): number | null {
  if (text === undefined || text === null) return null;
  const t = text.trim();
  if (!/^-?(\d{1,3}(\.\d{3})+|\d+)$/.test(t)) return null;
  const n = Number(t.replace(/\./g, ''));
  return Number.isSafeInteger(n) ? n : null;
}

const daysIn = (year: number, month: number): number => {
  if (month === 2) return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
};
const iso = (y: number, m: number, d: number): string | null =>
  y >= 1900 && y <= 2999 && m >= 1 && m <= 12 && d >= 1 && d <= daysIn(y, m) ? `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;

/** Fecha estricta dd/mm/aaaa → ISO; rechaza fechas inexistentes como 31/11/2026. */
export function parseStrictDate(text: string | undefined | null): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((text ?? '').trim());
  return m ? iso(Number(m[3]), Number(m[2]), Number(m[1])) : null;
}

/** Fecha de una corrección: ISO aaaa-mm-dd estricto o dd/mm/aaaa estricto. */
export function parseCorrectionDate(text: string | undefined | null): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((text ?? '').trim());
  return m ? iso(Number(m[1]), Number(m[2]), Number(m[3])) : parseStrictDate(text);
}

/** Recorta, pasa a minúsculas y capitaliza cada palabra preservando las tildes: «bogotá» → «Bogotá», «MEDELLÍN» → «Medellín». */
export function normalizeCity(raw: string): string {
  // Se conservan los separadores tal cual: solo se capitaliza la primera letra de cada palabra.
  return raw.trim().toLowerCase().split(/(\s+)/).map((w) => (/^\s+$/.test(w) ? w : w.charAt(0).toUpperCase() + w.slice(1))).join('');
}

// ---------------------------------------------------------------------------------------------------------------
// Evaluación
// ---------------------------------------------------------------------------------------------------------------

export interface RecordContext {
  readonly recordId: string;
  /** Campos efectivos (ya con la información complementaria aplicada). */
  readonly fields: Readonly<Record<string, string | undefined>>;
  readonly catalog: CatalogVersion | null;
  /** Campos cuyo valor procede de una corrección (información complementaria vinculada). */
  readonly correctedFields?: readonly string[];
}

const present = (v: string | undefined): v is string => v !== undefined && v.trim() !== '';
const customerCity = (ctx: RecordContext): string | null | undefined => {
  if (!ctx.catalog || ctx.catalog.rows.length === 0) return undefined; // sin evidencia
  const c = ctx.catalog.rows.find((r) => r.customerId === ctx.fields.cliente?.trim());
  return c ? c.cityRaw : null; // null = cliente inexistente
};

/** Evalúa una regla sobre un registro. Devuelve `null` para reglas estructurales (deduplicación) que no son una comprobación por registro. */
export function evaluateRule(rule: RuleDef, ctx: RecordContext): CheckResult | null {
  const base = { checkId: `${rule.id}:${ctx.recordId}`, ruleId: rule.id, ruleVersion: rule.version, recordId: ctx.recordId, severity: rule.severity };
  const res = (field: string | undefined, observed: string | null, expected: string, status: CheckResult['status']): CheckResult =>
    ({ ...base, ...(field ? { field } : {}), observed, expected, status });
  const amount = parseAmount(ctx.fields.importe);
  switch (rule.kind) {
    case 'dedupe-business-key': return null;
    case 'required': {
      const fields = String(rule.params.fields ?? 'txn,cliente,importe,fecha').split(',').map((f) => f.trim());
      const missing = fields.filter((f) => !present(ctx.fields[f]));
      return res(undefined, missing.length ? `ausentes: ${missing.join(', ')}` : null, `campos obligatorios: ${fields.join(', ')}`, missing.length ? 'fail' : 'pass');
    }
    case 'parse-amount': {
      if (!present(ctx.fields.importe)) return res('importe', null, 'entero con «.» como separador de miles', 'not-applicable');
      return res('importe', ctx.fields.importe, 'entero con «.» como separador de miles (p. ej. 100.000)', amount === null ? 'fail' : 'pass');
    }
    case 'non-negative':
      return res('importe', ctx.fields.importe ?? null, 'importe ≥ 0', amount === null ? 'not-applicable' : amount >= 0 ? 'pass' : 'fail');
    case 'amount-range': {
      const max = Number(rule.params.max);
      return res('importe', ctx.fields.importe ?? null, `importe ≤ ${max}`, amount === null ? 'not-applicable' : amount <= max ? 'pass' : 'fail');
    }
    case 'strict-date': {
      if (!present(ctx.fields.fecha)) return res('fecha', null, 'fecha dd/mm/aaaa existente', 'not-applicable');
      // El valor de origen debe ser dd/mm/aaaa; una corrección vinculada puede venir también en ISO.
      const ok = (ctx.correctedFields?.includes('fecha') ? parseCorrectionDate(ctx.fields.fecha) : parseStrictDate(ctx.fields.fecha)) !== null;
      return res('fecha', ctx.fields.fecha, 'fecha dd/mm/aaaa existente (o aaaa-mm-dd en una corrección)', ok ? 'pass' : 'fail');
    }
    case 'normalize-city': {
      const raw = customerCity(ctx);
      if (raw === undefined) return res('ciudad', null, 'ciudad no vacía en el catálogo', 'insufficient-evidence');
      if (raw === null) return res('ciudad', null, 'ciudad no vacía en el catálogo', 'not-applicable');
      return res('ciudad', raw, 'ciudad no vacía en el catálogo', normalizeCity(raw) === '' ? 'fail' : 'pass');
    }
    case 'referential': {
      if (!present(ctx.fields.cliente)) return res('cliente', null, 'cliente existente en el catálogo', 'not-applicable');
      const raw = customerCity(ctx);
      if (raw === undefined) return res('cliente', ctx.fields.cliente, 'cliente existente en el catálogo', 'insufficient-evidence');
      return res('cliente', ctx.fields.cliente, 'cliente existente en el catálogo', raw === null ? 'fail' : 'pass');
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Conjunto de reglas del escenario y validación de configuraciones
// ---------------------------------------------------------------------------------------------------------------

const def = (id: string, kind: RuleDef['kind'], severity: Severity, field: string | undefined, params: RuleDef['params'] = {}): RuleDef =>
  ({ id, version: '1', kind, ...(field ? { field } : {}), severity, params });

/** `rules-v1`: reglas del escenario base. La violación referencial es bloqueante; el resto de incumplimientos son errores. */
export const RULES_V1: RuleSet = deepFreeze({
  version: 'rules-v1',
  rules: [
    def('R-OBLIGATORIOS', 'required', 'error', undefined, { fields: 'txn,cliente,importe,fecha' }),
    def('R-IMPORTE-FORMATO', 'parse-amount', 'error', 'importe'),
    def('R-IMPORTE-NO-NEGATIVO', 'non-negative', 'error', 'importe'),
    def('R-FECHA-ESTRICTA', 'strict-date', 'error', 'fecha'),
    def('R-CIUDAD-NORMALIZADA', 'normalize-city', 'error', 'ciudad'),
    def('R-REFERENCIAL-CLIENTE', 'referential', 'blocking', 'cliente'),
    def('R-DEDUP-TXN', 'dedupe-business-key', 'warning', 'txn', { key: 'txn' }),
  ],
});

const SEVERITIES: readonly string[] = ['blocking', 'error', 'warning'];
export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Valida un conjunto de reglas recibido como dato. Nunca ejecuta nada: devuelve errores tipados. */
export function validateRuleSet(input: unknown): Validated<RuleSet> {
  const errors: ConfigError[] = [];
  const err = (code: ConfigError['code'], path: string, message: string) => errors.push({ code, path, message });
  if (!isRecord(input)) return { ok: false, errors: [{ code: 'not-an-object', path: '$', message: 'El conjunto de reglas debe ser un objeto' }] };
  if (typeof input.version !== 'string' || input.version.trim() === '') err('missing-field', '$.version', 'Falta la versión del conjunto de reglas');
  if (!Array.isArray(input.rules)) err('missing-field', '$.rules', 'Falta la lista de reglas');
  const rules: RuleDef[] = [];
  const seen = new Set<string>();
  (Array.isArray(input.rules) ? input.rules : []).forEach((raw: unknown, i: number) => {
    const p = `$.rules[${i}]`;
    if (!isRecord(raw)) return err('not-an-object', p, 'La regla debe ser un objeto');
    if (typeof raw.id !== 'string' || raw.id.trim() === '') return err('missing-field', `${p}.id`, 'Falta el identificador de la regla');
    if (seen.has(raw.id)) err('duplicate-id', `${p}.id`, `Regla duplicada: ${raw.id}`);
    seen.add(raw.id);
    if (typeof raw.version !== 'string' || raw.version === '') err('missing-field', `${p}.version`, 'Falta la versión de la regla');
    if (typeof raw.kind !== 'string' || !(RULE_KINDS as readonly string[]).includes(raw.kind)) return err('unknown-kind', `${p}.kind`, `Tipo de regla no permitido: ${String(raw.kind)}`);
    if (typeof raw.severity !== 'string' || !SEVERITIES.includes(raw.severity)) err('invalid-value', `${p}.severity`, `Severidad no válida: ${String(raw.severity)}`);
    if (raw.field !== undefined && typeof raw.field !== 'string') err('invalid-type', `${p}.field`, 'El campo debe ser texto');
    const params = raw.params ?? {};
    if (!isRecord(params) || Object.values(params).some((v) => !['string', 'number', 'boolean'].includes(typeof v))) return err('invalid-type', `${p}.params`, 'Los parámetros deben ser un objeto de valores simples (sin código)');
    if (raw.kind === 'amount-range' && !(typeof params.max === 'number' && Number.isFinite(params.max) && params.max > 0)) err('invalid-value', `${p}.params.max`, 'amount-range exige un máximo numérico positivo');
    if (raw.kind === 'required' && !(typeof params.fields === 'string' && params.fields.trim() !== '')) err('invalid-value', `${p}.params.fields`, 'required exige la lista de campos');
    rules.push({ id: raw.id, version: String(raw.version), kind: raw.kind as RuleDef['kind'], ...(typeof raw.field === 'string' ? { field: raw.field } : {}), severity: raw.severity as Severity, params: { ...(params as RuleDef['params']) } });
  });
  return errors.length ? { ok: false, errors } : { ok: true, value: deepFreeze({ version: String(input.version), rules }) };
}
