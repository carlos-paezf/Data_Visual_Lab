/** Incremento D · fork A · escenarios D2…D5: reproducción hacia atrás, determinismo, veredictos, rechazo atómico, intermedia divergente y CAS. */
import { describe, expect, it } from 'vitest';
import type { ProfileId } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { replayAll, sameState, stateAt } from '../src/simulations/warehouse-lake-lakehouse/domain/replay';
import type { JsonObject, Run } from '../src/simulations/warehouse-lake-lakehouse/domain/run';
import { D_BUILDERS_A } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-d-a';
import { cityTotals, profileFacts } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { storageObjects } from '../src/simulations/warehouse-lake-lakehouse/state/models-d';

type Id = 'D2-storage' | 'D3-warehouse' | 'D4-lake' | 'D5-lakehouse';
type Case = readonly [Id, ProfileId, string];
const CASES: readonly Case[] = [
  ['D2-storage', 'lake', 'objetos'], ['D2-storage', 'warehouse', 'tabla-gestionada'],
  ['D3-warehouse', 'warehouse', 'estrella'], ['D3-warehouse', 'warehouse', 'schema-on-write'], ['D3-warehouse', 'warehouse', 'dml-retencion'],
  ['D4-lake', 'lake', 'sin-catalogo'], ['D4-lake', 'lake', 'catalogo-carpeta'],
  ['D5-lakehouse', 'lakehouse', 'commit'], ['D5-lakehouse', 'lakehouse', 'cas'],
];
function build(id: Id, profile: ProfileId, variantId: string, extra: object = {}): Run {
  const r = D_BUILDERS_A[id]!({ profile, variantId, ...extra });
  if (r.status !== 'ok') throw new Error(`rechazado: ${r.reason}`);
  return r.run;
}
const at = (run: Run, p: number) => { const s = stateAt(run, p); if (s.status !== 'ok') throw new Error(s.reason); return s.state; };
const verdicts = (run: Run): string[] => run.steps.filter((s) => s.kind === 'verdict').map((s) => String((s.output as JsonObject)['kind']));

describe('D-A · forma de los pasos, reproducción y determinismo', () => {
  it.each(CASES)('%s · %s · %s: diez campos K3, ids únicos y todo JSON', (id, profile, variant) => {
    const run = build(id, profile, variant);
    expect(run.steps.length).toBeGreaterThan(3);
    expect(new Set(run.steps.map((s) => s.id)).size).toBe(run.steps.length);
    for (const s of run.steps) {
      for (const k of ['id', 'kind', 'location', 'component', 'input', 'output', 'metadataUsed', 'metrics', 'codeRef', 'explanation', 'limitation'] as const) expect(s[k], `${s.id}.${k}`).toBeDefined();
      expect(s.explanation.length).toBeGreaterThan(10);
    }
    expect(JSON.parse(JSON.stringify(run))).toEqual(run);
  });

  it.each(CASES)('%s · %s · %s: hacia atrás y hacia delante coinciden y es determinista', (id, profile, variant) => {
    const run = build(id, profile, variant);
    const all = replayAll(run);
    expect(all.length).toBe(run.steps.length + 1);
    for (let p = run.steps.length; p >= 0; p--) expect(sameState(at(run, p), all[p]), `posición ${p}`).toBe(true);
    expect(JSON.stringify(build(id, profile, variant))).toBe(JSON.stringify(run));
    expect(JSON.stringify(build(id, profile, variant, { keyframeEvery: 3 }).steps)).toBe(JSON.stringify(run.steps));
  });

  it('variante o perfil que no corresponden son un rechazo con motivo, nunca una excepción', () => {
    for (const [id, bad] of [
      ['D2-storage', { profile: 'lake', variantId: 'no-existe' }], ['D2-storage', { profile: 'warehouse', variantId: 'objetos' }],
      ['D3-warehouse', { profile: 'lake', variantId: 'estrella' }], ['D4-lake', { profile: 'lakehouse', variantId: 'sin-catalogo' }],
      ['D5-lakehouse', { profile: 'lake', variantId: 'cas' }],
    ] as const) {
      const r = D_BUILDERS_A[id]!(bad as never);
      expect(r.status, `${id} ${JSON.stringify(bad)}`).toBe('rejected');
      if (r.status === 'rejected') expect(r.reason.length).toBeGreaterThan(5);
    }
  });
});

describe('D2 · tipos de datos y almacenamiento', () => {
  it('Lake: los objetos opacos están en el almacén, no se leen y la consulta no los cuenta', () => {
    const run = build('D2-storage', 'lake', 'objetos');
    const objs = storageObjects(at(run, run.steps.length), { includeRaw: true });
    const opaque = objs.filter((o) => !o.tabular);
    expect(opaque.map((o) => o.name).sort()).toEqual(['contrato_proveedor.pdf', 'foto_fachada.jpg']);
    expect(opaque.map((o) => o.bytes).sort((a, b) => a - b)).toEqual([184320, 2097152]);
    expect(opaque.every((o) => o.rows === 0)).toBe(true);
    expect(verdicts(run).every((v) => v === 'equivalent')).toBe(true);
  });
  it('Warehouse: no expone segmentos como archivos', () => {
    const run = build('D2-storage', 'warehouse', 'tabla-gestionada');
    const objs = storageObjects(at(run, run.steps.length), { includeRaw: true });
    expect(objs.length).toBeGreaterThan(0);
    expect(objs.every((o) => o.format === 'segment')).toBe(true);
  });
  it('Warehouse: el lote con una columna desconocida se rechaza de forma atómica', () => {
    const run = build('D2-storage', 'warehouse', 'tabla-gestionada');
    const idx = run.steps.findIndex((s) => s.kind === 'schema-reject');
    expect(idx).toBeGreaterThan(0);
    expect(String(run.steps[idx].output['reason'])).toBe('invariant');
    const before = at(run, idx);
    const after = at(run, idx + 1);
    expect(after.metadata['current']).toBe(before.metadata['current']);
    expect(storageObjects(after, { includeRaw: true }).length).toBe(storageObjects(before, { includeRaw: true }).length);
  });
});

describe('D3 · Data Warehouse', () => {
  it('estrella: el total por ciudad coincide con el oráculo (Bogotá 175.000, Cali 55.000, Medellín 50.000)', () => {
    const f = profileFacts(build('D3-warehouse', 'warehouse', 'estrella'));
    const city = f.final.find((x) => x.query.label.includes('ciudad'))!;
    expect(city.verdict.kind).toBe('equivalent');
    const byCity = cityTotals(city.rows);
    expect(Object.keys(byCity).length).toBe(3);
    expect(byCity).toEqual({ Bogotá: 175000, Cali: 55000, Medellín: 50000 });
  });
  it('schema-on-write: el lote inválido se rechaza completo, la versión no cambia y el bruto se conserva', () => {
    const run = build('D3-warehouse', 'warehouse', 'schema-on-write');
    const idx = run.steps.findIndex((s) => s.kind === 'schema-reject');
    expect(idx).toBeGreaterThan(0);
    const before = at(run, idx);
    const after = at(run, idx + 1);
    expect(after.metadata['current']).toBe(before.metadata['current']);
    expect(after.metadata['versions']).toEqual(before.metadata['versions']);
    const raw = storageObjects(at(run, run.steps.length), { includeRaw: true }).filter((o) => o.status === 'external');
    expect(raw.length).toBe(2);
    const f = profileFacts(run);
    const control = f.final.find((x) => x.query.label.includes('control'))!;
    const fixed = f.final.find((x) => x.query.label.includes('lote corregido'))!;
    expect(control.verdict.kind).toBe('equivalent');
    expect(fixed.verdict.kind).toBe('equivalent');
    expect(fixed.total).not.toBe(control.total);
  });
  it('dml-retencion: UPDATE 295.000, DELETE 220.000 y la versión 1 expira: no evaluable, ni vigente ni cero', () => {
    const f = profileFacts(build('D3-warehouse', 'warehouse', 'dml-retencion'));
    const get = (t: string) => f.final.find((x) => x.query.label.includes(t))!;
    expect(get('UPDATE').total).toBe(295000);
    expect(get('DELETE').total).toBe(220000);
    expect(get('versión 1').verdict.kind).toBe('not-evaluable');
    expect(get('versión 1').total).toBeNull();
  });
});

describe('D4 · Data Lake', () => {
  it('sin catálogo: la lectura intermedia es divergente (290.000 frente a 330.000) y el final equivalente', () => {
    const f = profileFacts(build('D4-lake', 'lake', 'sin-catalogo'));
    const mid = f.intermediate.find((x) => x.verdict.kind === 'divergent')!;
    expect(mid).toBeDefined();
    expect(mid.total).toBe(290000);
    const end = f.final.find((x) => x.query.label.includes('al terminar el trabajo'))!;
    expect(end.total).toBe(330000);
    expect(end.verdict.kind).toBe('equivalent');
  });
  it('catálogo de carpeta: quien lista (300.000) diverge y el motor con catálogo (280.000) es equivalente', () => {
    const run = build('D4-lake', 'lake', 'catalogo-carpeta');
    const f = profileFacts(run);
    const listed = f.final.find((x) => x.query.label.includes('lista la carpeta'))!;
    const cat = f.final.find((x) => x.query.label.includes('con catálogo'))!;
    expect(listed.total).toBe(300000);
    expect(listed.verdict.kind).toBe('divergent');
    expect(cat.total).toBe(280000);
    expect(cat.verdict.kind).toBe('equivalent');
    const unreg = storageObjects(at(run, run.steps.length), { includeRaw: true }).filter((o) => o.status === 'unregistered');
    expect(unreg.map((o) => o.name)).toEqual(['part-9000.parquet']);
  });
});

describe('D5 · Lakehouse', () => {
  it('commit: durante la escritura el lector ve 280.000 (versión anterior) y tras publicar 300.000', () => {
    const run = build('D5-lakehouse', 'lakehouse', 'commit');
    const f = profileFacts(run);
    expect(f.intermediate.length).toBe(0);
    const during = f.final.find((x) => x.query.label.includes('durante la escritura'))!;
    const after = f.final.find((x) => x.query.label.includes('tras la publicación'))!;
    expect(during.total).toBe(280000);
    expect(after.total).toBe(300000);
    expect(verdicts(run).every((v) => v === 'equivalent')).toBe(true);
    const mid = storageObjects(at(run, during.query.last + 1), { includeRaw: true });
    expect(mid.filter((o) => o.status === 'candidate').length).toBeGreaterThanOrEqual(1);
  });
  it('cas: el segundo escritor aborta, la versión vigente es la del primero y quedan 2 huérfanos', () => {
    const run = build('D5-lakehouse', 'lakehouse', 'cas');
    const fail = run.steps.findIndex((s) => s.kind === 'cas-failed');
    expect(fail).toBeGreaterThan(0);
    const before = at(run, fail);
    const after = at(run, fail + 1);
    expect(after.metadata['current']).toBe(before.metadata['current']);
    const end = at(run, run.steps.length);
    expect(storageObjects(end, { includeRaw: true }).filter((o) => o.status === 'orphan').length).toBe(2);
    const f = profileFacts(run);
    expect(f.final[0].total).toBe(295000);
    expect(f.final[0].verdict.kind).toBe('equivalent');
  });
});
