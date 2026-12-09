/** S2 / Q-S2: cifras exactas de D.3 y del Apéndice A1, equivalencia con el oráculo, errores, versiones y mutación. */
import { describe, expect, it } from 'vitest';
import type { DataFile, DeleteFileRef, MutationHooks } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { EMPTY_CATALOG, registerFromStore } from '../src/simulations/warehouse-lake-lakehouse/domain/catalog';
import { planQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/planner';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { planMatchesTrace, queryMetrics, traceEvents } from '../src/simulations/warehouse-lake-lakehouse/domain/query/metrics';
import { renderPlanJson, renderSql } from '../src/simulations/warehouse-lake-lakehouse/domain/query/render';
import { compareWithOracle } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import type { OracleSource } from '../src/simulations/warehouse-lake-lakehouse/domain/reference';
import {
  S2_PARTITION_SPEC,
  S2_QUERY,
  S2_ROWS,
  S2_SCHEMA,
  S2_STATS_VARIANTS,
  S2_TABLE,
  s2Files,
} from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import type { S2StatsVariant } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { markCorrupt } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { deleteObject, putObject, storeFrom } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore';
import type { FileFormat, Optimizations, Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import { OPTIMIZATIONS_ALL, OPTIMIZATIONS_NONE } from '../src/simulations/warehouse-lake-lakehouse/domain/types';
import { fakeReader, io, okRows, s2Fixture, snapshotOf, totalsOf } from './wll-helpers';

const ORACLE: OracleSource = { kind: 'history', history: { schema: S2_SCHEMA, initial: S2_ROWS, entries: [] } };
const EXPECTED = [
  { ciudad: 'Bogotá', 'sum(importe)': 120000 },
  { ciudad: 'Cali', 'sum(importe)': 200000 },
  { ciudad: 'Medellín', 'sum(importe)': 150000 },
];
const opt = (o: Partial<Optimizations>): Optimizations => ({ ...OPTIMIZATIONS_NONE, ...o });

function pick(r: ReturnType<typeof totalsOf>) {
  return { files: r.filesOpened, groups: r.groupsRead, columns: r.columnsRead, examined: r.rowsExamined, afterPushdown: r.rowsAfterPushdown, returned: r.rowsReturned, bytes: r.bytesSimulated };
}

describe('Q-S2 · Lake (Parquet): tabla D.3', () => {
  const fx = s2Fixture('lake');
  const run = (o: Optimizations) => runQuery(S2_QUERY, fx.ctx, { optimizations: o });

  it('sin optimización: 6 archivos, 12 grupos, 4 columnas, 24 filas, 816 B', () => {
    const r = run(OPTIMIZATIONS_NONE);
    expect(okRows(r)).toEqual(EXPECTED);
    expect(pick(totalsOf(r))).toEqual({ files: 6, groups: 12, columns: 4, examined: 24, afterPushdown: 24, returned: 3, bytes: 816 });
    expect(totalsOf(r).footersRead).toBe(6);
  });

  it('+ partition pruning: 3 archivos, 6 grupos, 4 columnas, 12 filas, 408 B', () => {
    const r = run(opt({ partitionPruning: true }));
    expect(pick(totalsOf(r))).toMatchObject({ files: 3, groups: 6, columns: 4, examined: 12, bytes: 408 });
    expect(totalsOf(r).filesSkippedByPartition).toBe(3);
    expect(okRows(r)).toEqual(EXPECTED);
  });

  it('+ projection pruning: 3 archivos, 6 grupos, 2 columnas, 12 filas, 288 B', () => {
    const r = run(opt({ partitionPruning: true, projectionPruning: true }));
    expect(pick(totalsOf(r))).toMatchObject({ files: 3, groups: 6, columns: 2, examined: 12, bytes: 288 });
  });

  it('+ estadísticas por grupo: 3 archivos (F5 se abre y se descarta), 2 grupos, 4 filas, 160 B', () => {
    const r = run(opt({ partitionPruning: true, projectionPruning: true, dataSkipping: true }));
    expect(pick(totalsOf(r))).toMatchObject({ files: 3, groups: 2, columns: 2, examined: 4, afterPushdown: 4, bytes: 160 });
    expect(totalsOf(r).groupsSkipped).toBe(4);
    expect(totalsOf(r).filesSkippedByStats).toBe(0); // en Lake no hay FileSkip: abrir el pie es obligatorio
    expect(okRows(r)).toEqual(EXPECTED);
  });

  it('pushdown: con él el lector entrega 3 filas; sin él entrega las filas examinadas y Filter descarta', () => {
    const all = opt({ partitionPruning: true, projectionPruning: true, dataSkipping: true });
    const on = runQuery(S2_QUERY, fx.ctx, { optimizations: { ...all, predicatePushdown: true } });
    const off = runQuery(S2_QUERY, fx.ctx, { optimizations: all });
    expect(totalsOf(on).rowsAfterPushdown).toBe(3);
    expect(totalsOf(off).rowsAfterPushdown).toBe(4);
    expect(totalsOf(on).rowsExamined).toBe(4);
    if (off.status === 'ok') {
      const f = off.trace.operators.find((o) => o.kind === 'Filter')!;
      expect(f.counters).toMatchObject({ rowsIn: 4, rowsOut: 3 });
    }
    // sin partition pruning el filtro mes se evalúa sobre filas materializadas desde la ruta: noviembre no contamina
    const noPrune = runQuery(S2_QUERY, fx.ctx, { optimizations: opt({ predicatePushdown: true }) });
    expect(totalsOf(noPrune).rowsExamined).toBe(24);
    expect(totalsOf(noPrune).rowsAfterPushdown).toBe(3);
    expect(okRows(noPrune)).toEqual(EXPECTED);
  });

  it('contadores distintos en el plan: partición, proyección, skipping y pushdown son operadores/contadores separados', () => {
    const r = run(OPTIMIZATIONS_ALL);
    if (r.status !== 'ok') throw new Error('ok');
    const kinds = r.plan.operators.map((o) => o.kind);
    expect(kinds).toEqual(['ResolveTable', 'ResolveMetadata', 'ListOrSelectFiles', 'PartitionPrune', 'OpenFile', 'RowGroupSkip', 'Scan', 'Filter', 'Aggregate', 'Result']);
    expect(r.trace.operators.find((o) => o.kind === 'PartitionPrune')!.counters.filesSkippedByPartition).toBe(3);
    expect(r.trace.operators.find((o) => o.kind === 'RowGroupSkip')!.counters.groupsSkipped).toBe(4);
  });
});

describe('Q-S2 · Lake (CSV): orientado a filas, sin pie ni estadísticas', () => {
  const fx = s2Fixture('lake', 'complete', 'csv');
  it('proyección sin ahorro; skipping inexistente; resultado idéntico', () => {
    const base = runQuery(S2_QUERY, fx.ctx, { optimizations: OPTIMIZATIONS_NONE });
    expect(pick(totalsOf(base))).toMatchObject({ files: 6, groups: 6, columns: 4, examined: 24, bytes: 624 });
    expect(totalsOf(base).footersRead).toBe(0);
    const part = runQuery(S2_QUERY, fx.ctx, { optimizations: opt({ partitionPruning: true }) });
    expect(pick(totalsOf(part))).toMatchObject({ files: 3, examined: 12, bytes: 312 });
    const proj = runQuery(S2_QUERY, fx.ctx, { optimizations: opt({ partitionPruning: true, projectionPruning: true }) });
    expect(totalsOf(proj).bytesSimulated).toBe(312);
    expect(totalsOf(proj).columnsRead).toBe(4);
    const full = runQuery(S2_QUERY, fx.ctx, { optimizations: OPTIMIZATIONS_ALL, formatHint: 'csv' });
    expect(pick(totalsOf(full))).toMatchObject({ files: 3, examined: 12, bytes: 312 });
    expect(totalsOf(full).groupsSkipped).toBe(0);
    if (full.status === 'ok') expect(full.plan.ignored.map((i) => i.optimization).sort()).toEqual(['dataSkipping', 'projectionPruning']);
    expect(okRows(full)).toEqual(EXPECTED);
  });
});

describe('Q-S2 · Lakehouse y Warehouse con instantáneas a mano', () => {
  for (const profile of ['lakehouse', 'warehouse'] as const) {
    it(`${profile}: estadísticas de metadatos → F5 se descarta sin abrirlo: 2 archivos, 2 grupos, 128 B`, () => {
      const fx = s2Fixture(profile);
      const r = runQuery(S2_QUERY, fx.ctx);
      expect(pick(totalsOf(r))).toMatchObject({ files: 2, groups: 2, columns: 2, examined: 4, afterPushdown: 3, returned: 3, bytes: 128 });
      expect(totalsOf(r).filesSkippedByStats).toBe(1);
      expect(totalsOf(r).filesSkippedByPartition).toBe(3);
      expect(okRows(r)).toEqual(EXPECTED);
      const ids = r.status === 'ok' ? r.plan.operators.map((o) => o.kind) : [];
      expect(ids).toContain('FileSkip');
    });
    it(`${profile}: sin optimización lee 816 B; con partición y proyección 288 B`, () => {
      const fx = s2Fixture(profile);
      expect(pick(totalsOf(runQuery(S2_QUERY, fx.ctx, { optimizations: OPTIMIZATIONS_NONE })))).toMatchObject({ files: 6, groups: 12, columns: 4, examined: 24, bytes: 816 });
      expect(pick(totalsOf(runQuery(S2_QUERY, fx.ctx, { optimizations: opt({ partitionPruning: true, projectionPruning: true }) })))).toMatchObject({ files: 3, groups: 6, columns: 2, bytes: 288 });
    });
  }
});

describe('Apéndice A1 · variantes de estadísticas', () => {
  const expectLake: Record<string, { files: number; groups: number; examined: number; bytes: number }> = {
    absent: { files: 3, groups: 6, examined: 12, bytes: 288 },
    incomplete: { files: 3, groups: 3, examined: 6, bytes: 192 },
    stale: { files: 3, groups: 2, examined: 4, bytes: 160 }, // «no aplica»: el pie viaja con el archivo
  };
  for (const v of ['absent', 'incomplete', 'stale'] as const) {
    it(`Lake · ${v}`, () => {
      const r = runQuery(S2_QUERY, s2Fixture('lake', v).ctx);
      expect(pick(totalsOf(r))).toMatchObject(expectLake[v]);
      expect(okRows(r)).toEqual(EXPECTED);
    });
  }

  const expectLH: Record<string, { files: number; groups: number; examined: number; bytes: number }> = {
    absent: { files: 3, groups: 6, examined: 12, bytes: 288 },
    incomplete: { files: 2, groups: 3, examined: 6, bytes: 160 },
    stale: { files: 2, groups: 2, examined: 4, bytes: 128 },
  };
  for (const profile of ['lakehouse', 'warehouse'] as const) {
    for (const v of ['absent', 'incomplete', 'stale'] as const) {
      it(`${profile} · ${v}`, () => {
        const r = runQuery(S2_QUERY, s2Fixture(profile, v).ctx);
        expect(pick(totalsOf(r))).toMatchObject(expectLH[v]);
        expect(okRows(r)).toEqual(EXPECTED);
        expect(totalsOf(r).statsIgnoredStale).toBe(v === 'stale' ? 1 : 0);
      });
    }

    it(`${profile} · desactualizadas, INSEGURA (rotulada): 1 archivo, 1 grupo, 2 filas, 64 B; sin Bogotá; veredicto divergent`, () => {
      const fx = s2Fixture(profile, 'stale');
      const r = runQuery(S2_QUERY, fx.ctx, { optimizations: { ...OPTIMIZATIONS_ALL, statsPolicy: 'trust-stale' } });
      expect(pick(totalsOf(r))).toMatchObject({ files: 1, groups: 1, examined: 2, bytes: 64 });
      expect(okRows(r)).toEqual([
        { ciudad: 'Cali', 'sum(importe)': 200000 },
        { ciudad: 'Medellín', 'sum(importe)': 150000 },
      ]);
      const v = compareWithOracle(S2_QUERY, ORACLE, r, profile);
      expect(v.kind).toBe('divergent');
      if (v.kind === 'divergent') {
        expect(v.architecture).toBe(profile);
        expect(v.keys).toContain('ciudad=Bogotá');
        expect(v.reason).toContain('pérdida');
      }
    });
  }
});

describe('I1/I2/I21 · todas las variantes válidas × optimizaciones × formatos = oráculo', () => {
  const combos: Optimizations[] = [];
  for (let m = 0; m < 16; m++) {
    combos.push({ partitionPruning: !!(m & 1), projectionPruning: !!(m & 2), dataSkipping: !!(m & 4), predicatePushdown: !!(m & 8), statsPolicy: 'safe' });
  }
  const formats: Record<string, FileFormat[]> = { lake: ['parquet', 'csv', 'json', 'avro'], lakehouse: ['parquet'], warehouse: ['segment'] };
  it('equivalent en cada combinación', () => {
    let n = 0;
    for (const profile of ['lake', 'lakehouse', 'warehouse'] as const) {
      for (const format of formats[profile]) {
        for (const variant of S2_STATS_VARIANTS) {
          const fx = s2Fixture(profile, variant as S2StatsVariant, format);
          for (const o of combos) {
            const r = runQuery(S2_QUERY, fx.ctx, { optimizations: o });
            expect(compareWithOracle(S2_QUERY, ORACLE, r, profile)).toEqual({ kind: 'equivalent' });
            expect(okRows(r)).toEqual(EXPECTED);
            n++;
          }
        }
      }
    }
    expect(n).toBe(16 * 4 * 6);
  });
});

describe('I22 · el plan mostrado es el ejecutado', () => {
  it('ids y orden del plan = ids y orden de la traza; el plan no tiene contadores; JSON/SQL se generan del mismo objeto', () => {
    for (const profile of ['lake', 'lakehouse', 'warehouse'] as const) {
      for (const o of [OPTIMIZATIONS_ALL, OPTIMIZATIONS_NONE]) {
        const fx = s2Fixture(profile);
        const r = runQuery(S2_QUERY, fx.ctx, { optimizations: o });
        if (r.status !== 'ok') throw new Error('ok');
        expect(r.trace.operators.map((x) => x.id)).toEqual(r.plan.operators.map((x) => x.id));
        expect(planMatchesTrace(r.plan, r)).toBe(true);
        expect(JSON.stringify(r.plan)).not.toMatch(/counters|rowsExamined|bytesSimulated|filesOpened/);
        expect(renderPlanJson(r.plan)).not.toContain('counters');
        const withTrace = JSON.parse(renderPlanJson(r.plan, r.trace)) as { operators: { id: string; counters: Record<string, number> }[] };
        expect(withTrace.operators.map((x) => x.id)).toEqual(r.plan.operators.map((x) => x.id));
        expect(withTrace.operators.find((x) => x.counters.bytesSimulated !== undefined && x.counters.groupsRead !== undefined)!.counters.bytesSimulated).toBe(r.trace.totals.bytesSimulated - (r.trace.operators.find((x) => x.kind === 'OpenFile')!.counters.bytesSimulated));
        expect(traceEvents(r.plan, r)).toHaveLength(r.plan.operators.length);
        // el plan por separado coincide con el del resultado
        expect(planQuery(S2_QUERY, { profile, source: r.plan.source, optimizations: o }).operators.map((x) => x.id)).toEqual(r.plan.operators.map((x) => x.id));
      }
    }
    const sql = renderSql(S2_QUERY);
    expect(sql).toContain("WHERE mes = '2026-12'");
    expect(sql).toContain('importe >= 100000');
    expect(sql).toContain('GROUP BY ciudad');
    expect(sql).toContain('SUM(importe)');
    expect(sql.split('\n')[0]).toContain('ANSI');
  });
});

describe('I17 · no disponible ≠ 0, y errores sin resultado parcial', () => {
  it('versión expirada o desconocida → unavailable con motivo; las métricas son null con motivo', () => {
    const fx = s2Fixture('lakehouse');
    const reader = fakeReader([snapshotOf({ ...fx.snapshot!, versionId: 1 }), snapshotOf({ ...fx.snapshot!, versionId: 2, parentId: 1 })], { expired: [1] });
    const ctx: ExecContext = { ...fx.ctx, reader };
    const exp = runQuery({ ...S2_QUERY, version: 1 }, ctx);
    expect(exp.status).toBe('unavailable');
    if (exp.status === 'unavailable') {
      expect(exp.reason).toBe('expired');
      expect(exp.detail).toContain('ni cero');
      expect('rows' in exp).toBe(false);
    }
    expect(queryMetrics(exp).values.bytesSimulated).toBeNull();
    expect(queryMetrics(exp).reasons.bytesSimulated).toContain('no disponible');
    expect((runQuery({ ...S2_QUERY, version: 9 }, ctx) as { reason: string }).reason).toBe('unknown-version');
    expect(runQuery({ ...S2_QUERY, version: 2 }, ctx).status).toBe('ok');
    expect(runQuery(S2_QUERY, { ...fx.ctx, reader: fakeReader([fx.snapshot!], { lost: true }) }).status).toBe('unavailable');
    expect(compareWithOracle(S2_QUERY, ORACLE, exp, 'lakehouse').kind).toBe('not-evaluable');
    // Lake sin historial
    const lake = runQuery({ ...S2_QUERY, version: 3 }, s2Fixture('lake').ctx);
    expect(lake.status).toBe('unavailable');
    // oráculo: versión inexistente
    expect(compareWithOracle({ ...S2_QUERY, version: 4 }, ORACLE, runQuery(S2_QUERY, fx.ctx)).kind).toBe('not-evaluable');
  });

  it('archivo referenciado inexistente → missing-file (Lakehouse y Lake por catálogo), nunca parcial', () => {
    const fx = s2Fixture('lakehouse');
    const gone = deleteObject(fx.store, fx.files[3].path).store; // F4
    const r = runQuery(S2_QUERY, { ...fx.ctx, store: gone });
    expect(r.status).toBe('error');
    if (r.status === 'error') {
      expect(r.kind).toBe('missing-file');
      expect(r.path).toBe(fx.files[3].path);
      expect(r.failedAt).toBe(r.plan!.operators.find((o) => o.kind === 'OpenFile')!.id);
      expect('rows' in r).toBe(false);
    }
    expect(compareWithOracle(S2_QUERY, ORACLE, r, 'lakehouse').kind).toBe('divergent');
    // Lake por catálogo: referencia colgante
    const lake = s2Fixture('lake');
    const catalog = registerFromStore(EMPTY_CATALOG, lake.store, { tableId: S2_TABLE, location: 'lake/ventas_lectura/', schema: S2_SCHEMA, partitionSpec: S2_PARTITION_SPEC }, 1);
    const lost = deleteObject(lake.store, lake.files[4].path).store; // F5 desaparece tras catalogar
    const rc = runQuery(S2_QUERY, { profile: 'lake', store: lost, lake: { kind: 'catalog', catalog, tableId: S2_TABLE } }, { optimizations: OPTIMIZATIONS_NONE });
    expect(rc.status === 'error' && rc.kind).toBe('missing-file');
    // por listado el archivo simplemente no aparece (lectura inconsistente demostrable): resultado distinto del oráculo
    const rl = runQuery(S2_QUERY, { ...lake.ctx, store: deleteObject(lake.store, lake.files[3].path).store });
    expect(compareWithOracle(S2_QUERY, ORACLE, rl, 'lake').kind).toBe('divergent');
  });

  it('archivo corrupto → corrupt-file; esquema incompatible → schema-incompatible; consulta inválida; no autorizado', () => {
    const fx = s2Fixture('lake');
    const bad = putObject(fx.store, markCorrupt(fx.files[3] as DataFile));
    const rc = runQuery(S2_QUERY, { ...fx.ctx, store: bad.ok ? bad.store : fx.store });
    expect(rc.status === 'error' && rc.kind).toBe('corrupt-file');
    // F4 reescrito con importe como texto (parquet tipado string): incompatible con el esquema de lectura (long)
    const textual = io.build({
      path: fx.files[3].path,
      format: 'parquet',
      schema: { ...S2_SCHEMA, fields: S2_SCHEMA.fields.map((f) => (f.name === 'importe' ? { ...f, type: 'string' as const } : f)) },
      rows: S2_ROWS.slice(12, 16).map((r) => ({ ...r, importe: String(r.importe) })),
      partitionSpec: ['mes'],
      rowsPerGroup: 2,
      fileVersion: 1,
      writtenAt: 9,
    });
    const s2 = putObject(fx.store, textual);
    const ri = runQuery(S2_QUERY, { ...fx.ctx, store: s2.ok ? s2.store : fx.store });
    expect(ri.status === 'error' && ri.kind).toBe('schema-incompatible');
    // CSV con valor no numérico en el cuerpo
    const csvF = s2Files(io, { format: 'csv' });
    const dirty = { ...csvF[3], groups: [{ ...csvF[3].groups[0], columns: { ...csvF[3].groups[0].columns, importe: ['12x', 1, 2, 3] } }] } as DataFile;
    const csvStore = storeFrom([...csvF.slice(0, 3), dirty, ...csvF.slice(4)]);
    const rd = runQuery(S2_QUERY, { profile: 'lake', store: csvStore, lake: { kind: 'listing', location: 'lake/ventas_lectura/', schema: S2_SCHEMA, partitionSpec: ['mes'] } });
    expect(rd.status === 'error' && rd.kind).toBe('schema-incompatible');

    const cases: unknown[] = [
      null,
      { table: 'x' },
      { ...S2_QUERY, select: ['no_existe'], groupBy: ['no_existe'] },
      { ...S2_QUERY, aggregates: [{ fn: 'sum', column: 'ciudad' }] },
      { ...S2_QUERY, filters: [{ column: 'importe', op: '>=', value: 'abc' }] },
      { ...S2_QUERY, filters: [{ column: 'importe', op: 'LIKE', value: 1 }] },
      { ...S2_QUERY, version: -3 },
      { ...S2_QUERY, aggregates: [{ fn: 'sum', column: '*' }] },
    ];
    for (const c of cases) {
      const r = runQuery(c, fx.ctx);
      expect(r.status === 'error' && r.kind).toBe('invalid-query');
      if (r.status === 'error') expect((r.problems ?? []).length).toBeGreaterThan(0);
    }
    const denied = runQuery(S2_QUERY, { ...fx.ctx, authorize: () => ({ allowed: false, reason: 'rol Analista sin acceso al bruto' }) });
    expect(denied.status === 'error' && denied.kind).toBe('unauthorized');
    expect(compareWithOracle(S2_QUERY, ORACLE, denied).kind).toBe('not-evaluable');
  });
});

describe('Archivos de borrado (position y equality) y viaje en el tiempo con instantáneas a mano', () => {
  const posDel: DeleteFileRef = { kind: 'position', path: 'lh/del/p1', target: s2Files(io, { base: 'lh/ventas_lectura' })[5].path, positions: [1], sizeBytes: 40 };
  const eqDel: DeleteFileRef = { kind: 'equality', path: 'lh/del/e1', keyFieldIds: [1], keys: [['L21']], appliesBeforeVersion: 2, sizeBytes: 24 };

  it('position: la fila 1 de F6 (L22, Cali 200000) desaparece; bytes = 128 + 40; oráculo con delete L22', () => {
    const fx = s2Fixture('lakehouse');
    const snap = snapshotOf({ ...fx.snapshot!, versionId: 2, parentId: 1, operation: 'delete', deleteFiles: [posDel] });
    const ctx: ExecContext = { ...fx.ctx, reader: fakeReader([fx.snapshot!, snap]) };
    const r = runQuery(S2_QUERY, ctx);
    expect(okRows(r)).toEqual([
      { ciudad: 'Bogotá', 'sum(importe)': 120000 },
      { ciudad: 'Medellín', 'sum(importe)': 150000 },
    ]);
    expect(totalsOf(r)).toMatchObject({ deleteFilesRead: 1, bytesSimulated: 168 });
    const src: OracleSource = { kind: 'history', history: { schema: S2_SCHEMA, initial: S2_ROWS, entries: [{ kind: 'data', changes: [{ op: 'delete', key: ['L22'] }] }] } };
    expect(compareWithOracle(S2_QUERY, src, r, 'lakehouse').kind).toBe('equivalent');
    // viaje en el tiempo: V1 sigue viendo Cali
    const v1 = runQuery({ ...S2_QUERY, version: 1 }, ctx);
    expect(okRows(v1)).toEqual(EXPECTED);
    expect(compareWithOracle({ ...S2_QUERY, version: 1 }, src, v1).kind).toBe('equivalent');
    expect(v1.status === 'ok' && v1.snapshotVersion).toBe(1);
    // sin pushdown ni skipping el resultado es el mismo (I2 con borrados)
    expect(okRows(runQuery(S2_QUERY, ctx, { optimizations: OPTIMIZATIONS_NONE }))).toEqual(okRows(r));
  });

  it('equality: borra L21 (Medellín 150000) solo en archivos añadidos antes de la versión; la clave se lee aunque no se proyecte', () => {
    const fx = s2Fixture('lakehouse');
    const snap = snapshotOf({ ...fx.snapshot!, versionId: 2, parentId: 1, operation: 'delete', deleteFiles: [eqDel] });
    const ctx: ExecContext = { ...fx.ctx, reader: fakeReader([fx.snapshot!, snap]) };
    const r = runQuery(S2_QUERY, ctx);
    expect(okRows(r)).toEqual([
      { ciudad: 'Bogotá', 'sum(importe)': 120000 },
      { ciudad: 'Cali', 'sum(importe)': 200000 },
    ]);
    expect(totalsOf(r).columnsRead).toBe(3); // ciudad, importe y la clave txn necesaria para el borrado
    // un archivo añadido en la misma versión del borrado NO se ve afectado
    const files = snap.files.map((f) => (f.path.includes('F6') ? { ...f, addedInVersion: 2 } : f));
    const ctx2: ExecContext = { ...fx.ctx, reader: fakeReader([fx.snapshot!, snapshotOf({ ...snap, files })]) };
    expect(okRows(runQuery(S2_QUERY, ctx2))).toEqual([
      { ciudad: 'Bogotá', 'sum(importe)': 120000 },
      { ciudad: 'Cali', 'sum(importe)': 200000 },
      { ciudad: 'Medellín', 'sum(importe)': 150000 },
    ]);
  });
});

describe('Mutación focalizada: desactivar la comprobación de statsFileVersion', () => {
  /** La misma aserción que protege la política segura (estadísticas desactualizadas ⇒ resultado correcto). */
  function staleVariantIsSafe(hooks?: MutationHooks): boolean {
    const out: boolean[] = [];
    for (const profile of ['lakehouse', 'warehouse'] as const) {
      const fx = s2Fixture(profile, 'stale');
      const r = runQuery(S2_QUERY, { ...fx.ctx, hooks });
      const rows = r.status === 'ok' ? r.rows.map((x) => ({ ...x })) : [];
      out.push(JSON.stringify(rows) === JSON.stringify(EXPECTED) && compareWithOracle(S2_QUERY, ORACLE, r, profile).kind === 'equivalent');
    }
    return out.every(Boolean);
  }
  it('sin mutación la variante S2-stale es correcta', () => {
    expect(staleVariantIsSafe()).toBe(true);
  });
  it('con skipStatsVersionCheck la prueba de seguridad FALLA (la mutación se detecta) y el veredicto es divergent', () => {
    expect(staleVariantIsSafe({ skipStatsVersionCheck: true })).toBe(false);
    const fx = s2Fixture('lakehouse', 'stale');
    const r = runQuery(S2_QUERY, { ...fx.ctx, hooks: { skipStatsVersionCheck: true } });
    expect(compareWithOracle(S2_QUERY, ORACLE, r, 'lakehouse').kind).toBe('divergent');
  });
});

describe('Consultas adicionales (nulos, count, min/max, orden, join)', () => {
  it('count(*), min, max y orden descendente; agregado vacío → count 0 y sum null con motivo', () => {
    const fx = s2Fixture('lakehouse');
    const q: Query = { table: S2_TABLE, select: ['ciudad'], filters: [], groupBy: ['ciudad'], aggregates: [{ fn: 'count', column: '*' }, { fn: 'min', column: 'importe' }, { fn: 'max', column: 'importe' }, { fn: 'avg', column: 'importe', alias: 'prom' }], orderBy: [{ column: 'count(*)', direction: 'desc' }] };
    const r = runQuery(q, fx.ctx);
    expect(compareWithOracle(q, ORACLE, r, 'lakehouse').kind).toBe('equivalent');
    const empty: Query = { table: S2_TABLE, select: [], filters: [{ column: 'importe', op: '>', value: 10 ** 9 }], groupBy: [], aggregates: [{ fn: 'sum', column: 'importe' }, { fn: 'count', column: '*' }] };
    const e = runQuery(empty, fx.ctx);
    expect(okRows(e)).toEqual([{ 'sum(importe)': null, 'count(*)': 0 }]);
    if (e.status === 'ok') expect(e.nullReasons[0].reason).toContain('sin valores');
    expect(compareWithOracle(empty, ORACLE, e, 'lakehouse').kind).toBe('equivalent');
  });
});
