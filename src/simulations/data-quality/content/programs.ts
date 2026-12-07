import type { Variant } from './chapters';
import { KIND_LABEL } from './labels';
import { PROFILING_METHODS, profileTable, type ColumnProfile, type TableProfile } from '../domain/profiling';
import { CONSTRAINTS, runIntegrity, type Constraint, type DmlOp, type Enforcement, type IntegrityKind, type IntegrityState, type OnDelete } from '../domain/integrity';
import { baseDataset } from '../domain/dataset';
import type { Table } from '../domain/table';

/**
 * Programas que no recorren la matriz de reglas: perfilamiento (una columna por paso) e integridad (una escritura por
 * paso). Todo el texto sale de las funciones del dominio; aquí solo se redacta. Los campos marcados `secret` son la
 * respuesta a lo que el estudiante debe razonar y desaparecen con el candado de evaluación.
 */

export interface BandField {
  id: string; label: string; text: string; secret?: boolean; wide?: boolean;
  /** Texto que sustituye a `text` con el candado de evaluación (el original adelanta la respuesta pero el campo debe verse). */
  lockedText?: string;
  /** Clave declarativa (`reveals` de una pregunta): con el candado el campo se oculta, o se sustituye por `lockedText`, solo si la clave está ocultada. */
  concealKey?: string;
}

export interface ProgramBand {
  /** Unidad del reloj y del transporte («Columna», «Operación»). */
  unit: string;
  fields: readonly BandField[];
  /** Línea de la banda compacta sin resultados (apta para evaluación). */
  short: string;
  /** Línea de la banda compacta con el resultado. */
  full: string;
  tone: 'ok' | 'bad' | 'info';
  metrics: readonly (readonly [string, string])[];
}

export interface ProgramHistoryEntry {
  label: string; note: string; source: string; bad: boolean;
  /** Rótulo del historial con el candado de evaluación, si el original adelanta la respuesta. */
  lockedLabel?: string;
}

export interface ProfileFacts {
  table: Table;
  profile: TableProfile;
  /** Índice de la columna en curso, o null antes de empezar. */
  index: number | null;
}

export interface IntegrityFacts {
  enforcement: Enforcement;
  onDelete: OnDelete;
  states: readonly IntegrityState[];
  state: IntegrityState;
  op: DmlOp | null;
}

const NF = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 2 });
export const num = (v: number | null | undefined): string => (v === null || v === undefined || !Number.isFinite(v) ? '—' : NF.format(v));

/* ── Perfilamiento ───────────────────────────────────────────────────── */

const profiles = new Map<string, { table: Table; profile: TableProfile }>();
/** Perfil de una tabla del escenario base (memorizado: la entrada es determinista). */
export function profileOf(tableId: 'ventas' | 'clientes'): { table: Table; profile: TableProfile } {
  let hit = profiles.get(tableId);
  if (!hit) {
    const table = baseDataset().tables[tableId];
    hit = { table, profile: profileTable(table) };
    profiles.set(tableId, hit);
  }
  return hit;
}

export const profileSteps = (variant: Variant | undefined): number => profileOf(variant?.table ?? 'ventas').table.columns.length;

const pyName = (t: string) => (t === 'ventas' ? 'ventas' : 'clientes');

export function profileBand(variant: Variant | undefined, position: number): { band: ProgramBand | null; facts: ProfileFacts; history: ProgramHistoryEntry[] } {
  const { table, profile } = profileOf(variant?.table ?? 'ventas');
  const steps = table.columns.length;
  const at = Math.max(0, Math.min(steps, Math.round(position)));
  const history: ProgramHistoryEntry[] = Array.from({ length: at }, (_, i) => {
    const cp = profile.columns[i];
    return { label: `Columna ${cp.name}`, note: summaryOf(cp.profile).slice(0, 40), source: cp.name, bad: false };
  });
  const facts: ProfileFacts = { table, profile, index: at === 0 ? null : at - 1 };
  if (at === 0) return { band: null, facts, history };
  const col = profile.columns[at - 1];
  const p = col.profile;
  const def = table.columns[at - 1];
  const numeric = p.numeric;
  const outliers = numeric?.potentialOutliers ?? [];
  const nulls = p.nulls + p.empty + p.blank;
  const fields: BandField[] = [
    { id: 'entrada', label: 'Entrada', text: `${table.label} · ${col.name} (${KIND_LABEL[col.kind]}) · ${p.count} filas` },
    { id: 'regla', label: 'Medida', text: numeric ? 'Cuartiles y cercas de Tukey (IQR)' : p.date ? 'Rango de fechas y fechas inválidas' : 'Nulos, vacíos, distintos y patrones de forma' },
    { id: 'condicion', label: 'Criterio', text: numeric ? `Potencialmente atípico: fuera de [${num(numeric.fenceLow)}; ${num(numeric.fenceHigh)}] (Q1 − 1,5·IQR; Q3 + 1,5·IQR)` : 'Una medida describe la columna; no decide si un valor es válido.' },
    { id: 'observado', label: 'Valor observado', text: observed(p) },
    { id: 'resultado', label: 'Resultado', secret: true, text: numeric ? (outliers.length ? `${outliers.length} ${outliers.length === 1 ? 'valor fuera de las cercas' : 'valores fuera de las cercas'}: ${outliers.map((o) => num(o.value)).join(', ')}` : 'Ningún valor fuera de las cercas.') : nulls ? `${nulls} ${nulls === 1 ? 'valor ausente' : 'valores ausentes'}.` : 'Sin valores ausentes.' },
    { id: 'evidencia', label: 'Evidencia', secret: true, text: evidenceOf(p) },
    { id: 'impacto', label: 'Impacto en métricas', secret: true, text: 'Incidencias de reglas: ninguna. El perfil describe los datos y no cambia ningún indicador de cumplimiento.' },
    { id: 'codigo', label: 'Código (línea activa)', text: profileCode(pyName(table.id), col.name, !!numeric).pandas[profileActive(!!numeric)] },
    { id: 'explicacion', label: 'Explicación', secret: true, wide: true, text: numeric && outliers.length ? 'Un valor fuera de las cercas es inusual frente al resto de la columna; puede ser una venta grande legítima o un error. El perfil lo marca, la regla decide si incumple algo.' : 'El perfil muestra cómo es la columna. Un nulo, un patrón raro o un valor extremo son hallazgos estadísticos: solo una regla define qué es un incumplimiento.' },
    { id: 'tratamiento', label: 'Posible tratamiento', secret: true, wide: true, text: 'Ninguno automático: confirmar con el responsable del dato antes de eliminar, imputar o corregir.' },
  ];
  const short = `${col.name}: ${observedShort(p)}`;
  return {
    band: {
      unit: 'Columna', fields, short, tone: 'info',
      full: `${short} · ${numeric ? `${outliers.length} fuera de las cercas` : `${nulls} ausentes`}`,
      metrics: [['Filas', String(p.count)], ['Nulos', String(p.nulls)], ['Distintos', String(p.distinct)], ['Columna', def.label]],
    },
    facts, history,
  };
}

function observed(p: ColumnProfile): string {
  if (p.numeric) { const n = p.numeric; return `n = ${n.n}; Q1 = ${num(n.q1)}; mediana = ${num(n.median)}; Q3 = ${num(n.q3)}; IQR = ${num(n.iqr)}`; }
  if (p.date) return `${p.date.min ?? '—'} a ${p.date.max ?? '—'} (${p.date.spanDays ?? '—'} días); inválidas: ${p.date.invalid}`;
  return `${p.nulls} nulos, ${p.empty} vacíos, ${p.distinct} distintos${p.text?.topPatterns[0] ? `; patrón más frecuente ${p.text.topPatterns[0].pattern}` : ''}`;
}
function observedShort(p: ColumnProfile): string {
  if (p.numeric) return `Q1 ${num(p.numeric.q1)} · mediana ${num(p.numeric.median)} · Q3 ${num(p.numeric.q3)}`;
  return `${p.nulls} nulos, ${p.distinct} distintos`;
}
function summaryOf(p: ColumnProfile): string { return p.numeric ? `${p.numeric.potentialOutliers.length} fuera de las cercas` : `${p.nulls} nulos`; }
function evidenceOf(p: ColumnProfile): string {
  if (p.numeric) return `media ${num(p.numeric.mean)}, desviación ${num(p.numeric.sd)}, mínimo ${num(p.numeric.min)}, máximo ${num(p.numeric.max)}.`;
  const top = p.topValues.slice(0, 3).map((v) => `${v.label} (${v.count})`).join(', ');
  return top ? `Más frecuentes: ${top}.` : 'Sin valores no nulos.';
}

export const PROFILE_METHODS = PROFILING_METHODS;

export function profileCode(name: string, col: string, numeric: boolean): { pandas: string[]; sql: string[] } {
  const pandas = numeric
    ? [`s = ${name}["${col}"]`, 's.describe()', 'q1, q3 = s.quantile([0.25, 0.75])', 'iqr = q3 - q1', 'fuera = s[(s < q1 - 1.5 * iqr) | (s > q3 + 1.5 * iqr)]']
    : [`s = ${name}["${col}"]`, 's.isna().sum()', 's.nunique()', 's.value_counts().head()', 's.astype(str).str.replace(r"[A-Za-z]", "a", regex=True).str.replace(r"\\d", "9", regex=True).value_counts()'];
  const sql = numeric
    ? [`SELECT percentile_cont(0.25) WITHIN GROUP (ORDER BY ${col}) AS q1,`, `       percentile_cont(0.75) WITHIN GROUP (ORDER BY ${col}) AS q3`, `FROM ${name};`, '-- cercas de Tukey: q1 - 1.5*(q3-q1) y q3 + 1.5*(q3-q1)']
    : [`SELECT count(*) - count(${col}) AS nulos,`, `       count(DISTINCT ${col}) AS distintos`, `FROM ${name};`];
  return { pandas, sql };
}
export const profileActive = (numeric: boolean): number => (numeric ? 4 : 1);

/* ── Integridad ──────────────────────────────────────────────────────── */

const runs = new Map<string, readonly IntegrityState[]>();
const runOf = (e: Enforcement, d: OnDelete): readonly IntegrityState[] => {
  const key = `${e}|${d}`;
  let hit = runs.get(key);
  if (!hit) { hit = runIntegrity(e, d); runs.set(key, hit); }
  return hit;
};

export const INTEGRITY_LABEL: Record<IntegrityKind, string> = { entidad: 'Integridad de entidad', dominio: 'Integridad de dominio', referencial: 'Integridad referencial', negocio: 'Regla de negocio' };
export const INTEGRITY_STEPS = 6;

export function integrityBand(variant: Variant | undefined, position: number): { band: ProgramBand | null; facts: IntegrityFacts; history: ProgramHistoryEntry[] } {
  const enforcement = variant?.enforcement ?? 'constraint';
  const onDelete = variant?.onDelete ?? 'restrict';
  const states = runOf(enforcement, onDelete);
  const at = Math.max(0, Math.min(states.length - 1, Math.round(position)));
  const state = states[at];
  const op = at === 0 ? null : state.outcomes[at - 1].op;
  const facts: IntegrityFacts = { enforcement, onDelete, states, state, op };
  const history: ProgramHistoryEntry[] = state.outcomes.map((o) => ({ label: `${o.op.kind} ${o.op.table}`, note: o.accepted ? '✓ aceptada' : '✕ rechazada', source: o.op.integrity, bad: !o.accepted }));
  if (!op) return { band: null, facts, history };
  const outcome = state.outcomes[at - 1];
  const before = states[at - 1];
  const constraint: Constraint | undefined = CONSTRAINTS.find((c) => c.integrity === op.integrity);
  const detection = enforcement === 'detection';
  const now = state.violations.length;
  const was = before.violations.length;
  const fields: BandField[] = [
    { id: 'entrada', label: 'Entrada', text: `${op.table} · ${op.kind} · ${op.label}` },
    { id: 'regla', label: 'Integridad', text: `${INTEGRITY_LABEL[op.integrity]} · ${detection ? 'control posterior' : 'restricciones activas'}`, lockedText: INTEGRITY_LABEL[op.integrity] },
    { id: 'condicion', label: 'Condición', secret: true, text: detection ? 'Sin restricción declarada: la comprobación ocurre después de escribir.' : constraint ? `${constraint.sql}: ${constraint.description}` : '—' },
    { id: 'observado', label: 'Valor observado', text: observedOp(op, before) },
    { id: 'resultado', label: 'Resultado', secret: true, text: outcome.accepted ? 'ACEPTADA' : `RECHAZADA por ${outcome.rejectedBy?.id ?? '—'}` },
    { id: 'evidencia', label: 'Evidencia', secret: true, text: outcome.message },
    { id: 'impacto', label: 'Impacto en métricas', secret: true, text: `Violaciones en los datos: ${was} → ${now} · ventas: ${before.sales.length} → ${state.sales.length}` },
    { id: 'codigo', label: 'Código (línea activa)', text: op.sql },
    { id: 'explicacion', label: 'Explicación', secret: true, wide: true, text: outcome.accepted ? (detection ? 'La escritura ya ocurrió. Un control posterior avisa de lo que quedó mal, pero no lo impide.' : 'La operación no viola ninguna restricción: se aplica sin más.') : 'La restricción impide que el dato inválido llegue a la tabla: el error aparece al escribir, no al analizar.' },
    { id: 'tratamiento', label: 'Posible tratamiento', secret: true, wide: true, text: now > was ? 'Poner en cuarentena o corregir el registro y declarar la restricción para que no se repita.' : 'Ninguno: no se introdujo ninguna violación nueva.' },
  ];
  const short = `${op.kind} ${op.table}`;
  return {
    band: {
      unit: 'Operación', fields, short, tone: outcome.accepted ? 'ok' : 'bad',
      full: `${short} · ${outcome.accepted ? 'aceptada' : 'rechazada'}`,
      metrics: [['Ventas', String(state.sales.length)], ['Clientes', String(state.customers.length)], ['Violaciones', String(now)], ['Rechazadas', String(state.outcomes.filter((o) => !o.accepted).length)]],
    },
    facts, history,
  };
}

function observedOp(op: DmlOp, before: IntegrityState): string {
  if (op.kind === 'INSERT' && op.row) return `Fila nueva: id ${String(op.row.record_id ?? 'nulo')}, cliente ${String(op.row.customer_id)}, importe ${num(Number(op.row.amount))}`;
  if (op.kind === 'UPDATE' && op.where && op.set) return `${op.where.column} = ${op.where.value}: ${Object.entries(op.set).map(([k, v]) => `${k} → ${String(v)}`).join(', ')}`;
  const id = op.where?.value ?? '';
  const dep = before.sales.filter((r) => r.customer_id === id).length;
  return `Cliente ${id}: ${dep} ${dep === 1 ? 'venta dependiente' : 'ventas dependientes'}`;
}

/** Listados de código ilustrativos del programa de integridad. */
export function integrityCode(op: DmlOp | null): { sql: string[]; pandas: string[]; sqlActive: number; pandasActive: number } {
  const sql = [
    'ALTER TABLE ventas ADD CONSTRAINT pk_ventas PRIMARY KEY (record_id);',
    'ALTER TABLE ventas ADD CONSTRAINT ck_amount CHECK (amount >= 0);',
    'ALTER TABLE ventas ADD CONSTRAINT fk_customer FOREIGN KEY (customer_id) REFERENCES clientes (customer_id);',
    'ALTER TABLE ventas ADD CONSTRAINT ck_dates CHECK (updated_at >= order_date);',
    op ? op.sql : '-- sin operación',
  ];
  const pandas = [
    'dup = ventas[ventas["record_id"].duplicated(keep=False) | ventas["record_id"].isna()]',
    'neg = ventas[ventas["amount"] < 0]',
    'huerfanas = ventas[~ventas["customer_id"].isin(clientes["customer_id"])]',
    'tarde = ventas[ventas["updated_at"] < ventas["order_date"]]',
  ];
  const order: Record<IntegrityKind, number> = { entidad: 0, dominio: 1, referencial: 2, negocio: 3 };
  return { sql, pandas, sqlActive: op ? 4 : -1, pandasActive: op ? order[op.integrity] : -1 };
}

