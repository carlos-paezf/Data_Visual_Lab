import { stateAt, tableOf, sourceOf } from './catalog';
import { DEFAULT_COST, transferBytes } from './execute';
import { join, project, unionAll, type JoinType } from './operators';
import { FED } from './planner';
import { IvfError, type Capabilities, type Catalog, type CostModel, type JoinStrategy, type Query, type Relation, type Row, type Value } from './types';

/**
 * Visualizador de joins distribuidos (§14). Puro y determinista.
 *
 * Dadas dos relaciones con ubicación (sistema), claves, tipo de join y estrategia, calcula las transferencias, dónde
 * corre el join, el resultado y las estadísticas de cardinalidad. El resultado de TODA estrategia es el de `join()`
 * de `operators.ts` (mismas columnas y mismas filas). Solo cambia el orden en `broadcast` y `repartition`, que
 * devuelven las filas partición por partición.
 *
 * Simplificaciones declaradas:
 * - Las relaciones de entrada ya vienen proyectadas a las columnas necesarias; `totalColumns` (por defecto, todas las
 *   columnas de la relación) fija el ancho proporcional de la fila de origen, igual que el motor (`transferBytes`).
 * - Los bytes de un resultado de join se extrapolan con el ancho por columna de la tabla grande.
 * - `ship-small` no es un «broadcast join» real: solo mueve la tabla pequeña a la ubicación de la grande.
 * - `broadcast` y `repartition` son variantes ilustrativas: los «trabajadores» son particiones lógicas dentro del
 *   motor federado; no hay un ejecutor distribuido real. Sus movimientos internos se cuentan aparte (`scope: 'internal'`).
 * - La latencia usa el modelo lineal del motor (latencia de red por solicitud + bytes / ancho de banda) y suma los
 *   pasos en secuencia (cota superior, sin paralelismo).
 */

export type DistJoinStrategy = JoinStrategy | 'broadcast' | 'repartition';
export const DIST_STRATEGIES: readonly DistJoinStrategy[] = ['centralized', 'ship-small', 'semi-join', 'delegated', 'broadcast', 'repartition'];

/** Una relación y el sistema donde vive, con lo que ese sistema sabe hacer. */
export interface Endpoint {
  /** Id del sistema («crm», «ecommerce», «fed»…). */
  system: string;
  name: string;
  relation: Relation;
  capabilities: Capabilities;
  /** Bytes de una fila completa de la tabla de origen. */
  rowBytes: number;
  /** Columnas de la tabla de origen (por defecto, las de `relation`). */
  totalColumns?: number;
}

export interface JoinInput {
  left: Endpoint;
  right: Endpoint;
  leftKey: string;
  rightKey: string;
  type: JoinType;
  strategy: DistJoinStrategy;
  /** Particiones P de `broadcast` y `repartition` (entero 1..64, por defecto 4). */
  partitions?: number;
  /** Sistema del motor federado (por defecto «fed»). */
  engine?: string;
  /**
   * Semi-join contra una fuente que solo admite `=`: claves por solicitud. 1 = una solicitud por clave (por defecto).
   * Un valor mayor supone que la API acepta un lote de claves (supuesto declarado).
   */
  lookupBatch?: number;
  cost?: CostModel;
}

export interface JoinTransfer {
  step: number;
  what: string;
  from: string;
  to: string;
  rows: number;
  columns: number;
  columnNames: readonly string[];
  bytes: number;
  /** Solicitudes (ida y vuelta) que paga esta transferencia. */
  requests: number;
  /** `external`: cruza la red entre sistemas; `internal`: dentro del motor (broadcast/repartition). */
  scope: 'external' | 'internal';
  ms: number;
}

export interface KeyStat { key: Value; leftRows: number; rightRows: number; resultRows: number }

export type CardinalityKind = '1:1' | '1:N' | 'N:1' | 'N:M' | 'none';

export interface CardinalityStats {
  leftRows: number;
  rightRows: number;
  resultRows: number;
  /** Filas izquierdas / derechas con al menos una pareja. */
  matchedLeft: number;
  matchedRight: number;
  /** Filas con clave no nula y sin pareja en el otro lado. */
  orphansLeft: number;
  orphansRight: number;
  nullKeysLeft: number;
  nullKeysRight: number;
  distinctKeysLeft: number;
  distinctKeysRight: number;
  /** Claves no nulas repetidas en cada lado. */
  duplicateKeysLeft: number;
  duplicateKeysRight: number;
  /** Mayor multiplicidad de una clave con pareja, por lado. */
  maxLeftPerKey: number;
  maxRightPerKey: number;
  cardinality: CardinalityKind;
  /** Filas resultantes / filas izquierdas (> 1 = el join multiplica). */
  fanOut: number;
  /** Por clave, en orden de primera aparición (izquierda y luego solo-derecha). `key: null` agrupa las claves nulas. */
  perKey: readonly KeyStat[];
}

/** Evidencia de la multiplicación: qué fila izquierda se emparejó con qué fila derecha (índices en las entradas). */
export interface MatchPair {
  leftIndex: number;
  /** null = fila izquierda sin pareja (LEFT JOIN la conserva con NULL). */
  rightIndex: number | null;
  key: Value;
  left: Row;
  right: Row | null;
}

export interface PartitionInfo { index: number; leftRows: number; rightRows: number; resultRows: number }

export interface JoinOutcome {
  requested: DistJoinStrategy;
  /** Estrategia realmente aplicada: puede ser `centralized` si la pedida no se puede (con motivo). */
  used: DistJoinStrategy;
  fallback: { from: DistJoinStrategy; to: DistJoinStrategy; reason: string } | null;
  /** Sistema donde corre el join. */
  joinSystem: string;
  transfers: readonly JoinTransfer[];
  totals: { externalBytes: number; externalRows: number; internalBytes: number; requests: number; estimatedMs: number };
  result: Relation;
  stats: CardinalityStats;
  pairs: readonly MatchPair[];
  /** Solo broadcast y repartition. */
  partitions: readonly PartitionInfo[] | null;
  notes: readonly string[];
}

/* ---------- utilidades ---------- */

/** FNV-1a de 32 bits sobre `tipo:valor`: determinista y sin dependencias. */
export function hashKey(v: Value): number {
  const s = `${typeof v}:${String(v)}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}
/** Partición de una clave. Las claves NULL (que nunca emparejan) van a la partición 0 para no perderse en LEFT JOIN. */
export const partitionOf = (v: Value, p: number): number => (v === null ? 0 : hashKey(v) % p);

const typeOfKey = (e: Endpoint, key: string) => {
  const c = e.relation.columns.find((x) => x.name === key);
  if (!c) throw new IvfError('unknown-column', `La columna «${key}» no existe en ${e.name} (${e.relation.columns.map((x) => x.name).join(', ')}).`);
  return c.type;
};

const totalCols = (e: Endpoint) => e.totalColumns ?? e.relation.columns.length;
const relOf = (rows: readonly Row[], like: Relation): Relation => ({ columns: like.columns, rows });
const keyOfRow = (r: Row, k: string): Value => r[k] ?? null;

/** Bytes de un resultado de join: ancho por columna de la tabla de referencia, sin el tope de `transferBytes`. */
const resultBytes = (rel: Relation, e: Endpoint): number =>
  rel.rows.length ? rel.rows.length * Math.round((e.rowBytes * rel.columns.length) / Math.max(1, totalCols(e))) : 0;

/* ---------- estadísticas y evidencia ---------- */

export function cardinalityStats(left: Relation, right: Relation, leftKey: string, rightKey: string, type: JoinType, result?: Relation): CardinalityStats {
  const lc = new Map<Value, number>();
  const rc = new Map<Value, number>();
  let nullL = 0;
  let nullR = 0;
  for (const r of left.rows) { const k = keyOfRow(r, leftKey); if (k === null) nullL++; else lc.set(k, (lc.get(k) ?? 0) + 1); }
  for (const r of right.rows) { const k = keyOfRow(r, rightKey); if (k === null) nullR++; else rc.set(k, (rc.get(k) ?? 0) + 1); }
  let matchedLeft = 0;
  let matchedRight = 0;
  let orphansLeft = 0;
  let orphansRight = 0;
  let maxL = 0;
  let maxR = 0;
  for (const [k, n] of lc) { if (rc.has(k)) { matchedLeft += n; maxL = Math.max(maxL, n); } else orphansLeft += n; }
  for (const [k, n] of rc) { if (lc.has(k)) { matchedRight += n; maxR = Math.max(maxR, n); } else orphansRight += n; }
  const perKey: KeyStat[] = [];
  const resultFor = (l: number, r: number) => (type === 'inner' ? l * r : l * Math.max(r, 1));
  for (const [k, n] of lc) perKey.push({ key: k, leftRows: n, rightRows: rc.get(k) ?? 0, resultRows: resultFor(n, rc.get(k) ?? 0) });
  for (const [k, n] of rc) if (!lc.has(k)) perKey.push({ key: k, leftRows: 0, rightRows: n, resultRows: 0 });
  if (nullL || nullR) perKey.push({ key: null, leftRows: nullL, rightRows: nullR, resultRows: type === 'left' ? nullL : 0 });
  const resultRows = result ? result.rows.length : perKey.reduce((a, s) => a + s.resultRows, 0);
  const cardinality: CardinalityKind = maxL === 0 ? 'none' : maxL === 1 && maxR === 1 ? '1:1' : maxL === 1 ? '1:N' : maxR === 1 ? 'N:1' : 'N:M';
  return {
    leftRows: left.rows.length, rightRows: right.rows.length, resultRows,
    matchedLeft, matchedRight, orphansLeft, orphansRight, nullKeysLeft: nullL, nullKeysRight: nullR,
    distinctKeysLeft: lc.size, distinctKeysRight: rc.size,
    duplicateKeysLeft: [...lc.values()].filter((n) => n > 1).length, duplicateKeysRight: [...rc.values()].filter((n) => n > 1).length,
    maxLeftPerKey: maxL, maxRightPerKey: maxR, cardinality,
    fanOut: left.rows.length ? resultRows / left.rows.length : 0,
    perKey,
  };
}

/** Pares de filas emparejadas, en el mismo orden que produce `join()`. */
export function matchPairs(left: Relation, right: Relation, leftKey: string, rightKey: string, type: JoinType): MatchPair[] {
  const index = new Map<Value, number[]>();
  right.rows.forEach((r, i) => { const k = keyOfRow(r, rightKey); if (k !== null) index.set(k, [...(index.get(k) ?? []), i]); });
  const pairs: MatchPair[] = [];
  left.rows.forEach((l, li) => {
    const k = keyOfRow(l, leftKey);
    const hits = k === null ? undefined : index.get(k);
    if (hits) for (const ri of hits) pairs.push({ leftIndex: li, rightIndex: ri, key: k, left: l, right: right.rows[ri] });
    else if (type === 'left') pairs.push({ leftIndex: li, rightIndex: null, key: k, left: l, right: null });
  });
  return pairs;
}

/* ---------- estrategias ---------- */

interface Ctx {
  input: JoinInput;
  engine: string;
  cost: CostModel;
  transfers: JoinTransfer[];
  notes: string[];
}

function addTransfer(c: Ctx, t: Omit<JoinTransfer, 'step' | 'columns' | 'ms'> & { rel: Relation }) {
  const { rel, ...rest } = t;
  const ms = rest.requests * c.cost.netLatencyMs + rest.bytes / c.cost.bytesPerMs;
  c.transfers.push({ ...rest, step: c.transfers.length + 1, columns: rel.columns.length, ms: Math.round(ms * 1000) / 1000 });
}

/** Mueve una relación de su sistema al destino (no hace nada si ya está allí). */
function ship(c: Ctx, e: Endpoint, rel: Relation, to: string, what: string, requests = 1) {
  if (e.system === to) return;
  addTransfer(c, {
    what, from: e.system, to, rows: rel.rows.length, columnNames: rel.columns.map((x) => x.name),
    bytes: transferBytes(rel, e.rowBytes, totalCols(e)), requests, scope: 'external', rel,
  });
}

interface Applied {
  used: DistJoinStrategy;
  joinSystem: string;
  result: Relation;
  partitions: PartitionInfo[] | null;
  fallback?: JoinOutcome['fallback'];
}

function centralized(c: Ctx): Applied {
  const { left, right, leftKey, rightKey, type } = c.input;
  ship(c, left, left.relation, c.engine, `${left.name} completa`);
  ship(c, right, right.relation, c.engine, `${right.name} completa`);
  c.notes.push(`Ambas relaciones viajan al motor federado y allí corre el ${type.toUpperCase()} JOIN.`);
  return { used: 'centralized', joinSystem: c.engine, result: join(left.relation, right.relation, type, leftKey, rightKey), partitions: null };
}

function fallbackTo(c: Ctx, from: DistJoinStrategy, reason: string): Applied {
  c.notes.push(`${from} no es posible aquí: ${reason} Se aplica «centralized».`);
  const p = centralized(c);
  return { ...p, fallback: { from, to: 'centralized', reason } };
}

function shipSmall(c: Ctx): Applied {
  const { left, right, leftKey, rightKey, type } = c.input;
  // Se mueve la relación con menos filas; en empate, la derecha (la dimensión).
  const smallIsLeft = left.relation.rows.length < right.relation.rows.length;
  const small = smallIsLeft ? left : right;
  const big = smallIsLeft ? right : left;
  if (big.system === c.engine) {
    ship(c, small, small.relation, c.engine, `${small.name} (la pequeña) hacia ${big.system}`);
    c.notes.push(`La relación grande (${big.name}) ya está en el motor: la pequeña (${small.name}) viaja hasta allí y el join corre en el motor.`);
    return { used: 'ship-small', joinSystem: c.engine, result: join(left.relation, right.relation, type, leftKey, rightKey), partitions: null };
  }
  if (!big.capabilities.join) {
    return fallbackTo(c, 'ship-small', `${big.name} no declara capacidad de join en origen, así que la tabla pequeña no puede viajar hasta ella.`);
  }
  ship(c, small, small.relation, big.system, `${small.name} (la pequeña) hacia ${big.name}`);
  const result = join(left.relation, right.relation, type, leftKey, rightKey);
  addTransfer(c, {
    what: 'resultado del join hacia el motor federado', from: big.system, to: c.engine, rows: result.rows.length,
    columnNames: result.columns.map((x) => x.name), bytes: resultBytes(result, big), requests: 1, scope: 'external', rel: result,
  });
  c.notes.push(`La tabla pequeña (${small.name}, ${small.relation.rows.length} filas) viaja a ${big.system}, donde corre el join; el resultado vuelve al motor. No es un «broadcast join» real: solo mueve una tabla a la ubicación de la otra.`);
  return { used: 'ship-small', joinSystem: big.system, result, partitions: null };
}

function semiJoin(c: Ctx): Applied {
  const { left, right, leftKey, rightKey, type } = c.input;
  // LEFT JOIN: solo se puede reducir la derecha (filtrar la izquierda perdería filas sin pareja).
  // INNER: se reduce la relación con más filas con las claves de la otra (empate: la derecha).
  const reduceRight = type === 'left' || right.relation.rows.length >= left.relation.rows.length;
  const reduced = reduceRight ? right : left;
  const keys = reduceRight ? left : right;
  const reducedKey = reduceRight ? rightKey : leftKey;
  const keysKey = reduceRight ? leftKey : rightKey;
  if (reduced.system === c.engine) return fallbackTo(c, 'semi-join', `${reduced.name} ya está en el motor federado: no hay nada que filtrar en origen.`);
  const cap = reduced.capabilities;
  if (!cap.predicate || !cap.ops.includes('=')) return fallbackTo(c, 'semi-join', `${reduced.name} no admite filtros por igualdad en origen.`);

  ship(c, keys, keys.relation, c.engine, `${keys.name} completa`);
  const distinct: Value[] = [];
  const seen = new Set<Value>();
  for (const r of keys.relation.rows) { const k = keyOfRow(r, keysKey); if (k !== null && !seen.has(k)) { seen.add(k); distinct.push(k); } }
  const keyCol = keys.relation.columns.find((x) => x.name === keysKey)!;
  const keyRel: Relation = { columns: [{ name: reducedKey, type: keyCol.type }], rows: distinct.map((k) => ({ [reducedKey]: k })) };
  const onlyEq = cap.ops.length === 1;
  const batch = Math.max(1, Math.floor(c.input.lookupBatch ?? 1));
  const requests = onlyEq ? Math.max(1, Math.ceil(distinct.length / batch)) : 1;
  addTransfer(c, {
    what: `claves distintas de ${keys.name}`, from: c.engine, to: reduced.system, rows: distinct.length,
    columnNames: [reducedKey], bytes: transferBytes(keyRel, reduced.rowBytes, totalCols(reduced)), requests, scope: 'external', rel: keyRel,
  });
  const keep = reduced.relation.rows.filter((r) => { const k = keyOfRow(r, reducedKey); return k !== null && seen.has(k); });
  const matching = relOf(keep, reduced.relation);
  ship(c, reduced, matching, c.engine, `filas de ${reduced.name} que coinciden`, 0);

  c.notes.push(`Viajan primero ${distinct.length} claves distintas (no las filas); ${reduced.name} filtra en origen y solo viajan ${keep.length} de sus ${reduced.relation.rows.length} filas.`);
  if (onlyEq) {
    c.notes.push(batch === 1
      ? `${reduced.name} solo admite «=»: se modela una solicitud por clave (${requests} solicitudes, cada una paga la latencia de red).`
      : `${reduced.name} solo admite «=»: se supone que la API acepta lotes de ${batch} claves (${requests} solicitudes).`);
  } else c.notes.push(`${reduced.name} admite varios operadores: se modela una sola solicitud con la lista de claves.`);
  const l = reduceRight ? left.relation : matching;
  const r = reduceRight ? matching : right.relation;
  return { used: 'semi-join', joinSystem: c.engine, result: join(l, r, type, leftKey, rightKey), partitions: null };
}

function delegated(c: Ctx): Applied {
  const { left, right, leftKey, rightKey, type } = c.input;
  if (left.system !== right.system) return fallbackTo(c, 'delegated', `${left.name} y ${right.name} viven en sistemas distintos (${left.system} y ${right.system}).`);
  if (left.system === c.engine) return fallbackTo(c, 'delegated', 'ambas relaciones ya están en el motor federado: no hay nada que delegar.');
  if (!left.capabilities.join) return fallbackTo(c, 'delegated', `${left.system} no declara capacidad de join en origen.`);
  const result = join(left.relation, right.relation, type, leftKey, rightKey);
  addTransfer(c, {
    what: 'resultado del join hacia el motor federado', from: left.system, to: c.engine, rows: result.rows.length,
    columnNames: result.columns.map((x) => x.name), bytes: resultBytes(result, left), requests: 1, scope: 'external', rel: result,
  });
  c.notes.push(`El join corre dentro de ${left.system}: solo viaja el resultado (${result.rows.length} filas).`);
  return { used: 'delegated', joinSystem: left.system, result, partitions: null };
}

function checkPartitions(p: number | undefined): number {
  const n = p ?? 4;
  if (!Number.isInteger(n) || n < 1 || n > 64) throw new IvfError('bad-partitions', `El número de particiones debe ser un entero entre 1 y 64 (recibido: ${String(p)}).`);
  return n;
}

function broadcast(c: Ctx): Applied {
  const { left, right, leftKey, rightKey, type } = c.input;
  const P = checkPartitions(c.input.partitions);
  ship(c, left, left.relation, c.engine, `${left.name} completa`);
  ship(c, right, right.relation, c.engine, `${right.name} completa`);
  // LEFT JOIN: se difunde la derecha (difundir la izquierda duplicaría sus filas sin pareja). INNER: la menor.
  const castRight = type === 'left' || right.relation.rows.length <= left.relation.rows.length;
  const cast = castRight ? right : left;
  const part = castRight ? left : right;
  addTransfer(c, {
    what: `${cast.name} difundida a ${P} particiones (${P} copias)`, from: c.engine, to: `${c.engine}:particiones`, rows: cast.relation.rows.length * P,
    columnNames: cast.relation.columns.map((x) => x.name), bytes: P * transferBytes(cast.relation, cast.rowBytes, totalCols(cast)), requests: 1,
    scope: 'internal', rel: cast.relation,
  });
  const buckets: Row[][] = Array.from({ length: P }, () => []);
  part.relation.rows.forEach((r, i) => buckets[i % P].push(r));
  const partials: Relation[] = buckets.map((rows) => {
    const p = relOf(rows, part.relation);
    return castRight ? join(p, right.relation, type, leftKey, rightKey) : join(left.relation, p, type, leftKey, rightKey);
  });
  const info = partials.map((rel, i): PartitionInfo => ({
    index: i, leftRows: castRight ? buckets[i].length : left.relation.rows.length, rightRows: castRight ? right.relation.rows.length : buckets[i].length, resultRows: rel.rows.length,
  }));
  c.notes.push(`Variante ilustrativa: ${cast.name} (${cast.relation.rows.length} filas) se copia a ${P} particiones y ${part.name} se reparte por posición (fila i → partición i mod ${P}). Cada partición hace su join y la unión de los resultados es igual al join centralizado.`);
  return { used: 'broadcast', joinSystem: c.engine, result: unionAll(partials), partitions: info };
}

function repartition(c: Ctx): Applied {
  const { left, right, leftKey, rightKey, type } = c.input;
  const P = checkPartitions(c.input.partitions);
  ship(c, left, left.relation, c.engine, `${left.name} completa`);
  ship(c, right, right.relation, c.engine, `${right.name} completa`);
  for (const e of [left, right]) {
    addTransfer(c, {
      what: `${e.name} repartida por hash de la clave en ${P} particiones`, from: c.engine, to: `${c.engine}:particiones`, rows: e.relation.rows.length,
      columnNames: e.relation.columns.map((x) => x.name), bytes: transferBytes(e.relation, e.rowBytes, totalCols(e)), requests: 1, scope: 'internal', rel: e.relation,
    });
  }
  const lb: Row[][] = Array.from({ length: P }, () => []);
  const rb: Row[][] = Array.from({ length: P }, () => []);
  for (const r of left.relation.rows) lb[partitionOf(keyOfRow(r, leftKey), P)].push(r);
  for (const r of right.relation.rows) rb[partitionOf(keyOfRow(r, rightKey), P)].push(r);
  const partials = lb.map((rows, i) => join(relOf(rows, left.relation), relOf(rb[i], right.relation), type, leftKey, rightKey));
  const info = partials.map((rel, i): PartitionInfo => ({ index: i, leftRows: lb[i].length, rightRows: rb[i].length, resultRows: rel.rows.length }));
  c.notes.push(`Variante ilustrativa: ambas relaciones se reparten por hash de la clave en ${P} particiones; las mismas claves caen en la misma partición, cada una hace su join y la unión es igual al join centralizado. Se cuenta como movimiento interno la relación completa (cota superior).`);
  return { used: 'repartition', joinSystem: c.engine, result: unionAll(partials), partitions: info };
}

/** Valida tipos de clave: error explícito, sin conversiones silenciosas. */
function validate(input: JoinInput) {
  const lt = typeOfKey(input.left, input.leftKey);
  const rt = typeOfKey(input.right, input.rightKey);
  if (lt !== rt) {
    throw new IvfError('incompatible-types', `Clave de join incompatible: ${input.leftKey} (${lt}) frente a ${input.rightKey} (${rt}). No se convierte en silencio.`);
  }
}

export function planJoin(input: JoinInput): JoinOutcome {
  validate(input);
  const c: Ctx = { input, engine: input.engine ?? FED, cost: input.cost ?? DEFAULT_COST, transfers: [], notes: [] };
  let p: Applied;
  switch (input.strategy) {
    case 'centralized': p = centralized(c); break;
    case 'ship-small': p = shipSmall(c); break;
    case 'semi-join': p = semiJoin(c); break;
    case 'delegated': p = delegated(c); break;
    case 'broadcast': p = broadcast(c); break;
    case 'repartition': p = repartition(c); break;
    default: throw new IvfError('bad-strategy', `Estrategia de join desconocida: ${String(input.strategy)}`);
  }
  const { left, right, leftKey, rightKey, type } = input;
  const external = c.transfers.filter((t) => t.scope === 'external');
  return {
    requested: input.strategy, used: p.used, fallback: p.fallback ?? null, joinSystem: p.joinSystem,
    transfers: c.transfers,
    totals: {
      externalBytes: external.reduce((a, t) => a + t.bytes, 0), externalRows: external.reduce((a, t) => a + t.rows, 0),
      internalBytes: c.transfers.filter((t) => t.scope === 'internal').reduce((a, t) => a + t.bytes, 0),
      requests: c.transfers.reduce((a, t) => a + t.requests, 0),
      estimatedMs: Math.round(c.transfers.reduce((a, t) => a + t.ms, 0) * 1000) / 1000,
    },
    result: p.result,
    stats: cardinalityStats(left.relation, right.relation, leftKey, rightKey, type, p.result),
    pairs: matchPairs(left.relation, right.relation, leftKey, rightKey, type),
    partitions: p.partitions,
    notes: c.notes,
  };
}

/** Todas las estrategias sobre la misma entrada, para compararlas lado a lado. */
export function compareJoinStrategies(base: Omit<JoinInput, 'strategy'>): JoinOutcome[] {
  return DIST_STRATEGIES.map((strategy) => planJoin({ ...base, strategy }));
}

/* ---------- entradas desde el catálogo y casos con nombre ---------- */

const FULL_CAPS: Capabilities = { predicate: true, projection: true, aggregation: true, join: true, ops: ['=', '!=', '>', '>=', '<', '<='] };

/**
 * Entradas de join (sin estrategia) desde una consulta tipada y el catálogo en el instante `at`.
 * Izquierda: UNION ALL canónico de los hechos, ya consolidado en el motor federado (sus transferencias no se cuentan
 * aquí). Derecha: la dimensión con nombres canónicos, ubicada en su fuente.
 * `extraDimRows` añade filas canónicas a la dimensión (p. ej., un C01 duplicado) sin tocar el catálogo.
 */
export function catalogJoinInput(catalog: Catalog, q: Query, opts: { at?: number; extraDimRows?: readonly Row[] } = {}): Omit<JoinInput, 'strategy'> {
  if (!q.dimension || !q.join) throw new IvfError('bad-query', 'La consulta no tiene join.');
  const sources = stateAt(catalog, opts.at ?? 0);
  const rel = (source: string, table: string, map: Readonly<Record<string, string>>): Relation => {
    const t = tableOf(sourceOf({ sources, events: [] }, source), table);
    return project({ columns: t.columns, rows: t.rows }, Object.entries(map).map(([as, from]) => ({ from, as })));
  };
  const facts = unionAll(q.facts.map((f) => rel(f.source, f.table, f.map)));
  const dsrc = sourceOf({ sources, events: [] }, q.dimension.source);
  const dtable = tableOf(dsrc, q.dimension.table);
  const dim = rel(q.dimension.source, q.dimension.table, q.dimension.map);
  const dimension: Relation = opts.extraDimRows?.length ? { columns: dim.columns, rows: [...dim.rows, ...opts.extraDimRows] } : dim;
  return {
    left: { system: FED, name: 'hechos (UNION ALL)', relation: facts, capabilities: FULL_CAPS, rowBytes: 100 },
    right: { system: dsrc.id, name: dsrc.name, relation: dimension, capabilities: dsrc.capabilities, rowBytes: dsrc.rowBytes, totalColumns: dtable.columns.length },
    leftKey: q.join.factKey, rightKey: q.join.dimKey, type: q.join.type,
  };
}

/** Fila extra del CRM: C01 repetido (clave duplicada del encargo). */
export const DUPLICATE_C01: Row = { customer_id: 'C01', city: 'Bogotá' };

export interface JoinCase {
  id: string;
  title: string;
  description: string;
  left: Relation;
  right: Relation;
  leftKey: string;
  rightKey: string;
}

const S = (name: string) => ({ name, type: 'string' as const });
const N = (name: string) => ({ name, type: 'number' as const });
const mkFacts = (rows: readonly [string, string | null, number][]): Relation => ({ columns: [S('id'), S('cust'), N('amount')], rows: rows.map(([id, cust, amount]) => ({ id, cust, amount })) });
const mkDim = (rows: readonly [string | null, string][]): Relation => ({ columns: [S('cust'), S('city')], rows: rows.map(([cust, city]) => ({ cust, city })) });

/** Casos con nombre para el visualizador y las pruebas. */
export function joinCases(): JoinCase[] {
  const base = { leftKey: 'cust', rightKey: 'cust' };
  return [
    {
      id: '1:1', title: 'Uno a uno', description: 'Cada clave aparece una vez en cada lado.', ...base,
      left: mkFacts([['a', 'C1', 10], ['b', 'C2', 20], ['c', 'C3', 30]]), right: mkDim([['C1', 'Bogotá'], ['C2', 'Cali'], ['C3', 'Medellín']]),
    },
    {
      id: '1:N', title: 'Uno a muchos', description: 'Una fila izquierda con varias parejas a la derecha: el join multiplica la fila.', ...base,
      left: mkFacts([['a', 'C1', 10], ['b', 'C2', 20]]), right: { columns: [S('cust'), S('city')], rows: [{ cust: 'C1', city: 'Bogotá' }, { cust: 'C1', city: 'Soacha' }, { cust: 'C2', city: 'Cali' }] },
    },
    {
      id: 'N:M', title: 'Muchos a muchos', description: 'Claves repetidas en ambos lados: filas por clave = izquierda × derecha.', ...base,
      left: mkFacts([['a', 'C1', 10], ['b', 'C1', 20], ['c', 'C2', 30]]), right: mkDim([['C1', 'Bogotá'], ['C1', 'Soacha'], ['C1', 'Chía'], ['C2', 'Cali']]),
    },
    {
      id: 'claves-nulas', title: 'Claves nulas', description: 'Una clave NULL nunca encuentra pareja, ni siquiera con otra clave NULL.', ...base,
      left: mkFacts([['a', 'C1', 10], ['b', null, 20], ['c', null, 30]]), right: mkDim([['C1', 'Bogotá'], [null, 'Sin ciudad']]),
    },
    {
      id: 'claves-duplicadas', title: 'Claves duplicadas', description: 'La dimensión repite C1: las ventas de C1 se cuentan dos veces.', ...base,
      left: mkFacts([['a', 'C1', 100], ['b', 'C2', 50], ['c', 'C1', 75]]), right: mkDim([['C1', 'Bogotá'], ['C1', 'Bogotá'], ['C2', 'Cali']]),
    },
    {
      id: 'huerfanos', title: 'Huérfanos', description: 'Filas sin pareja en cada lado: LEFT las conserva con NULL; INNER las descarta.', ...base,
      left: mkFacts([['a', 'C1', 10], ['b', 'C99', 20]]), right: mkDim([['C1', 'Bogotá'], ['C7', 'Pasto']]),
    },
    {
      id: 'tipos-incompatibles', title: 'Tipos incompatibles', description: 'Clave numérica frente a clave de texto: error explícito, sin conversión silenciosa.', leftKey: 'cust', rightKey: 'cust',
      left: { columns: [N('cust'), N('amount')], rows: [{ cust: 1, amount: 10 }, { cust: 2, amount: 20 }] }, right: mkDim([['1', 'Bogotá'], ['2', 'Cali']]),
    },
  ];
}

/** Endpoints para un caso con nombre: la izquierda y la derecha en fuentes distintas con capacidades completas. */
export function caseInput(c: JoinCase, type: JoinType, strategy: DistJoinStrategy, over: Partial<JoinInput> = {}): JoinInput {
  return {
    left: { system: 'src-a', name: 'A', relation: c.left, capabilities: FULL_CAPS, rowBytes: 100 },
    right: { system: 'src-b', name: 'B', relation: c.right, capabilities: FULL_CAPS, rowBytes: 100 },
    leftKey: c.leftKey, rightKey: c.rightKey, type, strategy, ...over,
  };
}


