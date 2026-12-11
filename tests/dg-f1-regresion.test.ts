/**
 * R1 · pruebas de regresión del MOTOR (A.18). Cada bloque reproduce un hallazgo de la revisión R1 (los guiones de `scratchpad/r1`)
 * y comprueba el comportamiento normativo en el motor y, cuando procede, su acuerdo con el oráculo independiente.
 *
 *   R1-1  supresión denegada (sin permiso) no planifica unidades         R1-6  diferenciación con el mismo (t, seq)
 *   R1-2  exposición de una agregación = proyección ∪ groupBy            R1-7  redact-metadata y D-FINALIDAD
 *   R1-3  alcance de la autorización G (columnas efectivas, uso indirecto) R1-8  `indeterminate` prevalece sobre `condition-false`
 *   R1-4  conservación sobre el titular, aunque no se nombre el activo   R1-9  I18 con decisiones reevaluadas
 *   R1-5  catálogo de Gold por linaje y con grupos de al menos k          R1-10 auditoría del ciclo de vida con el titular seudonimizado
 */
import { describe, expect, it } from 'vitest';
import { ASSETS, POLICY_V1, SUBJECTS, SUBJECT_LIST, type ScenarioEvent } from '../src/simulations/data-governance/domain';
import { runScenario } from '../src/simulations/data-governance/domain';
import { clearColumnsFor as engineClear } from '../src/simulations/data-governance/domain/policy';
import { clearColumnsFor as oracleClear, oracleDecide } from '../src/simulations/data-governance/domain/reference';
import { disagreements, runEngine } from './dg-bint-support';

type Extra = Record<string, unknown>;
const ev = (id: string, t: number, seq: number, subject: string, purpose: string | null, extra: Extra, pep = 'pep-app'): ScenarioEvent =>
  ({ kind: 'request', t, seq, request: { id, t, seq, subject, purpose, pep, ...extra } }) as ScenarioEvent;
const del = (id: string, t: number, subject: string, dataSubject: string, assets: string[], seq = 0): ScenarioEvent =>
  ev(id, t, seq, subject, 'atencion-titular', { operation: 'delete', dataSubject, assets }, 'pep-ciclo-vida');
const cat = (id: string, t: number, subject: string, asset: string, purpose: string | null = null, seq = 0): ScenarioEvent => ev(id, t, seq, subject, purpose, { operation: 'catalog-view', asset });
const read = (id: string, t: number, subject: string, purpose: string, shape: Extra, operation = 'read', seq = 0): ScenarioEvent => ev(id, t, seq, subject, purpose, { operation, shape });
const ref = (asset: string, column: string) => ({ asset, column });
const rowsOf = (run: ReturnType<typeof runEngine>, asset: string) => run.state.lifecycle.tables.find((t) => t.asset === asset)?.rows ?? [];
const codes = (run: ReturnType<typeof runEngine>, id: string) => run.requests[id].decision.reasons.map((r) => r.code);

describe('R1-1 · una supresión denegada no planifica unidades', () => {
  const events = [
    del('X', 20, SUBJECTS.analyst, 'C05', ['ventas.*', 'bronze.ventas', 'silver.ventas']),
    { kind: 'lift-hold', t: 30, seq: 0, holdId: 'H-01' } as ScenarioEvent,
    { kind: 'lifecycle-run', t: 30, seq: 1 } as ScenarioEvent,
  ];

  it('sin P-SUPRESION (U-ANA) y con H-01: DENY default-deny, sin unidades, sin cuarentena y sin supresión al levantar la conservación', () => {
    const run = runEngine({ events });
    const d = run.requests.X.decision;
    expect(d.outcome).toBe('DENY');
    expect(d.reasons[0].code).toBe('default-deny');
    expect(d.units).toBeUndefined();
    expect(run.evidence.X.quarantinedAfter).toEqual([]);
    expect(run.lifecycle.units).toEqual([]);
    expect(rowsOf(run, ASSETS.silverVentas).filter((r) => r.cliente === 'C05')).toHaveLength(1); // antes: 0 (se suprimía al levantar H-01)
    expect(run.contradictions).toEqual([]);
    expect(disagreements(events, 'R1-1 A')).toEqual([]);
  });

  it('con permiso y todo diferido: DENY con razón principal legal-hold y las unidades se programan (A.14)', () => {
    const e = [del('Z', 20, SUBJECTS.steward, 'C05', ['ventas.*', 'bronze.ventas', 'silver.ventas']), ...events.slice(1)];
    const run = runEngine({ events: e });
    const d = run.requests.Z.decision;
    expect(d.outcome).toBe('DENY');
    expect(d.reasons[0].code).toBe('legal-hold');
    expect(d.units?.map((u) => u.status)).toEqual(['deferred', 'deferred', 'deferred']);
    expect(run.evidence.Z.quarantinedAfter).toEqual(['C05']); // diferido: en cuarentena hasta que se levante H-01
    expect(rowsOf(run, ASSETS.silverVentas).filter((r) => r.cliente === 'C05')).toHaveLength(0); // y se ejecuta tras lift-hold + lifecycle-run
    expect(disagreements(e, 'R1-1 Z')).toEqual([]);
  });

  it('un DENY sin permiso nunca lleva unidades, con o sin conservación y con cualquier alcance', () => {
    const others = [SUBJECTS.owner, SUBJECTS.engineer, SUBJECTS.auditor, SUBJECTS.custodian];
    for (const s of others) for (const t of [5, 20]) {
      const run = runEngine({ events: [del('D', t, s, 'C05', ['ventas.*']), del('E', t, s, 'C01', ['crm.*', 'silver.*'], 1)] });
      for (const id of ['D', 'E']) {
        expect(run.requests[id].decision.outcome, `${s} t=${t}`).toBe('DENY');
        expect(run.requests[id].decision.units, `${s} t=${t} ${id}`).toBeUndefined();
      }
      expect(run.lifecycle.units).toEqual([]);
    }
  });
});

describe('R1-4 · la conservación sobre el titular difiere `resto` aunque no se nombre el activo retenido', () => {
  const events = [del('Y', 20, SUBJECTS.steward, 'C05', ['crm.clientes'])];
  it('el steward suprime solo crm.clientes con H-01 (sobre ventas): contacto se ejecuta, resto se difiere y no hay contradicción', () => {
    const run = runEngine({ events });
    const d = run.requests.Y.decision;
    expect(d.outcome).toBe('PERMIT+O');
    expect(d.units?.map((u) => `${u.status}:${u.columns === 'row' ? 'fila' : u.columns.length}`)).toEqual(['executed:3', 'deferred:5']);
    expect(d.units?.[1].holdId).toBe('H-01');
    expect(run.contradictions).toEqual([]); // antes: suppressed-and-held (falso positivo del incidente 8)
    expect(run.evidence.Y.quarantinedAfter).toEqual(['C05']);
    expect(rowsOf(run, ASSETS.crmClientes).filter((r) => r.cliente === 'C05')).toHaveLength(1); // la fila sigue, solo se borró el contacto
    expect(disagreements(events, 'R1-4')).toEqual([]);
  });
  it('sin conservación en vigor (t < 18) se ejecuta todo', () => {
    const run = runEngine({ events: [del('Y0', 10, SUBJECTS.steward, 'C05', ['crm.clientes'])] });
    expect(run.requests.Y0.decision.units?.map((u) => u.status)).toEqual(['executed', 'executed']);
    expect(run.requests.Y0.decision.outcome).toBe('PERMIT');
  });
});

describe('R1-2 · en una agregación la exposición es la proyección ∪ groupBy', () => {
  const CC = ASSETS.crmClientes;
  const mk = (id: string, projection: unknown, groupBy: string[]) =>
    read(id, 1, SUBJECTS.custodian, 'operacion-plataforma', { source: [CC], projection, predicates: [], aggregate: { groupBy: groupBy.map((c) => ref(CC, c)), measures: [{ fn: 'count', as: 'n' }] } });
  const proj = (...c: string[]) => c.map((x) => ref(CC, x));
  const events = [
    mk('P-CLIENTE', proj('cliente'), ['cliente', 'consentimiento_marketing']),
    mk('P-VACIA', [], ['cliente', 'consentimiento_marketing']),
    mk('P-AMBAS', proj('cliente', 'consentimiento_marketing'), ['cliente', 'consentimiento_marketing']),
    mk('P-COMODIN', 'all', ['cliente', 'consentimiento_marketing']),
    mk('P-SOLO-PROY', proj('consentimiento_marketing'), ['cliente']),
    mk('P-LIMPIA', proj('cliente'), ['cliente', 'ciudad']),
  ];
  const run = runEngine({ events });

  it('una columna vetada en groupBy deniega por D-FINALIDAD aunque la proyección no la nombre (antes se colaba)', () => {
    for (const id of ['P-CLIENTE', 'P-VACIA', 'P-AMBAS', 'P-COMODIN']) {
      expect(run.requests[id].decision.outcome, id).toBe('DENY');
      expect(run.requests[id].decision.reasons.find((r) => r.code === 'rule-deny')?.column, id).toBe('consentimiento_marketing');
      expect(run.requests[id].delivered, id).toBeNull();
    }
  });
  it('la proyección también cuenta: una columna vetada solo en la proyección deniega', () => {
    expect(run.requests['P-SOLO-PROY'].decision.outcome).toBe('DENY');
  });
  it('sin columnas vetadas se permite y entrega la agrupación', () => {
    expect(run.requests['P-LIMPIA'].decision.outcome).not.toBe('DENY');
    expect(run.requests['P-LIMPIA'].delivered?.rows.length).toBe(8);
  });
  it('el oráculo coincide en cada una', () => {
    expect(disagreements(events, 'R1-2')).toEqual([]);
    for (const id of ['P-CLIENTE', 'P-VACIA', 'P-AMBAS', 'P-COMODIN']) {
      const o = oracleDecide(run.evidence[id].request, { ...run.state.context, decisions: {} });
      expect(o.outcome, id).toBe('DENY');
    }
  });
});

describe('R1-3 · el alcance de la autorización G acota las columnas efectivas y el uso indirecto', () => {
  const BC = ASSETS.bronzeClientes;
  const draft = { id: 'GN', requestedBy: SUBJECTS.engineer, scope: { subjects: [SUBJECTS.engineer], operations: ['read'], resources: [{ assets: [BC], columns: ['cliente', 'ciudad'] }], purposes: ['operacion-plataforma'] }, validity: { from: 2, to: 20 } };
  const shape = (extra: Extra = {}) => ({ source: [BC], projection: [ref(BC, 'cliente'), ref(BC, 'ciudad')], predicates: [], ...extra });
  const events = [
    ev('AP', 2, 0, SUBJECTS.owner, null, { operation: 'grant-approve', target: { kind: 'grant', draft } }),
    read('COMODIN', 3, SUBJECTS.engineer, 'operacion-plataforma', { source: [BC], projection: 'all', predicates: [] }),
    read('FILTRO', 3, SUBJECTS.engineer, 'operacion-plataforma', shape({ predicates: [{ col: ref(BC, 'consentimiento_marketing'), op: 'eq', value: true }] })),
    read('ORDEN', 3, SUBJECTS.engineer, 'operacion-plataforma', shape({ sort: [ref(BC, 'rango_edad')] })),
    read('DENTRO', 3, SUBJECTS.engineer, 'operacion-plataforma', shape({ predicates: [{ col: ref(BC, 'ciudad'), op: 'eq', value: 'Bogotá' }], sort: [ref(BC, 'cliente')] })),
    cat('CAT', 3, SUBJECTS.engineer, BC),
  ];
  const run = runEngine({ events });

  it('con `*` solo se entregan las columnas de G (antes: las 7 no enmascaradas del activo)', () => {
    expect(run.requests.COMODIN.decision.outcome).toBe('PERMIT+O');
    expect(run.requests.COMODIN.delivered?.columns).toEqual(['cliente', 'ciudad']);
    expect(run.requests.COMODIN.decision.derivedProjection).toEqual(['cliente', 'ciudad']);
  });
  it('filtrar u ordenar por una columna fuera de G es uso indirecto', () => {
    for (const id of ['FILTRO', 'ORDEN']) {
      expect(run.requests[id].decision.outcome, id).toBe('DENY');
      expect(codes(run, id)[0], id).toBe('indirect-use');
    }
  });
  it('filtrar y ordenar por columnas de G sigue permitido', () => {
    expect(run.requests.DENTRO.decision.outcome).toBe('PERMIT+O');
    expect(run.requests.DENTRO.delivered?.rows.map((r) => r.cliente)).toEqual(['C01', 'C03', 'C04', 'C06']);
  });
  it('el catálogo solo muestra en claro las columnas de G', () => {
    expect(run.requests.CAT.delivered?.catalog?.filter((c) => c.stats !== null).map((c) => c.column)).toEqual(['cliente', 'ciudad']);
  });
  it('clearColumnsFor del motor y del oráculo coinciden con G', () => {
    const ctx = { ...run.state.context, decisions: {} };
    expect(engineClear(SUBJECTS.engineer, BC, ctx, 3)).toEqual(['cliente', 'ciudad']);
    expect(oracleClear(SUBJECTS.engineer, BC, ctx, 3)).toEqual(['cliente', 'ciudad']);
  });
  it('el oráculo coincide en todo el guion', () => {
    expect(disagreements(events, 'R1-3')).toEqual([]);
  });
});

describe('R1-5 · el catálogo de Gold sale del linaje vigente y solo con grupos de al menos k titulares', () => {
  const GOLD = ASSETS.goldVentasCiudad;
  const stats = (run: ReturnType<typeof runEngine>, id: string) => Object.fromEntries((run.requests[id].delivered?.catalog ?? []).map((c) => [c.column, c.stats && { distinct: c.stats.distinct, min: c.stats.min, max: c.stats.max }]));

  it('M23 sigue PERMIT sin obligaciones y Cali (1 titular < k = 3) no aparece en las estadísticas', () => {
    const run = runEngine({ events: [cat('G1', 1, SUBJECTS.analyst, GOLD)] });
    expect(run.requests.G1.decision.outcome).toBe('PERMIT');
    expect(run.requests.G1.decision.obligations).toEqual([]);
    expect(run.requests.G1.delivered?.effects).toEqual([]);
    const s = stats(run, 'G1');
    expect(s.ciudad).toEqual({ distinct: 2, min: 'Bogotá', max: 'Medellín' });
    expect(s.n_clientes).toEqual({ distinct: 2, min: 3, max: 4 }); // antes: min 1 (delataba el grupo pequeño)
  });

  it('tras una supresión las estadísticas se recalculan (no se usa el valor almacenado) y un grupo que cae bajo k desaparece', () => {
    const events = [
      cat('ANTES', 1, SUBJECTS.analyst, GOLD),
      del('DEL-C01', 2, SUBJECTS.steward, 'C01', ['crm.*', 'ventas.*', 'bronze.*', 'silver.*']),
      cat('TRAS-1', 3, SUBJECTS.analyst, GOLD),
      del('DEL-C08', 4, SUBJECTS.steward, 'C08', ['crm.*', 'ventas.*', 'bronze.*', 'silver.*']),
      cat('TRAS-2', 5, SUBJECTS.analyst, GOLD),
    ];
    const run = runEngine({ events });
    expect(stats(run, 'ANTES').n_clientes).toEqual({ distinct: 2, min: 3, max: 4 });
    expect(stats(run, 'TRAS-1').n_clientes).toEqual({ distinct: 1, min: 3, max: 3 }); // Bogotá 4 → 3; antes seguía 4
    expect(stats(run, 'TRAS-1').total).toEqual({ distinct: 2, min: 485_000, max: 1_100_000 });
    expect(stats(run, 'TRAS-2').ciudad).toEqual({ distinct: 1, min: 'Bogotá', max: 'Bogotá' }); // Medellín 3 → 2 < k
    expect(disagreements(events, 'R1-5')).toEqual([]);
  });

  it('con la política v2 (k = 5) ningún grupo alcanza el umbral y las estadísticas quedan vacías', () => {
    const run = runEngine({ events: [cat('G2', 30, SUBJECTS.analyst, GOLD)] });
    expect(stats(run, 'G2').ciudad).toEqual({ distinct: 0, min: null, max: null });
    expect(disagreements([cat('G2', 30, SUBJECTS.analyst, GOLD)], 'R1-5 v2')).toEqual([]);
  });

  it('un activo sin linaje (gold.segmentos_modelo) conserva sus estadísticas almacenadas', () => {
    const run = runEngine({ events: [cat('S1', 1, SUBJECTS.analyst, ASSETS.goldSegmentos)] });
    expect(stats(run, 'S1').puntaje).toEqual({ distinct: 8, min: 40, max: 90 });
  });
});

describe('R1-6 · la diferenciación cuenta toda respuesta ya procesada, aunque comparta (t, seq)', () => {
  const SV = ASSETS.silverVentas;
  const SC = ASSETS.silverClientes;
  const shape = (predicates: unknown[]) => ({
    source: [SV, SC], projection: [], predicates,
    join: { left: ref(SV, 'cliente'), right: ref(SC, 'cliente') },
    aggregate: { groupBy: [], measures: [{ fn: 'sum', col: ref(SV, 'importe'), as: 'total' }] },
  });
  const noCali = [{ col: ref(SC, 'ciudad'), op: 'neq', value: 'Cali' }];
  const q = (id: string, seq: number, predicates: unknown[]) => read(id, 26, SUBJECTS.analyst, 'analisis-comercial', shape(predicates), 'read-aggregate', seq);

  for (const seqB of [1, 0]) {
    it(`(t, seq) ${seqB === 0 ? 'iguales' : 'distintos'}: la segunda consulta se bloquea por diferenciación`, () => {
      const events = [q('A', 0, []), q('B', seqB, noCali)];
      const run = runEngine({ events });
      expect(run.requests.A.decision.outcome).toBe('PERMIT+O');
      expect(run.requests.B.decision.outcome).toBe('DENY');
      expect(run.requests.B.decision.reasons[0].code).toBe('differencing-blocked');
      expect(run.requests.B.delivered).toBeNull();
      expect(disagreements(events, `R1-6 seq ${seqB}`)).toEqual([]);
    });
  }
  it('la propia respuesta no se compara consigo misma (mismo requestId reprocesado)', () => {
    const run = runEngine({ events: [q('A', 0, [])] });
    expect(run.requests.A.decision.outcome).toBe('PERMIT+O');
  });
});

describe('R1-7 · redact-metadata también oculta las columnas que D-FINALIDAD veta para la finalidad de la solicitud', () => {
  const SC = ASSETS.silverClientes;
  const visible = (run: ReturnType<typeof runEngine>, id: string) => (run.requests[id].delivered?.catalog ?? []).filter((c) => c.stats !== null).map((c) => c.column);
  const events = [
    cat('SIN', 1, SUBJECTS.auditor, SC, null),
    cat('AUD', 1, SUBJECTS.auditor, SC, 'auditoria-cumplimiento', 1),
    cat('COM', 1, SUBJECTS.auditor, SC, 'analisis-comercial', 2),
  ];
  const run = runEngine({ events });
  it('sin finalidad se ocultan las columnas sensibles aunque el permiso las dé en claro (antes: nombre y consentimiento visibles)', () => {
    expect(visible(run, 'SIN')).toEqual(['cliente', 'ciudad', 'rango_edad', 'segmento']);
  });
  it('con una finalidad que las admite se ven; con otra que no, se ocultan', () => {
    expect(visible(run, 'AUD')).toEqual(['cliente', 'nombre', 'ciudad', 'rango_edad', 'segmento', 'consentimiento_marketing']);
    expect(visible(run, 'COM')).toEqual(['cliente', 'ciudad', 'rango_edad', 'segmento']);
  });
  it('clearColumnsFor con finalidad: motor y oráculo coinciden; sin finalidad (undefined) no hay veto', () => {
    const ctx = { ...run.state.context, decisions: {} };
    for (const purpose of [null, 'auditoria-cumplimiento', 'analisis-comercial', undefined] as const) {
      expect(engineClear(SUBJECTS.auditor, SC, ctx, 1, purpose), String(purpose)).toEqual(oracleClear(SUBJECTS.auditor, SC, ctx, 1, purpose));
    }
    expect(engineClear(SUBJECTS.auditor, SC, ctx, 1)).toContain('nombre');
  });
  it('el efecto redact-metadata cuenta las columnas ocultas y el oráculo coincide', () => {
    expect(run.requests.SIN.delivered?.effects).toEqual([{ kind: 'redact-metadata', count: 4 }]);
    expect(disagreements(events, 'R1-7')).toEqual([]);
  });
});

describe('R1-8 · `indeterminate` prevalece sobre `condition-false`', () => {
  const target = { roles: ['analyst'], operations: ['read'], resources: [{ assets: ['silver.ventas'], columns: '*' }], purposes: ['analisis-comercial'] };
  const permit = (id: string, condition: unknown) => ({ id, effect: 'permit', structural: false, exceptionable: false, description: '', target, condition, obligations: [] });
  const policy = { ...POLICY_V1, rules: [permit('P-X1', { kind: 'attr-eq', attr: 'formacion_privacidad', value: true }), permit('P-X2', { kind: 'attr-eq', attr: 'area', value: 'comercial' }), ...POLICY_V1.rules.filter((r) => r.effect === 'deny')] };
  const subjects = [...SUBJECT_LIST, { id: 'U-X', label: 'X', roles: ['analyst'], attributes: { formacion_privacidad: false } }];
  const request = { id: 'R', t: 1, seq: 0, subject: 'U-X', purpose: 'analisis-comercial', pep: 'pep-app', operation: 'read', shape: { source: ['silver.ventas'], projection: [ref('silver.ventas', 'txn')], predicates: [] } };
  it('el motor y el oráculo ordenan indeterminate, condition-false, default-deny (el orden de las reglas ya no manda)', () => {
    const run = runScenario({ events: [{ kind: 'request', t: 1, seq: 0, request } as ScenarioEvent], base: { policies: [policy as never], subjects: subjects as never } });
    expect(run.requests.R.decision.reasons.map((r) => r.code)).toEqual(['indeterminate', 'condition-false', 'default-deny']);
    const o = oracleDecide(request as never, run.state.context);
    expect(o.reasons).toEqual(['indeterminate', 'condition-false', 'default-deny']);
    expect(o.principal).toBe('indeterminate');
  });
  it('con el orden invertido de las reglas el resultado es el mismo', () => {
    const swapped = { ...policy, rules: [policy.rules[1], policy.rules[0], ...policy.rules.slice(2)] };
    const run = runScenario({ events: [{ kind: 'request', t: 1, seq: 0, request } as ScenarioEvent], base: { policies: [swapped as never], subjects: subjects as never } });
    expect(run.requests.R.decision.reasons[0].code).toBe('indeterminate');
  });
});

describe('R1-9 · I18 compara decisiones reevaluadas, no el mismo arreglo', () => {
  it('M15 (impacto sin efectos) sigue dando pastDecisionsUnchanged = true', () => {
    const run = runEngine({ events: [read('Q', 1, SUBJECTS.analyst, 'analisis-comercial', { source: [ASSETS.goldVentasCiudad], projection: 'all', predicates: [] }, 'read-aggregate'), { kind: 'impact-analysis', t: 25, seq: 0, version: 'v2' } as ScenarioEvent] });
    expect(run.impact).toHaveLength(1);
    expect(run.impact[0].pastDecisionsUnchanged).toBe(true);
  });

  it('si la reevaluación de una decisión pasada cambia durante el informe, I18 falla (antes siempre daba true)', () => {
    // El informe copia la solicitud del consumidor con `{...request}`: un getter enumerable lo hace correr a mitad del informe y cambia el PDP.
    let after = false;
    const hooks = { engine: { get indeterminateAsPermit() { return after; } } };
    const request = { id: 'C1', t: 1, seq: 0, subject: SUBJECTS.analystNoArea, purpose: 'analisis-comercial', pep: 'pep-app', operation: 'read', shape: { source: [ASSETS.silverVentas], projection: [ref(ASSETS.silverVentas, 'txn')], predicates: [] } };
    const probe = { ...request, id: 'CONS' };
    Object.defineProperty(probe, 'flip', { enumerable: true, get() { after = true; return 0; } });
    const consumers = [{ id: 'sonda', event: { kind: 'request', t: 1, seq: 0, request: probe } as ScenarioEvent }];
    const run = runScenario({ events: [{ kind: 'request', t: 1, seq: 0, request } as ScenarioEvent, { kind: 'impact-analysis', t: 25, seq: 0, version: 'v2' } as ScenarioEvent], hooks: hooks as never, base: { consumers } as never });
    expect(run.requests.C1.decision.outcome).toBe('DENY'); // U-ANX no tiene `area`: el permiso queda indeterminado
    expect(after).toBe(true);
    expect(run.impact[0].pastDecisionsUnchanged).toBe(false);
  });
});

describe('F1 · divergencias que reapareció el fuzz estricto (razones, orden de columnas, unidades, grupos vacíos)', () => {
  const BC = ASSETS.bronzeClientes;
  const draft = (id: string, to: number) => ({ id, requestedBy: SUBJECTS.engineer, scope: { subjects: [SUBJECTS.engineer], operations: ['read'], resources: [{ assets: [BC], columns: ['cliente', 'ciudad'] }], purposes: ['operacion-plataforma'] }, validity: { from: 2, to } });
  const ap = (id: string, t: number, to: number, seq = 0) => ev(`ap-${id}`, t, seq, SUBJECTS.owner, null, { operation: 'grant-approve', target: { kind: 'grant', draft: draft(id, to) } });
  const rd = (id: string, t: number, cols: string[]) => read(id, t, SUBJECTS.engineer, 'operacion-plataforma', { source: [BC], projection: cols.map((c) => ref(BC, c)), predicates: [] });

  it('una autorización que cubre todo salvo las columnas explícitas añade out-of-scope (secundaria) en motor y oráculo', () => {
    const events = [ap('GA', 2, 20), rd('OUT', 3, ['cliente', 'nombre']), rd('IN', 3, ['cliente', 'ciudad'])];
    const run = runEngine({ events });
    expect(run.requests.OUT.decision.outcome).toBe('DENY');
    expect(codes(run, 'OUT')).toContain('out-of-scope');
    expect(codes(run, 'OUT')[0]).not.toBe('out-of-scope');
    expect(run.requests.IN.decision.outcome).toBe('PERMIT+O');
    expect(disagreements(events, 'F1 out-of-scope')).toEqual([]);
  });

  it('con dos autorizaciones cubridoras que fallan se informa una sola razón: revocada antes que vencida (s153)', () => {
    const events = [ap('GA', 2, 6), ap('GB', 2, 30, 1), { kind: 'revoke-grant', t: 8, seq: 0, grantId: 'GB' } as ScenarioEvent, rd('R', 10, ['cliente', 'ciudad'])];
    const run = runEngine({ events });
    const c = codes(run, 'R');
    expect(c).toContain('grant-revoked');
    expect(c).not.toContain('grant-expired');
    expect(disagreements(events, 'F1 revoked>expired')).toEqual([]);
  });

  it('las columnas entregadas siguen el orden de la proyección pedida, no el del activo', () => {
    const events = [read('ORD', 3, SUBJECTS.custodian, 'operacion-plataforma', { source: [ASSETS.silverClientes], projection: ['ciudad', 'rango_edad', 'correo'].map((c) => ref(ASSETS.silverClientes, c)), predicates: [] })];
    const run = runEngine({ events });
    expect(run.requests.ORD.delivered?.columns).toEqual(['ciudad', 'rango_edad', 'correo']);
    expect(disagreements(events, 'F1 orden')).toEqual([]);
  });

  it('un segundo delete sobre una unidad ya ejecutada no la difiere ni deja cuarentena (s1)', () => {
    const events = [del('D0', 10, SUBJECTS.steward, 'C05', ['ventas.*']), del('D1', 21, SUBJECTS.steward, 'C05', ['ventas.*'], 1)];
    const run = runEngine({ events });
    expect(run.evidence.D1.quarantinedAfter).toEqual([]);
    expect(disagreements(events, 'F1 segundo delete')).toEqual([]);
  });

  it('un delete posterior que ejecuta lo diferido libera la cuarentena (s91)', () => {
    const all = ['crm.*', 'ventas.*', 'bronze.*', 'silver.*'];
    const events = [del('D0', 34, SUBJECTS.steward, 'C05', all), { kind: 'lift-hold', t: 36, seq: 1, holdId: 'H-01' } as ScenarioEvent, del('D2', 37, SUBJECTS.steward, 'C05', all, 1)];
    const run = runEngine({ events });
    expect(run.evidence.D0.quarantinedAfter).toEqual(['C05']);
    expect(run.evidence.D2.quarantinedAfter).toEqual([]);
    expect(disagreements(events, 'F1 delete tras lift')).toEqual([]);
  });

  it('una agregación global sobre cero filas tiene un grupo (0 titulares < k) y se cuenta como suprimido (s212)', () => {
    const SV = ASSETS.silverVentas;
    const shape = { source: [SV], projection: [], predicates: [{ col: ref(SV, 'canal'), op: 'eq', value: 'no-existe' }], aggregate: { groupBy: [], measures: [{ fn: 'count', as: 'n' }] } };
    const events = [read('EMPTY', 3, SUBJECTS.analyst, 'analisis-comercial', shape, 'read-aggregate')];
    const run = runEngine({ events });
    expect(run.requests.EMPTY.delivered?.suppressedGroups).toBe(1);
    expect(run.requests.EMPTY.delivered?.rows).toEqual([]);
    expect(disagreements(events, 'F1 grupo vacío')).toEqual([]);
  });
});

describe('R1-10 · los registros de auditoría del ciclo de vida no llevan el titular en claro', () => {
  const events = [del('DEL', 20, SUBJECTS.steward, 'C05', ['crm.clientes']), del('DEL2', 21, SUBJECTS.steward, 'C01', ['crm.clientes']), { kind: 'lift-hold', t: 30, seq: 0, holdId: 'H-01' } as ScenarioEvent, { kind: 'lifecycle-run', t: 31, seq: 0 } as ScenarioEvent];
  const run = runEngine({ events });
  const life = run.audit.records.filter((r) => r.kind === 'lifecycle');
  it('hay registros lifecycle y ninguno contiene un identificador de titular en requestShape ni en requestId', () => {
    expect(life.length).toBeGreaterThan(4);
    for (const r of life) {
      expect(r.requestShape, r.requestId).not.toMatch(/C0\d/);
      expect(r.requestId).not.toMatch(/C0\d/);
    }
  });
  it('la unidad sigue siendo identificable (activo y clase) y el seudónimo distingue a los titulares', () => {
    const shapes = life.filter((r) => /unit=/.test(r.requestShape)).map((r) => r.requestShape);
    expect(shapes.some((s) => /unit=crm\.clientes:[^:]+:contacto/.test(s))).toBe(true);
    expect(shapes.some((s) => /unit=crm\.clientes:[^:]+:resto/.test(s))).toBe(true);
    const tokens = new Set(shapes.map((s) => /unit=crm\.clientes:([^:\s]+):/.exec(s)?.[1]));
    expect(tokens.size).toBe(2); // C05 y C01
  });
  it('los registros `decision` siguen sin el titular y la cadena es válida', () => {
    for (const r of run.audit.records.filter((x) => x.kind === 'decision')) expect(r.requestShape).not.toMatch(/C0\d/);
    expect(run.audit.verification.ok).toBe(true);
  });
});
