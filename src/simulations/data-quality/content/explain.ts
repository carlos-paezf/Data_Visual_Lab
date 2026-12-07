import { PATTERNS } from '../domain/rules';
import { show } from '../domain/evaluate';
import { pct, type Indicator } from '../domain/metrics';
import type { CellResult, Evaluation, RuleDef, TreatmentPolicy, ValidationState } from '../domain/types';
import type { Granularity } from './chapters';
import { activePandasLine } from './code';

/* ── Estados: glifo, nombre y significado (la leyenda y los nombres accesibles salen de aquí) ── */

export const STATE_GLYPH: Record<ValidationState, string> = { PASS: '✓', FAIL: '✕', UNKNOWN: '?', NOT_APPLICABLE: '–', ERROR: '!', NOT_EVALUATED: '·' };
export const STATE_LABEL: Record<ValidationState, string> = { PASS: 'cumple', FAIL: 'falla', UNKNOWN: 'desconocido', NOT_APPLICABLE: 'no aplica', ERROR: 'error', NOT_EVALUATED: 'sin evaluar' };
/** Orden de gravedad para resumir varias celdas en un solo estado. */
const SEVERITY: readonly ValidationState[] = ['ERROR', 'FAIL', 'UNKNOWN', 'NOT_APPLICABLE', 'PASS', 'NOT_EVALUATED'];
export const STATE_HELP: Record<ValidationState, string> = {
  PASS: 'El valor cumple la condición.',
  FAIL: 'El valor incumple la condición: es una incidencia.',
  UNKNOWN: 'Falta la referencia o el dato para decidir: ni cumple ni falla.',
  NOT_APPLICABLE: 'La regla no aplica a este registro (fuera del denominador).',
  ERROR: 'La regla no se pudo ejecutar: no dice nada del dato.',
  NOT_EVALUATED: 'El motor aún no ha llegado a esta celda.',
};

/** Nombre accesible de una celda de la matriz: «R03, CMP-01: falla». */
export const cellLabel = (recordId: string, ruleId: string, state: ValidationState): string => `${recordId}, ${ruleId}: ${STATE_LABEL[state]}`;

/* ── Condición legible de una regla ── */

const KIND_NAME: Readonly<Record<string, string>> = { string: 'texto', integer: 'entero', decimal: 'decimal', date: 'fecha', boolean: 'lógico' };
const list = (values: readonly string[]): string => values.join(', ');

/** Operador declarativo de la regla, en español. */
export function conditionText(rule: RuleDef): string {
  const c = rule.check;
  let text: string;
  switch (c.op) {
    case 'notNull': text = `${c.column} tiene valor${c.emptyIsMissing ? ' (la cadena vacía cuenta como ausente)' : ''}`; break;
    case 'type': text = `${c.column} es de tipo ${KIND_NAME[c.type] ?? c.type}`; break;
    case 'pattern': text = `${c.column} cumple el patrón «${PATTERNS[c.pattern]?.label ?? c.pattern}»`; break;
    case 'range': text = c.min !== undefined && c.max !== undefined ? `${c.column} está entre ${show(c.min)} y ${show(c.max)}` : c.min !== undefined ? `${c.column} ≥ ${show(c.min)}` : `${c.column} ≤ ${show(c.max ?? 0)}`; break;
    case 'inSet': text = `${c.column} pertenece a {${list(c.values)}}`; break;
    case 'unique': text = `ningún otro registro comparte (${list(c.columns)}); sobrevive ${c.precedence === 'first-ingested' ? 'el primero en llegar' : 'el más reciente'}`; break;
    case 'exists': text = `${c.column} existe en ${c.ref.table}.${c.ref.column}`; break;
    case 'matchesReference': text = `${c.column} = ${c.ref.table}.${c.ref.column} para el mismo ${c.key}${c.tolerance ? ` (tolerancia ${c.tolerance})` : ' (tolerancia 0)'}`; break;
    case 'consistentWith': text = `${c.column} coincide con ${c.ref.table}.${c.ref.column} para el mismo ${c.key}${c.normalize ? ' (sin distinguir mayúsculas ni tildes)' : ''}`; break;
    case 'maxAge': text = `${c.column} no supera ${c.days} días respecto del instante de evaluación`; break;
    case 'compare': text = `${c.left} ${c.cmp} ${c.right}`; break;
  }
  if (rule.when) {
    const w = rule.when;
    text += ` · aplica solo si ${w.column} ${w.is === 'notNull' ? 'tiene valor' : w.is === 'null' ? 'no tiene valor' : `= ${w.value}`}`;
  }
  return text;
}

export const POLICY_LABEL: Record<TreatmentPolicy, string> = {
  'request-source': 'Pedir el dato a la fuente',
  quarantine: 'Poner el registro en cuarentena',
  'evidence-correction': 'Corregir con evidencia de la referencia autorizada',
  deduplicate: 'Deduplicar conservando al superviviente',
  review: 'Revisión por el steward',
  'exception-allowed': 'Aceptar una excepción documentada',
};

export const SCOPE_LABEL: Record<RuleDef['scope'], string> = { celda: 'celda', registro: 'registro', grupo: 'grupo de registros', 'entre tablas': 'entre tablas' };
export const SEVERITY_LABEL: Record<RuleDef['severity'], string> = { baja: 'baja', media: 'media', alta: 'alta', critica: 'crítica' };
export const ROLE_LABEL: Record<RuleDef['owner'], string> = {
  owner: 'Propietario de datos', steward: 'Custodio funcional (data steward)', custodian: 'Custodio técnico', engineer: 'Ingeniería de datos', analyst: 'Analista', scientist: 'Ciencia de datos', auditor: 'Auditoría', business: 'Negocio',
};

/* ── Hechos de un paso de la reproducción ── */

/** Cuántas celdas de un grupo tiene cada estado. */
export type Tally = Readonly<Record<ValidationState, number>>;
const emptyTally = (): Record<ValidationState, number> => ({ PASS: 0, FAIL: 0, UNKNOWN: 0, NOT_APPLICABLE: 0, ERROR: 0, NOT_EVALUATED: 0 });

export const worstState = (t: Tally): ValidationState => SEVERITY.find((s) => t[s] > 0) ?? 'NOT_EVALUATED';

/** «9 cumplen · 1 falla»: recuento por estado, de más a menos grave. */
export function tallyText(t: Tally): string {
  const parts = SEVERITY.filter((s) => t[s] > 0 && s !== 'NOT_EVALUATED').map((s) => `${t[s]} ${STATE_GLYPH[s]} ${STATE_LABEL[s]}`);
  return parts.length ? parts.join(' · ') : 'sin evaluar';
}

export const indicatorText = (i: Indicator | undefined): string => {
  if (!i) return '—';
  if (i.counts.NOT_EVALUATED === i.total) return 'sin evaluar';
  return i.value === null ? 'no calculable' : `${i.numerator}/${i.denominator} (${pct(i.value)})`;
};

export interface StepFacts {
  position: number;
  steps: number;
  granularity: Granularity;
  rule: RuleDef;
  ruleIndex: number;
  /** Celda inspeccionada (solo en la granularidad por celda). */
  cell: CellResult | null;
  /** Celdas evaluadas en este paso. */
  cells: readonly CellResult[];
  input: { table: string; columns: string; scope: string };
  condition: string;
  observed: string;
  state: ValidationState;
  resultText: string;
  evidence: string;
  /** Indicador de la regla antes y después del paso, y las incidencias del dataset. */
  impact: { before: string; after: string; incidentsBefore: number; incidentsAfter: number };
  code: { n: number; text: string } | null;
  explanation: string;
  treatment: string;
}

const present = (v: unknown): boolean => v !== null && v !== undefined && !(typeof v === 'string' && v.trim() === '');

/** Recuentos de las columnas de la regla en la tabla principal (valor observado de la granularidad por regla). */
export function observedByRule(ev: Evaluation, rule: RuleDef): string {
  const table = ev.dataset.tables[rule.table];
  if (!table) return `La tabla ${rule.table} no está disponible.`;
  const rows = table.rows;
  const parts = rule.columns.map((name) => {
    if (!table.columns.some((c) => c.name === name)) return `${name}: columna no disponible`;
    const withValue = rows.filter((r) => present(r[name])).length;
    const empty = rows.filter((r) => typeof r[name] === 'string' && (r[name] as string).trim() === '').length;
    const nulls = rows.length - withValue - empty;
    return `${name}: ${withValue} con valor, ${nulls} nulos${empty ? `, ${empty} vacíos` : ''}`;
  });
  const c = rule.check;
  if (c.op === 'unique') {
    // Solo se cuentan combinaciones completas: cuántas son distintas ya sería adelantar el resultado.
    const complete = rows.filter((r) => c.columns.every((k) => present(r[k]))).length;
    return `${c.columns.length} columnas de la clave · ${complete} combinaciones completas de ${rows.length}`;
  }
  return parts.join(' · ');
}

function explanationOf(rule: RuleDef, state: ValidationState, cell: CellResult | null): string {
  const subject = cell ? `${cell.recordId}` : 'los registros';
  switch (state) {
    case 'PASS': return `${cell ? `El registro ${subject} cumple` : 'Todos los registros evaluados cumplen'} la regla: ${rule.description}`;
    case 'FAIL': return `${cell ? `El registro ${subject}` : 'Al menos un registro'} incumple la regla y genera una incidencia (un par registro–regla con resultado «falla»). ${rule.description}`;
    case 'UNKNOWN': return 'No se puede decidir: falta la referencia o el dato. No cuenta como cumplimiento ni como incumplimiento, pero baja la cobertura de la regla.';
    case 'NOT_APPLICABLE': return 'La regla no aplica: queda fuera del denominador del indicador. Que falte un valor es asunto de la regla de completitud.';
    case 'ERROR': return 'La regla no se pudo ejecutar (configuración o referencia no disponible). Es un fallo de la regla, no del dato: no genera incidencia ni dice si el dato es correcto.';
    default: return rule.description;
  }
}

function treatmentOf(rule: RuleDef, state: ValidationState): string {
  switch (state) {
    case 'FAIL': return `${POLICY_LABEL[rule.policy]} (política de ${rule.id}). El resultado técnico «falla» se conserva aunque se acepte una excepción.`;
    case 'UNKNOWN': return 'Obtener la referencia o el dato que falta antes de decidir. No tratarlo como incumplimiento.';
    case 'ERROR': return 'Reparar la regla o restablecer la referencia; no se debe tratar el dato.';
    case 'NOT_APPLICABLE': return 'Ninguno: la regla no aplica.';
    default: return 'Ninguno: no hay incumplimiento.';
  }
}

/**
 * Hechos del paso actual, generados a partir del resultado del motor (nada se calcula en los componentes).
 * `null` en la posición 0 (todavía no se ha evaluado nada). En la granularidad por regla el paso es la columna
 * completa; en la de celda, un solo par registro–regla.
 */
export interface StepInput {
  ev: Evaluation;
  granularity: Granularity;
  position: number;
  steps: number;
  /** Celdas evaluadas tras este paso y tras el anterior. */
  n: number;
  prev: number;
  before: readonly Indicator[];
  after: readonly Indicator[];
  incidentsBefore: number;
  incidentsAfter: number;
}

export function stepFacts({ ev, granularity, position, steps, n, prev, before, after, incidentsBefore, incidentsAfter }: StepInput): StepFacts | null {
  const total = ev.records.length;
  if (n <= 0 || !total) return null;
  const ruleIndex = Math.min(ev.rules.length - 1, Math.floor((n - 1) / total));
  const rule = ev.rules[ruleIndex];
  if (!rule) return null;
  const cells = ev.cells.filter((c) => c.at >= prev && c.at < n);
  const cell = granularity === 'cell' ? ev.cells[n - 1] ?? null : null;
  const tally = emptyTally();
  for (const c of cells) tally[c.state]++;
  const table = ev.dataset.tables[rule.table];
  const reference = rule.reference ? ` · referencia: ${rule.reference}` : '';
  const state = cell ? cell.state : worstState(tally);
  const nonPass = cells.filter((c) => c.state !== 'PASS' && c.state !== 'NOT_APPLICABLE');
  const evidence = cell ? cell.evidence
    : nonPass.length ? `${nonPass.slice(0, 3).map((c) => `${c.recordId}: ${c.evidence}`).join(' ')}${nonPass.length > 3 ? ` (y ${nonPass.length - 3} más)` : ''}`
      : 'Ninguna celda incumple ni queda sin decidir.';
  return {
    position, steps, granularity, rule, ruleIndex, cell, cells,
    input: { table: table?.label ?? rule.table, columns: rule.columns.join(', '), scope: cell ? `registro ${cell.recordId}${reference}` : `${total} registros · ámbito: ${SCOPE_LABEL[rule.scope]}${reference}` },
    condition: conditionText(rule),
    observed: cell ? `${rule.columns.join(', ')} = ${show(cell.observed)}` : observedByRule(ev, rule),
    state,
    resultText: cell ? `${STATE_GLYPH[cell.state]} ${STATE_LABEL[cell.state].toUpperCase()}` : tallyText(tally),
    evidence,
    impact: { before: indicatorText(before[ruleIndex]), after: indicatorText(after[ruleIndex]), incidentsBefore, incidentsAfter },
    code: activePandasLine(rule.id),
    explanation: explanationOf(rule, state, cell),
    treatment: treatmentOf(rule, state),
  };
}

/** Texto breve del paso, para el anunciador de lectores de pantalla y la banda compacta. */
export function shortText(f: StepFacts | null, locked: boolean): string {
  if (!f) return 'Aún no se ha evaluado ninguna regla. Avance un paso.';
  const subject = f.cell ? `${f.rule.id} sobre ${f.cell.recordId}` : f.rule.id;
  const base = `${subject} · ${f.rule.name}`;
  // Con el candado no se adelanta el resultado: solo qué se inspecciona.
  return locked ? `${base}.` : `${base}: ${f.resultText}.`;
}

/** Lectura de un indicador (se oculta con el candado de evaluación). */
export function interpretIndicator(i: Indicator): string {
  if (i.counts.NOT_EVALUATED === i.total) return 'La regla todavía no se ha evaluado.';
  const unevaluable = i.total - i.denominator;
  const breakdown = (['UNKNOWN', 'NOT_APPLICABLE', 'ERROR'] as const).filter((s) => i.counts[s] > 0).map((s) => `${i.counts[s]} ${STATE_LABEL[s]}`).join(', ');
  if (i.value === null) return `No calculable: ningún registro es evaluable${breakdown ? ` (${breakdown})` : ''}.`;
  const threshold = i.meetsThreshold ? `alcanza el umbral de ${pct(i.threshold)}` : `no alcanza el umbral de ${pct(i.threshold)}`;
  const coverage = unevaluable > 0 ? ` La cobertura es ${pct(i.coverage)}: ${unevaluable} ${unevaluable === 1 ? 'registro no se pudo evaluar' : 'registros no se pudieron evaluar'} (${breakdown}); el resultado no describe a ${unevaluable === 1 ? 'ese registro' : 'esos registros'}.` : '';
  return `${i.numerator} de ${i.denominator} registros evaluables cumplen (${pct(i.value)}) y ${threshold}.${coverage}`;
}
