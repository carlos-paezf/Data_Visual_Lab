/**
 * B1 · Pruebas unitarias por módulo del PDP (`domain/policy/`).
 */
import { describe, expect, it } from 'vitest';
import {
  ASSET_LIST,
  CONTACT_COLUMNS,
  EX01,
  G1,
  POLICY_V1,
  POLICY_V2,
  type DecisionContext,
  type Grant,
  type Obligation,
  type PolicyException,
  type PolicySet,
  type Request,
  type Rule,
  type Subject,
} from '../src/simulations/data-governance/domain';
import { canonicalStringify } from '../src/simulations/data-governance/domain/util/canonical';
import { fingerprintOf } from '../src/simulations/data-governance/domain/util/hash';
import {
  LEVEL,
  buildProfile,
  canonicalObligations,
  checkGrants,
  clearColumnsFor,
  combine,
  contextDigestOf,
  decide,
  effectiveView,
  evalCondition,
  fitException,
  fitScope,
  fitTarget,
  grantStateAt,
  cancels,
  orderReasons,
  planDeletion,
  policyHashOf,
  projectionOf,
  purposeViolations,
  resolveHooks,
  unitKey,
  validateObligation,
  validatePolicy,
  validateRequest,
  windowState,
  type EngineHooks,
} from '../src/simulations/data-governance/domain/policy';
import { baseContext, cols, cref, queryReq, shapeOf } from './dg-b1-fold';

const SC = 'silver.clientes';
const SV = 'silver.ventas';
const ctx = (over: Partial<DecisionContext> = {}): DecisionContext => ({ ...baseContext(), ...over });
const subj = (id: string, c: DecisionContext = baseContext()): Subject => c.subjects.find((s) => s.id === id)!;

const grant = (over: Partial<Grant> = {}): Grant => ({ ...G1, approvedBy: 'U-OWN', approvedAt: 2, ...over });
const exception = (over: Partial<PolicyException> = {}): PolicyException => ({ ...EX01, approvedBy: 'U-OWN', approvedAt: 10, createdUnder: 'v1', ...over });
const ANALYST_READ = (id = 'r', t = 12, columns: string[] = ['cliente', 'ciudad', 'segmento']) => queryReq(id, t, 'U-ANA', 'analisis-comercial', 'read', shapeOf([SC], cols(SC, ...columns)));

describe('combine · fórmula única permit ⇔ ¬S ∧ ¬D ∧ (P ∨ E)', () => {
  const off = resolveHooks();
  it('tabla de verdad completa de S, D, P y E', () => {
    for (const S of [false, true]) {
      for (const D of [false, true]) {
        for (const P of [false, true]) {
          for (const E of [false, true]) {
            const r = combine(
              [
                { ruleId: 's', effect: 'deny', structural: true, status: S ? 'aplica' : 'no-aplica' },
                { ruleId: 'd', effect: 'deny', structural: false, status: D ? 'aplica' : 'no-aplica' },
                { ruleId: 'p', effect: 'permit', structural: false, status: P ? 'aplica' : 'no-aplica' },
              ],
              E,
              off,
            );
            expect(r.permit, `S${+S} D${+D} P${+P} E${+E}`).toBe(!S && !D && (P || E));
          }
        }
      }
    }
  });
  it('un permiso indeterminado NO aplica; una denegación indeterminada SÍ', () => {
    expect(combine([{ ruleId: 'p', effect: 'permit', structural: false, status: 'indeterminada' }], false, off).permit).toBe(false);
    expect(combine([{ ruleId: 'p', effect: 'permit', structural: false, status: 'aplica' }, { ruleId: 'd', effect: 'deny', structural: false, status: 'indeterminada' }], false, off).permit).toBe(false);
    expect(combine([{ ruleId: 'p', effect: 'permit', structural: false, status: 'aplica' }, { ruleId: 's', effect: 'deny', structural: true, status: 'indeterminada' }], false, off).S).toBe(true);
  });
  it('una excepción cancela solo denegaciones no estructurales; una regla `defer` no entra en la fórmula', () => {
    const p = { ruleId: 'p', effect: 'permit', structural: false, status: 'aplica' } as const;
    expect(combine([p, { ruleId: 'd', effect: 'deny', structural: false, status: 'aplica', cancelled: true }], false, off).permit).toBe(true);
    expect(combine([p, { ruleId: 's', effect: 'deny', structural: true, status: 'aplica', cancelled: true }], false, off).permit).toBe(false);
    expect(combine([p, { ruleId: 'h', effect: 'defer', structural: true, status: 'aplica' }], false, off).permit).toBe(true);
  });
  it('ganchos: cada mutante cambia el resultado donde debe', () => {
    const deny = { ruleId: 's', effect: 'deny', structural: true, status: 'aplica' } as const;
    const permit = { ruleId: 'p', effect: 'permit', structural: false, status: 'aplica' } as const;
    expect(combine([permit, deny], false, resolveHooks({ combine: 'permit-overrides' })).permit).toBe(true);
    expect(combine([], false, resolveHooks({ disableDefaultDeny: true })).permit).toBe(true);
    expect(combine([{ ...permit, status: 'indeterminada' }], false, resolveHooks({ indeterminateAsPermit: true })).permit).toBe(true);
    expect(combine([{ ...deny, status: 'indeterminada' }], false, resolveHooks({ indeterminateAsPermit: true })).S).toBe(false);
  });
});

describe('hooks · por defecto todos apagados', () => {
  it('resolveHooks()', () => {
    expect(resolveHooks()).toEqual({ permitOverrides: false, disableDefaultDeny: false, ignoreRevocation: false, indeterminateAsPermit: false });
    expect(resolveHooks({ combine: 'permit-overrides', ignoreRevocation: true })).toMatchObject({ permitOverrides: true, ignoreRevocation: true, disableDefaultDeny: false });
  });
});

describe('condition · lógica de tres valores', () => {
  const env = (s: Subject, over = {}) => ({ subject: s, grants: () => ({ failure: { code: 'missing-grant' as const } }), sourceQuality: undefined, ownsAll: false, ...over });
  const area = { kind: 'attr-eq', attr: 'area', value: 'comercial' } as const;
  it('atributo ausente → unknown; valor distinto o `false` → false; igual → true', () => {
    expect(evalCondition(area, env(subj('U-ANX'))).value).toBe('unknown');
    expect(evalCondition(area, env(subj('U-ANX'))).missing).toBe('area');
    expect(evalCondition(area, env(subj('U-ANA'))).value).toBe('true');
    expect(evalCondition({ kind: 'attr-eq', attr: 'formacion_privacidad', value: true }, env(subj('U-MKT'))).value).toBe('false');
    expect(evalCondition({ kind: 'attr-eq', attr: 'area', value: 'x' }, env(subj('U-ANA'))).failure?.code).toBe('condition-false');
  });
  it('conjunción de Kleene: false gana a unknown; unknown gana a true; sin condición es verdadera', () => {
    const falsy = { kind: 'attr-eq', attr: 'vinculo', value: 'otro' } as const;
    expect(evalCondition({ kind: 'all', of: [area, falsy] }, env(subj('U-ANX'))).value).toBe('unknown');
    expect(evalCondition({ kind: 'all', of: [area, falsy] }, env(subj('U-ANA'))).value).toBe('false');
    expect(evalCondition({ kind: 'all', of: [falsy, area] }, env({ ...subj('U-ANX'), attributes: { vinculo: 'planta' } })).value).toBe('false');
    expect(evalCondition({ kind: 'all', of: [] }, env(subj('U-ANA'))).value).toBe('true');
    expect(evalCondition(undefined, env(subj('U-ANA'))).value).toBe('true');
  });
  it('grant-active, source-quality e is-asset-owner', () => {
    const g = grant();
    expect(evalCondition({ kind: 'grant-active' }, env(subj('U-ENG'), { grants: () => ({ active: g }) }))).toMatchObject({ value: 'true', grantId: 'G1' });
    expect(evalCondition({ kind: 'grant-active' }, env(subj('U-ENG'))).failure).toEqual({ code: 'missing-grant' });
    expect(evalCondition({ kind: 'source-quality', value: 'aprobada' }, env(subj('U-ENG'), { sourceQuality: 'aprobada' })).value).toBe('true');
    expect(evalCondition({ kind: 'source-quality', value: 'aprobada' }, env(subj('U-ENG'), { sourceQuality: 'rechazada' })).value).toBe('false');
    expect(evalCondition({ kind: 'is-asset-owner' }, env(subj('U-OWN'), { ownsAll: true })).value).toBe('true');
    expect(evalCondition({ kind: 'is-asset-owner' }, env(subj('U-STW'))).value).toBe('false');
  });
});

describe('grantStatus · estado de una autorización (§5.5)', () => {
  it('revocada > vencida > aún no vigente > activa, con intervalo [from, to)', () => {
    const g = grant(); // [2, 9)
    expect(grantStateAt(g, 1)).toBe('not-yet-valid');
    expect(grantStateAt(g, 2)).toBe('active');
    expect(grantStateAt(g, 8)).toBe('active');
    expect(grantStateAt(g, 9)).toBe('expired');
    expect(grantStateAt(g, 100)).toBe('expired');
  });
  it('revocada si r ≤ t ∧ r < hasta; una revocación posterior al vencimiento no cuenta', () => {
    expect(grantStateAt(grant({ revokedAt: 5 }), 4)).toBe('active');
    expect(grantStateAt(grant({ revokedAt: 5 }), 5)).toBe('revoked');
    expect(grantStateAt(grant({ revokedAt: 5 }), 50)).toBe('revoked');
    expect(grantStateAt(grant({ revokedAt: 12 }), 9)).toBe('expired');
    expect(grantStateAt(grant({ revokedAt: 12 }), 12)).toBe('expired');
    expect(grantStateAt(grant({ revokedAt: 5 }), 5, true)).toBe('active');
  });
  it('windowState es el mismo intervalo semiabierto', () => {
    expect([windowState({ from: 2, to: 9 }, 2), windowState({ from: 2, to: 9 }, 9), windowState({ from: 2, to: 9 }, 1)]).toEqual(['active', 'expired', 'not-yet-valid']);
  });
  const read = (t: number) => buildProfile(queryReq('x', t, 'U-ENG', 'operacion-plataforma', 'read', shapeOf(['bronze.clientes'], 'all')), subj('U-ENG'), ctx());
  it('checkGrants: razón concreta por estado; sin autorización, `missing-grant`', () => {
    expect(checkGrants([], read(3)).failure).toEqual({ code: 'missing-grant' });
    expect(checkGrants([grant()], read(3)).active?.id).toBe('G1');
    expect(checkGrants([grant()], read(9)).failure).toEqual({ code: 'grant-expired', grantId: 'G1' });
    expect(checkGrants([grant({ revokedAt: 5 })], read(5)).failure).toEqual({ code: 'grant-revoked', grantId: 'G1' });
    expect(checkGrants([grant({ revokedAt: 5 })], read(5), true).active?.id).toBe('G1');
    expect(checkGrants([grant({ approvedAt: 0 })], read(1)).failure).toEqual({ code: 'grant-not-yet-valid', grantId: 'G1' });
    // Una autorización existe solo desde su aprobación: antes, es como si no existiera.
    expect(checkGrants([grant()], read(1)).failure).toEqual({ code: 'missing-grant' });
  });
  it('checkGrants: ignora autorizaciones ajenas, de otra operación, otra finalidad o aprobadas en el futuro', () => {
    const t = 3;
    const others = [
      grant({ id: 'A', scope: { ...G1.scope, subjects: ['U-SCI'] } }),
      grant({ id: 'B', scope: { ...G1.scope, operations: ['export'] } }),
      grant({ id: 'C', scope: { ...G1.scope, purposes: ['marketing-directo'] } }),
      grant({ id: 'D', approvedAt: 4 }),
      grant({ id: 'E', scope: { ...G1.scope, resources: [{ assets: ['gold.*'], columns: '*' }] } }),
    ];
    expect(checkGrants(others, read(t)).failure).toEqual({ code: 'missing-grant' });
  });
});

describe('exceptionScope · una excepción es un permiso con alcance (S-01)', () => {
  const p = (t: number, columns = ['cliente', 'ciudad', 'segmento']) => buildProfile(ANALYST_READ('x', t, columns), subj('U-ANA'), ctx());
  it('cubre en [from, to); vencida añade `expired`; fuera de columnas añade `outOfScope`', () => {
    const ex = exception(); // [10, 15)
    expect(fitException(ex, p(12))).toMatchObject({ covers: true, expired: false, outOfScope: false });
    expect(fitException(ex, p(10))!.covers).toBe(true);
    expect(fitException(ex, p(15))).toMatchObject({ covers: false, expired: true });
    expect(fitException({ ...ex, approvedAt: 5 }, p(9))).toMatchObject({ covers: false, expired: false });
    expect(fitException(ex, p(12, ['cliente', 'correo']))).toMatchObject({ covers: false, outOfScope: true });
  });
  it('no cubre si falla sujeto, operación, finalidad o recursos; no existe antes de su aprobación', () => {
    const ex = exception();
    expect(fitException({ ...ex, scope: { ...ex.scope, subjects: ['U-SCI'] } }, p(12))!.covers).toBe(false);
    expect(fitException({ ...ex, scope: { ...ex.scope, operations: ['export'] } }, p(12))!.covers).toBe(false);
    expect(fitException({ ...ex, scope: { ...ex.scope, purposes: ['marketing-directo'] } }, p(12))!.covers).toBe(false);
    expect(fitException({ ...ex, scope: { ...ex.scope, resources: [{ assets: [SV], columns: '*' }] } }, p(12))!.covers).toBe(false);
    expect(fitException({ ...ex, approvedAt: 13 }, p(12))).toBeUndefined();
  });
  it('`cancels`: solo denegaciones exceptuables no estructurales nombradas en overrides', () => {
    const finalidad = POLICY_V1.rules.find((r) => r.id === 'D-FINALIDAD')!;
    const gold = POLICY_V1.rules.find((r) => r.id === 'D-GOLD-RESTRINGIDO')!;
    expect(cancels(exception({ overrides: ['D-FINALIDAD'] }), finalidad)).toBe(true);
    expect(cancels(exception({ overrides: [] }), finalidad)).toBe(false);
    expect(cancels(exception({ overrides: ['D-GOLD-RESTRINGIDO'] }), gold)).toBe(false);
    expect(cancels(exception({ overrides: ['P-CUS'] }), POLICY_V1.rules.find((r) => r.id === 'P-CUS')!)).toBe(false);
  });
  it('fitScope y fitTarget exigen cubrir cada origen', () => {
    const two = buildProfile(queryReq('x', 1, 'U-ANA', 'analisis-comercial', 'read-aggregate', shapeOf([SV, SC], [])), subj('U-ANA'), ctx());
    const target = POLICY_V1.rules.find((r) => r.id === 'P-ANA-AGG-SILVER')!;
    expect(target.effect === 'permit' && fitTarget(target.target, two).columns).toBe(true);
    const only = POLICY_V1.rules.find((r) => r.id === 'P-ANA-VENTAS')!;
    expect(only.effect === 'permit' && fitTarget(only.target, two).base).toBe(false);
    expect(fitScope(EX01.scope, p(12)).columns).toBe(true);
  });
});

describe('exposure · vista efectiva y D-FINALIDAD (S-10)', () => {
  const o = (...xs: Obligation[]): Obligation[] => xs;
  it('projectionOf intersecta; sin project-only es null', () => {
    expect(projectionOf([])).toBeNull();
    expect([...projectionOf(o({ kind: 'project-only', columns: ['a', 'b'] }, { kind: 'project-only', columns: ['b', 'c'] }))!]).toEqual(['b']);
  });
  it('una columna no está expuesta si la elimina la proyección, tiene mask(total) o pseudonymize(con-clave)', () => {
    const refs = cols(SC, 'cliente', 'nombre', 'documento', 'correo', 'ciudad');
    const v = effectiveView(refs, o({ kind: 'project-only', columns: ['cliente', 'nombre', 'documento', 'correo'] }, { kind: 'mask', column: 'nombre', method: 'total' }, { kind: 'mask', column: 'documento', method: 'ultimos-4' }, { kind: 'pseudonymize', column: 'cliente', mode: 'con-clave' }));
    expect(v.droppedByProjection.map((r) => r.column)).toEqual(['ciudad']);
    expect(v.neutralized.map((r) => r.column)).toEqual(['cliente', 'nombre']);
    expect(v.exposed.map((r) => r.column)).toEqual(['documento', 'correo']);
    expect(effectiveView(cols(SC, 'cliente'), o({ kind: 'pseudonymize', column: 'cliente', mode: 'sin-clave' })).exposed).toHaveLength(1);
  });
  it('purposeViolations: ≥ confidencial sin la finalidad; usa la clasificación vigente', () => {
    expect(purposeViolations(cols(SC, 'correo', 'ciudad', 'documento'), ASSET_LIST, 'analisis-comercial').map((r) => r.column)).toEqual(['correo', 'documento']);
    expect(purposeViolations(cols(SC, 'correo'), ASSET_LIST, 'marketing-directo')).toEqual([]);
    expect(purposeViolations(cols(SC, 'correo'), ASSET_LIST, null)).toHaveLength(1);
    const reclassified = ASSET_LIST.map((a) => (a.id === SC ? { ...a, columns: a.columns.map((c) => (c.id === 'correo' ? { ...c, classification: 'interno' as const } : c)) } : a));
    expect(purposeViolations(cols(SC, 'correo'), reclassified, 'analisis-comercial')).toEqual([]);
  });
});

describe('reasons y obligaciones · orden canónico', () => {
  it('niveles: estructural > denegación > autorización > permiso > defecto > notas; sin duplicados', () => {
    const out = orderReasons([
      { level: LEVEL.default, reason: { code: 'default-deny' } },
      { level: LEVEL.note, reason: { code: 'out-of-scope' } },
      { level: LEVEL.permit, reason: { code: 'rule-permit', ruleId: 'P' } },
      { level: LEVEL.denial, reason: { code: 'rule-deny', ruleId: 'D' } },
      { level: LEVEL.authorization, reason: { code: 'exception-permit', exceptionId: 'E' } },
      { level: LEVEL.structural, reason: { code: 'structural-deny', ruleId: 'S' } },
      { level: LEVEL.structural, reason: { code: 'structural-deny', ruleId: 'S' } },
    ]);
    expect(out.map((r) => r.code)).toEqual(['structural-deny', 'rule-deny', 'exception-permit', 'rule-permit', 'default-deny', 'out-of-scope']);
  });
  it('obligaciones: tipo (OBLIGATION_KINDS), columna, regla; elimina idénticas', () => {
    const out = canonicalObligations([
      { obligation: { kind: 'watermark' }, ruleId: 'b' },
      { obligation: { kind: 'mask', column: 'nombre', method: 'total' }, ruleId: 'a' },
      { obligation: { kind: 'mask', column: 'correo', method: 'total' }, ruleId: 'a' },
      { obligation: { kind: 'project-only', columns: ['x'] }, ruleId: 'a' },
      { obligation: { kind: 'watermark' }, ruleId: 'a' },
      { obligation: { kind: 'suppress-small-groups', k: 3 }, ruleId: 'a' },
      { obligation: { kind: 'suppress-small-groups', k: 3 }, ruleId: 'z' },
    ]);
    expect(out.map((x) => x.kind)).toEqual(['project-only', 'mask', 'mask', 'suppress-small-groups', 'watermark']);
    expect(out.filter((x) => x.kind === 'mask').map((x) => (x as { column: string }).column)).toEqual(['correo', 'nombre']);
  });
});

describe('validate · política y solicitud', () => {
  it('las políticas canónicas son válidas', () => {
    expect(validatePolicy(POLICY_V1)).toEqual({ ok: true });
    expect(validatePolicy(POLICY_V2)).toEqual({ ok: true });
  });
  const withRules = (rules: Rule[]): PolicySet => ({ ...POLICY_V1, rules });
  const rule = (id: string): Rule => POLICY_V1.rules.find((r) => r.id === id)!;
  const reason = (p: PolicySet): string => {
    const v = validatePolicy(p);
    return v.ok ? '' : v.reason;
  };
  it('rechaza ids duplicados', () => {
    expect(reason(withRules([rule('P-CUS'), rule('P-CUS')]))).toMatch(/duplicado/);
  });
  it('rechaza atributos desconocidos', () => {
    const p = rule('P-ANA-AGG');
    if (p.effect !== 'permit') throw new Error();
    expect(reason(withRules([{ ...p, condition: { kind: 'attr-eq', attr: 'edad' as never, value: 1 } }]))).toMatch(/atributo desconocido/);
    expect(reason(withRules([{ ...p, condition: { kind: 'all', of: [{ kind: 'attr-eq', attr: 'edad' as never, value: 1 }] } }]))).toMatch(/atributo desconocido/);
  });
  it('rechaza obligaciones desconocidas o mal formadas', () => {
    const p = rule('P-CUS');
    if (p.effect !== 'permit') throw new Error();
    expect(reason(withRules([{ ...p, obligations: [{ kind: 'borrar' } as never] }]))).toMatch(/obligación desconocida/);
    expect(reason(withRules([{ ...p, obligations: [{ kind: 'mask', column: 'x', method: 'zzz' } as never] }]))).toMatch(/mask/);
    expect(reason(withRules([{ ...p, obligations: [{ kind: 'suppress-small-groups', k: 0 }] }]))).toMatch(/suppress/);
    expect(validateObligation({ kind: 'watermark' })).toEqual({ ok: true });
  });
  it('rechaza una regla estructural exceptuable', () => {
    const d = rule('D-GOLD-RESTRINGIDO');
    expect(reason(withRules([{ ...d, exceptionable: true }]))).toMatch(/estructural/);
  });
  it('rechaza un patrón de activo que no encaja con ningún activo', () => {
    const p = rule('P-CUS');
    if (p.effect !== 'permit') throw new Error();
    expect(reason(withRules([{ ...p, target: { ...p.target, resources: [{ assets: ['plata.*'], columns: '*' }] } }]))).toMatch(/ningún activo/);
    expect(reason(withRules([{ ...p, target: { ...p.target, publishTo: ['oro.*'] } }]))).toMatch(/ningún activo/);
  });
  it('rechaza vocabulario desconocido y nunca lanza ante basura', () => {
    const p = rule('P-CUS');
    if (p.effect !== 'permit') throw new Error();
    expect(reason(withRules([{ ...p, target: { ...p.target, roles: ['jefe' as never] } }]))).toMatch(/rol/);
    expect(validatePolicy(null as never).ok).toBe(false);
    expect(validatePolicy({ rules: [null] } as never).ok).toBe(false);
    expect(validatePolicy({ version: 'v1', validFrom: 0, rules: [{ id: 'x' }] } as never).ok).toBe(false);
  });
  it('validateRequest: casos mal formados', () => {
    const c = ctx();
    const ok = ANALYST_READ();
    expect(validateRequest(ok, c).ok).toBe(true);
    const bad: unknown[] = [
      null,
      42,
      { ...ok, id: '' },
      { ...ok, t: 1.5 },
      { ...ok, subject: 'U-NADIE' },
      { ...ok, purpose: 'vender' },
      { ...ok, operation: 'hackear' },
      { ...ok, shape: undefined },
      { ...ok, shape: shapeOf(['nada.nada'], 'all') },
      { ...ok, shape: shapeOf([SC], [cref(SC, 'inexistente')]) },
      { ...ok, shape: shapeOf([SC], [cref(SV, 'importe')]) },
      queryReq('e', 1, 'U-ANA', 'analisis-comercial', 'export', shapeOf([SC], 'all'), 'no-existe'),
      { id: 'p', t: 1, seq: 0, subject: 'U-ENG', purpose: null, pep: 'p', operation: 'publish', from: SC, columns: [], to: 'gold.segmentos_modelo' },
      { id: 'd', t: 1, seq: 0, subject: 'U-STW', purpose: null, pep: 'p', operation: 'delete', dataSubject: 'C05', assets: ['gold.*'] },
      { id: 'c', t: 1, seq: 0, subject: 'U-ANA', purpose: null, pep: 'p', operation: 'catalog-view', asset: 'x' },
    ];
    for (const b of bad) {
      expect(validateRequest(b as Request, c).ok, JSON.stringify(b)).toBe(false);
      const d = decide(b as Request, c);
      expect(d.outcome).toBe('DENY');
      expect(d.reasons).toEqual([{ code: 'invalid-request' }]);
      expect(d.phase).toBe('decide');
    }
  });
  it('aprobación retroactiva (from < t) o con vigencia vacía es invalid-request', () => {
    const mk = (from: number, to: number, t = 2): Request => ({ id: 'a', t, seq: 0, subject: 'U-OWN', purpose: null, pep: 'p', operation: 'grant-approve', target: { kind: 'grant', draft: { ...G1, validity: { from, to } } } });
    expect(decide(mk(1, 9), ctx()).reasons[0].code).toBe('invalid-request');
    expect(decide(mk(2, 2), ctx()).reasons[0].code).toBe('invalid-request');
    expect(decide(mk(2, 9), ctx()).outcome).toBe('PERMIT');
    expect(decide(mk(5, 9), ctx()).outcome).toBe('PERMIT');
  });
});

describe('deletion · supresión por unidades (A.13)', () => {
  const holds = ctx().holds;
  const all = ['crm.*', 'ventas.*', 'bronze.*', 'silver.*'];
  const plan = (t: number, honor = true, hs = holds) => planDeletion(all, 'C05', t, { assets: ASSET_LIST, holds: hs }, honor);
  it('orden del catálogo: contacto y resto por clientes; fila por ventas', () => {
    expect(plan(10).units.map(unitKey)).toEqual([
      'crm.clientes:C05:contacto',
      'crm.clientes:C05:resto',
      'ventas.transacciones:C05:fila',
      'bronze.clientes:C05:contacto',
      'bronze.clientes:C05:resto',
      'bronze.ventas:C05:fila',
      'silver.clientes:C05:contacto',
      'silver.clientes:C05:resto',
      'silver.ventas:C05:fila',
    ]);
    expect(plan(10).deferred).toHaveLength(0);
  });
  it('con H-01 vigente se difieren las filas de ventas y los `resto` del titular; `contacto` se ejecuta', () => {
    const p = plan(20);
    expect(p.executed.map(unitKey)).toEqual(['crm.clientes:C05:contacto', 'bronze.clientes:C05:contacto', 'silver.clientes:C05:contacto']);
    expect(p.deferred).toHaveLength(6);
    expect(p.deferred.every((u) => u.holdId === 'H-01')).toBe(true);
    expect(p.holdId).toBe('H-01');
  });
  it('columnas de las unidades: contacto = CONTACT_COLUMNS, resto = las demás, fila = row', () => {
    const p = plan(20);
    const byKey = (k: string) => p.units.find((u) => unitKey(u) === k)!;
    expect(byKey('crm.clientes:C05:contacto').columns).toEqual([...CONTACT_COLUMNS]);
    expect(byKey('crm.clientes:C05:resto').columns).toEqual(['cliente', 'ciudad', 'rango_edad', 'segmento', 'consentimiento_marketing']);
    expect(byKey('ventas.transacciones:C05:fila').columns).toBe('row');
  });
  it('la conservación aún no vigente, levantada o de otro titular no difiere nada; D-HOLD desactivada tampoco', () => {
    expect(plan(17).deferred).toHaveLength(0);
    expect(plan(30, true, holds.map((h) => ({ ...h, liftedAt: 30 }))).deferred).toHaveLength(0);
    expect(planDeletion(all, 'C01', 20, { assets: ASSET_LIST, holds }, true).deferred).toHaveLength(0);
    expect(plan(20, false).deferred).toHaveLength(0);
  });
  it('decide: sin unidades ejecutables (solo ventas retenidas) se deniega con legal-hold', () => {
    const req: Request = { id: 'd', t: 20, seq: 0, subject: 'U-STW', purpose: 'atencion-titular', pep: 'p', operation: 'delete', dataSubject: 'C05', assets: ['ventas.*'] };
    const d = decide(req, ctx());
    expect(d.outcome).toBe('DENY');
    expect(d.reasons[0]).toMatchObject({ code: 'legal-hold', holdId: 'H-01' });
    expect(d.units!.every((u) => u.status === 'deferred')).toBe(true);
  });
  it('decide: sin conservación la supresión es PERMIT y no hay unidades diferidas', () => {
    const req: Request = { id: 'd', t: 10, seq: 0, subject: 'U-STW', purpose: 'atencion-titular', pep: 'p', operation: 'delete', dataSubject: 'C05', assets: all };
    const d = decide(req, ctx());
    expect(d.outcome).toBe('PERMIT');
    expect(d.units).toHaveLength(9);
  });
});

describe('clearColumnsFor · columnas en claro (redact-metadata)', () => {
  it('permisos de lectura: sin máscara ni seudónimo ni proyectadas fuera', () => {
    expect(clearColumnsFor('U-ANA', SC, ctx())).toEqual([]);
    expect(clearColumnsFor('U-SCI', SC, ctx())).toEqual(['ciudad', 'rango_edad', 'segmento']);
    expect(clearColumnsFor('U-CUS', SC, ctx())).toEqual(['cliente', 'ciudad', 'rango_edad', 'segmento', 'consentimiento_marketing']);
    expect(clearColumnsFor('U-MKT', SC, ctx())).toEqual(['cliente', 'correo']);
    expect(clearColumnsFor('U-AUD', SC, ctx())).toEqual(['cliente', 'nombre', 'ciudad', 'rango_edad', 'segmento', 'consentimiento_marketing']);
  });
  it('sujeto o activo desconocidos: ninguna', () => {
    expect(clearColumnsFor('U-NADIE', SC, ctx())).toEqual([]);
    expect(clearColumnsFor('U-SCI', 'nada', ctx())).toEqual([]);
  });
  it('una excepción vigente en t suma columnas en claro; sin t no cuenta', () => {
    const c = ctx({ exceptions: [exception({ obligations: [] })] });
    expect(clearColumnsFor('U-ANA', SC, c, 12)).toEqual(['cliente', 'ciudad', 'segmento']);
    expect(clearColumnsFor('U-ANA', SC, c, 15)).toEqual([]);
    expect(clearColumnsFor('U-ANA', SC, c)).toEqual([]);
    const seudo = ctx({ exceptions: [exception()] }); // con pseudonymize(cliente)
    expect(clearColumnsFor('U-ANA', SC, seudo, 12)).toEqual(['ciudad', 'segmento']);
  });
  it('un permiso con autorización cuenta solo con una autorización activa y `t`', () => {
    const g = grant();
    const c = ctx({ grants: [g] });
    expect(clearColumnsFor('U-ENG', 'bronze.clientes', c, 3)).toEqual(['cliente', 'ciudad', 'rango_edad', 'segmento', 'consentimiento_marketing']);
    expect(clearColumnsFor('U-ENG', 'bronze.clientes', c, 9)).toEqual([]);
    expect(clearColumnsFor('U-ENG', 'bronze.clientes', c)).toEqual([]);
  });
});

describe('digest · policyHash y contextDigest', () => {
  it('policyHash = fingerprintOf(canonicalStringify(policy))', () => {
    expect(policyHashOf(POLICY_V1)).toBe(fingerprintOf(canonicalStringify(POLICY_V1)));
    expect(policyHashOf(POLICY_V1)).not.toBe(policyHashOf(POLICY_V2));
    const d = decide(ANALYST_READ(), ctx());
    expect(d.policyHash).toBe(fingerprintOf(canonicalStringify(POLICY_V1)));
    expect(d.policyVersion).toBe('v1');
  });
  it('contextDigest cambia con lo que la decisión lee y no con lo que no lee', () => {
    const req = ANALYST_READ();
    const base = contextDigestOf(req, ctx(), [SC]);
    expect(contextDigestOf(req, ctx(), [SC])).toBe(base);
    expect(contextDigestOf(req, ctx({ exceptions: [exception()] }), [SC])).not.toBe(base);
    expect(contextDigestOf(req, ctx({ disabledRules: ['D-USO-INDIRECTO'] }), [SC])).not.toBe(base);
    expect(contextDigestOf(req, ctx({ subjects: baseContext().subjects.map((s) => (s.id === 'U-ANA' ? { ...s, roles: [...s.roles, 'custodian' as const] } : s)) }), [SC])).not.toBe(base);
    const reclass = ASSET_LIST.map((a) => (a.id === SC ? { ...a, columns: a.columns.map((c) => (c.id === 'correo' ? { ...c, classification: 'interno' as const } : c)) } : a));
    expect(contextDigestOf(req, ctx({ assets: reclass }), [SC])).not.toBe(base);
    // Lo que lee el PEP (historial, cuarentena) y lo ajeno al sujeto no cambia la huella de esta fase.
    expect(contextDigestOf(req, ctx({ history: [], quarantined: ['C01'] }), [SC])).toBe(base);
    expect(contextDigestOf(req, ctx({ exceptions: [exception({ scope: { ...EX01.scope, subjects: ['U-SCI'] } })] }), [SC])).toBe(base);
  });
  it('la conservación solo se lee en una supresión; la decisión de origen, con derivedFrom', () => {
    const del: Request = { id: 'd', t: 20, seq: 0, subject: 'U-STW', purpose: 'atencion-titular', pep: 'p', operation: 'delete', dataSubject: 'C05', assets: ['crm.*'] };
    expect(contextDigestOf(del, ctx({ holds: [] }), [])).not.toBe(contextDigestOf(del, ctx(), []));
    const read = ANALYST_READ();
    expect(contextDigestOf(read, ctx({ holds: [] }), [SC])).toBe(contextDigestOf(read, ctx(), [SC]));
    const exp = queryReq('e', 1, 'U-ANA', 'analisis-comercial', 'export', shapeOf(['gold.ventas_ciudad'], 'all'), 'o');
    const o1 = decide(queryReq('o', 1, 'U-ANA', 'analisis-comercial', 'read-aggregate', shapeOf(['gold.ventas_ciudad'], 'all')), ctx());
    const o2 = { ...o1, obligations: [] };
    expect(contextDigestOf(exp, ctx({ decisions: { o: o1 } }), [])).not.toBe(contextDigestOf(exp, ctx({ decisions: { o: o2 } }), []));
  });
});

describe('decide · comportamiento del motor', () => {
  const run = (req: Request, c: DecisionContext = ctx(), h?: EngineHooks) => decide(req, c, h);

  it('es pura: no muta el contexto ni la solicitud y es repetible', () => {
    const c = ctx({ exceptions: [exception()] });
    const req = ANALYST_READ();
    const before = JSON.stringify([c, req]);
    const a = run(req, c);
    const b = run(req, c);
    expect(JSON.stringify([c, req])).toBe(before);
    expect(b).toEqual(a);
  });

  it('columna explícita que la proyección elimina: DENY obligation-unfulfillable', () => {
    const d = run(queryReq('x', 1, 'U-ANA', 'analisis-comercial', 'read', shapeOf([SV], cols(SV, 'txn', 'cliente'))));
    expect(d.outcome).toBe('DENY');
    expect(d.reasons.map((r) => r.code)).toContain('obligation-unfulfillable'); // el permiso aplica pero la proyección elimina `cliente`
    expect(d.reasons.find((r) => r.code === 'obligation-unfulfillable')!.column).toBe('cliente');
  });

  it('columnas explícitas fuera del alcance de un permiso: no aplica y la razón incluye out-of-scope', () => {
    // P-MKT solo alcanza (cliente, correo): pedir ciudad lo deja sin permiso que cubra.
    const d = run(queryReq('x', 1, 'U-MKT', 'marketing-directo', 'read', shapeOf([SC], cols(SC, 'cliente', 'correo', 'ciudad'))));
    expect(d.outcome).toBe('DENY');
    expect(d.reasons.map((r) => r.code)).toEqual(['default-deny', 'out-of-scope']);
    expect(d.reasons[1].ruleId).toBe('P-MKT');
    expect(d.considered.find((r) => r.ruleId === 'P-MKT')!.status).toBe('no-aplica');
    expect(run(queryReq('x', 1, 'U-MKT', 'marketing-directo', 'read', shapeOf([SC], cols(SC, 'cliente', 'correo')))).outcome).toBe('PERMIT+O');
  });

  it('incidente 4: con correo reclasificado, una excepción que lo cubra permite la lectura', () => {
    const reclass = baseContext().assets.map((a) => (a.id === SC ? { ...a, columns: a.columns.map((c) => (c.id === 'correo' ? { ...c, classification: 'interno' as const } : c)) } : a));
    const wide = { ...EX01.scope, resources: [{ assets: [SC], columns: ['cliente', 'correo'] }] };
    const req = queryReq('x', 12, 'U-ANA', 'analisis-comercial', 'read', shapeOf([SC], cols(SC, 'cliente', 'correo')));
    expect(run(req, ctx({ assets: reclass })).reasons[0].code).toBe('default-deny');
    expect(run(req, ctx({ assets: reclass, exceptions: [exception({ scope: wide, obligations: [] })] })).outcome).toBe('PERMIT');
  });

  it('P-ANA-VENTAS: columnas dentro de la proyección se permiten; comodín se reduce con columnsDropped en el PEP', () => {
    const ok = run(queryReq('x', 1, 'U-ANA', 'analisis-comercial', 'read', shapeOf([SV], cols(SV, 'txn', 'importe'))));
    expect(ok.outcome).toBe('PERMIT+O');
    const wild = run(queryReq('x', 1, 'U-ANA', 'analisis-comercial', 'read', shapeOf([SV], 'all')));
    expect(wild.outcome).toBe('PERMIT+O');
    expect(wild.obligations).toContainEqual({ kind: 'project-only', columns: ['txn', 'fecha', 'importe', 'canal'] });
  });

  it('comodín: D-FINALIDAD elimina las columnas vetadas en lugar de denegar (S-09)', () => {
    const g = grant();
    const d = run(queryReq('x', 3, 'U-ENG', 'operacion-plataforma', 'read', shapeOf(['bronze.clientes'], 'all')), ctx({ grants: [g] }));
    expect(d.outcome).toBe('PERMIT+O');
    const proj = d.obligations.find((o) => o.kind === 'project-only') as unknown as { columns: string[] };
    expect(proj.columns).not.toContain('consentimiento_marketing');
    expect(proj.columns).toEqual(expect.arrayContaining(['nombre', 'documento', 'correo']));
    expect(d.considered.find((r) => r.ruleId === 'D-FINALIDAD')!.status).toBe('no-aplica');
  });

  it('columnas medidas (sum(importe)) no se exponen: no activan D-FINALIDAD', () => {
    const shape = shapeOf([SV, SC], [], { join: { left: cref(SV, 'cliente'), right: cref(SC, 'cliente') }, aggregate: { groupBy: [], measures: [{ fn: 'sum', col: cref(SV, 'importe'), as: 'total' }] } });
    expect(run(queryReq('x', 1, 'U-ANA', 'analisis-comercial', 'read-aggregate', shape)).outcome).toBe('PERMIT+O');
  });

  it('D-FINALIDAD usa la finalidad y la clasificación vigentes; los mensajes no llevan literales', () => {
    const shape = shapeOf([SC, SV], [], { join: { left: cref(SV, 'cliente'), right: cref(SC, 'cliente') }, predicates: [{ col: cref(SC, 'documento'), op: 'eq', value: '900100006' }], aggregate: { groupBy: [], measures: [{ fn: 'count', as: 'n' }] } });
    const d = run(queryReq('x', 1, 'U-ANA', 'analisis-comercial', 'read-aggregate', shape));
    expect(JSON.stringify(d)).not.toMatch(/900100|c0\d@/);
    expect(d.reasons[0]).toMatchObject({ code: 'indirect-use', usage: 'filter', column: 'documento' });
  });

  it('D-USO-INDIRECTO sin permiso que cubra: usa el alcance de los permisos aplicables por objetivo', () => {
    // U-ANX: P-ANA-AGG-SILVER queda indeterminado (sin `area`) pero su objetivo coincide: filtrar por documento está fuera de alcance.
    const shape = shapeOf([SV, SC], [], { join: { left: cref(SV, 'cliente'), right: cref(SC, 'cliente') }, predicates: [{ col: cref(SC, 'documento'), op: 'eq', value: 'x' }], aggregate: { groupBy: [], measures: [{ fn: 'count', as: 'n' }] } });
    const d = run(queryReq('x', 1, 'U-ANX', 'analisis-comercial', 'read-aggregate', shape));
    // A.15: un permiso indeterminado no aporta alcance; D-USO-INDIRECTO no aplica y la principal es `indeterminate`.
    expect(d.reasons[0].code).toBe('indeterminate');
    expect(d.reasons.map((r) => r.code)).not.toContain('indirect-use');
    // Sin ningún permiso por objetivo no hay alcance contra el cual comparar: solo `default-deny`.
    const none = run(queryReq('x', 1, 'U-MKT', 'analisis-comercial', 'read-aggregate', shape));
    expect(none.reasons.map((r) => r.code)).toEqual(['default-deny']);
  });

  it('D-USO-INDIRECTO se puede desactivar con disabledRules', () => {
    const shape = shapeOf([SV, SC], [], { join: { left: cref(SV, 'cliente'), right: cref(SC, 'cliente') }, predicates: [{ col: cref(SC, 'documento'), op: 'eq', value: 'x' }], aggregate: { groupBy: [], measures: [{ fn: 'count', as: 'n' }] } });
    const d = run(queryReq('x', 1, 'U-ANA', 'analisis-comercial', 'read-aggregate', shape), ctx({ disabledRules: ['D-USO-INDIRECTO'] }));
    expect(d.outcome).toBe('PERMIT+O');
    expect(d.considered.find((r) => r.ruleId === 'D-USO-INDIRECTO')!.status).toBe('no-aplica');
  });

  it('D-GOLD-RESTRINGIDO: ≥ confidencial o identificador-directo hacia gold.*; no hacia otras capas', () => {
    const pub = (columns: string[], to = 'gold.segmentos_modelo'): Request => ({ id: 'p', t: 6, seq: 0, subject: 'U-ENG', purpose: 'operacion-plataforma', pep: 'p', operation: 'publish', from: SC, columns, to });
    expect(run(pub(['nombre'])).reasons[0]).toMatchObject({ code: 'structural-deny', column: 'nombre' });
    expect(run(pub(['ciudad', 'segmento'])).outcome).toBe('PERMIT');
    const tagged = baseContext().assets.map((a) => (a.id === SC ? { ...a, columns: a.columns.map((c) => (c.id === 'segmento' ? { ...c, tags: ['identificador-directo' as const] } : c)) } : a));
    expect(run(pub(['segmento']), ctx({ assets: tagged })).reasons[0].code).toBe('structural-deny');
    // el destino plata no es Gold: la regla no aplica (tampoco hay permiso de publicación: P-PUBLISH-GOLD exige gold.*)
    expect(run(pub(['correo'], 'silver.ventas')).reasons[0].code).toBe('default-deny');
  });

  it('aprobaciones: SOD, aprobador no Owner, Owner de todos los activos', () => {
    const appr = (by: string, requestedBy: string, kind: 'grant' | 'exception' = 'grant', overrides: string[] = []): Request => ({
      id: 'a',
      t: 2,
      seq: 0,
      subject: by,
      purpose: null,
      pep: 'p',
      operation: 'grant-approve',
      target: kind === 'grant' ? { kind, draft: { ...G1, requestedBy } } : { kind, draft: { ...EX01, validity: { from: 2, to: 9 }, requestedBy, overrides } },
    });
    expect(run(appr('U-OWN', 'U-ENG')).outcome).toBe('PERMIT');
    expect(run(appr('U-OWN', 'U-OWN')).reasons.map((r) => r.code)).toEqual(['sod-violation', 'rule-permit']); // A.15: el permiso que aplicaba también consta
    expect(run(appr('U-ENG', 'U-ENG')).reasons.map((r) => r.code)).toEqual(['sod-violation', 'unauthorized-approver']);
    expect(run(appr('U-STW', 'U-ENG')).reasons.map((r) => r.code)).toEqual(['unauthorized-approver']);
    // Owner por rol pero no Owner de TODOS los activos que alcanza el borrador.
    const others = baseContext().assets.map((a) => (a.id === 'bronze.ventas' ? { ...a, owner: 'U-STW' } : a));
    expect(run(appr('U-OWN', 'U-ENG'), ctx({ assets: others })).reasons.map((r) => r.code)).toEqual(['unauthorized-approver']);
    // I13: overrides sobre estructural, sobre un permiso o sobre una regla inexistente → exception-rejected.
    for (const bad of ['D-GOLD-RESTRINGIDO', 'D-SOD', 'P-CUS', 'D-INEXISTENTE']) {
      const d = run(appr('U-OWN', 'U-ANA', 'exception', [bad]));
      expect(d.outcome, bad).toBe('DENY');
      expect(d.reasons[0], bad).toMatchObject({ code: 'exception-rejected', ruleId: bad });
    }
    expect(run(appr('U-OWN', 'U-ANA', 'exception', ['D-FINALIDAD'])).outcome).toBe('PERMIT');
  });

  it('una excepción que cancela D-FINALIDAD permite la columna; sin overrides no', () => {
    const wide = { ...EX01.scope, resources: [{ assets: [SC], columns: ['cliente', 'correo'] }] };
    const req = queryReq('x', 12, 'U-ANA', 'analisis-comercial', 'read', shapeOf([SC], cols(SC, 'cliente', 'correo')));
    const con = run(req, ctx({ exceptions: [exception({ scope: wide, overrides: ['D-FINALIDAD'], obligations: [] })] }));
    expect(con.outcome).toBe('PERMIT');
    expect(con.exceptionId).toBe('EX-01');
    const sin = run(req, ctx({ exceptions: [exception({ scope: wide, overrides: [], obligations: [] })] }));
    expect(sin.outcome).toBe('DENY');
    expect(sin.reasons[0]).toMatchObject({ code: 'rule-deny', column: 'correo' });
  });

  it('una excepción con overrides sobre una regla estructural no la cancela (I13 en la decisión)', () => {
    const bad = exception({ scope: { subjects: ['U-ENG'], operations: ['publish'], resources: [{ assets: [SC], columns: ['correo'] }], purposes: ['operacion-plataforma'] }, overrides: ['D-GOLD-RESTRINGIDO'], obligations: [], validity: { from: 0, to: 100 } });
    const d = run({ id: 'p', t: 6, seq: 0, subject: 'U-ENG', purpose: 'operacion-plataforma', pep: 'p', operation: 'publish', from: SC, columns: ['correo'], to: 'gold.segmentos_modelo' }, ctx({ exceptions: [bad] }));
    expect(d.outcome).toBe('DENY');
    expect(d.reasons[0].code).toBe('structural-deny');
  });

  it('derivedFrom: exportar hereda las obligaciones del origen y respeta no-export', () => {
    const origin = decide(queryReq('o', 2, 'U-AUD', 'auditoria-cumplimiento', 'read', shapeOf([SC], cols(SC, 'cliente', 'correo'))), ctx());
    const exp = queryReq('e', 2, 'U-AUD', 'auditoria-cumplimiento', 'export', shapeOf([SC], cols(SC, 'cliente', 'correo')), 'o');
    const d = run(exp, ctx({ decisions: { o: origin } }));
    expect(d.outcome).toBe('DENY');
    expect(d.reasons.map((r) => r.code)).toEqual(['obligation-incompatible', 'default-deny']);
    const gold = decide(queryReq('g', 1, 'U-ANA', 'analisis-comercial', 'read-aggregate', shapeOf(['gold.ventas_ciudad'], 'all')), ctx());
    const withOrigin = { ...gold, obligations: [...gold.obligations, { kind: 'mask', column: 'ciudad', method: 'total' } as Obligation] };
    const e2 = run(queryReq('e2', 1, 'U-ANA', 'analisis-comercial', 'export', shapeOf(['gold.ventas_ciudad'], 'all'), 'g'), ctx({ decisions: { g: withOrigin } }));
    expect(e2.outcome).toBe('PERMIT+O');
    expect(e2.obligations).toContainEqual({ kind: 'mask', column: 'ciudad', method: 'total' });
    expect(e2.obligations).toContainEqual({ kind: 'watermark' });
    expect(e2.obligations.filter((o) => o.kind === 'suppress-small-groups')).toHaveLength(1);
  });

  it('obligaciones en orden canónico y PERMIT frente a PERMIT+O según la lista', () => {
    const d = run(queryReq('x', 3, 'U-ENG', 'operacion-plataforma', 'read', shapeOf(['bronze.clientes'], cols('bronze.clientes', 'cliente', 'nombre'))), ctx({ grants: [grant()] }));
    expect(d.outcome).toBe('PERMIT+O');
    expect(d.obligations.map((o) => o.kind)).toEqual(['mask', 'mask', 'mask']);
    expect(run({ id: 'c', t: 1, seq: 0, subject: 'U-ANA', purpose: null, pep: 'p', operation: 'catalog-view', asset: 'gold.ventas_ciudad' }).outcome).toBe('PERMIT');
    expect(run({ id: 'c', t: 1, seq: 0, subject: 'U-ANA', purpose: null, pep: 'p', operation: 'catalog-view', asset: SC }).obligations).toEqual([{ kind: 'redact-metadata' }]);
  });

  it('una denegación indeterminada se trata como aplicable y un permiso indeterminado no (M21)', () => {
    const d = run(queryReq('x', 1, 'U-ANX', 'analisis-comercial', 'read-aggregate', shapeOf(['gold.ventas_ciudad'], 'all')));
    expect(d.reasons[0]).toMatchObject({ code: 'indeterminate', attribute: 'area', ruleId: 'P-ANA-AGG' });
    expect(d.considered.find((r) => r.ruleId === 'P-ANA-AGG')).toMatchObject({ status: 'indeterminada', missing: 'area' });
  });

  it('considered lista todas las reglas en el orden de la política', () => {
    const d = run(ANALYST_READ());
    expect(d.considered.map((r) => r.ruleId)).toEqual(POLICY_V1.rules.map((r) => r.id));
  });

  it('grantId: la autorización que respalda el permiso consta en la decisión y en la razón', () => {
    const d = run(queryReq('x', 3, 'U-ENG', 'operacion-plataforma', 'read', shapeOf(['bronze.clientes'], 'all')), ctx({ grants: [grant()] }));
    expect(d.grantId).toBe('G1');
    expect(d.reasons[0]).toMatchObject({ code: 'rule-permit', grantId: 'G1' });
  });

  it('el mutante ignoreRevocation deja leer con una autorización revocada', () => {
    const c = ctx({ grants: [grant({ revokedAt: 5 })] });
    const req = queryReq('x', 6, 'U-ENG', 'operacion-plataforma', 'read', shapeOf(['bronze.clientes'], 'all'));
    expect(run(req, c).reasons[0].code).toBe('grant-revoked');
    expect(run(req, c, { ignoreRevocation: true }).outcome).toBe('PERMIT+O');
  });

  it('nunca lanza, aunque el contexto esté roto', () => {
    expect(() => decide(ANALYST_READ(), { ...ctx(), subjects: undefined as never })).not.toThrow();
    expect(decide(ANALYST_READ(), { ...ctx(), policy: undefined as never }).outcome).toBe('DENY');
    expect(decide(undefined as never, ctx()).reasons[0].code).toBe('invalid-request');
  });
});



