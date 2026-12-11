/**
 * Modelo puro de la vista `permissions` (agente D1, Incremento D): la matriz sujeto × recurso × finalidad y la lectura de la política
 * versionada. Sin React; derivado de la ejecución congelada (I16): cada celda es una solicitud que la ejecución decidió y se lee con
 * `engineModel` (la proyección del motor); nada se vuelve a evaluar.
 *
 * Lente RBAC: ¿algún permiso alcanza la solicitud solo por rol, operación, recurso y finalidad? (la regla «apunta» a la solicitud).
 * Lente ABAC: añade la condición sobre los atributos del sujeto (tres valores) y la decisión del motor.
 *
 * I3: no contiene `evidence.population` ni valores de columnas protegidas.
 */
import { ATTRIBUTES, POLICIES, SUBJECT_LIST, type Condition, type Outcome, type PolicySet, type Rule, type RunResult } from '../../domain';
import { ATTRIBUTE_LABEL, ROLE_LABEL, fmtScalar, obligationText } from '../../content/format';
import { engineModel, type Truth } from '../model';

export const COVERED_OPERATIONS: readonly string[] = ['read', 'read-aggregate', 'export'];

export interface PermSubject {
  readonly id: string;
  readonly label: string;
  readonly roles: readonly string[];
  /** Un valor por atributo ABAC del vocabulario; `null` si el sujeto no lo tiene registrado. */
  readonly attributes: readonly { readonly key: string; readonly label: string; readonly value: string | null }[];
}

export interface PermColumn {
  readonly key: string;
  readonly resource: string;
  readonly purpose: string;
}

export interface PermEntry {
  readonly requestId: string;
  readonly operation: string;
  readonly version: string;
  readonly t: number;
  /** Lente RBAC: permisos cuyo objetivo (rol, operación, recurso, finalidad) coincide con la solicitud. */
  readonly roleRules: readonly string[];
  /** Lente ABAC: de esos permisos, el valor de su condición. */
  readonly conditions: readonly { readonly rule: string; readonly truth: Truth | null; readonly missing?: string }[];
  readonly outcome: Outcome;
  readonly outcomeLabel: string;
  readonly principal: string;
  readonly obligations: readonly string[];
}

export interface PermCell {
  readonly subject: string;
  readonly column: string;
  readonly entries: readonly PermEntry[];
}

export interface PermissionsModel {
  readonly subjects: readonly PermSubject[];
  readonly columns: readonly PermColumn[];
  readonly cells: readonly PermCell[];
  /** Roles que comparten más de un sujeto: el mismo rol con atributos distintos. */
  readonly sharedRoles: readonly { readonly role: string; readonly subjects: readonly string[] }[];
}

const permitIds = (set: PolicySet): Set<string> => new Set(set.rules.filter((r) => r.effect === 'permit').map((r) => r.id));

export function permissionsModel(run: RunResult): PermissionsModel {
  const ids = run.order.filter((id) => COVERED_OPERATIONS.includes(run.evidence[id].request.operation));
  const subjectIds: string[] = [];
  const columns: PermColumn[] = [];
  const cells = new Map<string, { subject: string; column: string; entries: PermEntry[] }>();

  for (const id of ids) {
    const m = engineModel(run, id);
    const set = POLICIES.find((p) => p.version === m.request.policyVersion) ?? POLICIES[0];
    const permits = permitIds(set);
    const key = `${m.request.resource}|${m.request.purpose ?? '—'}`;
    if (!columns.some((c) => c.key === key)) columns.push({ key, resource: m.request.resource, purpose: m.request.purpose ?? 'sin finalidad' });
    if (!subjectIds.includes(m.request.subject.id)) subjectIds.push(m.request.subject.id);
    const targeted = m.targeted.filter((p) => permits.has(p.id));
    const entry: PermEntry = {
      requestId: id, operation: m.request.operationLabel, version: m.request.policyVersion, t: m.request.t,
      roleRules: targeted.map((p) => p.id),
      conditions: targeted.map((p) => ({ rule: p.id, truth: p.truth, ...(p.missing !== undefined ? { missing: p.missing } : {}) })),
      outcome: m.decision.outcome, outcomeLabel: m.decision.label, principal: m.decision.reasons[0]?.code ?? '—', obligations: m.obligations.map((o) => o.text),
    };
    const ck = `${m.request.subject.id}|${key}`;
    const cell = cells.get(ck) ?? { subject: m.request.subject.id, column: key, entries: [] };
    cell.entries.push(entry);
    cells.set(ck, cell);
  }

  const subjects: PermSubject[] = subjectIds.map((sid) => {
    const s = SUBJECT_LIST.find((x) => x.id === sid);
    return {
      id: sid, label: s?.label ?? sid, roles: (s?.roles ?? []).map((r) => ROLE_LABEL[r] ?? r),
      attributes: ATTRIBUTES.map((a) => {
        const v = s?.attributes[a];
        return { key: a, label: ATTRIBUTE_LABEL[a] ?? a, value: v === undefined ? null : fmtScalar(v) };
      }),
    };
  });

  const byRole = new Map<string, string[]>();
  for (const s of subjects) for (const r of s.roles) byRole.set(r, [...(byRole.get(r) ?? []), s.id]);
  return {
    subjects, columns, cells: [...cells.values()],
    sharedRoles: [...byRole.entries()].filter(([, list]) => list.length > 1).map(([role, list]) => ({ role, subjects: list })),
  };
}

export const cellOf = (m: PermissionsModel, subject: string, column: string): PermCell | undefined => m.cells.find((c) => c.subject === subject && c.column === column);

// ── Lectura de la política versionada ────────────────────────────────────────────────────────────────────────────────

export type PolicyLevel = 'structural' | 'deny' | 'permit';

export const LEVEL_LABEL: Readonly<Record<PolicyLevel, string>> = {
  structural: '1 · Prohibiciones estructurales (no se exceptúan)',
  deny: '2 · Denegaciones (exceptuables)',
  permit: '3 · Permisos',
};

export interface PolicyRuleRow {
  readonly id: string;
  readonly level: PolicyLevel;
  readonly description: string;
  readonly condition: string | null;
  readonly obligations: readonly string[];
  readonly changed: boolean;
}

export interface VersionChange {
  readonly rule: string;
  readonly field: 'condición' | 'obligaciones' | 'diferenciación';
  readonly from: string;
  readonly to: string;
}

export interface PolicyReading {
  readonly version: string;
  readonly validFrom: number;
  readonly hash: string;
  readonly levels: readonly { readonly level: PolicyLevel; readonly label: string; readonly rules: readonly PolicyRuleRow[] }[];
  readonly changes: readonly VersionChange[];
  readonly versions: readonly string[];
}

function conditionText(c: Condition | undefined): string | null {
  if (!c) return null;
  switch (c.kind) {
    case 'attr-eq': return `${ATTRIBUTE_LABEL[c.attr] ?? c.attr} = ${fmtScalar(c.value)}`;
    case 'grant-active': return 'autorización vigente';
    case 'source-quality': return `calidad del origen = ${c.value}`;
    case 'is-asset-owner': return 'quien aprueba es el Owner del activo';
    case 'all': return c.of.map(conditionText).join(' y ');
  }
}

const obligationsOf = (r: Rule): string[] => (r.effect === 'permit' ? r.obligations.map(obligationText) : []);
const condOf = (r: Rule): string | null => (r.effect === 'permit' ? conditionText(r.condition) : null);

/** Cambios de condición y de obligaciones entre dos versiones de la política (derivados de las propias reglas). */
export function versionChanges(from: PolicySet, to: PolicySet): VersionChange[] {
  const out: VersionChange[] = [];
  for (const r of to.rules) {
    const before = from.rules.find((x) => x.id === r.id);
    if (!before) continue;
    const a = condOf(before) ?? 'sin condición';
    const b = condOf(r) ?? 'sin condición';
    if (a !== b) out.push({ rule: r.id, field: 'condición', from: a, to: b });
    const oa = obligationsOf(before).join('; ') || 'sin obligaciones';
    const ob = obligationsOf(r).join('; ') || 'sin obligaciones';
    if (oa !== ob) out.push({ rule: r.id, field: 'obligaciones', from: oa, to: ob });
  }
  if (from.differencing.enabled !== to.differencing.enabled) out.push({ rule: 'diferenciación', field: 'diferenciación', from: from.differencing.enabled ? 'activada' : 'desactivada', to: to.differencing.enabled ? 'activada' : 'desactivada' });
  return out;
}

export function policyReading(run: RunResult, version: string): PolicyReading {
  const set = POLICIES.find((p) => p.version === version) ?? POLICIES[0];
  const versions = POLICIES.map((p) => p.version);
  const changes = versionChanges(POLICIES[0], POLICIES[POLICIES.length - 1]);
  const changedRules = new Set(changes.map((c) => c.rule));
  const level = (r: Rule): PolicyLevel => (r.effect === 'permit' ? 'permit' : r.structural ? 'structural' : 'deny');
  const row = (r: Rule): PolicyRuleRow => ({ id: r.id, level: level(r), description: r.description, condition: condOf(r), obligations: obligationsOf(r), changed: changedRules.has(r.id) });
  const order: PolicyLevel[] = ['structural', 'deny', 'permit'];
  return {
    version: set.version, validFrom: set.validFrom, hash: run.policyHashes.byVersion[set.version] ?? '',
    levels: order.map((l) => ({ level: l, label: LEVEL_LABEL[l], rules: set.rules.filter((r) => level(r) === l).map(row) })),
    changes, versions,
  };
}

