/**
 * API pública del dominio Data Lineage. La interfaz (Incremento C) importa SOLO de este archivo.
 *
 * Contratos (B0): contract, types, ids, limits, util. Sub-barriles: motor y escenarios (B1), grafo y consultas (B2),
 * referencia independiente, incidentes, laboratorio, métricas, guion y repetición (B3). La API de pruebas
 * (`testing/`: ganchos de mutación) NO se exporta aquí a propósito.
 */
export * from './contract';
export * from './types';
export * from './ids';
export * from './limits';
export * from './util/canonical';
export * from './util/hash';
export * from './util/freeze';
export * from './engine';
export * from './data/scenario';
export * from './graph';
export * from './query';
export * from './reference';
export * from './incidents';
export * from './lab';
export * from './metrics';
export * from './steps';
export * from './replay';
