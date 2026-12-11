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
