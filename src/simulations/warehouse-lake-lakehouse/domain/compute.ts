/**
 * Cómputo simulado (D.11): unidades de cómputo, cola FIFO de consultas, concurrencia máxima y escalado manual 1/2/4.
 *
 *   latencia simulada = costo fijo + archivos abiertos × costo de apertura + ⌈bytes simulados / ancho de banda por unidad⌉
 *
 * Todo es entero y determinista (tiempo en milisegundos SIMULADOS, no medidos). Supuestos declarados:
 *  - cada consulta en ejecución usa el ancho de banda de UNA unidad; escalar añade plazas de ejecución (concurrencia),
 *    no acelera una consulta individual;
 *  - plazas = `slotsPerUnit` × unidades; la cola es FIFO y puede tener un límite (sobrecarga observable);
 *  - no se afirma escalabilidad ilimitada: solo 1, 2 o 4 unidades, y el rendimiento deja de crecer si no hay carga.
 * Varios motores pueden leer el mismo almacenamiento (Lake y Lakehouse): cada motor tiene su propia configuración.
 */
import { checkBoundedInt, checkedAdd, checkedMul } from '../../../shared/numeric';
import { deepFreeze } from './util';

export type ComputeUnits = 1 | 2 | 4;
export const COMPUTE_UNIT_STEPS: readonly ComputeUnits[] = [1, 2, 4];

export interface ComputeConfig {
  readonly units: ComputeUnits;
  /** Plazas de ejecución simultánea por unidad de cómputo. */
  readonly slotsPerUnit: number;
  /** Costo fijo por consulta (ms simulados). */
  readonly fixedMs: number;
  /** Costo de abrir un archivo (ms simulados). */
  readonly openMs: number;
  /** Ancho de banda de lectura por unidad (bytes simulados por ms simulado). */
  readonly bandwidthBytesPerMs: number;
  /** Consultas máximas esperando; `null` = cola ilimitada. Una consulta que llega con la cola llena se rechaza. */
  readonly queueLimit: number | null;
}

export const DEFAULT_COMPUTE: ComputeConfig = deepFreeze({
  units: 1,
  slotsPerUnit: 4,
  fixedMs: 20,
  openMs: 5,
  bandwidthBytesPerMs: 8,
  queueLimit: 32,
});

export type ComputeValidation = { readonly ok: true; readonly config: ComputeConfig } | { readonly ok: false; readonly reasons: readonly string[] };

/** Valida una configuración desconocida. Nunca lanza; devuelve motivos. */
export function validateComputeConfig(input: unknown): ComputeValidation {
  try {
    return validateComputeConfigInner(input);
  } catch (e) {
    // R4-05: un getter o Proxy hostil no debe escapar como excepción.
    return { ok: false, reasons: [`la configuración de cómputo no se pudo leer (${e instanceof Error ? e.message : 'entrada hostil'})`] };
  }
}

function validateComputeConfigInner(input: unknown): ComputeValidation {
  const reasons: string[] = [];
  if (input === null || typeof input !== 'object') return { ok: false, reasons: ['la configuración de cómputo no es un objeto'] };
  const o = input as Record<string, unknown>;
  if (o['units'] !== 1 && o['units'] !== 2 && o['units'] !== 4) reasons.push('units debe ser 1, 2 o 4 (escalado manual)');
  const num = (key: string, min: number, max: number): number => {
    const c = checkBoundedInt(o[key], min, max);
    if (!c.ok) {
      reasons.push(`${key} ${c.reason}`);
      return min;
    }
    return c.value;
  };
  const slotsPerUnit = num('slotsPerUnit', 1, 1000);
  const fixedMs = num('fixedMs', 0, 1_000_000);
  const openMs = num('openMs', 0, 1_000_000);
  const bandwidthBytesPerMs = num('bandwidthBytesPerMs', 1, 1_000_000_000);
  let queueLimit: number | null = null;
  if (o['queueLimit'] !== null) queueLimit = num('queueLimit', 0, 1_000_000);
  if (reasons.length > 0) return { ok: false, reasons };
  return { ok: true, config: deepFreeze({ units: o['units'] as ComputeUnits, slotsPerUnit, fixedMs, openMs, bandwidthBytesPerMs, queueLimit }) };
}

/** Escala manual: devuelve la configuración con otras unidades (o rechaza con motivo). */
export function scaleTo(config: ComputeConfig, units: number): { readonly ok: true; readonly config: ComputeConfig } | { readonly ok: false; readonly reason: string } {
  if (units !== 1 && units !== 2 && units !== 4) return { ok: false, reason: 'solo se admiten 1, 2 o 4 unidades de cómputo (no hay escalabilidad ilimitada)' };
  return { ok: true, config: { ...config, units } };
}

export const slotsOf = (c: ComputeConfig): number => c.slotsPerUnit * c.units;

/* ───────────── Latencia ───────────── */

export interface QueryDemand {
  readonly filesOpened: number;
  readonly bytesSimulated: number;
}

export type Latency = { readonly ok: true; readonly ms: number } | { readonly ok: false; readonly reason: string };

/** Latencia simulada entera con `ceil` en la división; aritmética comprobada (nunca 0 por desborde). */
export function simulatedLatencyMs(d: QueryDemand, c: ComputeConfig): Latency {
  const files = checkBoundedInt(d.filesOpened, 0, Number.MAX_SAFE_INTEGER);
  const bytes = checkBoundedInt(d.bytesSimulated, 0, Number.MAX_SAFE_INTEGER);
  if (!files.ok) return { ok: false, reason: `filesOpened ${files.reason}` };
  if (!bytes.ok) return { ok: false, reason: `bytesSimulated ${bytes.reason}` };
  const open = checkedMul(files.value, c.openMs);
  if (!open.ok) return { ok: false, reason: open.reason };
  const transfer = Math.ceil(bytes.value / c.bandwidthBytesPerMs);
  const a = checkedAdd(c.fixedMs, open.value);
  if (!a.ok) return { ok: false, reason: a.reason };
  const t = checkedAdd(a.value, transfer);
  if (!t.ok) return { ok: false, reason: t.reason };
  return { ok: true, ms: t.value };
}

/* ───────────── Cola FIFO ───────────── */

export interface QueryJob extends QueryDemand {
  readonly id: string;
  /** Instante de llegada (ms simulados). */
  readonly arrivalMs: number;
}

export interface JobOutcome {
  readonly id: string;
  readonly status: 'completed' | 'rejected';
  readonly arrivalMs: number;
  /** `null` si se rechazó (nunca 0). */
  readonly startMs: number | null;
  readonly finishMs: number | null;
  readonly waitMs: number | null;
  readonly serviceMs: number | null;
  readonly responseMs: number | null;
  /** Consultas esperando justo antes de entrar (observable). */
  readonly queueDepthOnArrival: number;
  readonly reason: string | null;
}

export interface QueueReport {
  readonly config: ComputeConfig;
  readonly slots: number;
  readonly outcomes: readonly JobOutcome[];
  readonly completed: number;
  readonly rejected: number;
  readonly maxQueueDepth: number;
  readonly maxWaitMs: number | null;
  readonly maxResponseMs: number | null;
  /** Instante en que termina la última consulta (`null` si ninguna se completó). */
  readonly makespanMs: number | null;
  readonly overloaded: boolean;
  readonly overloadReason: string | null;
}

/**
 * Simula la cola FIFO: las consultas se atienden por orden de llegada (empates: orden de la lista) en la primera
 * plaza libre. Una consulta que llega cuando ya hay `queueLimit` esperando se rechaza con motivo.
 */
export function simulateQueue(jobs: readonly QueryJob[], config: ComputeConfig): QueueReport {
  const slots = slotsOf(config);
  const free = new Array<number>(slots).fill(0);
  const ordered = jobs.map((j, i) => ({ j, i })).sort((a, b) => a.j.arrivalMs - b.j.arrivalMs || a.i - b.i);
  const outcomes: JobOutcome[] = [];
  const startsOfAccepted: number[] = [];
  let maxDepth = 0;
  for (const { j } of ordered) {
    // Consultas aceptadas que aún no han empezado al llegar esta.
    let lo = 0;
    let hi = startsOfAccepted.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if ((startsOfAccepted[mid] as number) <= j.arrivalMs) lo = mid + 1;
      else hi = mid;
    }
    const depth = startsOfAccepted.length - lo; // los inicios aceptados son no decrecientes (FIFO)
    maxDepth = Math.max(maxDepth, depth);
    const lat = simulatedLatencyMs(j, config);
    if (!lat.ok) {
      outcomes.push({ id: j.id, status: 'rejected', arrivalMs: j.arrivalMs, startMs: null, finishMs: null, waitMs: null, serviceMs: null, responseMs: null, queueDepthOnArrival: depth, reason: `demanda no válida: ${lat.reason}` });
      continue;
    }
    if (config.queueLimit !== null && depth >= config.queueLimit) {
      outcomes.push({ id: j.id, status: 'rejected', arrivalMs: j.arrivalMs, startMs: null, finishMs: null, waitMs: null, serviceMs: null, responseMs: null, queueDepthOnArrival: depth, reason: `sobrecarga: ya hay ${depth} consultas esperando (límite ${config.queueLimit})` });
      continue;
    }
    let slot = 0;
    for (let s = 1; s < slots; s++) if ((free[s] as number) < (free[slot] as number)) slot = s;
    const start = Math.max(j.arrivalMs, free[slot] as number);
    const finish = start + lat.ms;
    free[slot] = finish;
    startsOfAccepted.push(start);
    outcomes.push({ id: j.id, status: 'completed', arrivalMs: j.arrivalMs, startMs: start, finishMs: finish, waitMs: start - j.arrivalMs, serviceMs: lat.ms, responseMs: finish - j.arrivalMs, queueDepthOnArrival: depth, reason: null });
  }
  const done = outcomes.filter((o) => o.status === 'completed');
  const rejected = outcomes.length - done.length;
  const max = (xs: readonly (number | null)[]): number | null => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length === 0 ? null : Math.max(...v);
  };
  const overloaded = rejected > 0 || (config.queueLimit !== null && maxDepth >= config.queueLimit);
  return deepFreeze({
    config,
    slots,
    outcomes,
    completed: done.length,
    rejected,
    maxQueueDepth: maxDepth,
    maxWaitMs: max(done.map((o) => o.waitMs)),
    maxResponseMs: max(done.map((o) => o.responseMs)),
    makespanMs: max(done.map((o) => o.finishMs)),
    overloaded,
    overloadReason: overloaded
      ? rejected > 0
        ? `${rejected} consulta(s) rechazadas: la cola llegó a ${maxDepth} esperando con ${slots} plaza(s) (${config.units} unidad(es))`
        : `la cola llegó a ${maxDepth} esperando (límite ${String(config.queueLimit)}): sin margen`
      : null,
  });
}

/** Ráfaga de `clients` consultas idénticas llegando a la vez (peor caso de concurrencia). */
export function burst(clients: number, demand: QueryDemand, prefix = 'q'): readonly QueryJob[] {
  const n = checkBoundedInt(clients, 0, 100_000);
  const count = n.ok ? n.value : 0;
  return Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i + 1}`, arrivalMs: 0, filesOpened: demand.filesOpened, bytesSimulated: demand.bytesSimulated }));
}

/** Respuesta del peor cliente de una ráfaga con la configuración dada (`null` + motivo si alguna se rechaza o la demanda no es válida). */
export function burstWorstResponse(clients: number, demand: QueryDemand, config: ComputeConfig): { readonly ms: number | null; readonly reason: string | null; readonly report: QueueReport } {
  const report = simulateQueue(burst(clients, demand), config);
  if (report.rejected > 0) return { ms: null, reason: report.overloadReason ?? 'consultas rechazadas', report };
  return { ms: report.maxResponseMs, reason: report.maxResponseMs === null ? 'sin consultas' : null, report };
}
