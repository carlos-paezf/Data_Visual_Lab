/**
 * B3 · Propiedades del oráculo (§19): metamórficas, I2, I4, I14, I15, I18 e I19, con semilla fija (`createRng`).
 * Solo importa datos de `domain/data`, el oráculo y utilidades de B0.
 */
import { describe, expect, it } from 'vitest';
import { createRng, type Rng } from '../src/shared/random/rng';
import { ASSET_LIST, HOLDS, SUBJECT_LIST, TABLES } from '../src/simulations/data-governance/domain/data/scenario';
import { POLICIES, POLICY_V1, POLICY_V2 } from '../src/simulations/data-governance/domain/data/policies';
import { CONSUMERS, MATRIX } from '../src/simulations/data-governance/domain/data/matrix';
import { isDeepFrozen } from '../src/simulations/data-governance/domain/util/freeze';
import { ORACLE_VOCAB, oracleDecide, oracleEnforce, oraclePseudonym, oracleRun, type OracleBase } from '../src/simulations/data-governance/domain/reference';
import type { ColumnRef, DecisionContext, DenyRule, Grant, PolicyException, PolicySet, Request, Row, Rule, ScenarioEvent, Table } from '../src/simulations/data-governance/domain/types';

const BASE: OracleBase = { subjects: SUBJECT_LIST, assets: ASSET_LIST, tables: TABLES, policies: POLICIES, holds: HOLDS, consumers: CONSUMERS };
const SC = 'silver.clientes';
const SV = 'silver.ventas';
const ref = (asset: string, column: string): ColumnRef => ({ asset, column });
const CLIENT_COLS = ASSET_LIST.find((a) => a.id === SC)!.columns.map((c) => c.id);

function mkCtx(policy: PolicySet, over: Partial<DecisionContext> = {}): DecisionContext {
  return { policy, subjects: SUBJECT_LIST, assets: ASSET_LIST, grants: [], exceptions: [], holds: HOLDS, disabledRules: [], decisions: {}, history: [], quarantined: [], ...over };
}

// ── Generadores ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const subset = <T>(rng: Rng, items: readonly T[], min = 1): T[] => {
  const picked = items.filter(() => rng.random() < 0.5);
  while (picked.length < min) picked.push(rng.pick(items));
  return [...new Set(picked)];
};

function genRequest(rng: Rng, id: string, t: number): Request {
  const subject = rng.pick(SUBJECT_LIST).id;
  const purpose = rng.pick([...ORACLE_VOCAB.PURPOSES, null]);
  const base = { id, t, seq: 0, subject, purpose, pep: 'pep-app' };
  const projection = (): ColumnRef[] => subset(rng, CLIENT_COLS).map((c) => ref(SC, c));
  switch (rng.int(0, 8)) {
    case 0:
      return { ...base, operation: 'read', shape: { source: [SC], projection: projection(), predicates: [], ...(rng.random() < 0.4 ? { sort: [ref(SC, rng.pick(CLIENT_COLS))] } : {}) } };
    case 1:
      return { ...base, operation: 'read', shape: { source: [rng.pick([SC, SV, 'bronze.clientes', 'crm.clientes'])], projection: 'all', predicates: [] } };
    case 2:
      return { ...base, operation: 'read-aggregate', shape: { source: ['gold.ventas_ciudad'], projection: 'all', predicates: [] } };
    case 3: {
      const groupBy = rng.random() < 0.3 ? [] : [ref(SC, rng.pick(['ciudad', 'segmento', 'rango_edad', 'nombre', 'documento']))];
      const predicates = rng.random() < 0.5 ? [{ col: ref(SC, rng.pick(CLIENT_COLS)), op: rng.pick(['eq', 'neq'] as const), value: 'x' }] : [];
      return {
        ...base,
        operation: 'read-aggregate',
        shape: { source: [SV, SC], projection: groupBy, predicates, join: { left: ref(SV, 'cliente'), right: ref(SC, rng.pick(['cliente', 'documento'])) }, aggregate: { groupBy, measures: [{ fn: 'sum', col: ref(SV, 'importe'), as: 'total' }] } },
      };
    }
    case 4:
      return { ...base, operation: 'catalog-view', asset: rng.pick(ASSET_LIST).id };
    case 5:
      return { ...base, operation: 'publish', from: rng.pick([SC, SV]), columns: [rng.pick(['cliente', 'importe', 'correo', 'ciudad'].filter((c) => (SC === SC ? true : c)))].filter((c) => c !== 'importe'), to: rng.pick(['gold.segmentos_modelo', 'gold.ventas_ciudad']) };
    case 6:
      return { ...base, operation: 'export', shape: { source: ['gold.ventas_ciudad'], projection: 'all', predicates: [] } };
    case 7:
      return { ...base, operation: 'delete', dataSubject: 'C05', assets: subset(rng, ['crm.*', 'ventas.*', 'bronze.*', 'silver.*']) };
    default:
      return { ...base, operation: 'read', shape: { source: [SC], projection: 'all', predicates: [{ col: ref(SC, rng.pick(CLIENT_COLS)), op: 'eq', value: 'C01' }] } };
  }
}

function genException(rng: Rng, n: number): PolicyException {
  const from = rng.int(0, 20);
  return {
    id: `EX-${n}`,
    scope: { subjects: subset(rng, SUBJECT_LIST.map((s) => s.id)), operations: ['read'], resources: [{ assets: [SC], columns: subset(rng, CLIENT_COLS) }], purposes: subset(rng, ORACLE_VOCAB.PURPOSES) },
    validity: { from, to: from + rng.int(1, 30) },
    requestedBy: 'U-ANA',
    overrides: rng.random() < 0.5 ? ['D-FINALIDAD'] : [],
    obligations: rng.random() < 0.5 ? [{ kind: 'project-only', columns: subset(rng, CLIENT_COLS) }] : [],
    justification: 'prueba',
    approvedBy: 'U-OWN',
    approvedAt: 0,
    createdUnder: 'v1',
  };
}

function genContext(rng: Rng): { req: Request; ctx: DecisionContext } {
  const t = rng.int(0, 45);
  const policy = t >= 25 ? POLICY_V2 : POLICY_V1;
  const exceptions = Array.from({ length: rng.int(0, 2) }, (_, i) => genException(rng, i));
  return { req: genRequest(rng, `R${rng.int(0, 1e6)}`, t), ctx: mkCtx(policy, { exceptions }) };
}

const withRules = (p: PolicySet, rules: readonly Rule[]): PolicySet => ({ ...p, rules });
const denyRules = (p: PolicySet): DenyRule[] => p.rules.filter((r): r is DenyRule => r.effect === 'deny');

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('metamórficas sobre la decisión', () => {
  it('añadir una denegación nunca convierte un DENY en PERMIT (600 casos, semilla 20261210)', () => {
    const rng = createRng(20261210);
    let denied = 0;
    let flips = 0;
    for (let i = 0; i < 600; i++) {
      const { req, ctx } = genContext(rng);
      const full = ctx.policy;
      const keepDeny = denyRules(full).filter(() => rng.random() < 0.5).map((d) => d.id);
      const small = withRules(full, full.rules.filter((r) => r.effect === 'permit' || keepDeny.includes(r.id)));
      // y una copia de una denegación existente con otro id: añadir no puede liberar nada
      const dup = { ...rng.pick(denyRules(full)), id: 'D-EXTRA' } as DenyRule;
      const bigger = withRules(full, [...full.rules, dup]);
      const dSmall = oracleDecide(req, { ...ctx, policy: small });
      const dFull = oracleDecide(req, ctx);
      const dBig = oracleDecide(req, { ...ctx, policy: bigger });
      if (dSmall.outcome === 'DENY') {
        denied++;
        if (dFull.outcome !== 'DENY') flips++;
      }
      if (dFull.outcome === 'DENY') expect(dBig.outcome, `${req.operation} ${req.id}`).toBe('DENY');
      if (dFull.outcome !== 'DENY') expect(dSmall.outcome, `${req.operation} ${req.id}`).not.toBe('DENY');
    }
    expect(flips).toBe(0);
    expect(denied).toBeGreaterThan(100); // la propiedad se ejercita de verdad
  });

  it('el orden de las reglas no cambia el resultado, el conjunto de razones ni las obligaciones (600 casos)', () => {
    const rng = createRng(77);
    const outcomes = new Set<string>();
    for (let i = 0; i < 600; i++) {
      const { req, ctx } = genContext(rng);
      const a = oracleDecide(req, ctx);
      const b = oracleDecide(req, { ...ctx, policy: withRules(ctx.policy, rng.shuffle(ctx.policy.rules)) });
      outcomes.add(a.outcome);
      expect(b.outcome, req.operation).toBe(a.outcome);
      expect([...b.reasons].sort()).toEqual([...a.reasons].sort());
      expect(b.obligations).toEqual(a.obligations);
      expect(new Set(b.detail.map((d) => JSON.stringify(d)))).toEqual(new Set(a.detail.map((d) => JSON.stringify(d))));
    }
    expect([...outcomes].sort()).toEqual(['DENY', 'PERMIT', 'PERMIT+O']);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const ANA = 'U-ANA';
const aggSilver = (groupBy: ColumnRef[], predicates: Request extends never ? never : { col: ColumnRef; op: 'eq' | 'neq'; value: string }[] = []): Request => ({
  id: 'agg', t: 1, seq: 0, subject: ANA, purpose: 'analisis-comercial', pep: 'pep-app', operation: 'read-aggregate',
  shape: {
    source: [SV, SC], projection: groupBy, predicates, join: { left: ref(SV, 'cliente'), right: ref(SC, 'cliente') },
    aggregate: { groupBy, measures: [{ fn: 'count-distinct', col: ref(SV, 'cliente'), as: 'n_clientes' }, { fn: 'count', as: 'n_ventas' }, { fn: 'sum', col: ref(SV, 'importe'), as: 'total' }] },
  },
});
const goldReq: Request = { id: 'gold', t: 1, seq: 0, subject: ANA, purpose: 'analisis-comercial', pep: 'pep-app', operation: 'read-aggregate', shape: { source: ['gold.ventas_ciudad'], projection: 'all', predicates: [] } };

function answer(req: Request, tables: readonly Table[], policy: PolicySet = POLICY_V1, ctxOver: Partial<DecisionContext> = {}) {
  const ctx = mkCtx(policy, ctxOver);
  const d = oracleDecide(req, ctx);
  return { d, e: oracleEnforce(req, d, tables, ctx) };
}
const withTable = (tables: readonly Table[], asset: string, rows: readonly Row[]): Table[] => tables.map((t) => (t.asset === asset ? { asset, rows } : t));

describe('renombrar titulares no cambia las cifras', () => {
  const rename = (id: unknown): string => `Z${(Number(String(id).slice(1)) * 37 + 11).toString(36)}`;
  const renamed = TABLES.map((t) => {
    const a = ASSET_LIST.find((x) => x.id === t.asset)!;
    const col = a.dataSubjectColumn;
    return col ? { asset: t.asset, rows: t.rows.map((r) => ({ ...r, [col]: rename(r[col]) })) } : t;
  });
  const requests: Request[] = [goldReq, aggSilver([]), aggSilver([ref(SC, 'ciudad')]), aggSilver([ref(SC, 'segmento')]), aggSilver([], [{ col: ref(SC, 'ciudad'), op: 'neq', value: 'Cali' }])];

  for (const policy of [POLICY_V1, POLICY_V2]) {
    it(`cifras idénticas con ${policy.version}: filas, grupos suprimidos y población`, () => {
      for (const req of requests) {
        const a = answer(req, TABLES, policy);
        const b = answer(req, renamed, policy);
        expect(b.e.rows).toEqual(a.e.rows);
        expect(b.e.suppressedGroups).toBe(a.e.suppressedGroups);
        expect(b.e.outcome).toBe(a.e.outcome);
        expect(b.e.population).toEqual(a.e.population.map(rename).sort());
      }
    });
  }
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('I14: ningún grupo entregado tiene menos de k titulares distintos (datos generados)', () => {
  const CITIES = ['Bogotá', 'Medellín', 'Cali', 'Pereira', 'Cartagena', 'Bucaramanga'];
  const SEGS = ['empresa', 'pyme', 'persona'];

  function lab(rng: Rng): Table[] {
    const n = rng.int(8, 40);
    const clientes: Row[] = [];
    const ventas: Row[] = [];
    let txn = 0;
    for (let i = 1; i <= n; i++) {
      const id = `C${String(i).padStart(3, '0')}`;
      clientes.push({ cliente: id, nombre: `Cliente ${i}`, documento: `9001${String(i).padStart(5, '0')}`, correo: `c${i}@correo.test`, ciudad: rng.pick(CITIES.slice(0, rng.int(2, 6))), rango_edad: '25-34', segmento: rng.pick(SEGS), consentimiento_marketing: rng.random() < 0.5 });
      for (let k = rng.int(0, 4); k > 0; k--) ventas.push({ txn: `T${++txn}`, cliente: id, fecha: '2026-11-01', importe: rng.int(10, 500) * 1000, canal: 'web' });
    }
    return withTable(withTable(TABLES, SC, clientes), SV, ventas);
  }

  /** Recálculo independiente (sin el oráculo) de los grupos de ventas por una clave del cliente. */
  function groupsBy(tables: readonly Table[], key: string): Map<string, { holders: Set<string>; n: number; total: number }> {
    const clientes = new Map(tables.find((t) => t.asset === SC)!.rows.map((r) => [String(r.cliente), r]));
    const out = new Map<string, { holders: Set<string>; n: number; total: number }>();
    for (const v of tables.find((t) => t.asset === SV)!.rows) {
      const c = clientes.get(String(v.cliente));
      if (!c) continue;
      const g = out.get(String(c[key])) ?? { holders: new Set(), n: 0, total: 0 };
      g.holders.add(String(v.cliente));
      g.n++;
      g.total += Number(v.importe);
      out.set(String(c[key]), g);
    }
    return out;
  }

  for (const policy of [POLICY_V1, POLICY_V2]) {
    const k = policy === POLICY_V1 ? 3 : 5;
    it(`k = ${k}: 60 laboratorios, agregados por ciudad, por segmento y Gold`, () => {
      const rng = createRng(1581 + k);
      let delivered = 0;
      let suppressed = 0;
      for (let i = 0; i < 60; i++) {
        const tables = lab(rng);
        for (const [req, key] of [[aggSilver([ref(SC, 'ciudad')]), 'ciudad'], [aggSilver([ref(SC, 'segmento')]), 'segmento'], [goldReq, 'ciudad']] as const) {
          const { d, e } = answer(req, tables, policy);
          expect(d.outcome).toBe('PERMIT+O');
          const truth = groupsBy(tables, key);
          const keyOf = req === goldReq ? 'ciudad' : key;
          for (const row of e.rows) {
            const g = truth.get(String(row[keyOf]))!;
            expect(g.holders.size, `grupo ${String(row[keyOf])}`).toBeGreaterThanOrEqual(k);
            expect([row.n_clientes, row.n_ventas, row.total]).toEqual([g.holders.size, g.n, g.total]);
            delivered++;
          }
          const small = [...truth.values()].filter((g) => g.holders.size < k).length;
          expect(e.suppressedGroups).toBe(small);
          expect(e.rows.length + e.suppressedGroups).toBe(truth.size);
          suppressed += small;
          // la población entregada es exactamente la unión de los grupos entregados
          const union = new Set<string>();
          for (const g of truth.values()) if (g.holders.size >= k) g.holders.forEach((h) => union.add(h));
          expect(e.population).toEqual([...union].sort());
        }
      }
      expect(delivered).toBeGreaterThan(100);
      expect(suppressed).toBeGreaterThan(20);
    });
  }

  it('el caso Cali: tres ventas de un solo titular se suprimen por titulares, no por filas', () => {
    const { e } = answer(goldReq, TABLES);
    expect(e.suppressedGroups).toBe(1);
    expect(e.rows.map((r) => r.ciudad)).toEqual(['Bogotá', 'Medellín']);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('I19: los usos se evalúan sobre el valor protegido', () => {
  const AUD = 'U-AUD';
  const req = (sort: string): Request => ({
    id: 'i19', t: 2, seq: 0, subject: AUD, purpose: 'auditoria-cumplimiento', pep: 'pep-app', operation: 'read',
    shape: { source: [SC], projection: ['cliente', 'documento', 'correo'].map((c) => ref(SC, c)), predicates: [], sort: [ref(SC, sort)] },
  });

  it('dos originales con las mismas representaciones protegidas dan la misma salida (orden incluido)', () => {
    const rng = createRng(19);
    for (let i = 0; i < 60; i++) {
      const original = TABLES.find((t) => t.asset === SC)!.rows;
      const variant = original.map((r) => ({
        ...r,
        documento: `${rng.int(1, 9)}${String(rng.int(0, 9999)).padStart(4, '0')}${String(r.documento).slice(-4)}`, // mismos últimos 4 y misma longitud
        correo: `${rng.pick(['a', 'zeta', 'm', 'b'])}${rng.int(0, 99)}@correo.test`, // mismo dominio
      }));
      for (const sort of ['correo', 'documento']) {
        const a = answer(req(sort), TABLES, POLICY_V1);
        const b = answer(req(sort), withTable(TABLES, SC, variant), POLICY_V1);
        expect(a.e.outcome).toBe('PERMIT+O');
        expect(b.e.rows).toEqual(a.e.rows);
      }
    }
  });

  it('ordenar por una columna enmascarada no revela el orden real: los empates se resuelven por el orden del origen', () => {
    const reversed = [...TABLES.find((t) => t.asset === SC)!.rows].reverse().map((r, i): Row => ({ ...r, correo: `${'zyxwvuts'[i]}@correo.test` }));
    const { e } = answer(req('correo'), withTable(TABLES, SC, reversed));
    expect(e.rows.map((r) => r.cliente)).toEqual(reversed.map((r) => r.cliente)); // orden de origen, no el alfabético de los originales
  });

  it('un filtro sobre un valor enmascarado compara contra el valor protegido, no contra el original', () => {
    const filtered = (value: string): Request => {
      const r = req('cliente');
      return r.operation === 'read' ? { ...r, shape: { ...r.shape, predicates: [{ col: ref(SC, 'documento'), op: 'eq', value }] } } : r;
    };
    expect(answer(filtered('900100001'), TABLES).e.rows).toHaveLength(0); // el original no coincide con nada
    expect(answer(filtered('*****0001'), TABLES).e.rows).toHaveLength(1); // el valor protegido sí
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('I15: seudónimos', () => {
  const scientist = (mode: 'con-clave' | 'sin-clave'): PolicySet =>
    withRules(POLICY_V1, POLICY_V1.rules.map((r) => (r.id === 'P-SCI' && r.effect === 'permit' ? { ...r, obligations: [{ kind: 'project-only' as const, columns: ['cliente', 'ciudad'] }, { kind: 'pseudonymize' as const, column: 'cliente', mode }] } : r)));
  const read: Request = { id: 'i15', t: 1, seq: 0, subject: 'U-SCI', purpose: 'modelado-analitico', pep: 'pep-app', operation: 'read', shape: { source: [SC], projection: [ref(SC, 'cliente'), ref(SC, 'ciudad')], predicates: [] } };
  const dictionary = Array.from({ length: 99 }, (_, i) => `C${String(i + 1).padStart(2, '0')}`);
  const unkeyed = new Map(dictionary.map((c) => [oraclePseudonym(c, 'sin-clave', null), c]));

  it('sin clave, el seudónimo se revierte por diccionario; no es anonimización', () => {
    const { e } = answer(read, TABLES, scientist('sin-clave'));
    expect(e.rows.map((r) => unkeyed.get(String(r.cliente)))).toEqual(['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08']);
  });

  it('con clave, ningún seudónimo coincide con un hash sin clave del diccionario, y depende de la finalidad', () => {
    const { e } = answer(read, TABLES, scientist('con-clave'));
    expect(e.rows).toHaveLength(8);
    for (const r of e.rows) expect(unkeyed.has(String(r.cliente))).toBe(false);
    expect(new Set(e.rows.map((r) => r.cliente)).size).toBe(8); // inyectivo sobre el escenario
    expect(oraclePseudonym('C01', 'con-clave', 'modelado-analitico')).not.toBe(oraclePseudonym('C01', 'con-clave', 'analisis-comercial'));
    expect(oraclePseudonym('C01', 'con-clave', 'modelado-analitico')).toBe(oraclePseudonym('C01', 'con-clave', 'modelado-analitico'));
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('I4: una autorización revocada o vencida nunca permite', () => {
  /** Estado de la autorización según el texto de §5.5, escrito de nuevo en la prueba. */
  const stateAt = (from: number, to: number, revokedAt: number | undefined, t: number): string => {
    if (revokedAt !== undefined && revokedAt <= t && revokedAt < to) return 'revoked';
    if (t >= to) return 'expired';
    if (t < from) return 'not-yet-valid';
    return 'active';
  };
  const read = (t: number): Request => ({ id: 'i4', t, seq: 0, subject: 'U-ENG', purpose: 'operacion-plataforma', pep: 'pep-app', operation: 'read', shape: { source: ['bronze.clientes'], projection: [ref('bronze.clientes', 'cliente'), ref('bronze.clientes', 'ciudad')], predicates: [] } });

  it('PERMIT si y solo si la autorización está activa en t (1 000 casos)', () => {
    const rng = createRng(4);
    const counts: Record<string, number> = {};
    for (let i = 0; i < 1000; i++) {
      const from = rng.int(0, 20);
      const to = from + rng.int(1, 15);
      const approvedAt = rng.int(0, from);
      const revokedAt = rng.random() < 0.5 ? rng.int(approvedAt, to + 5) : undefined;
      const t = rng.int(approvedAt, 45);
      const grant: Grant = {
        id: 'G', scope: { subjects: ['U-ENG'], operations: ['read'], resources: [{ assets: ['bronze.*', 'silver.*'], columns: '*' }], purposes: ['operacion-plataforma'] },
        validity: { from, to }, requestedBy: 'U-ENG', approvedBy: 'U-OWN', approvedAt, ...(revokedAt !== undefined ? { revokedAt } : {}),
      };
      const st = stateAt(from, to, revokedAt, t);
      counts[st] = (counts[st] ?? 0) + 1;
      const d = oracleDecide(read(t), mkCtx(t >= 25 ? POLICY_V2 : POLICY_V1, { grants: [grant] }));
      expect(d.outcome !== 'DENY', `estado ${st} en t=${t}`).toBe(st === 'active');
      if (st !== 'active') expect(d.reasons).toContain({ revoked: 'grant-revoked', expired: 'grant-expired', 'not-yet-valid': 'grant-not-yet-valid' }[st]);
    }
    for (const s of ['active', 'revoked', 'expired', 'not-yet-valid']) expect(counts[s], s).toBeGreaterThan(30);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
describe('I2: una excepción no permite fuera de su alcance', () => {
  it('«exception-permit» solo aparece si sujeto, operación, finalidad, tiempo y columnas están dentro del alcance (800 casos)', () => {
    const rng = createRng(2);
    let permits = 0;
    for (let i = 0; i < 800; i++) {
      const ex = genException(rng, 0);
      // sesgo hacia el interior del alcance para que la propiedad se ejercite en ambos lados
      const t = rng.random() < 0.7 ? rng.int(ex.validity.from, ex.validity.to - 1) : rng.int(0, 45);
      const subject = rng.random() < 0.8 ? rng.pick(ex.scope.subjects) : rng.pick(SUBJECT_LIST).id;
      const purpose = rng.random() < 0.8 ? rng.pick(ex.scope.purposes) : rng.pick([...ORACLE_VOCAB.PURPOSES, null]);
      const scopeCols0 = ex.scope.resources[0].columns as readonly string[];
      const projection = rng.random() < 0.6 ? subset(rng, scopeCols0) : subset(rng, CLIENT_COLS);
      const sort = rng.random() < 0.4 ? rng.pick(CLIENT_COLS) : undefined;
      const req: Request = { id: 'r', t, seq: 0, subject, purpose, pep: 'pep-app', operation: 'read', shape: { source: [SC], projection: projection.map((c) => ref(SC, c)), predicates: [], ...(sort ? { sort: [ref(SC, sort)] } : {}) } };
      const scopeCols = (ex.scope.resources[0].columns as readonly string[]);
      const inside = ex.scope.subjects.includes(subject) && purpose !== null && ex.scope.purposes.includes(purpose) && t >= ex.validity.from && t < ex.validity.to && projection.every((c) => scopeCols.includes(c));
      const d = oracleDecide(req, mkCtx(t >= 25 ? POLICY_V2 : POLICY_V1, { exceptions: [ex] }));
      expect(d.reasons.includes('exception-permit'), `cubre=${inside}`).toBe(inside);
      if (inside) {
        permits++;
        // los usos fuera del alcance de la excepción no se permiten (D-USO-INDIRECTO)
        if (sort && !scopeCols.includes(sort) && !d.reasons.includes('rule-permit')) expect(d.outcome).toBe('DENY');
      }
      // sin una regla de permiso que lo cubra, fuera del alcance es DENY (I1)
      if (!inside && !d.reasons.includes('rule-permit')) expect(d.outcome).toBe('DENY');
    }
    expect(permits).toBeGreaterThan(40);
  });
});

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
const requestEvent = (r: Request): ScenarioEvent => ({ kind: 'request', t: r.t, seq: r.seq, request: r });
const baseOf = (id: string): Request => {
  const e = MATRIX.find((m) => m.id === id)!.events[0];
  if (e.kind !== 'request') throw new Error('se esperaba una solicitud');
  return e.request;
};

describe('I18 y la diferenciación con ventana', () => {
  it('cambiar de versión no altera las decisiones pasadas; el impacto es una simulación aparte', () => {
    const m01 = baseOf('M01');
    const events: ScenarioEvent[] = [requestEvent(m01), { kind: 'impact-analysis', t: 25, seq: 0, version: 'v2' }, requestEvent({ ...m01, id: 'M01-v2', t: 26 })];
    const run = oracleRun({ id: 'I18', policy: 'v1→v2', events }, BASE);
    const before = run.byRequest.get('M01')!;
    const after = run.byRequest.get('M01-v2')!;
    expect([before.version, before.enforced.suppressedGroups]).toEqual(['v1', 1]);
    expect([after.version, after.enforced.suppressedGroups]).toEqual(['v2', 3]);
    expect(run.impacts[0].pastDecisionsUnchanged).toBe(true);
    // la decisión pasada se reproduce con la política de su versión
    const again = oracleDecide(before.request, mkCtx(POLICY_V1));
    expect([again.outcome, again.reasons]).toEqual([before.outcome, before.reasons]);
  });

  it('A.14 ventana semiabierta 0 ≤ t − t_Q < 30: a 29 se bloquea y a 30 ya no', () => {
    const total = (id: string, t: number, predicates: { col: ColumnRef; op: 'neq'; value: string }[] = []): Request => ({ ...aggSilver([], predicates), id, t, seq: 0 });
    const cali = [{ col: ref(SC, 'ciudad'), op: 'neq' as const, value: 'Cali' }];
    for (const [gap, blocked] of [[29, true], [30, false]] as const) {
      const run = oracleRun({ id: 'W', policy: 'v1→v2', events: [requestEvent(total('A', 26)), requestEvent(total('B', 26 + gap, cali))] }, BASE);
      expect(run.byRequest.get('A')!.outcome).toBe('PERMIT+O');
      expect(run.byRequest.get('B')!.outcome, `intervalo ${gap}`).toBe(blocked ? 'DENY' : 'PERMIT+O');
      if (blocked) expect(run.byRequest.get('B')!.principal).toBe('differencing-blocked');
    }
  });

  it('con otro sujeto o con otra finalidad no hay diferenciación (limitación declarada)', () => {
    const cali = [{ col: ref(SC, 'ciudad'), op: 'neq' as const, value: 'Cali' }];
    const a: Request = { ...aggSilver([]), id: 'A', t: 26 };
    const b: Request = { ...aggSilver([], cali), id: 'B', t: 26, seq: 1, subject: 'U-ANA', purpose: 'analisis-comercial' };
    const run = oracleRun({ id: 'W2', policy: 'v1→v2', events: [requestEvent(a), requestEvent({ ...b, purpose: 'marketing-directo' })] }, BASE);
    expect(run.byRequest.get('B')!.outcome).toBe('DENY'); // sin permiso para esa finalidad, no por diferenciación
    expect(run.byRequest.get('B')!.principal).not.toBe('differencing-blocked');
  });
});

describe('determinismo y datos inmutables', () => {
  it('dos ejecuciones de la matriz dan exactamente las mismas decisiones y resultados, y los datos de B0 siguen congelados', () => {
    const digest = (): string =>
      JSON.stringify(
        MATRIX.map((m) => {
          const run = oracleRun(m, BASE);
          return [m.id, run.records.map((r) => [r.request.id, r.outcome, r.reasons, r.detail, r.enforced.rows, r.enforced.population, r.enforced.suppressedGroups]), run.impacts, run.lifecycle];
        }),
      );
    expect(digest()).toBe(digest());
    for (const x of [SUBJECT_LIST, ASSET_LIST, TABLES, POLICY_V1, POLICY_V2, HOLDS]) expect(isDeepFrozen(x)).toBe(true);
  });

  it('I3: sin excepciones, ningún documento ni correo en claro sale por resultado, traza, mensajes, auditoría o exportación (500 solicitudes)', () => {
    const rng = createRng(3);
    const leaks = [/9001000/, /\b900100\d{3}\b/, /c0\d@correo/]; // el nombre sí puede salir en claro con P-AUD (auditoria-cumplimiento lo admite)
    let delivered = 0;
    for (let i = 0; i < 500; i++) {
      const t = rng.int(0, 45);
      const ctx = mkCtx(t >= 25 ? POLICY_V2 : POLICY_V1);
      const req = genRequest(rng, `R${i}`, t);
      const d = oracleDecide(req, ctx);
      const e = oracleEnforce(req, d, TABLES, ctx, []);
      if (e.outcome !== 'DENY' && e.rows.length > 0) delivered++;
      for (const [name, text] of Object.entries(e.surfaces)) for (const p of leaks) expect(p.test(text), `${req.operation} ${name}`).toBe(false);
    }
    expect(delivered).toBeGreaterThan(5);
  });

  it('I3 sobre las ejecuciones de la matriz: ninguna superficie de ningún registro contiene documentos ni correos en claro', () => {
    const leaks = [/9001000/, /\b900100\d{3}\b/, /c0\d@correo/];
    let checked = 0;
    for (const m of MATRIX) {
      for (const r of oracleRun(m, BASE).records) {
        for (const [name, text] of Object.entries(r.enforced.surfaces)) for (const p of leaks) expect(p.test(text), `${m.id} ${r.request.id} ${name}`).toBe(false);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });
});
