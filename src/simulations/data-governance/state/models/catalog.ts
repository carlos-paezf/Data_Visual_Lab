/**
 * Modelo puro de la vista `catalog` (agente D1, Incremento D): la ficha de un activo y la retícula de clasificación. Sin React;
 * derivado de la ejecución congelada (I16): las columnas, las clasificaciones y las estadísticas salen de `run.state.context` y de lo
 * que el punto de aplicación entregó (`delivered.catalog`), nunca de un recálculo del motor.
 *
 * I3: las estadísticas ya vienen redactadas por `redact-metadata`; el modelo no toca `evidence.population` ni filas de datos.
 */
import { CLASSIFICATIONS, K_V1, classificationRank, matchesAsset, type Classification, type ColumnStatsView, type Request, type RunResult } from '../../domain';
import { OUTCOME_GLYPH, OUTCOME_LABEL, ROLE_LABEL, fmtScalar, reasonCode } from '../../content/format';
import type { Outcome } from '../../domain';

export const CLASSIFICATION_LABEL: Readonly<Record<Classification, string>> = { publico: 'Público', interno: 'Interno', confidencial: 'Confidencial', restringido: 'Restringido' };

/**
 * Nivel desde el que D-FINALIDAD vigila la finalidad de una columna (política ficticia, §4.2: «columna ≥ confidencial»). No es una
 * cifra de la ejecución: es la regla de la política que la retícula ayuda a leer. Una prueba la contrasta con M03 antes y después.
 */
export const PURPOSE_GATE: Classification = 'confidencial';
export const gateApplies = (level: Classification): boolean => classificationRank(level) >= classificationRank(PURPOSE_GATE);

// ── Ficha ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface StatsRow {
  readonly distinct: number;
  readonly min: string;
  /** Mínimo numérico, o 
ull si la columna no es numérica. */
  readonly minValue: number | null;
  readonly max: string;
  readonly examples: readonly string[];
}

export interface ColumnRow {
  readonly id: string;
  readonly type: string;
  readonly classification: Classification;
  readonly tags: readonly string[];
  readonly purposes: readonly string[];
  /** `null` si `redact-metadata` ocultó las estadísticas de la columna. */
  readonly stats: StatsRow | null;
}

export interface Reveal {
  readonly column: string;
  readonly text: string;
}

export interface FichaModel {
  readonly requestId: string;
  readonly asset: string;
  /** La solicitud es una consulta de catálogo: solo entonces hay estadísticas que mostrar u ocultar. */
  readonly statsAvailable: boolean;
  readonly subject: { readonly id: string; readonly label: string; readonly roles: readonly string[] };
  readonly technical: { readonly layer: string; readonly columns: number; readonly derivedFrom: readonly string[]; readonly types: readonly string[] };
  readonly business: { readonly owner: string; readonly steward: string; readonly custodian: string; readonly personal: number; readonly directIdentifiers: readonly string[]; readonly quasiIdentifiers: readonly string[] };
  readonly operational: { readonly quality: string; readonly retentionTicks: number | null; readonly statsShown: number; readonly statsHidden: number; readonly catalogViews: number };
  readonly columns: readonly ColumnRow[];
  /** Lo que las estadísticas visibles dejan ver sobre los datos. */
  readonly reveals: readonly Reveal[];
  readonly decision: { readonly outcome: Outcome; readonly label: string; readonly glyph: string; readonly principal: string } | null;
  readonly obligations: readonly string[];
}

const show = (v: unknown): string => fmtScalar(v as never);

function statsRow(s: NonNullable<ColumnStatsView['stats']>): StatsRow {
  return { distinct: s.distinct, min: show(s.min), minValue: typeof s.min === 'number' ? s.min : null, max: show(s.max), examples: s.examples.map(show) };
}


/** Activo sobre el que versa una solicitud (el de la consulta de catálogo o el primer origen de la lectura). */
export function requestAsset(run: RunResult, requestId: string): string {
  const req = run.evidence[requestId]?.request;
  const first = run.state.context.assets[0].id;
  if (!req) return first;
  if (req.operation === 'catalog-view') return req.asset;
  if (req.operation === 'read' || req.operation === 'read-aggregate' || req.operation === 'export') return req.shape.source[0] ?? first;
  return first;
}

/** Ficha del activo de la solicitud `requestId`. Las estadísticas solo existen si la solicitud es una `catalog-view`. */
export function fichaModel(run: RunResult, requestId: string, at?: number): FichaModel | null {
  const ev = run.evidence[requestId];
  const out = run.requests[requestId];
  if (!ev || !out) return null;
  const req: Request = ev.request;
  const isCatalog = req.operation === 'catalog-view';
  const assetId = req.operation === 'catalog-view' ? req.asset : req.operation === 'read' || req.operation === 'read-aggregate' || req.operation === 'export' ? req.shape.source[0] : undefined;
  const asset = run.state.context.assets.find((a) => a.id === assetId);
  if (!asset) return null;
  const delivered = isCatalog ? out.delivered?.catalog ?? [] : [];
  const subject = run.state.context.subjects.find((s) => s.id === req.subject);

  const columns: ColumnRow[] = asset.columns.map((c) => {
    const view = delivered.find((d) => d.column === c.id);
    return { id: c.id, type: c.type, classification: classificationAt(run, asset.id, c.id, c.classification, at), tags: [...c.tags], purposes: [...c.purposes], stats: view?.stats ? statsRow(view.stats) : null };
  });

  const reveals: Reveal[] = [];
  for (const c of columns) {
    const counts = c.id.startsWith('n_') && c.type === 'integer';
    if (!c.stats) {
      // A.18 (R1-5): en un activo agregado las estadísticas solo usan grupos de k o más titulares; si ninguno lo alcanza no hay estadística que mostrar.
      if (isCatalog && counts) reveals.push({ column: c.id, text: `Sin grupos que alcancen el umbral de ${K_V1} titulares: el catálogo no calcula estadísticas de ${c.id}.` });
      continue;
    }
    if (c.tags.includes('cuasi-identificador')) reveals.push({ column: c.id, text: `Cuasi-identificador: el catálogo nombra ${c.stats.distinct} valores distintos (${c.stats.examples.join(', ')}); combinado con otras columnas puede singularizar a un titular.` });
    if (counts) reveals.push({ column: c.id, text: `Estadísticas calculadas solo con grupos que alcanzan el umbral de ${K_V1} titulares: el mínimo de ${c.id} es ${c.stats.min}, así que el catálogo no delata un grupo que la lectura agregada suprime.` });
  }  if (isCatalog && columns.every((c) => c.stats === null)) reveals.push({ column: '*', text: 'Ninguna columna muestra estadísticas: el catálogo describe la estructura pero no deja ver valores, rangos ni ejemplos.' });

  const first = out.decision.reasons[0];
  return {
    requestId, asset: asset.id, statsAvailable: isCatalog,
    subject: { id: req.subject, label: subject?.label ?? req.subject, roles: (subject?.roles ?? []).map((r) => ROLE_LABEL[r] ?? r) },
    technical: { layer: asset.layer, columns: asset.columns.length, derivedFrom: asset.derivedFrom, types: [...new Set(asset.columns.map((c) => c.type))] },
    business: {
      owner: asset.owner, steward: asset.steward, custodian: asset.custodian,
      personal: asset.columns.filter((c) => c.tags.includes('dato-personal')).length,
      directIdentifiers: asset.columns.filter((c) => c.tags.includes('identificador-directo')).map((c) => c.id),
      quasiIdentifiers: asset.columns.filter((c) => c.tags.includes('cuasi-identificador')).map((c) => c.id),
    },
    operational: {
      quality: asset.quality, retentionTicks: asset.retentionTicks,
      statsShown: columns.filter((c) => c.stats !== null).length, statsHidden: isCatalog ? columns.filter((c) => c.stats === null).length : 0,
      catalogViews: run.order.filter((id) => { const r = run.evidence[id].request; return r.operation === 'catalog-view' && r.asset === asset.id; }).length,
    },
    columns, reveals,
    decision: isCatalog ? { outcome: out.decision.outcome, label: OUTCOME_LABEL[out.decision.outcome], glyph: OUTCOME_GLYPH[out.decision.outcome], principal: first ? reasonCode(first) : '—' } : null,
    obligations: isCatalog ? out.decision.obligations.map((o) => o.kind) : [],
  };
}

// ── Retícula de clasificación ─────────────────────────────────────────────────────────────────────────────────────────

export interface LatticeRow {
  readonly column: string;
  /** Activos de la ejecución que tienen esta columna. */
  readonly assets: readonly string[];
  readonly base: Classification;
  readonly now: Classification;
  readonly drifted: boolean;
  readonly tags: readonly string[];
  readonly purposes: readonly string[];
  /** D-FINALIDAD vigila la finalidad de esta columna con su clasificación actual. */
  readonly gated: boolean;
  /** …y con la de la base. */
  readonly gatedBase: boolean;
}

export interface DriftRow {
  readonly asset: string;
  readonly column: string;
  readonly was: Classification;
  readonly now: Classification;
}

export interface ObservedRow {
  readonly requestId: string;
  readonly t: number;
  readonly subject: string;
  readonly purpose: string;
  readonly columns: readonly string[];
  /** Clasificación en el instante de la solicitud de cada columna reclasificada que pide. */
  readonly classified: readonly { readonly column: string; readonly level: Classification }[];
  readonly outcome: Outcome;
  readonly outcomeLabel: string;
  readonly outcomeGlyph: string;
  readonly principal: string;
}

export interface LatticeModel {
  readonly asset: string;
  readonly levels: readonly Classification[];
  readonly rows: readonly LatticeRow[];
  readonly drift: readonly DriftRow[];
  /** Instantes en que hubo una reclasificación activa: `[desde, hasta)` con `hasta = null` si sigue activa al final. */
  readonly windows: readonly { readonly from: number; readonly to: number | null }[];
  readonly observed: readonly ObservedRow[];
  /** Instante que muestra la retícula (el de la solicitud de la variante), o 
ull si muestra el estado final de la ejecución. */
  readonly at: number | null;
}

/**
 * Clasificación de una columna en el instante `at` (A.18, R4-M4). La ejecución congelada guarda la clasificación FINAL; si hubo deriva, antes de
 * que el incidente de clasificación se active (o después de que se recupere) rige la de la base. Sin instante (`undefined`) se devuelve la final.
 */
export function classificationAt(run: RunResult, asset: string, column: string, finalLevel: Classification, at: number | undefined): Classification {
  if (at === undefined) return finalLevel;
  const d = run.findings.classificationDrift.find((x) => x.asset === asset && x.column === column);
  if (!d) return finalLevel;
  return windowsOf(run).some((w) => at >= w.from && (w.to === null || at < w.to)) ? d.now : d.was;
}

/** Instante (t) de una solicitud de la ejecución, o `undefined` si no existe. */
export const requestInstant = (run: RunResult, requestId: string): number | undefined => run.evidence[requestId]?.request.t;
/** Ventanas en que un incidente de clasificación estuvo activo, según el registro de incidentes de la ejecución. */
function windowsOf(run: RunResult): { from: number; to: number | null }[] {
  const out: { from: number; to: number | null }[] = [];
  for (const e of run.incidentLog.filter((x) => x.incident === 'misclassification')) {
    if (e.active) out.push({ from: e.t, to: null });
    else { const open = [...out].reverse().find((w) => w.to === null); if (open) open.to = e.t; }
  }
  return out;
}

/** Retícula del activo `asset` (columnas del activo; las clasificaciones de la base salen de la deriva de la ejecución). */
export function latticeModel(run: RunResult, asset: string, at?: number): LatticeModel {
  const target = run.state.context.assets.find((a) => a.id === asset) ?? run.state.context.assets[0];
  const drift: DriftRow[] = run.findings.classificationDrift.map((d) => ({ asset: d.asset, column: d.column, was: d.was, now: d.now }));
  const windows = windowsOf(run);
  const rows: LatticeRow[] = target.columns.map((c) => {
    const d = drift.find((x) => x.asset === target.id && x.column === c.id);
    const base = d ? d.was : c.classification;
    const now = classificationAt(run, target.id, c.id, c.classification, at);
    return {
      column: c.id, assets: run.state.context.assets.filter((a) => a.columns.some((x) => x.id === c.id)).map((a) => a.id),
      base, now, drifted: d !== undefined && now !== base, tags: [...c.tags], purposes: [...c.purposes], gated: gateApplies(now), gatedBase: gateApplies(base),
    };
  });

  const driftColumns = new Set(drift.filter((d) => matchesAsset(target.id, d.asset)).map((d) => d.column));
  const inDrift = (t: number): boolean => windows.some((w) => t >= w.from && (w.to === null || t < w.to));
  const observed: ObservedRow[] = [];
  for (const id of run.order) {
    const r = run.evidence[id].request;
    if (r.operation !== 'read' && r.operation !== 'read-aggregate' && r.operation !== 'export') continue;
    if (!r.shape.source.includes(target.id)) continue;
    const cols = r.shape.projection === 'all' ? [] : r.shape.projection.filter((c) => c.asset === target.id).map((c) => c.column);
    const d = run.requests[id].decision;
    const first = d.reasons[0];
    observed.push({
      requestId: id, t: r.t, subject: r.subject, purpose: r.purpose ?? 'sin finalidad', columns: r.shape.projection === 'all' ? ['todas'] : cols,
      classified: cols.filter((c) => driftColumns.has(c)).map((c) => {
        const row = rows.find((x) => x.column === c)!;
        return { column: c, level: inDrift(r.t) ? row.now : row.base };
      }),
      outcome: d.outcome, outcomeLabel: OUTCOME_LABEL[d.outcome], outcomeGlyph: OUTCOME_GLYPH[d.outcome], principal: first ? reasonCode(first) : '—',
    });
  }
  return { asset: target.id, levels: CLASSIFICATIONS, rows, drift, windows, observed, at: at ?? null };
}


