/**
 * Modelo puro de la vista `raci` (agente D1, Incremento D): sin React, derivado de la ejecución congelada (I16).
 *
 * La matriz RACI es una propuesta de roles (ficticia, como la política): qué papel tiene cada rol en cada actividad sobre el dato.
 * Lo que sale de la ejecución es QUIÉN ocupó cada papel en la solicitud (quien pide, quien aprueba, quien custodia, quien usa),
 * a qué activos afecta y qué decidió el motor. La separación de funciones (SoD) se comprueba con esos datos de la solicitud; el
 * motor decide aparte, y la vista muestra las dos cosas.
 *
 * I3: este modelo no contiene `evidence.population` ni valores de columnas: solo identificadores de sujeto y de activo.
 */
import { matchesAny, type Asset, type Request, type RunResult } from '../../domain';
import { OUTCOME_GLYPH, OUTCOME_LABEL, ROLE_LABEL, reasonCode } from '../../content/format';
import type { Outcome } from '../../domain';

export type RaciRoleId = 'owner' | 'steward' | 'custodian' | 'user' | 'auditor';
export type RaciValue = 'R' | 'A' | 'AR' | 'C' | 'I';
export type ActivityId = 'pedir' | 'aprobar' | 'aplicar' | 'usar' | 'verificar';
export type Duty = 'aprueba' | 'custodia' | 'usa';

export const RACI_ROLES: readonly { readonly id: RaciRoleId; readonly label: string; readonly gloss: string }[] = [
  { id: 'owner', label: 'Owner', gloss: 'Propietario del dato: decide quién accede y aprueba' },
  { id: 'steward', label: 'Steward', gloss: 'Administrador: define reglas y significado' },
  { id: 'custodian', label: 'Custodian', gloss: 'Custodio: opera la plataforma y los controles' },
  { id: 'user', label: 'Usuario', gloss: 'Quien usa el dato para su trabajo' },
  { id: 'auditor', label: 'Auditoría', gloss: 'Quien verifica la evidencia' },
];

/** Cada valor se dibuja con letra, forma y texto: el color nunca es el único canal. */
export const RACI_VALUE: Readonly<Record<RaciValue, { readonly glyph: string; readonly label: string }>> = {
  R: { glyph: '●', label: 'Responsable' },
  A: { glyph: '◆', label: 'Aprobador' },
  AR: { glyph: '◆●', label: 'Aprobador y responsable' },
  C: { glyph: '◐', label: 'Consultado' },
  I: { glyph: '○', label: 'Informado' },
};

export const RACI_ACTIVITIES: readonly { readonly id: ActivityId; readonly label: string; readonly detail: string; readonly cells: Readonly<Record<RaciRoleId, RaciValue>> }[] = [
  { id: 'pedir', label: 'Pedir una autorización de acceso', detail: 'Quien necesita el dato lo solicita con una finalidad.', cells: { owner: 'A', steward: 'C', custodian: 'I', user: 'R', auditor: 'I' } },
  { id: 'aprobar', label: 'Aprobar o rechazar la autorización', detail: 'Solo el Owner del activo aprueba; nadie aprueba lo que pidió.', cells: { owner: 'AR', steward: 'C', custodian: 'I', user: 'I', auditor: 'I' } },
  { id: 'aplicar', label: 'Aplicar los controles de la política', detail: 'Máscaras, proyección y supresión de grupos pequeños antes de entregar.', cells: { owner: 'A', steward: 'C', custodian: 'R', user: 'I', auditor: 'I' } },
  { id: 'usar', label: 'Usar el dato autorizado', detail: 'Leer con la autorización vigente y para la finalidad declarada.', cells: { owner: 'I', steward: 'I', custodian: 'C', user: 'AR', auditor: 'I' } },
  { id: 'verificar', label: 'Verificar la evidencia del acceso', detail: 'Reconstruir quién accedió a qué y con qué decisión.', cells: { owner: 'I', steward: 'C', custodian: 'C', user: 'I', auditor: 'AR' } },
];

/** Qué actividad ejerce cada papel de una solicitud. */
const DUTY_ACTIVITY: Readonly<Record<Duty, ActivityId>> = { aprueba: 'aprobar', custodia: 'aplicar', usa: 'usar' };
export const DUTY_LABEL: Readonly<Record<Duty, string>> = { aprueba: 'Aprueba', custodia: 'Custodia', usa: 'Usa' };

const isApprover = (v: RaciValue): boolean => v === 'A' || v === 'AR';
const isResponsible = (v: RaciValue): boolean => v === 'R' || v === 'AR';

export interface ActivityCheck {
  readonly accountable: number;
  readonly responsible: number;
  /** Exactamente un aprobador y al menos un responsable. */
  readonly ok: boolean;
}

export interface RaciRole {
  readonly id: RaciRoleId;
  readonly label: string;
  readonly gloss: string;
  /** Sujetos que ocupan el rol en la solicitud (vacío si la solicitud no lo pone en juego). */
  readonly holders: readonly string[];
}

export interface RaciActivity {
  readonly id: ActivityId;
  readonly label: string;
  readonly detail: string;
  readonly cells: Readonly<Record<RaciRoleId, RaciValue>>;
  readonly check: ActivityCheck;
  /** Solicitudes de la ejecución que ejercen esta actividad. */
  readonly exercisedBy: readonly string[];
}

export interface RaciActor {
  readonly duty: Duty;
  readonly subject: string | null;
  /** Papel RACI que ocupa el sujeto respecto de los activos de la solicitud. */
  readonly role: RaciRoleId | null;
}

export interface RaciChecks {
  /** Los tres papeles (aprueba, custodia, usa) los ocupan sujetos distintos. */
  readonly separated: boolean;
  /** Quien aprueba es el Owner de los activos que alcanza la autorización. */
  readonly authorized: boolean;
  readonly conflicts: readonly (readonly [Duty, Duty])[];
}

export interface ApprovalRow {
  readonly requestId: string;
  readonly requester: string;
  readonly approver: string;
  readonly owners: readonly string[];
  readonly separated: boolean;
  readonly authorized: boolean;
  readonly outcome: Outcome;
  readonly outcomeLabel: string;
  readonly outcomeGlyph: string;
  readonly principal: string;
}

export interface RaciModel {
  readonly requestId: string;
  readonly kind: 'approval' | 'use' | 'other';
  readonly assets: readonly string[];
  readonly roles: readonly RaciRole[];
  readonly activities: readonly RaciActivity[];
  readonly actors: readonly RaciActor[];
  readonly checks: RaciChecks | null;
  readonly approvals: readonly ApprovalRow[];
  /** Subjects con el Owner/Steward/Custodian de los activos: rótulo para la cabecera. */
  readonly subjectLabels: Readonly<Record<string, string>>;
}

const uniq = <T,>(xs: readonly T[]): T[] => [...new Set(xs)];

/** Activos que alcanza una solicitud (por patrón o por forma de la consulta). */
export function assetsOf(req: Request, assets: readonly Asset[]): Asset[] {
  switch (req.operation) {
    case 'read':
    case 'read-aggregate':
    case 'export': return assets.filter((a) => req.shape.source.includes(a.id));
    case 'catalog-view': return assets.filter((a) => a.id === req.asset);
    case 'publish': return assets.filter((a) => a.id === req.from || a.id === req.to);
    case 'delete': return assets.filter((a) => matchesAny(req.assets, a.id));
    case 'grant-approve': {
      const patterns = req.target.draft.scope.resources.flatMap((r) => r.assets);
      return assets.filter((a) => matchesAny(patterns, a.id));
    }
  }
}

function roleOf(subject: string, held: readonly Asset[], run: RunResult): RaciRoleId | null {
  if (held.some((a) => a.owner === subject)) return 'owner';
  if (held.some((a) => a.steward === subject)) return 'steward';
  if (held.some((a) => a.custodian === subject)) return 'custodian';
  const s = run.state.context.subjects.find((x) => x.id === subject);
  if (!s) return null;
  return s.roles.includes('auditor') ? 'auditor' : 'user';
}

function checkActivity(cells: Readonly<Record<RaciRoleId, RaciValue>>): ActivityCheck {
  const values = Object.values(cells);
  const accountable = values.filter(isApprover).length;
  const responsible = values.filter(isResponsible).length;
  return { accountable, responsible, ok: accountable === 1 && responsible >= 1 };
}

/** Comprobación de una aprobación: el solicitante, quien aprueba y los Owners de lo que alcanza. */
function approvalRow(run: RunResult, requestId: string): ApprovalRow | null {
  const ev = run.evidence[requestId];
  const out = run.requests[requestId];
  if (!ev || !out || ev.request.operation !== 'grant-approve') return null;
  const req = ev.request;
  const owners = uniq(assetsOf(req, run.state.context.assets).map((a) => a.owner));
  const requester = req.target.draft.requestedBy;
  const d = out.decision;
  const first = d.reasons[0];
  return {
    requestId, requester, approver: req.subject, owners,
    separated: req.subject !== requester,
    authorized: owners.length > 0 && owners.every((o) => o === req.subject),
    outcome: d.outcome, outcomeLabel: OUTCOME_LABEL[d.outcome], outcomeGlyph: OUTCOME_GLYPH[d.outcome], principal: first ? reasonCode(first) : '—',
  };
}

export function raciModel(run: RunResult, requestId: string): RaciModel {
  const ev = run.evidence[requestId];
  if (!ev) throw new Error(`la ejecución no contiene la solicitud ${requestId}`);
  const req = ev.request;
  const out = run.requests[requestId];
  const assets = run.state.context.assets;
  const held = assetsOf(req, assets);

  const owners = uniq(held.map((a) => a.owner));
  const stewards = uniq(held.map((a) => a.steward));
  const custodians = uniq(held.map((a) => a.custodian));
  const auditors = run.state.context.subjects.filter((s) => s.roles.includes('auditor')).map((s) => s.id);

  let user: string | null = null;
  let approver: string | null = null;
  let kind: RaciModel['kind'] = 'other';
  if (req.operation === 'grant-approve') {
    kind = 'approval';
    approver = req.subject;
    user = req.target.draft.scope.subjects[0] ?? req.target.draft.requestedBy;
  } else if (out.decision.grantId !== undefined) {
    kind = 'use';
    user = req.subject;
    approver = run.state.context.grants.find((g) => g.id === out.decision.grantId)?.approvedBy ?? null;
  } else {
    user = req.subject;
  }
  const custodian = custodians[0] ?? null;

  const actors: RaciActor[] = [
    { duty: 'aprueba', subject: approver, role: approver ? roleOf(approver, held, run) : null },
    { duty: 'custodia', subject: custodian, role: custodian ? roleOf(custodian, held, run) : null },
    { duty: 'usa', subject: user, role: user ? roleOf(user, held, run) : null },
  ];

  let checks: RaciChecks | null = null;
  if (kind !== 'other' && approver && user && custodian) {
    const pairs: [Duty, string][] = [['aprueba', approver], ['custodia', custodian], ['usa', user]];
    const conflicts: [Duty, Duty][] = [];
    for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) if (pairs[i][1] === pairs[j][1]) conflicts.push([pairs[i][0], pairs[j][0]]);
    checks = { separated: conflicts.length === 0, authorized: owners.length > 0 && owners.every((o) => o === approver), conflicts };
  }

  const holders: Readonly<Record<RaciRoleId, readonly string[]>> = {
    owner: owners, steward: stewards, custodian: custodians, user: user ? [user] : [], auditor: auditors,
  };
  const exercised = (id: ActivityId): string[] => run.order.filter((rid) => {
    const r = run.evidence[rid].request;
    const o = run.requests[rid];
    if (id === 'pedir' || id === 'aprobar') return r.operation === 'grant-approve';
    if (id === 'aplicar') return o.decision.grantId !== undefined && o.decision.obligations.length > 0;
    if (id === 'usar') return o.decision.grantId !== undefined && r.operation !== 'grant-approve';
    return true;
  });

  return {
    requestId, kind, assets: held.map((a) => a.id),
    roles: RACI_ROLES.map((r) => ({ ...r, holders: holders[r.id] })),
    activities: RACI_ACTIVITIES.map((a) => ({ ...a, check: checkActivity(a.cells), exercisedBy: exercised(a.id) })),
    actors, checks,
    approvals: run.order.map((rid) => approvalRow(run, rid)).filter((x): x is ApprovalRow => x !== null),
    subjectLabels: Object.fromEntries(run.state.context.subjects.map((s) => [s.id, `${s.label} (${s.roles.map((r) => ROLE_LABEL[r] ?? r).join(', ')})`])),
  };
}

/** Actividad que ejerce un papel (para marcar la celda en la que actuó cada sujeto). */
export const activityOfDuty = (duty: Duty): ActivityId => DUTY_ACTIVITY[duty];

/** Conflictos de la propia matriz: un rol que es Aprobador o Responsable de aprobar y a la vez de usar o de aplicar los controles. */
export function matrixConflicts(): readonly (readonly [RaciRoleId, ActivityId, ActivityId])[] {
  const find = (id: ActivityId) => RACI_ACTIVITIES.find((a) => a.id === id)!;
  const approve = find('aprobar');
  const out: [RaciRoleId, ActivityId, ActivityId][] = [];
  for (const other of [find('usar'), find('aplicar')]) {
    for (const r of RACI_ROLES) {
      const a = approve.cells[r.id];
      const b = other.cells[r.id];
      if ((isApprover(a) || isResponsible(a)) && isResponsible(b)) out.push([r.id, 'aprobar', other.id]);
    }
  }
  return out;
}
