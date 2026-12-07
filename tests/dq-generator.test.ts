import { describe, expect, it } from 'vitest';
import { compareDetections } from '../src/simulations/data-quality/domain/detection';
import { evaluate } from '../src/simulations/data-quality/domain/evaluate';
import { DEFAULT_PARAMS, generateDataset, NO_ANOMALIES, sanitizeParams, type GeneratorParams } from '../src/simulations/data-quality/domain/generator';
import { BASE_RULE_IDS, rulesById } from '../src/simulations/data-quality/domain/rules';
import type { Dataset } from '../src/simulations/data-quality/domain/types';

const RULES7 = () => rulesById(BASE_RULE_IDS);
const gen = (patch: Partial<GeneratorParams> = {}) => generateDataset({ ...NO_ANOMALIES, ...patch });
const evalOf = (d: Dataset) => evaluate(d, RULES7());

function assertFinite(x: unknown, path = 'root'): void {
  if (typeof x === 'number') expect(Number.isFinite(x), `${path} = ${x}`).toBe(true);
  else if (Array.isArray(x)) x.forEach((v, i) => assertFinite(v, `${path}[${i}]`));
  else if (x !== null && typeof x === 'object') for (const [k, v] of Object.entries(x)) assertFinite(v, `${path}.${k}`);
}

describe('generateDataset: reproducibilidad y estructura', () => {
  it('misma semilla → mismo dataset y manifiesto; otra semilla → distinto', () => {
    const a = generateDataset({ ...DEFAULT_PARAMS, n: 300, overlap: 0.3 });
    const b = generateDataset({ ...DEFAULT_PARAMS, n: 300, overlap: 0.3 });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
    const c = generateDataset({ ...DEFAULT_PARAMS, n: 300, overlap: 0.3, seed: 2 });
    expect(JSON.stringify(c.dataset)).not.toBe(JSON.stringify(a.dataset));
  });
  it('tres tablas, correos .invalid e importes enteros en COP', () => {
    const g = generateDataset({ ...DEFAULT_PARAMS, n: 200 });
    expect(Object.keys(g.dataset.tables).sort()).toEqual(['clientes', 'facturacion', 'ventas']);
    const rows = g.dataset.tables.ventas.rows;
    expect(rows.every((r) => r.email === null || r.email === '' || String(r.email).endsWith('@example.invalid'))).toBe(true);
    expect(rows.every((r) => Number.isInteger(r.amount))).toBe(true);
    expect(g.dataset.evaluatedAt).toBe('2026-11-30');
    expect(g.manifest.entries.every((e) => e.seed === 1 && e.generatorVersion === g.manifest.generatorVersion)).toBe(true);
  });
});

describe('límites: copias encima de la base', () => {
  it('N = 10.000 con duplicados al máximo: total = base + copias y la base no se pierde ni se renumera', () => {
    const clean = gen({ n: 10_000 });
    const g = gen({ n: 10_000, duplicateRate: 1 });
    const rows = g.dataset.tables.ventas.rows;
    expect(g.params.effective.baseRecords).toBe(10_000);
    expect(g.params.effective.duplicateCopies).toBe(10_000);
    expect(g.params.effective.totalRecords).toBe(20_000);
    expect(rows).toHaveLength(20_000);
    expect(rows.slice(0, 10_000)).toEqual(clean.dataset.tables.ventas.rows); // base intacta, mismas posiciones e ids
    expect(new Set(rows.map((r) => r.record_id)).size).toBe(20_000);
    expect(new Set(rows.map((r) => r.order_id)).size).toBe(20_000);
    expect(rows.slice(10_000).every((r) => (r.ingest_seq as number) > 10_000)).toBe(true);
    expect(g.params.effective.totalRecords).toBeLessThanOrEqual(g.params.effective.maxTotalRecords);
  });
  it('duplicados + contradictorios al máximo: se acota por fuentes disponibles y se declara', () => {
    const g = gen({ n: 100, duplicateRate: 1, contradictoryRate: 1 });
    const e = g.params.effective;
    expect(e.duplicateCopies).toBe(100);
    expect(e.contradictoryCopies).toBe(0);
    expect(e.totalRecords).toBe(e.baseRecords + e.duplicateCopies + e.contradictoryCopies);
    expect(g.params.adjustments.some((a) => a.field === 'contradictoryRate' && a.source === 'capacity')).toBe(true);
  });
});

describe('solicitado / aceptado / efectivo', () => {
  it('sanea no finitos y fuera de rango sin lanzar', () => {
    const g = generateDataset({ n: 5, missingRate: Number.NaN, invalidRate: 7, seed: Number.POSITIVE_INFINITY, overlap: -1, schemaChange: 'x' as unknown as boolean, schemaColumn: 'nope' as never });
    expect(g.params.accepted.n).toBe(10);
    expect(g.params.accepted.missingRate).toBe(DEFAULT_PARAMS.missingRate);
    expect(g.params.accepted.invalidRate).toBe(1);
    expect(g.params.accepted.seed).toBe(DEFAULT_PARAMS.seed);
    expect(g.params.accepted.overlap).toBe(0);
    expect(g.params.accepted.schemaChange).toBe(false);
    expect(g.params.accepted.schemaColumn).toBe('email');
    expect(g.params.requested.n).toBe(5);
    expect(g.params.adjustments.filter((a) => a.source === 'input').map((a) => a.field).sort()).toEqual(['invalidRate', 'missingRate', 'n', 'overlap', 'schemaChange', 'schemaColumn', 'seed']);
    expect(() => generateDataset(null)).not.toThrow();
    expect(sanitizeParams({ n: 20_000 }).accepted.n).toBe(10_000);
  });
  it('los inexactos se limitan por la cobertura de facturación, con razón', () => {
    const g = gen({ n: 200, invoiceCoverage: 0.1, inexactRate: 0.5 });
    expect(g.params.effective.invoices).toBe(20);
    expect(g.params.effective.applied.inexact).toBe(20);
    const adj = g.params.adjustments.find((a) => a.field === 'inexactRate');
    // DS-08: requested/applied son tasas (como el campo); la razón da los recuentos.
    expect(adj).toMatchObject({ requested: 0.5, applied: 0.1, source: 'capacity' });
    expect(adj?.reason).toMatch(/factura/);
    expect(adj?.reason).toMatch(/100.*20/);
    expect(gen({ n: 100, invoiceCoverage: 0, inexactRate: 0.3 }).params.effective.applied.inexact).toBe(0);
  });
  it('los recuentos efectivos coinciden con el manifiesto', () => {
    const g = generateDataset({ ...DEFAULT_PARAMS, n: 1000, overlap: 0.4 });
    const counts: Record<string, number> = {};
    for (const e of g.manifest.entries) counts[e.type] = (counts[e.type] ?? 0) + 1;
    for (const [type, n] of Object.entries(g.params.effective.applied)) expect(counts[type] ?? 0, type).toBe(n);
    expect(g.params.effective.overlappedRecords).toBeGreaterThan(0);
  });
});

describe('el manifiesto no depende del motor', () => {
  it('evaluar con otro conjunto de reglas no cambia el manifiesto ni el dataset', () => {
    const p = { ...DEFAULT_PARAMS, n: 400, overlap: 0.2 };
    const before = generateDataset(p);
    const rules = RULES7().map((r) => (r.id === 'VAL-01' ? { ...r, check: { op: 'range' as const, column: 'amount', min: 1_000_000 } } : r));
    evaluate(before.dataset, rules);
    evaluate(before.dataset, []);
    const after = generateDataset(p);
    expect(JSON.stringify(after.manifest)).toBe(JSON.stringify(before.manifest));
    // y la comparación sí cambia cuando cambia la regla: la verdad no se mueve, el detector sí
    const cmp = compareDetections(evaluate(before.dataset, rules), before.manifest, 'pair');
    expect(cmp.fp).toBeGreaterThan(0);
  });
});

describe('compareDetections', () => {
  it('sin anomalías: 0 falsos positivos con las 7 reglas base (pares y registros)', () => {
    for (const n of [50, 2000]) {
      const g = gen({ n, invoiceCoverage: 0.5 });
      const ev = evalOf(g.dataset);
      expect(ev.incidents).toHaveLength(0);
      const pair = compareDetections(ev, g.manifest, 'pair');
      expect(pair).toMatchObject({ fp: 0, tp: 0, fn: 0, precision: null, recall: null, f1: null });
      expect(pair.universe).toBe(n * 7);
      const rec = compareDetections(ev, g.manifest, 'record');
      expect(rec).toMatchObject({ fp: 0, tp: 0, fn: 0, universe: n });
    }
  });
  it('anomalías que las reglas cubren y sin solapamiento: precision 1 y recall 1', () => {
    const g = gen({
      n: 1000, seed: 7, invoiceCoverage: 0.6, missingRate: 0.05, invalidRate: 0.04, duplicateRate: 0.05, inconsistentRate: 0.04,
      referentialRate: 0.03, staleRate: 0.05, inexactRate: 0.04, overlap: 0,
    });
    const ev = evalOf(g.dataset);
    for (const unit of ['pair', 'record'] as const) {
      const c = compareDetections(ev, g.manifest, unit);
      expect(c.tp, unit).toBeGreaterThan(0);
      expect(c.fp, unit).toBe(0);
      expect(c.fn, unit).toBe(0);
      expect(c.precision).toBe(1);
      expect(c.recall).toBe(1);
      expect(c.f1).toBe(1);
      expect(c.masked).toBe(0);
      expect(c.coverage.rate).toBe(1);
      expect(c.tp + c.fp + c.tn + c.fn).toBe(c.universe);
    }
    // El importe negativo con factura exige VAL-01 y ACC-01.
    const inv = g.manifest.entries.find((e) => e.type === 'invalid' && e.expectedRules.length === 2);
    expect(inv?.expectedRules).toEqual(['VAL-01', 'ACC-01']);
    // Conteo de pares coherente con unidad par: TP = pares esperados.
    const pairs = compareDetections(ev, g.manifest, 'pair');
    expect(pairs.tp).toBe(g.manifest.entries.reduce((s, e) => s + e.expectedRules.length, 0));
  });
  it('atípicos y contradictorios sin factura: sin regla que los cubra, contados aparte', () => {
    const g = gen({ n: 400, seed: 3, outlierRate: 0.05, contradictoryRate: 0.05, invoiceCoverage: 0 });
    const ev = evalOf(g.dataset);
    const c = compareDetections(ev, g.manifest, 'pair');
    expect(g.manifest.entries.length).toBeGreaterThan(0);
    expect(g.manifest.entries.every((e) => e.expectedRules.length === 0 && e.note)).toBe(true);
    expect(c.unruled.entries).toBe(g.manifest.entries.length);
    expect(c).toMatchObject({ tp: 0, fp: 0, fn: 0 });
    expect(c.coverage).toMatchObject({ withRule: 0, detected: 0, rate: 0 });
    expect(compareDetections(ev, g.manifest, 'record')).toMatchObject({ fn: c.unruled.records, tp: 0, fp: 0 });
    expect(ev.incidents).toHaveLength(0); // el motor no ve nada: falsa sensación de calidad
  });
  it('contradictorio con factura: solo ACC-01 lo detecta (UNQ-01 no)', () => {
    const g = gen({ n: 300, seed: 5, contradictoryRate: 0.1, invoiceCoverage: 1 });
    const ev = evalOf(g.dataset);
    expect(g.manifest.entries.every((e) => e.type === 'contradictory-duplicate' && e.expectedRules.join() === 'ACC-01')).toBe(true);
    expect(compareDetections(ev, g.manifest, 'pair')).toMatchObject({ fp: 0, fn: 0, tp: 30 });
    expect(ev.incidents.some((i) => i.ruleId === 'UNQ-01')).toBe(false);
  });
  it('anomalías enmascaradas (UNKNOWN) se cuentan aparte y también como FN', () => {
    const g = gen({ n: 600, seed: 11, inconsistentRate: 0.25, referentialRate: 0.25, overlap: 1 });
    const ev = evalOf(g.dataset);
    const c = compareDetections(ev, g.manifest, 'pair');
    expect(c.masked).toBeGreaterThan(0);
    expect(c.maskedExamples.every((m) => m.ruleId === 'CON-01' && m.state === 'UNKNOWN')).toBe(true);
    expect(c.fn).toBeGreaterThanOrEqual(c.masked);
    expect(c.recall!).toBeLessThan(1);
    expect(c.fp).toBe(0);
    const note = g.manifest.entries.find((e) => e.type === 'inconsistent' && e.note);
    expect(note?.note).toMatch(/enmascarada/);
    const r = compareDetections(ev, g.manifest, 'record');
    expect(r.universe).toBe(600); // otra unidad, otro universo
    expect(c.universe).toBe(600 * 7);
  });
  it('cambio de esquema: las reglas afectadas dan ERROR, se excluyen del universo y se informan aparte', () => {
    const g = gen({ n: 200, schemaChange: true, schemaColumn: 'email', missingRate: 0.1 });
    const ev = evalOf(g.dataset);
    expect(Object.keys(ev.ruleErrors)).toEqual(['CMP-01']);
    const c = compareDetections(ev, g.manifest, 'pair');
    expect(c.universe).toBe(200 * 6);
    expect(c.excludedError).toMatchObject({ cells: 200, rules: ['CMP-01'], expectedPairs: 20 });
    expect(c.schemaChange).toMatchObject({ column: 'email', expectedErrorRules: ['CMP-01'], observedErrorRules: ['CMP-01'], detected: true });
    expect(c).toMatchObject({ fp: 0, fn: 0, tp: 0 });
  });
  it('un par esperado de una regla que no se evalúa queda fuera del universo', () => {
    const g = gen({ n: 200, missingRate: 0.1 });
    const ev = evaluate(g.dataset, rulesById(['VAL-01']));
    const c = compareDetections(ev, g.manifest, 'pair');
    expect(c.expectedOutsideRuleSet).toBe(20);
    expect(c.universe).toBe(200);
  });
});

describe('sin NaN y rendimiento', () => {
  it('ninguna salida numérica es NaN o Infinity', () => {
    const g = generateDataset({ ...DEFAULT_PARAMS, n: 500, overlap: 0.5, schemaChange: true });
    const ev = evalOf(g.dataset);
    assertFinite(g.params.effective);
    assertFinite(g.manifest.entries.map((e) => [e.original, e.contaminated]));
    assertFinite(compareDetections(ev, g.manifest, 'pair'));
    assertFinite(compareDetections(ev, g.manifest, 'record'));
  });
  it('mide generar + evaluar + comparar con n = 10.000 (se informa, sin umbral frágil)', () => {
    const t0 = performance.now();
    const g = generateDataset({ ...DEFAULT_PARAMS, n: 10_000, overlap: 0.2 });
    const t1 = performance.now();
    const ev = evalOf(g.dataset);
    const t2 = performance.now();
    const c = compareDetections(ev, g.manifest, 'pair');
    const t3 = performance.now();
    console.info(`[dq-generator] n=10000: generar ${(t1 - t0).toFixed(0)} ms, evaluar ${(t2 - t1).toFixed(0)} ms, comparar ${(t3 - t2).toFixed(0)} ms (filas ${g.params.effective.totalRecords})`);
    expect(c.universe).toBe(g.params.effective.totalRecords * 7);
    expect(t3 - t0).toBeLessThan(120_000); // cota holgada: solo detecta un cuelgue
  }, 150_000);
});

describe('revisión DS (Fase 4): falsos positivos, redondeo y unidad registro', () => {
  it('DS-01: las recompras legítimas no son anomalías y UNQ-01 las marca: hay falsos positivos reales', async () => {
    const { evaluate } = await import('../src/simulations/data-quality/domain/evaluate');
    const { compareDetections } = await import('../src/simulations/data-quality/domain/detection');
    const { RULES, BASE_RULE_IDS } = await import('../src/simulations/data-quality/domain/rules');
    const base = RULES.filter((r) => (BASE_RULE_IDS as readonly string[]).includes(r.id));
    const g = generateDataset({ ...NO_ANOMALIES, n: 200, lookalikeRate: 0.05 });
    expect(g.params.effective.lookalikeCopies).toBe(10);
    expect(g.manifest.entries.every((e) => e.type === 'lookalike' && e.benign && e.expectedRules.length === 0)).toBe(true);
    const ev = evaluate(g.dataset, base);
    for (const unit of ['pair', 'record'] as const) {
      const c = compareDetections(ev, g.manifest, unit);
      expect(c.fp, unit).toBe(10);
      expect(c.tp, unit).toBe(0);
      expect(c.precision, unit).toBe(0);
      expect(c.coverage.entries, 'las benignas no cuentan como anomalías').toBe(0);
    }
    // Con anomalías y recompras, la precisión baja de 100 %.
    const mix = generateDataset({ n: 200, lookalikeRate: 0.05 });
    const c = compareDetections(evaluate(mix.dataset, base), mix.manifest, 'pair');
    expect(c.precision).toBeGreaterThan(0);
    expect(c.precision).toBeLessThan(1);
    // Por defecto no hay recompras: las cifras anteriores no cambian.
    expect(generateDataset({}).params.effective.lookalikeCopies).toBe(0);
  });

  it('DS-04: un recuento redondeado queda declarado como ajuste', () => {
    const g = generateDataset({ n: 10, missingRate: 0.04, invalidRate: 0.25 });
    const miss = g.params.adjustments.find((a) => a.field === 'missingRate' && a.source === 'rounding');
    expect(miss).toMatchObject({ requested: 0.04, applied: 0 });
    expect(miss?.reason).toMatch(/ninguno/);
    expect(g.params.adjustments.find((a) => a.field === 'invalidRate' && a.source === 'rounding')).toMatchObject({ requested: 0.25, applied: 0.3 });
    expect(generateDataset({ n: 200 }).params.adjustments.filter((a) => a.source === 'rounding')).toEqual([]);
  });

  it('DS-05: en la unidad registro, lo que solo podía detectar una regla en ERROR queda fuera del universo', async () => {
    const { evaluate } = await import('../src/simulations/data-quality/domain/evaluate');
    const { compareDetections } = await import('../src/simulations/data-quality/domain/detection');
    const { RULES, BASE_RULE_IDS } = await import('../src/simulations/data-quality/domain/rules');
    const base = RULES.filter((r) => (BASE_RULE_IDS as readonly string[]).includes(r.id));
    const g = generateDataset({ seed: 2, schemaChange: true, schemaColumn: 'amount' });
    const ev = evaluate(g.dataset, base);
    const pair = compareDetections(ev, g.manifest, 'pair');
    const rec = compareDetections(ev, g.manifest, 'record');
    expect(pair.recall).toBe(1);
    expect(rec.excludedError.records).toBeGreaterThan(0);
    expect(rec.universe + rec.excludedError.records).toBe(ev.records.length);
    expect(rec.tp + rec.fp + rec.fn + rec.tn).toBe(rec.universe);
    // Sin ERROR no se excluye nada.
    const clean = generateDataset({ seed: 2 });
    expect(compareDetections(evaluate(clean.dataset, base), clean.manifest, 'record').excludedError.records).toBe(0);
  });
});
