/**
 * B-int, decisiones 1–4, con el motor y las consultas REALES, cada una con su mutante (la prueba debe fallar si el arreglo se quita).
 * 1 clave de grupo · 2 restrictedToGold · 3 dependencia oculta · 4 neutralidad (I21) · barril del dominio.
 */
import { describe, expect, it } from 'vitest';
import * as domain from '../src/simulations/data-lineage/domain';
import { parsePipelineConfig } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import { incidentById, runIncident } from '../src/simulations/data-lineage/domain/incidents';
import type { IncidentDeps } from '../src/simulations/data-lineage/domain/incidents';
import type { PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { LineageQuery, PipelineRun } from '../src/simulations/data-lineage/domain/types';
import { check, neutralityCheck, sensitivityCheck } from './dl-b3-invariants';
import { realQueryLineage, realRun, REAL_DEPS, runReal } from './dl-bint-deps';
import { RESTRICTED_LITERALS } from './dl-helpers';

const S0 = (): PipelineRun => runReal(SCENARIOS.S0);
const askFor = (run: PipelineRun) => (query: unknown): { status: string; data?: unknown } | null => realQueryLineage(run, query as LineageQuery, { role: 'custodio', rerun: realRun }) as never;
const GOLD_MEASURES = ['col:gold.ventas_ciudad.total_cop', 'col:gold.ventas_ciudad.n_ventas'];

describe('decisión 1: la clave de grupo llega a cada medida de Gold', () => {
  it('el motor emite integration/group-key de silver.ventas.ciudad a gold.total_cop y n_ventas (y a ciudad)', () => {
    const run = S0();
    for (const to of [...GOLD_MEASURES, 'col:gold.ventas_ciudad.ciudad']) {
      const e = run.emitted.edges.find((x) => x.from === 'col:silver.ventas.ciudad' && x.to === to);
      expect(e, to).toBeDefined();
      expect([e?.kind, e?.role]).toEqual(['integration', 'group-key']);
    }
  });
  it('el catálogo declarado las contiene y se concilian como confirmadas', () => {
    const run = S0();
    for (const to of GOLD_MEASURES) {
      expect(run.catalog.edges.some((x) => x.from === 'col:silver.ventas.ciudad' && x.to === to && x.role === 'group-key'), to).toBe(true);
      expect(run.emitted.edges.find((x) => x.from === 'col:silver.ventas.ciudad' && x.to === to)?.status).toBe('confirmed');
    }
  });
  it('I23 pasa sin ensanchar el arnés, y E2 (potencial) cubre el efectivo', () => {
    const run = S0();
    expect(sensitivityCheck(run, realRun).unsound).toEqual([]);
    const res = askFor(run)({ kind: 'impact', change: { kind: 'set-cell', source: 'clientes', row: { key: 'C02' }, column: 'ciudad', value: 'Bogotá' }, mode: 'effective' });
    const d = res?.data as { effective: unknown[]; falseNegatives: unknown[] };
    expect(res?.status).toBe('ok');
    expect(d.effective.length).toBeGreaterThan(0);
    expect(d.falseNegatives).toEqual([]);
  });
  it('MUTANTE: sin las aristas group-key a las medidas, I23 detecta que el total cambia sin camino', () => {
    const run = S0();
    const drop = (e: { role: string; to: string }): boolean => e.role === 'group-key' && GOLD_MEASURES.includes(e.to);
    const mutant: PipelineRun = { ...run, emitted: { ...run.emitted, edges: run.emitted.edges.filter((e) => !drop(e)) } };
    expect(sensitivityCheck(mutant, realRun).unsound.length).toBeGreaterThan(0);
  });
});

describe('decisión 2: restrictedToGold', () => {
  const withRg = (v: unknown): unknown => ({ ...SCENARIOS.S0, options: { ...SCENARIOS.S0.options, restrictedToGold: v } });
  it('por defecto es false; true se acepta; un no booleano se rechaza', () => {
    const noOpt = { ...SCENARIOS.S0, options: { ...SCENARIOS.S0.options } } as Record<string, unknown>;
    delete (noOpt['options'] as Record<string, unknown>)['restrictedToGold'];
    const a = parsePipelineConfig(noOpt);
    expect(a.ok && a.config.options.restrictedToGold).toBe(false);
    const b = parsePipelineConfig(withRg(true));
    expect(b.ok && b.config.options.restrictedToGold).toBe(true);
    for (const bad of ['sí', 1, null]) expect(parsePipelineConfig(withRg(bad)).ok, String(bad)).toBe(false);
  });
  it('con la opción, Gold proyecta documento y el motor lo emite por una arista value', () => {
    const run = runReal(withRg(true) as PipelineConfig);
    expect(run.versions.find((v) => v.dataset === 'gold.ventas_ciudad')?.schema).toContain('documento');
    expect(run.emitted.edges.some((e) => e.to === 'col:gold.ventas_ciudad.documento' && e.kind === 'value')).toBe(true);
    expect(S0().versions.find((v) => v.dataset === 'gold.ventas_ciudad')?.schema).not.toContain('documento');
  });
  it('con la opción, el documento de Gold depende de la clave de grupo (arista group-key) y I23 pasa', () => {
    const run = runReal(withRg(true) as PipelineConfig);
    expect(run.emitted.edges.some((e) => e.from === 'col:silver.ventas.ciudad' && e.to === 'col:gold.ventas_ciudad.documento' && e.role === 'group-key')).toBe(true);
    expect(sensitivityCheck(run, realRun).unsound).toEqual([]);
  });
  it('el incidente 10 se detecta, no filtra a analista ni auditor y se recupera', () => {
    const r = runIncident(incidentById(10)!, REAL_DEPS, SCENARIOS.S0);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.activation['restrictedInGold']).toBeGreaterThanOrEqual(1);
    expect(r.activation['leakToAnalista']).toBe(false);
    expect(r.activation['leakToAuditor']).toBe(false);
    expect(r.consistent).toBe(true);
  });
  it('todas las consultas del arnés × los tres roles sobre la ejecución con la opción no contienen literales', () => {
    const run = runReal(withRg(true) as PipelineConfig);
    for (const role of ['analista', 'auditor'] as const) {
      const text = JSON.stringify(check(run, REAL_DEPS).map((r) => r.detail)) + JSON.stringify(realQueryLineage(run, { kind: 'downstream', from: 'col:silver.ventas.documento', includeInformative: true } as LineageQuery, { role }));
      for (const lit of RESTRICTED_LITERALS) expect(text, role).not.toContain(lit);
    }
  });
  it('MUTANTE: con consultas que dejan salir lo restringido, el incidente 10 deja de ser consistente', () => {
    const leaky: IncidentDeps = { ...REAL_DEPS, queryLineage: ((run: PipelineRun, q: LineageQuery, ctx: object) => realQueryLineage(run, q, { ...ctx, hooks: { leakRestricted: true } } as never)) as never };
    const r = runIncident(incidentById(10)!, leaky, SCENARIOS.S0);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') {
      expect(r.consistent).toBe(false);
      expect(r.activation['leakToAnalista']).toBe(true);
    }
  });
});

describe('decisión 3: dependencia oculta', () => {
  const act = (): PipelineConfig => {
    const def = incidentById(11)!;
    return def.activation.apply(SCENARIOS.S0, S0());
  };
  it('retira la lectura de la emisión y la arista del catálogo: hay falsos negativos y alerta de linaje incompleto', () => {
    const r = runIncident(incidentById(11)!, REAL_DEPS, SCENARIOS.S0);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.activation['falseNegatives']).toBeGreaterThanOrEqual(1);
    expect(r.activation['incompleteReadRuns']).toBeGreaterThanOrEqual(1);
    expect(r.recovery['falseNegatives']).toBe(0);
    expect(r.consistent).toBe(true);
    const cfg = act();
    expect((cfg.options.catalog?.remove ?? []).some((e) => e.kind === 'integration')).toBe(true);
    expect(cfg.options.emissionGaps.length).toBeGreaterThan(0);
  });
  it('MUTANTE: solo las brechas, sin retirar la arista del catálogo, no deja falsos negativos', () => {
    const cfg = act();
    const mutant: PipelineConfig = { ...cfg, options: { ...cfg.options, catalog: { ...cfg.options.catalog, extra: cfg.options.catalog?.extra ?? [], remove: [] } } };
    const run = runReal(mutant);
    const res = askFor(run)({ kind: 'impact', change: { kind: 'set-cell', source: 'clientes', row: { key: 'C02' }, column: 'ciudad', value: 'Bogotá' }, mode: 'effective' });
    expect((res?.data as { falseNegatives: unknown[] }).falseNegatives).toEqual([]);
    const real = runReal(cfg);
    const res2 = askFor(real)({ kind: 'impact', change: { kind: 'set-cell', source: 'clientes', row: { key: 'C02' }, column: 'ciudad', value: 'Bogotá' }, mode: 'effective' });
    expect((res2?.data as { falseNegatives: unknown[] }).falseNegatives.length).toBeGreaterThan(0);
  });
});

describe('decisión 4: neutralidad operativa (I21)', () => {
  it('un set-cell con el mismo valor da efectivo vacío, duplicate-row no, y la misma configuración da la misma huella', () => {
    const run = S0();
    const rep = neutralityCheck(run, askFor(run), realRun);
    expect(rep.nullChangeEffective).toBe(0);
    expect(rep.nullChangeFalseNegatives).toBe(0);
    expect(rep.duplicateEffective).toBeGreaterThan(0);
    expect(rep.sameFingerprint).toBe(true);
  });
  it('I21 pasa con el motor real en S0 y en una ejecución con épocas (E7)', () => {
    for (const id of ['S0', 'E7'] as const) expect(check(runReal(SCENARIOS[id]), REAL_DEPS).find((r) => r.id === 'I21')?.status, id).toBe('pass');
  });
  it('MUTANTE: consultas que ven efecto en un cambio nulo, o un motor no determinista, hacen fallar I21', () => {
    const run = S0();
    const base = askFor(run);
    const noisy = (q: unknown): { status: string; data?: unknown } | null => {
      const r = base(q);
      const ch = (q as { change?: { kind?: string } }).change;
      return ch?.kind === 'set-cell' && r?.data ? { ...r, data: { ...(r.data as object), effective: [{ node: { id: 'x' } }] } } : r;
    };
    expect(neutralityCheck(run, noisy, realRun).nullChangeEffective).toBe(1);
    let n = 0;
    const flaky = (c: PipelineConfig) => {
      const r = realRun(c);
      return n++ === 0 && r.status === 'ok' ? { ...r, run: { ...r.run, fingerprint: 'otra' } } : r;
    };
    expect(neutralityCheck(run, base, flaky as never).sameFingerprint).toBe(false);
    const flat = (q: unknown) => ({ ...base(q)!, data: { effective: [], falseNegatives: [] } });
    expect(neutralityCheck(run, flat, realRun).duplicateEffective).toBe(0);
  });
});

describe('decisión 8: barril del dominio', () => {
  it('exporta las API de cada línea y no expone los ganchos de mutación', () => {
    for (const name of ['runPipeline', 'queryLineage', 'SCENARIOS', 'INCIDENTS', 'INCOMPATIBLE_PAIRS', 'labExecute', 'buildSteps', 'stateAt', 'replayAll', 'MAX_ABS', 'deepFreeze', 'canonicalStringify'])
      expect(name in domain, name).toBe(true);
    expect('ENGINE_MUTATIONS' in domain).toBe(false);
  });
});
