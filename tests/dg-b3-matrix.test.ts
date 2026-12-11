/**
 * B3 · El oráculo reproduce la matriz normativa (§4.3) y los nombres de regla de la especificación.
 *
 * Independencia (I10, A.6): solo se importan DATOS de `domain/data`, utilidades de B0 y el oráculo. Nada de B1, B2, B4 ni
 * `shape.ts`.
 *
 * DESACUERDOS: una fila de la matriz que contradice el texto normativo NO se adapta en el oráculo: se marca con `it.fails`
 * (la expectativa debe seguir fallando) y se documenta en `DISAGREEMENTS` con la sección citada. Si alguien corrige la
 * matriz o la especificación, `it.fails` pasa a rojo y obliga a retirar la marca.
 */
import { describe, expect, it } from 'vitest';
import { ASSET_LIST, HOLDS, SUBJECT_LIST, TABLES } from '../src/simulations/data-governance/domain/data/scenario';
import { POLICIES, POLICY_V1 } from '../src/simulations/data-governance/domain/data/policies';
import { CONSUMERS, LEAK_PATTERNS, MATRIX, type Expectation, type MatrixCase, type MatrixFacts } from '../src/simulations/data-governance/domain/data/matrix';
import { canonicalStringify } from '../src/simulations/data-governance/domain/util/canonical';
import { isDeepFrozen } from '../src/simulations/data-governance/domain/util/freeze';
import { oracleRun, oracleUnitKey, type OracleBase, type OracleRecord, type OracleRun } from '../src/simulations/data-governance/domain/reference';
import type { Reason, ScenarioEvent } from '../src/simulations/data-governance/domain/types';

const BASE: OracleBase = { subjects: SUBJECT_LIST, assets: ASSET_LIST, tables: TABLES, policies: POLICIES, holds: HOLDS, consumers: CONSUMERS };

/** Filas de la matriz que el oráculo, fiel al texto normativo, NO reproduce. Clave: `caso/solicitud`. */
/** Vacío desde A.14: M09 y M11a se resolvieron (con `*`, D-FINALIDAD elimina columnas en vez de denegar). */
const DISAGREEMENTS: Readonly<Record<string, string>> = {};

const recOf = (run: OracleRun, id: string): OracleRecord => {
  const r = run.byRequest.get(id);
  if (!r) throw new Error(`el oráculo no decidió la solicitud ${id}`);
  return r;
};

const sameSet = (a: readonly string[], b: readonly string[]): void => expect([...a].sort()).toEqual([...b].sort());

function checkFacts(f: MatrixFacts, rec: OracleRecord): void {
  const e = rec.enforced;
  if (f.suppressedGroups !== undefined) expect(e.suppressedGroups, 'grupos suprimidos').toBe(f.suppressedGroups);
  if (f.groups) expect(e.rows.map((r) => [r.ciudad, r.n_clientes, r.n_ventas, r.total]), 'grupos entregados').toEqual(f.groups.map((g) => [...g]));
  if (f.total !== undefined) expect(e.rows[0]?.total, 'total').toBe(f.total);
  if (f.population !== undefined) expect(e.population.length, 'población').toBe(f.population);
  if (f.transformedCells) for (const [col, n] of Object.entries(f.transformedCells)) expect(e.transformedCells[col], `celdas transformadas de ${col}`).toBe(n);
  if (f.firstRow) for (const [col, v] of Object.entries(f.firstRow)) expect(e.rows[0]?.[col], `primera fila · ${col}`).toBe(v);
  if (f.clearColumns) sameSet(e.clearColumns, f.clearColumns);
  if (f.columnsDropped) expect(e.columnsDropped).toEqual([...f.columnsDropped]);
  if (f.hiddenStatsColumns) expect(e.catalogHidden).toEqual([...f.hiddenStatsColumns]);
  if (f.visibleStatsColumns) expect(e.catalogVisible).toEqual([...f.visibleStatsColumns]);
  if (f.watermark !== undefined) expect(e.watermarkPresent).toBe(f.watermark);
  if (f.executedUnits) expect((rec.decision.units ?? []).filter((u) => u.status === 'executed').map(oracleUnitKey)).toEqual([...f.executedUnits]);
  if (f.deferredUnits) expect((rec.decision.units ?? []).filter((u) => u.status === 'deferred').map(oracleUnitKey)).toEqual([...f.deferredUnits]);
  if (f.quarantined) expect(rec.quarantinedAfter).toEqual([...f.quarantined]);
  if (f.order) expect(e.rows.map((r) => r.cliente)).toEqual([...f.order]);
}

function check(x: Expectation, m: MatrixCase, run: OracleRun): void {
  switch (x.kind) {
    case 'decision': {
      const rec = recOf(run, x.request);
      expect(rec.outcome, `resultado de ${x.request}`).toBe(x.outcome);
      if (x.principal) expect(rec.principal, `razón principal de ${x.request}`).toBe(x.principal);
      for (const r of x.reasons ?? []) expect(rec.reasons, `${x.request} debe incluir ${r}`).toContain(r);
      if (x.facts) checkFacts(x.facts, rec);
      return;
    }
    case 'reconstruction': {
      const a = recOf(run, x.minuend).enforced;
      const b = recOf(run, x.subtrahend).enforced;
      expect(Number(a.rows[0].total) - Number(b.rows[0].total)).toBe(x.difference);
      expect(a.population.filter((id) => !b.population.includes(id))).toEqual([x.isolates]);
      expect(b.population.every((id) => a.population.includes(id))).toBe(true);
      return;
    }
    case 'impact': {
      const imp = run.impacts.find((i) => i.at === x.at);
      expect(imp, `análisis de impacto en t=${x.at}`).toBeDefined();
      expect(imp?.entries.map((e) => e.consumer)).toEqual(x.entries.map((e) => e.consumer));
      for (const want of x.entries) {
        const got = imp?.entries.find((e) => e.consumer === want.consumer);
        expect([got?.before, got?.after], want.consumer).toEqual([want.before, want.after]);
        if (want.suppressedBefore !== undefined) expect(got?.suppressedBefore, `${want.consumer} suprimidos antes`).toBe(want.suppressedBefore);
        if (want.suppressedAfter !== undefined) expect(got?.suppressedAfter, `${want.consumer} suprimidos después`).toBe(want.suppressedAfter);
      }
      expect(imp?.pastDecisionsUnchanged).toBe(x.pastDecisionsUnchanged);
      return;
    }
    case 'no-leak': {
      const s = recOf(run, x.request).enforced.surfaces;
      for (const surface of x.surfaces) {
        const text = surface === 'result' ? s.result : surface === 'trace' ? s.trace : surface === 'messages' ? s.messages : surface === 'audit' ? s.audit : s.export;
        for (const p of LEAK_PATTERNS) expect(p.test(text), `${m.id}: ${surface} contiene ${p}`).toBe(false);
      }
      return;
    }
    case 'policy-hash-stable': {
      const reference = canonicalStringify(run.policyAt(x.ticks[0]));
      for (const t of x.ticks) expect(canonicalStringify(run.policyAt(t)), `política en t=${t}`).toBe(reference);
      expect(isDeepFrozen(run.policyAt(x.ticks[0]))).toBe(true);
      // y es exactamente la versión v1 de los datos, antes, durante y después de la excepción (I5)
      expect(reference).toBe(canonicalStringify(POLICY_V1));
      return;
    }
    case 'lifecycle': {
      const lc = run.lifecycle.find((l) => l.at === x.at);
      expect(lc, `ejecución del ciclo de vida en t=${x.at}`).toBeDefined();
      if (x.facts.executedUnits) expect(lc?.executedUnits).toEqual([...x.facts.executedUnits]);
      if (x.facts.deferredUnits) expect(lc?.deferredUnits).toEqual([...x.facts.deferredUnits]);
      if (x.facts.quarantined) expect(lc?.quarantined).toEqual([...x.facts.quarantined]);
      return;
    }
    default:
      throw new Error('expectativa desconocida');
  }
}

const label = (x: Expectation): string => {
  switch (x.kind) {
    case 'decision':
      return `decisión ${x.request}: ${x.outcome}${x.principal ? ` · principal ${x.principal}` : ''}`;
    case 'reconstruction':
      return `reconstrucción ${x.minuend} − ${x.subtrahend} = ${x.difference} (aísla ${x.isolates})`;
    case 'impact':
      return `impacto en t=${x.at}`;
    case 'no-leak':
      return `sin fugas en ${x.request} (${x.surfaces.join(', ')})`;
    case 'policy-hash-stable':
      return `hash de política estable en ${x.ticks.join(', ')}`;
    case 'lifecycle':
      return `ciclo de vida en t=${x.at}`;
    default:
      return 'expectativa';
  }
};

describe('oráculo · matriz normativa §4.3 (cada fila en su propia configuración)', () => {
  for (const m of MATRIX) {
    describe(`${m.id} · ${m.title}`, () => {
      const run = oracleRun(m, BASE);
      for (const x of m.expect) {
        const key = x.kind === 'decision' ? `${m.id}/${x.request}` : '';
        const t = key && DISAGREEMENTS[key] ? it.fails : it;
        t(label(x), () => check(x, m, run));
      }
    });
  }
});

describe('A.16: obligation-unfulfillable solo si la combinación habría permitido', () => {
  it('M18: las razones son exactamente {exception-permit, indirect-use}, con indirect-use principal', () => {
    const rec = recOf(oracleRun(MATRIX.find((m) => m.id === 'M18')!, BASE), 'M18');
    expect(rec.outcome).toBe('DENY');
    expect(rec.principal).toBe('indirect-use');
    expect([...rec.reasons].sort()).toEqual(['exception-permit', 'indirect-use']);
  });
});

describe('A.15: resoluciones de la prueba tripartita', () => {
  const caseOf = (id: string) => MATRIX.find((m) => m.id === id)!;
  const SV = 'silver.ventas';
  const ana = (id: string, t: number, seq: number, shape: Extract<ScenarioEvent, { kind: 'request' }>['request'] extends infer R ? (R extends { shape: infer S } ? S : never) : never, op: 'read' | 'read-aggregate'): ScenarioEvent => ({
    kind: 'request', t, seq, request: { id, t, seq, subject: 'U-ANA', purpose: 'analisis-comercial', pep: 'p', operation: op, shape },
  });

  it('1. razones secundarias: M13b principal default-deny; M14 principal rule-permit; todo diferido: legal-hold', () => {
    const m13 = oracleRun(caseOf('M13'), BASE);
    expect(recOf(m13, 'M13b').reasons).toEqual(expect.arrayContaining(['exception-expired', 'default-deny']));
    expect(recOf(m13, 'M13b').principal).toBe('default-deny');
    const m14 = recOf(oracleRun(caseOf('M14'), BASE), 'M14');
    expect(m14.reasons).toContain('legal-hold');
    expect(m14.principal).toBe('rule-permit');
    expect(recOf(oracleRun(caseOf('M13'), BASE), 'M13c').principal).toBe('rule-deny');
  });

  it('2. catalog-view: `columns` lista todas las del activo y las estadísticas ocultas van como `stats: null`', () => {
    const e = recOf(oracleRun(caseOf('M22'), BASE), 'M22').enforced;
    expect(e.columns).toHaveLength(8);
    expect(e.catalogStats?.every((s) => s.stats === null)).toBe(true);
    const e2 = recOf(oracleRun(caseOf('M22b'), BASE), 'M22b').enforced;
    expect(e2.columns).toHaveLength(8);
    expect(e2.catalogStats?.filter((s) => s.stats !== null).map((s) => s.column)).toEqual(['ciudad', 'rango_edad', 'segmento']);
  });

  it('3. usar una columna que project-only elimina (filtro o medida) da DENY con obligation-unfulfillable', () => {
    const filtered = ana('X', 1, 0, { source: [SV], projection: 'all', predicates: [{ col: { asset: SV, column: 'cliente' }, op: 'eq', value: 'C01' }] }, 'read');
    const rec = recOf(oracleRun({ id: 'X', policy: 'v1', events: [filtered] }, BASE), 'X');
    expect(rec.outcome).toBe('DENY');
    expect(rec.reasons).toContain('obligation-unfulfillable');
    // control: sin el filtro, la misma lectura se permite
    const ok = ana('X', 1, 0, { source: [SV], projection: 'all', predicates: [] }, 'read');
    expect(recOf(oracleRun({ id: 'X', policy: 'v1', events: [ok] }, BASE), 'X').outcome).toBe('PERMIT+O');
  });

  it('4. el historial recibe respuestas sin suppress-small-groups: una lectura previa habilita el bloqueo posterior', () => {
    const cali = [{ col: { asset: 'silver.clientes', column: 'ciudad' }, op: 'neq' as const, value: 'Cali' }];
    const agg = { source: [SV, 'silver.clientes'], projection: [], predicates: cali, join: { left: { asset: SV, column: 'cliente' }, right: { asset: 'silver.clientes', column: 'cliente' } }, aggregate: { groupBy: [], measures: [{ fn: 'sum' as const, col: { asset: SV, column: 'importe' }, as: 'total' }] } };
    const first = ana('A', 26, 0, { source: [SV], projection: 'all', predicates: [] }, 'read'); // P-ANA-VENTAS: sin supresión
    const run = oracleRun({ id: 'X', policy: 'v1→v2', events: [first, ana('B', 26, 1, agg, 'read-aggregate')] }, BASE);
    expect(recOf(run, 'A').outcome).toBe('PERMIT+O');
    expect(recOf(run, 'A').enforced.population).toHaveLength(8);
    expect(recOf(run, 'B').outcome).toBe('DENY');
    expect(recOf(run, 'B').principal).toBe('differencing-blocked');
  });
});

describe('A.14: resoluciones', () => {
  const m09 = MATRIX.find((m) => m.id === 'M09')!;
  const read = (cols: 'all' | string[], purpose: 'operacion-plataforma' | 'analisis-comercial' = 'operacion-plataforma'): ScenarioEvent => ({
    kind: 'request', t: 3, seq: 1,
    request: { id: 'X', t: 3, seq: 1, subject: 'U-ENG', purpose, pep: 'pep-app', operation: 'read', shape: { source: ['bronze.clientes'], projection: cols === 'all' ? 'all' : cols.map((c) => ({ asset: 'bronze.clientes', column: c })), predicates: [] } },
  });
  const g1 = m09.events[0];
  const runX = (e: ScenarioEvent): OracleRecord => recOf(oracleRun({ id: 'X', policy: 'v1', events: [g1, e] }, BASE), 'X');

  it('1. con `*`, D-FINALIDAD no deniega: la columna vetada va a columnsDropped (M09)', () => {
    const rec = recOf(oracleRun(m09, BASE), 'M09');
    expect(rec.outcome).toBe('PERMIT+O');
    expect(rec.enforced.columnsDropped).toEqual(['consentimiento_marketing']);
    expect(rec.enforced.columns).not.toContain('consentimiento_marketing');
    expect(rec.detail.some((r: Reason) => r.code === 'rule-deny')).toBe(false);
  });

  it('1. con columnas explícitas, D-FINALIDAD sí deniega', () => {
    const rec = runX(read(['cliente', 'consentimiento_marketing']));
    expect(rec.outcome).toBe('DENY');
    expect(rec.principal).toBe('rule-deny');
  });

  it("3. mask(total) devuelve '████'", () => {
    const rec = recOf(oracleRun(m09, BASE), 'M09');
    expect(rec.enforced.rows[0]).toMatchObject({ nombre: '████', documento: '████', correo: '████' });
  });

  it('4. una columna ≥ confidencial sin finalidades no admite ninguna (falla cerrado)', () => {
    const assets = ASSET_LIST.map((a) => (a.id === 'silver.clientes' ? { ...a, columns: a.columns.map((c) => (c.id === 'segmento' ? { ...c, classification: 'confidencial' as const, purposes: [] } : c)) } : a));
    const ev: ScenarioEvent = { kind: 'request', t: 1, seq: 0, request: { id: 'X', t: 1, seq: 0, subject: 'U-SCI', purpose: 'modelado-analitico', pep: 'p', operation: 'read', shape: { source: ['silver.clientes'], projection: [{ asset: 'silver.clientes', column: 'segmento' }], predicates: [] } } };
    const rec = recOf(oracleRun({ id: 'X', policy: 'v1', events: [ev] }, { ...BASE, assets }), 'X');
    expect(rec.outcome).toBe('DENY');
    expect(rec.principal).toBe('rule-deny');
  });

  it('5. columna explícita fuera de project-only: obligation-unfulfillable (no out-of-scope)', () => {
    const ev: ScenarioEvent = { kind: 'request', t: 1, seq: 0, request: { id: 'X', t: 1, seq: 0, subject: 'U-SCI', purpose: 'modelado-analitico', pep: 'p', operation: 'read', shape: { source: ['silver.clientes'], projection: [{ asset: 'silver.clientes', column: 'consentimiento_marketing' }], predicates: [] } } };
    const rec = recOf(oracleRun({ id: 'X', policy: 'v1', events: [ev] }, BASE), 'X');
    expect(rec.outcome).toBe('DENY');
    expect(rec.reasons).toContain('obligation-unfulfillable');
    expect(rec.reasons).not.toContain('out-of-scope');
  });

  it('6. supresión sin unidades ejecutables: DENY con legal-hold principal y `units` conservadas', () => {
    const hold = { id: 'H-X', assets: ['silver.ventas'], dataSubjects: ['C05'], from: 0, reason: 'x' };
    const ev: ScenarioEvent = { kind: 'request', t: 5, seq: 0, request: { id: 'X', t: 5, seq: 0, subject: 'U-STW', purpose: 'atencion-titular', pep: 'p', operation: 'delete', dataSubject: 'C05', assets: ['silver.ventas'] } };
    const rec = recOf(oracleRun({ id: 'X', policy: 'v1', events: [ev] }, { ...BASE, holds: [hold] }), 'X');
    expect(rec.outcome).toBe('DENY');
    expect(rec.principal).toBe('legal-hold');
    expect(rec.decision.units?.map(oracleUnitKey)).toEqual(['silver.ventas:C05:fila']);
  });
});

describe('nombres de regla citados por el texto de §4.3', () => {
  const want: readonly (readonly [string, string, readonly Partial<Reason>[]])[] = [
    ['M01', 'M01', [{ code: 'rule-permit', ruleId: 'P-ANA-AGG' }]],
    ['M03', 'M03', [{ code: 'rule-deny', ruleId: 'D-FINALIDAD', column: 'correo' }]],
    ['M05', 'M05', [{ code: 'rule-permit', ruleId: 'P-AUD' }]],
    ['M07', 'M07', [{ code: 'missing-grant' }]],
    ['M10', 'M10', [{ code: 'grant-expired', grantId: 'G1' }]],
    ['M12', 'M12', [{ code: 'structural-deny', ruleId: 'D-GOLD-RESTRINGIDO', column: 'correo' }]],
    ['M13', 'M13a', [{ code: 'exception-permit', exceptionId: 'EX-01' }]],
    ['M13', 'M13c', [{ code: 'out-of-scope', exceptionId: 'EX-01' }]],
    ['M16', 'M16', [{ code: 'indirect-use', usage: 'filter', column: 'documento' }]],
    ['M17a', 'M17a', [{ code: 'indirect-use', usage: 'join', column: 'documento' }]],
    ['M17b', 'M17b', [{ code: 'rule-permit', ruleId: 'P-ANA-AGG-SILVER' }]],
    ['M18', 'M18', [{ code: 'indirect-use', usage: 'sort', column: 'correo' }]],
    ['M21', 'M21', [{ code: 'indeterminate', attribute: 'area' }]],
    ['M26', 'M26-con-rol', [{ code: 'rule-permit', ruleId: 'P-CUS' }]],
    ['M06', 'M06', [{ code: 'obligation-incompatible' }]],
    ['M14', 'M14', [{ code: 'legal-hold', ruleId: 'D-HOLD', holdId: 'H-01' }]],
    ['M12b', 'M12b', [{ code: 'exception-rejected', ruleId: 'D-GOLD-RESTRINGIDO' }]],
  ];
  for (const [caseId, reqId, details] of want) {
    it(`${reqId}`, () => {
      const rec = recOf(oracleRun(MATRIX.find((m) => m.id === caseId)!, BASE), reqId);
      for (const d of details) expect(rec.detail, reqId).toContainEqual(expect.objectContaining(d));
    });
  }

  it('M08 y M27: la aprobación fallida no crea autorización y M09 sí la crea con su aprobador', () => {
    expect(oracleRun(MATRIX.find((m) => m.id === 'M08')!, BASE).grants).toHaveLength(0);
    expect(oracleRun(MATRIX.find((m) => m.id === 'M27')!, BASE).grants).toHaveLength(0);
    const g = oracleRun(MATRIX.find((m) => m.id === 'M09')!, BASE).grants;
    expect(g.map((x) => [x.id, x.approvedBy, x.approvedAt])).toEqual([['G1', 'U-OWN', 2]]);
    expect(oracleRun(MATRIX.find((m) => m.id === 'M12b')!, BASE).exceptions).toHaveLength(0);
  });

  it('M13: la excepción vive solo en [10, 15) y nace con v1', () => {
    const run = oracleRun(MATRIX.find((m) => m.id === 'M13')!, BASE);
    expect(run.exceptions.map((e) => [e.id, e.approvedBy, e.createdUnder])).toEqual([['EX-01', 'U-OWN', 'v1']]);
  });

  it('M14: C05 queda en cuarentena en t=20 y libre en t=30; sus contactos se borraron de las tres copias', () => {
    const run = oracleRun(MATRIX.find((m) => m.id === 'M14')!, BASE);
    expect(recOf(run, 'M14').quarantinedAfter).toEqual(['C05']);
    expect(run.quarantined).toEqual([]);
    const silver = run.tables.find((t) => t.asset === 'silver.clientes')!.rows;
    expect(silver.some((r) => r.cliente === 'C05')).toBe(false); // el `resto` también se ejecutó en t=30
    expect(run.tables.find((t) => t.asset === 'silver.ventas')!.rows.some((r) => r.cliente === 'C05')).toBe(false);
  });
});
