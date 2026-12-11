/**
 * Métricas (§7 «Métricas», I16): se derivan de la ejecución y de nada más. Cada una es un `Metric`; sin datos para calcularla, el
 * valor es `null` y lleva su motivo.
 *
 * Identificadores (estables; la interfaz los usa como clave):
 *   assets-with-owner · columns-classified · personal-columns-without-purpose
 *   requests-permit · requests-permit-o · requests-deny · denials:<razón principal>
 *   obligations-applied · suppressed-groups · deferred-units · out-of-retention
 *   grants-active · grants-expired · grants-revoked · grants-used
 *   exceptions-active · exceptions-expired · exceptions-to-review · exceptions-used
 *   audit-coverage · least-privilege-index
 *
 * Índice de mínimo privilegio (decisión de B5, reportada): la especificación habla de triplas (activo, operación, finalidad). Con
 * triplas sin sujeto, dar un rol a U-ANA no cambia lo alcanzable (otro sujeto ya lo tiene) y el incidente 1 no sería observable. Se
 * cuentan por eso CUÁDRUPLAS (sujeto, activo, operación, finalidad): alcanzables por reglas, autorizaciones y excepciones vigentes
 * frente a las ejercidas en algún PERMIT.
 */
import { REASON_CODES, type Operation, type Purpose } from './contract';
import { exceptionStateAt } from './exceptions';
import { grantStateAt } from './grants';
import { matchesAny } from './ids';
import { overdueRetention, type LifecycleState } from './lifecycle';
import type { Asset, AccessLogEntry, AuditRecord, Decision, Grant, Metric, PolicyException, PolicySet, Request, ResourceSelector, Subject } from './types';

export interface MetricRequest {
  readonly request: Request;
  readonly decision: Decision;
  readonly effects: readonly { readonly count: number; readonly subsumed?: boolean }[];
  readonly suppressedGroups: number;
  readonly delivered: boolean;
}

export interface MetricsInput {
  readonly assets: readonly Asset[];
  readonly subjects: readonly Subject[];
  readonly policy: PolicySet;
  readonly requests: readonly MetricRequest[];
  readonly grants: readonly Grant[];
  readonly exceptions: readonly PolicyException[];
  readonly lifecycle: LifecycleState;
  readonly accessLog: readonly AccessLogEntry[];
  readonly auditRecords: readonly AuditRecord[];
  /** Tick de evaluación (el del último evento). */
  readonly t: number;
}

const count = (id: string, label: string, value: number): Metric => ({ id, label, value, unit: 'count' });
const ratio = (id: string, label: string, num: number, den: number, why: string): Metric => (den === 0 ? { id, label, value: null, unit: 'ratio', reason: why } : { id, label, value: num / den, unit: 'ratio' });

const expand = (selectors: readonly ResourceSelector[], assets: readonly Asset[]): string[] => {
  const out = new Set<string>();
  for (const s of selectors) for (const a of assets) if (matchesAny(s.assets, a.id)) out.add(a.id);
  return [...out];
};

interface Tuple {
  readonly subject: string;
  readonly asset: string;
  readonly op: Operation;
  readonly purpose: Purpose | '*';
}

const tupleKey = (t: Tuple): string => `${t.subject}|${t.asset}|${t.op}|${t.purpose}`;

/** Cuádruplas alcanzables en `t` por reglas de permiso, autorizaciones activas y excepciones activas. */
export function reachable(input: Pick<MetricsInput, 'assets' | 'subjects' | 'policy' | 'grants' | 'exceptions' | 't'>): readonly Tuple[] {
  const out = new Map<string, Tuple>();
  const add = (t: Tuple): void => void out.set(tupleKey(t), t);
  const { assets } = input;
  for (const rule of input.policy.rules) {
    if (rule.effect !== 'permit') continue;
    const names = expand(rule.target.resources, assets);
    for (const s of input.subjects) {
      if (rule.target.roles !== '*' && !s.roles.some((r) => (rule.target.roles as readonly string[]).includes(r))) continue;
      for (const op of rule.target.operations) for (const asset of names) for (const purpose of rule.target.purposes === '*' ? (['*'] as const) : rule.target.purposes) add({ subject: s.id, asset, op, purpose });
    }
  }
  const scoped = (scope: { subjects: readonly string[]; operations: readonly Operation[]; resources: readonly ResourceSelector[]; purposes: readonly Purpose[] }): void => {
    for (const subject of scope.subjects) for (const op of scope.operations) for (const asset of expand(scope.resources, assets)) for (const purpose of scope.purposes) add({ subject, asset, op, purpose });
  };
  for (const g of input.grants) if (g.approvedAt <= input.t && grantStateAt(g, input.t) === 'active') scoped(g.scope);
  for (const e of input.exceptions) if (e.approvedAt <= input.t && exceptionStateAt(e, input.t) === 'active') scoped(e.scope);
  return [...out.values()];
}

/** Activos que toca una solicitud, para la cuádrupla usada. */
function assetsOf(req: Request, assets: readonly Asset[]): readonly string[] {
  switch (req.operation) {
    case 'read':
    case 'read-aggregate':
    case 'export':
      return req.shape.source;
    case 'catalog-view':
      return [req.asset];
    case 'publish':
      return [req.from];
    case 'delete':
      return assets.filter((a) => matchesAny(req.assets, a.id)).map((a) => a.id);
    case 'grant-approve':
      return expand(req.target.draft.scope.resources, assets);
    default:
      return [];
  }
}

export function leastPrivilege(input: MetricsInput): { readonly reachable: number; readonly used: number } {
  const reach = reachable(input);
  const exercised = new Set<string>();
  for (const r of input.requests) {
    if (r.decision.outcome === 'DENY') continue;
    for (const asset of assetsOf(r.request, input.assets)) exercised.add(`${r.request.subject}|${asset}|${r.request.operation}|${r.request.purpose ?? '*'}`);
  }
  let used = 0;
  for (const t of reach) {
    if (t.purpose === '*') {
      for (const k of exercised) if (k.startsWith(`${t.subject}|${t.asset}|${t.op}|`)) {
        used++;
        break;
      }
    } else if (exercised.has(tupleKey(t))) used++;
  }
  return { reachable: reach.length, used };
}

export function computeMetrics(input: MetricsInput): readonly Metric[] {
  const out: Metric[] = [];
  const { assets, requests, t } = input;

  out.push(count('assets-with-owner', 'Activos con Owner', assets.filter((a) => a.owner !== '').length));
  out.push(count('columns-classified', 'Columnas clasificadas', assets.reduce((n, a) => n + a.columns.length, 0)));
  out.push(count('personal-columns-without-purpose', 'Columnas personales sin finalidad', assets.reduce((n, a) => n + a.columns.filter((c) => c.tags.includes('dato-personal') && c.purposes.length === 0).length, 0)));

  out.push(count('requests-permit', 'Solicitudes PERMIT', requests.filter((r) => r.decision.outcome === 'PERMIT').length));
  out.push(count('requests-permit-o', 'Solicitudes PERMIT+O', requests.filter((r) => r.decision.outcome === 'PERMIT+O').length));
  out.push(count('requests-deny', 'Solicitudes DENY', requests.filter((r) => r.decision.outcome === 'DENY').length));
  const principals = new Map<string, number>();
  for (const r of requests) if (r.decision.outcome === 'DENY') principals.set(r.decision.reasons[0]?.code ?? 'default-deny', (principals.get(r.decision.reasons[0]?.code ?? 'default-deny') ?? 0) + 1);
  for (const code of REASON_CODES) if (principals.has(code)) out.push(count(`denials:${code}`, `Denegaciones: ${code}`, principals.get(code) as number));

  out.push(count('obligations-applied', 'Obligaciones aplicadas', requests.filter((r) => r.delivered).reduce((n, r) => n + r.effects.filter((e) => !e.subsumed).length, 0)));
  out.push(count('suppressed-groups', 'Grupos suprimidos', requests.reduce((n, r) => n + r.suppressedGroups, 0)));
  out.push(count('deferred-units', 'Unidades de supresión diferidas', input.lifecycle.units.filter((u) => u.status === 'diferida').length));
  out.push(count('out-of-retention', 'Registros fuera de retención', overdueRetention(input.lifecycle, t).length));

  const states = input.grants.filter((g) => g.approvedAt <= t).map((g) => grantStateAt(g, t));
  out.push(count('grants-active', 'Autorizaciones vigentes', states.filter((s) => s === 'active').length));
  out.push(count('grants-expired', 'Autorizaciones vencidas', states.filter((s) => s === 'expired').length));
  out.push(count('grants-revoked', 'Autorizaciones revocadas', states.filter((s) => s === 'revoked').length));
  out.push(count('grants-used', 'Autorizaciones usadas', new Set(requests.filter((r) => r.decision.outcome !== 'DENY' && r.decision.grantId !== undefined).map((r) => r.decision.grantId)).size));

  const ex = input.exceptions.filter((e) => e.approvedAt <= t);
  const exState = ex.map((e) => ({ e, s: exceptionStateAt(e, t) }));
  out.push(count('exceptions-active', 'Excepciones vigentes', exState.filter((x) => x.s === 'active').length));
  out.push(count('exceptions-expired', 'Excepciones vencidas', exState.filter((x) => x.s === 'expired').length));
  out.push(count('exceptions-to-review', 'Excepciones por revisar', exState.filter((x) => x.s !== 'expired' && x.e.createdUnder !== input.policy.version).length));
  out.push(count('exceptions-used', 'Excepciones usadas', new Set(requests.filter((r) => r.decision.outcome !== 'DENY' && r.decision.exceptionId !== undefined).map((r) => r.decision.exceptionId)).size));

  const decided = new Set(input.auditRecords.filter((r) => r.kind === 'decision').map((r) => r.requestId));
  out.push(ratio('audit-coverage', 'Cobertura de auditoría', input.accessLog.filter((a) => decided.has(a.requestId)).length, input.accessLog.length, 'no hay accesos registrados'));
  const lp = leastPrivilege(input);
  out.push(ratio('least-privilege-index', 'Índice de mínimo privilegio', lp.used, lp.reachable, 'no hay privilegios alcanzables'));
  return out;
}

export const metricValue = (metrics: readonly Metric[], id: string): number | null => metrics.find((m) => m.id === id)?.value ?? null;
