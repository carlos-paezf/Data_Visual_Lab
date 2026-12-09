/**
 * Costos ILUSTRATIVOS (D.11, Apéndice A9, A13). Unidad: milésimas de unidad de costo ilustrativa (milli-uc), enteros.
 * No hay precios de proveedor ni de producto: cada parámetro lleva unidad, valor, alcance, supuesto y fórmula.
 *
 * UNA SOLA fórmula para los tres perfiles (no se manipula por perfil):
 *
 *   costo(perfil, carga) = Σ_i precio_i[perfil] × cantidad_i
 *
 * donde las cantidades salen del MOTOR (contadores de ejecución de la consulta representativa S2 en ese perfil y
 * formato: archivos abiertos, bytes simulados, operaciones de metadatos) escalados por la carga, y las unidades de
 * cómputo salen de la simulación de cola (`compute.ts`) para cumplir el objetivo de latencia. Los precios difieren por
 * perfil solo donde el supuesto declarado lo justifica (p. ej. almacenamiento gestionado vs. objetos). El ganador de
 * cada carga EMERGE de esta fórmula; las pruebas comprueban que cambiar un supuesto cambia al menos un ganador.
 */
import { checkedMul, checkedSum } from '../../../shared/numeric';
import type { FileFormat, ObjectStore, ProfileId, SnapshotLookup, TableReader, TableSnapshot } from './contract';
import { PROFILES } from './contract';
import { COMPUTE_UNIT_STEPS, burstWorstResponse } from './compute';
import type { ComputeConfig, ComputeUnits } from './compute';
import { runQuery } from './query/executor';
import type { ExecContext } from './query/executor';
import { PROFILE_CAPABILITIES } from './query/profiles';
import { S2_PARTITION_SPEC, S2_QUERY, S2_SCHEMA, S2_TABLE, s2Files, s2Manifest } from './scenario';
import type { S2StatsVariant } from './scenario';
import { createFileIO } from './storage/formats';
import { storeFrom } from './storage/objectStore';
import { OPTIMIZATIONS_ALL, OPTIMIZATIONS_NONE } from './types';
import { deepFreeze } from './util';

/* ───────────── Parámetros ───────────── */

export type CostParamId = 'storage' | 'read' | 'write' | 'transfer' | 'filesOpened' | 'compute' | 'metadata' | 'queryFixed' | 'retention' | 'compaction';

export interface CostParam {
  readonly id: CostParamId;
  readonly label: string;
  /** Unidad del precio: milli-uc por unidad de cantidad. */
  readonly unit: string;
  readonly scope: string;
  readonly assumption: string;
  readonly formula: string;
  readonly values: Readonly<Record<ProfileId, number>>;
}

const P = (w: number, l: number, lh: number): Record<ProfileId, number> => ({ warehouse: w, lake: l, lakehouse: lh });

export const COST_PARAMS: readonly CostParam[] = deepFreeze([
  { id: 'storage', label: 'Almacenado', unit: 'milli-uc por kB simulado por mes', scope: 'datos vigentes del perfil', assumption: 'el almacenamiento gestionado del Warehouse es más caro por kB que los objetos del Lake y del Lakehouse', formula: 'almacenado = kB almacenados × precio', values: P(6, 1, 1) },
  { id: 'read', label: 'Leído', unit: 'milli-uc por kB simulado leído', scope: 'bytes simulados que reporta el motor al ejecutar la consulta representativa', assumption: 'leer segmentos gestionados es algo más barato por kB que leer objetos remotos', formula: 'leído = consultas × bytes simulados por consulta × factor de la carga ÷ 1000 × precio', values: P(2, 3, 3) },
  { id: 'write', label: 'Escrito', unit: 'milli-uc por kB simulado escrito', scope: 'cargas, actualizaciones y reescrituras', assumption: 'escribir en el Warehouse es más caro (validación, ordenamiento y metadatos del motor)', formula: 'escrito = kB escritos × precio', values: P(5, 1, 2) },
  { id: 'transfer', label: 'Transferencia', unit: 'milli-uc por kB simulado movido entre sistemas', scope: 'solo flujos entre componentes asignados a perfiles distintos (arquitectura híbrida)', assumption: 'salir del sistema de origen se cobra; mover dentro de un mismo sistema no', formula: 'transferencia = kB movidos entre perfiles × precio del perfil de origen', values: P(4, 3, 3) },
  { id: 'filesOpened', label: 'Archivos abiertos', unit: 'milli-uc por archivo o segmento abierto', scope: 'archivos que el motor abre (incluye pies de Parquet)', assumption: 'cada apertura sobre un almacén de objetos es una operación facturable; el motor integrado la amortiza', formula: 'archivos = consultas × archivos abiertos por consulta × factor de la carga × precio', values: P(0, 1, 1) },
  { id: 'compute', label: 'Cómputo', unit: 'milli-uc por unidad de cómputo por hora activa', scope: 'unidades 1/2/4 elegidas para cumplir el objetivo de latencia (cola simulada)', assumption: 'la unidad del Warehouse integrado es más cara que la de un motor independiente', formula: 'cómputo = unidades × horas activas × precio', values: P(40, 22, 22) },
  { id: 'metadata', label: 'Metadatos', unit: 'milli-uc por operación de metadatos', scope: 'lecturas del manifiesto, del catálogo de segmentos o del listado de la carpeta', assumption: 'consultar metadatos de tabla cuesta; el Warehouse los lleva en su catálogo integrado', formula: 'metadatos = consultas × operaciones de metadatos por consulta × precio', values: P(0, 1, 1) },
  { id: 'queryFixed', label: 'Costo fijo por consulta', unit: 'milli-uc por consulta', scope: 'cada consulta, sin importar cuánto lea', assumption: 'planificar y coordinar una consulta tiene un costo fijo; el motor integrado lo tiene menor', formula: 'fijo = consultas × precio', values: P(1, 3, 3) },
  { id: 'retention', label: 'Retención', unit: 'milli-uc por kB simulado retenido por mes', scope: 'versiones históricas conservadas (solo perfiles con historial)', assumption: 'conservar versiones antiguas duplica almacenamiento de los cambios; el Lake sin formato de tabla no tiene historial', formula: 'retención = kB cambiados por versión × (versiones retenidas − 1) × precio', values: P(6, 0, 1) },
  { id: 'compaction', label: 'Compactación', unit: 'milli-uc por kB simulado reescrito', scope: 'reescritura de archivos pequeños en archivos de tamaño objetivo', assumption: 'el motor integrado compacta de forma automática y la factura por kB es menor', formula: 'compactación = compactaciones × kB almacenados × precio', values: P(1, 2, 2) },
] satisfies CostParam[]);

export const COST_PARAM_IDS: readonly CostParamId[] = COST_PARAMS.map((p) => p.id);

/** Configuración de cómputo por perfil (supuestos de velocidad de cada motor; se declaran como parámetros). */
export const PROFILE_COMPUTE: Readonly<Record<ProfileId, Omit<ComputeConfig, 'units' | 'queueLimit'>>> = deepFreeze({
  warehouse: { slotsPerUnit: 10, fixedMs: 12, openMs: 2, bandwidthBytesPerMs: 24 },
  lakehouse: { slotsPerUnit: 5, fixedMs: 30, openMs: 6, bandwidthBytesPerMs: 12 },
  lake: { slotsPerUnit: 4, fixedMs: 40, openMs: 9, bandwidthBytesPerMs: 8 },
});

export interface CostModel {
  readonly prices: Readonly<Record<CostParamId, Readonly<Record<ProfileId, number>>>>;
  readonly compute: Readonly<Record<ProfileId, Omit<ComputeConfig, 'units' | 'queueLimit'>>>;
}

export const DEFAULT_COST_MODEL: CostModel = deepFreeze({
  prices: Object.fromEntries(COST_PARAMS.map((p) => [p.id, { ...p.values }])) as Record<CostParamId, Record<ProfileId, number>>,
  compute: { ...PROFILE_COMPUTE },
});

/** Copia del modelo con un precio cambiado (un «supuesto» alterado). `profile` null = los tres perfiles. */
export function withPrice(model: CostModel, id: CostParamId, profile: ProfileId | null, value: number): CostModel {
  // R4-07: un precio es un entero seguro ≥ 0 (milli-uc); NaN, Infinity, negativos o fraccionarios se rechazan con motivo.
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`precio no válido (${String(value)}): debe ser un entero seguro ≥ 0`);
  const next: Record<string, Record<ProfileId, number>> = {};
  for (const k of COST_PARAM_IDS) next[k] = { ...model.prices[k] };
  const row = next[id];
  if (row) for (const p of PROFILES) if (profile === null || p === profile) row[p] = value;
  return deepFreeze({ prices: next as Record<CostParamId, Record<ProfileId, number>>, compute: model.compute });
}

/** Copia del modelo con otro supuesto de velocidad del motor de un perfil. */
export function withCompute(model: CostModel, profile: ProfileId, patch: Partial<Omit<ComputeConfig, 'units' | 'queueLimit'>>): CostModel {
  return deepFreeze({ prices: model.prices, compute: { ...model.compute, [profile]: { ...model.compute[profile], ...patch } } });
}

/* ───────────── Demanda por consulta (medida en el motor) ───────────── */

export type QueryClass = 'selective' | 'scan';
export interface ProfileDemand {
  readonly filesOpened: number;
  readonly bytesSimulated: number;
  readonly metadataOps: number;
}

const memo = new Map<string, ProfileDemand>();

/** Contexto de ejecución de S2 en el perfil (instantánea fabricada con el manifiesto del escenario; sin B2). */
export function s2Context(profile: ProfileId, variant: S2StatsVariant = 'complete'): { readonly ctx: ExecContext; readonly format: FileFormat; readonly store: ObjectStore } {
  const io = createFileIO();
  const format: FileFormat = profile === 'warehouse' ? 'segment' : 'parquet';
  const base = `${profile === 'warehouse' ? 'wh' : profile === 'lake' ? 'lake' : 'lh'}/${S2_TABLE}`;
  const files = s2Files(io, { format, variant, base });
  const store: ObjectStore = storeFrom(files);
  if (profile === 'lake') {
    return { format, store, ctx: { profile, store, lake: { kind: 'listing', location: `${base}/`, schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC } } };
  }
  const snap: TableSnapshot = {
    tableId: S2_TABLE, versionId: 1, parentId: null, committedAt: 1, operation: 'create', schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC,
    files: s2Manifest(files, variant), deleteFiles: [], summary: {},
  };
  const reader: TableReader = {
    snapshotOf: (id, v): SnapshotLookup => (id === S2_TABLE && (v === 'current' || v === 1) ? { status: 'ok', snapshot: snap } : { status: 'unavailable', reason: 'unknown-version' }),
    currentVersion: () => 1,
    retainedVersions: () => [1],
  };
  return { format, store, ctx: { profile, store, reader } };
}

/**
 * Contadores REALES de una consulta S2 en el perfil: `selective` = Q-S2 con todas las optimizaciones; `scan` = la misma
 * sin optimizaciones (lectura completa, p. ej. entrenamiento de un modelo). Se ejecuta una vez y se reutiliza.
 */
export function profileDemand(profile: ProfileId, klass: QueryClass): ProfileDemand {
  const key = `${profile}/${klass}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const { ctx, format } = s2Context(profile);
  const r = runQuery(S2_QUERY, ctx, { optimizations: klass === 'selective' ? OPTIMIZATIONS_ALL : OPTIMIZATIONS_NONE, formatHint: format });
  let d: ProfileDemand;
  if (r.status !== 'ok') {
    // No debería ocurrir (S2 es válido); se marca con valores imposibles de pasar desapercibidos.
    d = { filesOpened: Number.NaN, bytesSimulated: Number.NaN, metadataOps: Number.NaN };
  } else {
    const meta = r.trace.operators.find((o) => o.kind === 'ResolveMetadata')?.counters['metadataObjects'] ?? 0;
    d = { filesOpened: r.trace.totals.filesOpened, bytesSimulated: r.trace.totals.bytesSimulated, metadataOps: Math.max(1, meta) };
  }
  const frozen = deepFreeze(d);
  memo.set(key, frozen);
  return frozen;
}

/* ───────────── Cargas y cantidades ───────────── */

export interface ProfileCapability {
  readonly updates: boolean;
  readonly timeTravel: boolean;
  readonly multiEngine: boolean;
  readonly unstructured: boolean;
}

/** Capacidades derivadas de los perfiles de B1 (D.4). Los objetos opacos (documentos, imágenes) solo viven en el Lake. */
export function capabilityOf(profile: ProfileId): ProfileCapability {
  const c = PROFILE_CAPABILITIES[profile];
  return { updates: c.transactions !== 'none', timeTravel: c.history, multiEngine: c.independentEngine, unstructured: profile === 'lake' };
}

export interface WorkloadComponent {
  readonly id: string;
  readonly label: string;
  /** kB simulados almacenados. */
  readonly storedKB: number;
  /** kB simulados escritos en el período (cargas y cambios). */
  readonly writtenKB: number;
  readonly queries: number;
  readonly queryClass: QueryClass;
  /** Cuántas veces el tamaño de S2 recorre cada consulta (supuesto de escala lineal declarado). */
  readonly queryScale: number;
  /** Clientes que consultan a la vez en el pico (ráfaga). */
  readonly peakClients: number;
  /** Objetivo de latencia del peor cliente de la ráfaga (ms simulados); `null` = sin objetivo. */
  readonly sloMs: number | null;
  readonly activeHours: number;
  readonly retainedVersions: number;
  readonly compactions: number;
  readonly needsUnstructured: boolean;
  readonly needsUpdates: boolean;
  readonly needsTimeTravel: boolean;
  readonly needsMultiEngine: boolean;
}

export interface WorkloadFlow {
  readonly from: string;
  readonly to: string;
  readonly kb: number;
}

export interface Workload {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly components: readonly WorkloadComponent[];
  readonly flows: readonly WorkloadFlow[];
  /** Presupuesto máximo del período en milli-uc; `null` = sin tope. */
  readonly budgetMilli: number | null;
  /** Ganador esperado según A13 (se comprueba contra lo que emerge; no se usa para decidir). */
  readonly expected: ProfileId | 'hybrid' | 'none';
}

export type CostLine = { readonly id: CostParamId; readonly quantity: number; readonly priceMilli: number; readonly milli: number };

export interface ComponentCost {
  readonly componentId: string;
  readonly profile: ProfileId;
  readonly feasible: boolean;
  /** Motivos de infactibilidad (vacío si es factible). */
  readonly blockers: readonly string[];
  readonly units: ComputeUnits | null;
  readonly worstResponseMs: number | null;
  readonly lines: readonly CostLine[];
  /** `null` + motivo si algún producto o suma desborda; nunca 0 por desborde. */
  readonly totalMilli: number | null;
  readonly totalReason: string | null;
}

/**
 * `ceil(a·b·c / 1000)` con aritmética ENTERA (R1-08): sin coma flotante, 100 consultas × 70 B dan 7 KB y no 8 por el error de
 * representación de 0,07. Si algún factor no es un entero seguro se usa el cálculo decimal (nunca ocurre con las cargas normativas).
 */
export function ceilDiv1000(a: number, b: number, c: number): number {
  if (![a, b, c].every((x) => Number.isSafeInteger(x) && x >= 0)) return Math.ceil((a * b * c) / 1000);
  const n = BigInt(a) * BigInt(b) * BigInt(c);
  const q = (n + 999n) / 1000n;
  return q > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(q);
}

/** Cantidades de un componente en un perfil: la parte común de la fórmula única. */
export function quantitiesOf(c: WorkloadComponent, profile: ProfileId): Record<CostParamId, number> {
  const d = profileDemand(profile, c.queryClass);
  const cap = capabilityOf(profile);
  return {
    storage: c.storedKB,
    read: ceilDiv1000(c.queries, d.bytesSimulated, c.queryScale),
    write: c.writtenKB,
    transfer: 0,
    filesOpened: c.queries * d.filesOpened * c.queryScale,
    compute: 0, // se completa con las unidades elegidas
    metadata: c.queries * d.metadataOps,
    queryFixed: c.queries,
    retention: cap.timeTravel ? c.writtenKB * Math.max(0, c.retainedVersions - 1) : 0,
    compaction: c.compactions * c.storedKB,
  };
}

function demandOf(c: WorkloadComponent, profile: ProfileId): { filesOpened: number; bytesSimulated: number } {
  const d = profileDemand(profile, c.queryClass);
  return { filesOpened: d.filesOpened * c.queryScale, bytesSimulated: d.bytesSimulated * c.queryScale };
}

/** Evalúa un componente en un perfil con la fórmula única. */
export function evaluateComponent(c: WorkloadComponent, profile: ProfileId, model: CostModel = DEFAULT_COST_MODEL): ComponentCost {
  const cap = capabilityOf(profile);
  const blockers: string[] = [];
  if (c.needsUnstructured && !cap.unstructured) blockers.push('no almacena documentos ni imágenes (objetos opacos)');
  if (c.needsUpdates && !cap.updates) blockers.push('sin transacciones de tabla: no garantiza actualizaciones atómicas');
  if (c.needsTimeTravel && !cap.timeTravel) blockers.push('sin historial de versiones: no hay time travel');
  if (c.needsMultiEngine && !cap.multiEngine) blockers.push('motor integrado: no admite varios motores sobre el mismo almacenamiento');

  // Unidades de cómputo: la menor de 1/2/4 que cumple el objetivo de latencia en la ráfaga del pico.
  const demand = demandOf(c, profile);
  let units: ComputeUnits | null = null;
  let worst: number | null = null;
  let lastReason: string | null = null;
  for (const u of COMPUTE_UNIT_STEPS) {
    const cfg: ComputeConfig = { ...model.compute[profile], units: u, queueLimit: null };
    const b = burstWorstResponse(c.peakClients, demand, cfg);
    worst = b.ms;
    lastReason = b.reason;
    if (b.ms !== null && (c.sloMs === null || b.ms <= c.sloMs)) {
      units = u;
      break;
    }
  }
  if (units === null) {
    blockers.push(`latencia: con 4 unidades el peor cliente de ${c.peakClients} simultáneos espera ${worst === null ? 'un tiempo no disponible' : `${worst} ms`} simulados y el objetivo es ${String(c.sloMs)} ms${lastReason ? ` (${lastReason})` : ''}`);
  }
  const q = quantitiesOf(c, profile);
  q.compute = (units ?? 4) * c.activeHours;
  const lines: CostLine[] = [];
  const milli: number[] = [];
  let reason: string | null = null;
  for (const id of COST_PARAM_IDS) {
    const price = model.prices[id][profile];
    const m = checkedMul(q[id], price);
    if (!m.ok) {
      reason = `${id}: ${m.reason}`;
      break;
    }
    lines.push({ id, quantity: q[id], priceMilli: price, milli: m.value });
    milli.push(m.value);
  }
  let total: number | null = null;
  if (reason === null) {
    const s = checkedSum(milli);
    if (s.ok) total = s.value;
    else reason = s.reason;
  }
  return deepFreeze({ componentId: c.id, profile, feasible: blockers.length === 0 && total !== null, blockers, units, worstResponseMs: worst, lines, totalMilli: total, totalReason: reason });
}

export interface OptionCost {
  readonly option: ProfileId | 'hybrid';
  /** Asignación componente → perfil. */
  readonly assignment: Readonly<Record<string, ProfileId>>;
  readonly feasible: boolean;
  readonly blockers: readonly string[];
  readonly components: readonly ComponentCost[];
  readonly transferMilli: number | null;
  readonly totalMilli: number | null;
  readonly totalReason: string | null;
  readonly overBudget: boolean;
}

function transferOf(w: Workload, assignment: Readonly<Record<string, ProfileId>>, model: CostModel): { milli: number | null; reason: string | null } {
  const parts: number[] = [];
  for (const f of w.flows) {
    const a = assignment[f.from];
    const b = assignment[f.to];
    if (a === undefined || b === undefined || a === b) continue;
    const m = checkedMul(f.kb, model.prices.transfer[a]);
    if (!m.ok) return { milli: null, reason: m.reason };
    parts.push(m.value);
  }
  const s = checkedSum(parts);
  return s.ok ? { milli: s.value, reason: null } : { milli: null, reason: s.reason };
}

function assemble(w: Workload, option: OptionCost['option'], assignment: Record<string, ProfileId>, comps: readonly ComponentCost[], model: CostModel): OptionCost {
  const blockers = comps.flatMap((c) => c.blockers.map((b) => `${c.componentId} en ${c.profile}: ${b}`));
  const tr = transferOf(w, assignment, model);
  const totals = comps.map((c) => c.totalMilli);
  let total: number | null = null;
  let reason: string | null = tr.reason;
  if (reason === null && totals.every((t): t is number => t !== null) && tr.milli !== null) {
    const s = checkedSum([...totals, tr.milli]);
    if (s.ok) total = s.value;
    else reason = s.reason;
  } else if (reason === null) reason = comps.find((c) => c.totalReason !== null)?.totalReason ?? 'costo no disponible';
  const overBudget = w.budgetMilli !== null && total !== null && total > w.budgetMilli;
  if (overBudget) blockers.push(`presupuesto: ${total} milli-uc superan el tope de ${String(w.budgetMilli)}`);
  return deepFreeze({
    option, assignment, feasible: blockers.length === 0 && total !== null, blockers, components: comps, transferMilli: tr.milli, totalMilli: total, totalReason: reason, overBudget,
  });
}

export interface WorkloadEvaluation {
  readonly workloadId: string;
  readonly options: readonly OptionCost[];
  readonly winner: ProfileId | 'hybrid' | 'none';
  readonly reason: string;
}

const ORDER: readonly OptionCost['option'][] = ['warehouse', 'lakehouse', 'lake', 'hybrid'];

/**
 * Evalúa los tres perfiles (toda la carga en cada uno) y la combinación híbrida (cada componente en su perfil factible
 * más barato; solo si usa ≥ 2 perfiles) con la MISMA fórmula. El ganador es la opción factible de menor costo; si ninguna
 * cumple las restricciones, `none`.
 */
export function evaluateWorkload(w: Workload, model: CostModel = DEFAULT_COST_MODEL): WorkloadEvaluation {
  const options: OptionCost[] = [];
  const cache = new Map<string, ComponentCost>();
  const comp = (c: WorkloadComponent, p: ProfileId): ComponentCost => {
    const k = `${c.id}/${p}`;
    let v = cache.get(k);
    if (!v) {
      v = evaluateComponent(c, p, model);
      cache.set(k, v);
    }
    return v;
  };
  for (const p of PROFILES) {
    const assignment = Object.fromEntries(w.components.map((c) => [c.id, p])) as Record<string, ProfileId>;
    options.push(assemble(w, p, assignment, w.components.map((c) => comp(c, p)), model));
  }
  // Híbrida: mejor perfil factible por componente.
  const hybridAssignment: Record<string, ProfileId> = {};
  let hybridOk = true;
  for (const c of w.components) {
    let best: ProfileId | null = null;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const p of PROFILES) {
      const cc = comp(c, p);
      if (cc.feasible && cc.totalMilli !== null && cc.totalMilli < bestCost) {
        best = p;
        bestCost = cc.totalMilli;
      }
    }
    if (best === null) {
      hybridOk = false;
      break;
    }
    hybridAssignment[c.id] = best;
  }
  if (hybridOk && new Set(Object.values(hybridAssignment)).size >= 2) {
    options.push(assemble(w, 'hybrid', hybridAssignment, w.components.map((c) => comp(c, hybridAssignment[c.id] as ProfileId)), model));
  }
  const feasible = options.filter((o) => o.feasible && o.totalMilli !== null);
  if (feasible.length === 0) {
    return deepFreeze({ workloadId: w.id, options, winner: 'none', reason: 'ninguna opción cumple las restricciones: ' + options.map((o) => `${o.option} (${o.blockers[0] ?? o.totalReason ?? 'sin motivo'})`).join('; ') });
  }
  feasible.sort((a, b) => (a.totalMilli as number) - (b.totalMilli as number) || ORDER.indexOf(a.option) - ORDER.indexOf(b.option));
  const win = feasible[0] as OptionCost;
  return deepFreeze({ workloadId: w.id, options, winner: win.option, reason: `menor costo entre ${feasible.length} opción(es) factible(s): ${win.totalMilli} milli-uc` });
}

/** Costo de una cantidad medida (laboratorio) con la misma fórmula: `null` + motivo si desborda. */
export function costOfQuantities(profile: ProfileId, q: Readonly<Record<CostParamId, number>>, model: CostModel = DEFAULT_COST_MODEL): { readonly lines: readonly CostLine[]; readonly totalMilli: number | null; readonly reason: string | null } {
  const lines: CostLine[] = [];
  for (const id of COST_PARAM_IDS) {
    const m = checkedMul(q[id], model.prices[id][profile]);
    if (!m.ok) return { lines, totalMilli: null, reason: `${id}: ${m.reason}` };
    lines.push({ id, quantity: q[id], priceMilli: model.prices[id][profile], milli: m.value });
  }
  const s = checkedSum(lines.map((l) => l.milli));
  return s.ok ? { lines, totalMilli: s.value, reason: null } : { lines, totalMilli: null, reason: s.reason };
}

/** Texto de la fórmula única (para la UI y las pruebas). */
export const COST_FORMULA = 'costo(perfil) = Σ precio_i[perfil] × cantidad_i, con i ∈ {almacenado, leído, escrito, transferencia, archivos abiertos, cómputo, metadatos, costo fijo por consulta, retención, compactación}';

export const formatMilli = (m: number | null): string => (m === null ? 'no disponible' : `${(m / 1000).toLocaleString('es-CO', { minimumFractionDigits: 0, maximumFractionDigits: 3 })} uc`);
