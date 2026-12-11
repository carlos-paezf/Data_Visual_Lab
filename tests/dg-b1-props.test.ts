/**
 * B1 · Propiedades del PDP sobre solicitudes y contextos GENERADOS con semilla (`createRng`): I1, I2, I4, I12, I13 y las
 * metamórficas (añadir una denegación no convierte DENY en PERMIT; el orden de las reglas no cambia el resultado).
 */
import { describe, expect, it } from 'vitest';
import { createRng, type Rng } from '../src/shared/random/rng';
import {
  ASSET_LIST,
  BUILTIN_DENIALS,
  EX01,
  G1,
  OPERATIONS,
  POLICIES,
  PURPOSES,
  ROLES,
  SUBJECT_LIST,
  matchesAny,
  type ApproveRequest,
  type DecisionContext,
  type Grant,
  type Obligation,
  type PolicyException,
  type Request,
  type ResourceSelector,
  type Rule,
} from '../src/simulations/data-governance/domain';
import { decide, grantStateAt } from '../src/simulations/data-governance/domain/policy';
import { baseContext, cols, cref, queryReq, shapeOf } from './dg-b1-fold';

const SEED = 20261210;
const N = 700;

const SUBJECT_IDS = SUBJECT_LIST.map((s) => s.id);
const ASSET_IDS = ASSET_LIST.map((a) => a.id);
const colsOf = (asset: string): string[] => ASSET_LIST.find((a) => a.id === asset)!.columns.map((c) => c.id);

function subsetOf<T>(rng: Rng, xs: readonly T[], max = xs.length): T[] {
  const k = rng.int(1, Math.max(1, Math.min(max, xs.length)));
  return rng.shuffle(xs).slice(0, k);
}

function genShape(rng: Rng) {
  const kind = rng.int(0, 5);
  if (kind === 0) return shapeOf(['gold.ventas_ciudad'], 'all');
  if (kind === 1) return shapeOf(['gold.segmentos_modelo'], 'all');
  if (kind === 2) {
    const a = rng.pick(['silver.clientes', 'bronze.clientes', 'crm.clientes']);
    return shapeOf([a], rng.int(0, 2) === 0 ? 'all' : cols(a, ...subsetOf(rng, colsOf(a), 4)));
  }
  if (kind === 3) {
    const a = rng.pick(['silver.ventas', 'bronze.ventas']);
    return shapeOf([a], rng.int(0, 1) === 0 ? 'all' : cols(a, ...subsetOf(rng, colsOf(a), 3)));
  }
  // Agregación sobre ventas ⋈ clientes, con usos aleatorios.
  const groupBy = rng.int(0, 1) === 0 ? [] : cols('silver.clientes', rng.pick(colsOf('silver.clientes')));
  return shapeOf(['silver.ventas', 'silver.clientes'], groupBy, {
    join: { left: cref('silver.ventas', 'cliente'), right: cref('silver.clientes', rng.int(0, 3) === 0 ? 'documento' : 'cliente') },
    predicates: rng.int(0, 1) === 0 ? [] : [{ col: cref('silver.clientes', rng.pick(colsOf('silver.clientes'))), op: 'eq', value: 'x' }],
    ...(rng.int(0, 3) === 0 ? { sort: [cref('silver.clientes', rng.pick(colsOf('silver.clientes')))] } : {}),
    aggregate: { groupBy, measures: [{ fn: 'count-distinct', col: cref('silver.ventas', 'cliente'), as: 'n_clientes' }, { fn: 'sum', col: cref('silver.ventas', 'importe'), as: 'total' }] },
  });
}

const genSelectors = (rng: Rng): ResourceSelector[] => [{ assets: subsetOf(rng, [...ASSET_IDS, 'bronze.*', 'silver.*', 'gold.*', 'crm.*'], 3), columns: rng.int(0, 1) === 0 ? '*' : subsetOf(rng, ['cliente', 'ciudad', 'segmento', 'correo', 'importe', 'txn', 'nombre'], 4) }];

function genApprove(rng: Rng, t: number, subject: string): ApproveRequest {
  const requestedBy = rng.pick(SUBJECT_IDS);
  const from = t + rng.int(0, 3);
  const scope = { subjects: subsetOf(rng, SUBJECT_IDS, 2), operations: subsetOf(rng, OPERATIONS, 2), resources: genSelectors(rng), purposes: subsetOf(rng, PURPOSES, 2) };
  const validity = { from, to: from + rng.int(1, 9) };
  const target: ApproveRequest['target'] =
    rng.int(0, 1) === 0
      ? { kind: 'grant', draft: { id: `G-${rng.int(1, 99)}`, scope, validity, requestedBy } }
      : { kind: 'exception', draft: { id: `EX-${rng.int(1, 99)}`, scope, validity, requestedBy, overrides: rng.int(0, 1) === 0 ? [] : [rng.pick(POLICIES[0].rules.map((r) => r.id))], obligations: [], justification: 'j' } };
  return { id: 'q', t, seq: 0, subject, purpose: null, pep: 'p', operation: 'grant-approve', target };
}

function genRequest(rng: Rng, t: number): Request {
  const subject = rng.pick(SUBJECT_IDS);
  const purpose = rng.int(0, 7) === 0 ? null : rng.pick(PURPOSES);
  const op = rng.pick(OPERATIONS);
  switch (op) {
    case 'read':
    case 'read-aggregate':
    case 'export':
      return queryReq('q', t, subject, purpose, op, genShape(rng));
    case 'publish': {
      const from = rng.pick(['silver.clientes', 'silver.ventas', 'bronze.clientes']);
      return { id: 'q', t, seq: 0, subject, purpose, pep: 'p', operation: 'publish', from, columns: subsetOf(rng, colsOf(from), 3), to: rng.pick(['gold.ventas_ciudad', 'gold.segmentos_modelo']) };
    }
    case 'delete':
      return { id: 'q', t, seq: 0, subject, purpose, pep: 'p', operation: 'delete', dataSubject: `C0${rng.int(1, 8)}`, assets: subsetOf(rng, ['crm.*', 'ventas.*', 'bronze.*', 'silver.*'], 4) };
    case 'grant-approve':
      return genApprove(rng, t, subject);
    case 'catalog-view':
      return { id: 'q', t, seq: 0, subject, purpose, pep: 'p', operation: 'catalog-view', asset: rng.pick(ASSET_IDS) };
  }
}

function genContext(rng: Rng, t: number): DecisionContext {
  const base = baseContext(rng.pick(POLICIES));
  const subjects = base.subjects.map((s) => (rng.int(0, 5) === 0 ? { ...s, roles: [...s.roles, rng.pick(ROLES)] } : s));
  const grants: Grant[] = [];
  for (let i = rng.int(0, 2); i > 0; i--) {
    const from = t - rng.int(-2, 3);
    const to = from + rng.int(1, 8);
    grants.push({ id: `G${i}`, scope: { subjects: [rng.pick(SUBJECT_IDS)], operations: ['read'], resources: [{ assets: rng.pick([['bronze.*', 'silver.*'], ['bronze.clientes'], ['gold.*']]), columns: '*' }], purposes: [rng.pick(PURPOSES)] }, validity: { from, to }, requestedBy: 'U-ENG', approvedBy: 'U-OWN', approvedAt: Math.min(from, t), ...(rng.int(0, 2) === 0 ? { revokedAt: from + rng.int(0, 5) } : {}) });
  }
  const exceptions: PolicyException[] = [];
  for (let i = rng.int(0, 2); i > 0; i--) {
    const from = t - rng.int(-2, 4);
    const obligations: Obligation[] = rng.int(0, 1) === 0 ? [] : [{ kind: 'project-only', columns: subsetOf(rng, ['cliente', 'ciudad', 'segmento', 'importe', 'txn'], 3) }];
    exceptions.push({ id: `EX${i}`, scope: { subjects: [rng.pick(SUBJECT_IDS)], operations: subsetOf(rng, ['read', 'read-aggregate', 'export', 'publish'] as const, 2), resources: genSelectors(rng), purposes: [rng.pick(PURPOSES)] }, validity: { from, to: from + rng.int(1, 8) }, requestedBy: 'U-ANA', overrides: rng.int(0, 2) === 0 ? ['D-FINALIDAD'] : [], obligations, justification: 'j', approvedBy: 'U-OWN', approvedAt: Math.min(from, t), createdUnder: 'v1' });
  }
  const disabledRules = rng.int(0, 5) === 0 ? [rng.pick(base.policy.rules.map((r) => r.id))] : [];
  return { ...base, subjects, grants, exceptions, disabledRules };
}

const permitIds = (c: DecisionContext): Set<string> => new Set(c.policy.rules.filter((r) => r.effect === 'permit').map((r) => r.id));
const sortedReasons = (d: ReturnType<typeof decide>): string[] => d.reasons.map((r) => [r.code, r.ruleId, r.column, r.usage, r.attribute, r.exceptionId, r.grantId, r.holdId].join('|')).sort();

describe('B1 · propiedades (semilla fija)', () => {
  it('I1 y coherencia del resultado: sin permiso aplicable ni excepción que cubra, DENY; PERMIT+O según la lista', () => {
    const rng = createRng(SEED);
    let permits = 0;
    let denies = 0;
    for (let i = 0; i < N; i++) {
      const t = rng.int(0, 30);
      const ctx = genContext(rng, t);
      const req = genRequest(rng, t);
      const d = decide(req, ctx);
      expect(d.phase).toBe('decide');
      expect(d.requestId).toBe('q');
      if (d.outcome === 'DENY') {
        denies++;
        expect(d.obligations).toEqual([]);
        expect(d.reasons.length).toBeGreaterThan(0);
        continue;
      }
      permits++;
      const ids = permitIds(ctx);
      const permitApplies = d.considered.some((r) => ids.has(r.ruleId) && r.status === 'aplica');
      expect(permitApplies || d.exceptionId !== undefined, JSON.stringify(req)).toBe(true);
      const deferred = (d.units ?? []).some((u) => u.status === 'deferred');
      expect(d.outcome === 'PERMIT+O', JSON.stringify(req)).toBe(d.obligations.length > 0 || deferred);
      expect(d.reasons.some((r) => r.code === 'rule-permit' || r.code === 'exception-permit')).toBe(true);
    }
    // La generación ejercita ambos caminos.
    expect(permits).toBeGreaterThan(30);
    expect(denies).toBeGreaterThan(30);
  });

  it('determinismo y pureza: misma entrada, misma decisión; el contexto no cambia', () => {
    const rng = createRng(SEED + 1);
    for (let i = 0; i < 200; i++) {
      const t = rng.int(0, 30);
      const ctx = genContext(rng, t);
      const req = genRequest(rng, t);
      const before = JSON.stringify([ctx, req]);
      const a = decide(req, ctx);
      expect(decide(req, ctx)).toEqual(a);
      expect(JSON.stringify([ctx, req])).toBe(before);
    }
  });

  it('metamórfica: añadir una denegación aplicable nunca cambia DENY a PERMIT', () => {
    const rng = createRng(SEED + 2);
    for (let i = 0; i < N; i++) {
      const t = rng.int(0, 30);
      const ctx = genContext(rng, t);
      const req = genRequest(rng, t);
      const base = decide(req, ctx);
      if (base.outcome !== 'DENY') continue;
      const structural = rng.int(0, 1) === 0;
      const extra: Rule = { id: 'D-EXTRA', effect: 'deny', builtin: rng.pick(BUILTIN_DENIALS), structural, exceptionable: !structural, description: 'extra' };
      const withExtra = { ...ctx, policy: { ...ctx.policy, rules: [...ctx.policy.rules, extra] } };
      expect(decide(req, withExtra).outcome, JSON.stringify(req)).toBe('DENY');
    }
  });

  it('metamórfica: el orden de las reglas no altera el resultado', () => {
    const rng = createRng(SEED + 3);
    for (let i = 0; i < N; i++) {
      const t = rng.int(0, 30);
      const ctx = genContext(rng, t);
      const req = genRequest(rng, t);
      const a = decide(req, ctx);
      const shuffled = { ...ctx, policy: { ...ctx.policy, rules: rng.shuffle(ctx.policy.rules) } };
      const b = decide(req, shuffled);
      expect(b.outcome, JSON.stringify(req)).toBe(a.outcome);
      expect(sortedReasons(b)).toEqual(sortedReasons(a));
      expect(b.obligations).toEqual(a.obligations);
      expect(b.units).toEqual(a.units);
      expect(b.exceptionId).toBe(a.exceptionId);
      expect([...b.considered].sort((x, y) => (x.ruleId < y.ruleId ? -1 : 1))).toEqual([...a.considered].sort((x, y) => (x.ruleId < y.ruleId ? -1 : 1)));
    }
  });

  it('I2: una excepción o una autorización solo respaldan lo que está dentro de su alcance', () => {
    const rng = createRng(SEED + 4);
    let checked = 0;
    for (let i = 0; i < N * 2; i++) {
      const t = rng.int(0, 30);
      const ctx0 = genContext(rng, t);
      const req = genRequest(rng, t);
      // Se añade una excepción dirigida a la solicitud (a veces con alcance de columnas parcial) para ejercitar el camino de cobertura.
      const from = t - rng.int(0, 2);
      const aimed: PolicyException = { id: 'EXA', scope: { subjects: [req.subject], operations: [req.operation], resources: [{ assets: ['crm.*', 'ventas.*', 'bronze.*', 'silver.*', 'gold.*'], columns: rng.int(0, 1) === 0 ? '*' : subsetOf(rng, ['cliente', 'ciudad', 'segmento', 'txn', 'importe', 'ciudad'], 3) }], purposes: req.purpose ? [req.purpose] : ['analisis-comercial'] }, validity: { from, to: from + rng.int(1, 4) }, requestedBy: 'U-ANA', overrides: [], obligations: [], justification: 'j', approvedBy: 'U-OWN', approvedAt: from, createdUnder: 'v1' };
      const ctx = { ...ctx0, exceptions: [...ctx0.exceptions, aimed] };
      const d = decide(req, ctx);
      if (d.exceptionId !== undefined) {
        const ex = ctx.exceptions.find((e) => e.id === d.exceptionId)!;
        checked++;
        expect(ex.scope.subjects).toContain(req.subject);
        expect(ex.scope.operations).toContain(req.operation);
        expect(req.purpose !== null && ex.scope.purposes.includes(req.purpose)).toBe(true);
        expect(t >= ex.validity.from && t < ex.validity.to).toBe(true);
        expect(ex.approvedAt).toBeLessThanOrEqual(t);
        if (req.operation === 'read' || req.operation === 'read-aggregate' || req.operation === 'export') {
          for (const a of req.shape.source) expect(ex.scope.resources.some((s) => matchesAny(s.assets, a))).toBe(true);
          if (req.shape.projection !== 'all') {
            for (const c of req.shape.projection) {
              const sel = ex.scope.resources.filter((s) => matchesAny(s.assets, c.asset));
              expect(sel.some((s) => s.columns === '*' || s.columns.includes(c.column))).toBe(true);
            }
          }
        }
      }
      if (d.grantId !== undefined) {
        const g = ctx.grants.find((x) => x.id === d.grantId)!;
        expect(g.scope.subjects).toContain(req.subject);
        expect(g.scope.operations).toContain(req.operation);
        expect(grantStateAt(g, t)).toBe('active');
      }
    }
    expect(checked).toBeGreaterThan(5);
  });

  it('I4: a partir de la revocación o del vencimiento, siempre DENY con esa autorización', () => {
    const rng = createRng(SEED + 5);
    const eng = baseContext().subjects.find((s) => s.id === 'U-ENG')!;
    for (let i = 0; i < N; i++) {
      const from = rng.int(0, 10);
      const to = from + rng.int(1, 12);
      const revoked = rng.int(0, 1) === 0 ? from + rng.int(0, to - from - 1) : undefined; // r < to
      const grant: Grant = { ...G1, validity: { from, to }, approvedBy: 'U-OWN', approvedAt: 0, ...(revoked !== undefined ? { revokedAt: revoked } : {}) };
      const ctx = { ...baseContext(), grants: [grant], subjects: baseContext().subjects.map((s) => (s.id === eng.id ? { ...eng, roles: ['engineer' as const] } : s)) };
      const t = rng.int(0, 40);
      const d = decide(queryReq('q', t, 'U-ENG', 'operacion-plataforma', 'read', shapeOf(['bronze.clientes'], 'all')), ctx);
      const end = revoked !== undefined ? Math.min(revoked, to) : to;
      if (t >= end) {
        expect(d.outcome, `t=${t} [${from},${to}) r=${revoked}`).toBe('DENY');
        expect(d.reasons.map((r) => r.code)).toContain(revoked !== undefined && revoked <= t && revoked < to ? 'grant-revoked' : 'grant-expired');
        expect(d.grantId).toBeUndefined();
      } else if (t >= from) {
        expect(d.outcome, `t=${t} [${from},${to}) r=${revoked}`).toBe('PERMIT+O');
        expect(d.grantId).toBe('G1');
      } else {
        expect(d.outcome).toBe('DENY');
      }
    }
  });

  it('I12: nadie aprueba lo propio; el aprobador es el Owner del activo', () => {
    const rng = createRng(SEED + 6);
    for (let i = 0; i < N; i++) {
      const t = rng.int(0, 20);
      const approver = rng.pick(SUBJECT_IDS);
      const requestedBy = rng.int(0, 2) === 0 ? approver : rng.pick(SUBJECT_IDS);
      const from = t + rng.int(0, 3);
      const draft = { ...G1, id: 'GX', requestedBy, validity: { from, to: from + 3 }, scope: { ...G1.scope, resources: [{ assets: rng.pick([['bronze.*', 'silver.*'], ['gold.*'], ['crm.clientes']]), columns: '*' as const }] } };
      const owner = rng.int(0, 3) === 0 ? 'U-STW' : 'U-OWN'; // a veces el Owner del activo no es U-OWN
      const ctx = { ...baseContext(), assets: ASSET_LIST.map((a) => (a.id === 'bronze.ventas' ? { ...a, owner } : a)) };
      const req: ApproveRequest = { id: 'q', t, seq: 0, subject: approver, purpose: null, pep: 'p', operation: 'grant-approve', target: { kind: 'grant', draft } };
      const d = decide(req, ctx);
      if (approver === requestedBy) {
        expect(d.outcome).toBe('DENY');
        expect(d.reasons.map((r) => r.code)).toContain('sod-violation');
      } else if (d.outcome !== 'DENY') {
        // Solo permite un Owner por rol que lo es de TODOS los activos alcanzados.
        expect(approver).toBe('U-OWN');
        const reached = ASSET_LIST.filter((a) => matchesAny(draft.scope.resources.flatMap((s) => s.assets), a.id));
        expect(reached.every((a) => ctx.assets.find((x) => x.id === a.id)!.owner === approver)).toBe(true);
      } else {
        expect(d.reasons.map((r) => r.code)).toContain('unauthorized-approver');
      }
    }
  });

  it('I13: una excepción sobre una regla estructural, no exceptuable o inexistente se rechaza siempre', () => {
    const rng = createRng(SEED + 7);
    const nonExceptionable = [...POLICIES[0].rules.filter((r) => r.structural || !r.exceptionable).map((r) => r.id), 'D-NO-EXISTE'];
    for (let i = 0; i < 200; i++) {
      const t = rng.int(0, 20);
      const approver = rng.pick(['U-OWN', 'U-OWN', 'U-STW', 'U-ENG']);
      const overrides = [...subsetOf(rng, nonExceptionable, 2), ...(rng.int(0, 1) === 0 ? ['D-FINALIDAD'] : [])];
      const draft = { ...EX01, validity: { from: t, to: t + 5 }, requestedBy: 'U-ANA', overrides };
      const d = decide({ id: 'q', t, seq: 0, subject: approver, purpose: null, pep: 'p', operation: 'grant-approve', target: { kind: 'exception', draft } }, baseContext(rng.pick(POLICIES)));
      expect(d.outcome).toBe('DENY');
      expect(d.reasons[0].code).toBe('exception-rejected');
    }
  });

  it('nunca lanza ante solicitudes corrompidas: o se decide o es invalid-request', () => {
    const rng = createRng(SEED + 8);
    const junk: unknown[] = [undefined, null, -1, 'x', [], {}, 1.5, NaN, true];
    for (let i = 0; i < N; i++) {
      const t = rng.int(0, 30);
      const ctx = genContext(rng, t);
      const req = { ...genRequest(rng, t) } as unknown as Record<string, unknown>;
      const keys = Object.keys(req);
      const k = rng.pick(keys);
      if (rng.int(0, 1) === 0) delete req[k];
      else req[k] = rng.pick(junk);
      let d: ReturnType<typeof decide> | undefined;
      expect(() => (d = decide(req as unknown as Request, ctx))).not.toThrow();
      expect(d!.phase).toBe('decide');
      if (d!.reasons.some((r) => r.code === 'invalid-request')) {
        expect(d!.outcome).toBe('DENY');
        expect(d!.reasons).toEqual([{ code: 'invalid-request' }]);
      }
    }
  });

  it('I5: la política no cambia con excepciones y la huella solo depende de la política', () => {
    const rng = createRng(SEED + 9);
    for (let i = 0; i < 100; i++) {
      const t = rng.int(0, 30);
      const ctx = genContext(rng, t);
      const bare = { ...ctx, exceptions: [], grants: [] };
      const req = genRequest(rng, t);
      expect(decide(req, ctx).policyHash).toBe(decide(req, bare).policyHash);
    }
  });
});


