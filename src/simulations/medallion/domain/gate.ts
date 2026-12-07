import type { CheckResult, Condition, DataContract, GateDecision, GateId, GateOutcome, PromotionPolicy } from './types';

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
}

/** Evalúa las condiciones declarativas de un contrato (a nivel de conjunto: sin `recordId`). */
export function evaluateConditions(conditions: readonly Condition[], contract: DataContract, ctx: GateContext): CheckResult[] {
  return conditions.map((c) => {
    const limit = c.threshold ? contract.thresholds[c.threshold] : undefined;
    let status: CheckResult['status']; let observed: string | null; let expected: string;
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
    }
    return { checkId: `${c.id}:${contract.id}`, ruleId: c.id, ruleVersion: contract.version, observed, expected, severity: c.severity, status };
  });
}

export interface GateOptions {
  /** Registros que no se pueden promover ni siquiera por excepción (p. ej. sin importe interpretable). */
  readonly unpromotable?: ReadonlySet<string>;
}

/**
 * Decisión agregada de un gate.
 *  - `reject-affected`: excluye todo registro con algún problema (incluidos avisos); un problema bloqueante de conjunto bloquea.
 *  - `allow-warnings`: excluye registros con problemas bloqueantes o de error; los avisos pasan y quedan registrados.
 *  - `block-all`: un problema bloqueante (de registro o de conjunto) bloquea todo; los errores excluyen al afectado.
 *  - `require-review`: igual que block-all, pero la decisión es `review-required`.
 *  - `authorized-exception`: promueve también los registros con incumplimientos, conservando sus `CheckResult` y rotulándolos.
 */
export function decideGate(gate: GateId, policy: PromotionPolicy, checks: readonly CheckResult[], candidateIds: readonly string[], opts: GateOptions = {}): GateDecision {
  const problems = checks.filter(isProblem);
  const setBlocking = problems.filter((c) => c.recordId === undefined && c.severity === 'blocking');
  const recordProblems = new Map<string, CheckResult[]>();
  for (const c of problems) if (c.recordId !== undefined) recordProblems.set(c.recordId, [...(recordProblems.get(c.recordId) ?? []), c]);
  const reasons: string[] = [];
  const setWarnings = problems.filter((c) => c.recordId === undefined && c.severity !== 'blocking');
  for (const c of setWarnings) reasons.push(`Aviso de conjunto ${c.ruleId}: ${c.status} (observado ${c.observed ?? '—'}, esperado ${c.expected})`);
  const unpromotable = opts.unpromotable ?? new Set<string>();
  const done = (decision: GateOutcome, promoted: readonly string[], held: readonly string[], exceptions: readonly string[] = [], out: readonly CheckResult[] = checks): GateDecision =>
    ({ gate, policy, checks: out, decision, promoted, held, exceptions, reasons });

  if (policy === 'authorized-exception') {
    const exceptionRef = `EXC-${gate}`;
    const held = candidateIds.filter((id) => unpromotable.has(id));
    const promoted = candidateIds.filter((id) => !unpromotable.has(id));
    const exceptions = promoted.filter((id) => recordProblems.has(id));
    for (const c of setBlocking) reasons.push(`Condición bloqueante ${c.ruleId} incumplida (${c.status}) aceptada por excepción autorizada ${exceptionRef}`);
    if (exceptions.length) reasons.push(`${exceptions.length} registro(s) promovido(s) por excepción ${exceptionRef}: conservan el incumplimiento original`);
    const out = checks.map((c) => (isProblem(c) && (c.recordId === undefined ? true : promoted.includes(c.recordId)) ? { ...c, exceptionRef } : c));
    return done(held.length === 0 ? 'authorized' : promoted.length === 0 ? 'blocked' : 'partial', promoted, held, exceptions, out);
  }

  const recordBlocking = [...recordProblems.values()].some((cs) => cs.some((c) => c.severity === 'blocking'));
  if (setBlocking.length > 0) {
    for (const c of setBlocking) reasons.push(`Condición bloqueante ${c.ruleId} no cumplida (${c.status}): ${c.status === 'insufficient-evidence' ? 'la ausencia de evidencia no equivale a cumplimiento' : `observado ${c.observed ?? '—'}, esperado ${c.expected}`}`);
    return done(policy === 'require-review' ? 'review-required' : 'blocked', [], [...candidateIds]);
  }
  if ((policy === 'block-all' || policy === 'require-review') && recordBlocking) {
    for (const [id, cs] of recordProblems) for (const c of cs) if (c.severity === 'blocking') reasons.push(`Registro ${id}: condición bloqueante ${c.ruleId} (${c.status}) impide promover el conjunto`);
    return done(policy === 'require-review' ? 'review-required' : 'blocked', [], [...candidateIds]);
  }
  const holdAll = policy === 'reject-affected';
  const held = candidateIds.filter((id) => (recordProblems.get(id) ?? []).some((c) => holdAll || c.severity !== 'warning'));
  for (const id of candidateIds) {
    const cs = recordProblems.get(id) ?? [];
    if (held.includes(id)) reasons.push(`Registro ${id} excluido: ${cs.map((c) => c.ruleId).join(', ')}`);
    else if (cs.length) reasons.push(`Registro ${id} promovido con aviso: ${cs.map((c) => c.ruleId).join(', ')}`);
  }
  const promoted = candidateIds.filter((id) => !held.includes(id));
  return done(held.length === 0 ? 'authorized' : promoted.length === 0 ? 'blocked' : 'partial', promoted, held);
}

/** ¿Autoriza el gate a avanzar al menos parte del conjunto? */
export const gateAdvances = (g: GateDecision): boolean => g.decision === 'authorized' || g.decision === 'partial';
