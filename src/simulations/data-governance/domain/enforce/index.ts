/** PEP (especificación §5.1): aplicación de obligaciones, redacción y metadatos. No importa `policy/`. */
export { enforce } from './pipeline';
export type { EnforceDeps, EnforceOutcome } from './pipeline';
export type { EnforceHooks } from './hooks';
export { REDACTED, createRedactor, literalClass } from './redact';
export type { Redactor } from './redact';
export { MASK_TOTAL } from './mask';
export { pseudonymize } from './pseudonym';
export { STAGES, STRENGTH, stageIndex, strengthOf } from './strength';
export type { Stage, StrengthName } from './strength';
export { answeredPopulation } from '../query/differencing';
