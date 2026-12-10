/**
 * API pública del dominio Data Lineage. Por ahora solo la línea B0 (contratos congelados).
 *
 * Las líneas B1, B2 y B3 NO editan este archivo en paralelo: cada una expone su sub-barril y el barril raíz lo integra
 * B-int (serial, corto). Líneas previstas:
 *   // B1: export * from './engine';  export * from './data/scenario';
 *   // B2: export * from './graph';   export * from './query';
 *   // B3: export * from './reference'; './incidents'; './lab'; './metrics'; './steps'; './replay';
 */
export * from './contract';
export * from './types';
export * from './ids';
export * from './limits';
export * from './util/canonical';
export * from './util/hash';
export * from './util/freeze';
