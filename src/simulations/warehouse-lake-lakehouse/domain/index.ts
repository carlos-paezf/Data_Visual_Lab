/** API pública de la línea B1 del dominio Warehouse/Lake/Lakehouse (no re-exporta `table/`, que es de la línea B2). */
export * from './contract';
export * from './types';
export * from './util';
export * from './numeric';
export * from './scenario';
export * from './rules';
export * from './catalog';
export * from './storage/formats';
export * from './storage/objectStore';
export * from './storage/partitioning';
export * from './query/validate';
export * from './query/profiles';
export * from './query/planner';
export * from './query/executor';
export * from './query/render';
export * from './query/metrics';
export * from './reference';
/* Línea B3a (reproducción): piezas puras. Los escenarios que usan B1 y B2 a la vez viven en `../integration/`. */
export * from './run';
export * from './replay';
export * from './steps';
/* Línea B3b (gobernanza, cómputo, costos, incidentes, laboratorio, métricas). */
export * from './classification';
export * from './governance';
export * from './compute';
export * from './cost';
export * from './workloads';
export * from './metrics';
export * from './incidents';
export * from './lab';
