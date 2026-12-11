/**
 * Superficie pública del dominio de Data Governance. B0 expone contratos, tipos, identificadores, límites y datos;
 * B1–B5 añaden el PDP, el PEP, el ciclo de vida, la auditoría y `runScenario` (especificación A.11).
 */
export * from './contract';
export type * from './types';
export * from './ids';
export * from './limits';
export { ASSET_LIST, SUBJECT_LIST, TABLES, RETENTION, HOLDS, CONTACT_COLUMNS, CLIENTES_ROWS, VENTAS_ROWS } from './data/scenario';
export { POLICY_V1, POLICY_V2, POLICIES } from './data/policies';
export { MATRIX, CONSUMERS, LEAK_PATTERNS, G1, EX01, EX_GOLD } from './data/matrix';
export type { MatrixCase, Expectation, MatrixFacts } from './data/matrix';

// B5: auditoría, impacto, incidentes, métricas y ejecución.
export { GENESIS_HASH, createAuditLog, hashRecord, pepSeqGaps, pepSeqMonotone, reconcile, requestShapeOf, verifyChain } from './audit';
export type { AuditDraft, AuditLog, ChainVerification, FindingKind, PepSeqGap, ReconciliationFinding } from './audit';
export { compareConsumers, impactReport, reclassificationImpact } from './impact';
export type { ConsumerSource, Hooks, ImpactRecord } from './impact';
export { INCIDENTS, INCIDENT_CATALOG, INCIDENT_PEPS, accessReview, activation, classificationDrift, detectAll, incidentById, recovery } from './incidents';
export type { Detection, DetectWindow, IncidentDefinition } from './incidents';
export { computeMetrics, leastPrivilege, metricValue, reachable } from './metrics';
export { DEFAULT_BASE, SCENARIO_EVENTS, orderEvents, runScenario } from './run';
export type { Base, RunInput, RunResult, RequestOutcome, RequestEvidence } from './run';
export type { Delivered, RequestRecord, ServedVia } from './engine';
