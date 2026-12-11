/**
 * Calidad como control (capítulo 12, M28, M12). Tres piezas puras:
 * - `setQuality`: el evento `set-quality` aplicado a la lista de activos.
 * - `gateDecisionInput`: explica por qué la condición `source-quality` de P-PUBLISH-GOLD pasa o falla. NO decide: la
 *   decisión (`condition-false`, `default-deny`, `rule-permit`) la toma el PDP (B1) con la misma condición.
 * - `fitness`: calidad técnica frente a adecuación al propósito (§0, fila «Calidad técnica frente a adecuación al propósito»).
 */
import { deepFreeze } from './util/freeze';
import type { Purpose, QualityState } from './contract';
import type { Asset, AssetId } from './types';

/** Devuelve los activos con la calidad de `assetId` cambiada. Un id desconocido deja la lista igual (copia congelada). */
export function setQuality(assets: readonly Asset[], assetId: AssetId, q: QualityState): readonly Asset[] {
  return deepFreeze(assets.map((a) => (a.id === assetId && a.quality !== q ? { ...a, quality: q } : a)));
}

export interface GateInput {
  readonly assetId: AssetId;
  /** Regla y condición que miran este dato (P-PUBLISH-GOLD, `source-quality`). */
  readonly ruleId: 'P-PUBLISH-GOLD';
  readonly required: QualityState;
  readonly quality: QualityState;
  /** `true` si la condición `source-quality` se cumple; la regla puede seguir sin aplicar por otras razones. */
  readonly conditionHolds: boolean;
  /** Razón que el PDP registra si la condición falla (junto con `default-deny`). */
  readonly reasonIfFails: 'condition-false';
  readonly explanation: string;
}

/** Entrada explicativa de la puerta de calidad para un activo de origen (M28). */
export function gateDecisionInput(asset: Asset, required: QualityState = 'aprobada'): GateInput {
  const conditionHolds = asset.quality === required;
  return deepFreeze({
    assetId: asset.id,
    ruleId: 'P-PUBLISH-GOLD' as const,
    required,
    quality: asset.quality,
    conditionHolds,
    reasonIfFails: 'condition-false' as const,
    explanation: conditionHolds
      ? `La calidad de ${asset.id} es «${asset.quality}», la que exige P-PUBLISH-GOLD: la condición se cumple y la regla puede aplicar.`
      : `La calidad de ${asset.id} es «${asset.quality}» y P-PUBLISH-GOLD exige «${required}»: la condición es falsa, la regla no aplica y la publicación queda en denegación por defecto.`,
  });
}

export interface FitnessCriterion {
  readonly id: 'calidad-tecnica' | 'granularidad-titular' | 'consentimiento-disponible';
  readonly ok: boolean;
  readonly why: string;
}

export interface Fitness {
  readonly assetId: AssetId;
  readonly purpose: Purpose;
  /** Calidad técnica: lo que mide la puerta. Necesaria, no suficiente. */
  readonly technicalQuality: QualityState;
  readonly fit: boolean;
  readonly criteria: readonly FitnessCriterion[];
}

/**
 * Finalidades que actúan sobre un titular concreto (decidir, contactar, atender o auditar su caso): exigen que el activo
 * conserve la clave del titular. Las agregadas (`analisis-comercial`, `modelado-analitico`, `operacion-plataforma`) no.
 */
const SUBJECT_LEVEL: readonly Purpose[] = ['marketing-directo', 'atencion-titular', 'auditoria-cumplimiento'];

/**
 * Adecuación al propósito: ejemplo DECLARATIVO, no una política ni un algoritmo de calidad. Criterio, en orden:
 * 1. `calidad-tecnica`: la calidad del activo es `aprobada` (lo único que ve la puerta de calidad).
 * 2. `granularidad-titular`: solo para finalidades sobre un titular; el activo debe tener `dataSubjectColumn`. Un agregado
 *    técnicamente perfecto (`gold.ventas_ciudad`) sirve para un tablero y no para decidir sobre una persona: ya no sabe de quién es cada fila.
 * 3. `consentimiento-disponible`: solo para `marketing-directo`; el activo debe traer `consentimiento_marketing`.
 * El activo es apto solo si cumple todos los criterios que aplican a la finalidad.
 */
export function fitness(asset: Asset, purpose: Purpose): Fitness {
  const criteria: FitnessCriterion[] = [
    { id: 'calidad-tecnica', ok: asset.quality === 'aprobada', why: asset.quality === 'aprobada' ? 'La calidad técnica está aprobada.' : 'La calidad técnica está rechazada: ningún propósito se sirve con este dato.' },
  ];
  if (SUBJECT_LEVEL.includes(purpose)) {
    const ok = asset.dataSubjectColumn !== null;
    criteria.push({ id: 'granularidad-titular', ok, why: ok ? `El activo conserva la clave del titular (${asset.dataSubjectColumn}).` : `La finalidad «${purpose}» actúa sobre un titular y el activo es agregado: no identifica a quién pertenece cada fila.` });
  }
  if (purpose === 'marketing-directo') {
    const ok = asset.columns.some((c) => c.id === 'consentimiento_marketing');
    criteria.push({ id: 'consentimiento-disponible', ok, why: ok ? 'El activo trae el consentimiento de marketing.' : 'El activo no trae el consentimiento de marketing: no se puede filtrar a quien consintió.' });
  }
  return deepFreeze({ assetId: asset.id, purpose, technicalQuality: asset.quality, fit: criteria.every((c) => c.ok), criteria });
}
