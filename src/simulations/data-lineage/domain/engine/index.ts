/** Motor del pipeline (línea B1). No importa grafo ni consultas (A5). */
export { runPipeline, canonicalJson } from './runPipeline';
export { parsePipelineConfig } from './parseConfig';
export { processSpecs, PROCESS_IDS, dimensionOf, SILVER_SCHEMA, GOLD_SCHEMA, IND_TOTAL_SCHEMA, IND_CITY_SCHEMA, MAX_ABS, MAX_COLUMNS, MAX_EPOCHS } from './specs';
export type { ProcessId, ProcessSpec, OpSpec } from './specs';
