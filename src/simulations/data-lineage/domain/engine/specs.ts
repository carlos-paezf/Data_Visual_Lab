/**
 * Especificación estática del pipeline (línea B1): procesos, operaciones, esquemas fijos. Las cotas de validación viven en ../limits.
 *
 * El pipeline es el de la spec §4.2: dos ingestas, validación, deduplicación, integración (join + project), agregación,
 * indicadores y consumo. La variante `dimensionDedupe` añade el proceso `dedupe-clientes` y cambia la dimensión del join
 * de `raw.clientes` a `dedup.clientes` (recuperación del incidente 4).
 */
import type { DatasetId, OperationKind } from '../contract';

export const PROCESS_IDS = [
  'ingest-crm',
  'ingest-ventas',
  'dedupe-clientes',
  'validate',
  'dedupe',
  'integrate',
  'aggregate',
  'indicators',
  'consume',
] as const;
export type ProcessId = (typeof PROCESS_IDS)[number];

export interface OpSpec {
  /** Etiqueta de instancia (kebab); forma el `OpId` junto con la ejecución. */
  readonly name: string;
  readonly kind: OperationKind;
}
export interface ProcessSpec {
  readonly id: ProcessId;
  readonly inputs: readonly DatasetId[];
  readonly outputs: readonly DatasetId[];
  readonly ops: readonly OpSpec[];
}

/** Esquemas fijos de las capas derivadas (spec A6: `project` de Silver ampliado; Gold con SUM y COUNT). */
export const SILVER_SCHEMA = ['txn', 'cliente_id', 'importe_cop', 'fecha', 'mes', 'ciudad', 'documento'] as const;
export const GOLD_SCHEMA = ['ciudad', 'total_cop', 'n_ventas'] as const;
/** Gold con PipelineOptions.restrictedToGold (incidente 10): añade documento (el mínimo del grupo; atributo restringido). */
export const GOLD_SCHEMA_RESTRICTED = ['ciudad', 'total_cop', 'n_ventas', 'documento'] as const;
export const goldSchemaOf = (restrictedToGold: boolean): readonly string[] => (restrictedToGold ? GOLD_SCHEMA_RESTRICTED : GOLD_SCHEMA);
export const IND_TOTAL_SCHEMA = ['total_cop'] as const;
export const IND_CITY_SCHEMA = ['ciudad', 'total_cop'] as const;

/** Columna clave de cada fuente (para resolver `RowSel`) y de cada deduplicación. */
export const SOURCE_KEY_COLUMN = { ventas: 'txn', clientes: 'cliente' } as const;
export const SOURCE_DATASET = { ventas: 'ventas.transacciones', clientes: 'crm.clientes' } as const satisfies Record<string, DatasetId>;

/** Columna que usa cada proceso de deduplicación como clave (la comparten el motor y la plantilla de emisión). */
export const dedupeKeyOf = (proc: Pick<ProcessSpec, 'id'>): string => (proc.id === 'dedupe-clientes' ? 'cliente' : 'txn');

/** Dimensión del join según la variante estructural. */
export function dimensionOf(dimensionDedupe: boolean): DatasetId {
  return dimensionDedupe ? 'dedup.clientes' : 'raw.clientes';
}

/** Procesos del pipeline en orden de ejecución. `dedupe-clientes` solo existe con `dimensionDedupe`. */
export function processSpecs(dimensionDedupe: boolean): readonly ProcessSpec[] {
  const dim = dimensionOf(dimensionDedupe);
  const specs: ProcessSpec[] = [
    { id: 'ingest-crm', inputs: ['crm.clientes'], outputs: ['raw.clientes'], ops: [{ name: 'ingest', kind: 'ingest' }] },
    { id: 'ingest-ventas', inputs: ['ventas.transacciones'], outputs: ['raw.transacciones'], ops: [{ name: 'ingest', kind: 'ingest' }] },
  ];
  if (dimensionDedupe) {
    specs.push({ id: 'dedupe-clientes', inputs: ['raw.clientes'], outputs: ['dedup.clientes'], ops: [{ name: 'dedupe', kind: 'dedupe' }] });
  }
  specs.push(
    { id: 'validate', inputs: ['raw.transacciones'], outputs: ['val.transacciones'], ops: [{ name: 'validate', kind: 'validate' }] },
    { id: 'dedupe', inputs: ['val.transacciones'], outputs: ['dedup.transacciones'], ops: [{ name: 'dedupe', kind: 'dedupe' }] },
    {
      id: 'integrate',
      inputs: ['dedup.transacciones', dim],
      outputs: ['silver.ventas'],
      ops: [
        { name: 'join', kind: 'join' },
        { name: 'project', kind: 'project' },
      ],
    },
    { id: 'aggregate', inputs: ['silver.ventas'], outputs: ['gold.ventas_ciudad'], ops: [{ name: 'aggregate', kind: 'aggregate' }] },
    {
      id: 'indicators',
      inputs: ['gold.ventas_ciudad'],
      outputs: ['ind.total_ventas', 'ind.ventas_por_ciudad'],
      ops: [
        { name: 'total', kind: 'compute' },
        { name: 'by-city', kind: 'compute' },
      ],
    },
    {
      id: 'consume',
      inputs: ['ind.total_ventas', 'ind.ventas_por_ciudad'],
      outputs: [],
      ops: [
        { name: 'consume-tablero', kind: 'consume' },
        { name: 'consume-reporte', kind: 'consume' },
      ],
    },
  );
  return specs;
}
