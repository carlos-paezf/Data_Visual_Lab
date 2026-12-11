/**
 * Modelo puro de la calidad como control (capítulo 12, M28 y M12; agente D3). Sin React. Lo muestra la vista `indicators` en el capítulo 12.
 *
 * Dos cosas distintas:
 *  - PUERTA de calidad: la condición `source-quality` de P-PUBLISH-GOLD. El PDP decide; aquí solo se lee su resultado en la ejecución
 *    (el estado de la regla en el registro y la razón) y se explica con `gateDecisionInput` (que NO decide).
 *  - ADECUACIÓN al propósito (`fitness`): ejemplo DECLARATIVO del dominio, no una política ni un algoritmo de calidad. Un dato técnicamente
 *    perfecto puede no servir para una finalidad.
 *
 * La calidad de un activo en el instante de la solicitud sale de los eventos `set-quality` del guion (que el llamador pasa ya ordenados
 * con el orden de ejecución); no se consulta el estado final, que ya no recuerda el cambio.
 */
import { ASSET_LIST, PURPOSES, orderEvents, type Asset, type Purpose, type QualityState, type RunResult, type ScenarioEvent } from '../../domain';
import { fitness, gateDecisionInput, type FitnessCriterion } from '../../domain/qualityGate';
import { REASON_LABEL } from '../../content/format';

export const QUALITY_LABEL: Readonly<Record<QualityState, string>> = { aprobada: 'Aprobada', rechazada: 'Rechazada' };
export const QUALITY_GLYPH: Readonly<Record<QualityState, string>> = { aprobada: '✓', rechazada: '✗' };

export const CRITERION_LABEL: Readonly<Record<FitnessCriterion['id'], string>> = {
  'calidad-tecnica': 'Calidad técnica',
  'granularidad-titular': 'Granularidad por titular',
  'consentimiento-disponible': 'Consentimiento disponible',
};

/** Activos que importan para la calidad y la adecuación: los que alimentan o contienen producto de datos (Silver y Gold). */
export const QUALITY_ASSETS: readonly string[] = ASSET_LIST.filter((a) => a.layer === 'silver' || a.layer === 'gold').map((a) => a.id);

export interface AssetQualityRow {
  readonly id: string;
  readonly layer: string;
  readonly quality: QualityState;
  readonly qualityLabel: string;
  readonly qualityGlyph: string;
  /** Columna que identifica al titular, o `null` si el activo es agregado. */
  readonly subjectKey: string | null;
  readonly hasConsent: boolean;
}

export interface GateModel {
  readonly requestId: string;
  readonly assetId: string;
  readonly required: QualityState;
  readonly quality: QualityState;
  readonly conditionHolds: boolean;
  readonly explanation: string;
  /** La regla P-PUBLISH-GOLD tal como quedó en la decisión de la ejecución. */
  readonly ruleStatus: string | null;
  /** Razón principal que guardó la decisión, con su texto. */
  readonly principal: string;
  /** Lo que dice la ejecución coincide con lo que explica la puerta. */
  readonly consistent: boolean;
}

export interface FitnessCell {
  readonly assetId: string;
  readonly purpose: Purpose;
  readonly fit: boolean;
  readonly technical: QualityState;
  readonly criteria: readonly { readonly id: string; readonly label: string; readonly ok: boolean; readonly why: string }[];
}

export interface QualityModel {
  readonly t: number;
  readonly assets: readonly AssetQualityRow[];
  /** La puerta de la solicitud de la variante; `null` si la solicitud no es una publicación evaluada por P-PUBLISH-GOLD. */
  readonly gate: GateModel | null;
  readonly purposes: readonly Purpose[];
  readonly matrix: readonly FitnessCell[];
  /** La adecuación del activo y la finalidad de la solicitud de la variante, si las tiene. */
  readonly selected: FitnessCell | null;
}

/** Calidad de `assetId` en el instante `(t, seq)`: el último `set-quality` anterior a la solicitud o, si no hubo, la del catálogo. */
export function qualityAt(events: readonly ScenarioEvent[], assetId: string, t: number, seq: number): QualityState {
  const initial = ASSET_LIST.find((a) => a.id === assetId)?.quality ?? 'aprobada';
  let q = initial;
  for (const ev of orderEvents(events)) {
    if (ev.kind !== 'set-quality' || ev.asset !== assetId) continue;
    if (ev.t < t || (ev.t === t && ev.seq < seq)) q = ev.quality;
  }
  return q;
}

/** Activo y finalidad sobre los que habla una solicitud, para elegir la celda de adecuación. */
function focusOf(run: RunResult, requestId: string): { asset: string | null; purpose: Purpose | null } {
  const req = run.evidence[requestId]?.request;
  if (!req) return { asset: null, purpose: null };
  const asset = req.operation === 'publish' ? req.from : req.operation === 'catalog-view' ? req.asset : 'shape' in req ? req.shape.source[0] : null;
  return { asset, purpose: req.purpose };
}

export function qualityModel(run: RunResult, events: readonly ScenarioEvent[], requestId: string): QualityModel {
  const req = run.evidence[requestId].request;
  const assetsAt: Asset[] = ASSET_LIST.filter((a) => QUALITY_ASSETS.includes(a.id)).map((a) => ({ ...a, quality: qualityAt(events, a.id, req.t, req.seq) }));
  const assets: AssetQualityRow[] = assetsAt.map((a) => ({
    id: a.id, layer: a.layer, quality: a.quality, qualityLabel: QUALITY_LABEL[a.quality], qualityGlyph: QUALITY_GLYPH[a.quality],
    subjectKey: a.dataSubjectColumn, hasConsent: a.columns.some((c) => c.id === 'consentimiento_marketing'),
  }));

  let gate: GateModel | null = null;
  const decision = run.requests[requestId].decision;
  const rule = decision.considered.find((c) => c.ruleId === 'P-PUBLISH-GOLD');
  if (req.operation === 'publish' && rule && rule.status !== 'no-aplica') {
    const source = assetsAt.find((a) => a.id === req.from);
    if (source) {
      const g = gateDecisionInput(source);
      const principal = decision.reasons[0];
      gate = {
        requestId, assetId: g.assetId, required: g.required, quality: g.quality, conditionHolds: g.conditionHolds, explanation: g.explanation, ruleStatus: rule.status,
        principal: principal ? `${principal.code} · ${REASON_LABEL[principal.code]}` : 'sin razón',
        consistent: g.conditionHolds === (rule.status === 'aplica'),
      };
    }
  }

  const cell = (a: Asset, purpose: Purpose): FitnessCell => {
    const f = fitness(a, purpose);
    return { assetId: a.id, purpose, fit: f.fit, technical: f.technicalQuality, criteria: f.criteria.map((c) => ({ id: c.id, label: CRITERION_LABEL[c.id], ok: c.ok, why: c.why })) };
  };
  const matrix = assetsAt.flatMap((a) => PURPOSES.map((p) => cell(a, p)));
  const focus = focusOf(run, requestId);
  const selected = focus.asset && focus.purpose ? matrix.find((c) => c.assetId === focus.asset && c.purpose === focus.purpose) ?? null : null;
  return { t: req.t, assets, gate, purposes: PURPOSES, matrix, selected };
}
