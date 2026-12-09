/** Incremento D · fork B · escenarios D6-formats y D8-metadata: pasos K3, reproducción, determinismo, veredictos y cifras del dominio. */
import { describe, expect, it } from 'vitest';
import type { ProfileId } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { replayAll, sameState, stateAt } from '../src/simulations/warehouse-lake-lakehouse/domain/replay';
import type { JsonObject, Run, Step } from '../src/simulations/warehouse-lake-lakehouse/domain/run';
import { D_BUILDERS_B } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-d-b';
import { buildAnyScenario } from '../src/simulations/warehouse-lake-lakehouse/integration';
import { profileFacts } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { metadataModel, storageObjects } from '../src/simulations/warehouse-lake-lakehouse/state/models-d';
import { queriesOf, totalsOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';

type Case = readonly ['D6-formats' | 'D8-metadata', ProfileId, string];
const CASES: readonly Case[] = [
  ['D6-formats', 'lake', 'mismo-contenido'], ['D6-formats', 'lake', 'parquet-no-tabla'], ['D6-formats', 'lakehouse', 'parquet-no-tabla'],
  ['D8-metadata', 'lakehouse', 'catalogo-tabla'], ['D8-metadata', 'lakehouse', 'evolucion-fieldid'], ['D8-metadata', 'lake', 'evolucion-fieldid'],
];
function build(id: Case[0], profile: ProfileId, variantId: string, extra: object = {}): Run {
  const r = D_BUILDERS_B[id]!({ profile, variantId, ...extra });
  if (r.status !== 'ok') throw new Error(`rechazado: ${r.reason}`);
  return r.run;
}
const at = (run: Run, p: number) => { const s = stateAt(run, p); if (s.status !== 'ok') throw new Error(s.reason); return s.state; };
const verdicts = (run: Run): string[] => run.steps.filter((s) => s.kind === 'verdict').map((s) => String((s.output as JsonObject)['kind']));

describe('D-B · forma de los pasos, reproducción y determinismo', () => {
  it.each(CASES)('%s · %s · %s: diez campos K3, ids únicos y todo JSON', (id, profile, variant) => {
    const run = build(id, profile, variant);
    expect(run.steps.length).toBeGreaterThan(5);
    expect(new Set(run.steps.map((s) => s.id)).size).toBe(run.steps.length);
    for (const s of run.steps) {
      for (const k of ['id', 'kind', 'location', 'component', 'input', 'output', 'metadataUsed', 'metrics', 'codeRef', 'explanation', 'limitation'] as const) expect(s[k], `${s.id}.${k}`).toBeDefined();
      expect(s.codeRef.text.length).toBeGreaterThan(0);
      expect(s.explanation.length).toBeGreaterThan(10);
      expect(s.limitation.length).toBeGreaterThan(5);
    }
    expect(JSON.parse(JSON.stringify(run))).toEqual(run);
  });

  it.each(CASES)('%s · %s · %s: hacia atrás y hacia delante coinciden (I18/I19) y es determinista (I20)', (id, profile, variant) => {
    const run = build(id, profile, variant);
    const all = replayAll(run);
    expect(all.length).toBe(run.steps.length + 1);
    for (let p = run.steps.length; p >= 0; p--) expect(sameState(at(run, p), all[p]), `posición ${p}`).toBe(true);
    expect(JSON.stringify(build(id, profile, variant))).toBe(JSON.stringify(run));
    expect(JSON.stringify(build(id, profile, variant, { keyframeEvery: 3 }).steps)).toBe(JSON.stringify(run.steps));
  });

  it('parámetros inválidos son un rechazo con motivo, nunca una excepción', () => {
    for (const bad of [{ profile: 'lake', variantId: 'no-existe' }, { profile: 'warehouse', variantId: 'mismo-contenido' }, { profile: 'lakehouse', variantId: 'mismo-contenido' }, { profile: 'nube' as ProfileId }] as const) {
      const r = D_BUILDERS_B['D6-formats']!(bad as never);
      expect(r.status).toBe('rejected');
      if (r.status === 'rejected') expect(r.reason.length).toBeGreaterThan(5);
    }
    expect(D_BUILDERS_B['D8-metadata']!({ profile: 'warehouse', variantId: 'catalogo-tabla' }).status).toBe('rejected');
    expect(buildAnyScenario('D6-formats', { profile: 'lake', variantId: 'mismo-contenido' }).status).toBe('ok');
  });
});

describe('D6 · formatos con el mismo contenido', () => {
  const run = build('D6-formats', 'lake', 'mismo-contenido');
  const facts = profileFacts(run);
  const sizes = run.steps.filter((s) => s.kind === 'lake-put').map((s) => Number(s.metrics['bytesWritten']));
  it('pone cuatro archivos con las mismas 24 filas y tamaños SIMULADOS distintos por formato', () => {
    expect(sizes.length).toBe(4);
    const objs = storageObjects(at(run, run.steps.length));
    expect(objs.map((o) => o.format).sort()).toEqual(['avro', 'csv', 'json', 'parquet']);
    for (const o of objs) expect(o.rows).toBe(24);
    expect(new Set(sizes).size).toBeGreaterThanOrEqual(3);
    const [csv, json, avro, parquet] = sizes;
    expect(json).toBeGreaterThan(csv); // JSON paga el nombre del campo por fila
    expect(avro).toBe(parquet); // mismo pie fijo y mismos anchos: la diferencia está en lo que se puede leer
    expect(objs.find((o) => o.format === 'parquet')!.detail!.footerBytes).toBe(32);
    expect(objs.find((o) => o.format === 'csv')!.detail!.footerBytes).toBe(0);
  });
  it('la consulta devuelve el mismo resultado en los cuatro formatos y el oráculo los marca equivalentes', () => {
    expect(verdicts(run)).toEqual(['equivalent', 'equivalent', 'equivalent', 'equivalent']);
    const rows = facts.final.map((f) => JSON.stringify(f.rows));
    expect(new Set(rows).size).toBe(1);
    expect(facts.final.length).toBe(4);
  });
  it('Parquet lee menos bytes simulados que Avro y CSV con el mismo filtro (proyección de columnas)', () => {
    const reads = queriesOf(run).map((q) => totalsOf(q.operators));
    expect(reads[3].bytesSimulated).toBeLessThan(reads[2].bytesSimulated);
    expect(reads[3].bytesSimulated).toBeLessThan(reads[0].bytesSimulated);
    expect(reads[3].columnsRead).toBeLessThan(reads[0].columnsRead);
    expect(reads[3].footersRead).toBe(1);
    expect(reads[0].footersRead).toBe(0);
  });
});

describe('D6 · Parquet no es un formato de tabla', () => {
  it('Lake: la lectura entre los dos archivos Parquet del cambio es divergente (estado que nunca fue una versión)', () => {
    const run = build('D6-formats', 'lake', 'parquet-no-tabla');
    const f = profileFacts(run);
    expect(f.intermediate.length).toBeGreaterThanOrEqual(1);
    expect(f.intermediate.every((x) => x.verdict.kind === 'divergent')).toBe(true);
    expect(f.final.at(-1)!.verdict.kind).toBe('equivalent');
    expect(f.intermediate[0].total).not.toBe(f.final.at(-1)!.total);
    const parquet = storageObjects(at(run, run.steps.length)).filter((o) => o.format === 'parquet');
    expect(parquet.length).toBe(3);
  });
  it('Lakehouse: el mismo cambio en un solo commit; el lector durante la escritura ve la versión anterior', () => {
    const run = build('D6-formats', 'lakehouse', 'parquet-no-tabla');
    const f = profileFacts(run);
    expect(f.intermediate.length).toBe(0);
    expect(verdicts(run)).toEqual(['equivalent', 'equivalent', 'equivalent']);
    const during = f.final.find((x) => x.query.label.startsWith('lector durante'))!;
    const before = f.final[0];
    expect(during.total).toBe(before.total);
    expect(f.final.at(-1)!.total).not.toBe(before.total);
    expect(run.steps.filter((s) => s.kind === 'cas-publish').length).toBe(2);
  });
});

describe('D8 · catálogo y metadatos', () => {
  const run = build('D8-metadata', 'lakehouse', 'catalogo-tabla');
  it('registra con propietario y administrador, y un commit sin registrar deja el catálogo desactualizado (inspectCatalog real)', () => {
    const inspects = run.steps.filter((s) => s.kind === 'inspect');
    expect(inspects.map((s) => s.metrics['stale'])).toEqual([0, 0, 1, 0]);
    const stale = inspects[2];
    expect(JSON.stringify(stale.output)).toContain('stale-catalog');
    const m = metadataModel(at(run, run.steps.length));
    expect(m.catalog?.owner).toBeTruthy();
    expect(m.catalog?.steward).toBeTruthy();
    expect(m.catalog?.registeredVersion).toBe(2);
    expect(m.current).toBe(2);
    expect(m.hasTableMetadata).toBe(true);
    expect(m.manifest.length).toBeGreaterThan(0);
    expect(m.manifest.every((f) => f.stats !== null)).toBe(true);
    expect(m.versions.map((v) => v.id)).toEqual([0, 1, 2]);
    expect(verdicts(run)).toEqual(['equivalent', 'equivalent']);
  });
  it('antes de registrar la tabla no figura en el catálogo', () => {
    const first = run.steps.findIndex((s) => s.kind === 'inspect');
    expect(metadataModel(at(run, first + 1)).catalog).toBeNull();
  });
});

describe('D8 · evolución de esquema por identificador de campo', () => {
  it('Lakehouse: renombrar importe→monto escribe 0 archivos, lee por el nombre nuevo y es equivalente al oráculo', () => {
    const run = build('D8-metadata', 'lakehouse', 'evolucion-fieldid');
    const change = run.steps.find((s) => s.kind === 'schema-change')!;
    expect(change.metrics['filesRewritten']).toBe(0);
    expect(verdicts(run)).toEqual(['equivalent', 'equivalent']);
    const m = metadataModel(at(run, run.steps.length));
    expect(m.schemas.length).toBe(2);
    const [a, b] = m.schemas;
    expect(a.fields.find((f) => f.id === 3)!.name).toBe('importe');
    expect(b.fields.find((f) => f.id === 3)!.name).toBe('monto');
    expect(m.currentSchemaId).toBe(b.id);
    expect(m.manifest.map((f) => f.path).sort()).toEqual(metadataModel(at(run, run.steps.findIndex((s) => s.kind === 'schema-change'))).manifest.map((f) => f.path).sort());
  });
  it('Lake con CSV: leer por el nombre nuevo da nulos y el veredicto es divergente', () => {
    const run = build('D8-metadata', 'lake', 'evolucion-fieldid');
    const f = profileFacts(run);
    expect(f.final[0].verdict.kind).toBe('equivalent');
    expect(f.final.at(-1)!.verdict.kind).toBe('divergent');
    expect(f.final.at(-1)!.total).toBeNull();
    const change = run.steps.find((s) => s.kind === 'schema-change') as Step;
    expect(change.metrics['filesRewritten']).toBe(0);
    expect(metadataModel(at(run, run.steps.length)).hasTableMetadata).toBe(false);
    expect(storageObjects(at(run, run.steps.length)).every((o) => o.format === 'csv' && o.detail!.fieldIds === false)).toBe(true);
  });
});
