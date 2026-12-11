/**
 * Modelo puro de la vista `contract` (agente D2, Incremento D): sin React.
 *
 * Contrato de datos frente a entrega: lo que el productor promete (esquema, clasificación máxima, finalidades, frescura, responsable)
 * frente a lo que entregó, y dónde se viola. Los cuatro ejemplos son `CONTRACT_EXAMPLES` del dominio (`dataContract.ts`) y la
 * comprobación es `checkContract`; este modelo solo les da forma de lectura. Cuando el ejemplo es el cambio de finalidad
 * (incidente 3), la finalidad entregada se contrasta con el uso que registró la ejecución (`run.findings.purposeDeviations`).
 *
 * Un contrato NO es una política: la decisión de acceso (PDP) y el contrato (productor → consumidor) son controles distintos.
 */
import type { RunResult } from '../../domain';
import { CONTRACT_EXAMPLES, checkContract, type ContractExample, type ContractVariant, type ContractViolation, type ContractViolationKind } from '../../domain/dataContract';

export type { ContractVariant, ContractViolationKind };

export const CONTRACT_VARIANTS: readonly ContractVariant[] = CONTRACT_EXAMPLES.map((e) => e.variant);

export type CheckId = 'schema' | 'classification' | 'purpose' | 'sla';
export const CHECK_LABEL: Readonly<Record<CheckId, string>> = { schema: 'Esquema', classification: 'Clasificación máxima', purpose: 'Finalidad', sla: 'Nivel de servicio' };
const KIND_OF: Readonly<Record<ContractViolationKind, CheckId>> = { 'schema-broken': 'schema', 'classification-exceeded': 'classification', 'purpose-violated': 'purpose', 'sla-missed': 'sla' };

export interface ColumnRow {
  readonly column: string;
  readonly promised: string;
  readonly delivered: string;
  readonly classification: string | null;
  readonly problem: 'ok' | 'missing' | 'type-changed' | 'undeclared' | 'classification';
}

export interface CheckRow {
  readonly id: CheckId;
  readonly promised: string;
  readonly delivered: string;
  readonly violated: boolean;
  readonly detail: string;
}

export interface PurposeUse {
  readonly requestId: string;
  readonly decided: string | null;
  readonly used: string | null;
}

export interface ContractModel {
  readonly variant: ContractVariant;
  readonly id: string;
  readonly label: string;
  readonly producer: string;
  readonly consumer: string;
  readonly responsible: string;
  readonly columns: readonly ColumnRow[];
  readonly checks: readonly CheckRow[];
  readonly violations: readonly ContractViolation[];
  readonly expected: readonly ContractViolationKind[];
  /** Los tipos de violación informados coinciden con los que el ejemplo declara. */
  readonly matchesExpected: boolean;
  readonly deliveredAt: number;
  readonly sourceUpdatedAt: number;
  readonly ageTicks: number;
  readonly freshnessTicks: number;
  /** Uso registrado por la ejecución cuando el ejemplo es el cambio de finalidad (incidente 3). */
  readonly use: PurposeUse | null;
}

export const isContractVariant = (id: string): id is ContractVariant => CONTRACT_VARIANTS.includes(id as ContractVariant);

export const exampleOf = (variant: ContractVariant): ContractExample => CONTRACT_EXAMPLES.find((e) => e.variant === variant) ?? CONTRACT_EXAMPLES[0];

export function contractModel(variant: ContractVariant, run: RunResult | null = null): ContractModel {
  const deviation = run ? run.findings.purposeDeviations[0] : undefined;
  return build(exampleOf(variant), deviation ? { requestId: deviation.requestId, decided: deviation.decided, used: deviation.used } : null);
}

function build(ex: ContractExample, deviation: PurposeUse | null): ContractModel {
  const { contract, delivery } = ex;
  const violations = checkContract(contract, delivery);
  const kinds = [...new Set(violations.map((v) => v.kind))];
  const of = (k: ContractViolationKind) => violations.filter((v) => v.kind === k);

  const columns: ColumnRow[] = [];
  for (const c of contract.schema) {
    const got = delivery.columns.find((d) => d.id === c.id);
    const over = of('classification-exceeded').some((v) => v.kind === 'classification-exceeded' && v.column === c.id);
    columns.push({
      column: c.id, promised: c.type, delivered: got ? got.type : '—', classification: got?.classification ?? null,
      problem: !got ? 'missing' : got.type !== c.type ? 'type-changed' : over ? 'classification' : 'ok',
    });
  }
  for (const d of delivery.columns) if (!contract.schema.some((c) => c.id === d.id)) columns.push({ column: d.id, promised: '—', delivered: d.type, classification: d.classification, problem: 'undeclared' });

  const schemaBad = of('schema-broken').length > 0;
  const purposeBad = of('purpose-violated').length > 0;
  const age = delivery.deliveredAt - delivery.sourceUpdatedAt;
  const checks: CheckRow[] = [
    { id: 'schema', promised: `${contract.schema.length} columnas con tipo`, delivered: `${delivery.columns.length} columnas`, violated: schemaBad, detail: schemaBad ? of('schema-broken').map((v) => (v.kind === 'schema-broken' ? `${v.column}: ${v.problem}` : '')).join('; ') : 'sin diferencias' },
    { id: 'classification', promised: `hasta ${contract.maxClassification}`, delivered: delivery.columns.map((d) => d.classification).sort().filter((x, i, a) => a.indexOf(x) === i).join(', '), violated: of('classification-exceeded').length > 0, detail: of('classification-exceeded').length > 0 ? 'una columna supera la clasificación máxima' : 'ninguna columna la supera' },
    { id: 'purpose', promised: contract.purposes.join(', '), delivered: delivery.purpose, violated: purposeBad, detail: purposeBad ? 'la finalidad de la entrega no figura en el contrato' : 'la finalidad figura en el contrato' },
    { id: 'sla', promised: `frescura ≤ ${contract.freshnessTicks}`, delivered: `edad ${age}`, violated: of('sla-missed').length > 0, detail: of('sla-missed').length > 0 ? 'los datos llegaron más viejos de lo prometido' : 'dentro de lo prometido' },
  ];
  return {
    variant: ex.variant, id: contract.id, label: contract.label, producer: contract.producer, consumer: contract.consumer, responsible: contract.responsible,
    columns, checks, violations, expected: ex.expected, matchesExpected: kinds.length === ex.expected.length && ex.expected.every((k) => kinds.includes(k)),
    deliveredAt: delivery.deliveredAt, sourceUpdatedAt: delivery.sourceUpdatedAt, ageTicks: age, freshnessTicks: contract.freshnessTicks,
    use: ex.variant === 'finalidad-violada' ? deviation : null,
  };
}

export { KIND_OF };
