/**
 * Modelo puro de la vista `comparator` (agente D2, Incremento D): sin React, derivado de la ejecución congelada (I16).
 *
 * Es la ÚNICA superficie con valores originales (§9–17, «Lente del comparador»): por eso se rotula «vista del gobierno del dato» y se
 * oculta bajo el candado. Lo protegido sale de lo que el PEP ya entregó (`run.requests[id].delivered`); lo original sale del catálogo y
 * de las tablas del escenario sintético, nunca de la ejecución del solicitante. Nada de aquí entra en el barrido de fugas (A.7).
 *
 * No recalcula el motor: alinea celda a celda lo entregado con su origen, enumera el tratamiento de cada columna con las obligaciones de
 * la decisión y mide los límites de cada técnica (máscara, seudónimo, umbral k, diferenciación, orden) con cifras de la ejecución.
 */
import { ASSET_LIST, TABLES, VENTAS_ROWS, classificationRank, type Asset, type ColumnSpec, type Obligation, type Request, type Row, type RunResult, type Scalar } from '../../domain';
import { pseudonymize, strengthOf, type StrengthName } from '../../domain/enforce';
import { fmtScalar } from '../../content/format';

export type Treatment = 'claro' | 'mascara-parcial' | 'mascara-total' | 'seudonimo-con-clave' | 'seudonimo-sin-clave' | 'generalizada' | 'eliminada' | 'no-entregada';

export const TREATMENT_LABEL: Readonly<Record<Treatment, string>> = {
  claro: 'En claro', 'mascara-parcial': 'Máscara parcial', 'mascara-total': 'Máscara total', 'seudonimo-con-clave': 'Seudónimo con clave', 'seudonimo-sin-clave': 'Seudónimo sin clave',
  generalizada: 'Generalizada', eliminada: 'Eliminada', 'no-entregada': 'No entregada',
};
export const TREATMENT_GLYPH: Readonly<Record<Treatment, string>> = {
  claro: '=', 'mascara-parcial': '≈', 'mascara-total': '■', 'seudonimo-con-clave': '#', 'seudonimo-sin-clave': '#!', generalizada: '↑', eliminada: '✗', 'no-entregada': '–',
};

export type Fit = 'admitida' | 'no-admitida' | 'sin-restriccion';
export const FIT_LABEL: Readonly<Record<Fit, string>> = { admitida: 'Finalidad admitida', 'no-admitida': 'Finalidad no admitida', 'sin-restriccion': 'Sin restricción de finalidad' };
export const FIT_GLYPH: Readonly<Record<Fit, string>> = { admitida: '✓', 'no-admitida': '✗', 'sin-restriccion': '○' };

export interface ColumnLens {
  readonly column: string;
  readonly classification: string;
  readonly tags: readonly string[];
  /** Finalidades que admite exponer la columna (vacío: sin restricción). */
  readonly purposes: readonly string[];
  readonly fit: Fit;
  readonly treatment: Treatment;
  readonly detail: string;
}

export interface CellPair {
  readonly column: string;
  /** Valor original (solo esta vista lo muestra). */
  readonly original: string;
  /** Lo que recibió quien solicitó. */
  readonly protectedValue: string;
  readonly changed: boolean;
}

export interface RowPair {
  /** Titular original de la fila (clave `cliente`), si se pudo alinear. */
  readonly holder: string;
  readonly cells: readonly CellPair[];
}

export interface GroupPair {
  readonly key: string;
  readonly delivered: boolean;
  readonly holders: number;
  readonly sales: number;
  readonly total: number;
}

export interface Reconstruction {
  readonly a: { readonly id: string; readonly outcome: string; readonly total: number | null; readonly holders: number };
  readonly b: { readonly id: string; readonly outcome: string; readonly total: number | null; readonly holders: number };
  readonly blocked: boolean;
  readonly difference: number | null;
  /** Titulares que están en una población y no en la otra (evidencia interna: solo esta vista la lee). */
  readonly isolated: readonly string[];
  /** Importe original del titular aislado: coincide con la diferencia cuando la reconstrucción tiene éxito. */
  readonly isolatedTotal: number | null;
  readonly isolatedCity: string | null;
}

export interface PseudonymTest {
  readonly column: string;
  readonly mode: 'con-clave' | 'sin-clave';
  readonly distinctProtected: number;
  readonly candidates: number;
  /** Seudónimos entregados que un diccionario sin clave logra revertir. */
  readonly reversed: number;
  /** El mismo campo seudonimizado sin clave: cuántos valores revierte la misma prueba. */
  readonly reversedIfUnkeyed: number;
}

export interface MaskTest {
  readonly column: string;
  readonly method: string;
  readonly transformed: number;
  readonly distinctOriginal: number;
  readonly distinctProtected: number;
}

export interface SortTest {
  readonly columns: readonly { readonly column: string; readonly distinctProtected: number; readonly distinctOriginal: number | null }[];
}

export interface KTest {
  readonly k: number;
  readonly suppressed: number;
  readonly groups: readonly GroupPair[];
}

export type ComparatorMode = 'rows' | 'groups' | 'total' | 'denied' | 'none';

export interface ComparatorModel {
  readonly requestId: string;
  readonly mode: ComparatorMode;
  readonly purpose: string | null;
  readonly asset: string | null;
  readonly outcomeAllowsData: boolean;
  readonly lens: readonly ColumnLens[];
  readonly rows: readonly RowPair[];
  readonly rowColumns: readonly string[];
  readonly aligned: 'cliente' | 'posicion' | null;
  readonly groups: readonly GroupPair[];
  readonly totalRows: readonly (readonly string[])[];
  readonly totalColumns: readonly string[];
  readonly reconstruction: Reconstruction | null;
  readonly pseudonyms: readonly PseudonymTest[];
  readonly masks: readonly MaskTest[];
  readonly sort: SortTest | null;
  readonly k: KTest | null;
  /** Columnas entregadas en claro que identifican (identificador o cuasi-identificador), con la etiqueta que las vuelve identificadoras. */
  readonly identifiersInClear: readonly { readonly column: string; readonly tag: string }[];
  readonly dropped: readonly string[];
}

const ASSETS = new Map<string, Asset>(ASSET_LIST.map((a) => [a.id, a]));
const TABLE = new Map<string, readonly Row[]>(TABLES.map((t) => [t.asset, t.rows]));
const IDENTIFYING: readonly string[] = ['identificador-directo', 'identificador-interno', 'cuasi-identificador'];

const distinct = (xs: readonly string[]): number => new Set(xs).size;

function fitOf(col: ColumnSpec, purpose: string | null): Fit {
  if (col.purposes.length === 0 && classificationRank(col.classification) < classificationRank('confidencial')) return 'sin-restriccion';
  return purpose !== null && (col.purposes as readonly string[]).includes(purpose) ? 'admitida' : 'no-admitida';
}

function strongest(obligations: readonly Obligation[], column: string): Obligation | null {
  let best: { o: Obligation; s: number } | null = null;
  const order: readonly StrengthName[] = ['clear', 'generalize', 'mask-partial', 'pseudonym-open', 'pseudonym-keyed', 'mask-total', 'dropped'];
  for (const o of obligations) {
    if (!(o.kind === 'mask' || o.kind === 'pseudonymize' || o.kind === 'generalize') || o.column !== column) continue;
    const name = strengthOf(o);
    const s = name === null ? -1 : order.indexOf(name);
    if (best === null || s > best.s) best = { o, s };
  }
  return best?.o ?? null;
}

function treatmentOf(o: Obligation | null): { treatment: Treatment; detail: string } {
  if (o === null) return { treatment: 'claro', detail: 'sin transformación' };
  switch (o.kind) {
    case 'mask': return o.method === 'total' ? { treatment: 'mascara-total', detail: 'máscara total' } : { treatment: 'mascara-parcial', detail: o.method === 'ultimos-4' ? 'conserva los últimos 4' : 'conserva el dominio' };
    case 'pseudonymize': return { treatment: o.mode === 'con-clave' ? 'seudonimo-con-clave' : 'seudonimo-sin-clave', detail: o.mode === 'con-clave' ? 'hash con clave y finalidad' : 'hash sin clave' };
    case 'generalize': return { treatment: 'generalizada', detail: `nivel ${o.level}` };
    default: return { treatment: 'claro', detail: 'sin transformación' };
  }
}

function sourceOf(req: Request): string | null {
  if (req.operation === 'read' || req.operation === 'read-aggregate' || req.operation === 'export') return req.shape.source[0] ?? null;
  return null;
}

const fmtCell = (v: Scalar | undefined): string => fmtScalar(v ?? null);

function reconstructionOf(run: RunResult, requestId: string): Reconstruction | null {
  const m = /^(M19c?)-([AB])-(v\d)$/.exec(requestId);
  if (!m) return null;
  const idA = `${m[1]}-A-${m[3]}`;
  const idB = `${m[1]}-B-${m[3]}`;
  const oa = run.requests[idA];
  const ob = run.requests[idB];
  if (!oa || !ob) return null;
  const total = (id: string): number | null => {
    const v = run.requests[id].delivered?.rows[0]?.total;
    return typeof v === 'number' ? v : null;
  };
  const popA = run.evidence[idA].population;
  const popB = run.evidence[idB].population;
  const blocked = ob.delivered === null || oa.delivered === null;
  const isolated = blocked ? [] : [...popA.filter((x) => !popB.includes(x)), ...popB.filter((x) => !popA.includes(x))].sort();
  const ta = total(idA);
  const tb = total(idB);
  const difference = ta !== null && tb !== null ? ta - tb : null;
  const holder = isolated.length === 1 ? isolated[0] : null;
  const isolatedTotal = holder === null ? null : VENTAS_ROWS.filter((r) => r.cliente === holder).reduce((s, r) => s + Number(r.importe), 0);
  const city = holder === null ? null : String((TABLE.get('silver.clientes') ?? []).find((r) => r.cliente === holder)?.ciudad ?? '');
  return {
    a: { id: idA, outcome: oa.decision.outcome, total: ta, holders: popA.length },
    b: { id: idB, outcome: ob.decision.outcome, total: tb, holders: popB.length },
    blocked, difference, isolated, isolatedTotal, isolatedCity: city,
  };
}

const cache = new WeakMap<RunResult, Map<string, ComparatorModel>>();

/** Proyección de la solicitud `requestId` para el comparador. Lanza si la ejecución no la contiene. */
export function comparatorModel(run: RunResult, requestId: string): ComparatorModel {
  let byRun = cache.get(run);
  if (!byRun) { byRun = new Map(); cache.set(run, byRun); }
  const hit = byRun.get(requestId);
  if (hit) return hit;
  const model = build(run, requestId);
  byRun.set(requestId, model);
  return model;
}

function build(run: RunResult, requestId: string): ComparatorModel {
  const out = run.requests[requestId];
  const ev = run.evidence[requestId];
  if (!out || !ev) throw new Error(`la ejecución no contiene la solicitud ${requestId}`);
  const req = ev.request;
  const { decision, delivered } = out;
  const assetId = sourceOf(req);
  const asset = assetId ? ASSETS.get(assetId) : undefined;
  const base: ComparatorModel = {
    requestId, mode: 'none', purpose: req.purpose, asset: assetId, outcomeAllowsData: delivered !== null, lens: [], rows: [], rowColumns: [], aligned: null, groups: [], totalRows: [], totalColumns: [],
    reconstruction: null, pseudonyms: [], masks: [], sort: null, k: null, identifiersInClear: [], dropped: [],
  };
  if (!(req.operation === 'read' || req.operation === 'read-aggregate' || req.operation === 'export') || !asset) return base;
  const shape = req.shape;
  const isAggregate = shape.aggregate !== undefined || shape.source.length > 1;
  const droppedCols = (delivered?.columnsDropped ?? []).map((c) => c.column);

  // ── Lente por columna: lo pedido, lo que la columna admite y cómo se trató ─────────────────────────────────────────
  let requested: readonly string[];
  if (isAggregate) requested = delivered ? delivered.columns : [];
  else if (shape.projection === 'all') requested = asset.columns.map((c) => c.id);
  else requested = shape.projection.filter((r) => r.asset === asset.id).map((r) => r.column);
  const lens: ColumnLens[] = requested.flatMap((id): ColumnLens[] => {
    const spec = asset.columns.find((c) => c.id === id);
    if (!spec) return [];
    const o = strongest(decision.obligations, id);
    let { treatment, detail } = treatmentOf(o);
    if (delivered === null) { treatment = 'no-entregada'; detail = 'la solicitud no entregó datos'; }
    else if (droppedCols.includes(id) || (!delivered.columns.includes(id) && !isAggregate)) { treatment = 'eliminada'; detail = 'proyección exigida: no se entrega'; }
    return [{ column: id, classification: spec.classification, tags: spec.tags, purposes: spec.purposes, fit: fitOf(spec, req.purpose), treatment, detail }];
  });

  const model: { -readonly [K in keyof ComparatorModel]: ComparatorModel[K] } = { ...base, lens, dropped: droppedCols };

  if (delivered === null) {
    model.mode = 'denied';
    model.reconstruction = reconstructionOf(run, requestId);
    return model;
  }

  // ── Obligaciones medidas: umbral k, máscaras, seudónimos, orden ────────────────────────────────────────────────────
  const kObl = decision.obligations.find((o): o is Extract<Obligation, { kind: 'suppress-small-groups' }> => o.kind === 'suppress-small-groups');

  if (!isAggregate) {
    const originals = TABLE.get(asset.id) ?? [];
    const keyed = delivered.columns.includes('cliente') && delivered.rows.every((r) => originals.some((o) => String(o.cliente) === String(r.cliente)));
    const aligned: 'cliente' | 'posicion' | null = keyed ? 'cliente' : delivered.rows.length === originals.length ? 'posicion' : null;
    model.mode = 'rows';
    model.aligned = aligned;
    const cols = [...delivered.columns, ...droppedCols.filter((c) => !delivered.columns.includes(c))];
    model.rowColumns = cols;
    if (aligned !== null) {
      model.rows = delivered.rows.map((r, i) => {
        const orig = aligned === 'cliente' ? originals.find((o) => String(o.cliente) === String(r.cliente))! : originals[i];
        return {
          holder: String(orig.cliente),
          cells: cols.map((c): CellPair => {
            const isDropped = !delivered.columns.includes(c);
            const original = fmtCell(orig[c]);
            const prot = isDropped ? 'eliminada' : fmtCell(r[c]);
            return { column: c, original, protectedValue: prot, changed: isDropped || original !== prot };
          }),
        };
      });
    }
    // Máscaras y seudónimos medidos sobre las celdas entregadas.
    for (const l of lens) {
      if (!delivered.columns.includes(l.column) || aligned === null) continue;
      const origs = model.rows.map((r) => r.cells.find((c) => c.column === l.column)!.original);
      const prots = model.rows.map((r) => r.cells.find((c) => c.column === l.column)!.protectedValue);
      if (l.treatment === 'mascara-parcial' || l.treatment === 'mascara-total') {
        model.masks = [...model.masks, { column: l.column, method: l.detail, transformed: prots.filter((p, i) => p !== origs[i]).length, distinctOriginal: distinct(origs), distinctProtected: distinct(prots) }];
      }
      if (l.treatment === 'seudonimo-con-clave' || l.treatment === 'seudonimo-sin-clave') {
        const mode = l.treatment === 'seudonimo-con-clave' ? 'con-clave' : 'sin-clave';
        const candidates = [...new Set(origs)];
        const dictionary = new Map(candidates.map((c) => [pseudonymize('sin-clave', c, req.purpose), c]));
        model.pseudonyms = [...model.pseudonyms, {
          column: l.column, mode, distinctProtected: distinct(prots), candidates: candidates.length,
          reversed: prots.filter((p) => dictionary.has(p)).length,
          reversedIfUnkeyed: origs.filter((o) => dictionary.get(pseudonymize('sin-clave', o, req.purpose)) === o).length,
        }];
      }
    }
    if (shape.sort && shape.sort.length > 0 && aligned !== null) {
      model.sort = {
        columns: shape.sort.map((s) => {
          const prot = model.rows.map((r) => r.cells.find((c) => c.column === s.column)?.protectedValue).filter((v): v is string => v !== undefined);
          const orig = model.rows.map((r) => r.cells.find((c) => c.column === s.column)?.original).filter((v): v is string => v !== undefined);
          return { column: s.column, distinctProtected: distinct(prot), distinctOriginal: orig.length > 0 ? distinct(orig) : null };
        }),
      };
    }
    model.identifiersInClear = lens.flatMap((l) => {
      if (l.treatment !== 'claro' || !delivered.columns.includes(l.column)) return [];
      const tag = l.tags.find((t) => IDENTIFYING.includes(t));
      return tag ? [{ column: l.column, tag }] : [];
    });
    return model;
  }

  // Agregados.
  const single = shape.source.length === 1 && asset.dataSubjectColumn === null;
  if (single) {
    const originals = TABLE.get(asset.id) ?? [];
    const keyColumn = delivered.columns[0] ?? 'ciudad';
    const keys = originals.map((r) => String(r[keyColumn]));
    const got = new Set(delivered.rows.map((r) => String(r[keyColumn])));
    model.mode = 'groups';
    model.groups = originals.map((r, i): GroupPair => ({ key: keys[i], delivered: got.has(keys[i]), holders: Number(r.n_clientes ?? 0), sales: Number(r.n_ventas ?? 0), total: Number(r.total ?? 0) }));
  } else {
    model.mode = 'total';
    model.totalColumns = delivered.columns;
    model.totalRows = delivered.rows.map((r) => delivered.columns.map((c) => fmtCell(r[c])));
    model.reconstruction = reconstructionOf(run, requestId);
  }
  if (kObl) {
    model.k = { k: kObl.k, suppressed: delivered.suppressedGroups, groups: model.groups.filter((g) => !g.delivered) };
  }
  return model;
}

/** Variante del modelo para solicitudes denegadas del pareado de diferenciación (la segunda consulta bloqueada). */
export const isPairedRequest = (requestId: string): boolean => /^M19c?-[AB]-v\d$/.test(requestId);
