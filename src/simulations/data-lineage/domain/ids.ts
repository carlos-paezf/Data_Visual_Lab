/**
 * Identificadores deterministas (I17): formateadores, analizadores y selector de fila.
 *
 * Invariante: para toda entrada válida `parse(format(x)) = x`, y para toda cadena `s` que el analizador acepta,
 * `format(parse(s)) = s` (la forma textual es canónica: sin ceros a la izquierda, sin espacios).
 *
 * Los formateadores LANZAN `RangeError` ante una entrada estructuralmente inválida (error de programación; mensaje
 * genérico, sin eco del valor). Los analizadores NUNCA lanzan: devuelven `null`. El motor valida la configuración
 * antes de formatear (`isValidColumnName`, `isValidToken`…), por lo que `runPipeline` sigue sin lanzar.
 *
 *   tbl:<dataset>                    tbl:silver.ventas
 *   col:<dataset>.<columna>          col:silver.ventas.ciudad
 *   rec:<dataset>@<v>#<ordinal>      rec:silver.ventas@2#4
 *   ver:<dataset>@<v>                ver:gold.ventas_ciudad@2      (versión de un dataset; extremos de las aristas `execution`)
 *   run:<runId>                      run:R3
 *   rule:<reglaId>@<v>               rule:importe-positivo@2
 *   dec:<opId>#<ordinal>             dec:R3/validate#4             (nodo de decisión de una fila de entrada)
 *   unk:<dataset>                    unk:raw.clientes              (centinela de lo desconocido)
 *   <from>|<kind>|<role>|<to>        EdgeId
 */
import { DATASET_IDS, EDGE_KINDS, isRoleValidForKind } from './contract';
import type { DatasetId, EdgeKind, EdgeRole, RowSel, Scalar } from './contract';
import type { EdgeId, NodeId, NodeKind, OpId, RunId, VersionRef } from './types';

/* ------------------------------------------------------------------------------------------------------------------ */
/* Tokens y números                                                                                                   */
/* ------------------------------------------------------------------------------------------------------------------ */

const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const KEBAB_RE = /^[a-z][a-z0-9-]{0,63}$/;
const COLUMN_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const POS_INT_RE = /^[1-9][0-9]{0,15}$/;
const DATASETS: ReadonlySet<string> = new Set(DATASET_IDS);

/** Token de ejecución y de proceso: alfanumérico con `_` y `-`, ≤ 64 caracteres, sin separadores de id. */
export function isValidToken(v: unknown): v is string {
  return typeof v === 'string' && TOKEN_RE.test(v);
}
/** Etiqueta de instancia de operación y id de regla: minúsculas con guiones, ≤ 64 caracteres. */
export function isValidKebab(v: unknown): v is string {
  return typeof v === 'string' && KEBAB_RE.test(v);
}
/** Nombre de columna: identificador ASCII sin puntos, ≤ 64 caracteres. */
export function isValidColumnName(v: unknown): v is string {
  return typeof v === 'string' && COLUMN_RE.test(v);
}
export function isDatasetId(v: unknown): v is DatasetId {
  return typeof v === 'string' && DATASETS.has(v);
}
/** Entero seguro ≥ 1 (versiones y ordinales). */
export function isPositiveInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isSafeInteger(v) && v >= 1;
}

function parsePositiveInt(s: string): number | null {
  if (!POS_INT_RE.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

function bad(what: string): never {
  throw new RangeError(`id inválido: ${what}`);
}
const asNode = (s: string): NodeId => s as NodeId;

/* ------------------------------------------------------------------------------------------------------------------ */
/* Ejecuciones y operaciones                                                                                          */
/* ------------------------------------------------------------------------------------------------------------------ */

/** Id de la n-ésima ejecución (n ≥ 1): `R1`, `R2`… */
export function formatRunId(seq: number): RunId {
  if (!isPositiveInt(seq)) bad('secuencia de ejecución');
  return `R${seq}`;
}

export interface ParsedOp {
  readonly runId: RunId;
  readonly opName: string;
}
export function formatOpId(runId: RunId, opName: string): OpId {
  if (!isValidToken(runId)) bad('runId');
  if (!isValidKebab(opName)) bad('nombre de operación');
  return `${runId}/${opName}` as OpId;
}
export function parseOpId(id: string): ParsedOp | null {
  const i = id.indexOf('/');
  if (i < 0) return null;
  const runId = id.slice(0, i);
  const opName = id.slice(i + 1);
  return isValidToken(runId) && isValidKebab(opName) ? { runId, opName } : null;
}

/** Clave de una versión (`ds@v`): índice de `PipelineRun.tables`. */
export function formatVersionKey(ref: VersionRef): string {
  if (!isDatasetId(ref.dataset)) bad('dataset');
  if (!isPositiveInt(ref.version)) bad('versión');
  return `${ref.dataset}@${ref.version}`;
}
export function parseVersionKey(key: string): VersionRef | null {
  const at = key.indexOf('@');
  if (at < 0) return null;
  const dataset = key.slice(0, at);
  const version = parsePositiveInt(key.slice(at + 1));
  return isDatasetId(dataset) && version !== null ? { dataset, version } : null;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Nodos                                                                                                              */
/* ------------------------------------------------------------------------------------------------------------------ */

export type ParsedNode =
  | { readonly kind: 'tbl'; readonly dataset: DatasetId }
  | { readonly kind: 'col'; readonly dataset: DatasetId; readonly column: string }
  | { readonly kind: 'rec'; readonly dataset: DatasetId; readonly version: number; readonly ordinal: number }
  | { readonly kind: 'ver'; readonly dataset: DatasetId; readonly version: number }
  | { readonly kind: 'run'; readonly runId: RunId }
  | { readonly kind: 'rule'; readonly ruleId: string; readonly version: number }
  | { readonly kind: 'dec'; readonly opId: OpId; readonly ordinal: number }
  | { readonly kind: 'unk'; readonly dataset: DatasetId };

export const NODE_KINDS: readonly NodeKind[] = ['tbl', 'col', 'rec', 'ver', 'run', 'rule', 'dec', 'unk'];

export function formatTableId(dataset: DatasetId): NodeId {
  if (!isDatasetId(dataset)) bad('dataset');
  return asNode(`tbl:${dataset}`);
}
export function formatColumnId(dataset: DatasetId, column: string): NodeId {
  if (!isDatasetId(dataset)) bad('dataset');
  if (!isValidColumnName(column)) bad('columna');
  return asNode(`col:${dataset}.${column}`);
}
export function formatRecordId(ref: VersionRef & { readonly ordinal: number }): NodeId {
  if (!isDatasetId(ref.dataset)) bad('dataset');
  if (!isPositiveInt(ref.version)) bad('versión');
  if (!isPositiveInt(ref.ordinal)) bad('ordinal');
  return asNode(`rec:${ref.dataset}@${ref.version}#${ref.ordinal}`);
}
export function formatVersionNodeId(ref: VersionRef): NodeId {
  return asNode(`ver:${formatVersionKey(ref)}`);
}
export function formatRunNodeId(runId: RunId): NodeId {
  if (!isValidToken(runId)) bad('runId');
  return asNode(`run:${runId}`);
}
export function formatRuleNodeId(ruleId: string, version: number): NodeId {
  if (!isValidKebab(ruleId)) bad('regla');
  if (!isPositiveInt(version)) bad('versión de regla');
  return asNode(`rule:${ruleId}@${version}`);
}
export function formatDecisionId(opId: OpId, ordinal: number): NodeId {
  if (parseOpId(opId) === null) bad('opId');
  if (!isPositiveInt(ordinal)) bad('ordinal');
  return asNode(`dec:${opId}#${ordinal}`);
}
export function formatUnknownId(dataset: DatasetId): NodeId {
  if (!isDatasetId(dataset)) bad('dataset');
  return asNode(`unk:${dataset}`);
}

/** Formatea cualquier nodo analizado (inversa de `parseNodeId`). */
export function formatNodeId(p: ParsedNode): NodeId {
  switch (p.kind) {
    case 'tbl':
      return formatTableId(p.dataset);
    case 'col':
      return formatColumnId(p.dataset, p.column);
    case 'rec':
      return formatRecordId(p);
    case 'ver':
      return formatVersionNodeId(p);
    case 'run':
      return formatRunNodeId(p.runId);
    case 'rule':
      return formatRuleNodeId(p.ruleId, p.version);
    case 'dec':
      return formatDecisionId(p.opId, p.ordinal);
    case 'unk':
      return formatUnknownId(p.dataset);
  }
}

/** Analiza un id de nodo. Devuelve `null` ante cualquier forma que no sea exactamente la canónica. */
export function parseNodeId(id: string): ParsedNode | null {
  const colon = id.indexOf(':');
  if (colon < 0) return null;
  const tag = id.slice(0, colon);
  const rest = id.slice(colon + 1);
  switch (tag) {
    case 'tbl':
      return isDatasetId(rest) ? { kind: 'tbl', dataset: rest } : null;
    case 'unk':
      return isDatasetId(rest) ? { kind: 'unk', dataset: rest } : null;
    case 'col': {
      const dot = rest.lastIndexOf('.');
      if (dot <= 0) return null;
      const dataset = rest.slice(0, dot);
      const column = rest.slice(dot + 1);
      return isDatasetId(dataset) && isValidColumnName(column) ? { kind: 'col', dataset, column } : null;
    }
    case 'rec': {
      const at = rest.indexOf('@');
      const hash = rest.indexOf('#');
      if (at < 0 || hash < at) return null;
      const dataset = rest.slice(0, at);
      const version = parsePositiveInt(rest.slice(at + 1, hash));
      const ordinal = parsePositiveInt(rest.slice(hash + 1));
      return isDatasetId(dataset) && version !== null && ordinal !== null ? { kind: 'rec', dataset, version, ordinal } : null;
    }
    case 'ver': {
      const ref = parseVersionKey(rest);
      return ref ? { kind: 'ver', dataset: ref.dataset, version: ref.version } : null;
    }
    case 'run':
      return isValidToken(rest) ? { kind: 'run', runId: rest } : null;
    case 'rule': {
      const at = rest.indexOf('@');
      if (at < 0) return null;
      const ruleId = rest.slice(0, at);
      const version = parsePositiveInt(rest.slice(at + 1));
      return isValidKebab(ruleId) && version !== null ? { kind: 'rule', ruleId, version } : null;
    }
    case 'dec': {
      const hash = rest.lastIndexOf('#');
      if (hash < 0) return null;
      const opText = rest.slice(0, hash);
      const ordinal = parsePositiveInt(rest.slice(hash + 1));
      return parseOpId(opText) !== null && ordinal !== null ? { kind: 'dec', opId: opText as OpId, ordinal } : null;
    }
    default:
      return null;
  }
}

/** Tipo de nodo de un id, o `null` si el id no es canónico. */
export function nodeKindOf(id: string): NodeKind | null {
  return parseNodeId(id)?.kind ?? null;
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Aristas                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface ParsedEdge {
  readonly from: NodeId;
  readonly kind: EdgeKind;
  readonly role: EdgeRole;
  readonly to: NodeId;
}

/** `${from}|${kind}|${role}|${to}`. Exige extremos canónicos y un rol válido para el kind (`isRoleValidForKind`). */
export function formatEdgeId(e: ParsedEdge): EdgeId {
  if (parseNodeId(e.from) === null || parseNodeId(e.to) === null) bad('extremo de arista');
  if (!isRoleValidForKind(e.kind, e.role)) bad('rol no válido para el tipo de arista');
  return `${e.from}|${e.kind}|${e.role}|${e.to}` as EdgeId;
}
export function parseEdgeId(id: string): ParsedEdge | null {
  const parts = id.split('|');
  if (parts.length !== 4) return null;
  const [from, kind, role, to] = parts;
  if (parseNodeId(from) === null || parseNodeId(to) === null) return null;
  if (!(EDGE_KINDS as readonly string[]).includes(kind)) return null;
  if (!isRoleValidForKind(kind as EdgeKind, role)) return null;
  return { from: asNode(from), kind: kind as EdgeKind, role, to: asNode(to) };
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Selector humano de fila («T001#2»)                                                                                 */
/* ------------------------------------------------------------------------------------------------------------------ */

export interface NormalizedRowSel {
  readonly key: string;
  readonly occurrence: number;
}

/** Hace explícita la ocurrencia (1 por omisión). `null` si la clave está vacía, contiene `#`, o la ocurrencia no es un entero ≥ 1. */
export function normalizeRowSel(sel: RowSel): NormalizedRowSel | null {
  const occurrence = sel.occurrence ?? 1;
  if (typeof sel.key !== 'string' || sel.key.length === 0 || sel.key.includes('#')) return null;
  return isPositiveInt(occurrence) ? { key: sel.key, occurrence } : null;
}
/** Forma canónica `clave#ocurrencia` (siempre explícita). */
export function formatRowSel(sel: RowSel): string {
  const n = normalizeRowSel(sel);
  if (n === null) bad('selector de fila');
  return `${n.key}#${n.occurrence}`;
}
/** Acepta `T001#2` y la abreviatura `T001` (ocurrencia 1). */
export function parseRowSel(text: string): NormalizedRowSel | null {
  const hash = text.lastIndexOf('#');
  if (hash < 0) return normalizeRowSel({ key: text });
  const occurrence = parsePositiveInt(text.slice(hash + 1));
  return occurrence === null ? null : normalizeRowSel({ key: text.slice(0, hash), occurrence });
}
/** Texto de `null` como clave de fila: ninguna cadena de los datos puede coincidir con él (véase `rowKeyText`). */
export const NULL_KEY_TEXT = '\u2205';
/**
 * Texto de una clave de fila, inyectivo: `null` es `∅`, y una cadena que empieza por `∅` se antepone otro `∅`. Así la ciudad
 * `null` y la cadena 'null' no colisionan en la `rowKey`. (`7` y '7' comparten texto: la identidad de fila es clave#ocurrencia.)
 */
export function rowKeyText(v: Scalar | undefined): string {
  if (v === null || v === undefined) return NULL_KEY_TEXT;
  const s = String(v);
  return s.startsWith(NULL_KEY_TEXT) ? NULL_KEY_TEXT + s : s;
}
/**
 * Resuelve un selector a un ordinal 1-based: la `occurrence`-ésima fila de `keys` cuya clave es `sel.key`.
 * `null` si el selector es inválido o no existe esa aparición (selector inexistente ⇒ rechazo con motivo, no 0).
 */
export function resolveRowSel(keys: readonly string[], sel: RowSel): number | null {
  const n = normalizeRowSel(sel);
  if (n === null) return null;
  let seen = 0;
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] === n.key && ++seen === n.occurrence) return i + 1;
  }
  return null;
}
