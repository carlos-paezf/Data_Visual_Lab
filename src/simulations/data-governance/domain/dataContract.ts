/**
 * Contratos de datos productor → consumidor (capítulo 11, «Contratos y responsabilidades»).
 *
 * Un contrato declara lo que el productor promete entregar y lo que el consumidor puede esperar: esquema (columnas y tipos),
 * clasificación máxima, finalidades, nivel de servicio (frescura en ticks) y responsable. `checkContract` compara el
 * contrato con una entrega observada y devuelve las violaciones tipadas; no decide permisos (eso es el PDP) ni toca datos.
 *
 * Los contratos de ejemplo se construyen sobre el escenario canónico y NO son una política: son material didáctico ficticio.
 */
import { deepFreeze } from './util/freeze';
import { classificationRank } from './contract';
import { ASSETS, SUBJECTS } from './ids';
import { ASSET_LIST } from './data/scenario';
import type { Classification, Purpose } from './contract';
import type { AssetId, ColumnId, ColumnSpec, ConsumerId, SubjectId } from './types';

export interface ContractColumn {
  readonly id: ColumnId;
  readonly type: ColumnSpec['type'];
}

export interface DataContract {
  readonly id: string;
  readonly label: string;
  readonly producer: AssetId;
  readonly consumer: ConsumerId;
  readonly schema: readonly ContractColumn[];
  /** Clasificación máxima de cualquier columna entregada. */
  readonly maxClassification: Classification;
  /** Finalidades para las que el consumidor puede usar la entrega. */
  readonly purposes: readonly Purpose[];
  /** Frescura máxima admitida: edad de los datos, en ticks, al entregarse. */
  readonly freshnessTicks: number;
  /** Responsable del contrato (rinde cuentas ante un incumplimiento). */
  readonly responsible: SubjectId;
}

export interface DeliveredColumn extends ContractColumn {
  readonly classification: Classification;
}

/** Lo que el productor entregó realmente, observado en un tick. */
export interface Delivery {
  readonly producer: AssetId;
  readonly consumer: ConsumerId;
  readonly columns: readonly DeliveredColumn[];
  /** Finalidad con la que el consumidor usa la entrega. */
  readonly purpose: Purpose;
  /** Tick de la entrega. */
  readonly deliveredAt: number;
  /** Tick de la última actualización de los datos de origen. */
  readonly sourceUpdatedAt: number;
}

export type ContractViolation =
  | { readonly kind: 'schema-broken'; readonly column: ColumnId; readonly problem: 'missing' | 'type-changed' | 'undeclared'; readonly expected?: ColumnSpec['type']; readonly actual?: ColumnSpec['type'] }
  | { readonly kind: 'classification-exceeded'; readonly column: ColumnId; readonly classification: Classification; readonly max: Classification }
  | { readonly kind: 'purpose-violated'; readonly purpose: Purpose; readonly allowed: readonly Purpose[] }
  | { readonly kind: 'sla-missed'; readonly ageTicks: number; readonly maxTicks: number };

export type ContractViolationKind = ContractViolation['kind'];

/**
 * Compara contrato y entrega. Orden estable del resultado: esquema (columnas del contrato, luego las no declaradas),
 * clasificación (orden de entrega), finalidad y nivel de servicio.
 * - Esquema: falta una columna, cambia su tipo o llega una columna que el contrato no declara (el esquema es cerrado).
 * - Clasificación: una columna entregada supera `maxClassification`.
 * - Finalidad: la de la entrega no está entre las del contrato.
 * - Nivel de servicio: edad `deliveredAt − sourceUpdatedAt` mayor que `freshnessTicks` (una edad negativa no incumple).
 */
export function checkContract(contract: DataContract, delivery: Delivery): readonly ContractViolation[] {
  const out: ContractViolation[] = [];
  for (const c of contract.schema) {
    const got = delivery.columns.find((d) => d.id === c.id);
    if (!got) out.push({ kind: 'schema-broken', column: c.id, problem: 'missing', expected: c.type });
    else if (got.type !== c.type) out.push({ kind: 'schema-broken', column: c.id, problem: 'type-changed', expected: c.type, actual: got.type });
  }
  for (const d of delivery.columns) if (!contract.schema.some((c) => c.id === d.id)) out.push({ kind: 'schema-broken', column: d.id, problem: 'undeclared', actual: d.type });
  const max = classificationRank(contract.maxClassification);
  for (const d of delivery.columns) if (classificationRank(d.classification) > max) out.push({ kind: 'classification-exceeded', column: d.id, classification: d.classification, max: contract.maxClassification });
  if (!contract.purposes.includes(delivery.purpose)) out.push({ kind: 'purpose-violated', purpose: delivery.purpose, allowed: contract.purposes });
  const age = delivery.deliveredAt - delivery.sourceUpdatedAt;
  if (age > contract.freshnessTicks) out.push({ kind: 'sla-missed', ageTicks: age, maxTicks: contract.freshnessTicks });
  return deepFreeze(out);
}

// ── Ejemplos del capítulo 11 ─────────────────────────────────────────────────────────────────────────────────────────

export type ContractVariant = 'cumplido' | 'finalidad-violada' | 'esquema-roto' | 'sla-incumplido';

export interface ContractExample {
  readonly variant: ContractVariant;
  readonly contract: DataContract;
  readonly delivery: Delivery;
  /** Tipos DISTINTOS de violación que `checkContract` debe informar (vacío: cumplido); una variante puede repetir un tipo por columna. */
  readonly expected: readonly ContractViolationKind[];
}

const assetSpec = (id: AssetId): readonly ColumnSpec[] => {
  const a = ASSET_LIST.find((x) => x.id === id);
  if (!a) throw new Error(`activo desconocido en el escenario: ${id}`);
  return a.columns;
};

/** Contrato que declara las columnas de `asset` indicadas, con sus tipos del catálogo. */
function schemaOf(asset: AssetId, ...columns: ColumnId[]): readonly ContractColumn[] {
  const spec = assetSpec(asset);
  return columns.map((id) => {
    const c = spec.find((s) => s.id === id);
    if (!c) throw new Error(`columna desconocida: ${asset}.${id}`);
    return { id, type: c.type };
  });
}

/** Entrega fiel al catálogo del activo, para las columnas indicadas. */
function deliveredOf(asset: AssetId, ...columns: ColumnId[]): readonly DeliveredColumn[] {
  const spec = assetSpec(asset);
  return columns.map((id) => {
    const c = spec.find((s) => s.id === id)!;
    return { id, type: c.type, classification: c.classification };
  });
}

const CITY_COLS = ['ciudad', 'n_clientes', 'n_ventas', 'total'] as const;

/** Cuatro variantes del capítulo 11: una por tipo de resultado. */
export const CONTRACT_EXAMPLES: readonly ContractExample[] = deepFreeze([
  {
    variant: 'cumplido',
    contract: {
      id: 'DC-TABLERO',
      label: 'Ventas por ciudad para el tablero comercial',
      producer: ASSETS.goldVentasCiudad,
      consumer: 'tablero-comercial',
      schema: schemaOf(ASSETS.goldVentasCiudad, ...CITY_COLS),
      maxClassification: 'interno',
      purposes: ['analisis-comercial'],
      freshnessTicks: 7,
      responsible: SUBJECTS.owner,
    },
    delivery: { producer: ASSETS.goldVentasCiudad, consumer: 'tablero-comercial', columns: deliveredOf(ASSETS.goldVentasCiudad, ...CITY_COLS), purpose: 'analisis-comercial', deliveredAt: 20, sourceUpdatedAt: 18 },
    expected: [],
  },
  {
    // Incidente 3 (cambio de finalidad): los datos prometidos para el análisis comercial se usan en una campaña.
    variant: 'finalidad-violada',
    contract: {
      id: 'DC-CAMPANA',
      label: 'Ventas por ciudad para la campaña de marketing',
      producer: ASSETS.goldVentasCiudad,
      consumer: 'campana-marketing',
      schema: schemaOf(ASSETS.goldVentasCiudad, ...CITY_COLS),
      maxClassification: 'interno',
      purposes: ['analisis-comercial'],
      freshnessTicks: 7,
      responsible: SUBJECTS.owner,
    },
    delivery: { producer: ASSETS.goldVentasCiudad, consumer: 'campana-marketing', columns: deliveredOf(ASSETS.goldVentasCiudad, ...CITY_COLS), purpose: 'marketing-directo', deliveredAt: 20, sourceUpdatedAt: 19 },
    expected: ['purpose-violated'],
  },
  {
    // El productor cambia el tipo de `puntaje` y deja de entregar `segmento`.
    variant: 'esquema-roto',
    contract: {
      id: 'DC-MODELO',
      label: 'Segmentos para el modelo analítico',
      producer: ASSETS.goldSegmentos,
      consumer: 'modelo-segmentos',
      schema: schemaOf(ASSETS.goldSegmentos, 'cliente_seudonimo', 'segmento', 'puntaje'),
      maxClassification: 'interno',
      purposes: ['modelado-analitico'],
      freshnessTicks: 30,
      responsible: SUBJECTS.owner,
    },
    delivery: {
      producer: ASSETS.goldSegmentos,
      consumer: 'modelo-segmentos',
      columns: [
        { id: 'cliente_seudonimo', type: 'string', classification: 'interno' },
        { id: 'puntaje', type: 'string', classification: 'interno' },
      ],
      purpose: 'modelado-analitico',
      deliveredAt: 20,
      sourceUpdatedAt: 10,
    },
    expected: ['schema-broken'],
  },
  {
    // Esquema y finalidad intactos, pero los datos llegan con 9 ticks de edad frente a 1 prometido.
    variant: 'sla-incumplido',
    contract: {
      id: 'DC-VENTAS-DIA',
      label: 'Ventas de Silver con frescura diaria',
      producer: ASSETS.silverVentas,
      consumer: 'tablero-comercial',
      schema: schemaOf(ASSETS.silverVentas, 'txn', 'fecha', 'importe', 'canal'),
      maxClassification: 'interno',
      purposes: ['analisis-comercial'],
      freshnessTicks: 1,
      responsible: SUBJECTS.steward,
    },
    delivery: { producer: ASSETS.silverVentas, consumer: 'tablero-comercial', columns: deliveredOf(ASSETS.silverVentas, 'txn', 'fecha', 'importe', 'canal'), purpose: 'analisis-comercial', deliveredAt: 20, sourceUpdatedAt: 11 },
    expected: ['sla-missed'],
  },
] satisfies readonly ContractExample[]);
