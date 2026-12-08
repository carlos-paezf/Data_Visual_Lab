import { CONTRACT_SETS, CONTRACTS_V1, GATES, RULESETS, RULES_V1 } from '../../domain';
import type { CheckResult, CheckStatus, ConditionType, DataContract, GateId, Operation, RuleDef, RuleKind, RuleSet, Severity } from '../../domain/types';
import type { MedView } from '../../state/view';

/**
 * Modelo de la vista de contratos: datos derivados del motor y de los contratos declarativos. Nada de lo que muestra la vista se
 * escribe a mano: versiones, reglas, umbrales, condiciones y resultados salen de `domain/`.
 */

const TRAMO_LABEL: Readonly<Record<GateId, string>> = {
  'ingest→bronze': 'Ingestión → Bronze', 'bronze→silver': 'Bronze → Silver', 'silver→gold': 'Silver → Gold', 'gold→consumo': 'Gold → consumo',
};
export const TRAMOS: readonly { readonly id: GateId; readonly label: string }[] = GATES.map((id) => ({ id, label: TRAMO_LABEL[id] }));

export const contractSet = (version: string): readonly DataContract[] => (Object.hasOwn(CONTRACT_SETS, version) ? CONTRACT_SETS[version] : CONTRACTS_V1);
export const rulesetOf = (contractVersion: string): RuleSet => RULESETS[contractVersion === '2.0' ? 'rules-v2' : 'rules-v1'] ?? RULES_V1;
export const contractOf = (version: string, gate: GateId): DataContract => contractSet(version).find((c) => c.gate === gate) ?? contractSet(version)[0];
/** Versión de contratos que usó la ejecución de la variante (1.0 por defecto). */
export const runContractVersion = (view: MedView): string => view.mr.run.request.contractVersion ?? '1.0';

export const SEVERITY_LABEL: Readonly<Record<Severity, string>> = { blocking: 'bloqueante', error: 'error', warning: 'aviso' };
export const SEVERITY_GLYPH: Readonly<Record<Severity, string>> = { blocking: '⛔', error: '✕', warning: '△' };

export const TYPE_LABEL: Readonly<Record<ConditionType, string>> = {
  'technical-contract': 'contrato técnico', 'business-rule': 'regla de negocio', 'quality-expectation': 'expectativa de calidad', sla: 'SLA', acceptance: 'condición de aceptación',
};
/** Qué significa cada tipo (principio general; los ejemplos son del escenario). */
export const TYPE_HELP: Readonly<Record<ConditionType, string>> = {
  'technical-contract': 'Forma de los datos: esquema, tipos, claves, conservación y reconciliación.',
  'business-rule': 'Significado de negocio: qué se considera una venta válida (por ejemplo, un importe mínimo).',
  'quality-expectation': 'Umbral de calidad medido sobre el conjunto: filas mínimas, tasa de rechazo.',
  sla: 'Compromiso de servicio: entrega de las fuentes y cobertura mínima.',
  acceptance: 'Condición para que el consumidor acepte el producto: catálogo disponible, clasificación autorizada.',
};

export const KIND_LABEL: Readonly<Record<RuleKind, string>> = {
  required: 'campos obligatorios', 'parse-amount': 'formato del importe', 'non-negative': 'importe no negativo', 'amount-range': 'rango de importe', 'strict-date': 'fecha estricta',
  'normalize-city': 'ciudad normalizada', referential: 'integridad referencial', 'dedupe-business-key': 'duplicado por clave de negocio', 'amount-min': 'importe mínimo',
};

const SHORT: Readonly<Record<string, string>> = {
  'R-OBLIGATORIOS': 'obligatorios', 'R-IMPORTE-FORMATO': 'formato del importe', 'R-IMPORTE-NO-NEGATIVO': 'importe no negativo', 'R-IMPORTE-MINIMO': 'importe mínimo',
  'R-FECHA-ESTRICTA': 'fecha estricta', 'R-CIUDAD-NORMALIZADA': 'ciudad normalizada', 'R-REFERENCIAL-CLIENTE': 'referencial de cliente', 'R-DEDUP-TXN': 'duplicado por transacción',
};
/** Bajo el candado de evaluación la regla se nombra por su significado, no por su identificador (el id es un indicio de la respuesta). */
export const ruleLabel = (id: string, locked: boolean): string => (locked ? (Object.hasOwn(SHORT, id) ? SHORT[id] : 'regla') : id);

export const COMPAT_HELP: Readonly<Record<DataContract['compatibility'], string>> = {
  backward: 'hacia atrás: los consumidores actuales siguen leyendo los datos nuevos',
  forward: 'hacia delante: los productores actuales siguen siendo válidos para el esquema nuevo',
  full: 'total: hacia atrás y hacia delante',
  none: 'sin garantía de compatibilidad',
};

export const STATUS_LABEL: Readonly<Record<CheckStatus, string>> = {
  pass: 'cumplido', fail: 'incumplido', 'not-applicable': 'no aplicable', 'insufficient-evidence': 'sin evidencia suficiente', 'technical-error': 'error técnico', pending: 'pendiente',
};
export const STATUS_GLYPH: Readonly<Record<CheckStatus, string>> = { pass: '✓', fail: '✕', 'not-applicable': '–', 'insufficient-evidence': '?', 'technical-error': '⚠', pending: '…' };

/** Tramo (gate) de la operación activa: el contrato que se está aplicando en este instante. */
export function gateOfOp(op: Operation | null): GateId {
  if (!op) return 'ingest→bronze';
  switch (op.kind) {
    case 'ingest-event': return 'ingest→bronze';
    case 'gate-decision': return GATES.includes(op.input.gate as GateId) ? (op.input.gate as GateId) : 'bronze→silver';
    case 'aggregate': case 'compute-indicator': case 'build-detail': return 'silver→gold';
    case 'publish': case 'publish-failed': case 'noop': return 'gold→consumo';
    default: return 'bronze→silver';
  }
}

export interface EvaluatedCheck { readonly check: CheckResult; readonly scope: 'record' | 'set'; readonly evaluated: boolean }

/**
 * Comprobaciones de un gate en el instante actual. Una comprobación por registro se evalúa cuando se aplica su operación de
 * validación; una de conjunto, cuando se aplica la decisión del gate. Las que aún no se evaluaron se rotulan pendientes.
 */
export function evaluatedChecks(view: MedView, gate: GateId): EvaluatedCheck[] {
  const g = view.mr.run.gates.find((x) => x.gate === gate);
  if (!g) return [];
  const applied = view.mr.run.operations.slice(0, view.position);
  const validated = new Set(applied.filter((o) => o.kind === 'validate').flatMap((o) => o.effect.recordIds));
  const done = applied.some((o) => o.kind === 'gate-decision' && o.input.gate === gate);
  return g.checks.map((check) => ({ check, scope: check.recordId === undefined ? 'set' : 'record', evaluated: check.recordId === undefined ? done : done || validated.has(check.recordId) }));
}

export interface ViolationRow {
  readonly ruleId: string;
  readonly scope: 'record' | 'set';
  readonly severity: Severity;
  readonly status: CheckStatus;
  readonly records: readonly string[];
  readonly observed: readonly string[];
  readonly expected: string;
  readonly exceptionRefs: readonly string[];
}

/** Reglas y condiciones que incumple el conjunto en este instante (fallo, sin evidencia o error técnico), agrupadas por regla. */
export function violationsAt(view: MedView, gate: GateId): ViolationRow[] {
  const rows = new Map<string, { row: Omit<ViolationRow, 'records' | 'observed' | 'exceptionRefs'>; records: string[]; observed: string[]; refs: string[] }>();
  for (const { check, scope, evaluated } of evaluatedChecks(view, gate)) {
    if (!evaluated || !(check.status === 'fail' || check.status === 'insufficient-evidence' || check.status === 'technical-error')) continue;
    const key = `${check.ruleId}|${check.status}`;
    const hit = rows.get(key) ?? { row: { ruleId: check.ruleId, scope, severity: check.severity, status: check.status, expected: check.expected }, records: [], observed: [], refs: [] };
    if (check.recordId) hit.records.push(check.recordId);
    hit.observed.push(check.observed ?? '—');
    if (check.exceptionRef) hit.refs.push(check.exceptionRef);
    rows.set(key, hit);
  }
  return [...rows.values()].map((h) => ({ ...h.row, records: h.records, observed: h.observed, exceptionRefs: [...new Set(h.refs)] }));
}

/** Reglas del contrato con su definición en el conjunto de reglas de la versión (la regla puede no existir si el contrato referencia otra). */
export function ruleRows(contract: DataContract, rules: RuleSet): { id: string; def: RuleDef | null }[] {
  return contract.rules.map((id) => ({ id, def: rules.rules.find((r) => r.id === id) ?? null }));
}

export const paramsText = (def: RuleDef): string => Object.entries(def.params).map(([k, v]) => `${k}=${String(v)}`).join(', ') || '—';
