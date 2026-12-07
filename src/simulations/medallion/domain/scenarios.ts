import { EVENTS_V1, EVENT_CAT_V2, EVENT_COR_001, EVENT_R09 } from './scenario';
import { emptyLake } from './ingest';
import { runPipeline } from './pipeline';
import type { Delivery, ExceptionGrant, LakeState, PipelineRun, PromotionPolicy, RunRequest, SilverWriteMode } from './types';

/**
 * Escenarios reproducibles de la especificación (§3–4). Cada función parte del estado indicado (o de un lago vacío) y
 * aplica la ejecución del escenario. Son funciones puras: la misma llamada devuelve el mismo resultado.
 */

export interface ScenarioResult {
  readonly state: LakeState;
  readonly run: PipelineRun;
}
export interface ScenarioOptions {
  readonly policy?: PromotionPolicy;
  readonly idempotentIngest?: boolean;
  readonly silverWriteMode?: SilverWriteMode;
}

const step = (from: LakeState, request: RunRequest, o: ScenarioOptions): ScenarioResult =>
  runPipeline(from, { ...request, ...(o.policy ? { policy: o.policy } : {}), ...(o.idempotentIngest !== undefined ? { idempotentIngest: o.idempotentIngest } : {}), ...(o.silverWriteMode ? { silverWriteMode: o.silverWriteMode } : {}) });

/** v1 base: ocho ventas y cat-v1 → Silver 4/3/1 → `ventas_por_ciudad@1` (280.000). */
export const scenarioV1 = (o: ScenarioOptions = {}, from: LakeState = emptyLake()): ScenarioResult => step(from, { kind: 'initial', deliveries: EVENTS_V1 }, o);
/** v2: reprocesa desde Bronze con la corrección COR-001 (evento propio) y cat-v2 → `@2` (400.000); `@1` sigue consultable. */
export const scenarioV2 = (o: ScenarioOptions = {}, from: LakeState = scenarioV1(o).state): ScenarioResult =>
  step(from, { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2] }, o);
/** v3: ingestión incremental de R09 con el evento EV-0009 → `@3` (420.000). */
export const scenarioV3 = (o: ScenarioOptions = {}, from: LakeState = scenarioV2(o).state): ScenarioResult =>
  step(from, { kind: 'incremental', deliveries: [EVENT_R09] }, o);

/** Reentrega del evento EV-0009 (misma carga, otro instante de recepción). */
export const redelivery = (d: Delivery = EVENT_R09, afterMinutes = 30): Delivery => ({ ...d, receivedAt: d.receivedAt + afterMinutes });
/** v3 reintento: reentrega de EV-0009. Con idempotencia el total se mantiene en 420.000. */
export const scenarioV3Retry = (o: ScenarioOptions = {}, from: LakeState = scenarioV3(o).state): ScenarioResult =>
  step(from, { kind: 'retry', deliveries: [redelivery()] }, o);

/** Variante no idempotente: sin idempotencia en la ingestión Y con escritura Silver en `append` → 440.000. */
export const scenarioNonIdempotent = (): ScenarioResult => scenarioV3Retry({ idempotentIngest: false, silverWriteMode: 'append' });
/** Variante con una sola protección rota: el total sigue en 420.000. */
export const scenarioOnlyIngestUnprotected = (): ScenarioResult => scenarioV3Retry({ idempotentIngest: false, silverWriteMode: 'merge' });
export const scenarioOnlyAppendUnprotected = (): ScenarioResult => scenarioV3Retry({ idempotentIngest: true, silverWriteMode: 'append' });

/** Fallo de publicación: tras v1 publicada, el reprocesamiento v2 falla al escribir Gold; la publicación vigente sigue intacta. */
export const scenarioPublishFailure = (): ScenarioResult & { readonly before: LakeState } => {
  const v1 = scenarioV1();
  return { ...runPipeline(v1.state, { kind: 'reprocess', deliveries: [EVENT_COR_001, EVENT_CAT_V2], failPublish: true }), before: v1.state };
};
/** Recuperación: el reintento reanuda desde el último checkpoint válido y publica. */
export const scenarioPublishRecovery = (): ScenarioResult => runPipeline(scenarioPublishFailure().state, { kind: 'retry' });

/** Variante estricta: política block-all en v1; la condición bloqueante (referencial) impide publicar Gold. */
export const scenarioStrict = (): ScenarioResult => scenarioV1({ policy: 'block-all' });

/** Concesión GR-001: el Data Steward exceptúa la regla de fecha estricta de R06 en bronze→silver. */
export const GRANT_GR_001: ExceptionGrant = Object.freeze({
  grantId: 'GR-001', gate: 'bronze→silver', ruleId: 'R-FECHA-ESTRICTA', recordId: 'R06', authorizedBy: 'Data Steward', reason: 'corrección solicitada a la fuente',
});
/** v1 con authorized-exception y la concesión GR-001: 5 promovidas (R06 por excepción, fecha null), Cali 95.000, total 320.000. */
export const scenarioException = (grants: readonly ExceptionGrant[] = [GRANT_GR_001]): ScenarioResult =>
  runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'authorized-exception', exceptions: grants });
