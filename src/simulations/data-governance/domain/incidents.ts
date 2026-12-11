/**
 * Los diez incidentes (especificación §4.4). Cada uno es una TRANSFORMACIÓN REAL del contexto, del ciclo de vida o del
 * comportamiento de un PEP (nunca un cambio de texto), con tres piezas verificables:
 *   1. Activación: lo que cambia en el motor mientras el incidente está activo.
 *   2. Detector: función pura sobre el resultado de `runScenario` que lo identifica (y que no informa nada en una ejecución sana).
 *   3. Recuperación: lo que devuelve el estado a sano; el detector deja de informar.
 *
 * Mecanismos (una línea por incidente):
 *   1 excessive-permissions    contexto: se añade el rol `custodian` a U-ANA. Detector: revisión de accesos (roles fuera de la base).
 *   2 unauthorized-access      PEP: el PEP del tablero entrega sin consultar al PDP. Detector: conciliación `no-decision` en ese PEP.
 *   3 purpose-change           PEP: el registro de uso de la campaña anota `marketing-directo` aunque la decisión fue otra.
 *   4 misclassification        contexto: `correo` pasa a `interno` en todos los activos. Detector: deriva de clasificación.
 *   5 revocation-not-applied   PEP: caché de decisiones con TTL 3. Detector: conciliación `recomputed-deny` con decisión en caché.
 *   6 expired-exception        PEP: copia local de excepciones que no vence. Detector: conciliación `delivered-after-deny`.
 *   7 retention-exceeded       ciclo de vida: `lifecycle-run` no hace nada (`skip`). Detector: registros fuera de retención.
 *   8 improper-deletion        ciclo de vida: la supresión ignora las conservaciones (`ignoreHolds`). Detector: `detectContradictions`.
 *   9 indirect-exposure        contexto: `disabledRules` contiene D-USO-INDIRECTO. Detector: sondas M16, M17a y M18 con el PDP.
 *  10 missing-audit-evidence   PEP: cada segundo registro de un PEP se pierde en silencio. Detector: huecos de `pepSeq` y accesos sin registro.
 *
 * Los incidentes 2, 3, 5, 6 y 10 viven en el PEP: los aplica `engine.ts` leyendo las constantes de este módulo. Este archivo no
 * importa el motor (solo tipos de `run.ts`).
 */
import { INCIDENT_CACHE_TTL } from './limits';
import { INCIDENT_IDS, type Classification, type IncidentId, type Role } from './contract';
import { MATRIX, EX01 } from './data/matrix';
import { PEPS, SUBJECTS } from './ids';
import { decide } from './policy';
import type { Asset, DecisionContext, Incident, PolicyException, RuleId, ScenarioEvent, Subject } from './types';
import type { RunResult } from './run';

// ── Constantes del mecanismo ──────────────────────────────────────────────────────────────────────────────────────────────

export const INCIDENT_PEPS = { unauthorizedAccess: PEPS.dashboard, purposeChange: PEPS.campaign, missingAudit: PEPS.app } as const;
/** Incidente 1: quién recibe qué rol. */
export const EXCESS_GRANT: { readonly subject: string; readonly role: Role } = { subject: SUBJECTS.analyst, role: 'custodian' };
/** Incidente 4: la columna que se reclasifica y su nueva clasificación. */
export const MISCLASSIFICATION: { readonly column: string; readonly to: Classification } = { column: 'correo', to: 'interno' };
/** Incidente 9: la regla que se desactiva. */
export const INDIRECT_RULE: RuleId = 'D-USO-INDIRECTO';
/** Incidente 5: TTL de la caché del PEP, en ticks. */
export const CACHE_TTL = INCIDENT_CACHE_TTL;
/** Incidente 6: la copia local de excepciones no vence nunca (un entero fijo, no `Infinity`: la serialización canónica no lo admite). */
export const STALE_FOREVER = 1_000_000_000;
/** Incidente 3: la finalidad que anota el registro de uso de la campaña. */
export const CAMPAIGN_USED_PURPOSE = 'marketing-directo' as const;

// ── Transformaciones de contexto ─────────────────────────────────────────────────────────────────────────────────────────

export interface ContextParts {
  readonly subjects: readonly Subject[];
  readonly assets: readonly Asset[];
  readonly disabledRules: readonly RuleId[];
}

const withoutRole = (s: Subject, role: Role): Subject => ({ ...s, roles: s.roles.filter((r) => r !== role) });

const reclassify = (assets: readonly Asset[], column: string, f: (a: Asset, current: Classification) => Classification): Asset[] =>
  assets.map((a) => (a.columns.some((c) => c.id === column) ? { ...a, columns: a.columns.map((c) => (c.id === column ? { ...c, classification: f(a, c.classification) } : c)) } : a));

/** Activa los incidentes de contexto (1, 4 y 9); el resto no cambia el contexto. */
export function activateContext(id: IncidentId, parts: ContextParts): ContextParts {
  switch (id) {
    case 'excessive-permissions':
      return { ...parts, subjects: parts.subjects.map((s) => (s.id === EXCESS_GRANT.subject && !s.roles.includes(EXCESS_GRANT.role) ? { ...s, roles: [...s.roles, EXCESS_GRANT.role] } : s)) };
    case 'misclassification':
      return { ...parts, assets: reclassify(parts.assets, MISCLASSIFICATION.column, () => MISCLASSIFICATION.to) };
    case 'indirect-exposure':
      return { ...parts, disabledRules: parts.disabledRules.includes(INDIRECT_RULE) ? parts.disabledRules : [...parts.disabledRules, INDIRECT_RULE] };
    default:
      return parts;
  }
}

/** Recupera los incidentes de contexto. `baseline` es el estado sano de partida (la base de la ejecución). */
export function recoverContext(id: IncidentId, parts: ContextParts, baseline: { readonly subjects: readonly Subject[]; readonly assets: readonly Asset[] }): ContextParts {
  switch (id) {
    case 'excessive-permissions': {
      const had = baseline.subjects.find((s) => s.id === EXCESS_GRANT.subject)?.roles.includes(EXCESS_GRANT.role) === true;
      return had ? parts : { ...parts, subjects: parts.subjects.map((s) => (s.id === EXCESS_GRANT.subject ? withoutRole(s, EXCESS_GRANT.role) : s)) };
    }
    case 'misclassification':
      return {
        ...parts,
        assets: reclassify(parts.assets, MISCLASSIFICATION.column, (a, current) => baseline.assets.find((b) => b.id === a.id)?.columns.find((c) => c.id === MISCLASSIFICATION.column)?.classification ?? current),
      };
    case 'indirect-exposure':
      return { ...parts, disabledRules: parts.disabledRules.filter((r) => r !== INDIRECT_RULE) };
    default:
      return parts;
  }
}

/** Opciones del ciclo de vida que dictan los incidentes 7 y 8. */
export function lifecycleOptions(active: ReadonlySet<IncidentId>): { readonly skip: boolean; readonly ignoreHolds: boolean } {
  return { skip: active.has('retention-exceeded'), ignoreHolds: active.has('improper-deletion') };
}

/** Incidente 6: copia local desactualizada de las excepciones (no vencen). */
export function staleCopy(exceptions: readonly PolicyException[]): PolicyException[] {
  return exceptions.map((e) => ({ ...e, validity: { ...e.validity, to: Math.max(e.validity.to, STALE_FOREVER) } }));
}

// ── Revisiones sobre el estado final ─────────────────────────────────────────────────────────────────────────────────────

export interface ExcessRole {
  readonly subject: string;
  readonly role: Role;
}

/** Revisión de accesos: roles que un sujeto tiene y su línea base no (incidente 1). */
export function accessReview(subjects: readonly Subject[], baseline: readonly Subject[]): readonly ExcessRole[] {
  const out: ExcessRole[] = [];
  for (const s of subjects) {
    const was = baseline.find((b) => b.id === s.id)?.roles ?? [];
    for (const r of s.roles) if (!was.includes(r)) out.push({ subject: s.id, role: r });
  }
  return out;
}

export interface ClassificationDrift {
  readonly asset: string;
  readonly column: string;
  readonly was: Classification;
  readonly now: Classification;
}

/** Columnas cuya clasificación difiere de la de la base (incidente 4). */
export function classificationDrift(assets: readonly Asset[], baseline: readonly Asset[]): readonly ClassificationDrift[] {
  const out: ClassificationDrift[] = [];
  for (const a of assets) {
    const b = baseline.find((x) => x.id === a.id);
    if (!b) continue;
    for (const c of a.columns) {
      const was = b.columns.find((x) => x.id === c.id)?.classification;
      if (was !== undefined && was !== c.classification) out.push({ asset: a.id, column: c.id, was, now: c.classification });
    }
  }
  return out;
}

export interface PurposeDeviation {
  readonly requestId: string;
  readonly pep: string;
  readonly t: number;
  readonly decided: string | null;
  readonly used: string | null;
}

// ── Detectores ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface Detection {
  readonly detected: boolean;
  /** Cifras e identificadores que respaldan el hallazgo (sin literales). */
  readonly evidence: readonly string[];
}

/** `since`: solo cuentan los hallazgos con `t ≥ since` (para comprobar la recuperación sobre el registro histórico). */
export interface DetectWindow {
  readonly since?: number;
}

const found = (evidence: readonly string[]): Detection => ({ detected: evidence.length > 0, evidence });
const from = (w: DetectWindow | undefined): number => w?.since ?? Number.NEGATIVE_INFINITY;

/** Sondas del incidente 9: M16 (filtro), M17a (unión) y M18 (orden, con EX-01). */
const PROBES: readonly { readonly id: string; readonly caseId: string; readonly exception: boolean }[] = [
  { id: 'M16', caseId: 'M16', exception: false },
  { id: 'M17a', caseId: 'M17a', exception: false },
  { id: 'M18', caseId: 'M18', exception: true },
];

function probeIndirect(r: RunResult): string[] {
  const base = r.state.context;
  const out: string[] = [];
  for (const p of PROBES) {
    const m = MATRIX.find((c) => c.id === p.caseId);
    const ev = m?.events.find((e): e is Extract<ScenarioEvent, { kind: 'request' }> => e.kind === 'request' && e.request.id === p.id);
    if (!ev) continue;
    const ctx: DecisionContext = {
      ...base,
      decisions: {},
      history: [],
      quarantined: [],
      grants: [],
      exceptions: p.exception ? [{ ...EX01, approvedBy: SUBJECTS.owner, approvedAt: EX01.validity.from, createdUnder: base.policy.version }] : [],
    };
    const d = decide(ev.request, ctx);
    if (d.reasons.some((x) => x.code === 'invalid-request')) continue; // la sonda no es aplicable a esta base
    if (!d.reasons.some((x) => x.code === 'indirect-use')) out.push(`${p.id}:${d.outcome}`);
  }
  return out;
}

export interface IncidentDefinition extends Incident {
  readonly detect: (r: RunResult, w?: DetectWindow) => Detection;
  /** Afirmaciones de evidencia: qué se observa al activar y qué al recuperar. */
  readonly evidenceOnActivation: string;
  readonly evidenceOnRecovery: string;
}

export const INCIDENTS: readonly IncidentDefinition[] = [
  {
    id: 'excessive-permissions',
    title: 'Permisos excesivos',
    activation: 'U-ANA recibe el rol custodian.',
    effect: 'M26 pasa de DENY a PERMIT+O (P-CUS) y cae el índice de mínimo privilegio.',
    recovery: 'Se retira el rol; la revisión de accesos deja de señalarlo.',
    evidenceOnActivation: 'La revisión de accesos informa un rol fuera de la base; la solicitud de M26 se permite.',
    evidenceOnRecovery: 'La revisión de accesos no informa nada; la solicitud vuelve a denegarse.',
    detect: (r) => found(r.findings.accessReview.map((x) => `${x.subject}+${x.role}`)),
  },
  {
    id: 'unauthorized-access',
    title: 'Acceso sin autorización',
    activation: 'El PEP del tablero no consulta al PDP.',
    effect: 'Hay entregas sin decisión (y sin supresión de grupos pequeños); la conciliación las detecta.',
    recovery: 'Se reconecta el PEP: toda entrega vuelve a tener su decisión.',
    evidenceOnActivation: 'La conciliación informa accesos del PEP del tablero sin registro de decisión.',
    evidenceOnRecovery: 'Las solicitudes posteriores a la recuperación tienen decisión y la conciliación no informa nada.',
    detect: (r, w) => found(r.reconciliation.filter((f) => f.kind === 'no-decision' && f.pep === INCIDENT_PEPS.unauthorizedAccess && f.t >= from(w)).map((f) => `${f.requestId}@${f.t}`)),
  },
  {
    id: 'purpose-change',
    title: 'Cambio de finalidad',
    activation: 'La campaña usa datos obtenidos para analisis-comercial.',
    effect: 'El uso registrado de la campaña no coincide con la finalidad de la decisión.',
    recovery: 'Se deniega el uso desviado y se registra la desviación: el uso registrado vuelve a coincidir.',
    evidenceOnActivation: 'El registro de uso informa una finalidad usada distinta de la decidida.',
    evidenceOnRecovery: 'Los usos posteriores coinciden con la finalidad decidida.',
    detect: (r, w) => found(r.findings.purposeDeviations.filter((d) => d.t >= from(w)).map((d) => `${d.requestId}@${d.t}`)),
  },
  {
    id: 'misclassification',
    title: 'Clasificación incorrecta',
    activation: 'correo se reclasifica como interno.',
    effect: 'D-FINALIDAD deja de aplicar: la razón principal de M03 pasa a default-deny; con una excepción que cubra correo, a PERMIT+O.',
    recovery: 'Se reclasifica y se analiza el impacto sobre los consumidores.',
    evidenceOnActivation: 'La deriva de clasificación informa correo como interno en los activos que lo tienen.',
    evidenceOnRecovery: 'La clasificación coincide con la base y M03 vuelve a denegarse por D-FINALIDAD.',
    detect: (r) => found(r.findings.classificationDrift.map((d) => `${d.asset}.${d.column}:${d.was}>${d.now}`)),
  },
  {
    id: 'revocation-not-applied',
    title: 'Revocación no aplicada',
    activation: 'El PEP guarda decisiones en caché con TTL = 3.',
    effect: 'Tras revocar G1 en r, el PEP sigue entregando en [r, tCaché + 3).',
    recovery: 'Se invalida la caché: el PEP vuelve a consultar al PDP.',
    evidenceOnActivation: 'La conciliación informa entregas servidas desde la caché que un PDP sano deniega.',
    evidenceOnRecovery: 'Tras invalidar la caché, la solicitud posterior a la revocación se deniega y no hay hallazgos nuevos.',
    detect: (r, w) => found(r.reconciliation.filter((f) => f.kind === 'recomputed-deny' && f.auditSeq !== undefined && f.t >= from(w)).map((f) => `${f.requestId}@${f.t}`)),
  },
  {
    id: 'expired-exception',
    title: 'Excepción vencida',
    activation: 'Un PEP con una copia local desactualizada usa EX-01 después de su vencimiento.',
    effect: 'El PDP deniega pero el PEP entrega; la conciliación lo detecta.',
    recovery: 'Se retira la copia vencida: el PEP aplica la decisión del PDP.',
    evidenceOnActivation: 'La conciliación informa una entrega cuyo registro de decisión es DENY.',
    evidenceOnRecovery: 'Sin la copia local, la solicitud vencida no se entrega y no hay hallazgos nuevos.',
    detect: (r, w) => found(r.reconciliation.filter((f) => f.kind === 'delivered-after-deny' && f.t >= from(w)).map((f) => `${f.requestId}@${f.t}`)),
  },
  {
    id: 'retention-exceeded',
    title: 'Retención excedida',
    activation: 'El ciclo de vida no se ejecuta.',
    effect: 'Quedan datos fuera de retención.',
    recovery: 'Se ejecuta el ciclo de vida y se suprime lo vencido.',
    evidenceOnActivation: 'El recuento de registros fuera de retención es mayor que cero.',
    evidenceOnRecovery: 'Tras ejecutar el ciclo, no queda nada fuera de retención.',
    detect: (r) => found(r.findings.overdue.map((o) => `${o.asset}:${o.dataSubject}+${o.overdueBy}`)),
  },
  {
    id: 'improper-deletion',
    title: 'Eliminación indebida',
    activation: 'Se suprimen las ventas de C05 ignorando H-01.',
    effect: 'El detector de I9 informa suprimido ∧ conservado.',
    recovery: 'Se restauran las unidades desde la copia de conservación y vuelven a quedar diferidas.',
    evidenceOnActivation: 'detectContradictions informa unidades ejecutadas bajo una conservación en vigor.',
    evidenceOnRecovery: 'Tras restaurar, el detector no informa nada y las unidades están diferidas con su razón.',
    detect: (r) => found(r.contradictions.filter((c) => c.kind === 'suppressed-and-held').map((c) => c.unit)),
  },
  {
    id: 'indirect-exposure',
    title: 'Exposición indirecta',
    activation: 'Se desactiva D-USO-INDIRECTO.',
    effect: 'M16, M17a y M18 dejan de denegarse por uso indirecto.',
    recovery: 'Se reactiva la regla.',
    evidenceOnActivation: 'Las sondas M16, M17a y M18 no devuelven indirect-use.',
    evidenceOnRecovery: 'Las tres sondas vuelven a devolver indirect-use.',
    detect: (r) => found(probeIndirect(r)),
  },
  {
    id: 'missing-audit-evidence',
    title: 'Falta evidencia de auditoría',
    activation: 'El registro de un PEP falla en silencio.',
    effect: 'Huecos en pepSeq y accesos sin registro.',
    recovery: 'Se reprocesa lo perdido y se marca el hueco como cerrado.',
    evidenceOnActivation: 'Hay huecos de pepSeq y accesos del PEP sin registro de decisión.',
    evidenceOnRecovery: 'Los registros reprocesados ocupan los huecos y la conciliación no informa nada.',
    detect: (r) =>
      found([
        ...r.audit.gaps.map((g) => `${g.pep}:${g.missing.join('+')}`),
        // Sin ningún registro que respalde el acceso. Una entrega desde la caché (incidente 5) conserva el `auditSeq` de la
        // decisión cacheada: no es evidencia perdida y no debe atribuirse a este incidente.
        ...r.reconciliation.filter((f) => f.kind === 'no-decision' && f.pep === INCIDENT_PEPS.missingAudit && f.auditSeq === undefined).map((f) => `${f.requestId}@${f.t}`),
      ]),
  },
];

/** Catálogo de los incidentes (la forma que ve la interfaz y de la que se genera `incidentes.md`). */
export const INCIDENT_CATALOG: readonly Incident[] = INCIDENTS.map(({ id, title, activation, effect, recovery }) => ({ id, title, activation, effect, recovery }));

export function incidentById(id: IncidentId): IncidentDefinition {
  const def = INCIDENTS.find((i) => i.id === id);
  if (!def) throw new RangeError(`incidente desconocido: ${id}`);
  return def;
}

/** Todos los detectores sobre una ejecución: los incidentes que informan. */
export function detectAll(r: RunResult, w?: DetectWindow): readonly IncidentId[] {
  return INCIDENT_IDS.filter((id) => incidentById(id).detect(r, w).detected);
}

/** Eventos de activación y de recuperación de un incidente en `t`. */
export const activation = (incident: IncidentId, t: number, seq = 0): ScenarioEvent => ({ kind: 'incident', t, seq, incident, active: true });
export const recovery = (incident: IncidentId, t: number, seq = 0): ScenarioEvent => ({ kind: 'incident', t, seq, incident, active: false });
