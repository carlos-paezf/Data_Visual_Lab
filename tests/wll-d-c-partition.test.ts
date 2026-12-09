/** Incremento D · capítulo 7 (particionamiento): escenario con el motor real, contenido y vistas. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PROFILES } from '../src/simulations/warehouse-lake-lakehouse/domain';
import { S2_ROWS } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { stateAt } from '../src/simulations/warehouse-lake-lakehouse/domain/replay';
import { buildAnyScenario } from '../src/simulations/warehouse-lake-lakehouse/integration';
import { CITY_QUERY_LABEL, D7_THRESHOLDS, D7_VARIANTS, MES_QUERY_LABEL, NO_OPT_LABEL } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-d-c';
import { StorageExplorer } from '../src/simulations/warehouse-lake-lakehouse/components/views/StorageExplorer';
import { ch07 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch07';
import { chapterById } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { profileFacts } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { filesOf, queriesOf, runFor, stateOf, totalsOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { storageObjects } from '../src/simulations/warehouse-lake-lakehouse/state/models-d';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';
import { fmtInt } from '../src/simulations/warehouse-lake-lakehouse/content/format';

const text = (m: string): string => m.replace(/<[^>]+>/g, ' ');
const VARIANTS = Object.keys(D7_VARIANTS) as (keyof typeof D7_VARIANTS)[];
const run = (v: string) => runFor('D7-partition', { profile: 'lake', variantId: v });
const tot = (v: string, label: string) => {
  const q = queriesOf(run(v)).find((x) => x.label === label);
  if (!q) throw new Error(label);
  return totalsOf(q.operators);
};

describe('D7-partition · escenario (motor real)', () => {
  it('construye las cuatro variantes y rechaza lo inválido sin lanzar', () => {
    for (const v of VARIANTS) expect(buildAnyScenario('D7-partition', { profile: 'lake', variantId: v }).status).toBe('ok');
    expect(buildAnyScenario('D7-partition', { profile: 'lake', variantId: 'nada' }).status).toBe('rejected');
    for (const p of PROFILES.filter((x) => x !== 'lake')) expect(buildAnyScenario('D7-partition', { profile: p, variantId: 'mes' }).status).toBe('rejected');
    expect(buildAnyScenario('D7-partition', { profile: 'lake', seed: 1.5 }).status).toBe('rejected');
  });
  it('determinista (I20) y reproducible hacia atrás (I18/I19)', () => {
    const a = buildAnyScenario('D7-partition', { profile: 'lake', variantId: 'mes' });
    const b = buildAnyScenario('D7-partition', { profile: 'lake', variantId: 'mes' });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    if (a.status !== 'ok') return;
    const n = a.run.steps.length;
    for (const k of [n, 7, n - 2, 3, 0, n]) expect(JSON.stringify(stateAt(a.run, k))).toBe(JSON.stringify(stateAt(a.run, k)));
  });
  it('particionar no pierde ni duplica filas (I3) y todas las consultas son equivalentes al oráculo', () => {
    for (const v of VARIANTS) {
      const r = run(v);
      const rows = storageObjects(stateOf(r, r.steps.length)).reduce((a, o) => a + o.rows, 0);
      expect(rows).toBe(S2_ROWS.length);
      expect(profileFacts(r).final.map((x) => x.verdict.kind)).toEqual(['equivalent', 'equivalent', 'equivalent']);
    }
  });
  it('la poda por partición beneficia solo a la consulta que filtra por la clave', () => {
    expect(tot('mes', MES_QUERY_LABEL)).toMatchObject({ filesCandidates: 6, filesSkippedByPartition: 3, filesOpened: 3 });
    expect(tot('mes', CITY_QUERY_LABEL).filesSkippedByPartition).toBe(0);
    expect(tot('ciudad', CITY_QUERY_LABEL)).toMatchObject({ filesSkippedByPartition: 4, filesOpened: 2 });
    expect(tot('ciudad', MES_QUERY_LABEL).filesSkippedByPartition).toBe(0);
    expect(tot('sin-particion', MES_QUERY_LABEL).filesSkippedByPartition).toBe(0);
    expect(tot('mes', NO_OPT_LABEL).filesOpened).toBe(6);
    expect(tot('mes', MES_QUERY_LABEL).bytesSimulated).toBeLessThan(tot('mes', NO_OPT_LABEL).bytesSimulated);
  });
  it('alta cardinalidad: una carpeta y un archivo pequeño por fila, explosión detectada y más costo que la partición por mes', () => {
    const r = run('alta-cardinalidad');
    const meta = stateOf(r, r.steps.length).metadata['partitionMetrics'] as Record<string, number | boolean>;
    expect(meta).toMatchObject({ partitions: 24, files: 24, smallFiles: 24, exploded: true, rowsLoaded: 24 });
    expect(tot('alta-cardinalidad', MES_QUERY_LABEL).filesOpened).toBe(24);
    expect(tot('alta-cardinalidad', MES_QUERY_LABEL).bytesSimulated).toBeGreaterThan(tot('mes', MES_QUERY_LABEL).bytesSimulated);
    expect(D7_THRESHOLDS.smallFileRows).toBe(3);
  });
  it('ExecTrace.files: las decisiones por archivo suman los contadores en cada consulta', () => {
    for (const v of VARIANTS) {
      for (const q of queriesOf(run(v))) {
        const t = totalsOf(q.operators);
        const f = filesOf(q);
        expect(f.length).toBe(t.filesCandidates);
        expect(f.filter((x) => x.opened).length).toBe(t.filesOpened);
        expect(f.filter((x) => x.mechanism === 'partition' && x.decision === 'discarded').length).toBe(t.filesSkippedByPartition);
      }
    }
  });
});

describe('Capítulo 7 · contenido y vistas', () => {
  it('registrado con ≤ 2 conceptos núcleo, cuatro variantes y preguntas completas', () => {
    expect(chapterById(7)).toBe(ch07.chapter);
    expect(ch07.chapter.terms.core.length).toBeLessThanOrEqual(2);
    expect(ch07.chapter.variants.map((v) => v.id)).toEqual(VARIANTS);
    expect(ch07.questions.length).toBeGreaterThanOrEqual(4);
    for (const x of ch07.questions) for (const k of ['objective', 'context', 'demo', 'answer', 'why'] as const) expect(x[k].length).toBeGreaterThan(10);
  });
  it('la conclusión usa cifras del dominio y las cifras de las vistas son las del dominio', () => {
    for (const v of VARIANTS) {
      const view = buildView(7, v, 'lake', { profile: 'lake', format: 'parquet', optimization: 'all' }, 10_000);
      const concl = ch07.chapter.conclusion(view.facts);
      const t = tot(v, MES_QUERY_LABEL);
      expect(concl).toContain(`${t.filesOpened} de ${t.filesCandidates}`);
      expect(concl).toContain(fmtInt(t.bytesSimulated));
      const props = { view, hidden: new Set<string>(), locked: false, reducedMotion: true };
      const storage = renderToStaticMarkup(createElement(StorageExplorer, props));
      const objs = storageObjects(view.focus.state);
      expect(storage).toContain('data-testid="storage-tree"');
      expect(objs.length).toBe(v === 'alta-cardinalidad' ? 24 : 6);
      expect(text(storage)).toContain('SIMULADOS');
    }
  });
});
