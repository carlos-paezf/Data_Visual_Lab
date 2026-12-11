/**
 * B2 · Cifras de la matriz normativa (§4.3) a partir de decisiones construidas a mano con las obligaciones que dicta la
 * política: M01, M17b, M05, M19, M19c, M24, M25, M22, M22b, M23, M20, M09, M13, P-MKT, cuarentena.
 */
import { describe, expect, it } from 'vitest';
import { answeredPopulation } from '../src/simulations/data-governance/domain/enforce';
import { MATRIX, POLICY_V2, type Expectation, type MatrixFacts } from '../src/simulations/data-governance/domain';
import { fingerprintOf } from '../src/simulations/data-governance/domain/util/hash';
import { consumerReq, keyedPseudonym, obligationsOf, reqOf, run, surfaceText } from './dg-b2-support';

const factsOf = (caseId: string, request: string): MatrixFacts => {
  const exp = MATRIX.find((c) => c.id === caseId)?.expect.find((e): e is Extract<Expectation, { kind: 'decision' }> => e.kind === 'decision' && e.request === request);
  if (!exp?.facts) throw new Error(`${caseId}/${request} sin cifras`);
  return exp.facts;
};

/** Grupos `[clave, titulares, filas, total]` de un resultado con columnas ciudad, n_clientes, n_ventas, total. */
const groupsOf = (rows: readonly Readonly<Record<string, unknown>>[]): unknown[][] => rows.map((r) => [r.ciudad, r.n_clientes, r.n_ventas, r.total]);

describe('B2 · M01 y M17b: agregado por ciudad con supresión de grupos pequeños', () => {
  it('M01: Bogotá 4/6/1 525 000, Medellín 3/3/485 000 y un grupo suprimido, sin nombrarlo', () => {
    const out = run('M01', obligationsOf('P-ANA-AGG'));
    const facts = factsOf('M01', 'M01');
    expect(out.decision.outcome).toBe('PERMIT+O');
    expect(groupsOf(out.result?.rows ?? [])).toEqual(facts.groups?.map((g) => [...g]));
    expect(out.result?.suppressedGroups).toBe(facts.suppressedGroups);
    expect(surfaceText(out)).not.toContain('Cali');
    expect(out.result?.population).toEqual(['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C08']);
  });

  it('M17b: unión por cliente, agrupado por ciudad: mismas cifras que M01', () => {
    const out = run('M17b', obligationsOf('P-ANA-AGG-SILVER'));
    const facts = factsOf('M17b', 'M17b');
    expect(out.result?.columns).toEqual(['ciudad', 'n_clientes', 'n_ventas', 'total']);
    expect(groupsOf(out.result?.rows ?? [])).toEqual(facts.groups?.map((g) => [...g]));
    expect(out.result?.suppressedGroups).toBe(1);
    expect(surfaceText(out)).not.toContain('Cali');
  });

  it('Cali tiene 3 filas y 1 titular: un umbral por filas la entregaría, el de titulares la suprime (I14)', () => {
    const out = run('M17b', [{ kind: 'suppress-small-groups', k: 3 }]);
    expect(out.result?.rows.map((r) => r.ciudad)).toEqual(['Bogotá', 'Medellín']);
    const k1 = run('M17b', [{ kind: 'suppress-small-groups', k: 1 }]);
    expect(k1.result?.rows.find((r) => r.ciudad === 'Cali')).toMatchObject({ n_clientes: 1, n_ventas: 3, total: 600_000 });
  });

  it('v2 (k = 5): los tres grupos se suprimen y no queda población (M15)', () => {
    const out = run('M01', obligationsOf('P-ANA-AGG', POLICY_V2), { policy: POLICY_V2 });
    expect(out.result?.rows).toEqual([]);
    expect(out.result?.suppressedGroups).toBe(3);
    expect(out.result?.population).toEqual([]);
  });
});

describe('B2 · M05, M09, M13, M24 y M25: protección por columna', () => {
  it('M05: 16 celdas transformadas y primera fila exacta', () => {
    const out = run('M05', obligationsOf('P-AUD'));
    const facts = factsOf('M05', 'M05');
    expect(out.result?.rows).toHaveLength(8);
    for (const [col, n] of Object.entries(facts.transformedCells ?? {})) expect(out.result?.effects.find((e) => e.column === col)?.count).toBe(n);
    const transformed = (out.result?.effects ?? []).filter((e) => e.kind === 'mask').reduce((s, e) => s + e.count, 0);
    expect(transformed).toBe(16);
    expect(out.result?.rows[0]).toEqual(facts.firstRow);
    expect(out.result?.rows.every((r) => /^\*{5}\d{4}$/.test(String(r.documento)) && r.correo === '***@correo.test')).toBe(true);
    expect(out.result?.rows.map((r) => r.ciudad).slice(0, 3)).toEqual(['Bogotá', 'Medellín', 'Bogotá']);
  });

  it('M09: máscara total en nombre, documento y correo (8 celdas cada una)', () => {
    const out = run('M09', obligationsOf('P-ENG-TEMP'));
    for (const [col, n] of Object.entries(factsOf('M09', 'M09').transformedCells ?? {})) expect(out.result?.effects.find((e) => e.column === col)?.count).toBe(n);
    expect(out.result?.rows.every((r) => r.nombre === '████' && r.documento === '████' && r.correo === '████')).toBe(true);
    expect(out.result?.columns).toHaveLength(8);
  });

  it('M24: columnsDropped y cliente seudonimizado con clave y finalidad', () => {
    const out = run('M24', obligationsOf('P-SCI'));
    const facts = factsOf('M24', 'M24');
    expect(out.result?.columnsDropped.map((c) => c.column)).toEqual(facts.columnsDropped);
    expect(out.result?.columnsDropped.every((c) => c.asset === 'silver.clientes')).toBe(true);
    expect(out.result?.columns).toEqual(['cliente', 'ciudad', 'rango_edad', 'segmento']);
    expect(out.result?.effects.find((e) => e.kind === 'pseudonymize')?.count).toBe(facts.transformedCells?.cliente);
    expect(out.result?.rows[0].cliente).toBe(keyedPseudonym('modelado-analitico', 'C01'));
    expect(out.result?.rows.map((r) => r.cliente)).not.toContain('C01');
    expect(out.result?.effects.find((e) => e.kind === 'project-only')?.count).toBe(4);
  });

  it('M13: con la excepción la lectura entrega cliente seudonimizado y solo tres columnas', () => {
    const out = run('M13a', [{ kind: 'project-only', columns: ['cliente', 'ciudad', 'segmento'] }, { kind: 'pseudonymize', column: 'cliente', mode: 'con-clave' }], { reasons: [{ code: 'exception-permit', exceptionId: 'EX-01' }] });
    expect(out.result?.columns).toEqual(['cliente', 'ciudad', 'segmento']);
    expect(out.result?.rows[0].cliente).toBe(keyedPseudonym('analisis-comercial', 'C01'));
  });

  it('M25: ordenar por una columna enmascarada empata y se desempata por el origen (C01…C08)', () => {
    const out = run('M25', obligationsOf('P-AUD'));
    expect(out.result?.rows.map((r) => r.cliente)).toEqual(factsOf('M25', 'M25').order);
    expect(new Set(out.result?.rows.map((r) => r.correo))).toEqual(new Set(['***@correo.test']));
  });

  it('P-MKT: solo se entregan los titulares que consintieron; la cuarentena excluye a C05', () => {
    const out = run('consumer-campana', obligationsOf('P-MKT'), { req: consumerReq('consumer-campana') });
    expect(out.result?.rows.map((r) => r.cliente)).toEqual(['C01', 'C03', 'C05', 'C07', 'C08']);
    expect(out.result?.effects[0]).toEqual({ kind: 'row-filter', column: 'consentimiento_marketing', count: 3 });
    const quarantined = run('consumer-campana', obligationsOf('P-MKT'), { req: consumerReq('consumer-campana'), quarantined: ['C05'] });
    expect(quarantined.result?.rows.map((r) => r.cliente)).toEqual(['C01', 'C03', 'C07', 'C08']);
  });
});

describe('B2 · M19 y M19c: reconstrucción por diferencias y diferenciación', () => {
  const k = obligationsOf('P-ANA-AGG-SILVER');
  const k2 = obligationsOf('P-ANA-AGG-SILVER', POLICY_V2);

  it('v1: A y B se entregan y A − B = 600 000, el importe de C07 (la reconstrucción que v2 debe frenar)', () => {
    const a = run('M19-A-v1', k);
    const b = run('M19-B-v1', k);
    expect(a.result?.rows[0].total).toBe(factsOf('M19', 'M19-A-v1').total);
    expect(a.result?.population).toHaveLength(factsOf('M19', 'M19-A-v1').population as number);
    expect(b.result?.rows[0].total).toBe(factsOf('M19', 'M19-B-v1').total);
    expect(b.result?.population).toHaveLength(factsOf('M19', 'M19-B-v1').population as number);
    expect((a.result?.rows[0].total as number) - (b.result?.rows[0].total as number)).toBe(600_000);
  });

  it('v2: A (8 titulares) pasa y B (7) se bloquea con differencing-blocked', () => {
    const a = run('M19-A-v2', k2, { policy: POLICY_V2 });
    expect(a.decision.outcome).toBe('PERMIT+O');
    expect(a.result?.rows[0].total).toBe(2_610_000);
    expect(a.result?.population).toHaveLength(8);
    const entry = answeredPopulation(reqOf('M19-A-v2'), a.result);
    expect(entry).not.toBeNull();
    const b = run('M19-B-v2', k2, { policy: POLICY_V2, history: entry ? [entry] : [] });
    expect(b.decision).toMatchObject({ outcome: 'DENY', phase: 'enforce' });
    expect(b.decision.reasons[0].code).toBe('differencing-blocked');
    expect(b.result).toBeNull();
  });

  it('v2 sin A en el historial (empieza vacío), B se entrega', () => {
    expect(run('M19-B-v2', k2, { policy: POLICY_V2, history: [] }).decision.outcome).toBe('PERMIT+O');
  });

  it('M19c v1: la diferencia es 140 000, el importe de C06', () => {
    const a = run('M19c-A-v1', k);
    const b = run('M19c-B-v1', k);
    expect(a.result?.rows[0].total).toBe(1_525_000);
    expect(a.result?.population).toHaveLength(4);
    expect(b.result?.rows[0].total).toBe(1_385_000);
    expect(b.result?.population).toHaveLength(3);
  });

  it('M19c v2: ambos PERMIT+O con el grupo suprimido y población vacía (protege por supresión total)', () => {
    const a = run('M19c-A-v2', k2, { policy: POLICY_V2 });
    const b = run('M19c-B-v2', k2, { policy: POLICY_V2, history: [] });
    for (const out of [a, b]) {
      expect(out.decision.outcome).toBe('PERMIT+O');
      expect(out.result).toMatchObject({ rows: [], suppressedGroups: 1, population: [] });
    }
    expect(answeredPopulation(reqOf('M19c-A-v2'), a.result)).toBeNull();
  });
});

describe('B2 · M20: marca de agua y exportación derivada', () => {
  it('la exportación derivada hereda las obligaciones, suprime un grupo y lleva marca de agua', () => {
    const out = run('M20', [...obligationsOf('P-ANA-AGG'), ...obligationsOf('P-EXPORT-AGG')]);
    expect(out.result?.watermark).toBe(`dg:${fingerprintOf('M20hash-v1')}`);
    expect(out.result?.suppressedGroups).toBe(factsOf('M20', 'M20').suppressedGroups);
    expect(out.result?.effects.filter((e) => e.kind === 'suppress-small-groups').map((e) => e.subsumed ?? false)).toEqual([false, true]);
  });

  it('sin la obligación no hay marca de agua', () => {
    expect(run('M01', obligationsOf('P-ANA-AGG')).result?.watermark).toBeUndefined();
  });
});

describe('B2 · M22, M22b y M23: metadatos del catálogo', () => {
  it('M22: estadísticas ocultas en 8 de 8; nombre, tipo y clasificación visibles', () => {
    const out = run('M22', obligationsOf('P-CAT-REST'));
    const catalog = out.result?.catalog ?? [];
    expect(catalog.map((c) => c.column)).toEqual(factsOf('M22', 'M22').hiddenStatsColumns);
    expect(catalog.every((c) => c.stats === null)).toBe(true);
    expect(catalog.find((c) => c.column === 'documento')).toMatchObject({ type: 'string', classification: 'restringido' });
    expect(out.result?.effects).toEqual([{ kind: 'redact-metadata', count: 8 }]);
  });

  it('M22b: ocultas 5 de 8; visibles ciudad, rango_edad y segmento', () => {
    const out = run('M22b', obligationsOf('P-CAT-REST'));
    const facts = factsOf('M22b', 'M22b');
    const catalog = out.result?.catalog ?? [];
    expect(catalog.filter((c) => c.stats === null).map((c) => c.column)).toEqual(facts.hiddenStatsColumns);
    expect(catalog.filter((c) => c.stats !== null).map((c) => c.column)).toEqual(facts.visibleStatsColumns);
    expect(catalog.find((c) => c.column === 'ciudad')?.stats).toEqual({ distinct: 3, min: 'Bogotá', max: 'Medellín', examples: ['Bogotá', 'Medellín', 'Cali'] });
    expect(out.result?.effects).toEqual([{ kind: 'redact-metadata', count: 5 }]);
  });

  it('M23: catálogo de Gold sin obligaciones: PERMIT con todas las estadísticas', () => {
    const out = run('M23', []);
    expect(out.decision.outcome).toBe('PERMIT');
    expect(out.result?.catalog?.every((c) => c.stats !== null)).toBe(true);
    // A.18 (R1-5): solo cuentan los grupos con al menos k = 3 titulares (Bogotá 4, Medellín 3); Cali (1) no aparece en las estadísticas.
    expect(out.result?.catalog?.find((c) => c.column === 'total')?.stats).toMatchObject({ distinct: 2, min: 485_000, max: 1_525_000 });
    expect(out.result?.catalog?.find((c) => c.column === 'n_clientes')?.stats).toMatchObject({ distinct: 2, min: 3, max: 4 });
    expect(out.result?.effects).toEqual([]);
  });
});

describe('B2 · cuarentena (A.3)', () => {
  it('M17b con C05 en cuarentena: Medellín cae a 2 titulares y se suprime', () => {
    const out = run('M17b', obligationsOf('P-ANA-AGG-SILVER'), { quarantined: ['C05'] });
    expect(out.result?.rows.map((r) => r.ciudad)).toEqual(['Bogotá']);
    expect(out.result?.suppressedGroups).toBe(2);
    expect(out.result?.population).not.toContain('C05');
  });

  it('M01 (preagregado) con C05 en cuarentena: se recalcula por linaje sin ese titular', () => {
    const out = run('M01', obligationsOf('P-ANA-AGG'), { quarantined: ['C05'] });
    expect(out.result?.rows).toHaveLength(1);
    expect(out.result?.suppressedGroups).toBe(2);
    expect(out.result?.rows[0]).toMatchObject({ ciudad: 'Bogotá', n_clientes: 4, n_ventas: 6, total: 1_525_000 });
  });

  it('no afecta a otras finalidades (M05: auditoría)', () => {
    expect(run('M05', obligationsOf('P-AUD'), { quarantined: ['C05'] }).result?.rows).toHaveLength(8);
  });
});
