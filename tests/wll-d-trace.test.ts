/** Incremento D · `ExecTrace.files`: decisión por archivo, aditiva. Las sumas por archivo son los contadores agregados. */
import { describe, expect, it } from 'vitest';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { S2_QUERY, S2_STATS_VARIANTS } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { OPTIMIZATIONS_ALL, OPTIMIZATIONS_NONE, type ExecTrace, type Optimizations } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import { PROFILES, type FileFormat } from '../src/simulations/warehouse-lake-lakehouse/domain';
import { buildScenarioRun } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-run';
import { filesOf, queriesOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { s2Fixture } from './wll-helpers';

const LEVELS: Readonly<Record<string, Optimizations>> = {
  none: OPTIMIZATIONS_NONE,
  partition: { ...OPTIMIZATIONS_NONE, partitionPruning: true },
  projection: { ...OPTIMIZATIONS_NONE, partitionPruning: true, projectionPruning: true },
  stats: { ...OPTIMIZATIONS_NONE, partitionPruning: true, projectionPruning: true, dataSkipping: true },
  all: OPTIMIZATIONS_ALL,
  unsafe: { ...OPTIMIZATIONS_ALL, statsPolicy: 'trust-stale' },
};

function sums(t: ExecTrace) {
  const f = t.files;
  return {
    candidates: f.length,
    opened: f.filter((x) => x.opened).length,
    groupsRead: f.reduce((a, x) => a + x.groupsRead, 0),
    groupsSkipped: f.reduce((a, x) => a + x.groupsSkipped, 0),
    byPartition: f.filter((x) => x.decision === 'discarded' && x.mechanism === 'partition').length,
    byStatsUnopened: f.filter((x) => x.decision === 'discarded' && !x.opened && x.mechanism === 'stats').length,
    stale: f.filter((x) => x.statsIgnored).length,
  };
}

describe('ExecTrace.files · las sumas por archivo son los contadores agregados', () => {
  for (const profile of PROFILES) {
    for (const variant of S2_STATS_VARIANTS) {
      for (const [level, opt] of Object.entries(LEVELS)) {
        const formats: FileFormat[] = profile === 'lake' ? ['parquet', 'csv'] : [profile === 'warehouse' ? 'segment' : 'parquet'];
        for (const format of formats) {
          it(`${profile} · ${format} · estadísticas ${variant} · ${level}`, () => {
            const fx = s2Fixture(profile, variant, format);
            const r = runQuery(S2_QUERY, fx.ctx, { optimizations: opt, formatHint: format });
            expect(r.status).toBe('ok');
            if (r.status !== 'ok') return;
            const s = sums(r.trace);
            const t = r.trace.totals;
            expect(s.candidates).toBe(t.filesCandidates);
            expect(s.opened).toBe(t.filesOpened);
            expect(s.groupsRead).toBe(t.groupsRead);
            expect(s.groupsSkipped).toBe(t.groupsSkipped);
            expect(s.byPartition).toBe(t.filesSkippedByPartition);
            expect(s.byStatsUnopened).toBe(t.filesSkippedByStats);
            expect(s.stale).toBe(t.statsIgnoredStale);
            // un archivo no abierto nunca lee grupos; uno descartado no lee ninguno
            for (const f of r.trace.files) {
              if (!f.opened) expect(f.groupsRead + f.groupsSkipped).toBe(0);
              if (f.decision === 'discarded') expect(f.groupsRead).toBe(0);
              if (f.mechanism === 'none') expect(f.groupsSkipped).toBe(0);
            }
          });
        }
      }
    }
  }

  it('Lake con Parquet y estadísticas completas: F5 se abre para leer su pie y se descarta por estadísticas; F1–F3 se podan por la ruta', () => {
    const r = runQuery(S2_QUERY, s2Fixture('lake').ctx, { optimizations: LEVELS.stats, formatHint: 'parquet' });
    if (r.status !== 'ok') throw new Error('no ok');
    const by = new Map(r.trace.files.map((f) => [f.path.split('/').slice(-1)[0], f]));
    for (const n of ['F1.parquet', 'F2.parquet', 'F3.parquet']) expect(by.get(n)).toMatchObject({ opened: false, decision: 'discarded', mechanism: 'partition' });
    expect(by.get('F5.parquet')).toMatchObject({ opened: true, decision: 'discarded', mechanism: 'stats', groupsRead: 0, groupsSkipped: 2 });
    expect(by.get('F4.parquet')).toMatchObject({ opened: true, decision: 'read', mechanism: 'stats', groupsRead: 1, groupsSkipped: 1 });
    expect(by.get('F6.parquet')).toMatchObject({ opened: true, decision: 'read', mechanism: 'stats', groupsRead: 1, groupsSkipped: 1 });
    expect(r.trace.files.map((f) => f.path)).toEqual([...r.trace.files.map((f) => f.path)].sort());
  });

  it('Lakehouse: el manifiesto descarta F5 sin abrirlo (mecanismo estadísticas, abierto = no)', () => {
    const r = runQuery(S2_QUERY, s2Fixture('lakehouse').ctx, { optimizations: LEVELS.stats, formatHint: 'parquet' });
    if (r.status !== 'ok') throw new Error('no ok');
    const f5 = r.trace.files.find((f) => f.path.endsWith('F5.parquet'));
    expect(f5).toMatchObject({ opened: false, decision: 'discarded', mechanism: 'stats' });
  });

  it('estadística desactualizada con política segura: F4 se marca con la estadística ignorada y se lee', () => {
    const r = runQuery(S2_QUERY, s2Fixture('lakehouse', 'stale').ctx, { optimizations: LEVELS.all, formatHint: 'parquet' });
    if (r.status !== 'ok') throw new Error('no ok');
    const f4 = r.trace.files.find((f) => f.path.endsWith('F4.parquet'));
    expect(f4).toMatchObject({ statsIgnored: true, opened: true });
    expect(r.trace.files.filter((f) => f.statsIgnored)).toHaveLength(1);
  });

  it('sin optimización: todos los archivos se abren y se leen con mecanismo «ninguno»', () => {
    const r = runQuery(S2_QUERY, s2Fixture('lake').ctx, { optimizations: LEVELS.none, formatHint: 'parquet' });
    if (r.status !== 'ok') throw new Error('no ok');
    expect(r.trace.files).toHaveLength(6);
    for (const f of r.trace.files) expect(f).toMatchObject({ opened: true, decision: 'read', mechanism: 'none', groupsRead: 2, groupsSkipped: 0 });
  });

  it('aditivo: la traza que llega a la reproducción conserva los mismos contadores y la decisión por archivo coincide con la del motor', () => {
    const res = buildScenarioRun('S2-read', { profile: 'lake', optimization: 'all' });
    if (res.status !== 'ok') throw new Error('rechazado');
    const q = queriesOf(res.run)[0];
    expect(q.planMatchesTrace).toBe(true);
    const fixture = runQuery(S2_QUERY, s2Fixture('lake').ctx, { optimizations: OPTIMIZATIONS_ALL, formatHint: 'parquet' });
    if (fixture.status !== 'ok') throw new Error('no ok');
    expect(filesOf(q).map((f) => ({ ...f, path: f.path.split('/').slice(-1)[0] }))).toEqual(fixture.trace.files.map((f) => ({ ...f, path: f.path.split('/').slice(-1)[0] })));
  });
});
