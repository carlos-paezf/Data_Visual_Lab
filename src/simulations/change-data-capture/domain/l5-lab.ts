import { LAB_WARN_MS, labExecute, resolveLabParams } from './lab';
import type { LabAdjustment, LabExecution, LabParams, LabResolution } from './lab';
import { metricsAt } from './metrics';
import { reconcileAt } from './reconcile';
import { compareWithExpected, expectedState } from './reference';
import type { Comparison, OracleScript, TargetRow as OracleTargetRow } from './reference';
import type { SourceScript } from './script';
import { stateAt } from './state';
import type { Json, Metric, Reconciliation, Run } from './types';
import { isRecord } from './util';

/**
 * Laboratorio experimental (capítulo 16): capa pura sobre `domain/lab.ts`. Añade lo que el capítulo necesita y el motor no tiene:
 * el volumen oficial (hasta 5.000, medido en la interfaz de producción), la tabla solicitado → aceptado → efectivo → medido, la hipótesis registrada antes de
 * ejecutar y su comparación con las métricas y con la reconciliación contra el oráculo. Sin IA: la comparación es aritmética.
 */

/** Volumen oficial en la interfaz: hasta 5.000, medido en la interfaz de producción; 10.000 es experimental. */
export const LAB_VOLUME_OFFERED = 5000;
/** Máximo del motor (D.14): se ofrece solo como experimental y rotulado. */
export const LAB_VOLUME_EXPERIMENTAL = 10_000;
const VOLUME_KEYS = ['operations', 'initialRecords'] as const;

// ───────────────────────── Especificación de campos ─────────────────────────

export type LabGroupId = 'data' | 'timing' | 'pipeline' | 'faults' | 'run';
export const LAB_GROUP_LABEL: Readonly<Record<LabGroupId, string>> = {
  data: 'Datos de origen', timing: 'Tiempos', pipeline: 'Canalización y consumidor', faults: 'Fallos del transporte y del esquema', run: 'Estrategia y semilla',
};
export const LAB_GROUPS: readonly LabGroupId[] = ['data', 'timing', 'pipeline', 'faults', 'run'];

interface FieldBase { readonly key: keyof LabParams; readonly label: string; readonly help: string; readonly group: LabGroupId }
export interface LabNumberField extends FieldBase { readonly kind: 'number'; readonly min: number; readonly max: number; readonly unit?: string }
export interface LabEnumField extends FieldBase { readonly kind: 'enum'; readonly options: readonly { readonly value: string; readonly label: string }[] }
/** `retentionKeepLast`: vacío = sin retención. */
export interface LabNullableField extends FieldBase { readonly kind: 'nullable'; readonly min: number; readonly max: number; readonly unit?: string }
export type LabField = LabNumberField | LabEnumField | LabNullableField;

export const LAB_FIELDS: readonly LabField[] = [
  { key: 'initialRecords', kind: 'number', group: 'data', label: 'Registros iniciales', min: 0, max: LAB_VOLUME_EXPERIMENTAL, help: 'Filas de la tabla ventas antes de la primera operación.' },
  { key: 'operations', kind: 'number', group: 'data', label: 'Operaciones', min: 0, max: LAB_VOLUME_EXPERIMENTAL, help: 'Sentencias INSERT, UPDATE o DELETE que genera el origen.' },
  { key: 'insertPct', kind: 'number', group: 'data', label: 'Inserciones (%)', min: 0, max: 100, unit: '%', help: 'Proporción de INSERT. Las tres proporciones deben sumar 100: si no, se reescalan.' },
  { key: 'updatePct', kind: 'number', group: 'data', label: 'Actualizaciones (%)', min: 0, max: 100, unit: '%', help: 'Proporción de UPDATE.' },
  { key: 'deletePct', kind: 'number', group: 'data', label: 'Eliminaciones (%)', min: 0, max: 100, unit: '%', help: 'Proporción de DELETE. Sin filas iniciales no se puede eliminar.' },
  { key: 'txSize', kind: 'number', group: 'data', label: 'Sentencias por transacción (máx.)', min: 1, max: 10, help: 'Cada transacción tiene entre 1 y este número de sentencias.' },
  { key: 'abortPct', kind: 'number', group: 'data', label: 'Transacciones abortadas (%)', min: 0, max: 100, unit: '%', help: 'Porcentaje de transacciones que terminan en ROLLBACK (ampliación respecto a D.14).' },
  { key: 'extractionEveryMs', kind: 'number', group: 'timing', label: 'Frecuencia de extracción', min: 1, max: 3_600_000, unit: 'ms', help: 'Cada cuánto consulta la estrategia por consulta (incremental o triggers).' },
  { key: 'changeEveryMs', kind: 'number', group: 'timing', label: 'Frecuencia de cambios', min: 2, max: 3_600_000, unit: 'ms', help: 'Cada cuánto empieza una transacción en el origen.' },
  { key: 'resolutionMs', kind: 'number', group: 'timing', label: 'Resolución temporal', min: 1, max: 60_000, unit: 'ms', help: 'Resolución con que el origen guarda updated_at; una gruesa produce empates.' },
  { key: 'strategy', kind: 'enum', group: 'run', label: 'Estrategia', help: 'Mecanismo que copia el origen al destino.', options: [
    { value: 'log-cdc', label: 'CDC basado en log' }, { value: 'incremental', label: 'Incremental por cursor' }, { value: 'trigger', label: 'Triggers con tabla de cambios' }, { value: 'full-load', label: 'Carga completa' }] },
  { key: 'seed', kind: 'number', group: 'run', label: 'Semilla', min: 0, max: 4_294_967_295, help: 'Con la misma semilla y los mismos parámetros el experimento se repite igual.' },
  { key: 'applyPolicy', kind: 'enum', group: 'pipeline', label: 'Política de escritura', help: 'Cómo aplica el consumidor cada evento en el destino.', options: [
    { value: 'versioned-upsert', label: 'Upsert versionado' }, { value: 'blind-upsert', label: 'Upsert a ciegas' }, { value: 'append', label: 'Append (agrega filas)' }] },
  { key: 'dedupPolicy', kind: 'enum', group: 'pipeline', label: 'Deduplicación', help: 'Cómo descarta el consumidor eventos repetidos.', options: [
    { value: 'none', label: 'Ninguna' }, { value: 'event-id', label: 'Por identificador de evento' }, { value: 'position', label: 'Por posición del log' }] },
  { key: 'checkpointPolicy', kind: 'enum', group: 'pipeline', label: 'Política de checkpoint', help: 'Cuándo se guarda el offset respecto del commit del destino.', options: [
    { value: 'after-commit', label: 'Después del commit' }, { value: 'same-transaction', label: 'En la misma transacción' }, { value: 'before-commit', label: 'Antes del commit' }] },
  { key: 'consumerCapacity', kind: 'number', group: 'pipeline', label: 'Capacidad del consumidor', min: 1, max: 1_000_000, unit: 'eventos', help: 'Eventos que procesa por ciclo.' },
  { key: 'retentionKeepLast', kind: 'nullable', group: 'pipeline', label: 'Retención del log', min: 1, max: 1_000_000, unit: 'posiciones', help: 'Posiciones que conserva el log; vacío significa sin retención.' },
  { key: 'duplicatePct', kind: 'number', group: 'faults', label: 'Eventos duplicados (%)', min: 0, max: 100, unit: '%', help: 'Porcentaje de eventos que la cola entrega dos veces (solo CDC basado en log).' },
  { key: 'reorderPct', kind: 'number', group: 'faults', label: 'Eventos fuera de orden (%)', min: 0, max: 100, unit: '%', help: 'Porcentaje de eventos que la cola entrega desordenados (solo CDC basado en log).' },
  { key: 'schemaCompat', kind: 'enum', group: 'faults', label: 'Cambio de esquema', help: 'Cambio del productor a mitad del log y cómo lo lee el consumidor.', options: [
    { value: 'none', label: 'Sin cambio' }, { value: 'compatible-tolerant', label: 'Compatible, consumidor tolerante' }, { value: 'incompatible-strict', label: 'Incompatible, consumidor estricto' }, { value: 'incompatible-naive', label: 'Incompatible, consumidor ingenuo' }] },
];

export const labField = (key: string): LabField | undefined => LAB_FIELDS.find((f) => f.key === key);

// ───────────────────────── Volumen ofrecido y resolución ─────────────────────────

export interface LabOffered extends LabResolution {
  /** `true` si el experimento usa más de 5.000 operaciones o registros iniciales (rotulado experimental). */
  experimentalVolume: boolean;
  /** Avisos que no cambian el valor pero conviene leer antes de ejecutar. */
  warnings: string[];
}

/**
 * Solicitado → aceptado → efectivo con la cota de volumen de la interfaz. Sin `experimental`, operaciones y registros iniciales por
 * encima de 5.000 se acotan a 5.000 con motivo; con `experimental` se admiten hasta 10.000 y el experimento queda rotulado.
 */
export function resolveOffered(input: unknown, experimental: boolean): LabOffered {
  try {
    return resolveOfferedUnsafe(input, experimental);
  } catch {
    return {
      status: 'rejected', requested: {}, accepted: null, effective: null, adjustments: [], experimentalVolume: false, warnings: [], cost: null,
      reasons: ['rechazado: los parámetros no se pudieron leer de forma segura (propiedad que lanza o estructura no admisible)'],
    };
  }
}

function resolveOfferedUnsafe(input: unknown, experimental: boolean): LabOffered {
  const extra: LabAdjustment[] = [];
  // Una sola lectura de cada propiedad (R4-04): se trabaja sobre una copia del objeto de entrada.
  const source: unknown = isRecord(input) ? Object.fromEntries(Object.keys(input).map((k) => [k, input[k]])) : input;
  let capped: unknown = source;
  if (isRecord(source) && !experimental) {
    const c: Record<string, unknown> = { ...source };
    for (const k of VOLUME_KEYS) {
      const v = c[k];
      if (typeof v === 'number' && Number.isFinite(v) && v > LAB_VOLUME_OFFERED) {
        c[k] = LAB_VOLUME_OFFERED;
        extra.push({ param: k, stage: 'accepted', requested: v, value: LAB_VOLUME_OFFERED, reason: `volumen oficial hasta ${LAB_VOLUME_OFFERED.toLocaleString('es-CO')} (medido en la interfaz de producción): el máximo del motor, ${LAB_VOLUME_EXPERIMENTAL.toLocaleString('es-CO')}, solo se ofrece como experimental` });
      }
    }
    capped = c;
  }
  const res = resolveLabParams(capped);
  const requested: Record<string, Json> = { ...res.requested };
  if (isRecord(source)) for (const a of extra) requested[a.param] = a.requested;
  const adjustments = [...extra, ...res.adjustments];
  const status = res.status === 'rejected' ? 'rejected' : adjustments.length > 0 ? 'normalized' : 'ok';
  const acc = res.accepted;
  const experimentalVolume = acc !== null && VOLUME_KEYS.some((k) => acc[k] > LAB_VOLUME_OFFERED);
  const warnings: string[] = [];
  if (res.effective) {
    if (res.effective.abortPct >= 100) warnings.push('Todas las transacciones terminan en ROLLBACK: no hay cambios confirmados y la reconciliación coincidirá de forma trivial.');
    if (res.effective.operations === 0) warnings.push('Sin operaciones: el destino solo refleja la carga inicial.');
    if (res.cost?.limited) warnings.push(`Coste limitado: ${res.adjustments.find((a) => a.param === 'initialRecords' && a.stage === 'effective')?.reason ?? 'se limitaron los registros iniciales'}.`);
    else if (res.cost?.warn) warnings.push(`Coste estimado alto (≈${(res.cost.effective.ms / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} s de cómputo, aviso desde ${LAB_WARN_MS / 1000} s): la página puede quedar bloqueada durante la ejecución.`);
    if (experimentalVolume) warnings.push(`Volumen experimental (más de ${LAB_VOLUME_OFFERED.toLocaleString('es-CO')}): experimental y rotulado: puede bloquear la página alrededor de 1 s.`);
  }
  return { ...res, requested, adjustments, status, experimentalVolume, warnings };
}

// ───────────────────────── Tabla solicitado / aceptado / efectivo / medido ─────────────────────────

export interface ScriptProfile {
  transactions: number;
  committed: number;
  aborted: number;
  statements: number;
  inserts: number;
  updates: number;
  deletes: number;
  /** Porcentajes medidos sobre las sentencias del guion generado (un DELETE o UPDATE sin claves libres se convierte en INSERT). */
  insertPct: number;
  updatePct: number;
  deletePct: number;
  abortPct: number;
  avgTxSize: number;
}

export function measureScript(script: SourceScript): ScriptProfile {
  let inserts = 0, updates = 0, deletes = 0, aborted = 0;
  for (const t of script.transactions) {
    if (t.outcome === 'rollback') aborted++;
    for (const s of t.statements) (s.kind === 'insert' ? inserts++ : s.kind === 'update' ? updates++ : deletes++);
  }
  const statements = inserts + updates + deletes;
  const tx = script.transactions.length;
  const pct = (n: number, d: number): number => (d === 0 ? 0 : Math.round((n * 1000) / d) / 10);
  return {
    transactions: tx, committed: tx - aborted, aborted, statements, inserts, updates, deletes,
    insertPct: pct(inserts, statements), updatePct: pct(updates, statements), deletePct: pct(deletes, statements), abortPct: pct(aborted, tx),
    avgTxSize: tx === 0 ? 0 : Math.round((statements * 10) / tx) / 10,
  };
}

export interface LabRow {
  readonly key: string;
  readonly label: string;
  readonly group: LabGroupId;
  readonly requested: string;
  readonly accepted: string;
  readonly effective: string;
  /** Valor medido en el guion generado, solo para lo que se puede medir. */
  readonly measured: string | null;
  readonly reasons: readonly string[];
  readonly adjusted: boolean;
}

export const showParam = (v: unknown): string => (v === null ? 'sin retención' : v === undefined ? 'por defecto' : typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean' ? String(v) : '[valor no válido]');

function enumLabel(field: LabField, v: unknown): string {
  if (field.kind !== 'enum') return showParam(v);
  return field.options.find((o) => o.value === v)?.label ?? showParam(v);
}

/** Una fila por parámetro con sus cuatro valores y el motivo de cada ajuste. `profile` es opcional (antes de ejecutar no hay guion). */
export function labTable(res: LabOffered, profile: ScriptProfile | null = null): LabRow[] {
  return LAB_FIELDS.map((f) => {
    const reasons = res.adjustments.filter((a) => a.param === f.key || a.param.split('/').includes(f.key as string)).map((a) => `${a.stage === 'accepted' ? 'al aceptar' : 'al hacerlo efectivo'}: ${a.reason}`);
    const fmt = (p: LabParams | null): string => {
      if (p === null) return '—';
      const v = p[f.key];
      return f.kind !== 'enum' && f.unit && v !== null ? `${showParam(v)} ${f.unit}` : enumLabel(f, v);
    };
    let measured: string | null = null;
    if (profile) {
      if (f.key === 'insertPct') measured = `${profile.insertPct} % (${profile.inserts})`;
      else if (f.key === 'updatePct') measured = `${profile.updatePct} % (${profile.updates})`;
      else if (f.key === 'deletePct') measured = `${profile.deletePct} % (${profile.deletes})`;
      else if (f.key === 'abortPct') measured = `${profile.abortPct} % (${profile.aborted} de ${profile.transactions})`;
      else if (f.key === 'txSize') measured = `${profile.avgTxSize} en promedio`;
      else if (f.key === 'operations') measured = `${profile.statements} sentencias`;
    }
    return { key: f.key, label: f.label, group: f.group, requested: res.requested[f.key] === undefined ? 'no indicado' : f.kind === 'enum' ? enumLabel(f, res.requested[f.key]) : showParam(res.requested[f.key]), accepted: fmt(res.accepted), effective: fmt(res.effective), measured, reasons, adjusted: reasons.length > 0 };
  });
}

// ───────────────────────── Presets ─────────────────────────

export interface LabPreset { readonly id: string; readonly label: string; readonly description: string; readonly params: Readonly<Record<string, unknown>>; readonly experimental?: boolean }

export const LAB_PRESETS: readonly LabPreset[] = [
  { id: 'cdc-correcto', label: 'CDC correcto', description: 'Configuración correcta de referencia: el destino converge al oráculo.', params: { operations: 100, initialRecords: 20, seed: 1 } },
  { id: 'append-duplicados', label: 'Append con duplicados', description: 'Escritura append y 30 % de eventos duplicados: aparecen claves duplicadas.', params: { operations: 100, initialRecords: 20, duplicatePct: 30, applyPolicy: 'append', seed: 1 } },
  { id: 'incremental-por-cursor', label: 'Incremental por cursor', description: 'Carga incremental por cursor sobre el mismo guion: prediga qué categorías aparecen y cuántos COP difiere antes de ejecutar.', params: { operations: 100, initialRecords: 20, strategy: 'incremental', seed: 1 } },
  { id: 'esquema-estricto', label: 'Esquema incompatible, consumidor estricto', description: 'El consumidor estricto bloquea: la reconciliación no es evaluable.', params: { operations: 100, initialRecords: 20, schemaCompat: 'incompatible-strict', seed: 1 } },
  { id: 'volumen-5000', label: '5.000 operaciones', description: 'Volumen máximo ofrecido: la ejecución puede tardar unos segundos.', params: { operations: 5000, initialRecords: 200, seed: 1 } },
];

// ───────────────────────── Ejecución y reconciliación contra el oráculo ─────────────────────────

export interface LabOutcome {
  readonly resolution: LabOffered;
  readonly execution: LabExecution;
  readonly profile: ScriptProfile;
  readonly recon: Reconciliation;
  readonly metrics: readonly Metric[];
  /** Comparación independiente del oráculo (`compareWithExpected`) con el destino final; `null` si no es evaluable. */
  readonly oracle: Comparison | null;
  /** `true` si el motor y la comparación del oráculo asignan la misma categoría a cada clave (solo se juzga si hay veredicto). */
  readonly agree: boolean | null;
  readonly disagreements: readonly string[];
  readonly expectedRows: number;
  /** Suma esperada por el oráculo; `null` si no es evaluable (ver `expectedSumReason`): nunca se sustituye por 0. */
  readonly expectedSum: number | null;
  readonly expectedSumReason: string | null;
  readonly operationsApplied: number;
  readonly ms: number;
}

function flatTarget(run: Run, k: number): OracleTargetRow[] {
  const rows: OracleTargetRow[] = [];
  for (const [key, list] of Object.entries(stateAt(run, k).target.rows)) {
    for (const r of list) rows.push({ txn: key, cliente: r.cliente as string, importe: typeof r.importe === 'number' ? r.importe : Number.NaN, ...(r.rowVersion === null ? {} : { rowVersion: r.rowVersion }) });
  }
  return rows;
}

/**
 * R4-07: discrepancias clave a clave entre la categoría del motor (`ReconRow.status`; una clave ausente es `match`) y la del oráculo
 * (`KeyVerdict.status`). `pending` (evento aún sin aplicar) es una divergencia que el oráculo clasifica como faltante, excedente o distinta.
 */
export function keyDisagreements(engineRows: ReadonlyArray<{ key: string; status: string }>, perKey: Readonly<Record<string, { status: string }>>): string[] {
  const engine = new Map<string, string>();
  for (const r of engineRows) engine.set(r.key, r.status);
  const keys = [...new Set([...engine.keys(), ...Object.keys(perKey)])].sort();
  const out: string[] = [];
  let diffKeys = 0;
  for (const key of keys) {
    const a = engine.get(key) ?? 'match';
    const b = Object.prototype.hasOwnProperty.call(perKey, key) ? perKey[key].status : 'match';
    const ok = a === 'pending' ? b === 'missing' || b === 'extra' || b === 'different' : a === b;
    if (ok) continue;
    diffKeys++;
    if (out.length < 20) out.push(`${key}: motor ${a}, oráculo ${b}`);
  }
  if (diffKeys > 20) out.push(`… y ${diffKeys - 20} clave(s) más con categorías distintas`);
  return out;
}

/** Ejecuta el experimento ya resuelto. Lanza solo ante un error interno; un experimento rechazado devuelve `null`. */
export function runLab(res: LabOffered, now: () => number = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())): LabOutcome | null {
  if (res.status === 'rejected' || res.effective === null) return null;
  const t0 = now();
  const execution = labExecute(res.effective);
  if (!execution.run || !execution.script) return null;
  const run = execution.run;
  const k = run.operations.length;
  const oracle = expectedState(execution.script as unknown as OracleScript, { at: run.cut.at });
  const recon = reconcileAt(run, k, oracle.rows);
  const metrics = metricsAt(run, k, oracle.rows);
  const cmp = recon.verdict === 'evaluated' ? compareWithExpected(oracle, flatTarget(run, k)) : null;
  const disagreements: string[] = [];
  if (cmp && recon.counts) {
    disagreements.push(...keyDisagreements(recon.rows, cmp.perKey));
    if (recon.aggregates && recon.aggregates.diffCOP !== cmp.difference && Number.isFinite(cmp.difference)) disagreements.push(`diferencia: motor ${recon.aggregates.diffCOP}, oráculo ${cmp.difference}`);
  }
  return {
    resolution: res, execution, profile: measureScript(execution.script), recon, metrics, oracle: cmp, agree: cmp ? disagreements.length === 0 : null, disagreements,
    expectedRows: oracle.count, expectedSum: oracle.total, expectedSumReason: oracle.totalReason, operationsApplied: k, ms: Math.round(now() - t0),
  };
}

// ───────────────────────── Hipótesis ─────────────────────────

/** Hipótesis registrada antes de ejecutar. `notEvaluable` = se predice que no habrá veredicto (entonces las cifras no se usan). */
export interface LabHypothesis {
  readonly statement: string;
  readonly notEvaluable: boolean;
  readonly divergences: number;
  readonly diffCOP: number;
}

export const HYPOTHESIS_MIN = 10;
export const HYPOTHESIS_MAX = 300;

export function validateHypothesis(h: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(h)) return { valid: false, errors: ['la hipótesis debe ser un objeto'] };
  const text = typeof h.statement === 'string' ? h.statement.trim() : '';
  if (text.length < HYPOTHESIS_MIN) errors.push(`el enunciado necesita al menos ${HYPOTHESIS_MIN} caracteres`);
  if (text.length > HYPOTHESIS_MAX) errors.push(`el enunciado admite como máximo ${HYPOTHESIS_MAX} caracteres`);
  if (typeof h.notEvaluable !== 'boolean') errors.push('indique si predice que la reconciliación no es evaluable');
  if (!Number.isInteger(h.divergences) || (h.divergences as number) < 0) errors.push('las claves divergentes deben ser un entero mayor o igual que 0');
  if (!Number.isInteger(h.diffCOP)) errors.push('la diferencia en COP debe ser un entero');
  return { valid: errors.length === 0, errors };
}

export interface HypothesisRow {
  readonly id: string;
  readonly label: string;
  readonly predicted: string;
  readonly observed: Metric | null;
  /** Texto del valor observado cuando no es una métrica. */
  readonly observedText: string | null;
  readonly ok: boolean;
}

export interface HypothesisCheck {
  readonly rows: readonly HypothesisRow[];
  readonly allOk: boolean;
}

const metricOf = (ms: readonly Metric[], id: string): Metric => ms.find((m) => m.id === id) as Metric;

/** Compara la hipótesis con el veredicto, las claves divergentes y la diferencia en COP que produjo el motor frente al oráculo. */
export function checkHypothesis(h: LabHypothesis, outcome: Pick<LabOutcome, 'recon' | 'metrics'>): HypothesisCheck {
  const evaluable = outcome.recon.verdict === 'evaluated';
  const div = metricOf(outcome.metrics, 'reconcile.divergences');
  const diff = metricOf(outcome.metrics, 'reconcile.diffCOP');
  const rows: HypothesisRow[] = [
    { id: 'verdict', label: 'Veredicto de la reconciliación', predicted: h.notEvaluable ? 'no evaluable' : 'evaluable', observed: null, observedText: evaluable ? 'evaluable' : 'no evaluable', ok: h.notEvaluable === !evaluable },
    { id: 'divergences', label: 'Claves divergentes', predicted: h.notEvaluable ? 'sin veredicto' : String(h.divergences), observed: div, observedText: null, ok: h.notEvaluable ? div.value === null : div.value === h.divergences },
    { id: 'diffCOP', label: 'Diferencia monetaria (COP)', predicted: h.notEvaluable ? 'sin veredicto' : String(h.diffCOP), observed: diff, observedText: null, ok: h.notEvaluable ? diff.value === null : diff.value === h.diffCOP },
  ];
  return { rows, allOk: rows.every((r) => r.ok) };
}

