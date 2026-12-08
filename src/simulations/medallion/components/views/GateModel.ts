import { decideGate } from '../../domain';
import type { CheckResult, CheckStatus, GateDecision, GateId, GateOutcome, Operation, PromotionPolicy, Severity } from '../../domain/types';
import type { MedView } from '../../state/view';

/**
 * Modelo de la vista de Quality Gates: separa el resultado de cada validación (`CheckResult.status`) de la decisión agregada
 * del gate (`GateDecision.decision`) y el estado del producto (calculado, candidato, publicado). Todo sale del motor y de la
 * posición de la reproducción; nada se escribe a mano.
 */

export const DECISION_GATES: readonly { readonly id: GateId; readonly label: string }[] = [
  { id: 'bronze→silver', label: 'Bronze → Silver' }, { id: 'silver→gold', label: 'Silver → Gold' }, { id: 'gold→consumo', label: 'Gold → consumo' },
];

export const STATUS_ORDER: readonly CheckStatus[] = ['pass', 'fail', 'not-applicable', 'insufficient-evidence', 'technical-error', 'pending'];
export const STATUS_LABEL: Readonly<Record<CheckStatus, string>> = {
  pass: 'cumplido', fail: 'incumplido', 'not-applicable': 'no aplicable', 'insufficient-evidence': 'sin evidencia suficiente', 'technical-error': 'error técnico', pending: 'pendiente',
};
export const STATUS_GLYPH: Readonly<Record<CheckStatus, string>> = { pass: '✓', fail: '✕', 'not-applicable': '–', 'insufficient-evidence': '?', 'technical-error': '⚠', pending: '…' };

export const DECISION_LABEL: Readonly<Record<GateOutcome, string>> = { authorized: 'autorizada', partial: 'parcial', blocked: 'bloqueada', 'review-required': 'revisión requerida' };
export const DECISION_GLYPH: Readonly<Record<GateOutcome, string>> = { authorized: '✓', partial: '◐', blocked: '⛔', 'review-required': '⏸' };

export const SEVERITY_LABEL: Readonly<Record<Severity, string>> = { blocking: 'bloqueante', error: 'error', warning: 'aviso' };
export const SEVERITY_GLYPH: Readonly<Record<Severity, string>> = { blocking: '⛔', error: '✕', warning: '△' };

export const POLICY_LABEL: Readonly<Record<PromotionPolicy, string>> = {
  'reject-affected': 'reject-affected (excluir los registros afectados)', 'block-all': 'block-all (bloquear todo el conjunto)', 'allow-warnings': 'allow-warnings (los avisos pasan)',
  'require-review': 'require-review (pedir revisión humana)', 'authorized-exception': 'authorized-exception (concesiones explícitas)',
};
export const policyOf = (view: MedView): PromotionPolicy => view.mr.run.request.policy ?? 'reject-affected';

const RULE_SHORT: Readonly<Record<string, string>> = {
  'R-OBLIGATORIOS': 'campos obligatorios', 'R-IMPORTE-FORMATO': 'formato del importe', 'R-IMPORTE-NO-NEGATIVO': 'importe no negativo', 'R-FECHA-ESTRICTA': 'fecha estricta',
  'R-CIUDAD-NORMALIZADA': 'ciudad en el catálogo', 'R-REFERENCIAL-CLIENTE': 'cliente en el catálogo',
};
/** Bajo el candado la validación se nombra por su significado: el identificador de la regla es un indicio de la respuesta. */
export const checkLabel = (id: string, locked: boolean): string => (locked ? (Object.hasOwn(RULE_SHORT, id) ? RULE_SHORT[id] : 'condición del conjunto') : id);

export interface GateChecks { readonly decision: GateDecision | null; readonly checks: readonly CheckResult[]; readonly evaluated: ReadonlyMap<string, boolean>; readonly decided: boolean }

/** Gate en curso: el de la última decisión aplicada; antes de la primera, Bronze → Silver. */
export function currentGate(view: MedView): GateId {
  const applied = view.mr.run.operations.slice(0, view.position);
  const last = [...applied].reverse().find((o) => o.kind === 'gate-decision');
  const g = last?.input.gate;
  return DECISION_GATES.some((x) => x.id === g) ? (g as GateId) : 'bronze→silver';
}

const keyOf = (c: CheckResult): string => c.checkId;

/** Comprobaciones de un gate y cuáles se han evaluado ya: por registro, al aplicarse su validación; de conjunto, al aplicarse la decisión. */
export function gateChecks(view: MedView, gate: GateId): GateChecks {
  const decision = view.mr.run.gates.find((g) => g.gate === gate) ?? null;
  const applied = view.mr.run.operations.slice(0, view.position);
  const decided = applied.some((o) => o.kind === 'gate-decision' && o.input.gate === gate);
  const validated = new Set(applied.filter((o) => o.kind === 'validate').flatMap((o) => o.effect.recordIds));
  const checks = decision?.checks ?? [];
  const evaluated = new Map<string, boolean>();
  for (const c of checks) evaluated.set(keyOf(c), c.recordId === undefined ? decided : decided || validated.has(c.recordId));
  return { decision, checks, evaluated, decided };
}

/** Estado mostrado de una comprobación: el del motor si ya se evaluó y `pending` si todavía no. */
export const shownStatus = (g: GateChecks, c: CheckResult): CheckStatus => (g.evaluated.get(keyOf(c)) ? c.status : 'pending');

export function statusCounts(g: GateChecks): Readonly<Record<CheckStatus, number>> {
  const out: Record<CheckStatus, number> = { pass: 0, fail: 0, 'not-applicable': 0, 'insufficient-evidence': 0, 'technical-error': 0, pending: 0 };
  for (const c of g.checks) out[shownStatus(g, c)] += 1;
  return out;
}

export interface RuleRow { readonly ruleId: string; readonly severity: Severity; readonly scope: 'record' | 'set'; readonly counts: Readonly<Record<CheckStatus, number>>; readonly failed: readonly string[] }

/** Una fila por regla o condición, con cuántas comprobaciones hay en cada estado (las no evaluadas cuentan como pendientes). */
export function ruleRows(g: GateChecks): RuleRow[] {
  const rows = new Map<string, { row: Omit<RuleRow, 'counts' | 'failed'>; counts: Record<CheckStatus, number>; failed: string[] }>();
  for (const c of g.checks) {
    const hit = rows.get(c.ruleId) ?? {
      row: { ruleId: c.ruleId, severity: c.severity, scope: c.recordId === undefined ? 'set' as const : 'record' as const },
      counts: { pass: 0, fail: 0, 'not-applicable': 0, 'insufficient-evidence': 0, 'technical-error': 0, pending: 0 }, failed: [],
    };
    const st = shownStatus(g, c);
    hit.counts[st] += 1;
    if ((st === 'fail' || st === 'insufficient-evidence' || st === 'technical-error') && c.recordId) hit.failed.push(c.recordId);
    rows.set(c.ruleId, hit);
  }
  return [...rows.values()].map((h) => ({ ...h.row, counts: h.counts, failed: h.failed }));
}

/** Valores de origen de un registro (texto tal como llegó a Bronze). */
export function rawOf(view: MedView, recordId: string): { importe: string; fecha: string; cliente: string } {
  const row = view.mr.state.bronze.find((b) => b.recordId === recordId && b.dataset === 'bronze.ventas_raw');
  return { importe: row?.payload.importe ?? '—', fecha: row?.payload.fecha ?? '—', cliente: row?.payload.cliente ?? '—' };
}

export type StageState = 'pending' | 'absent' | 'waiting' | 'done';
export interface ProductStages {
  readonly version: number | null;
  readonly calculated: { readonly state: StageState; readonly total: number | null; readonly cities: number };
  readonly candidate: { readonly state: StageState; readonly gate: GateOutcome | null };
  readonly published: { readonly state: StageState; readonly total: number | null };
  readonly quality: string | null;
}

/** Calculado, candidato y publicado de `ventas_por_ciudad` en este instante (se deduce de las operaciones aplicadas). */
export function productStages(view: MedView): ProductStages {
  const ops = view.mr.run.operations;
  const applied = ops.slice(0, view.position);
  const aggregated = applied.filter((o) => o.kind === 'aggregate' && o.state === 'applied');
  const total = applied.find((o) => o.kind === 'compute-indicator' && o.input.indicator === 'total' && o.state === 'applied');
  const totalValue = total && typeof total.output.value === 'number' ? total.output.value : null;
  const gateOp = applied.find((o) => o.kind === 'gate-decision' && o.input.gate === 'gold→consumo');
  const gateDecision = view.mr.run.gates.find((g) => g.gate === 'gold→consumo')?.decision ?? null;
  const publish = applied.find((o) => o.kind === 'publish' && o.input.product === 'ventas_por_ciudad' && o.state === 'applied');
  const everCalculated = ops.some((o) => o.kind === 'aggregate' && o.state === 'applied');
  const everPublished = ops.some((o) => o.kind === 'publish' && o.input.product === 'ventas_por_ciudad' && o.state === 'applied');
  const version = view.mr.run.goldVersions.ventas_por_ciudad ?? null;
  const pv = version === null ? undefined : view.mr.state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === version);
  const publishedTotal = publish && pv?.summary ? pv.summary.total : null;
  return {
    version,
    calculated: { state: aggregated.length > 0 ? 'done' : everCalculated ? 'pending' : 'absent', total: totalValue, cities: aggregated.length },
    candidate: { state: gateOp ? 'done' : aggregated.length > 0 ? 'waiting' : everCalculated ? 'pending' : 'absent', gate: gateOp ? gateDecision : null },
    published: { state: publish ? 'done' : everPublished ? 'pending' : 'absent', total: publishedTotal },
    quality: publish && pv ? pv.qualityStatus : null,
  };
}

export interface Contrast {
  readonly gate: GateId;
  readonly policy: PromotionPolicy;
  readonly insufficient: readonly string[];
  readonly real: GateOutcome;
  readonly realPromoted: readonly string[];
  readonly naive: GateOutcome;
  readonly naivePromoted: readonly string[];
}

/**
 * Contrafactual: la misma decisión si la ausencia de evidencia se contara como cumplimiento. Usa `decideGate` del motor con las
 * comprobaciones `insufficient-evidence` reescritas a `pass`. Devuelve `null` si el gate no tiene ninguna sin evidencia.
 */
export function contrastOf(view: MedView): Contrast | null {
  for (const { id } of DECISION_GATES) {
    const g = view.mr.run.gates.find((x) => x.gate === id);
    if (!g) continue;
    const insufficient = g.checks.filter((c) => c.status === 'insufficient-evidence');
    if (insufficient.length === 0) continue;
    const naiveChecks = g.checks.map((c): CheckResult => (c.status === 'insufficient-evidence' ? { ...c, status: 'pass' } : c));
    const candidates = [...new Set([...g.promoted, ...g.held])];
    const naive = decideGate(id, g.policy, naiveChecks, candidates);
    return { gate: id, policy: g.policy, insufficient: [...new Set(insufficient.map((c) => c.ruleId))], real: g.decision, realPromoted: g.promoted, naive: naive.decision, naivePromoted: naive.promoted };
  }
  return null;
}

/** Operación aplicada que corresponde a una línea del listado de código (mapeo operación → clave). */
export function codeKeyOf(op: Operation | null): string | null {
  if (!op) return null;
  switch (op.kind) {
    case 'validate': return 'results';
    case 'gate-decision': return op.input.gate === 'bronze→silver' ? 'decision' : 'candidate';
    case 'promote-silver': return 'promote';
    case 'aggregate': case 'compute-indicator': case 'build-detail': return 'calc';
    case 'publish': case 'publish-failed': return 'publish';
    default: return null;
  }
}
