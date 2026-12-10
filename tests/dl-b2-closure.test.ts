/** Cierre E (R1/R2): hallazgos de dominio con prueba que falla antes y pasa después. */
import { describe, expect, it } from 'vitest';
import { queryLineage } from '../src/simulations/data-lineage/domain/query';


import type { Change, ImpactResult, LineageQuery, PipelineRun, RootCauseResult } from '../src/simulations/data-lineage/domain';
import { reconcile } from '../src/simulations/data-lineage/domain/graph';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { scenarioConfig } from '../src/simulations/data-lineage/domain/data/scenario';
import type { PipelineConfig } from '../src/simulations/data-lineage/domain';
import { rowKeys } from '../src/simulations/data-lineage/domain/query/datasets';
import { staleDatasets } from '../src/simulations/data-lineage/domain/metrics';
import { incidentById } from '../src/simulations/data-lineage/domain/incidents';
import { realQueryLineage } from './dl-bint-deps';
import { ctxFor, engineRun } from './dl-b2-helpers';

function okData<D>(r: { status: string; data?: unknown; reason?: string }): D {
  if (r.status !== 'ok') throw new Error(`${r.status}: ${r.reason}`);
  return r.data as D;
}
const impact = (run: PipelineRun, change: Change, mode: 'potential' | 'effective' = 'effective') =>
  queryLineage(run, { kind: 'impact', change, mode } as LineageQuery, ctxFor('custodio'));

describe('R1-1 · I7: cambiar la clave de deduplicación (txn)', () => {
  const cases: Change[] = [
    { kind: 'set-cell', source: 'ventas', row: { key: 'T001' }, column: 'txn', value: 'T003' },
    { kind: 'set-cell', source: 'ventas', row: { key: 'T003' }, column: 'txn', value: 'T001' },
    { kind: 'set-cell', source: 'ventas', row: { key: 'T002' }, column: 'txn', value: 'T007' },
    { kind: 'set-cell', source: 'ventas', row: { key: 'T006' }, column: 'txn', value: 'T099' },
  ] as Change[];
  for (const c of cases) {
    it(`falseNegatives = [] para ${JSON.stringify(c)}`, () => {
      const d = okData<ImpactResult>(impact(engineRun('S0'), c));
      expect(d.falseNegatives).toEqual([]);
    });
  }
  it('el potencial ensancha a nivel de fila en la tabla deduplicada y siguientes', () => {
    const d = okData<ImpactResult>(impact(engineRun('S0'), cases[0], 'potential'));
    const ds = new Set(d.potential.map((i) => i.node.dataset));
    expect(ds.has('dedup.transacciones')).toBe(true);
    expect(ds.has('silver.ventas')).toBe(true);
    expect(ds.has('gold.ventas_ciudad')).toBe(true);
  });
  it('un cambio nulo de txn sigue sin impacto efectivo', () => {
    const d = okData<ImpactResult>(impact(engineRun('S0'), { kind: 'set-cell', source: 'ventas', row: { key: 'T002' }, column: 'txn', value: 'T002' } as Change));
    expect(d.effective).toEqual([]);
  });
  it('el motor emite integration/group-key desde la clave de deduplicación a cada columna del destino', () => {
    const run = engineRun('S0');
    const ids = run.emitted.edges.filter((x) => x.kind === 'integration' && x.to.startsWith('col:dedup.transacciones.')).map((x) => x.id);
    expect(ids.sort()).toEqual(
      ['txn', 'cliente', 'importe_cop', 'fecha'].map((c) => `col:val.transacciones.txn|integration|group-key|col:dedup.transacciones.${c}`).sort(),
    );
    expect(run.catalog.edges.some((x) => x.kind === 'integration' && x.to === 'col:dedup.transacciones.importe_cop')).toBe(true);
  });
  it('txn -> n_ventas sigue siendo value/aggregate: COUNT cumple I1 (cada fila aporta 1) y la pertenencia va por group-key', () => {
    const run = engineRun('S0');
    const e = run.emitted.edges.filter((x) => x.from === 'col:silver.ventas.txn' && x.to === 'col:gold.ventas_ciudad.n_ventas');
    expect(e.map((x) => `${x.kind}/${x.role}`)).toEqual(['value/aggregate']);
  });
  it('un cambio de clave no marca como removidas ni añadidas filas que no cambiaron (identidad clave#ocurrencia)', () => {
    const d = okData<ImpactResult>(impact(engineRun('S0'), cases[0]));
    const raw = (d.effective ?? []).filter((i) => i.node.dataset === 'raw.transacciones').map((i) => `${i.node.id} ${i.change?.delta}`);
    // Solo la fila editada (fila 1): las filas 3 y 5 conservan sus datos aunque cambie su identidad clave#ocurrencia.
    expect(raw).toEqual(['rec:raw.transacciones@1#1 removed', 'rec:raw.transacciones@2#1 added']);
    expect(d.falseNegatives).toEqual([]);
  });
});


describe('R1-2 · rootCause con filas retiradas o excluidas frente a la línea base', () => {
  const base = (dataset: string) => ({ kind: 'version', dataset, version: 1 });
  const rc = (id: 'E3' | 'E4', cell: object, dataset: string) => queryLineage(engineRun(id), { kind: 'rootCause', cell, baseline: base(dataset) } as unknown as LineageQuery, ctxFor('custodio'));
  const total = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' };
  const bogota = { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' };

  it('E3, total: T003 borrada es la candidata, con disposición removed y explica el desvío', () => {
    const d = okData<RootCauseResult>(rc('E3', total, 'ind.total_ventas'));
    expect(d.candidates.length).toBe(1);
    expect(d.candidates[0]).toMatchObject({ source: { dataset: 'ventas.transacciones', key: 'T003', version: 1 }, before: 75000, after: 0, explainsDelta: true, disposition: { kind: 'removed' } });
  });
  it('E3, Bogotá: T003 borrada', () => {
    const d = okData<RootCauseResult>(rc('E3', bogota, 'gold.ventas_ciudad'));
    expect(d.candidates.map((c) => [c.source.key, c.disposition?.kind, c.explainsDelta])).toEqual([['T003', 'removed', true]]);
  });
  it('E4, total: T002 y T007 rechazadas por importe-positivo v2 (ninguna explica sola el desvío)', () => {
    const d = okData<RootCauseResult>(rc('E4', total, 'ind.total_ventas'));
    const by = new Map(d.candidates.map((c) => [c.source.key, c]));
    expect([...by.keys()].sort()).toEqual(['T002', 'T007']);
    for (const k of ['T002', 'T007']) expect(by.get(k)).toMatchObject({ after: 0, disposition: { kind: 'rejected', ruleId: 'importe-positivo', ruleVersion: 2 }, explainsDelta: false });
  });
  it('nunca devuelve ok con candidatos vacíos si hay desvío: not-evaluable con motivo', () => {
    // Desvío con expected y cadena sin filas que lo expliquen distintas del propio valor: el resultado no puede ser ok vacío.
    for (const id of ['S0', 'E1', 'E2', 'E3', 'E4', 'E7', 'E8'] as const) {
      const r = queryLineage(engineRun(id), { kind: 'rootCause', cell: total, expected: 1 } as unknown as LineageQuery, ctxFor('custodio'));
      if (r.status === 'ok') expect((r.data as RootCauseResult).candidates.length, id).toBeGreaterThan(0);
      else expect(r.status === 'not-evaluable' && r.reason.length > 0, id).toBe(true);
    }
  });
});

describe('R1-4 · reconciliación: la versión de la regla no cuenta como «fuera del catálogo»', () => {
  it('E4 (regla v2) no tiene aristas fuera del catálogo', () => {
    expect(reconcile(engineRun('E4')).stats.notInCatalog).toBe(0);
  });
  it('sigue detectando lo que sí falta en el catálogo (S0 con una arista extra no declarada)', () => {
    const run = engineRun('S0');
    const cfg: PipelineConfig = { ...scenarioConfig('S0'), options: { ...scenarioConfig('S0').options, catalog: { extra: [], remove: [{ from: 'col:raw.transacciones.importe_cop', to: 'col:val.transacciones.importe_cop', kind: 'value', role: 'copy', level: 'column' }] } } };
    const r = runPipeline(cfg);
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(reconcile(r.run).stats.notInCatalog).toBe(1);
    expect(reconcile(run).stats.notInCatalog).toBe(0);
  });
});

describe('R1-5 · contributions as-of: related usa la versión de CRM de esa ejecución', () => {
  it('época 1 con C03 → Medellín: Bogotá as-of gold v1 conserva T004 (rejected-by)', () => {
    const base = scenarioConfig('S0');
    const cfg: PipelineConfig = { ...base, epochs: [{ label: 'C03 → Medellín', at: 100_000, reprocess: true, changes: [{ kind: 'set-cell', source: 'clientes', row: { key: 'C03' }, column: 'ciudad', value: 'Medellín' }] }] };
    const res = runPipeline(cfg);
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    const q = { kind: 'contributions', cell: { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'total_cop' }, asOf: { kind: 'version', dataset: 'gold.ventas_ciudad', version: 1 } } as unknown as LineageQuery;
    const d = okData<{ related: { node: { id: string }; relation: string }[] }>(queryLineage(res.run, q, ctxFor('custodio')));
    expect(d.related.map((r) => `${r.node.id} ${r.relation}`)).toContain('rec:raw.transacciones@1#4 rejected-by');
  });
});

describe('R1-6 · fuente retirada, claves nulas y evidencia de inferencia', () => {
  it('drop-source de Ventas: Gold e indicadores quedan desactualizados (no hay versión nueva que lo delate)', () => {
    const cfg: PipelineConfig = { ...scenarioConfig('S0'), epochs: [{ label: 'sin Ventas', at: 100_000, reprocess: true, changes: [{ kind: 'drop-source', source: 'ventas' }] }] };
    const res = runPipeline(cfg);
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    const stale = staleDatasets(res.run);
    for (const d of ['raw.transacciones', 'silver.ventas', 'gold.ventas_ciudad', 'ind.total_ventas', 'ind.ventas_por_ciudad']) expect(stale, d).toContain(d);
    expect(staleDatasets(engineRun('S0'))).toEqual([]);
  });

  it('la ciudad null y la cadena «null» tienen rowKey distinta en Gold', () => {
    const base = scenarioConfig('S0');
    const rows = base.sources.clientes.rows.map((r) => (r.cliente === 'C01' ? { ...r, ciudad: null } : r.cliente === 'C02' ? { ...r, ciudad: 'null' } : r));
    const res = runPipeline({ ...base, sources: { ...base.sources, clientes: { ...base.sources.clientes, rows } } });
    expect(res.status).toBe('ok');
    if (res.status !== 'ok') return;
    const gold = res.run.versions.filter((v) => v.dataset === 'gold.ventas_ciudad').pop();
    expect(gold).toBeDefined();
    if (!gold) return;
    const keys = rowKeys(res.run, gold);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toContain('null');
    expect(keys.some((k) => k !== 'null' && k.includes('null') === false && k.startsWith('\u2205'))).toBe(true);
  });

  it('incidente 12: la evidencia inferredRename sale de la reconciliación (donde ocurre la inferencia), no de las aristas emitidas', () => {
    const def = incidentById(12);
    expect(def).toBeDefined();
    if (!def) return;
    // Una ingesta cuya columna de salida ocupa la posición de la de entrada con otro nombre y los mismos valores: rename-position.
    const run = engineRun('S0');
    const renamed: PipelineRun = {
      ...run,
      versions: run.versions.map((v) => (v.dataset === 'raw.transacciones' ? { ...v, schema: v.schema.map((c) => (c === 'importe_cop' ? 'monto_cop' : c)) } : v)),
      config: { ...run.config, options: { ...run.config.options, inference: true } },
    };
    const ev = def.detect({ run: renamed, deps: { runPipeline, queryLineage: realQueryLineage }, role: 'custodio', resolution: 'run-recorded' });
    expect(ev['inferredRename']).toBeGreaterThan(0);
    // Con la inferencia apagada no hay sugerencias.
    expect(def.detect({ run: { ...renamed, config: { ...renamed.config, options: { ...renamed.config.options, inference: false } } }, deps: { runPipeline, queryLineage: realQueryLineage }, role: 'custodio', resolution: 'run-recorded' })['inferredRename']).toBe(0);
  });
});