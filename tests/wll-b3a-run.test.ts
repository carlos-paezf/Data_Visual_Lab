/** B3a · modelo de ejecución reproducible: escenarios S0/S1/S2 por perfil, I18, I19, I20, I22 y robustez (nunca lanza). */
import { describe, expect, it } from 'vitest';
import { PROFILES } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import type { ProfileId } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { createRng } from '../src/shared/random/rng';
import { replayAll, sameState, stateAt, stepAt } from '../src/simulations/warehouse-lake-lakehouse/domain/replay';
import type { JsonObject, Run, RunState, Step } from '../src/simulations/warehouse-lake-lakehouse/domain/run';
import { SECTIONS } from '../src/simulations/warehouse-lake-lakehouse/domain/run';
import { S2_STATS_VARIANTS } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import type { S2StatsVariant } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { buildS0Load, buildS1Evolution, buildS2Read, buildScenarioRun } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-run';
import type { S2Optimization, ScenarioOptions } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-run';

function ok(r: ReturnType<typeof buildScenarioRun>): Run {
  if (r.status !== 'ok') throw new Error(`escenario rechazado: ${r.reason}`);
  return r.run;
}
const at = (run: Run, p: number): RunState => {
  const s = stateAt(run, p);
  if (s.status !== 'ok') throw new Error(s.reason);
  return s.state;
};
const verdicts = (run: Run): { label: string; kind: string }[] =>
  run.steps.filter((s) => s.kind === 'verdict').map((s) => ({ label: String((s.input as JsonObject)['query']), kind: String((s.output as JsonObject)['kind']) }));
const lastCounters = (run: Run): Record<string, number> => (at(run, run.steps.length).analytic['last'] as { counters: Record<string, number> }).counters;
const lastRows = (run: Run): Record<string, unknown>[] => (at(run, run.steps.length).analytic['last'] as { rows: Record<string, unknown>[] }).rows;
const positionsOfResult = (run: Run): number[] => run.steps.flatMap((s, i) => (s.kind === 'query-operator' && s.component === 'Result' ? [i + 1] : []));

const SCENARIOS: [Parameters<typeof buildScenarioRun>[0], ScenarioOptions][] = PROFILES.flatMap((profile) => [
  ['S0-load', { profile }] as [Parameters<typeof buildScenarioRun>[0], ScenarioOptions],
  ['S1-evolution', { profile }] as [Parameters<typeof buildScenarioRun>[0], ScenarioOptions],
  ['S2-read', { profile }] as [Parameters<typeof buildScenarioRun>[0], ScenarioOptions],
]);
const ALL_RUNS: [string, Run][] = SCENARIOS.map(([id, o]) => [`${id} · ${o.profile}`, ok(buildScenarioRun(id, o))]);

describe('forma de los pasos (K3)', () => {
  it.each(ALL_RUNS)('%s: todos los pasos traen los campos de K3, ids únicos y valores JSON congelados', (_n, run) => {
    expect(run.steps.length).toBeGreaterThan(10);
    expect(new Set(run.steps.map((s) => s.id)).size).toBe(run.steps.length);
    for (const s of run.steps) {
      for (const k of ['id', 'kind', 'location', 'component', 'input', 'output', 'metadataUsed', 'metrics', 'codeRef', 'explanation', 'limitation'] as const) {
        expect(s[k], `${s.id}.${k}`).toBeDefined();
      }
      expect(s.explanation.length).toBeGreaterThan(10);
      expect(s.limitation.length).toBeGreaterThan(5);
      expect(s.codeRef.text.length).toBeGreaterThan(0);
      expect(Object.isFrozen(s) && Object.isFrozen(s.delta)).toBe(true);
    }
    expect(JSON.parse(JSON.stringify(run))).toEqual(run); // todo es JSON
    expect(Object.isFrozen(run) && Object.isFrozen(run.steps)).toBe(true);
  });

  it('métricas no disponibles = null con motivo, nunca 0 (I17): Lake con time travel', () => {
    const run = ok(buildS1Evolution({ profile: 'lake' }));
    const s = run.steps.find((x) => x.kind === 'query-unavailable') as Step;
    expect(s).toBeDefined();
    expect(Object.values(s.metrics).every((v) => v === null)).toBe(true);
    expect(Object.keys(s.metrics).every((k) => /no conserva historial/.test(s.metricReasons[k] ?? ''))).toBe(true);
    expect((s.output as JsonObject)['reason']).toBe('versioning-not-supported');
  });

  it('keyframes en 0, k, 2k, …', () => {
    const run = ok(buildS1Evolution({ profile: 'lakehouse', keyframeEvery: 7 }));
    expect(run.keyframes.map((k) => k.position)).toEqual(Array.from({ length: Math.floor(run.steps.length / 7) + 1 }, (_, i) => i * 7));
  });
});

describe('S0-load · D.1', () => {
  it.each(PROFILES)('%s: 8 brutos → reglas → almacenamiento → consultas; 280000 y por ciudad; veredicto equivalente (I21)', (profile) => {
    const run = ok(buildS0Load({ profile }));
    expect(verdicts(run).map((v) => v.kind)).toEqual(['equivalent', 'equivalent']);
    const n = run.steps.length;
    const fin = at(run, n);
    expect(Object.keys(fin.raw)).toHaveLength(8);
    expect(Object.fromEntries(Object.entries(fin.raw).map(([k, v]) => [k, (v as JsonObject)['status']]))).toEqual({
      R01: 'valid', R02: 'valid', R03: 'duplicate:R-DUP', R04: 'valid', R05: 'rejected:R-IMP', R06: 'rejected:R-FEC', R07: 'rejected:R-CLI', R08: 'valid',
    });
    expect(Object.keys(fin.logical).sort()).toEqual(['T001', 'T002', 'T003', 'T007']);
    expect(lastRows(run)).toEqual([{ ciudad: 'Bogotá', 'sum(importe)': 175000 }, { ciudad: 'Cali', 'sum(importe)': 55000 }, { ciudad: 'Medellín', 'sum(importe)': 50000 }]);
    const totalPos = positionsOfResult(run)[0];
    expect((at(run, totalPos).analytic['last'] as { rows: unknown[] }).rows).toEqual([{ 'sum(importe)': 280000 }]);
    // el bruto se conserva (estrato bruto ≠ lógico ≠ físico) y está marcado como externo al motor
    expect((fin.physical['raw/ventas_2026-12.csv'] as JsonObject)['status']).toBe('external');
    expect(fin.counters['queries']).toBe(2);
  });

  it('el bruto está disponible antes de validar y de publicar (disponible ≠ validado ≠ publicado)', () => {
    const run = ok(buildS0Load({ profile: 'lakehouse' }));
    const s1 = at(run, 1);
    expect(Object.values(s1.raw).every((v) => (v as JsonObject)['status'] === 'arrived')).toBe(true);
    expect(Object.keys(s1.logical)).toHaveLength(0);
    const s9 = at(run, 9);
    expect(Object.values(s9.raw).every((v) => (v as JsonObject)['status'] !== 'arrived')).toBe(true);
    expect(Object.keys(s9.logical)).toHaveLength(0); // validado pero todavía no almacenado
  });

  it('I5/I6 observable: los archivos candidatos se ven al listar como huérfanos y solo el CAS los publica (Lakehouse)', () => {
    const run = ok(buildS0Load({ profile: 'lakehouse' }));
    const w = run.steps.findIndex((s) => s.kind === 'write-files') + 1;
    const c = run.steps.findIndex((s) => s.kind === 'cas-publish') + 1;
    const before = at(run, w);
    expect(Object.values(before.physical).filter((f) => (f as JsonObject)['status'] === 'orphan').length).toBeGreaterThan(0);
    expect(before.metadata['current']).toBe(0);
    expect(Object.keys(before.logical)).toHaveLength(0);
    const after = at(run, c);
    expect(Object.values(after.physical).some((f) => (f as JsonObject)['status'] === 'orphan')).toBe(false);
    expect(after.metadata['current']).toBe(1);
    expect(Object.keys(after.logical)).toHaveLength(4);
  });
});

describe('S1-evolution · D.2 por perfil, con versiones donde aplica', () => {
  const TOT = [280000, 300000, 315000, 240000, 290000];
  const cases: [string, ScenarioOptions][] = [
    ['lakehouse CoW', { profile: 'lakehouse' }],
    ['lakehouse MoR posición', { profile: 'lakehouse', mode: 'mor', deleteKind: 'position' }],
    ['lakehouse MoR clave', { profile: 'lakehouse', mode: 'mor', deleteKind: 'equality' }],
    ['warehouse CoW', { profile: 'warehouse' }],
    ['warehouse MoR', { profile: 'warehouse', mode: 'mor' }],
    ['lake', { profile: 'lake' }],
  ];
  it.each(cases)('%s: totales por versión 280000…290000, final 290000 y por ciudad 130000/105000/55000', (_n, o) => {
    const run = ok(buildS1Evolution(o));
    const totals = positionsOfResult(run).map((p) => (at(run, p).analytic['last'] as { label: string; rows: Record<string, unknown>[] }));
    const labelled = totals.filter((t) => /^(V1 · total|E\d · total)/.test(t.label)).map((t) => t.rows[0]['sum(importe)']);
    expect(labelled).toEqual(TOT);
    const city = totals.find((t) => t.label === 'estado final · por ciudad') as { rows: unknown[] };
    expect(city.rows).toEqual([{ ciudad: 'Bogotá', 'sum(importe)': 130000 }, { ciudad: 'Cali', 'sum(importe)': 55000 }, { ciudad: 'Medellín', 'sum(importe)': 105000 }]);
    const fin = at(run, run.steps.length);
    expect(Object.fromEntries(Object.entries(fin.logical).map(([k, v]) => [k, (v as JsonObject)['importe']]))).toEqual({ T001: 110000, T002: 65000, T007: 55000, T008: 20000, T009: 40000 });
  });

  it.each(['lakehouse', 'warehouse'] as ProfileId[])('%s: time travel a V3 devuelve 315000 (nunca el vigente) y los veredictos son todos equivalentes', (profile) => {
    const run = ok(buildS1Evolution({ profile }));
    expect(verdicts(run).every((v) => v.kind === 'equivalent')).toBe(true);
    const tt = run.steps.filter((s) => s.kind === 'query-operator' && s.component === 'Result').pop() as Step;
    expect((tt.output as JsonObject)['snapshotVersion']).toBe(3);
    expect(((tt.output as JsonObject)['rows'] as JsonObject[])[0]['sum(importe)']).toBe(315000);
  });

  it('Lake: la lectura intermedia de E4 (250000) diverge del oráculo; el resto converge; time travel es no evaluable con motivo', () => {
    const run = ok(buildS1Evolution({ profile: 'lake' }));
    const v = verdicts(run);
    const mid = v.filter((x) => x.label.startsWith('lectura intermedia'));
    expect(mid.length).toBeGreaterThanOrEqual(2); // carga inicial (1 de 2) y E4 (1 de 2)
    expect(mid.every((x) => x.kind === 'divergent')).toBe(true);
    const e4 = run.steps.findIndex((s) => s.kind === 'query-operator' && String((s.input as JsonObject)['query']).includes('intermedia 1/2 de E4'));
    expect(e4).toBeGreaterThan(0);
    const e4result = run.steps.slice(e4).find((s) => s.component === 'Result') as Step;
    expect(((e4result.output as JsonObject)['rows'] as JsonObject[])[0]['sum(importe)']).toBe(250000);
    expect(v.filter((x) => !x.label.startsWith('lectura intermedia') && !x.label.startsWith('time travel')).every((x) => x.kind === 'equivalent')).toBe(true);
    const tt = v.find((x) => x.label.startsWith('time travel')) as { kind: string };
    expect(tt.kind).toBe('not-evaluable');
    const vs = run.steps.filter((s) => s.kind === 'verdict');
    const ttStep = vs[vs.length - 1];
    expect(String(ttStep.explanation)).toMatch(/no disponible/);
    // el estado intermedio nunca es silencioso: el veredicto divergente cita el total observado
    expect(vs.find((s) => (s.output as JsonObject)['kind'] === 'divergent' && String((s.output as JsonObject)['reason']).includes('250000'))).toBeDefined();
  });

  it('invariante de capas: en cada Result de un total, la suma del estado lógico observado = resultado de la consulta', () => {
    for (const o of cases) {
      const run = ok(buildS1Evolution(o[1]));
      for (const p of positionsOfResult(run)) {
        const st = at(run, p);
        const last = st.analytic['last'] as { label: string; rows: Record<string, number>[] };
        if (!/total/.test(last.label) || /time travel/.test(last.label)) continue;
        const sum = Object.values(st.logical).reduce<number>((a, r) => a + ((r as JsonObject)['importe'] as number), 0);
        expect(last.rows[0]['sum(importe)'], `${o[0]} @${p} ${last.label}`).toBe(sum);
      }
    }
  });

  it('MoR deja archivos de borrado en el físico; CoW no', () => {
    const mor = ok(buildS1Evolution({ profile: 'lakehouse', mode: 'mor', deleteKind: 'position' }));
    const cow = ok(buildS1Evolution({ profile: 'lakehouse' }));
    const delFiles = (r: Run) => Object.values(at(r, r.steps.length).physical).filter((f) => (f as JsonObject)['role'] === 'delete').length;
    expect(delFiles(mor)).toBeGreaterThan(0);
    expect(delFiles(cow)).toBe(0);
  });
});

describe('S2-read · Q-S2 por variante de optimización y de estadísticas (D.3, A1)', () => {
  const run = (profile: ProfileId, optimization: S2Optimization, variant: S2StatsVariant = 'complete', extra: Partial<ScenarioOptions> = {}): Run =>
    ok(buildS2Read({ profile, optimization, variant, ...extra }));
  const pick = (r: Run) => {
    const c = lastCounters(r);
    return { files: c['filesOpened'], groups: c['groupsRead'], columns: c['columnsRead'], rows: c['rowsExamined'], bytes: c['bytesSimulated'] };
  };
  const EXPECTED = [{ ciudad: 'Bogotá', 'sum(importe)': 120000 }, { ciudad: 'Cali', 'sum(importe)': 200000 }, { ciudad: 'Medellín', 'sum(importe)': 150000 }];

  it('Lake: 816 → 408 → 288 → 160 B según la optimización (tabla de D.3)', () => {
    expect(pick(run('lake', 'none'))).toEqual({ files: 6, groups: 12, columns: 4, rows: 24, bytes: 816 });
    expect(pick(run('lake', 'partition'))).toEqual({ files: 3, groups: 6, columns: 4, rows: 12, bytes: 408 });
    expect(pick(run('lake', 'projection'))).toEqual({ files: 3, groups: 6, columns: 2, rows: 12, bytes: 288 });
    expect(pick(run('lake', 'stats'))).toEqual({ files: 3, groups: 2, columns: 2, rows: 4, bytes: 160 });
    expect(lastRows(run('lake', 'all'))).toEqual(EXPECTED);
  });

  it.each(['lakehouse', 'warehouse'] as ProfileId[])('%s: F5 se descarta sin abrirlo → 2 archivos, 128 B; todas las variantes válidas dan el mismo resultado', (profile) => {
    expect(pick(run(profile, 'all'))).toEqual({ files: 2, groups: 2, columns: 2, rows: 4, bytes: 128 });
    expect(pick(run(profile, 'none')).bytes).toBe(816);
    for (const o of ['none', 'partition', 'projection', 'stats', 'all'] as S2Optimization[]) {
      const r = run(profile, o);
      expect(lastRows(r), `${profile} ${o}`).toEqual(EXPECTED);
      expect(verdicts(r)).toHaveLength(1);
      expect(verdicts(r)[0].kind).toBe('equivalent');
    }
  });

  it('variantes de estadísticas (A1): ausentes, incompletas, desactualizadas segura e insegura', () => {
    expect(pick(run('lake', 'all', 'absent'))).toMatchObject({ files: 3, groups: 6, rows: 12, bytes: 288 });
    expect(pick(run('lakehouse', 'all', 'absent'))).toMatchObject({ files: 3, groups: 6, bytes: 288 });
    expect(pick(run('lake', 'all', 'incomplete'))).toMatchObject({ files: 3, groups: 3, rows: 6, bytes: 192 });
    expect(pick(run('lakehouse', 'all', 'incomplete'))).toMatchObject({ files: 2, groups: 3, bytes: 160 });
    const stale = run('lakehouse', 'all', 'stale');
    expect(pick(stale)).toMatchObject({ files: 2, groups: 2, rows: 4, bytes: 128 });
    expect(lastCounters(stale)['statsIgnoredStale']).toBe(1);
    expect(lastRows(stale)).toEqual(EXPECTED);
    const unsafe = run('lakehouse', 'all', 'stale', { statsPolicy: 'trust-stale' });
    expect(pick(unsafe)).toMatchObject({ files: 1, groups: 1, rows: 2, bytes: 64 });
    expect(lastRows(unsafe)).toEqual([{ ciudad: 'Cali', 'sum(importe)': 200000 }, { ciudad: 'Medellín', 'sum(importe)': 150000 }]);
    const v = verdicts(unsafe)[0];
    expect(v.kind).toBe('divergent'); // la variante insegura rotulada nunca es silenciosa
    expect(v.label).toMatch(/INSEGURA/);
  });

  it('todas las combinaciones perfil × variante × optimización construyen y son equivalentes al oráculo salvo la insegura', () => {
    for (const profile of PROFILES) {
      for (const variant of S2_STATS_VARIANTS) {
        for (const o of ['none', 'stats', 'all'] as S2Optimization[]) {
          const r = run(profile, o, variant);
          expect(verdicts(r)[0].kind, `${profile}/${variant}/${o}`).toBe('equivalent');
        }
      }
    }
  });
});

describe('I18 · velocidad y resolución no cambian resultados; stateAt es pura', () => {
  it.each(ALL_RUNS)('%s: acceso aleatorio, por saltos y secuencial dan el mismo estado en cada posición', (_n, run) => {
    const ref = replayAll(run);
    expect(ref).toHaveLength(run.steps.length + 1);
    const rng = createRng(18);
    const order = rng.shuffle(Array.from({ length: run.steps.length + 1 }, (_, i) => i));
    for (const p of order) expect(sameState(at(run, p), ref[p]), `posición ${p}`).toBe(true);
    for (const stride of [1, 2, 5, 7, 16]) {
      let last = 0;
      for (let p = 0; p <= run.steps.length; p += stride) {
        expect(sameState(at(run, p), ref[p])).toBe(true);
        last = p;
      }
      expect(sameState(at(run, run.steps.length), ref[run.steps.length])).toBe(true);
      expect(last).toBeLessThanOrEqual(run.steps.length);
    }
  });

  it('la resolución de keyframes (k = 1, 3, 16, 1000) no cambia ningún estado', () => {
    for (const [id, o] of SCENARIOS.filter(([, x]) => x.profile === 'lakehouse')) {
      const base = ok(buildScenarioRun(id, o));
      for (const k of [1, 3, 16, 1000]) {
        const other = ok(buildScenarioRun(id, { ...o, keyframeEvery: k }));
        expect(other.steps).toEqual(base.steps);
        for (let p = 0; p <= base.steps.length; p++) expect(sameState(at(other, p), at(base, p))).toBe(true);
      }
    }
  });

  it('stateAt no muta la ejecución ni el estado devuelto es compartido con el del keyframe', () => {
    const run = ok(buildS1Evolution({ profile: 'lake' }));
    const snapshot = JSON.stringify(run);
    for (let p = 0; p <= run.steps.length; p += 3) at(run, p);
    expect(JSON.stringify(run)).toBe(snapshot);
    expect(at(run, 5)).toEqual(at(run, 5));
    expect(Object.isFrozen(at(run, 5))).toBe(true);
    expect(() => {
      (at(run, 5).logical as Record<string, unknown>)['x'] = 1;
    }).toThrow();
  });
});

describe('I19 · retroceder reconstruye el mismo estado que avanzar', () => {
  it.each(ALL_RUNS)('%s: recorrido hacia atrás = hacia delante, y avanzar-retroceder-avanzar es estable', (_n, run) => {
    const fwd = Array.from({ length: run.steps.length + 1 }, (_, p) => at(run, p));
    for (let p = run.steps.length; p >= 0; p--) expect(sameState(at(run, p), fwd[p]), `posición ${p}`).toBe(true);
    const mid = Math.floor(run.steps.length / 2);
    const a = at(run, mid);
    at(run, run.steps.length);
    at(run, 0);
    expect(sameState(at(run, mid), a)).toBe(true);
    expect(sameState(at(run, 0), run.initial)).toBe(true);
  });

  it('el estado lógico esperado al retroceder: tras E3 no hay T003; antes de E3 sí (Lakehouse y Warehouse)', () => {
    for (const profile of ['lakehouse', 'warehouse'] as ProfileId[]) {
      const run = ok(buildS1Evolution({ profile }));
      const q = positionsOfResult(run);
      const labelAt = (p: number): string => (at(run, p).analytic['last'] as { label: string }).label;
      const e3 = q.find((p) => labelAt(p).startsWith('E3')) as number;
      const e2 = q.find((p) => labelAt(p).startsWith('E2')) as number;
      expect(Object.keys(at(run, e3).logical)).not.toContain('T003');
      expect(Object.keys(at(run, e2).logical)).toContain('T003');
      expect((at(run, e2).logical['T002'] as JsonObject)['importe']).toBe(65000);
      expect(Object.keys(at(run, e3).logical).sort()).toEqual(['T001', 'T002', 'T007', 'T008']);
    }
  });
});

describe('I20 · la semilla reproduce el escenario', () => {
  it('misma semilla y parámetros → ejecución idéntica (JSON), para los tres escenarios y perfiles', () => {
    for (const [id, o] of SCENARIOS) {
      const a = ok(buildScenarioRun(id, { ...o, seed: 777 }));
      const b = ok(buildScenarioRun(id, { ...o, seed: 777 }));
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });

  it('S0 con llegada barajada: la semilla fija el orden; semillas distintas pueden ordenar distinto y el resultado sigue siendo 280000', () => {
    const orders = new Set<string>();
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const a = ok(buildS0Load({ profile: 'lakehouse', shuffleArrival: true, seed }));
      const b = ok(buildS0Load({ profile: 'lakehouse', shuffleArrival: true, seed }));
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      orders.add(JSON.stringify(a.params['arrival']));
      expect(verdicts(a).every((v) => v.kind === 'equivalent')).toBe(true);
      const total = positionsOfResult(a)[0];
      expect((at(a, total).analytic['last'] as { rows: unknown[] }).rows).toEqual([{ 'sum(importe)': 280000 }]);
    }
    expect(orders.size).toBeGreaterThan(1);
  });
});

describe('I22 · el plan mostrado es el plan ejecutado', () => {
  it.each(ALL_RUNS)('%s: en cada consulta, ids del plan = ids del trace, mismo orden, y cada contador visible es el del trace', (_n, run) => {
    const byQuery = new Map<string, Step[]>();
    for (const s of run.steps) if (s.queryId !== null && s.kind === 'query-operator') byQuery.set(s.queryId, [...(byQuery.get(s.queryId) ?? []), s]);
    expect(byQuery.size).toBeGreaterThan(0);
    for (const [q, steps] of byQuery) {
      expect(steps.map((s) => s.operatorId), q).toEqual(steps.map((_, i) => `op${i + 1}`));
      for (const s of steps) {
        expect(s.operatorId).toBe((s.output as JsonObject)['traceOperatorId']);
        expect((s.input as JsonObject)['planMatchesTrace']).toBe(true);
        expect(s.metrics).toEqual((s.output as JsonObject)['counters']);
      }
      expect(steps[0].component).toBe('ResolveTable');
      expect(steps[steps.length - 1].component).toBe('Result');
    }
  });
});

describe('robustez (I15): nunca lanza', () => {
  const run = ok(buildS0Load({ profile: 'lakehouse' }));
  it('stateAt con posiciones y ejecuciones inválidas devuelve un resultado con motivo', () => {
    for (const p of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, run.steps.length + 1, 10 ** 12, '3' as unknown as number, null as unknown as number, undefined as unknown as number]) {
      const r = stateAt(run, p);
      expect(r.status).toBe('invalid');
      if (r.status === 'invalid') expect(r.reason.length).toBeGreaterThan(0);
    }
    expect(stateAt(null as unknown as Run, 0).status).toBe('invalid');
    expect(stateAt({} as unknown as Run, 0).status).toBe('invalid');
    expect(stateAt({ ...run, keyframes: [] } as Run, run.steps.length).status).toBe('ok'); // sin keyframes: parte del inicial
    expect(sameState((stateAt({ ...run, keyframes: [] } as Run, 20) as { state: RunState }).state, at(run, 20))).toBe(true);
    expect(stateAt({ ...run, keyframeEvery: Number.NaN } as Run, 5).status).toBe('ok');
    expect(stateAt({ ...run, steps: [{} as Step] } as Run, 1).status).toBe('invalid'); // delta ausente → fallo controlado
    expect(stepAt(run, 0)).toBeNull();
    expect(stepAt(run, 1)?.kind).toBe('ingest');
  });

  it('los constructores rechazan parámetros inválidos con motivo y no lanzan', () => {
    const bad: [string, unknown][] = [
      ['perfil', { profile: 'x' }], ['null', null], ['semilla', { profile: 'lake', seed: 1.5 }], ['keyframe 0', { profile: 'lake', keyframeEvery: 0 }],
      ['modo', { profile: 'lake', mode: 'zz' }], ['deleteKind', { profile: 'lake', deleteKind: 'zz' }],
    ];
    for (const [n, o] of bad) {
      for (const id of ['S0-load', 'S1-evolution', 'S2-read'] as const) {
        const r = buildScenarioRun(id, o as ScenarioOptions);
        expect(r.status, `${n}/${id}`).toBe('rejected');
        if (r.status === 'rejected') expect(r.reason.length).toBeGreaterThan(3);
      }
    }
    expect(buildS2Read({ profile: 'lake', variant: 'zz' as S2StatsVariant }).status).toBe('rejected');
    expect(buildS2Read({ profile: 'lake', optimization: 'zz' as S2Optimization }).status).toBe('rejected');
    expect(buildS2Read({ profile: 'lake', statsPolicy: 'zz' as 'safe' }).status).toBe('rejected');
    expect(buildScenarioRun('S9' as 'S0-load', { profile: 'lake' }).status).toBe('rejected');
  });

  it('SECTIONS cubre todas las secciones del estado', () => {
    expect([...SECTIONS]).toEqual(['raw', 'logical', 'physical', 'metadata', 'analytic', 'counters']);
    for (const s of SECTIONS) expect(at(run, 0)[s]).toEqual({});
  });
});
