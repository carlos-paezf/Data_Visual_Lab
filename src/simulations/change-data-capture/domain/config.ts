import type { CommonCfg, ConfigValidation, CrashPoint, FullLoadCfg, IncrementalCfg, LogCdcCfg, ResolvedConfig, SchemaKind, TriggerCfg } from './types';
import { checkBoundedInt } from '../../../shared/numeric';
import { MAX_AMOUNT_COP, MAX_COUNT, MAX_DURATION_MS, MAX_INSTANT_MS, MAX_POSITION, MAX_SCHEMA_VERSION, MAX_SEED, MAX_RETAINED_RECORDS, RESERVED_KEYS, hasOwn, isRecord } from './util';

/** Cota de entradas de cualquier lista de la configuración (R4-05). */
export const MAX_CONFIG_LIST = 1000;

const STRATEGIES = ['full-load', 'incremental', 'trigger', 'log-cdc'] as const;
const SCHEMA_KINDS: readonly SchemaKind[] = ['add-optional', 'add-required', 'change-type', 'rename', 'drop-column'];
const CRASH_POINTS: readonly CrashPoint[] = ['before-target-commit', 'after-target-commit', 'between-events'];

class Report {
  readonly reasons: string[] = [];
  rejected = false;
  norm(m: string): void {
    if (this.reasons.length < 50) this.reasons.push(`normalizado: ${m}`);
  }
  rej(m: string): void {
    this.rejected = true;
    if (this.reasons.length < 50) this.reasons.push(`rechazado: ${m}`);
  }
}

type Obj = Record<string, unknown>;

function sub(o: Obj | undefined, k: string, path: string, rep: Report): Obj | undefined {
  if (!o || !hasOwn(o, k)) return undefined;
  const v = o[k];
  if (v === undefined || v === null) return undefined;
  if (!isRecord(v)) {
    rep.norm(`${path}${k} debe ser un objeto; se usan los valores por defecto`);
    return undefined;
  }
  return v;
}

/** Valor para un mensaje de ajuste: los números se muestran tal cual (incluidos NaN, Infinity y -0), el resto por su tipo. */
function describe(v: unknown): string {
  return typeof v === 'number' ? (Object.is(v, -0) ? '-0' : String(v)) : typeof v;
}

function num(o: Obj | undefined, k: string, def: number, min: number, max: number, path: string, rep: Report): number {
  if (!o || !hasOwn(o, k) || o[k] === undefined) return def;
  const c = checkBoundedInt(o[k], min, max);
  if (!c.ok) {
    rep.norm(`${path}${k}=${describe(o[k])} ${c.reason} (se requiere un entero entre ${min} y ${max}); se usa ${def}`);
    return def;
  }
  return c.value;
}

function numOrNull(o: Obj | undefined, k: string, min: number, max: number, path: string, rep: Report): number | null {
  if (!o || !hasOwn(o, k) || o[k] === undefined || o[k] === null) return null;
  const c = checkBoundedInt(o[k], min, max);
  if (!c.ok) {
    rep.norm(`${path}${k} inválido (${describe(o[k])} ${c.reason}; se requiere un entero entre ${min} y ${max}); se ignora`);
    return null;
  }
  return c.value;
}

function en<T extends string>(o: Obj | undefined, k: string, allowed: readonly T[], def: T, path: string, rep: Report): T {
  if (!o || !hasOwn(o, k) || o[k] === undefined) return def;
  const v = o[k];
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) {
    rep.rej(`${path}${k} debe ser uno de ${allowed.join(' | ')}`);
    return def;
  }
  return v as T;
}

function bool(o: Obj | undefined, k: string, def: boolean, path: string, rep: Report): boolean {
  if (!o || !hasOwn(o, k) || o[k] === undefined) return def;
  if (typeof o[k] !== 'boolean') {
    rep.norm(`${path}${k} debe ser booleano; se usa ${def}`);
    return def;
  }
  return o[k] as boolean;
}

function intList(o: Obj | undefined, k: string, min: number, max: number, path: string, rep: Report): number[] | null {
  if (!o || !hasOwn(o, k) || o[k] === undefined || o[k] === null) return null;
  const v = o[k];
  if (Array.isArray(v) && v.length > MAX_CONFIG_LIST) {
    rep.rej(`${path}${k} tiene ${v.length} entradas: el máximo del simulador es ${MAX_CONFIG_LIST}`);
    return null;
  }
  if (!Array.isArray(v) || !v.every((x) => checkBoundedInt(x, min, max).ok)) {
    rep.norm(`${path}${k} debe ser una lista de enteros entre ${min} y ${max} (sin NaN, Infinity, fracciones, -0 ni cadenas); se ignora`);
    return null;
  }
  return [...new Set(v as number[])].sort((a, b) => a - b);
}

function known(o: Obj | undefined, allowed: readonly string[], path: string, rep: Report): void {
  if (!o) return;
  for (const k of Object.keys(o)) if (!allowed.includes(k)) rep.norm(`clave desconocida ignorada: ${path}${k}`);
}

function common(o: Obj, rep: Report): CommonCfg {
  const cutObj = sub(o, 'cut', '', rep);
  let cut: CommonCfg['cut'] = null;
  if (cutObj) {
    const at = numOrNull(cutObj, 'at', 0, MAX_INSTANT_MS, 'cut.', rep);
    cut = at === null ? null : { at };
  }
  const srcObj = sub(o, 'source', '', rep);
  let skips: string[] = [];
  if (srcObj && hasOwn(srcObj, 'appSkipsUpdatedAt')) {
    const v = srcObj.appSkipsUpdatedAt;
    if (Array.isArray(v) && v.length > MAX_CONFIG_LIST) rep.rej(`source.appSkipsUpdatedAt tiene ${v.length} entradas: el máximo del simulador es ${MAX_CONFIG_LIST}`);
    else if (Array.isArray(v) && v.every((x) => typeof x === 'string')) skips = [...new Set(v as string[])];
    else rep.norm('source.appSkipsUpdatedAt debe ser lista de txId; se ignora');
  }
  const me = sub(o, 'manualTargetEdit', '', rep);
  let manual: CommonCfg['manualTargetEdit'] = null;
  if (me) {
    const at = numOrNull(me, 'at', 0, MAX_INSTANT_MS, 'manualTargetEdit.', rep);
    const imp = numOrNull(me, 'importe', 0, MAX_AMOUNT_COP, 'manualTargetEdit.', rep);
    if (at !== null && imp !== null && typeof me.key === 'string' && me.key.length > 0 && !RESERVED_KEYS.has(me.key)) manual = { at, key: me.key, importe: imp };
    else rep.norm('manualTargetEdit incompleta (at, key, importe); se ignora');
  }
  return { cut, source: { appSkipsUpdatedAt: skips }, manualTargetEdit: manual };
}

export const COMMON_KEYS = ['strategy', 'cut', 'source', 'manualTargetEdit'];

/** Normaliza y valida una configuración (matriz A7). Nunca lanza; devuelve ok | normalized | rejected con motivos. */
function validateConfigUnsafe(input: unknown): ConfigValidation {
  const rep = new Report();
  if (!isRecord(input)) return { status: 'rejected', config: null, reasons: ['rechazado: la configuración debe ser un objeto'] };
  const strategy = hasOwn(input, 'strategy') ? input.strategy : undefined;
  if (typeof strategy !== 'string' || !(STRATEGIES as readonly string[]).includes(strategy)) {
    return { status: 'rejected', config: null, reasons: [`rechazado: strategy debe ser uno de ${STRATEGIES.join(' | ')}`] };
  }
  const base = common(input, rep);
  let cfg: ResolvedConfig;

  if (strategy === 'full-load') {
    known(input, [...COMMON_KEYS, 'writeMode', 'loadAts', 'failAfterRows', 'retryOnFail', 'rowIntervalMs'], '', rep);
    const c: FullLoadCfg = {
      strategy: 'full-load',
      ...base,
      writeMode: en(input, 'writeMode', ['atomic-replace', 'append', 'truncate-insert'] as const, 'atomic-replace', '', rep),
      loadAts: intList(input, 'loadAts', 0, MAX_INSTANT_MS, '', rep),
      failAfterRows: numOrNull(input, 'failAfterRows', 0, MAX_COUNT, '', rep),
      retryOnFail: bool(input, 'retryOnFail', false, '', rep),
      rowIntervalMs: num(input, 'rowIntervalMs', 1, 1, 60_000, '', rep),
    };
    if (c.loadAts !== null && c.loadAts.length === 0) {
      rep.norm('loadAts vacío; se usa el corte');
      c.loadAts = null;
    }
    cfg = c;
  } else if (strategy === 'incremental') {
    known(input, [...COMMON_KEYS, 'cursorKind', 'comparison', 'watermarkFrom', 'lookbackMs', 'writeMode', 'deleteHandling', 'schedule'], '', rep);
    const c: IncrementalCfg = {
      strategy: 'incremental',
      ...base,
      cursorKind: en(input, 'cursorKind', ['timestamp', 'sequence', 'composite'] as const, 'timestamp', '', rep),
      comparison: en(input, 'comparison', ['strict', 'inclusive'] as const, 'strict', '', rep),
      watermarkFrom: en(input, 'watermarkFrom', ['max-seen', 'extraction-time'] as const, 'max-seen', '', rep),
      lookbackMs: num(input, 'lookbackMs', 0, 0, MAX_DURATION_MS, '', rep),
      writeMode: en(input, 'writeMode', ['upsert', 'append'] as const, 'upsert', '', rep),
      deleteHandling: en(input, 'deleteHandling', ['none', 'soft-delete', 'tombstone-table'] as const, 'none', '', rep),
      schedule: intList(input, 'schedule', 0, MAX_INSTANT_MS, '', rep),
    };
    if (c.cursorKind === 'sequence') {
      if (c.watermarkFrom === 'extraction-time') {
        rep.norm('el cursor sequence no tiene instante de extracción como watermark; se usa max-seen');
        c.watermarkFrom = 'max-seen';
      }
      if (c.lookbackMs !== 0) {
        rep.norm('lookbackMs no aplica al cursor sequence (no es una marca temporal); se usa 0');
        c.lookbackMs = 0;
      }
    }
    cfg = c;
  } else if (strategy === 'trigger') {
    known(input, [...COMMON_KEYS, 'schedule', 'initialLoad'], '', rep);
    const c: TriggerCfg = { strategy: 'trigger', ...base, schedule: intList(input, 'schedule', 0, MAX_INSTANT_MS, '', rep), initialLoad: bool(input, 'initialLoad', true, '', rep) };
    cfg = c;
  } else {
    known(input, [...COMMON_KEYS, 'connector', 'queue', 'consumer', 'schemaChanges', 'retention', 'disconnect'], '', rep);
    cfg = logCdc(input, base, rep);
  }
  const status = rep.rejected ? 'rejected' : rep.reasons.length > 0 ? 'normalized' : 'ok';
  return { status, config: status === 'rejected' ? null : cfg, reasons: rep.reasons };
}

function logCdc(input: Obj, base: CommonCfg, rep: Report): LogCdcCfg {
  const co = sub(input, 'connector', '', rep);
  known(co, ['emitMode', 'beforeImage', 'latencyMs', 'snapshot', 'restart', 'onRecoveryRequired', 'resnapshotAt'], 'connector.', rep);
  const sn = sub(co, 'snapshot', 'connector.', rep);
  known(sn, ['mode', 'startAt', 'rowIntervalMs', 'interruptAfterRows', 'onInterrupt', 'restartDelayMs'], 'connector.snapshot.', rep);
  const rs = sub(co, 'restart', 'connector.', rep);
  let restart: LogCdcCfg['connector']['restart'] = null;
  if (rs) {
    const at = numOrNull(rs, 'at', 0, MAX_INSTANT_MS, 'connector.restart.', rep);
    if (at === null) rep.norm('connector.restart.at requerido; se ignora el reinicio');
    else restart = { at, rewindTransactions: num(rs, 'rewindTransactions', 1, 0, MAX_POSITION, 'connector.restart.', rep) };
  }
  const qu = sub(input, 'queue', '', rep);
  known(qu, ['latencyMs', 'duplicateOffsets', 'reorderOffsets', 'random'], 'queue.', rep);
  const ra = sub(qu, 'random', 'queue.', rep);
  let random: LogCdcCfg['queue']['random'] = null;
  if (ra) {
    known(ra, ['seed', 'duplicatePct', 'reorderPct'], 'queue.random.', rep);
    random = {
      seed: num(ra, 'seed', 1, 0, MAX_SEED, 'queue.random.', rep),
      duplicatePct: num(ra, 'duplicatePct', 0, 0, 100, 'queue.random.', rep),
      reorderPct: num(ra, 'reorderPct', 0, 0, 100, 'queue.random.', rep),
    };
  }
  const cs = sub(input, 'consumer', '', rep);
  known(cs, ['applyPolicy', 'dedupPolicy', 'txBoundary', 'checkpointPolicy', 'capacity', 'cycleMs', 'schema', 'knownSchemaVersion', 'crash'], 'consumer.', rep);
  const cr = sub(cs, 'crash', 'consumer.', rep);
  let crash: LogCdcCfg['consumer']['crash'] = null;
  if (cr) {
    known(cr, ['at', 'txId', 'eventIndex', 'restartAfterMs'], 'consumer.crash.', rep);
    crash = {
      at: en(cr, 'at', CRASH_POINTS, 'before-target-commit', 'consumer.crash.', rep),
      txId: typeof cr.txId === 'string' && cr.txId.length > 0 ? cr.txId : null,
      eventIndex: num(cr, 'eventIndex', 1, 1, 1000, 'consumer.crash.', rep),
      restartAfterMs: num(cr, 'restartAfterMs', 2000, 1, MAX_DURATION_MS, 'consumer.crash.', rep),
    };
  }
  const connector: LogCdcCfg['connector'] = {
    emitMode: en(co, 'emitMode', ['commit-only', 'as-read'] as const, 'commit-only', 'connector.', rep),
    beforeImage: en(co, 'beforeImage', ['full', 'key-only'] as const, 'full', 'connector.', rep),
    latencyMs: num(co, 'latencyMs', 100, 1, MAX_DURATION_MS, 'connector.', rep),
    snapshot: {
      mode: en(sn, 'mode', ['none', 'consistent-cut', 'fuzzy-from-start', 'fuzzy-from-end'] as const, 'consistent-cut', 'connector.snapshot.', rep),
      startAt: num(sn, 'startAt', 0, 0, MAX_INSTANT_MS, 'connector.snapshot.', rep),
      rowIntervalMs: num(sn, 'rowIntervalMs', 1, 1, MAX_DURATION_MS, 'connector.snapshot.', rep),
      interruptAfterRows: numOrNull(sn, 'interruptAfterRows', 1, MAX_COUNT, 'connector.snapshot.', rep),
      onInterrupt: en(sn, 'onInterrupt', ['restart', 'resume-without-cut'] as const, 'restart', 'connector.snapshot.', rep),
      restartDelayMs: num(sn, 'restartDelayMs', 5000, 1, MAX_DURATION_MS, 'connector.snapshot.', rep),
    },
    restart,
    onRecoveryRequired: en(co, 'onRecoveryRequired', ['stop', 'resnapshot'] as const, 'stop', 'connector.', rep),
    resnapshotAt: numOrNull(co, 'resnapshotAt', 0, MAX_INSTANT_MS, 'connector.', rep),
  };
  const queue: LogCdcCfg['queue'] = {
    latencyMs: num(qu, 'latencyMs', 10, 1, MAX_DURATION_MS, 'queue.', rep),
    duplicateOffsets: intList(qu, 'duplicateOffsets', 1, MAX_POSITION, 'queue.', rep) ?? [],
    reorderOffsets: intList(qu, 'reorderOffsets', 1, MAX_POSITION, 'queue.', rep) ?? [],
    random,
  };
  const consumer: LogCdcCfg['consumer'] = {
    applyPolicy: en(cs, 'applyPolicy', ['versioned-upsert', 'blind-upsert', 'append'] as const, 'versioned-upsert', 'consumer.', rep),
    dedupPolicy: en(cs, 'dedupPolicy', ['none', 'event-id', 'position'] as const, 'none', 'consumer.', rep),
    txBoundary: en(cs, 'txBoundary', ['atomic', 'per-event'] as const, connector.emitMode === 'as-read' ? 'per-event' : 'atomic', 'consumer.', rep),
    checkpointPolicy: en(cs, 'checkpointPolicy', ['after-commit', 'same-transaction', 'before-commit'] as const, 'after-commit', 'consumer.', rep),
    capacity: num(cs, 'capacity', 1000, 1, 1_000_000, 'consumer.', rep),
    cycleMs: num(cs, 'cycleMs', 100, 1, MAX_DURATION_MS, 'consumer.', rep),
    schema: en(cs, 'schema', ['tolerant', 'strict', 'naive-name', 'naive-positional'] as const, 'tolerant', 'consumer.', rep),
    knownSchemaVersion: num(cs, 'knownSchemaVersion', 1, 1, MAX_SCHEMA_VERSION, 'consumer.', rep),
    crash,
  };
  const changes: LogCdcCfg['schemaChanges'] = [];
  if (hasOwn(input, 'schemaChanges') && input.schemaChanges !== undefined) {
    const v = input.schemaChanges;
    if (!Array.isArray(v) || v.length > 20) rep.norm('schemaChanges debe ser una lista (máx. 20); se ignora');
    else {
      for (const item of v) {
        if (isRecord(item) && checkBoundedInt(item.atLsn, 1, MAX_POSITION).ok && typeof item.kind === 'string' && (SCHEMA_KINDS as readonly string[]).includes(item.kind)) {
          changes.push({ atLsn: item.atLsn as number, kind: item.kind as SchemaKind });
        } else rep.norm('cambio de esquema inválido (atLsn ≥ 1 y kind conocido); se ignora');
      }
      changes.sort((a, b) => a.atLsn - b.atLsn);
    }
  }
  const re = sub(input, 'retention', '', rep);
  known(re, ['keepLast', 'keepMs'], 'retention.', rep);
  const retention = { keepLast: numOrNull(re, 'keepLast', 1, MAX_RETAINED_RECORDS, 'retention.', rep), keepMs: numOrNull(re, 'keepMs', 1, MAX_INSTANT_MS, 'retention.', rep) };
  // R2-07: una ventana más corta que lo mínimo que el conector necesita para leer produciría recovery-required sin desconexión.
  if (retention.keepMs !== null && retention.keepMs < connector.latencyMs) {
    rep.norm(`retention.keepMs=${retention.keepMs} es menor que la latencia del conector (${connector.latencyMs} ms): el conector nunca llegaría a leer lo retenido; se usa ${connector.latencyMs}`);
    retention.keepMs = connector.latencyMs;
  }
  if (retention.keepLast !== null && retention.keepLast < 2) {
    rep.norm(`retention.keepLast=${retention.keepLast} es menor que 2: BEGIN y la primera sentencia de una transacción comparten instante, así que el conector no podría leer ni el BEGIN; se usa 2`);
    retention.keepLast = 2;
  }
  const di = sub(input, 'disconnect', '', rep);
  let disconnect: LogCdcCfg['disconnect'] = null;
  if (di) {
    const from = numOrNull(di, 'from', 0, MAX_INSTANT_MS, 'disconnect.', rep);
    const to = numOrNull(di, 'to', 0, MAX_INSTANT_MS, 'disconnect.', rep);
    if (from === null || to === null) rep.rej('disconnect requiere from y to enteros ≥ 0');
    else if (to <= from) rep.rej('disconnect.to debe ser mayor que disconnect.from');
    else disconnect = { from, to };
  }
  const cfg: LogCdcCfg = { strategy: 'log-cdc', ...base, connector, queue, consumer, schemaChanges: changes, retention, disconnect };
  // Matriz A7
  if (cfg.consumer.txBoundary === 'atomic' && cfg.connector.emitMode === 'as-read') {
    rep.rej('txBoundary=atomic con emitMode=as-read: sin tamaño de transacción no se puede aplicar atómicamente');
  }
  if (cfg.connector.snapshot.mode === 'none' && cfg.connector.snapshot.interruptAfterRows !== null) {
    rep.norm('sin snapshot no hay interrupción posible; se ignora interruptAfterRows');
    cfg.connector.snapshot.interruptAfterRows = null;
  }
  return cfg;
}

/** Valida y normaliza sin lanzar nunca: un objeto con getters que fallan, ciclos u otras trampas se rechaza con motivo. */
export function validateConfig(input: unknown): ConfigValidation {
  try {
    return validateConfigUnsafe(input);
  } catch {
    return { status: 'rejected', config: null, reasons: ['rechazado: la configuración no se pudo leer de forma segura (propiedad que lanza o estructura no admisible)'] };
  }
}
