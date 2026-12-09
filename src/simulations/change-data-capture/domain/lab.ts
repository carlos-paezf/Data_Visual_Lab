import { createRng } from '../../../shared/random/rng';
import type { Rng } from '../../../shared/random/rng';
import type { Row, SourceScript, SourceTx, Statement } from './script';
import { validateScript } from './script';
import { runScenario } from './run';
import type { Json, PipelineConfig, Run, SchemaKind, Strategy } from './types';
import { dict, hasOwn, isRecord } from './util';
import { KEYFRAME_BUDGET_CELLS, KEYFRAME_EVERY, KEYFRAME_MAX_EVERY } from './state';

/** Parámetros del laboratorio (D.14). */
export interface LabParams {
  initialRecords: number;
  operations: number;
  insertPct: number;
  updatePct: number;
  deletePct: number;
  txSize: number;
  extractionEveryMs: number;
  changeEveryMs: number;
  resolutionMs: number;
  duplicatePct: number;
  reorderPct: number;
  /** % de transacciones que terminan en ROLLBACK (ampliación respecto a D.14, necesaria para las propiedades). */
  abortPct: number;
  /** Retención del log en posiciones (`null` = sin retención). */
  retentionKeepLast: number | null;
  consumerCapacity: number;
  checkpointPolicy: 'after-commit' | 'same-transaction' | 'before-commit';
  applyPolicy: 'versioned-upsert' | 'blind-upsert' | 'append';
  dedupPolicy: 'none' | 'event-id' | 'position';
  schemaCompat: 'none' | 'compatible-tolerant' | 'incompatible-strict' | 'incompatible-naive';
  strategy: Strategy;
  seed: number;
}

export const LAB_DEFAULTS: Readonly<LabParams> = Object.freeze({
  initialRecords: 20,
  operations: 40,
  insertPct: 30,
  updatePct: 50,
  deletePct: 20,
  txSize: 3,
  extractionEveryMs: 5000,
  changeEveryMs: 1000,
  resolutionMs: 1,
  duplicatePct: 0,
  reorderPct: 0,
  abortPct: 10,
  retentionKeepLast: null,
  consumerCapacity: 1000,
  checkpointPolicy: 'after-commit',
  applyPolicy: 'versioned-upsert',
  dedupPolicy: 'none',
  schemaCompat: 'none',
  strategy: 'log-cdc',
  seed: 1,
});

const NUM: Array<[keyof LabParams, number, number]> = [
  ['initialRecords', 0, 10_000],
  ['operations', 0, 10_000],
  ['insertPct', 0, 100],
  ['updatePct', 0, 100],
  ['deletePct', 0, 100],
  ['txSize', 1, 10],
  ['extractionEveryMs', 1, 3_600_000],
  ['changeEveryMs', 2, 3_600_000],
  ['resolutionMs', 1, 60_000],
  ['duplicatePct', 0, 100],
  ['reorderPct', 0, 100],
  ['abortPct', 0, 100],
  ['consumerCapacity', 1, 1_000_000],
  ['seed', 0, 4294967295],
];
const ENUMS: Array<[keyof LabParams, readonly string[]]> = [
  ['checkpointPolicy', ['after-commit', 'same-transaction', 'before-commit']],
  ['applyPolicy', ['versioned-upsert', 'blind-upsert', 'append']],
  ['dedupPolicy', ['none', 'event-id', 'position']],
  ['schemaCompat', ['none', 'compatible-tolerant', 'incompatible-strict', 'incompatible-naive']],
  ['strategy', ['full-load', 'incremental', 'trigger', 'log-cdc']],
];

export interface LabAdjustment {
  param: string;
  stage: 'accepted' | 'effective';
  requested: Json;
  value: Json;
  reason: string;
}

export interface LabResolution {
  status: 'ok' | 'normalized' | 'rejected';
  requested: Record<string, Json>;
  accepted: LabParams | null;
  effective: LabParams | null;
  adjustments: LabAdjustment[];
  reasons: string[];
  /** Coste estimado de los parámetros efectivos (y de los aceptados antes de limitar); `null` si el experimento se rechazó. */
  cost: LabCostReport | null;
}

const show = (v: unknown): Json => (v === null || typeof v === 'boolean' || typeof v === 'string' ? v : typeof v === 'number' ? (Number.isFinite(v) ? v : String(v)) : Array.isArray(v) ? '[lista]' : typeof v === 'object' ? '[objeto]' : String(typeof v));


// ───────────────────────── Coste estimado (F8-G04) ─────────────────────────

/**
 * Umbrales de coste del laboratorio, en milisegundos estimados de CPU en Node (calibrados con la medición de F8-G04, ver `estimateLabCost`).
 * Por encima de `LAB_WARN_MS` el experimento bloquea la página más de unos 2 s: se avisa. Por encima de `LAB_LIMIT_MS` no se ejecuta tal cual:
 * se limitan los registros iniciales (que dominan el coste) con motivo visible; el volumen oficial (5.000) y el experimental (10.000)
 * de operaciones no se tocan salvo que, aun sin registros iniciales, el coste supere el límite (entonces se rechaza con motivo).
 */
export const LAB_WARN_MS = 2000;
export const LAB_LIMIT_MS = 5000;

export interface LabCostEstimate {
  /** Operaciones que producirá el motor (≈ `run.operations.length`). */
  operations: number;
  /** Entradas de estado copiadas en todas las instantáneas (keyframes) de la ejecución. */
  keyframeCells: number;
  /** Milisegundos estimados de CPU en Node (guion + motor + oráculo + reconciliación). */
  ms: number;
}

export interface LabCostReport {
  /** Coste de los parámetros aceptados (antes de limitar). */
  accepted: LabCostEstimate;
  /** Coste de los parámetros efectivos (después de limitar). */
  effective: LabCostEstimate;
  /** `true` si el coste efectivo supera `LAB_WARN_MS` (aviso, sin limitar). */
  warn: boolean;
  /** `true` si se limitaron los registros iniciales por superar `LAB_LIMIT_MS`. */
  limited: boolean;
}

/**
 * Estimación cerrada (O(1), sin generar el guion) del coste de un experimento, ajustada por mínimos cuadrados sobre 30 ejecuciones
 * medidas en Node (CPU de `process.cpuUsage`, 1.000–10.000 operaciones, 20–10.000 registros iniciales, estrategias y fallos de la cola):
 *  - operaciones del motor: ≈ 8,15 por sentencia + 5,05 por registro inicial (+ 3,7 por evento duplicado) en CDC basado en log; ≈ 2,2 y 0,5 en las demás;
 *  - cada 256 operaciones se copia el estado completo (keyframes): ≈ 1,75 entradas por fila del origen y del destino + 0,1 por sentencia (2 por fila fuera de CDC);
 *  - tiempo ≈ 0,010 ms por operación + 0,00084 ms por entrada copiada + 0,01 ms por fila y sentencia (guion, oráculo, reconciliación)
 *    + 3·10⁻⁵ ms × eventos² con duplicados o desorden al 100 % (residuo superlineal medido; proporcional al mayor de los dos porcentajes).
 * Precisión medida (CDC basado en log): operaciones dentro de ×0,75–×1,35, entradas copiadas ×0,6–×1,6 y tiempo ×0,6–×1,6 de lo observado; en las demás estrategias sobrestima (entradas hasta ×2,6) a propósito, por ser más baratas (ver tests/cdc-extreme.test.ts).
 * El coste es superlineal porque las instantáneas multiplican operaciones × filas: por eso los registros iniciales pesan más que las operaciones.
 */
export function estimateLabCost(p: Pick<LabParams, 'operations' | 'initialRecords' | 'insertPct' | 'updatePct' | 'deletePct' | 'abortPct' | 'duplicatePct' | 'reorderPct' | 'strategy'>): LabCostEstimate {
  const s = Math.max(0, p.operations);
  const i = Math.max(0, p.initialRecords);
  const log = p.strategy === 'log-cdc';
  const commitFrac = 1 - Math.min(100, Math.max(0, p.abortPct)) / 100;
  const events = Math.min(s, s * commitFrac * 1.05);
  const sum = p.insertPct + p.updatePct + p.deletePct;
  const netPct = sum > 0 ? (p.insertPct - p.deletePct) / sum : 0;
  const net = Math.max(-i, s * commitFrac * netPct);
  const avgRows = Math.max(0, i + net / 2);
  const operations = log ? 8.15 * s + 5.05 * i + 3.7 * events * (Math.min(100, Math.max(0, p.duplicatePct)) / 100) : 2.2 * s + 0.5 * i;
  // Espaciado adaptativo de keyframes (F8-G04b), igual que `buildKeyframes`: el intervalo (256·2^j, tope 2048) se amplía mientras las entradas superen el presupuesto.
  const perFrame = (log ? 1.75 : 2) * avgRows + 0.1 * s;
  let every = KEYFRAME_EVERY;
  while (every < KEYFRAME_MAX_EVERY && (operations / every) * perFrame > KEYFRAME_BUDGET_CELLS) every *= 2;
  const frames = Math.floor(operations / every) + 1;
  const keyframeCells = frames * perFrame;
  // Residuo superlineal medido con duplicados/desorden (presión de memoria y recolección de basura al crecer la secuencia de entregas).
  const faultFrac = log ? Math.max(Math.min(100, Math.max(0, p.duplicatePct)), Math.min(100, Math.max(0, p.reorderPct))) / 100 : 0;
  const ms = 0.01 * operations + 0.00084 * keyframeCells + 0.01 * (i + s) + 3e-5 * events * events * faultFrac;
  return { operations: Math.round(operations), keyframeCells: Math.round(keyframeCells), ms: Math.round(ms) };
}

const fmtMs = (ms: number): string => `${(ms / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} s`;

/**
 * Resuelve los parámetros del laboratorio: solicitado → aceptado (saneado a tipos y rangos) → efectivo (coherente entre sí),
 * con el motivo de cada ajuste. Nunca lanza; las combinaciones incompatibles se rechazan con motivo.
 */
export function resolveLabParams(input: unknown): LabResolution {
  try {
    return resolveLabParamsUnsafe(input);
  } catch {
    return { status: 'rejected', requested: {}, accepted: null, effective: null, adjustments: [], reasons: ['rechazado: los parámetros no se pudieron leer de forma segura (propiedad que lanza o estructura no admisible)'], cost: null };
  }
}

function resolveLabParamsUnsafe(input: unknown): LabResolution {
  const adjustments: LabAdjustment[] = [];
  const reasons: string[] = [];
  const requested: Record<string, Json> = {};
  const acc: Record<string, unknown> = { ...LAB_DEFAULTS };
  // Una sola lectura de cada propiedad (R4-04): se trabaja sobre una copia sin prototipo.
  const raw = dict<unknown>();
  if (isRecord(input)) for (const k of Object.keys(input)) raw[k] = input[k];
  if (!isRecord(input) && input !== undefined) reasons.push('rechazado: los parámetros deben ser un objeto');
  const known = new Set<string>([...NUM.map((n) => n[0]), ...ENUMS.map((e) => e[0]), 'retentionKeepLast']);
  for (const k of Object.keys(raw)) {
    if (!known.has(k)) adjustments.push({ param: k.slice(0, 40), stage: 'accepted', requested: show(raw[k]), value: null, reason: 'parámetro desconocido: se ignora' });
  }
  const adj = (param: string, stage: LabAdjustment['stage'], req: unknown, value: Json, reason: string): void => void adjustments.push({ param, stage, requested: show(req), value, reason });
  for (const [name, lo, hi] of NUM) {
    if (!hasOwn(raw, name) || raw[name] === undefined) continue;
    const v = raw[name];
    requested[name] = show(v);
    if (typeof v !== 'number' || Number.isNaN(v)) {
      adj(name, 'accepted', v, LAB_DEFAULTS[name] as number, 'valor no numérico: se usa el valor por defecto');
    } else if (!Number.isFinite(v)) {
      const c = v > 0 ? hi : lo;
      acc[name] = c;
      adj(name, 'accepted', v, c, 'valor infinito: se ajusta al límite');
    } else {
      let c = Math.round(v);
      if (c !== v) adj(name, 'accepted', v, c, 'se redondea al entero más próximo');
      if (c < lo || c > hi) {
        const cl = Math.min(hi, Math.max(lo, c));
        adj(name, 'accepted', v, cl, `fuera del rango [${lo}, ${hi}]: se ajusta`);
        c = cl;
      }
      acc[name] = c;
    }
  }
  for (const [name, allowed] of ENUMS) {
    if (!hasOwn(raw, name) || raw[name] === undefined) continue;
    const v = raw[name];
    requested[name] = show(v);
    if (typeof v === 'string' && allowed.includes(v)) acc[name] = v;
    else adj(name, 'accepted', v, LAB_DEFAULTS[name] as string, `valor no admitido (${allowed.join(' | ')}): se usa el valor por defecto`);
  }
  if (hasOwn(raw, 'retentionKeepLast') && raw.retentionKeepLast !== undefined) {
    const v = raw.retentionKeepLast;
    requested.retentionKeepLast = show(v);
    if (v === null) acc.retentionKeepLast = null;
    else if (typeof v === 'number' && Number.isFinite(v) && v >= 1) {
      const c = Math.min(1_000_000, Math.round(v));
      if (c !== v) adj('retentionKeepLast', 'accepted', v, c, c === Math.round(v) ? 'se redondea al entero más próximo' : 'por encima del máximo (1.000.000 posiciones): se ajusta');
      acc.retentionKeepLast = c;
    } else adj('retentionKeepLast', 'accepted', v, null, 'retención inválida (entero ≥ 1 o null): se desactiva');
  }
  const accepted = { ...acc } as unknown as LabParams;
  const eff = { ...accepted } as LabParams;
  // Coherencia entre parámetros (efectivo)
  const sum = eff.insertPct + eff.updatePct + eff.deletePct;
  if (sum <= 0) reasons.push('rechazado: la proporción insert/update/delete debe sumar más de 0');
  else if (sum !== 100) {
    const parts = [eff.insertPct, eff.updatePct, eff.deletePct].map((x) => (x * 100) / sum);
    const fl = parts.map(Math.floor);
    let rest = 100 - fl.reduce((a, b) => a + b, 0);
    const order = parts.map((p, i) => ({ i, r: p - fl[i] })).sort((a, b) => b.r - a.r || a.i - b.i);
    for (const o of order) if (rest > 0) (fl[o.i]++, rest--);
    [eff.insertPct, eff.updatePct, eff.deletePct] = fl as [number, number, number];
    adj('insertPct/updatePct/deletePct', 'effective', `${accepted.insertPct}/${accepted.updatePct}/${accepted.deletePct}`, `${eff.insertPct}/${eff.updatePct}/${eff.deletePct}`, `las proporciones sumaban ${sum}: se reescalan a 100 %`);
  }
  if (eff.deletePct > 0 && eff.initialRecords === 0 && eff.operations > 0) reasons.push('rechazado: eliminación > 0 % sin filas iniciales');
  if (eff.strategy === 'log-cdc' && eff.schemaCompat === 'incompatible-strict' && eff.operations === 0) {
    adj('schemaCompat', 'effective', eff.schemaCompat, 'none', 'sin operaciones no hay cambio de esquema que aplicar');
    eff.schemaCompat = 'none';
  }
  // Una lista de configuración admite como máximo 1000 entradas (R4-05): el calendario de extracciones deja margen para las dos fijas.
  const maxExtractions = 990;
  if (eff.strategy !== 'log-cdc') {
    const span = (eff.operations + 5) * eff.changeEveryMs + 20_000 + eff.operations;
    if (span / eff.extractionEveryMs > maxExtractions) {
      const v = Math.ceil(span / maxExtractions);
      adj('extractionEveryMs', 'effective', eff.extractionEveryMs, v, `máximo ${maxExtractions} extracciones: se amplía el intervalo`);
      eff.extractionEveryMs = v;
    }
  }
  if (eff.strategy !== 'log-cdc' && (eff.duplicatePct > 0 || eff.reorderPct > 0 || eff.retentionKeepLast !== null || eff.schemaCompat !== 'none')) {
    adj('duplicatePct/reorderPct/retentionKeepLast/schemaCompat', 'effective', 'activos', 'ignorados', 'solo el CDC basado en log tiene cola, log retenido y consumidor de eventos');
  }
  // Umbral de coste (F8-G04): el coste crece con operaciones × filas (instantáneas del estado), no solo con las operaciones.
  const acceptedCost = estimateLabCost(accepted);
  let limited = false;
  if (!reasons.some((r) => r.startsWith('rechazado')) && estimateLabCost(eff).ms > LAB_LIMIT_MS) {
    const before = estimateLabCost(eff);
    const floor = eff.deletePct > 0 ? 1 : 0;
    if (estimateLabCost({ ...eff, initialRecords: floor }).ms > LAB_LIMIT_MS) {
      reasons.push(`rechazado: el coste estimado (${fmtMs(before.ms)} de cómputo, límite ${fmtMs(LAB_LIMIT_MS)}) no depende de los registros iniciales: ${eff.operations.toLocaleString('es-CO')} operaciones con ${eff.duplicatePct} % de duplicados bloquearían la página; reduzca las operaciones`);
    } else {
      let lo = floor;
      let hi = eff.initialRecords;
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (estimateLabCost({ ...eff, initialRecords: mid }).ms > LAB_LIMIT_MS) hi = mid;
        else lo = mid;
      }
      const after = estimateLabCost({ ...eff, initialRecords: lo });
      adj('initialRecords', 'effective', eff.initialRecords, lo, `coste estimado ${fmtMs(before.ms)} de cómputo (≈${before.operations.toLocaleString('es-CO')} operaciones del motor y ${before.keyframeCells.toLocaleString('es-CO')} entradas de estado copiadas), por encima del límite de ${fmtMs(LAB_LIMIT_MS)} que dejaría la página bloqueada: se limitan los registros iniciales a ${lo.toLocaleString('es-CO')} (≈${fmtMs(after.ms)}); las operaciones no cambian`);
      eff.initialRecords = lo;
      limited = true;
    }
  }
  const effectiveCost = estimateLabCost(eff);
  const rejected = reasons.some((r) => r.startsWith('rechazado'));
  const status = rejected ? 'rejected' : adjustments.length > 0 ? 'normalized' : 'ok';
  return { status, requested, accepted: rejected ? null : accepted, effective: rejected ? null : eff, adjustments, reasons, cost: rejected ? null : { accepted: acceptedCost, effective: effectiveCost, warn: effectiveCost.ms > LAB_WARN_MS, limited } };
}

// ───────────────────────── generador ─────────────────────────

const pad = (n: number, w: number): string => String(n).padStart(w, '0');

interface OpenTx {
  endAt: number;
  commit: boolean;
  touched: string[];
  inserted: string[];
  deleted: string[];
}

/**
 * Genera un guion válido (validateScript) a partir de parámetros efectivos y una semilla (`createRng`).
 * Incluye transacciones abortadas y transacciones intercaladas sin escribir la misma clave.
 */
export function generateScript(p: LabParams, rng: Rng = createRng(p.seed)): SourceScript {
  const initial: Array<Row & { updatedAt: number }> = [];
  for (let i = 0; i < p.initialRecords; i++) initial.push({ txn: `R${pad(i + 1, 5)}`, cliente: `C${pad(rng.int(1, 20), 2)}`, importe: rng.int(2, 200) * 500, updatedAt: i + 1 });
  const avail: string[] = initial.map((r) => r.txn);
  const takeRandom = (): string | null => {
    if (avail.length === 0) return null;
    const i = rng.int(0, avail.length - 1);
    const k = avail[i];
    avail[i] = avail[avail.length - 1];
    avail.pop();
    return k;
  };
  const open: OpenTx[] = [];
  const used = new Set<number>();
  const transactions: SourceTx[] = [];
  let t = 20_000;
  let left = p.operations;
  let nextInsert = 1;
  let n = 0;
  const finalize = (now: number): void => {
    for (let i = open.length - 1; i >= 0; i--) {
      const o = open[i];
      if (o.endAt > now) continue;
      for (const k of o.touched) if (!(o.commit && o.deleted.includes(k))) avail.push(k);
      if (o.commit) for (const k of o.inserted) avail.push(k);
      open.splice(i, 1);
    }
  };
  while (left > 0) {
    finalize(t);
    const size = Math.min(rng.int(1, p.txSize), left);
    left -= size;
    const step = Math.max(1, Math.floor(p.changeEveryMs / (size + 1)));
    const statements: Statement[] = [];
    const o: OpenTx = { endAt: 0, commit: rng.random() * 100 >= p.abortPct, touched: [], inserted: [], deleted: [] };
    for (let j = 0; j < size; j++) {
      const at = t + j * step;
      const roll = rng.random() * 100;
      let kind: 'insert' | 'update' | 'delete' = roll < p.insertPct ? 'insert' : roll < p.insertPct + p.updatePct ? 'update' : 'delete';
      let key: string | null = null;
      if (kind !== 'insert') {
        key = takeRandom();
        if (key === null) kind = 'insert';
      }
      if (kind === 'insert') {
        const txn = `N${pad(nextInsert++, 5)}`;
        o.inserted.push(txn);
        statements.push({ kind: 'insert', at, row: { txn, cliente: `C${pad(rng.int(1, 20), 2)}`, importe: rng.int(2, 200) * 500 } });
      } else if (kind === 'update') {
        o.touched.push(key as string);
        const set: { importe: number; cliente?: string } = { importe: rng.int(2, 200) * 500 };
        if (rng.random() < 0.3) set.cliente = `C${pad(rng.int(1, 20), 2)}`;
        statements.push({ kind: 'update', at, key: key as string, set });
      } else {
        o.touched.push(key as string);
        o.deleted.push(key as string);
        statements.push({ kind: 'delete', at, key: key as string });
      }
    }
    const long = rng.random() < 0.3;
    const dur = long ? p.changeEveryMs * rng.int(2, 4) : Math.max(1, Math.floor(step / 2));
    let endAt = t + (size - 1) * step + dur;
    while (used.has(endAt)) endAt++;
    used.add(endAt);
    o.endAt = endAt;
    open.push(o);
    transactions.push({ txId: `G${pad(++n, 5)}`, statements, outcome: o.commit ? 'commit' : 'rollback', endAt });
    t += p.changeEveryMs;
  }
  return { id: `lab-${p.seed}-${p.operations}`, initial, initialAt: 0, transactions, resolutionMs: p.resolutionMs };
}

/** Configuración de canalización derivada de los parámetros efectivos. */
export function labConfig(p: LabParams, script: SourceScript): PipelineConfig {
  const lastEnd = script.transactions.reduce((m, x) => Math.max(m, x.endAt), 0);
  if (p.strategy === 'full-load') return { strategy: 'full-load' };
  if (p.strategy === 'incremental' || p.strategy === 'trigger') {
    const schedule: number[] = [500];
    for (let x = p.extractionEveryMs; x < lastEnd + p.extractionEveryMs; x += p.extractionEveryMs) schedule.push(x);
    schedule.push(lastEnd + 500); // extracción final tras la última confirmación
    return p.strategy === 'incremental'
      ? { strategy: 'incremental', schedule, cursorKind: 'sequence', deleteHandling: 'tombstone-table', comparison: 'strict' }
      : { strategy: 'trigger', schedule };
  }
  const records = script.transactions.reduce((s, x) => s + x.statements.length + 2, 0);
  const atLsn = Math.max(1, Math.ceil(records / 2));
  const change: Array<{ atLsn: number; kind: SchemaKind }> = p.schemaCompat === 'none' ? [] : [{ atLsn, kind: p.schemaCompat === 'compatible-tolerant' ? 'add-optional' : 'rename' }];
  return {
    strategy: 'log-cdc',
    schemaChanges: change,
    retention: p.retentionKeepLast === null ? {} : { keepLast: p.retentionKeepLast },
    queue: p.duplicatePct > 0 || p.reorderPct > 0 ? { random: { seed: p.seed, duplicatePct: p.duplicatePct, reorderPct: p.reorderPct } } : {},
    consumer: {
      applyPolicy: p.applyPolicy,
      dedupPolicy: p.dedupPolicy,
      checkpointPolicy: p.checkpointPolicy,
      capacity: p.consumerCapacity,
      schema: p.schemaCompat === 'incompatible-strict' ? 'strict' : p.schemaCompat === 'incompatible-naive' ? 'naive-name' : 'tolerant',
    },
  };
}

export interface LabExecution {
  resolution: LabResolution;
  script: SourceScript | null;
  config: PipelineConfig | null;
  run: Run | null;
}

/** Resuelve, genera y ejecuta una corrida del laboratorio (determinista para la misma semilla). */
export function labExecute(requested: unknown): LabExecution {
  const resolution = resolveLabParams(requested);
  if (!resolution.effective) return { resolution, script: null, config: null, run: null };
  try {
    return executeLab(resolution, resolution.effective);
  } catch {
    resolution.status = 'rejected';
    resolution.reasons.push('rechazado: la ejecución del experimento falló de forma inesperada');
    return { resolution, script: null, config: null, run: null };
  }
}

function executeLab(resolution: LabResolution, effective: LabParams): LabExecution {
  const script = generateScript(effective);
  const v = validateScript(script);
  if (!v.valid) {
    resolution.status = 'rejected';
    resolution.reasons.push(`rechazado: el generador produjo un guion inválido (${v.errors[0]})`);
    return { resolution, script, config: null, run: null };
  }
  const config = labConfig(effective, script);
  return { resolution, script, config, run: runScenario(script, config) };
}
