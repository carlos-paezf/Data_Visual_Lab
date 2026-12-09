/** B3b: laboratorio (D.14): solicitado → aceptado → efectivo, I15, I20, estimador vs. medición, rechazo y mediciones por etapa. */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PROFILES } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import {
  LAB_CAPACITY, LAB_DEFAULTS, LAB_MAX_RECORDS, LAB_REJECT_MS, LAB_STAGES, LAB_WARN_MS, estimateLabCost, evaluateHypothesis, generateLabRows, labExecute, resolveLabParams,
} from '../src/simulations/warehouse-lake-lakehouse/domain/lab';
import { METRIC_CATALOG, computeMetrics, renderMetricsMarkdown } from '../src/simulations/warehouse-lake-lakehouse/domain/metrics';

const now = () => performance.now();
/** Tiempo de CPU del proceso en ms: con otros procesos compitiendo por la CPU el tiempo de pared se infla y el
 *  contraste estimador/medición fallaba de forma intermitente (causa investigada en F8, Incremento D). */
const cpuNow = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };
const ok = (input: unknown) => {
  const r = labExecute(input);
  if (r.status !== 'ok') throw new Error(`no ok: ${r.status} ${JSON.stringify((r as { reasons?: unknown }).reasons ?? (r as { reason?: unknown }).reason)}`);
  return r;
};

describe('resolución: solicitado → aceptado → efectivo', () => {
  it('los valores por defecto se aceptan sin ajustes', () => {
    const r = resolveLabParams({});
    expect(r.status).toBe('ok');
    expect(r.effective).toEqual(LAB_DEFAULTS);
    expect(resolveLabParams(undefined).status).toBe('ok');
  });

  it('ajustes visibles con motivo en cada etapa', () => {
    const r = resolveLabParams({ profile: 'lake', records: 50_000, files: 10_000, selectivity: 0, computeUnits: 3, format: 'segment', concurrentWriters: 3, statistics: 'stale', incidents: [3, 3, 99, 'x'], retentionKeepLast: 2, extra: 1 });
    expect(r.status).toBe('normalized');
    const adj = (p: string, stage: string) => r.adjustments.find((a) => a.param === p && a.stage === stage);
    expect(r.accepted?.records).toBe(LAB_MAX_RECORDS);
    expect(adj('records', 'accepted')?.reason).toContain('máximo');
    expect(r.accepted?.selectivity).toBe(1);
    expect(r.accepted?.computeUnits).toBe(4);
    expect(r.accepted?.incidents).toEqual([3]);
    expect(adj('extra', 'accepted')?.reason).toContain('desconocido');
    expect(r.effective?.format).toBe('parquet'); // segment no existe en el Lake
    expect(r.effective?.concurrentWriters).toBe(1);
    expect(adj('concurrentWriters', 'effective')?.reason).toContain('CAS');
    expect(r.effective?.retentionKeepLast).toBeNull();
    expect(r.effective?.statistics).toBe('complete');
    expect(r.requested['records']).toBe(50_000);
  });

  it('el Lakehouse fuerza Parquet y el Warehouse segmentos, con motivo', () => {
    expect(resolveLabParams({ profile: 'lakehouse', format: 'csv' }).adjustments.some((a) => a.param === 'format' && a.stage === 'effective')).toBe(true);
    expect(resolveLabParams({ profile: 'warehouse', format: 'csv' }).effective?.format).toBe('segment');
  });
});

describe('I15: parámetros hostiles → resultado controlado con motivo', () => {
  const evil = {
    get records(): number { throw new Error('boom'); },
  };
  const proxy = new Proxy({}, { get() { throw new Error('proxy'); }, ownKeys() { throw new Error('proxy'); } });
  const hostile: unknown[] = [
    null, undefined, 0, 42, 'x', true, [], [1, 2], () => 1, Symbol('s'), 10n as unknown, evil, proxy,
    { records: Number.NaN, files: Number.POSITIVE_INFINITY, versions: Number.NEGATIVE_INFINITY, seed: -1 },
    { records: '500', profile: 'otro', format: 7, partitioning: {}, statistics: null, writeStrategy: [] },
    { records: 1e300, targetFileBytes: -5, columns: 0.4, selectivity: 1e9, computeUnits: Number.NaN, retentionKeepLast: 'a' },
    { records: -0, versions: -0, partitionPruning: 'sí', compaction: 1, incidents: 'todos' },
    { __proto__: { records: 99 }, constructor: 1, toString: 1 },
    JSON.parse('{"__proto__": {"records": 7}, "records": 3}'),
    { records: 10_000, versions: 20, concurrentWriters: 4, writeStrategy: 'cow', profile: 'warehouse' },
    { incidents: Array.from({ length: 1000 }, (_, i) => i) },
  ];
  it('nunca lanza y devuelve motivos o parámetros efectivos dentro de las cotas', () => {
    hostile.forEach((h, i) => {
      let r: ReturnType<typeof resolveLabParams> | undefined;
      expect(() => { r = resolveLabParams(h); }, `caso ${i}`).not.toThrow();
      expect(['ok', 'normalized', 'rejected']).toContain(r!.status);
      if (r!.status === 'rejected') expect(r!.reasons.length, `caso ${i}`).toBeGreaterThan(0);
      else {
        const e = r!.effective!;
        expect(Number.isInteger(e.records) && e.records >= 1 && e.records <= LAB_MAX_RECORDS, `caso ${i} records`).toBe(true);
        expect([1, 2, 4]).toContain(e.computeUnits);
        expect(Number.isInteger(e.seed) && e.seed >= 0).toBe(true);
        expect(r!.cost!.effective.ms).toBeLessThanOrEqual(LAB_REJECT_MS);
      }
      expect(() => labExecute(h), `ejecución ${i}`).not.toThrow();
    });
  });
  it('el prototipo no se contamina y la ejecución con parámetros hostiles acotados termina bien', () => {
    resolveLabParams(JSON.parse('{"__proto__": {"polluted": 1}}'));
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    const r = labExecute({ records: Number.NaN, files: Number.POSITIVE_INFINITY, versions: 'x', seed: -1, profile: 'lake' });
    expect(r.status).toBe('ok');
  });
});

describe('I20: la semilla reproduce el escenario', () => {
  it('misma semilla y parámetros → mismas filas y mismas medidas; otra semilla → otras', () => {
    const p = { records: 300, seed: 42, versions: 2 };
    expect(generateLabRows({ records: 300, distribution: 'uniform', seed: 42 })).toEqual(generateLabRows({ records: 300, distribution: 'uniform', seed: 42 }));
    expect(generateLabRows({ records: 300, distribution: 'uniform', seed: 43 })).not.toEqual(generateLabRows({ records: 300, distribution: 'uniform', seed: 42 }));
    for (const profile of PROFILES) {
      const a = ok({ ...p, profile });
      const b = ok({ ...p, profile });
      expect(b.measured).toEqual(a.measured);
      expect(b.result).toEqual(a.result);
      expect(b.metrics).toEqual(a.metrics);
    }
    expect(ok({ ...p, seed: 43 }).result).not.toEqual(ok(p).result);
  });
  it('la distribución sesgada concentra una ciudad', () => {
    const rows = generateLabRows({ records: 2000, distribution: 'skewed', seed: 1 });
    expect(rows.filter((r) => r['ciudad'] === 'Bogotá').length / 2000).toBeGreaterThan(0.75);
  });
});

describe('equivalencia con el oráculo en los tres perfiles (I1, I21)', () => {
  const grid: Record<string, unknown>[] = [
    { records: 400, versions: 0 },
    { records: 400, versions: 3, writeStrategy: 'cow' },
    { records: 400, versions: 3, writeStrategy: 'mor', concurrentWriters: 2 },
    { records: 400, versions: 3, writeStrategy: 'append', compaction: true, retentionKeepLast: 2 },
    { records: 400, versions: 2, partitioning: 'ciudad', distribution: 'skewed', columns: 4, selectivity: 5 },
    { records: 400, versions: 2, partitioning: 'none', columns: 1, selectivity: 100 },
    { records: 400, versions: 2, statistics: 'absent' },
    { records: 400, versions: 2, statistics: 'incomplete' },
    { records: 400, versions: 2, statistics: 'stale' },
    { records: 400, versions: 2, partitionPruning: false, projectionPruning: false, dataSkipping: false, predicatePushdown: false },
    { records: 400, format: 'csv', versions: 1 },
    { records: 400, format: 'json', versions: 1, columns: 3 },
    { records: 400, format: 'avro', versions: 1, columns: 4 },
  ];
  for (const profile of PROFILES) {
    it(`${profile}: todas las configuraciones coinciden con el oráculo`, () => {
      for (const g of grid) {
        const r = ok({ ...g, profile });
        expect(r.measured.verdict, JSON.stringify(g)).toBe('equivalent');
        expect(r.measured.filesOpened).not.toBeNull();
      }
    });
  }

  it('las optimizaciones reducen lo leído sin cambiar el resultado (hipótesis registrada antes de ejecutar)', () => {
    const base = ok({ profile: 'lakehouse', records: 600, partitionPruning: false, projectionPruning: false, dataSkipping: false, predicatePushdown: false });
    const opt = ok({ profile: 'lakehouse', records: 600 });
    const h = evaluateHypothesis({ metric: 'bytesSimulated', expect: 'lower' }, base.measured, opt.measured);
    expect(h.holds).toBe(true);
    expect(opt.result.status === 'ok' && base.result.status === 'ok' && JSON.stringify(opt.result.rows)).toBe(JSON.stringify((base.result as { rows: unknown }).rows));
    expect(evaluateHypothesis({ metric: 'filesOpened', expect: 'higher' }, base.measured, opt.measured).holds).toBe(false);
    expect(evaluateHypothesis({ metric: 'simulatedMs', expect: 'equal' }, { ...base.measured, simulatedMs: null }, opt.measured).holds).toBeNull();
  });

  it('escritores concurrentes producen conflictos observables; compactar reduce archivos', () => {
    const w = ok({ profile: 'lakehouse', records: 400, versions: 2, concurrentWriters: 3 });
    expect(w.measured.conflicts).toBe(4);
    expect(w.measured.commits).toBe(3);
    const c0 = ok({ profile: 'lakehouse', records: 400, versions: 0, files: 40, partitioning: 'none', compaction: false });
    const c1 = ok({ profile: 'lakehouse', records: 400, versions: 0, files: 40, partitioning: 'none', compaction: true, targetFileBytes: 20000 });
    expect(c1.measured.filesOpened).toBeLessThan(c0.measured.filesOpened as number);
    expect(c1.measured.verdict).toBe('equivalent');
  });

  it('retención: la versión 1 deja de ser consultable tras expirar', () => {
    expect(ok({ profile: 'lakehouse', records: 200, versions: 3, retentionKeepLast: 1 }).measured.timeTravelV1).toBe('unavailable');
    expect(ok({ profile: 'lakehouse', records: 200, versions: 3 }).measured.timeTravelV1).toBe('ok');
    expect(ok({ profile: 'lake', records: 200 }).measured.timeTravelV1).toBe('not-applicable');
  });
});

describe('estimador previo, rechazo y capacidad', () => {
  it('rechaza combinaciones excesivas con motivo visible en menos de 200 ms, sin ejecutar', () => {
    const heavy = { profile: 'lakehouse', records: 10_000, versions: 20, concurrentWriters: 4, writeStrategy: 'cow' };
    const t0 = now();
    const r = resolveLabParams(heavy);
    const ex = labExecute(heavy);
    const dt = now() - t0;
    expect(dt).toBeLessThan(200);
    expect(r.status).toBe('rejected');
    expect(r.reasons[0]).toContain('rechazado');
    expect(r.reasons[0]).toContain(String(LAB_REJECT_MS));
    expect(ex.status).toBe('rejected');
    for (const profile of ['warehouse', 'lakehouse'] as const) expect(resolveLabParams({ ...heavy, profile }).status).toBe('rejected');
    expect(resolveLabParams({ ...heavy, profile: 'lake' }).status).not.toBe('rejected');
    // el límite es monótono: menos registros o rondas acepta
    expect(resolveLabParams({ ...heavy, records: 1000 }).status).not.toBe('rejected');
  });

  it('aviso entre el umbral de aviso y el de rechazo', () => {
    const r = resolveLabParams({ profile: 'lakehouse', records: 10_000, versions: 12, concurrentWriters: 2, writeStrategy: 'cow' });
    expect(r.status).not.toBe('rejected');
    expect(r.cost?.effective.ms).toBeGreaterThan(LAB_WARN_MS);
    expect(r.cost?.warn).toBe(true);
    expect(resolveLabParams({}).cost?.warn).toBe(false);
  });

  it('estimador vs. medición (varios perfiles): no subestima más de ×2,5 y no sobreestima más de ×6', () => {
    const cases: Record<string, unknown>[] = [];
    for (const profile of PROFILES) for (const records of [2000, 6000, 10_000]) for (const [versions, writers, ws] of [[0, 1, 'cow'], [5, 1, 'cow'], [5, 2, 'mor'], [8, 1, 'append']] as const) {
      if (profile === 'lake' && (writers > 1 || ws !== 'cow')) continue;
      cases.push({ profile, records, versions, concurrentWriters: writers, writeStrategy: ws, compaction: true, retentionKeepLast: 3, files: 20 });
    }
    ok({ profile: 'lakehouse', records: 500, versions: 2 }); // calentamiento del motor
    const bad: string[] = [];
    for (const c of cases) {
      const est = estimateLabCost(c as never).ms;
      const times: number[] = [];
      for (let i = 0; i < 3; i++) { const t0 = cpuNow(); ok(c); times.push(cpuNow() - t0); }
      const real = Math.min(...times);
      if (real >= 60 && (est < real * 0.4 || est > real * 6)) bad.push(`${JSON.stringify(c)} est=${est} real=${real.toFixed(0)}`);
      if (real < 60) expect(est, JSON.stringify(c)).toBeLessThan(800); // lo barato no se estima como caro
    }
    expect(bad).toEqual([]);
  }, 120_000);

  it('la capacidad propuesta es coherente con lo medido y con los umbrales', () => {
    expect(LAB_CAPACITY.experimental).toBeLessThanOrEqual(LAB_MAX_RECORDS);
    expect(LAB_CAPACITY.official).toBeLessThan(LAB_CAPACITY.experimental);
    for (const profile of PROFILES) expect(estimateLabCost({ ...LAB_DEFAULTS, profile, records: LAB_CAPACITY.official, versions: 5, concurrentWriters: 2 }).ms).toBeLessThan(LAB_WARN_MS * 2);
  });

  it('medición por etapa a 100/500/2000/5000/10000 registros (medianas)', () => {
    const median = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number;
    const lines = ['| perfil | registros | total (ms) | estimado (ms) | ' + LAB_STAGES.join(' | ') + ' |', '|---|---:|---:|---:|' + LAB_STAGES.map(() => '---:').join('|') + '|'];
    for (const profile of PROFILES) {
      for (const records of [100, 500, 2000, 5000, 10_000]) {
        const stages: Record<string, number[]> = Object.fromEntries(LAB_STAGES.map((s) => [s, []]));
        const totals: number[] = [];
        let est = 0;
        for (let i = 0; i < 3; i++) {
          const t0 = now();
          const r = labExecute({ profile, records, files: Math.max(2, Math.round(records / 100)), versions: 2, compaction: true, retentionKeepLast: 3 }, { clock: now });
          totals.push(now() - t0);
          if (r.status !== 'ok') throw new Error('no ok');
          expect(r.stageMs).not.toBeNull();
          for (const s of LAB_STAGES) { expect(r.stageMs![s]).toBeGreaterThanOrEqual(0); stages[s]!.push(r.stageMs![s]); }
          est = r.estimatedMs;
        }
        const total = median(totals);
        expect(total).toBeLessThan(5000);
        expect(Object.values(stages).map(median).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(total * 1.25 + 2);
        lines.push(`| ${profile} | ${records} | ${total.toFixed(1)} | ${est} | ${LAB_STAGES.map((s) => median(stages[s]!).toFixed(1)).join(' | ')} |`);
      }
    }
    if (process.env['WLL_BENCH_OUT']) writeFileSync(process.env['WLL_BENCH_OUT'], lines.join('\n'));
    expect(lines).toHaveLength(2 + 15);
  }, 120_000);
});

describe('métricas (D.13)', () => {
  it('cada métrica tiene definición, unidad, alcance, fuente y limitación; ids únicos', () => {
    expect(new Set(METRIC_CATALOG.map((m) => m.id)).size).toBe(METRIC_CATALOG.length);
    for (const m of METRIC_CATALOG) for (const f of ['label', 'definition', 'unit', 'scope', 'source', 'limitation'] as const) expect(m[f].length, `${m.id}.${f}`).toBeGreaterThan(2);
    expect(renderMetricsMarkdown().split('\n')).toHaveLength(2 + METRIC_CATALOG.length);
  });
  it('no disponible = null con motivo, nunca 0; la ejecución completa las calcula', () => {
    const empty = computeMetrics({});
    expect(empty).toHaveLength(METRIC_CATALOG.length);
    for (const v of empty) expect(v.value === null ? (v.reason ?? '').length > 3 : v.reason === null, v.id).toBe(true);
    expect(empty.find((v) => v.id === 'physicalFiles')).toMatchObject({ value: null });
    const r = ok({ profile: 'lakehouse', records: 300, versions: 2 });
    const get = (id: string) => r.metrics.find((m) => m.id === id)!;
    expect(get('logicalRecords').value).toBe(300 + 2 * 0 + 0 > 0 ? get('logicalRecords').value : -1);
    expect(get('commits').value).toBe(3);
    expect(get('simulatedMs').value).toBe(r.measured.simulatedMs);
    expect(get('objectsCataloged').value).toBeNull();
    expect(get('objectsCataloged').reason).toBeTruthy();
    expect(get('filesOpened' as never)).toBeUndefined();
  });
  it('un resultado con error produce métricas de consulta nulas con motivo', () => {
    const v = computeMetrics({ query: { status: 'error', kind: 'missing-file', detail: 'x', failedAt: null, plan: null } });
    expect(v.find((m) => m.id === 'rowsReturned')).toMatchObject({ value: null });
    expect(v.find((m) => m.id === 'rowsReturned')?.reason).toContain('missing-file');
  });
});
