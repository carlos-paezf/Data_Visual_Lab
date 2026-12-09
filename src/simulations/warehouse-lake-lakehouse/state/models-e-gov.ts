/**
 * Modelo tipado que la vista de gobernanza (capítulo 15) lee del estado reproducible: `metadata.gov`, publicado por `integration/scenarios-e15.ts`
 * con lo que el motor decidió (decisiones de acceso, bitácora, clasificación, lecturas, retención y evaluación por criterios). La vista no recalcula nada.
 */
import type { Json, RunState } from '../domain';
import { asNum, asObject, asText } from './runs';

const list = (v: Json | undefined): readonly Json[] => (Array.isArray(v) ? (v as readonly Json[]) : []);
const strs = (v: Json | undefined): readonly string[] => list(v).map(asText);

export interface GovRole { readonly id: string; readonly label: string; readonly rationale: string; readonly clearance: string; readonly aboveClearance: string; readonly aggregatesOnly: boolean }
export interface GovCell { readonly allowed: boolean; readonly reason: string; readonly columns: readonly string[]; readonly object: string }
export interface GovClass { readonly attribute: string; readonly level: string; readonly rank: number; readonly kind: string; readonly mask: string; readonly retentionTicks: number; readonly rationale: string }
export interface GovRead {
  readonly id: string; readonly role: string; readonly label: string; readonly columns: readonly string[]; readonly allowed: boolean; readonly reason: string;
  readonly masked: readonly string[]; readonly rowsClear: readonly Readonly<Record<string, Json>>[] | null; readonly rowsShown: readonly Readonly<Record<string, Json>>[] | null;
  readonly minimizedFrom: string | null; readonly verdict: string | null;
  /** Grupos suprimidos por el umbral mínimo de celda del rol (R2-06), o 
ull si no hubo umbral. */
  readonly suppressed: { readonly groups: number; readonly minGroupSize: number; readonly reason: string } | null;
}
export interface GovAudit { readonly seq: number; readonly decision: string; readonly role: string; readonly zone: string; readonly object: string; readonly masked: readonly string[]; readonly reason: string }
export interface GovRetentionObject { readonly path: string; readonly kind: string; readonly columns: string; readonly writtenAt: number; readonly window: number; readonly age: number; readonly affected: boolean }
export interface GovRetention { readonly clock: number; readonly examined: number; readonly affected: readonly string[]; readonly objects: readonly GovRetentionObject[] }
export interface GovOption { readonly option: string; readonly label: string; readonly feasible: boolean; readonly totalMilli: number | null; readonly blockers: readonly string[]; readonly met: Readonly<Record<string, boolean>> }
export interface GovDecision {
  readonly id: string; readonly title: string; readonly description: string; readonly criteria: readonly { readonly id: string; readonly label: string }[];
  readonly winner: string; readonly winnerLabel: string; readonly reason: string; readonly options: readonly GovOption[];
}
export interface GovModel {
  readonly roles: readonly GovRole[];
  readonly matrix: Readonly<Record<string, Readonly<Record<string, GovCell>>>>;
  readonly classification: readonly GovClass[];
  readonly policies: readonly string[];
  readonly reads: readonly GovRead[];
  readonly audit: readonly GovAudit[];
  readonly auditSummary: { readonly allowed: number; readonly denied: number; readonly errors: number; readonly total: number };
  readonly auditRead: { readonly entriesSeen: number; readonly allowed: boolean } | null;
  readonly retention: readonly GovRetention[];
  readonly decisions: readonly GovDecision[];
  readonly tally: Readonly<Record<string, number>> | null;
}

const rowsOf = (v: Json | undefined): GovRead['rowsShown'] => (Array.isArray(v) ? (v as readonly Json[]).map((r) => asObject(r)) : null);

const suppressedOf = (v: Json | undefined): GovRead['suppressed'] => {
  const o = asObject(v);
  return Object.keys(o).length === 0 ? null : { groups: asNum(o['groups']) ?? 0, minGroupSize: asNum(o['minGroupSize']) ?? 0, reason: asText(o['reason']) };
};

/** Modelo de gobernanza de una posición, o `null` si la ejecución todavía no publicó nada de gobernanza. */
export function govModel(state: RunState): GovModel | null {
  const g = asObject(state.metadata['gov']);
  if (Object.keys(g).length === 0) return null;
  const matrixRaw = asObject(g['matrix']);
  const matrix: Record<string, Record<string, GovCell>> = {};
  for (const [role, cells] of Object.entries(matrixRaw)) {
    matrix[role] = {};
    for (const [zone, c] of Object.entries(asObject(cells))) { const o = asObject(c); matrix[role][zone] = { allowed: o['allowed'] === true, reason: asText(o['reason']), columns: strs(o['columns']), object: asText(o['object']) }; }
  }
  const sum = asObject(g['auditSummary']);
  const ar = asObject(g['auditRead']);
  const tallyRaw = asObject(asObject(g['summary'])['tally']);
  return {
    roles: list(g['roles']).map((r) => { const o = asObject(r); return { id: asText(o['id']), label: asText(o['label']), rationale: asText(o['rationale']), clearance: asText(o['clearance']), aboveClearance: asText(o['aboveClearance']), aggregatesOnly: o['aggregatesOnly'] === true }; }),
    matrix,
    classification: list(g['classification']).map((c) => { const o = asObject(c); return { attribute: asText(o['attribute']), level: asText(o['level']), rank: asNum(o['rank']) ?? 0, kind: asText(o['kind']), mask: asText(o['mask']), retentionTicks: asNum(o['retentionTicks']) ?? 0, rationale: asText(o['rationale']) }; }),
    policies: strs(g['policies']),
    reads: list(g['reads']).map((r): GovRead => {
      const o = asObject(r);
      return { id: asText(o['id']), role: asText(o['role']), label: asText(o['label']), columns: strs(o['columns']), allowed: o['allowed'] === true, reason: asText(o['reason']), masked: strs(o['masked']), rowsClear: rowsOf(o['rowsClear']), rowsShown: rowsOf(o['rowsShown']), minimizedFrom: typeof o['minimizedFrom'] === 'string' ? o['minimizedFrom'] : null, verdict: typeof o['verdict'] === 'string' ? o['verdict'] : null, suppressed: suppressedOf(o['suppressed']) };
    }),
    audit: list(g['audit']).map((a) => { const o = asObject(a); return { seq: asNum(o['seq']) ?? 0, decision: asText(o['decision']), role: asText(o['role']), zone: asText(o['zone']), object: asText(o['object']), masked: strs(o['masked']), reason: asText(o['reason']) }; }),
    auditSummary: { allowed: asNum(sum['allowed']) ?? 0, denied: asNum(sum['denied']) ?? 0, errors: asNum(sum['errors']) ?? 0, total: asNum(sum['total']) ?? 0 },
    auditRead: Object.keys(ar).length === 0 ? null : { entriesSeen: asNum(ar['entriesSeen']) ?? 0, allowed: ar['allowed'] === true },
    retention: list(g['retention']).map((r): GovRetention => {
      const o = asObject(r);
      return { clock: asNum(o['clock']) ?? 0, examined: asNum(o['examined']) ?? 0, affected: strs(o['affected']), objects: list(o['objects']).map((x) => { const y = asObject(x); return { path: asText(y['path']), kind: asText(y['kind']), columns: asText(y['columns']), writtenAt: asNum(y['writtenAt']) ?? 0, window: asNum(y['window']) ?? 0, age: asNum(y['age']) ?? 0, affected: y['affected'] === true }; }) };
    }),
    decisions: list(g['decisions']).map((d): GovDecision => {
      const o = asObject(d);
      return {
        id: asText(o['id']), title: asText(o['title']), description: asText(o['description']), winner: asText(o['winner']), winnerLabel: asText(o['winnerLabel']), reason: asText(o['reason']),
        criteria: list(o['criteria']).map((c) => { const y = asObject(c); return { id: asText(y['id']), label: asText(y['label']) }; }),
        options: list(o['options']).map((p): GovOption => {
          const y = asObject(p);
          return { option: asText(y['option']), label: asText(y['label']), feasible: y['feasible'] === true, totalMilli: asNum(y['totalMilli']), blockers: strs(y['blockers']), met: Object.fromEntries(Object.entries(asObject(y['met'])).map(([k, v]) => [k, v === true])) };
        }),
      };
    }),
    tally: Object.keys(tallyRaw).length === 0 ? null : Object.fromEntries(Object.entries(tallyRaw).map(([k, v]) => [k, asNum(v) ?? 0])),
  };
}
