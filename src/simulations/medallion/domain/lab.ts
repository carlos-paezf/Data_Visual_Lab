import { createRng, deriveSeed } from '../../../shared/random/rng';
import { deepFreeze } from './freeze';
import { cityRowsOf } from './gold';
import { emptyLake, salesRows } from './ingest';
import { labReference, refProfile, type RefConfig, type RefDelivery, type RefFacts, type RefOutcome, type RefProfile, type RefRun, type RefRunFacts } from './labReference';
import { runMetrics } from './metrics';
import { runPipeline } from './pipeline';
import { CONTRACTS_V1, CONTRACTS_V2 } from './contracts';
import { EVENTS_V1, EVENT_CAT_V2 } from './scenario';
import { goldAt, publishedOf, silverAt } from './versions';
import type { Delivery, GateId, GateOutcome, LakeState, Metric, PipelineRun, RunKind, RunOutcome, RunRequest, SourceId, SourceRecord } from './types';

/**
 * Laboratorio experimental (capítulo 16): generador paramétrico determinista, saneamiento de parámetros (solicitado → aceptado),
 * ejecución con el motor real (valor efectivo) y comparación con la referencia independiente (`labReference.ts`).
 *
 * Tres valores distintos por parámetro:
 *  - SOLICITADO: lo que pide quien experimenta (puede ser cualquier cosa).
 *  - ACEPTADO: lo que `labAccept` deja pasar tras validar, acotar y coordinar parámetros; cada ajuste lleva su motivo.
 *  - EFECTIVO: lo que realmente ocurrió (los conteos de lo generado y lo que el motor registró). Puede diferir del aceptado
 *    (p. ej. 0,10 de inválidos sobre 8 registros es 1 registro, es decir, 0,125).
 *
 * Los datos se derivan solo de los parámetros de generación y de la semilla (flujos independientes con `deriveSeed`), nunca de la
 * estrategia: dos estrategias sobre los mismos parámetros de generación comparan exactamente los mismos datos. Nada se manipula para
 * favorecer un resultado.
 */

// ---------------------------------------------------------------------------------------------------------------
// Parámetros
// ---------------------------------------------------------------------------------------------------------------

export type LabDataSource = 'generated' | 'base-v1';
export type LabSchemaChange = 'none' | 'optional-column' | 'producer-rename';
export type LabPolicy = 'reject-affected' | 'allow-warnings' | 'block-all' | 'require-review';
export type LabWriteMode = 'merge' | 'append';
export type LabPublication = 'hold-incomplete' | 'confirm-incomplete';
export type LabIncident = 'I02' | 'I10' | 'I11' | 'I12';

export interface LabParams {
  readonly dataSource: LabDataSource;
  readonly seed: number;
  readonly records: number;
  readonly sources: number;
  readonly batches: number;
  readonly nullRate: number;
  readonly invalidRate: number;
  readonly deliveryDupRate: number;
  readonly businessDupRate: number;
  readonly referentialErrorRate: number;
  readonly schemaChange: LabSchemaChange;
  readonly rulesVersion: 'rules-v1' | 'rules-v2';
  readonly contractVersion: '1.0' | '2.0';
  readonly minRows: number;
  readonly maxRejectRate: number;
  readonly rejectRateBlocking: boolean;
  readonly minCoverage: number;
  readonly minSourceCoverage: number;
  readonly policy: LabPolicy;
  readonly idempotent: boolean;
  readonly writeMode: LabWriteMode;
  readonly publication: LabPublication;
  readonly reprocess: boolean;
  readonly incidents: readonly LabIncident[];
  readonly retry: boolean;
}
export type LabParamKey = keyof LabParams;

export type LabNumberKey = 'seed' | 'records' | 'sources' | 'batches' | 'nullRate' | 'invalidRate' | 'deliveryDupRate' | 'businessDupRate' | 'referentialErrorRate' | 'minRows' | 'maxRejectRate' | 'minCoverage' | 'minSourceCoverage';
export type LabGroup = 'data' | 'rules' | 'thresholds' | 'strategy' | 'run';

interface SpecBase { readonly key: LabParamKey; readonly label: string; readonly group: LabGroup; readonly help: string }
export interface LabNumberSpec extends SpecBase { readonly kind: 'number'; readonly key: LabNumberKey; readonly min: number; readonly max: number; readonly integer: boolean; readonly step: number; readonly default: number }
export interface LabEnumSpec extends SpecBase { readonly kind: 'enum'; readonly options: readonly { readonly value: string; readonly label: string }[]; readonly default: string }
export interface LabBoolSpec extends SpecBase { readonly kind: 'bool'; readonly default: boolean }
export interface LabSetSpec extends SpecBase { readonly kind: 'set'; readonly options: readonly { readonly value: string; readonly label: string }[]; readonly default: readonly string[] }
export type LabParamSpec = LabNumberSpec | LabEnumSpec | LabBoolSpec | LabSetSpec;

const num = (key: LabNumberKey, label: string, group: LabGroup, min: number, max: number, def: number, integer: boolean, step: number, help: string): LabNumberSpec =>
  ({ kind: 'number', key, label, group, min, max, default: def, integer, step, help });
const rate = (key: LabNumberKey, label: string, def: number, help: string, group: LabGroup = 'data'): LabNumberSpec => num(key, label, group, 0, 1, def, false, 0.05, help);

/**
 * Límites TENTATIVOS: la dirección técnica los fija con las mediciones de `labExecute` (véase el informe). Cambiar un límite es
 * cambiar una línea de esta tabla: `labAccept`, la interfaz y las pruebas la leen.
 */
export const LAB_PARAMS: readonly LabParamSpec[] = [
  { kind: 'enum', key: 'dataSource', label: 'Datos', group: 'data', default: 'generated', help: 'Generados con la semilla, o los ocho registros fijos del escenario base (v1).',
    options: [{ value: 'generated', label: 'Generados con la semilla' }, { value: 'base-v1', label: 'Escenario base v1 (8 registros fijos)' }] },
  num('seed', 'Semilla', 'data', 0, 4_294_967_295, 2026, true, 1, 'La misma semilla da exactamente los mismos datos.'),
  num('records', 'Registros de ventas', 'data', 1, 10_000, 40, true, 1, 'Cantidad de registros de ventas que entregan las fuentes.'),
  num('sources', 'Fuentes de ventas', 'data', 1, 3, 2, true, 1, '1 = comercio electrónico; 2 = más tiendas físicas; 3 = más facturación.'),
  num('batches', 'Lotes (versiones)', 'data', 1, 6, 1, true, 1, 'Cada lote se entrega en una ejecución; a partir del segundo, ejecución incremental.'),
  rate('nullRate', 'Proporción de nulos', 0.05, 'Registros con un campo obligatorio vacío (cliente, importe o fecha).'),
  rate('invalidRate', 'Proporción de inválidos', 0.1, 'Registros con importe negativo o fecha inexistente, a partes iguales.'),
  rate('deliveryDupRate', 'Duplicados de entrega', 0.1, 'Proporción de eventos de ingestión que la fuente reenvía (mismo eventId).'),
  rate('businessDupRate', 'Duplicados de negocio', 0.1, 'Registros que repiten la transacción de otro, normalmente de otra fuente.'),
  rate('referentialErrorRate', 'Errores referenciales', 0.1, 'Registros de un cliente que no está en el catálogo inicial.'),
  { kind: 'enum', key: 'schemaChange', label: 'Cambio de esquema', group: 'data', default: 'none', help: 'Cambia la forma en que el productor entrega los campos.',
    options: [{ value: 'none', label: 'Ninguno' }, { value: 'optional-column', label: 'Columna opcional nueva (canal)' }, { value: 'producer-rename', label: 'El comercio electrónico renombra «cliente» en el último lote' }] },
  { kind: 'enum', key: 'rulesVersion', label: 'Reglas', group: 'rules', default: 'rules-v1', help: 'rules-v2 añade el importe mínimo de 50.000.',
    options: [{ value: 'rules-v1', label: 'rules-v1' }, { value: 'rules-v2', label: 'rules-v2 (importe mínimo 50.000)' }] },
  { kind: 'enum', key: 'contractVersion', label: 'Contratos', group: 'rules', default: '1.0', help: 'Los contratos 2.0 exigen las reglas rules-v2.',
    options: [{ value: '1.0', label: 'contratos 1.0' }, { value: '2.0', label: 'contratos 2.0' }] },
  num('minRows', 'Filas mínimas (silver→gold)', 'thresholds', 0, 10_000, 1, true, 1, 'Condición bloqueante: Silver debe aportar al menos estas filas.'),
  rate('maxRejectRate', 'Tasa de rechazo máxima', 0.5, 'Umbral de la tasa de rechazo de silver→gold.', 'thresholds'),
  { kind: 'bool', key: 'rejectRateBlocking', label: 'Tasa de rechazo bloqueante', group: 'thresholds', default: false, help: 'Convierte la tasa de rechazo en condición bloqueante (incidente I08).' },
  rate('minCoverage', 'Cobertura mínima', 0.5, 'Aceptados sobre originales; incumplirla deja una advertencia.', 'thresholds'),
  rate('minSourceCoverage', 'Cobertura de fuentes mínima', 1, 'Fracción de fuentes que deben haber entregado.', 'thresholds'),
  { kind: 'enum', key: 'policy', label: 'Política de promoción', group: 'strategy', default: 'reject-affected', help: 'Qué avanza y qué se detiene cuando un registro incumple.',
    options: [{ value: 'reject-affected', label: 'reject-affected (excluye lo afectado)' }, { value: 'allow-warnings', label: 'allow-warnings (los avisos pasan)' }, { value: 'block-all', label: 'block-all (todo o nada)' }, { value: 'require-review', label: 'require-review (revisión humana)' }] },
  { kind: 'bool', key: 'idempotent', label: 'Ingestión idempotente', group: 'strategy', default: true, help: 'Un evento ya persistido no se vuelve a escribir.' },
  { kind: 'enum', key: 'writeMode', label: 'Escritura en Silver', group: 'strategy', default: 'merge', help: 'append agrega el lote; merge reconcilia por clave de negocio.',
    options: [{ value: 'merge', label: 'merge' }, { value: 'append', label: 'append' }] },
  { kind: 'enum', key: 'publication', label: 'Publicación incompleta', group: 'strategy', default: 'hold-incomplete', help: 'Si una publicación incompleta puede reemplazar a una completa.',
    options: [{ value: 'hold-incomplete', label: 'Exigir confirmación' }, { value: 'confirm-incomplete', label: 'Confirmar automáticamente' }] },
  { kind: 'bool', key: 'reprocess', label: 'Reprocesar con el catálogo nuevo', group: 'run', default: false, help: 'Al final, reprocesa desde Bronze con un catálogo que incluye a los clientes ausentes.' },
  { kind: 'set', key: 'incidents', label: 'Incidentes', group: 'run', default: [], help: 'Perturbaciones del catálogo I01–I18 que admite el laboratorio.',
    options: [{ value: 'I02', label: 'I02 · tiendas indisponibles' }, { value: 'I10', label: 'I10 · error técnico al normalizar' }, { value: 'I11', label: 'I11 · fallo al escribir Silver' }, { value: 'I12', label: 'I12 · fallo al publicar Gold' }] },
  { kind: 'bool', key: 'retry', label: 'Reintentar tras el fallo', group: 'run', default: false, help: 'Añade un reintento después de la última ejecución (solo con I10, I11 o I12).' },
];

export const LAB_DEFAULTS: LabParams = Object.freeze(Object.fromEntries(LAB_PARAMS.map((p) => [p.key, p.default])) as unknown as LabParams);
export const LAB_KEYS: readonly LabParamKey[] = LAB_PARAMS.map((p) => p.key);
export const labSpec = (key: LabParamKey): LabParamSpec => LAB_PARAMS.find((p) => p.key === key)!;

/** Límites vigentes por parámetro numérico (derivados de `LAB_PARAMS`). */
export const LAB_LIMITS: Readonly<Record<LabNumberKey, { readonly min: number; readonly max: number }>> = Object.freeze(
  Object.fromEntries(LAB_PARAMS.filter((p): p is LabNumberSpec => p.kind === 'number').map((p) => [p.key, { min: p.min, max: p.max }])) as Record<LabNumberKey, { min: number; max: number }>,
);

/** Parámetros que determinan los DATOS (el resto es estrategia): dos ejecuciones con los mismos valores aquí comparan los mismos datos. */
export const LAB_DATA_KEYS: readonly LabParamKey[] = ['dataSource', 'seed', 'records', 'sources', 'batches', 'nullRate', 'invalidRate', 'deliveryDupRate', 'businessDupRate', 'referentialErrorRate', 'schemaChange'];

// ---------------------------------------------------------------------------------------------------------------
// labAccept
// ---------------------------------------------------------------------------------------------------------------

export type LabAdjustmentKind = 'default' | 'range' | 'rounding' | 'type' | 'unknown-key' | 'coupling' | 'fixed-data' | 'input';
export interface LabAdjustment {
  readonly key: string;
  readonly kind: LabAdjustmentKind;
  /** Valor solicitado, como texto (`—` si no se pidió). */
  readonly requested: string;
  /** Valor que se acepta, como texto (`se ignora` si se descarta). */
  readonly accepted: string;
  readonly reason: string;
}
export interface LabAcceptance {
  /** Lo solicitado, tal cual llegó (solo las claves conocidas, con su valor original). */
  readonly requested: Readonly<Record<string, unknown>>;
  readonly accepted: LabParams;
  readonly adjustments: readonly LabAdjustment[];
}

const THROWN = Symbol('lectura-fallida');
function readOwn(o: object, key: string): unknown {
  try { return Object.prototype.hasOwnProperty.call(o, key) ? (o as Record<string, unknown>)[key] : undefined; } catch { return THROWN; }
}
function ownKeys(o: object): string[] { try { return Object.keys(o); } catch { return []; } }

/** Texto seguro de un valor cualquiera (sin lanzar, recortado). */
export function showValue(v: unknown): string {
  try {
    if (v === undefined) return '—';
    if (v === THROWN) return '[ilegible]';
    if (typeof v === 'number') return Object.is(v, -0) ? '-0' : numText(v);
    if (typeof v === 'string') return v.length > 40 ? `«${v.slice(0, 40)}…»` : `«${v}»`;
    if (typeof v === 'boolean' || v === null) return String(v);
    if (Array.isArray(v)) { const s = JSON.stringify(v.map((x) => (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean' ? x : String(typeof x)))); return s.length > 60 ? `${s.slice(0, 60)}…` : s; }
    return `[${typeof v}]`;
  } catch { return '[no representable]'; }
}
const fmtN = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
/** Número como se lee en español: enteros con «.» de miles; decimales con coma. */
function numText(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  return Number.isInteger(n) ? fmtN(n) : String(n).replace('.', ',');
}
const accText = (spec: LabParamSpec, v: unknown): string => {
  if (spec.kind === 'set') return (v as readonly string[]).length > 0 ? (v as readonly string[]).join(', ') : 'ninguno';
  if (spec.kind === 'enum') return spec.options.find((o) => o.value === v)?.label ?? String(v);
  if (spec.kind === 'bool') return v ? 'sí' : 'no';
  return numText(v as number);
};

/**
 * Valida y acota cada parámetro. Nunca lanza: una entrada que no es un objeto, un tipo erróneo, NaN, un valor fuera de rango o una
 * clave desconocida se rechazan o se acotan de forma controlada, y cada decisión queda en `adjustments` con su motivo. Después
 * coordina los parámetros que dependen entre sí (datos fijos del escenario base, lotes ≤ registros, contratos 2.0 ⇒ reglas v2,
 * incidentes aplicables, reintento). Es idempotente: aceptar lo aceptado no produce ajustes.
 */
export function labAccept(input: unknown): LabAcceptance {
  const adjustments: LabAdjustment[] = [];
  const adjust = (key: string, kind: LabAdjustmentKind, requested: unknown, accepted: string, reason: string) =>
    adjustments.push({ key, kind, requested: showValue(requested), accepted, reason });
  const out: Record<string, unknown> = {};
  const echo: Record<string, unknown> = {};
  const isObject = typeof input === 'object' && input !== null && !Array.isArray(input);
  if (!isObject) {
    adjust('(entrada)', 'input', input, 'valores por defecto', 'La solicitud debe ser un objeto de parámetros: se usan los valores por defecto');
  }
  const src: object = isObject ? (input as object) : {};

  for (const spec of LAB_PARAMS) {
    const raw = readOwn(src, spec.key);
    if (raw !== undefined) echo[spec.key] = raw === THROWN ? '[ilegible]' : raw;
    const fallback = (kind: LabAdjustmentKind, reason: string) => { out[spec.key] = spec.default; adjust(spec.key, kind, raw, accText(spec, spec.default), reason); };
    if (raw === undefined) { out[spec.key] = spec.default; continue; }
    if (raw === THROWN) { fallback('type', 'No se pudo leer el valor: se usa el valor por defecto'); continue; }
    // R4-08: un valor hostil (un Proxy cuyo `includes`, `filter` o `length` lanza) no puede romper la aceptación: se registra el ajuste y se usa el valor por defecto.
    try {
    switch (spec.kind) {
      case 'number': {
        if (typeof raw !== 'number') { fallback('type', `Se esperaba un número y llegó ${typeof raw === 'object' && raw !== null ? 'un objeto' : `un ${typeof raw}`}: se usa el valor por defecto`); break; }
        if (!Number.isFinite(raw)) { fallback('type', `${Number.isNaN(raw) ? 'NaN' : 'Un infinito'} no es un número utilizable: se usa el valor por defecto`); break; }
        let v = spec.integer ? Math.round(raw) : raw;
        if (spec.integer && v !== raw) adjust(spec.key, 'rounding', raw, accText(spec, v), 'Se redondea al entero más cercano');
        const clamped = Math.min(spec.max, Math.max(spec.min, v));
        if (clamped !== v) adjust(spec.key, 'range', raw, accText(spec, clamped), `Fuera del rango ${accText(spec, spec.min)} a ${accText(spec, spec.max)}: se acota`);
        v = clamped === 0 ? 0 : clamped;
        out[spec.key] = v;
        break;
      }
      case 'enum': {
        if (typeof raw === 'string' && spec.options.some((o) => o.value === raw)) out[spec.key] = raw;
        else fallback(typeof raw === 'string' ? 'range' : 'type', `Valor no permitido (opciones: ${spec.options.map((o) => o.value).join(', ')}): se usa el valor por defecto`);
        break;
      }
      case 'bool': {
        if (typeof raw === 'boolean') out[spec.key] = raw;
        else fallback('type', 'Se esperaba verdadero o falso: se usa el valor por defecto');
        break;
      }
      case 'set': {
        if (!Array.isArray(raw)) { fallback('type', 'Se esperaba una lista: se usa la lista vacía'); break; }
        const allowed = spec.options.map((o) => o.value);
        const kept = allowed.filter((v) => raw.includes(v));
        const dropped = raw.filter((v) => typeof v !== 'string' || !allowed.includes(v));
        out[spec.key] = kept;
        if (dropped.length > 0) adjust(spec.key, 'range', raw, accText(spec, kept), `Incidentes no admitidos por el laboratorio (admite ${allowed.join(', ')}): se descartan`);
        break;
      }
    }
    } catch { fallback('type', 'No se pudo leer el valor (acceso que lanza una excepción): se usa el valor por defecto'); }
  }
  for (const key of ownKeys(src)) {
    if (LAB_KEYS.includes(key as LabParamKey)) continue;
    adjust(clipKey(key), 'unknown-key', readOwn(src, key), 'se ignora', 'Parámetro desconocido: se ignora');
    if (adjustments.filter((a) => a.kind === 'unknown-key').length >= 20) break;
  }

  const a = out as unknown as { -readonly [K in keyof LabParams]: LabParams[K] };
  const was = (key: LabParamKey) => (Object.prototype.hasOwnProperty.call(echo, key) ? echo[key] : undefined);
  const couple = (key: LabParamKey, value: unknown, text: string, reason: string, kind: LabAdjustmentKind = 'coupling') => {
    const before = a[key];
    if (JSON.stringify(before) === JSON.stringify(value)) return;
    (a as Record<string, unknown>)[key] = value;
    adjust(key, kind, was(key) ?? before, text, reason);
  };
  const spec = (key: LabParamKey) => labSpec(key);

  // 1. Escenario base: datos fijos (los parámetros de generación no intervienen).
  if (a.dataSource === 'base-v1') {
    const fixed: readonly [LabParamKey, unknown][] = [['records', 8], ['sources', 2], ['batches', 1], ['nullRate', 0], ['invalidRate', 0.25], ['deliveryDupRate', 0], ['businessDupRate', 0.125], ['referentialErrorRate', 0.125]];
    for (const [k, v] of fixed) couple(k, v, accText(spec(k), v), 'El escenario base usa los ocho registros fijos de la especificación: el parámetro no interviene y se muestra el valor que esos datos tienen', 'fixed-data');
  }
  // 2. Lotes ≤ registros.
  if (a.batches > a.records) couple('batches', a.records, accText(spec('batches'), a.records), 'No puede haber más lotes que registros');
  // 3. Los contratos 2.0 exigen las reglas rules-v2.
  if (a.contractVersion === '2.0' && a.rulesVersion === 'rules-v1') couple('rulesVersion', 'rules-v2', 'rules-v2', 'Los contratos 2.0 exigen la regla de importe mínimo de rules-v2');
  // 4. Incidentes aplicables.
  if (a.incidents.includes('I02') && a.sources < 2) couple('incidents', a.incidents.filter((i) => i !== 'I02'), accText(spec('incidents'), a.incidents.filter((i) => i !== 'I02')), 'I02 necesita la fuente de tiendas: con una sola fuente no es aplicable');
  // 5. El reintento solo tiene sentido tras un fallo.
  if (a.retry && !a.incidents.some((i) => i === 'I10' || i === 'I11' || i === 'I12')) couple('retry', false, 'no', 'El reintento solo se aplica tras un fallo (I10, I11 o I12)');

  return { requested: echo, accepted: Object.freeze({ ...a, incidents: Object.freeze([...a.incidents]) }) as LabParams, adjustments };
}
const clipKey = (k: string): string => (k.length > 30 ? `${k.slice(0, 30)}…` : k);

// ---------------------------------------------------------------------------------------------------------------
// Generador
// ---------------------------------------------------------------------------------------------------------------

const SOURCE_ORDER: readonly ('ecommerce' | 'stores' | 'billing')[] = ['ecommerce', 'stores', 'billing'];
const SOURCE_CODE: Readonly<Record<string, string>> = { ecommerce: 'E', stores: 'S', billing: 'F' };
const FORMAT: Readonly<Record<string, 'JSON' | 'CSV'>> = { ecommerce: 'JSON', stores: 'CSV', billing: 'CSV' };
const CANAL: Readonly<Record<string, string>> = { ecommerce: 'web', stores: 'tienda', billing: 'factura' };
/** Ciudades del catálogo (con la «suciedad» de formato del origen): se estandarizan en Silver. */
export const LAB_CITIES: readonly { readonly city: string; readonly raw: string }[] = [
  { city: 'Bogotá', raw: ' bogotá ' }, { city: 'Medellín', raw: 'MEDELLÍN' }, { city: 'Cali', raw: 'Cali' }, { city: 'Barranquilla', raw: 'barranquilla' },
  { city: 'Cartagena', raw: 'CARTAGENA ' }, { city: 'Bucaramanga', raw: 'bucaramanga' }, { city: 'Pereira', raw: ' Pereira' }, { city: 'Manizales', raw: 'MANIZALES' },
];
const KNOWN_CUSTOMERS = 24;
const UNKNOWN_CUSTOMERS = 6;
const EVENT_SIZE = 20;
const BAD_DATES: readonly string[] = ['31/11/2026', '30/02/2026', '29/02/2026', '31/04/2026', '31/06/2026', '31/09/2026', '32/12/2026'];
const NULL_FIELDS: readonly ('cliente' | 'importe' | 'fecha')[] = ['cliente', 'importe', 'fecha'];
const DAY = 1440;

const pad = (n: number, w: number): string => String(n).padStart(w, '0');
/** 100000 → «100.000» (formato de origen). */
const dots = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Conteos de lo que el generador creó (para comprobarlos contra el perfil medido sobre los datos entregados). */
export interface LabGenerated {
  readonly records: number;
  readonly nulls: number;
  readonly negatives: number;
  readonly badDates: number;
  readonly unknownCustomers: number;
  readonly businessDuplicates: number;
  readonly events: number;
  readonly redeliveries: number;
}
export interface LabData {
  /** Clave de los parámetros que determinan los datos. */
  readonly dataKey: string;
  /** Entregas por lote, en orden (el primer lote lleva el catálogo cat-v1). */
  readonly batches: readonly (readonly Delivery[])[];
  /** Catálogo cat-v2: incluye a los clientes ausentes del inicial (lo usa el reprocesamiento). */
  readonly catalogV2: Delivery;
  /** Lo que el generador creó. */
  readonly generated: LabGenerated;
  /** Lo medido sobre las entregas tal como se envían (valores efectivos). */
  readonly profile: RefProfile;
}

const catalogRecords = (version: string, ids: readonly string[]): SourceRecord[] => ids.map((customerId) => {
  const n = Number(customerId.slice(1));
  return { recordId: `K-${customerId}@${version}`, sourceId: 'crm', format: 'SQL', payload: { customerId, cityRaw: LAB_CITIES[n % LAB_CITIES.length].raw, catalogVersion: version } };
});
const knownIds = (): string[] => Array.from({ length: KNOWN_CUSTOMERS }, (_, i) => `C${pad(i + 1, 3)}`);
const unknownIds = (): string[] => Array.from({ length: UNKNOWN_CUSTOMERS }, (_, i) => `C9${pad(i + 1, 2)}`);

/** Clave de los datos: solo los parámetros de generación, en orden fijo. */
export const labDataKey = (p: LabParams): string => JSON.stringify(LAB_DATA_KEYS.map((k) => p[k]));

function applySchemaChange(batches: Delivery[][], change: LabSchemaChange): Delivery[][] {
  if (change === 'none') return batches;
  const last = batches.length - 1;
  return batches.map((list, b) => list.map((d) => {
    if (d.dataset !== 'bronze.ventas_raw') return d;
    if (change === 'optional-column') return { ...d, records: d.records.map((r) => ({ ...r, payload: { ...r.payload, canal: CANAL[r.sourceId] ?? 'otro' } })) };
    if (b !== last || d.sourceId !== 'ecommerce') return d;
    return {
      ...d,
      records: d.records.map((r) => {
        const { cliente, ...rest } = r.payload;
        return { ...r, payload: { ...rest, client_id: cliente } };
      }),
    };
  }));
}

const cache = new Map<string, LabData>();
const CACHE_MAX = 8;

/** Genera las entregas sintéticas (COP, clientes ficticios y ciudades del catálogo). Misma semilla y mismos parámetros de datos → exactamente los mismos datos. */
export function labGenerate(accepted: LabParams): LabData {
  const p = labAccept(accepted).accepted;
  const key = labDataKey(p);
  const hit = cache.get(key);
  if (hit) return hit;
  const data = p.dataSource === 'base-v1' ? generateBase(p, key) : generateSynthetic(p, key);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, data);
  return data;
}

function finish(key: string, batches: Delivery[][], catalogV2: Delivery, generated: LabGenerated | null, p: LabParams): LabData {
  const changed = applySchemaChange(batches, p.schemaChange);
  const profile = refProfile(changed.flat() as readonly RefDelivery[]);
  const gen: LabGenerated = generated ?? {
    records: profile.records, nulls: profile.nulls, negatives: profile.negatives, badDates: profile.badDates, unknownCustomers: profile.unknownCustomers,
    businessDuplicates: profile.businessDuplicates, events: profile.events, redeliveries: profile.redeliveries,
  };
  return deepFreeze({ dataKey: key, batches: changed, catalogV2, generated: gen, profile });
}

function generateBase(p: LabParams, key: string): LabData {
  return finish(key, [[...EVENTS_V1]], EVENT_CAT_V2, null, p);
}

interface Draft { recordId: string; source: string; txn: string; cliente: string; importe: string; fecha: string }

function generateSynthetic(p: LabParams, key: string): LabData {
  const n = p.records;
  const sources = SOURCE_ORDER.slice(0, p.sources);
  // Flujos independientes: los valores no dependen de los defectos ni de los eventos (cambiar una proporción no reordena los importes).
  const values = createRng(deriveSeed(p.seed, 1));
  const layout = createRng(deriveSeed(p.seed, 2));
  const events = createRng(deriveSeed(p.seed, 3));

  const recs: Draft[] = [];
  for (let i = 0; i < n; i++) {
    const source = sources[values.int(0, sources.length - 1)];
    const customer = values.int(1, KNOWN_CUSTOMERS);
    const amount = values.int(5, 400) * 1000;
    const day = values.int(1, 28);
    recs.push({ recordId: `L${pad(i + 1, 5)}`, source, txn: `T${pad(i + 1, 5)}`, cliente: `C${pad(customer, 3)}`, importe: dots(amount), fecha: `${pad(day, 2)}/12/2026` });
  }

  // Defectos en registros distintos (sin solaparse); lo que no cabe se recorta y se refleja en el valor efectivo.
  const order = layout.shuffle(Array.from({ length: n }, (_, i) => i));
  let at = 0;
  const take = (rateValue: number): number[] => { const k = Math.min(n - at, Math.round(rateValue * n)); const part = order.slice(at, at + k); at += k; return part; };
  const invalid = take(p.invalidRate); const nulls = take(p.nullRate); const refs = take(p.referentialErrorRate); const dupIdx = take(p.businessDupRate);
  const clean = order.slice(at);
  invalid.forEach((i, k) => {
    if (k % 2 === 0) recs[i].importe = `-${recs[i].importe}`;
    else recs[i].fecha = BAD_DATES[Math.floor(k / 2) % BAD_DATES.length];
  });
  nulls.forEach((i, k) => { recs[i][NULL_FIELDS[k % NULL_FIELDS.length]] = ''; });
  refs.forEach((i, k) => { recs[i].cliente = `C9${pad((k % UNKNOWN_CUSTOMERS) + 1, 2)}`; });
  let businessDuplicates = 0;
  for (const i of dupIdx) {
    if (clean.length === 0) break;
    const original = recs[clean[layout.int(0, clean.length - 1)]];
    const others = sources.filter((s) => s !== original.source);
    recs[i] = { ...original, recordId: recs[i].recordId, source: others.length > 0 ? others[layout.int(0, others.length - 1)] : original.source };
    businessDuplicates++;
  }

  // Lotes contiguos y eventos de hasta EVENT_SIZE registros por (lote, fuente).
  const B = p.batches;
  const batchOf = (i: number): number => Math.floor((i * B) / n);
  const originals: Delivery[][] = Array.from({ length: B }, () => []);
  let counter = 0;
  for (let b = 0; b < B; b++) {
    for (const s of sources) {
      const idx: number[] = [];
      for (let i = 0; i < n; i++) if (batchOf(i) === b && recs[i].source === s) idx.push(i);
      for (let c = 0; c * EVENT_SIZE < idx.length; c++) {
        const part = idx.slice(c * EVENT_SIZE, (c + 1) * EVENT_SIZE);
        originals[b].push({
          eventId: `EV-B${b + 1}${SOURCE_CODE[s]}${pad(c + 1, 2)}`, sourceId: s as SourceId, batchId: `LB-${b + 1}`, dataset: 'bronze.ventas_raw', receivedAt: b * DAY + 600 + counter++,
          records: part.map((i): SourceRecord => ({ recordId: recs[i].recordId, sourceId: s as SourceId, format: FORMAT[s], payload: { txn: recs[i].txn, cliente: recs[i].cliente, importe: recs[i].importe, fecha: recs[i].fecha } })),
        });
      }
    }
  }

  // Reenvíos de eventos (mismo eventId): al lote siguiente si existe; si no, justo después del original.
  const flat = originals.flatMap((list, b) => list.map((d) => ({ b, d })));
  const redeliver = Math.min(flat.length, Math.round(p.deliveryDupRate * flat.length));
  const chosen = new Set(events.shuffle(Array.from({ length: flat.length }, (_, i) => i)).slice(0, redeliver));
  const carry: Delivery[][] = Array.from({ length: B }, () => []);
  const batches: Delivery[][] = Array.from({ length: B }, () => []);
  let flatIndex = 0;
  for (let b = 0; b < B; b++) {
    const list: Delivery[] = [...carry[b]];
    for (const d of originals[b]) {
      list.push(d);
      if (chosen.has(flatIndex++)) {
        const copy: Delivery = { ...d, receivedAt: d.receivedAt + 30 };
        if (b + 1 < B) carry[b + 1].push(copy); else list.push(copy);
      }
    }
    batches[b] = list;
  }
  const v1: Delivery = { eventId: 'EV-CAT-1', sourceId: 'crm', batchId: 'LC-1', dataset: 'bronze.clientes_raw', receivedAt: 500, records: catalogRecords('cat-v1', knownIds()) };
  const v2: Delivery = { eventId: 'EV-CAT-2', sourceId: 'crm', batchId: 'LC-2', dataset: 'bronze.clientes_raw', receivedAt: B * DAY + 700, records: catalogRecords('cat-v2', [...knownIds(), ...unknownIds()]) };
  batches[0] = [v1, ...batches[0]];
  const generated: LabGenerated = {
    records: n, nulls: nulls.length, negatives: Math.ceil(invalid.length / 2), badDates: Math.floor(invalid.length / 2), unknownCustomers: refs.length, businessDuplicates,
    events: flat.length, redeliveries: redeliver,
  };
  return finish(key, batches, v2, generated, p);
}

// ---------------------------------------------------------------------------------------------------------------
// Plan de ejecuciones
// ---------------------------------------------------------------------------------------------------------------

export interface LabPlannedRun {
  readonly label: string;
  readonly kind: RunKind;
  readonly request: RunRequest;
}

const DEFAULT_THRESHOLDS = { minRows: 1, maxRejectRate: 0.5, minCoverage: 0.5, minSourceCoverage: 1 } as const;

/** Contratos con los umbrales pedidos; `undefined` si coinciden con los del contrato (se usa la versión tal cual). */
function contractsFor(p: LabParams): unknown {
  const same = p.minRows === DEFAULT_THRESHOLDS.minRows && p.maxRejectRate === DEFAULT_THRESHOLDS.maxRejectRate && p.minCoverage === DEFAULT_THRESHOLDS.minCoverage
    && p.minSourceCoverage === DEFAULT_THRESHOLDS.minSourceCoverage && !p.rejectRateBlocking;
  if (same) return undefined;
  return (p.contractVersion === '2.0' ? CONTRACTS_V2 : CONTRACTS_V1).map((c) => {
    if (c.id === 'C-SILVER-GOLD') {
      return {
        ...c, thresholds: { ...c.thresholds, minRows: p.minRows, maxRejectRate: p.maxRejectRate },
        promotionCondition: c.promotionCondition.map((x) => (x.id === 'SG-RECHAZO' && p.rejectRateBlocking ? { ...x, severity: 'blocking' as const } : x)),
      };
    }
    if (c.id === 'C-GOLD-CONSUMO') return { ...c, thresholds: { ...c.thresholds, minCoverage: p.minCoverage, minSourceCoverage: p.minSourceCoverage } };
    return c;
  });
}

/** Ejecuciones del experimento: un lote por ejecución (inicial e incrementales), el reprocesamiento y el reintento, con los incidentes aplicados a la última. */
export function labPlan(accepted: LabParams, data: LabData): readonly LabPlannedRun[] {
  const p = labAccept(accepted).accepted;
  const contracts = contractsFor(p);
  // R2-01: las fuentes de ventas que el experimento declara (las que generan sus datos) se esperan desde la primera ejecución, entreguen o no.
  const declared = [...new Set(data.batches.flat().filter((d) => d.dataset === 'bronze.ventas_raw').map((d) => d.sourceId))];
  const common = {
    policy: p.policy, idempotentIngest: p.idempotent, silverWriteMode: p.writeMode, rulesVersion: p.rulesVersion, contractVersion: p.contractVersion,
    confirmPartial: p.publication === 'confirm-incomplete', ...(contracts !== undefined ? { contracts } : {}), ...(declared.length > 0 ? { expectedSources: declared } : {}),
  } as const;
  const storesDown = p.incidents.includes('I02');
  const prepare = (list: readonly Delivery[]): Delivery[] => list.map((d) => (storesDown && d.dataset === 'bronze.ventas_raw' && d.sourceId === 'stores' ? { ...d, failure: 'transport-error' as const } : d));
  const runs: { label: string; kind: RunKind; deliveries: Delivery[] }[] = data.batches.map((list, b) => ({
    label: b === 0 ? 'Lote 1 (ejecución inicial)' : `Lote ${b + 1} (ejecución incremental)`, kind: b === 0 ? 'initial' : 'incremental', deliveries: prepare(list),
  }));
  if (p.reprocess) runs.push({ label: 'Reprocesamiento con el catálogo nuevo', kind: 'reprocess', deliveries: [data.catalogV2] });
  const planned: LabPlannedRun[] = runs.map((r, i) => {
    const last = i === runs.length - 1;
    return {
      label: r.label, kind: r.kind,
      request: {
        kind: r.kind, deliveries: r.deliveries, ...common,
        ...(last && p.incidents.includes('I10') ? { failOperation: 'normalize' as const } : {}),
        ...(last && p.incidents.includes('I11') ? { failSilverWrite: true } : {}),
        ...(last && p.incidents.includes('I12') ? { failPublish: true } : {}),
        ...(p.incidents.length > 0 ? { incidents: [...p.incidents] } : {}),
      },
    };
  });
  if (p.retry) planned.push({ label: 'Reintento tras el fallo', kind: 'retry', request: { kind: 'retry', ...common } });
  return planned;
}

// ---------------------------------------------------------------------------------------------------------------
// Ejecución
// ---------------------------------------------------------------------------------------------------------------

export interface LabLayerSilver {
  readonly originals: Metric;
  readonly accepted: Metric;
  readonly rejected: Metric;
  readonly duplicates: Metric;
  readonly held: Metric;
  /** Decisión del gate bronze→silver de la última ejecución; `null` si no llegó a decidir. */
  readonly gate: GateOutcome | null;
}
export interface LabPublished {
  readonly version: number;
  readonly transactions: Metric;
  readonly total: Metric;
  readonly average: Metric;
  readonly byCity: readonly { readonly city: string; readonly transactions: number; readonly total: number }[];
  readonly complete: boolean | null;
  readonly qualityStatus: string;
}
export interface LabResult {
  /** Resultado de la última ejecución. */
  readonly outcome: RunOutcome;
  readonly runs: readonly { readonly label: string; readonly kind: RunKind; readonly outcome: RunOutcome }[];
  readonly ingest: { readonly deliveries: number; readonly persisted: number; readonly duplicateDeliveries: number; readonly failed: number; readonly receivedRecords: number; readonly salesRows: number };
  readonly silver: LabLayerSilver;
  /** Gold de la última ejecución (no disponible si se bloqueó, falló o quedó pendiente de revisión). */
  readonly gold: { readonly rows: Metric; readonly transactions: Metric; readonly total: Metric; readonly average: Metric };
  /** Publicación vigente al terminar (`null` si nunca se publicó nada). */
  readonly published: LabPublished | null;
  readonly gates: readonly { readonly gate: GateId; readonly decision: GateOutcome; readonly reasons: readonly string[] }[];
  readonly incidents: readonly { readonly code: string; readonly message: string; readonly warning: boolean }[];
  /** Conservación de la entrada de Silver (originales = aceptados + rechazados + duplicados + retenidos); `null` si la ejecución no produjo resultado. */
  readonly conservation: { readonly originals: number; readonly accepted: number; readonly rejected: number; readonly duplicates: number; readonly held: number; readonly ok: boolean } | null;
}

export interface LabCheck {
  readonly equivalent: boolean;
  /** Diferencias entre el motor y la referencia (vacío si coinciden). */
  readonly differences: readonly string[];
  readonly reference: RefFacts;
}

export interface LabExecution {
  readonly accepted: LabParams;
  readonly data: LabData;
  readonly plan: readonly LabPlannedRun[];
  readonly state: LakeState;
  readonly runs: readonly PipelineRun[];
  readonly result: LabResult;
  readonly check: LabCheck;
}

const NO_RESULT: ReadonlySet<RunOutcome> = new Set<RunOutcome>(['failed', 'blocked', 'review-required']);
const unavailable = (reason: string): Metric => ({ value: null, reason });
const refOutcomeOf = (o: RunOutcome): RefOutcome => (o === 'unchanged' ? 'published' : o === 'published' || o === 'blocked' || o === 'review-required' || o === 'failed' ? o : 'published');

/** Cifras del motor en la misma forma que las de la referencia. */
function engineFacts(state: LakeState, runs: readonly PipelineRun[]): RefFacts {
  const facts: RefRunFacts[] = runs.map((r) => {
    const m = runMetrics(state, r);
    const sv = r.silverVersion !== null ? silverAt(state, r.silverVersion) : undefined;
    const none = NO_RESULT.has(r.outcome);
    return {
      outcome: refOutcomeOf(r.outcome), gate: sv ? sv.gate.decision : null,
      originals: m.evaluated.value, accepted: m.accepted.value, rejected: m.rejected.value, duplicates: m.duplicates.value, held: none || !sv ? null : sv.heldValid,
    };
  });
  const pub = publishedOf(state, 'ventas_por_ciudad');
  const byCity: Record<string, { n: number; total: number }> = Object.create(null); // R4-09: sin prototipo (una ciudad «__proto__» es una clave más)
  if (pub) for (const c of cityRowsOf(pub)) byCity[c.city] = { n: c.transactions, total: c.total };
  const sales = state.receipts.filter((r) => r.dataset === 'bronze.ventas_raw');
  const received = runs.reduce((t, r) => t + r.operations.filter((o) => o.kind === 'ingest-event').reduce((s, o) => s + (o.effect.counters.received ?? 0), 0), 0);
  return {
    runs: facts, last: facts[facts.length - 1],
    published: pub ? { transactions: pub.summary?.transactions ?? null, total: pub.summary?.total ?? null, byCity, complete: pub.completeness?.complete ?? true, quality: pub.qualityStatus === 'ok' ? 'ok' : 'warnings' } : null,
    ingest: {
      deliveries: sales.length, persisted: sales.filter((r) => r.outcome === 'persisted').length, duplicateDeliveries: sales.filter((r) => r.outcome === 'duplicate-delivery').length,
      failed: sales.filter((r) => r.outcome !== 'persisted' && r.outcome !== 'duplicate-delivery').length, receivedRecords: received, salesRows: salesRows(state).length,
    },
  };
}

/** Configuración de la referencia a partir de los parámetros aceptados. El importe mínimo de rules-v2 (50.000) se lee de la especificación, no del motor. */
export function labRefConfig(p: LabParams): RefConfig {
  return {
    policy: p.policy, idempotent: p.idempotent, writeMode: p.writeMode, minAmount: p.rulesVersion === 'rules-v2' ? 50_000 : null, minRows: p.minRows, maxRejectRate: p.maxRejectRate,
    rejectRateBlocking: p.rejectRateBlocking, minCoverage: p.minCoverage, minSourceCoverage: p.minSourceCoverage, confirmPartial: p.publication === 'confirm-incomplete',
  };
}

/** Las mismas ejecuciones del plan, en la forma que entiende la referencia (que no conoce el motor). */
export function labRefRuns(plan: readonly LabPlannedRun[]): RefRun[] {
  return plan.map((r) => ({
    kind: r.kind === 'backfill' ? 'incremental' : r.kind,
    deliveries: (r.request.deliveries ?? []) as readonly RefDelivery[],
    fail: { normalize: r.request.failOperation === 'normalize', silverWrite: r.request.failSilverWrite === true, publish: r.request.failPublish === true },
  }));
}

/** Compara las cifras del motor con las de la referencia y lista las diferencias. */
export function labCompareFacts(engine: RefFacts, ref: RefFacts): string[] {
  const diffs: string[] = [];
  const cmp = (what: string, a: unknown, b: unknown) => { if (JSON.stringify(a) !== JSON.stringify(b)) diffs.push(`${what}: motor ${JSON.stringify(a)}, referencia ${JSON.stringify(b)}`); };
  cmp('ejecuciones', engine.runs.length, ref.runs.length);
  engine.runs.forEach((r, i) => { if (ref.runs[i]) cmp(`ejecución ${i + 1}`, r, ref.runs[i]); });
  const sortCities = (p: RefFacts['published']) => (p ? { ...p, byCity: Object.fromEntries(Object.entries(p.byCity).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0))) } : null);
  cmp('publicación vigente', sortCities(engine.published), sortCities(ref.published));
  cmp('ingestión', engine.ingest, ref.ingest);
  return diffs;
}

/**
 * Ejecuta el experimento con el motor real y lo compara con la referencia independiente. Determinista: los mismos parámetros dan
 * exactamente el mismo resultado. Los indicadores de una ejecución bloqueada, fallida o pendiente de revisión son «no disponibles»
 * (`value: null` con motivo), nunca 0.
 */
export function labExecute(input: LabParams): LabExecution {
  const accepted = labAccept(input).accepted;
  const data = labGenerate(accepted);
  const plan = labPlan(accepted, data);
  let state = emptyLake();
  const runs: PipelineRun[] = [];
  for (const planned of plan) {
    const r = runPipeline(state, planned.request);
    state = r.state;
    runs.push(r.run);
  }
  const last = runs[runs.length - 1];
  const metrics = runMetrics(state, last);
  const sv = last.silverVersion !== null ? silverAt(state, last.silverVersion) : undefined;
  const none = NO_RESULT.has(last.outcome);
  const why = `Ejecución ${last.runId} ${last.outcome}: no produjo un resultado`;
  const pub = publishedOf(state, 'ventas_por_ciudad');
  const cityGold = last.goldVersions.ventas_por_ciudad !== undefined ? goldAt(state, 'ventas_por_ciudad', last.goldVersions.ventas_por_ciudad) : undefined;
  const eng = engineFacts(state, runs);
  const ref = labReference(labRefRuns(plan), labRefConfig(accepted));
  const differences = labCompareFacts(eng, ref);
  const held: Metric = none || !sv ? unavailable(sv ? why : 'La ejecución no llegó a escribir Silver') : { value: sv.heldValid };
  const result: LabResult = {
    outcome: last.outcome,
    runs: runs.map((r, i) => ({ label: plan[i].label, kind: plan[i].kind, outcome: r.outcome })),
    ingest: eng.ingest,
    silver: { originals: metrics.evaluated, accepted: metrics.accepted, rejected: metrics.rejected, duplicates: metrics.duplicates, held, gate: sv ? sv.gate.decision : null },
    gold: { rows: metrics.goldRows, transactions: none ? unavailable(why) : cityGold?.summary ? { value: cityGold.summary.transactions } : unavailable('Sin transacciones: no calculable'), total: metrics.goldTotal, average: metrics.goldAverage },
    published: pub ? {
      version: pub.version, transactions: pub.summary ? { value: pub.summary.transactions } : unavailable('Sin transacciones: no calculable'),
      total: pub.summary ? { value: pub.summary.total } : unavailable('Sin transacciones: total no calculable'), average: pub.summary ? { value: pub.summary.average } : unavailable('Promedio no calculable: sin transacciones'),
      byCity: cityRowsOf(pub).map((c) => ({ city: c.city, transactions: c.transactions, total: c.total })), complete: pub.completeness?.complete ?? null, qualityStatus: pub.qualityStatus,
    } : null,
    gates: last.gates.map((g) => ({ gate: g.gate, decision: g.decision, reasons: g.reasons })),
    incidents: last.incidents.map((i) => ({ code: i.code, message: i.message, warning: i.severity === 'warning' })),
    conservation: sv && !none ? (() => {
      const rejected = sv.quarantine.filter((q) => q.category === 'rejected').length;
      const duplicates = sv.quarantine.filter((q) => q.category === 'duplicate-excess').length;
      return { originals: sv.originals, accepted: sv.rows.length, rejected, duplicates, held: sv.heldValid, ok: sv.originals === sv.rows.length + rejected + duplicates + sv.heldValid };
    })() : null,
  };
  // El motor y la referencia cuentan las filas rechazadas con el mismo criterio; si difieren, `differences` lo dice.
  return { accepted, data, plan, state, runs, result, check: { equivalent: differences.length === 0, differences, reference: ref } };
}

// ---------------------------------------------------------------------------------------------------------------
// Comparación de dos estrategias sobre los mismos datos
// ---------------------------------------------------------------------------------------------------------------

export interface LabStrategyPair {
  readonly id: string;
  readonly label: string;
  readonly a: { readonly label: string; readonly overrides: Partial<LabParams> };
  readonly b: { readonly label: string; readonly overrides: Partial<LabParams> };
}
export const LAB_STRATEGY_PAIRS: readonly LabStrategyPair[] = [
  { id: 'policy', label: 'Política de promoción: reject-affected frente a block-all', a: { label: 'reject-affected', overrides: { policy: 'reject-affected' } }, b: { label: 'block-all', overrides: { policy: 'block-all' } } },
  { id: 'write', label: 'Escritura en Silver: merge frente a append', a: { label: 'merge', overrides: { writeMode: 'merge' } }, b: { label: 'append', overrides: { writeMode: 'append' } } },
  { id: 'idempotency', label: 'Ingestión: idempotente frente a no idempotente', a: { label: 'idempotente', overrides: { idempotent: true } }, b: { label: 'no idempotente', overrides: { idempotent: false } } },
];

export interface LabComparison {
  readonly pair: LabStrategyPair;
  readonly a: LabExecution;
  readonly b: LabExecution;
  /** Las dos estrategias se ejecutaron sobre exactamente los mismos datos (misma clave y mismas entregas). */
  readonly sameData: boolean;
}

export function labCompareStrategies(accepted: LabParams, pair: LabStrategyPair): LabComparison {
  const base = labAccept(accepted).accepted;
  const a = labExecute(labAccept({ ...base, ...pair.a.overrides }).accepted);
  const b = labExecute(labAccept({ ...base, ...pair.b.overrides }).accepted);
  return { pair, a, b, sameData: a.data === b.data && a.data.dataKey === b.data.dataKey };
}

// ---------------------------------------------------------------------------------------------------------------
// Tabla solicitado / aceptado / efectivo
// ---------------------------------------------------------------------------------------------------------------

export interface LabTableRow {
  readonly key: LabParamKey;
  readonly label: string;
  readonly group: LabGroup;
  readonly requested: string;
  readonly accepted: string;
  readonly effective: string;
  /** El valor solicitado no es el aceptado. */
  readonly adjusted: boolean;
  /** Motivo del ajuste (si lo hubo). */
  readonly adjustment: string | null;
  /** Explicación de por qué lo efectivo difiere de lo aceptado (si difiere). */
  readonly note: string | null;
}

const metricTxt = (m: Metric): string => (m.value === null ? 'no disponible' : fmtN(m.value));
const ratioTxt = (a: Metric, b: Metric): string => (a.value === null || b.value === null || b.value === 0 ? 'no disponible' : `${Math.round((a.value / b.value) * 1000) / 10} %`.replace('.', ','));
const percent = (n: number, of: number): string => (of > 0 ? `${Math.round((n / of) * 1000) / 10} %`.replace('.', ',') : 'no disponible');

/** Filas solicitado / aceptado / efectivo. Lo efectivo sale de los datos entregados y del motor, nunca del valor aceptado. */
export function labTable(acceptance: LabAcceptance, execution: LabExecution | null): readonly LabTableRow[] {
  const p = acceptance.accepted;
  const prof = execution?.data.profile;
  const res = execution?.result;
  const last = execution ? execution.runs[execution.runs.length - 1] : null;
  const sv = execution && last && last.silverVersion !== null ? silverAt(execution.state, last.silverVersion) : undefined;
  const cityGold = execution && last && last.goldVersions.ventas_por_ciudad !== undefined ? goldAt(execution.state, 'ventas_por_ciudad', last.goldVersions.ventas_por_ciudad) : undefined;
  const pending = 'se mide al ejecutar';
  const rateRow = (count: number | undefined, of: number | undefined): string => (count === undefined || of === undefined ? pending : `${percent(count, of)} (${fmtN(count)} de ${fmtN(of)})`);
  const adjOf = (key: string) => acceptance.adjustments.filter((a) => a.key === key).map((a) => a.reason).join('; ') || null;
  const effective = (key: LabParamKey): { text: string; note?: string } => {
    switch (key) {
      case 'dataSource': return { text: p.dataSource === 'base-v1' ? 'ocho registros fijos' : 'datos generados' };
      case 'seed': return { text: prof ? `${p.seed} (flujos derivados de la semilla)` : pending };
      case 'records': return { text: prof ? `${fmtN(prof.records)} generados · ${fmtN(res!.ingest.salesRows)} filas en Bronze` : pending, note: prof && res!.ingest.salesRows !== prof.records ? 'Bronze difiere de lo generado: hay entregas repetidas escritas o entregas rechazadas' : undefined };
      case 'sources': return { text: prof ? Object.entries(prof.bySource).map(([s, n]) => `${s} ${fmtN(n)}`).join(' · ') : pending };
      case 'batches': return { text: execution ? `${fmtN(execution.data.batches.length)} ${execution.data.batches.length === 1 ? 'lote' : 'lotes'} · ${execution.runs.length} ejecuciones` : pending };
      case 'nullRate': return { text: rateRow(prof?.nulls, prof?.records) };
      case 'invalidRate': return { text: prof ? `${rateRow(prof.negatives + prof.badDates, prof.records)} · ${prof.negatives} negativos, ${prof.badDates} fechas inexistentes` : pending };
      case 'deliveryDupRate': return { text: prof ? `${rateRow(prof.redeliveries, prof.events)} de eventos reenviados` : pending };
      case 'businessDupRate': return { text: rateRow(prof?.businessDuplicates, prof?.records) };
      case 'referentialErrorRate': return { text: rateRow(prof?.unknownCustomers, prof?.records) };
      case 'schemaChange': return { text: p.schemaChange === 'none' ? 'sin cambio' : p.schemaChange === 'optional-column' ? 'columna canal en todas las entregas' : 'cliente → client_id en el último lote del comercio electrónico' };
      case 'rulesVersion': return { text: sv ? sv.rulesVersion : pending };
      case 'contractVersion': return { text: cityGold ? `contratos ${[...new Set(Object.values(cityGold.manifest.contractVersions))].join(', ')}` : pending };
      case 'minRows': return { text: res ? `Silver aportó ${metricTxt(res.silver.accepted)} filas aceptadas` : pending };
      case 'maxRejectRate': return { text: res ? `tasa de rechazo observada: ${ratioTxt(res.silver.rejected, res.silver.originals)}` : pending };
      case 'rejectRateBlocking': return { text: res ? (res.gates.find((g) => g.gate === 'silver→gold')?.decision ? `gate silver→gold: ${res.gates.find((g) => g.gate === 'silver→gold')!.decision}` : 'el gate silver→gold no llegó a evaluarse') : pending };
      case 'minCoverage': return { text: res ? `cobertura observada: ${ratioTxt(res.silver.accepted, res.silver.originals)}` : pending };
      case 'minSourceCoverage': return { text: res ? (cityGold?.completeness?.sourceCoverage != null ? `cobertura de fuentes observada: ${cityGold.completeness.sourceCoverage.toFixed(2).replace('.', ',')}` : 'no disponible: la ejecución no llegó a medirla') : pending };
      case 'policy': return { text: sv ? sv.policy : pending };
      case 'idempotent': return { text: res ? `${fmtN(res.ingest.duplicateDeliveries)} reentregas absorbidas · ${fmtN(res.ingest.salesRows)} filas en Bronze` : pending };
      case 'writeMode': return { text: sv ? sv.writeMode : pending };
      case 'publication': return { text: res?.published ? (res.published.complete === false ? 'la publicación vigente está rotulada incompleta' : 'la publicación vigente es completa') : res ? 'sin publicación vigente' : pending };
      case 'reprocess': return { text: execution ? (p.reprocess ? 'se reprocesó desde Bronze con cat-v2' : 'sin reprocesamiento') : pending };
      case 'incidents': return { text: execution ? (p.incidents.length ? `${p.incidents.join(', ')} aplicados` : 'ninguno') : pending };
      case 'retry': return { text: execution ? (p.retry ? 'se ejecutó un reintento' : 'sin reintento') : pending };
    }
  };
  return LAB_PARAMS.map((spec): LabTableRow => {
    const raw = Object.prototype.hasOwnProperty.call(acceptance.requested, spec.key) ? acceptance.requested[spec.key] : undefined;
    const acc = accText(spec, p[spec.key]);
    const eff = effective(spec.key);
    const adj = adjOf(spec.key);
    return { key: spec.key, label: spec.label, group: spec.group, requested: showValue(raw), accepted: acc, effective: eff.text, adjusted: adj !== null, adjustment: adj, note: eff.note ?? null };
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Presets
// ---------------------------------------------------------------------------------------------------------------

export interface LabPreset { readonly id: string; readonly label: string; readonly description: string; readonly params: Partial<LabParams> }
/**
 * Presets. «Escenario base» usa los ocho registros FIJOS de la especificación (v1) y el mismo camino de ejecución que el resto
 * (280.000 con reject-affected): el generador paramétrico no puede reproducir esos importes exactos con una semilla, así que el
 * preset lo declara y fija los datos en lugar de simular que los genera.
 */
export const LAB_PRESETS: readonly LabPreset[] = [
  { id: 'base', label: 'Escenario base v1', description: 'Los ocho registros de la especificación (datos fijos, no generados): el mismo camino de ejecución con la política por registro.', params: { dataSource: 'base-v1' } },
  { id: 'base-strict', label: 'Escenario base con block-all', description: 'Los mismos ocho registros con la política todo o nada.', params: { dataSource: 'base-v1', policy: 'block-all' } },
  { id: 'clean', label: 'Datos limpios', description: 'Cuarenta registros sin defectos: todo avanza.', params: { dataSource: 'generated', records: 40, nullRate: 0, invalidRate: 0, deliveryDupRate: 0, businessDupRate: 0, referentialErrorRate: 0 } },
  { id: 'dirty', label: 'Datos con defectos', description: 'Doscientos registros con nulos, inválidos, duplicados y errores referenciales.', params: { dataSource: 'generated', records: 200, nullRate: 0.1, invalidRate: 0.15, deliveryDupRate: 0.2, businessDupRate: 0.1, referentialErrorRate: 0.1 } },
  { id: 'append-risk', label: 'Reentregas entre lotes', description: 'Tres lotes con reenvíos: compare idempotente y no idempotente, merge y append.', params: { dataSource: 'generated', records: 120, batches: 3, nullRate: 0, invalidRate: 0, deliveryDupRate: 0.5, businessDupRate: 0, referentialErrorRate: 0, idempotent: false, writeMode: 'append' } },
  { id: 'catalog', label: 'Catálogo desactualizado', description: 'Clientes ausentes del catálogo y reprocesamiento con el catálogo nuevo.', params: { dataSource: 'generated', records: 60, nullRate: 0, invalidRate: 0, deliveryDupRate: 0, businessDupRate: 0, referentialErrorRate: 0.3, reprocess: true } },
];

// ---------------------------------------------------------------------------------------------------------------
// Hipótesis
// ---------------------------------------------------------------------------------------------------------------

/** Hipótesis registrada ANTES de ejecutar: válidas (aceptadas), total publicado (`null` = «no se publica un total») y decisión del gate bronze→silver. */
export interface LabHypothesis {
  readonly accepted: number;
  readonly total: number | null;
  readonly gate: GateOutcome;
}
export interface LabHypothesisCheck {
  readonly accepted: { readonly predicted: number; readonly observed: Metric; readonly ok: boolean | null };
  readonly total: { readonly predicted: number | null; readonly observed: Metric; readonly ok: boolean | null };
  readonly gate: { readonly predicted: GateOutcome; readonly observed: GateOutcome | null; readonly ok: boolean | null };
}

/**
 * Compara la hipótesis con lo que produjo el motor. «Total publicado» es el de la publicación vigente al terminar. Si el
 * resultado no está disponible, la comparación es indeterminada (`ok: null`), nunca un acierto ni un error por 0.
 */
export function labCheckHypothesis(h: LabHypothesis, r: LabResult): LabHypothesisCheck {
  const totalObs: Metric = r.published ? r.published.total : unavailable('No hay una publicación vigente');
  return {
    accepted: { predicted: h.accepted, observed: r.silver.accepted, ok: r.silver.accepted.value === null ? null : r.silver.accepted.value === h.accepted },
    total: { predicted: h.total, observed: totalObs, ok: h.total === null ? totalObs.value === null : totalObs.value === null ? false : totalObs.value === h.total },
    gate: { predicted: h.gate, observed: r.silver.gate, ok: r.silver.gate === null ? null : r.silver.gate === h.gate },
  };
}
