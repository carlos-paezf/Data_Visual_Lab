/**
 * Datos sintéticos fijos (spec §4.1) y escenarios S0, E1–E8 como `PipelineConfig` (línea B1).
 *
 * Aquí solo hay DATOS de entrada y cambios. Las cifras de §4.3 NO están escritas: las calcula el motor y las afirman
 * las pruebas. Las filas están en el orden de la spec: el ordinal de fila es la posición (1-based); T004, la segunda T001
 * y T006 son las filas excluidas del canónico.
 *
 * Convención de épocas (arquitectura §6): la época 0 es S0 y cada escenario «sobre S0» (E1–E4, E8) añade UNA época que
 * aplica su cambio y reprocesa. E7 encadena el cambio sin reprocesar (E1 sin reprocesar: salidas `stale`) y un reproceso
 * posterior sin cambios (versiones v1 y v2 coexisten; Clientes sigue en v1).
 */
import type { Change, Epoch, PipelineConfig, PipelineOptions, RuleSpec, SourceRow, SourceVersion } from '../contract';
import { deepFreeze } from '../util/freeze';

export const VENTAS_SCHEMA = ['txn', 'cliente', 'importe_cop', 'fecha'] as const;
export const CLIENTES_SCHEMA = ['cliente', 'nombre', 'ciudad', 'segmento', 'documento'] as const;

/** Ventas · transacciones (7 filas; 2.ª T001 = reenvío; T004 negativa; T006 con cliente inexistente). */
export const VENTAS_ROWS: readonly SourceRow[] = [
  { txn: 'T001', cliente: 'C01', importe_cop: 100000, fecha: '2026-11-02' },
  { txn: 'T002', cliente: 'C02', importe_cop: 50000, fecha: '2026-11-02' },
  { txn: 'T003', cliente: 'C03', importe_cop: 75000, fecha: '2026-11-03' },
  { txn: 'T004', cliente: 'C03', importe_cop: -20000, fecha: '2026-11-03' },
  { txn: 'T001', cliente: 'C01', importe_cop: 100000, fecha: '2026-11-02' },
  { txn: 'T006', cliente: 'C99', importe_cop: 30000, fecha: '2026-11-04' },
  { txn: 'T007', cliente: 'C07', importe_cop: 55000, fecha: '2026-11-04' },
];
/** CRM · clientes (4 filas; `documento` es restringido). */
export const CLIENTES_ROWS: readonly SourceRow[] = [
  { cliente: 'C01', nombre: 'Cliente 01', ciudad: 'Bogotá', segmento: 'empresa', documento: '900100001' },
  { cliente: 'C02', nombre: 'Cliente 02', ciudad: 'Medellín', segmento: 'pyme', documento: '900100002' },
  { cliente: 'C03', nombre: 'Cliente 03', ciudad: 'Bogotá', segmento: 'pyme', documento: '900100003' },
  { cliente: 'C07', nombre: 'Cliente 07', ciudad: 'Cali', segmento: 'empresa', documento: '900100007' },
];

/** Regla base: `importe_cop > 0` (versión 1). */
export const BASE_RULE: RuleSpec = { id: 'importe-positivo', version: 1, column: 'importe_cop', min: 0, inclusive: false };
/** Regla de E4: `importe_cop ≥ 60 000` (versión 2). */
export const E4_RULE: RuleSpec = { id: 'importe-positivo', version: 2, column: 'importe_cop', min: 60000, inclusive: true };

/** Instante simulado (ms) de las épocas de los escenarios: muy posterior a las ejecuciones de la época 0. */
export const EPOCH_AT = 100_000;

export const DEFAULT_OPTIONS: PipelineOptions = {
  dedupePolicy: 'keep-first',
  dimensionDedupe: false,
  catalog: { extra: [], remove: [] },
  evidenceLoss: [],
  emissionGaps: [],
  restrictedToGold: false,
  inference: false,
};

function source(schema: readonly string[], rows: readonly SourceRow[]): SourceVersion {
  return { version: 1, loadedAt: 0, schema: [...schema], rows: rows.map((r) => ({ ...r })) };
}

function build(parts: { epochs?: readonly Epoch[]; options?: Partial<PipelineOptions>; clientes?: readonly SourceRow[]; rule?: RuleSpec }): PipelineConfig {
  return {
    schemaVersion: 1,
    seed: 1,
    sources: { ventas: source(VENTAS_SCHEMA, VENTAS_ROWS), clientes: source(CLIENTES_SCHEMA, parts.clientes ?? CLIENTES_ROWS) },
    rule: parts.rule ?? BASE_RULE,
    epochs: parts.epochs ?? [],
    options: { ...DEFAULT_OPTIONS, ...parts.options },
  };
}

const epoch = (label: string, changes: readonly Change[], reprocess = true, at = EPOCH_AT): Epoch => ({ label, at, changes, reprocess });

export const E1_CHANGE: Change = { kind: 'set-cell', source: 'ventas', row: { key: 'T002' }, column: 'importe_cop', value: 65000 };
export const E2_CHANGE: Change = { kind: 'set-cell', source: 'clientes', row: { key: 'C02' }, column: 'ciudad', value: 'Bogotá' };
export const E3_CHANGE: Change = { kind: 'delete-row', source: 'ventas', row: { key: 'T003' } };
export const E4_CHANGE: Change = { kind: 'set-rule', rule: E4_RULE };
export const E5_CHANGE: Change = { kind: 'rename-column', source: 'ventas', from: 'importe_cop', to: 'monto_cop' };
export const E8_CHANGE: Change = { kind: 'set-cell', source: 'ventas', row: { key: 'T007' }, column: 'importe_cop', value: 550000 };

export const SCENARIO_IDS = ['S0', 'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8'] as const;
export type ScenarioId = (typeof SCENARIO_IDS)[number];

export const SCENARIO_TITLES: Readonly<Record<ScenarioId, string>> = {
  S0: 'S0 · escenario inicial',
  E1: 'E1 · T002 pasa a 65 000',
  E2: 'E2 · C02 cambia de Medellín a Bogotá',
  E3: 'E3 · se elimina T003',
  E4: 'E4 · regla importe_cop ≥ 60 000',
  E5: 'E5 · renombre importe_cop → monto_cop en Ventas',
  E6: 'E6 · pérdida de metadatos de la integración',
  E7: 'E7 · reprocesamiento tras E1',
  E8: 'E8 · error de captura: T007 = 550 000',
};

const RAW: Readonly<Record<ScenarioId, PipelineConfig>> = {
  S0: build({}),
  E1: build({ epochs: [epoch('E1 · T002 → 65 000', [E1_CHANGE])] }),
  E2: build({ epochs: [epoch('E2 · C02 → Bogotá', [E2_CHANGE])] }),
  E3: build({ epochs: [epoch('E3 · sin T003', [E3_CHANGE])] }),
  E4: build({ epochs: [epoch('E4 · regla ≥ 60 000', [E4_CHANGE])] }),
  E5: build({ epochs: [epoch('E5 · renombre en Ventas v2', [E5_CHANGE])] }),
  E6: build({ options: { evidenceLoss: [{ processId: 'integrate', epoch: 0 }] } }),
  E7: build({ epochs: [epoch('E1 sin reprocesar', [E1_CHANGE], false), epoch('Reprocesamiento', [], true, EPOCH_AT * 2)] }),
  E8: build({ epochs: [epoch('E8 · T007 = 550 000', [E8_CHANGE])] }),
};

/** Los escenarios, congelados en profundidad (el motor copia la configuración; no la muta). */
export const SCENARIOS: Readonly<Record<ScenarioId, PipelineConfig>> = deepFreeze(RAW);

export function scenarioConfig(id: ScenarioId): PipelineConfig {
  return SCENARIOS[id];
}

/** E1 sin reprocesar: Ventas v2 existe pero Gold e indicadores siguen en v1 (`stale`). */
export const E1_UNPROCESSED: PipelineConfig = deepFreeze(build({ epochs: [epoch('E1 sin reprocesar', [E1_CHANGE], false)] }));

/**
 * Incidente 4 (`join-duplication`): C01 aparece dos veces en CRM (mismo contenido). T001 empareja con dos filas de la
 * dimensión: Bogotá y el total se inflan por la multiplicidad declarada del join.
 */
const CLIENTES_C01_DUPLICADO: readonly SourceRow[] = [...CLIENTES_ROWS, { ...CLIENTES_ROWS[0] }];
export const INCIDENT4_JOIN_DUPLICATION: PipelineConfig = deepFreeze(build({ clientes: CLIENTES_C01_DUPLICADO }));
/** Recuperación del incidente 4: se deduplica la dimensión antes del join (`dedup.clientes`). */
export const INCIDENT4_RECOVERED: PipelineConfig = deepFreeze(build({ clientes: CLIENTES_C01_DUPLICADO, options: { dimensionDedupe: true } }));
/** Variante contradictoria (laboratorio): la fila repetida de C01 trae otra ciudad; T001 aporta a dos grupos. */
export const INCIDENT4_CONFLICTING: PipelineConfig = deepFreeze(
  build({ clientes: [...CLIENTES_ROWS, { ...CLIENTES_ROWS[0], ciudad: 'Medellín' }] }),
);
