import { classificationRank } from './classification';
import { clip, own } from './safe';
import { THRESHOLD_CHECKS } from './types';
import type { CheckResult, Classification, Condition, DataContract, ExceptionGrant, GateDecision, GateId, GateOutcome, PromotionPolicy } from './types';

/**
 * Quality Gates: resultados por comprobación y decisión agregada según la política de promoción (especificación §6).
 *
 * Reglas fijas:
 *  - `insufficient-evidence`, `technical-error` y `pending` son problemas: NUNCA cuentan como `pass`.
 *  - Una excepción autorizada conserva el `fail` original en el `CheckResult` y rotula el registro como excepción.
 */

/** Estados que impiden contar una comprobación como cumplida. */
export const isProblem = (c: CheckResult): boolean => c.status === 'fail' || c.status === 'insufficient-evidence' || c.status === 'technical-error' || c.status === 'pending';

/** Datos del lago que necesitan las condiciones de un contrato. `undefined` = sin evidencia. */
export interface GateContext {
  readonly catalogRowCount?: number | null;
  readonly originals: number;
  readonly accepted: number;
  readonly rejected: number;
  readonly duplicates: number;
  readonly held: number;
  readonly silverTotal?: number;
  readonly goldTotal?: number | null;
  readonly schemaViolations?: number;
  readonly coverage?: number | null;
  /** Fracción de fuentes esperadas que entregaron (1 = todas); `null` = sin evidencia. */
  readonly sourceCoverage?: number | null;
  /** Fuentes esperadas de las que NO hay ninguna recepción: no es un incumplimiento comprobado sino ausencia de evidencia (R2-01). */
  readonly silentSources?: readonly string[];
  /** Clasificación más alta entre las columnas que expondrán los productos y los atributos que la superan. */
  readonly exposure?: { readonly highest: Classification; readonly offenders: readonly string[] };
}

/** Evalúa las condiciones declarativas de un contrato (a nivel de conjunto: sin `recordId`). */
export function evaluateConditions(conditions: readonly Condition[], contract: DataContract, ctx: GateContext): CheckResult[] {
  return conditions.map((c) => {
    const rawLimit = c.threshold ? own(contract.thresholds, c.threshold) : undefined;
    const limit = typeof rawLimit === 'number' ? rawLimit : undefined;
    let status: CheckResult['status']; let observed: string | null; let expected: string;
    if (THRESHOLD_CHECKS.includes(c.check) && limit === undefined) {
      // Sin umbral declarado no hay criterio: la comprobación NO se da por cumplida (R2-13).
      // R2-13: antes un umbral omitido caía a un valor por defecto permisivo (fail-open); ahora la falta de umbral es ausencia de criterio.
      return {
        checkId: `${c.id}:${contract.id}`, ruleId: c.id, ruleVersion: contract.version, observed: null,
        expected: `umbral declarado en el contrato (${c.threshold ? clip(c.threshold) : 'la condición no declara threshold'})`, severity: c.severity, status: 'insufficient-evidence',
      };
    }
    switch (c.check) {
      case 'catalog-evidence':
        observed = ctx.catalogRowCount == null ? null : String(ctx.catalogRowCount); expected = 'catálogo con al menos una fila';
        status = ctx.catalogRowCount == null || ctx.catalogRowCount === 0 ? 'insufficient-evidence' : 'pass'; break;
      case 'min-rows':
        observed = String(ctx.accepted); expected = `≥ ${limit ?? 1} filas aceptadas`; status = ctx.accepted >= (limit ?? 1) ? 'pass' : 'fail'; break;
      case 'conservation': {
        const sum = ctx.accepted + ctx.rejected + ctx.duplicates + ctx.held;
        observed = `${sum}`; expected = `${ctx.originals} originales`; status = sum === ctx.originals ? 'pass' : 'fail'; break;
      }
      case 'max-reject-rate':
        expected = `tasa de rechazo ≤ ${limit ?? 1}`;
        if (ctx.originals === 0) { observed = null; status = 'insufficient-evidence'; } else {
          const rate = ctx.rejected / ctx.originals; observed = rate.toFixed(3); status = rate <= (limit ?? 1) ? 'pass' : 'fail';
        } break;
      case 'reconciliation':
        expected = `total de Gold = ${ctx.silverTotal ?? '—'}`; observed = ctx.goldTotal == null ? null : String(ctx.goldTotal);
        status = ctx.goldTotal == null || ctx.silverTotal === undefined ? 'insufficient-evidence' : ctx.goldTotal === ctx.silverTotal ? 'pass' : 'fail'; break;
      case 'schema-valid':
        expected = '0 violaciones de esquema'; observed = ctx.schemaViolations === undefined ? null : String(ctx.schemaViolations);
        status = ctx.schemaViolations === undefined ? 'insufficient-evidence' : ctx.schemaViolations === 0 ? 'pass' : 'fail'; break;
      case 'min-coverage':
        expected = `cobertura ≥ ${limit ?? 0}`; observed = ctx.coverage == null ? null : ctx.coverage.toFixed(3);
        status = ctx.coverage == null ? 'insufficient-evidence' : ctx.coverage >= (limit ?? 0) ? 'pass' : 'fail'; break;
      case 'source-coverage':
        expected = `fuentes que entregaron ≥ ${limit ?? 1}`; observed = ctx.sourceCoverage == null ? null : ctx.sourceCoverage.toFixed(3);
        status = ctx.sourceCoverage == null ? 'insufficient-evidence' : ctx.sourceCoverage >= (limit ?? 1) ? 'pass' : 'fail';
        if (status === 'fail' && (ctx.silentSources?.length ?? 0) > 0) {
          // R2-01: una fuente esperada sin ninguna recepción no es un incumplimiento comprobado sino ausencia de evidencia; nunca se da por cumplida.
          observed = `${observed ?? '—'} (sin recepción de ${ctx.silentSources!.map((x) => clip(x)).join(', ')})`; status = 'insufficient-evidence';
        }
        break;
      case 'classification': {
        const authorized = contract.classification;
        expected = `columnas expuestas ≤ ${authorized}`;
        if (!ctx.exposure) { observed = null; status = 'insufficient-evidence'; break; }
        observed = ctx.exposure.offenders.length ? `${ctx.exposure.highest} (${ctx.exposure.offenders.join(', ')})` : ctx.exposure.highest;
        status = classificationRank(ctx.exposure.highest) <= classificationRank(authorized) ? 'pass' : 'fail'; break;
      }
    }
    return { checkId: `${c.id}:${contract.id}`, ruleId: c.id, ruleVersion: contract.version, observed, expected, severity: c.severity, status };
  });
}

export interface GateOptions {
  /** Registros que no se pueden promover ni siquiera por excepción (p. ej. sin importe interpretable). */
  readonly unpromotable?: ReadonlySet<string>;
  /** Concesiones de excepción vigentes (solo las usa authorized-exception). */
  readonly grants?: readonly ExceptionGrant[];
  /** Reglas que ninguna concesión puede exceptuar (p. ej. no-negativo). */
  readonly nonExceptableRules?: ReadonlySet<string>;
  /** Concesiones caducadas en el instante de la ejecución (no se aplican; solo dejan rastro en `reasons`). */
  readonly expiredGrants?: readonly ExceptionGrant[];
  /** Instante de la ejecución (para el rastro de concesiones caducadas). */
  readonly at?: number;
  /** Condiciones de conjunto (por id) que, con `block-all`/`require-review`, bloquean aunque su severidad sea `error` (p. ej. cobertura de fuentes). */
  readonly escalateSetErrors?: ReadonlySet<string>;
}

/**
 * Decisión agregada de un gate.
 *  - `reject-affected`: excluye todo registro con algún problema (incluidos avisos); un problema bloqueante de conjunto bloquea.
 *  - `allow-warnings`: excluye registros con problemas bloqueantes o de error; los avisos pasan y quedan registrados.
 *  - `block-all`: un problema bloqueante (de registro o de conjunto) bloquea todo; los errores excluyen al afectado.
 *  - `require-review`: igual que block-all, pero la decisión es `review-required`.
 *  - `authorized-exception`: como reject-affected, salvo los pares (registro, regla) con concesión del mismo gate; esos registros se
 *    promueven conservando el `fail` original y la referencia `exceptionRef = grantId`. Sin concesiones equivale a reject-affected.
 */
export function decideGate(gate: GateId, policy: PromotionPolicy, checks: readonly CheckResult[], candidateIds: readonly string[], opts: GateOptions = {}): GateDecision {
  const problems = checks.filter(isProblem);
  const strict = policy === 'block-all' || policy === 'require-review';
  const setBlocking = problems.filter((c) => c.recordId === undefined && (c.severity === 'blocking' || (strict && c.severity === 'error' && (opts.escalateSetErrors?.has(c.ruleId) ?? false))));
  const recordProblems = new Map<string, CheckResult[]>();
  for (const c of problems) {
    if (c.recordId === undefined) continue;
    const g = recordProblems.get(c.recordId);
    if (g) g.push(c); else recordProblems.set(c.recordId, [c]);
  }
  const reasons: string[] = [];
  const setWarnings = problems.filter((c) => c.recordId === undefined && !setBlocking.includes(c) && c.severity !== 'blocking');
  for (const c of setWarnings) reasons.push(`Aviso de conjunto ${clip(c.ruleId)}: ${c.status} (observado ${clip(c.observed ?? '—')}, esperado ${clip(c.expected)})`);
  const unpromotable = opts.unpromotable ?? new Set<string>();
  const done = (decision: GateOutcome, promoted: readonly string[], held: readonly string[], exceptions: readonly string[] = [], out: readonly CheckResult[] = checks): GateDecision =>
    ({ gate, policy, checks: out, decision, promoted, held, exceptions, reasons });

  if (policy === 'authorized-exception') {
    // Solo se exceptúa el par (registro, regla) con una concesión del MISMO gate; todo lo demás se trata como reject-affected.
    const allGrants = opts.grants ?? [];
    const grants = allGrants.filter((g) => g.gate === gate);
    const never = opts.nonExceptableRules ?? new Set<string>();
    const grantFor = (c: CheckResult) => grants.find((g) => g.ruleId === c.ruleId && g.recordId === c.recordId && !never.has(c.ruleId));
    // N4: «sin concesión» solo si de verdad no hay ninguna; si las hay pero son de OTRO gate, el motivo dice que no aplican a este.
    if (grants.length === 0) {
      reasons.push(allGrants.length === 0
        ? 'Política authorized-exception sin concesión: se trata como reject-affected (excepción sin concesión)'
        : `Política authorized-exception: las concesiones vigentes (${allGrants.map((g) => `${clip(g.grantId)} en ${g.gate}`).join(', ')}) no aplican a este gate (${gate}): se trata como reject-affected`);
    }
    for (const g of (opts.expiredGrants ?? []).filter((x) => x.gate === gate)) reasons.push(`Concesión ${clip(g.grantId)} caducada (expira en ${g.expires}${opts.at !== undefined ? `, ejecución en ${opts.at}` : ''}): no se aplica`);
    for (const g of grants) {
      if (never.has(g.ruleId)) reasons.push(`Concesión ${clip(g.grantId)} rechazada: la regla ${clip(g.ruleId)} no es exceptuable en este escenario`);
      else if (g.recordId !== undefined && unpromotable.has(g.recordId)) reasons.push(`Concesión ${clip(g.grantId)} rechazada: el registro ${clip(g.recordId)} tiene un problema estructural (no interpretable)`);
      else if (!problems.some((c) => c.ruleId === g.ruleId && c.recordId === g.recordId)) reasons.push(`Concesión ${clip(g.grantId)} sin efecto: no hay incumplimiento de ${clip(g.ruleId)}${g.recordId ? ` en ${clip(g.recordId)}` : ''} en este gate`);
    }
    // Un registro se exceptúa solo si TODOS sus problemas tienen concesión y no es estructuralmente imposible de promover.
    const excepted = new Set<string>();
    for (const [id, cs] of recordProblems) if (!unpromotable.has(id) && cs.every((c) => grantFor(c))) excepted.add(id);
    const exceptedSet = setBlocking.filter((c) => grantFor(c));
    const refOf = (c: CheckResult): string | undefined => (isProblem(c) && (c.recordId === undefined ? exceptedSet.includes(c) : excepted.has(c.recordId)) ? grantFor(c)?.grantId : undefined);
    const remaining = checks.filter((c) => !(isProblem(c) && refOf(c) !== undefined));
    const base = decideGate(gate, 'reject-affected', remaining, candidateIds);
    const out = checks.map((c) => { const r = refOf(c); return r ? { ...c, exceptionRef: r } : c; });
    const exceptions = base.promoted.filter((id) => excepted.has(id));
    // N5: referencias de excepción por registro, calculadas una vez (antes se filtraban todas las comprobaciones por cada registro exceptuado).
    const refsOf = new Map<string, Set<string>>();
    for (const c of out) {
      if (c.recordId === undefined || !c.exceptionRef) continue;
      const g = refsOf.get(c.recordId);
      if (g) g.add(clip(c.exceptionRef)); else refsOf.set(c.recordId, new Set([clip(c.exceptionRef)]));
    }
    for (const id of exceptions) reasons.push(`Registro ${clip(id)} promovido por excepción ${[...(refsOf.get(id) ?? [])].join(', ')}: conserva el incumplimiento original`);
    for (const c of exceptedSet) reasons.push(`Condición bloqueante ${clip(c.ruleId)} (${c.status}) aceptada por la concesión ${clip(grantFor(c)!.grantId)}`);
    return { ...base, policy, checks: out, exceptions, reasons: [...new Set([...reasons, ...base.reasons])] };
  }

  const recordBlocking = [...recordProblems.values()].some((cs) => cs.some((c) => c.severity === 'blocking'));
  if (setBlocking.length > 0) {
    for (const c of setBlocking) reasons.push(`Condición bloqueante ${clip(c.ruleId)} no cumplida (${c.status}): ${c.status === 'insufficient-evidence' ? 'la ausencia de evidencia no equivale a cumplimiento' : `observado ${clip(c.observed ?? '—')}, esperado ${clip(c.expected)}`}`);
    return done(policy === 'require-review' ? 'review-required' : 'blocked', [], [...candidateIds]);
  }
  if ((policy === 'block-all' || policy === 'require-review') && recordBlocking) {
    for (const [id, cs] of recordProblems) for (const c of cs) if (c.severity === 'blocking') reasons.push(`Registro ${clip(id)}: condición bloqueante ${clip(c.ruleId)} (${c.status}) impide promover el conjunto`);
    return done(policy === 'require-review' ? 'review-required' : 'blocked', [], [...candidateIds]);
  }
  const holdAll = policy === 'reject-affected';
  const held = candidateIds.filter((id) => (recordProblems.get(id) ?? []).some((c) => holdAll || c.severity !== 'warning'));
  const heldIds = new Set(held);
  for (const id of candidateIds) {
    const cs = recordProblems.get(id) ?? [];
    if (heldIds.has(id)) reasons.push(`Registro ${clip(id)} excluido: ${cs.map((c) => clip(c.ruleId)).join(', ')}`);
    else if (cs.length) reasons.push(`Registro ${clip(id)} promovido con aviso: ${cs.map((c) => clip(c.ruleId)).join(', ')}`);
  }
  const promoted = candidateIds.filter((id) => !heldIds.has(id));
  return done(held.length === 0 ? 'authorized' : promoted.length === 0 ? 'blocked' : 'partial', promoted, held);
}

/** ¿Autoriza el gate a avanzar al menos parte del conjunto? */
export const gateAdvances = (g: GateDecision): boolean => g.decision === 'authorized' || g.decision === 'partial';
