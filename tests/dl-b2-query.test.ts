/* B2 · consultas sobre ejecuciones REALES del motor (S0, E1–E8, incidente 4) y sobre el fixture a mano. */
import { describe, expect, it } from 'vitest';
import { queryLineage, resolveValue, redactResult, resolveAsOf, effectiveClassification } from '../src/simulations/data-lineage/domain/query';
import { lookupOf, rowKeys } from '../src/simulations/data-lineage/domain/query/datasets';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { E1_CHANGE, E2_CHANGE, E3_CHANGE, E4_CHANGE, E5_CHANGE, E8_CHANGE, SCENARIO_IDS, scenarioConfig } from '../src/simulations/data-lineage/domain/data/scenario';
import type { Change, ContributionsResult, GraphResult, ImpactResult, LineageQuery, PathsResult, PipelineRun, RootCauseResult } from '../src/simulations/data-lineage/domain';
import { miniRun, RESTRICTED_LITERALS } from './dl-helpers';
import { ctxFor, engineRerun, engineRun } from './dl-b2-helpers';

const total = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;
const gold = (k: string) => ({ dataset: 'gold.ventas_ciudad', rowKey: k, column: 'total_cop' }) as const;
function okData<D>(r: { status: string; data?: unknown; reason?: string }): D {
  if (r.status !== 'ok') throw new Error(`${r.status}: ${r.reason}`);
  return r.data as D;
}
type Role = 'analista' | 'custodio' | 'auditor';
const Q = (run: PipelineRun, q: LineageQuery, role: Role = 'custodio', extra: object = {}) => queryLineage(run, q, ctxFor(role, extra));
const C = (run: PipelineRun, cell: { dataset: string; rowKey: string; column: string }, extra: object = {}, ctx: object = {}) =>
  okData<ContributionsResult>(Q(run, { kind: 'contributions', cell, ...extra } as unknown as LineageQuery, 'custodio', ctx));
const impact = (run: PipelineRun, change: Change, mode: 'potential' | 'effective' = 'effective', ctx: object = {}) => Q(run, { kind: 'impact', change, mode } as LineageQuery, 'custodio', ctx);
const ids = (l: readonly { node: { id: string } }[] | undefined) => (l ?? []).map((i) => i.node.id);

describe('B2 · contribuciones (I1, I2) con el motor', () => {
  const expected: Record<string, number> = { S0: 280000, E1: 295000, E2: 280000, E3: 205000, E4: 175000, E7: 295000, E8: 775000, INC4: 380000 };
  it.each(Object.entries(expected))('%s: la suma reconstruye el Total (I1) y se cumple I2', (id, v) => {
    const run = engineRun(id as 'S0');
    const d = C(run, total);
    expect(d.value).toEqual({ kind: 'value', value: v });
    expect(d.reconstruction).toMatchObject({ kind: 'exact', sum: v, level: 'raw' });
    const set = new Set(d.contributions.map((c) => `${c.source.dataset}@${c.source.version}#${c.source.ordinal}`));
    for (const r of d.related) expect(set.has(r.node.id.slice(4))).toBe(false);
    expect(d.contributions.every((c) => c.status === 'confirmed' && c.multiplicity >= 1)).toBe(true);
  });
  it('S0: contribuyentes T001, T002, T003, T007; rechazada, duplicada y huérfana aparte', () => {
    const d = C(engineRun('S0'), total);
    expect(d.contributions.map((c) => c.source.key)).toEqual(['T001', 'T002', 'T003', 'T007']);
    expect(d.related.map((r) => r.relation).sort()).toEqual(['duplicate-of', 'orphan-of', 'rejected-by']);
    expect(d.contributions[0].via[0]).toBe('rec:raw.transacciones@1#1');
    expect(d.contributions[0].via[d.contributions[0].via.length - 1]).toBe('rec:ind.total_ventas@1#1');
  });
  it('las filas relacionadas son las de SU grupo: Bogotá relaciona T004 (rechazada) y T001#2 (duplicada), no la huérfana T006', () => {
    const run = engineRun('S0');
    const keyed = (cell: { dataset: string; rowKey: string; column: string }) => {
      const d = C(run, cell as never);
      return d.related.map((r) => {
        const m = /^rec:(.+)@(\d+)#(\d+)$/.exec(r.node.id)!;
        const v = lookupOf(run).versionByKey.get(`${m[1]}@${m[2]}`)!;
        return `${rowKeys(run, v)[Number(m[3]) - 1]}:${r.relation}`;
      }).sort();
    };
    expect(keyed(gold('Bogotá'))).toEqual(['T001:duplicate-of', 'T004:rejected-by']);
    // Medellín no tiene filas apartadas: ni T004 (cliente de Bogotá) ni la huérfana (sin ciudad) le corresponden.
    expect(keyed(gold('Medellín'))).toEqual([]);
    // El total, sin agrupar, las relaciona a las tres.
    expect(keyed(total)).toEqual(['T001:duplicate-of', 'T004:rejected-by', 'T006:orphan-of']);
  });
  it('COUNT: n_ventas de Bogotá = 2', () => {
    const d = C(engineRun('S0'), { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'n_ventas' });
    expect(d.reconstruction).toMatchObject({ kind: 'exact', sum: 2 });
    expect(d.contributions.every((c) => c.value === 1)).toBe(true);
  });
  it('incidente 4: T001 contribuye dos veces (multiplicity 2) y I1 sigue exacta', () => {
    const d = C(engineRun('INC4'), gold('Bogotá'));
    expect(d.value).toEqual({ kind: 'value', value: 275000 });
    expect(d.contributions.find((c) => c.source.key === 'T001')?.multiplicity).toBe(2);
    expect(d.distinctSources).toBe(2);
    const t = C(engineRun('INC4'), total);
    expect(t.distinctSources).toBe(4);
    expect(t.contributions.reduce((a, c) => a + c.multiplicity, 0)).toBe(5);
    expect(t.reconstruction).toMatchObject({ kind: 'exact', sum: 380000 });
  });
  it('nivel silver explícito', () => {
    const d = C(engineRun('S0'), total, { level: 'silver' });
    expect(d.reconstruction).toMatchObject({ kind: 'exact', level: 'silver' });
    expect(d.contributions[0].source.dataset).toBe('silver.ventas');
  });
  it('E2: Medellín queda AUSENTE, nunca 0 (I14)', () => {
    const d = C(engineRun('E2'), gold('Medellín'));
    expect(d.value).toEqual({ kind: 'absent', reason: 'no-group-rows' });
    expect(d.reconstruction.kind).toBe('not-evaluable');
    expect(d.contributions).toEqual([]);
  });
  it('E6: evaluable hasta Silver y not-evaluable hasta raw, con el primer eslabón roto', () => {
    const run = engineRun('E6');
    expect(C(run, total).reconstruction).toMatchObject({ kind: 'exact', level: 'silver', sum: 280000 });
    const raw = C(run, total, { level: 'raw' });
    expect(raw.reconstruction).toMatchObject({ kind: 'not-evaluable', brokenAt: 'ver:silver.ventas@1' });
    expect(raw.contributions).toEqual([]);
  });
  it('paginación: shown + hidden = total (I18) y el cursor avanza', () => {
    const run = engineRun('S0');
    const p1 = C(run, total, { page: { cursor: 0, size: 3 } });
    const p2 = C(run, total, { page: { cursor: 3, size: 3 } });
    expect(p1.truncation).toMatchObject({ totalNodes: 4, shownNodes: 3, hiddenNodes: 1 });
    expect(p1.contributions.length + p1.truncation.hiddenNodes).toBe(p1.truncation.totalNodes);
    expect(p2.contributions.map((c) => c.source.key)).toEqual(['T007']);
    expect(p1.distinctSources).toBe(4);
  });
  it.each([[{ cursor: -1, size: 2 }], [{ cursor: 0, size: 0 }], [{ cursor: 1.5, size: 2 }], [{ cursor: 0, size: 99999999 }]])('paginación inválida %j', (page) => {
    expect(Q(engineRun('S0'), { kind: 'contributions', cell: total, page } as unknown as LineageQuery)).toMatchObject({ status: 'invalid' });
  });
  it('celda inválida: dataset, columna y tipos', () => {
    const run = engineRun('S0');
    expect(Q(run, { kind: 'contributions', cell: { ...total, dataset: 'x' } } as unknown as LineageQuery).status).toBe('invalid');
    expect(Q(run, { kind: 'contributions', cell: { ...total, column: 'nada' } } as unknown as LineageQuery).status).toBe('invalid');
    expect(Q(run, { kind: 'contributions', cell: { ...total, rowKey: 5 } } as unknown as LineageQuery).status).toBe('invalid');
  });
  it('fixture a mano: mismo resultado que el motor para S0', () => {
    const d = okData<ContributionsResult>(queryLineage(miniRun(), { kind: 'contributions', cell: total } as unknown as LineageQuery, { role: 'custodio' }));
    expect(d.reconstruction).toMatchObject({ kind: 'exact', sum: 280000 });
    expect(d.contributions.map((c) => c.source.key)).toEqual(['T001', 'T002', 'T003', 'T007']);
  });
});

describe('B2 · as-of (I5, incidente 3)', () => {
  const asOfV1 = { kind: 'version', dataset: 'ind.total_ventas', version: 1 } as const;
  it('run-recorded reconstruye el valor histórico de E7 (280 000); el último es 295 000', () => {
    const run = engineRun('E7');
    const h = C(run, total, { asOf: asOfV1 });
    expect(h.value).toEqual({ kind: 'value', value: 280000 });
    expect(h.reconstruction).toMatchObject({ kind: 'exact', sum: 280000 });
    expect(h.cell.version).toBe(1);
    expect(C(run, total).reconstruction).toMatchObject({ kind: 'exact', sum: 295000 });
  });
  it('naive-latest lee Silver v2 para un Gold v1 y NO reconstruye (mismatch)', () => {
    const d = C(engineRun('E7'), total, { asOf: asOfV1 }, { resolution: 'naive-latest' });
    expect(d.reconstruction).toMatchObject({ kind: 'mismatch', sum: 295000, expected: 280000 });
  });
  it('as of por tiempo: antes de la época se ve v1', () => {
    expect(C(engineRun('E7'), total, { asOf: { kind: 'time', at: 50_000 } }).value).toEqual({ kind: 'value', value: 280000 });
  });
  it('resolución: ancestros por entradas registradas (Clientes sigue en v1 en E7)', () => {
    const r = resolveAsOf(engineRun('E7'), { kind: 'version', dataset: 'ind.total_ventas', version: 2 }, 'run-recorded');
    expect(r.ok && r.plan.versionOf.get('raw.clientes')).toBe(1);
    expect(r.ok && r.plan.versionOf.get('raw.transacciones')).toBe(2);
  });
  it.each([[{ kind: 'version', dataset: 'ind.total_ventas', version: 9 }], [{ kind: 'version', dataset: 'x', version: 1 }], [{ kind: 'time', at: -1 }], [{ kind: 'raro' }]])('as of inválido %j', (asOf) => {
    expect(Q(engineRun('E7'), { kind: 'contributions', cell: total, asOf } as unknown as LineageQuery).status).toBe('invalid');
  });
});

describe('B2 · impacto potencial y efectivo con el motor (A5, I7)', () => {
  const S0 = () => engineRun('S0');
  it('E1: solo `value`, estrechado a registros: potencial = efectivo (10/10)', () => {
    const d = okData<ImpactResult>(impact(S0(), E1_CHANGE));
    expect(d.potential.every((i) => i.narrowing === 'record' || i.node.id.startsWith('tbl:'))).toBe(true);
    expect(d.precision).toEqual({ effectiveInPotential: 10, potential: 10 });
    expect(d.reachableUnchanged).toEqual([]);
    expect(d.falseNegatives).toEqual([]);
    expect(d.effective?.find((i) => i.node.id === 'rec:ind.total_ventas@1#1')?.change).toMatchObject({ before: { kind: 'value', value: 280000 }, after: { kind: 'value', value: 295000 }, delta: 'changed' });
  });
  it('E2: el potencial se ENSANCHA y alcanza el Total, que no cambia', () => {
    const d = okData<ImpactResult>(impact(S0(), E2_CHANGE));
    expect(d.potential.length).toBe(12);
    expect(d.effective?.length).toBe(8);
    expect(ids(d.reachableUnchanged).sort()).toEqual(['rec:gold.ventas_ciudad@1#3', 'rec:ind.total_ventas@1#1', 'rec:ind.ventas_por_ciudad@1#3', 'tbl:consumer.reporte']);
    expect(d.falseNegatives).toEqual([]);
    expect(d.precision).toEqual({ effectiveInPotential: 8, potential: 12 });
    expect(d.effective?.find((i) => i.node.id === 'rec:gold.ventas_ciudad@1#2')?.change).toMatchObject({ delta: 'removed', after: { kind: 'absent' } });
  });
  it('E4: la regla es `control`; Bogotá no cambia y el Total sí', () => {
    const d = okData<ImpactResult>(impact(S0(), E4_CHANGE));
    expect(d.potential.length).toBe(24);
    expect(d.effective?.length).toBe(15);
    expect(ids(d.reachableUnchanged)).toContain('rec:gold.ventas_ciudad@1#1');
    expect(ids(d.effective)).toContain('rec:ind.total_ventas@1#1');
    expect(d.effective?.filter((i) => i.change?.delta === 'removed' && i.node.id.startsWith('rec:gold')).length).toBe(2);
    expect(d.falseNegatives).toEqual([]);
  });
  it('modo potential: sin efectivo; rowsToReprocess frente a rowsTotal', () => {
    const d = okData<ImpactResult>(impact(S0(), E1_CHANGE, 'potential'));
    expect(d.mode).toBe('potential');
    expect(d.effective).toBeUndefined();
    expect(d.rowsToReprocess).toBe(7);
    expect(d.rowsTotal).toBe(33);
  });
  it('I7: el potencial contiene siempre al efectivo (barrido de cambios)', () => {
    const changes: Change[] = [E1_CHANGE, E2_CHANGE, E3_CHANGE, E4_CHANGE, E5_CHANGE, E8_CHANGE,
      { kind: 'delete-row', source: 'ventas', row: { key: 'T001', occurrence: 1 } },
      { kind: 'delete-row', source: 'clientes', row: { key: 'C03' } },
      { kind: 'set-cell', source: 'ventas', row: { key: 'T004' }, column: 'importe_cop', value: 10000 },
      { kind: 'set-cell', source: 'ventas', row: { key: 'T006' }, column: 'cliente', value: 'C01' }] as Change[];
    for (const c of changes) {
      const r = impact(S0(), c);
      if (r.status !== 'ok') continue;
      expect((r.data as ImpactResult).falseNegatives, JSON.stringify(c)).toEqual([]);
    }
  });
  it('I21: un cambio nulo no tiene impacto efectivo', () => {
    const d = okData<ImpactResult>(impact(S0(), { kind: 'set-cell', source: 'ventas', row: { key: 'T002' }, column: 'importe_cop', value: 50000 } as Change));
    expect(d.effective).toEqual([]);
    expect(d.precision).toEqual({ effectiveInPotential: 0, potential: d.potential.length });
  });
  it('incidente 11: con la brecha de emisión el catálogo declara la dependencia y el impacto sigue siendo seguro', () => {
    const c = scenarioConfig('S0');
    const res = runPipeline({ ...c, options: { ...c.options, emissionGaps: [{ processId: 'integrate', epoch: 0, kind: 'integration' }] } });
    if (res.status !== 'ok') throw new Error('rechazada');
    const d = okData<ImpactResult>(impact(res.run, E2_CHANGE));
    expect(d.falseNegatives).toEqual([]);
    expect(ids(d.potential)).toContain('rec:ind.total_ventas@1#1');
  });
  it('sin ctx.rerun el efectivo es not-evaluable; un rerun que rechaza o lanza también', () => {
    const q = { kind: 'impact', change: E1_CHANGE, mode: 'effective' } as LineageQuery;
    expect(queryLineage(S0(), q, { role: 'custodio' }).status).toBe('not-evaluable');
    expect(queryLineage(S0(), q, { role: 'custodio', rerun: () => ({ status: 'rejected', reasons: ['x'] }) } as never).status).toBe('not-evaluable');
    expect(queryLineage(S0(), q, { role: 'custodio', rerun: () => { throw new Error('boom'); } } as never).status).toBe('not-evaluable');
  });
  it('la reejecución recibe la configuración base + una época con el cambio', () => {
    let seen: unknown;
    queryLineage(S0(), { kind: 'impact', change: E1_CHANGE, mode: 'effective' } as LineageQuery, { role: 'custodio', rerun: (c: never) => ((seen = c), engineRerun(c)) } as never);
    const cfg = seen as { epochs: { changes: unknown[]; reprocess: boolean }[] };
    expect(cfg.epochs.length).toBe(1);
    expect(cfg.epochs[0]).toMatchObject({ changes: [E1_CHANGE], reprocess: true });
  });
  it('cambios inválidos o inexistentes', () => {
    const bad: unknown[] = [null, { kind: 'x' }, { kind: 'set-cell' }, { kind: 'delete-row', source: 'ventas', row: { key: 'ZZZ' } },
      { kind: 'set-cell', source: 'ventas', row: { key: 'T001' }, column: 'nada', value: 1 }];
    for (const c of bad) expect(impact(S0(), c as Change).status).toBe('invalid');
  });
});

describe('B2 · causa raíz (E8)', () => {
  const rc = (run: PipelineRun, extra: object, cell: object = total) => Q(run, { kind: 'rootCause', cell, ...extra } as unknown as LineageQuery);
  it('con expected: T007 explica el desvío y se propaga a Cali, Total y consumidores', () => {
    const d = okData<RootCauseResult>(rc(engineRun('E8'), { expected: 280000 }));
    const top = d.candidates[0];
    expect(top.source).toMatchObject({ dataset: 'ventas.transacciones', key: 'T007' });
    expect(top).toMatchObject({ explainsDelta: true, after: 550000, before: null, column: 'importe_cop' });
    expect(d.candidates.filter((c) => c.explainsDelta).length).toBe(1);
    expect(top.propagatedTo).toEqual(expect.arrayContaining(['rec:gold.ventas_ciudad@2#3', 'rec:ind.total_ventas@2#1', 'tbl:consumer.tablero', 'tbl:consumer.reporte']));
    const t = d.propagation.truncation;
    expect(t.shownNodes + t.hiddenNodes).toBe(t.totalNodes);
  });
  it('con baseline (versión previa): solo la fila cambiada, con su valor anterior', () => {
    const d = okData<RootCauseResult>(rc(engineRun('E8'), { baseline: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } }));
    expect(d.candidates.length).toBe(1);
    expect(d.candidates[0]).toMatchObject({ before: 55000, after: 550000, explainsDelta: true });
  });
  it('sin baseline ni expected: not-evaluable; expected inválido: invalid', () => {
    expect(rc(engineRun('E8'), {}).status).toBe('not-evaluable');
    expect(rc(engineRun('S0'), { expected: 1.5 }).status).toBe('invalid');
  });
  it('sin desvío no hay candidatos', () => {
    expect(okData<RootCauseResult>(rc(engineRun('S0'), { expected: 280000 })).candidates).toEqual([]);
  });
});

describe('B2 · grafo: upstream, downstream y explainPath', () => {
  const run = () => engineRun('S0');
  const G = (q: object, role: Role = 'custodio', extra: object = {}) => okData<GraphResult>(Q(run(), q as LineageQuery, role, extra));
  it('upstream de Total llega a las fuentes por columnas y cumple I18', () => {
    const g = G({ kind: 'upstream', from: 'col:ind.total_ventas.total_cop' });
    expect(g.nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['col:ventas.transacciones.importe_cop', 'col:raw.transacciones.importe_cop']));
    expect(g.reached.every((r) => r.depth >= 1 && r.weakestStatus === 'confirmed')).toBe(true);
    expect(g.truncation.shownNodes + g.truncation.hiddenNodes).toBe(g.truncation.totalNodes);
    expect(g.truncation.shownEdges + g.truncation.hiddenEdges).toBe(g.truncation.totalEdges);
  });
  it('downstream de CRM llega a los consumidores', () => {
    expect(G({ kind: 'downstream', from: 'tbl:crm.clientes' }).nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['tbl:consumer.tablero', 'tbl:consumer.reporte']));
  });
  it('kinds=value excluye la arista de control (I6)', () => {
    const all = G({ kind: 'upstream', from: 'tbl:val.transacciones' });
    expect(all.nodes.some((n) => n.id.startsWith('rule:'))).toBe(true);
    expect(G({ kind: 'upstream', from: 'tbl:val.transacciones', kinds: ['value'] }).nodes.some((n) => n.id.startsWith('rule:'))).toBe(false);
  });
  it('maxDepth y límites: cota y atDepth', () => {
    const g = G({ kind: 'upstream', from: 'col:ind.total_ventas.total_cop', maxDepth: 2 });
    expect(Math.max(...g.reached.map((r) => r.depth))).toBeLessThanOrEqual(2);
    const t = okData<GraphResult>(queryLineage(run(), { kind: 'upstream', from: 'col:ind.total_ventas.total_cop' } as unknown as LineageQuery, ctxFor('custodio', { limits: { maxNodes: 3, maxEdges: 2 } })));
    expect(t.nodes.length).toBe(3);
    expect(t.edges.length).toBeLessThanOrEqual(2);
    expect(t.truncation.atDepth).not.toBeNull();
    expect(t.truncation.shownNodes + t.truncation.hiddenNodes).toBe(t.truncation.totalNodes);
  });
  it('registro: las relaciones informativas solo bajo petición', () => {
    const g = G({ kind: 'upstream', from: 'rec:gold.ventas_ciudad@1#1' });
    expect(g.nodes.map((n) => n.id)).toContain('rec:raw.transacciones@1#1');
    expect(g.nodes.map((n) => n.id)).not.toContain('rec:raw.transacciones@1#5');
    expect(G({ kind: 'upstream', from: 'rule:importe-positivo@1', includeInformative: true }).nodes.some((n) => n.id === 'rec:raw.transacciones@1#4')).toBe(true);
    expect(G({ kind: 'upstream', from: 'rule:importe-positivo@1' }).nodes.some((n) => n.id === 'rec:raw.transacciones@1#4')).toBe(false);
  });
  it('E6 muestra aristas declaradas y el filtro de estado las excluye', () => {
    const e6 = okData<GraphResult>(Q(engineRun('E6'), { kind: 'upstream', from: 'tbl:silver.ventas' } as LineageQuery));
    expect(e6.reached.some((r) => r.weakestStatus === 'declared')).toBe(true);
    const only = okData<GraphResult>(Q(engineRun('E6'), { kind: 'upstream', from: 'tbl:silver.ventas', statuses: ['confirmed'] } as unknown as LineageQuery));
    expect(only.reached.every((r) => r.weakestStatus === 'confirmed')).toBe(true);
    expect(only.nodes.length).toBeLessThan(e6.nodes.length);
  });
  it('as of limita las aristas a las ejecuciones visibles', () => {
    const e7 = engineRun('E7');
    const all = okData<GraphResult>(Q(e7, { kind: 'upstream', from: 'ver:ind.total_ventas@2' } as LineageQuery));
    const old = okData<GraphResult>(Q(e7, { kind: 'upstream', from: 'ver:ind.total_ventas@2', asOf: { kind: 'time', at: 50_000 } } as unknown as LineageQuery));
    expect(old.nodes.length).toBeLessThan(all.nodes.length);
  });
  it('explainPath: caminos más cortos con su número total; a nivel de registro; sin camino', () => {
    const p = okData<PathsResult>(Q(run(), { kind: 'explainPath', from: 'col:ventas.transacciones.importe_cop', to: 'col:ind.total_ventas.total_cop' } as LineageQuery));
    expect(p.paths.length).toBeGreaterThan(0);
    expect('value' in p.pathCount && p.pathCount.value).toBeGreaterThanOrEqual(p.paths.length);
    const r = okData<PathsResult>(Q(run(), { kind: 'explainPath', from: 'rec:raw.transacciones@1#1', to: 'rec:ind.total_ventas@1#1' } as LineageQuery));
    expect(r.paths.length).toBeGreaterThanOrEqual(1);
    expect(r.paths[0].length).toBe(5);
    const none = okData<PathsResult>(Q(run(), { kind: 'explainPath', from: 'tbl:ind.total_ventas', to: 'tbl:crm.clientes' } as LineageQuery));
    expect(none.paths).toEqual([]);
    expect(none.pathCount).toEqual({ value: 0, saturated: false });
  });
  it.each([[{ kind: 'upstream', from: 'basura' }], [{ kind: 'upstream', from: 'col:silver.ventas.nada' }], [{ kind: 'upstream', from: 'tbl:crm.clientes', maxDepth: 0 }], [{ kind: 'upstream', from: 'tbl:crm.clientes', kinds: ['x'] }], [{ kind: 'explainPath', from: 'tbl:crm.clientes', to: 'nada' }], [{ kind: 'raro' }], [null], [5]])('entrada inválida %j → invalid, sin lanzar', (q) => {
    expect(Q(run(), q as never).status).toBe('invalid');
  });
});

describe('B2 · queryLineage nunca lanza ni muta', () => {
  it('contextos y ejecuciones inválidos', () => {
    const q = { kind: 'upstream', from: 'tbl:crm.clientes' } as unknown as LineageQuery;
    for (const ctx of [undefined, null, {}, { role: 'root' }, { role: 'analista', resolution: 'x' }, { role: 'analista', rerun: 5 }] as never[]) expect(queryLineage(engineRun('S0'), q, ctx).status).toBe('invalid');
    expect(queryLineage(null as never, q, ctxFor()).status).toBe('invalid');
    expect(queryLineage({} as never, q, ctxFor()).status).toBe('invalid');
  });
  it('I19: las consultas no mutan una ejecución congelada', () => {
    for (const id of ['S0', 'E6', 'INC4'] as const) {
      const run = engineRun(id);
      const before = JSON.stringify(run);
      for (const q of [{ kind: 'upstream', from: 'tbl:silver.ventas' }, { kind: 'contributions', cell: total }, { kind: 'impact', change: E2_CHANGE, mode: 'effective' }, { kind: 'explainPath', from: 'tbl:crm.clientes', to: 'tbl:consumer.reporte' }] as unknown as LineageQuery[]) {
        expect(Q(run, q).status).toBe('ok');
      }
      expect(JSON.stringify(run)).toBe(before);
    }
  });
  it('determinismo', () => {
    const q = { kind: 'impact', change: E4_CHANGE, mode: 'effective' } as LineageQuery;
    expect(JSON.stringify(Q(engineRun('S0'), q))).toBe(JSON.stringify(Q(engineRun('S0'), q)));
  });
  it('todos los escenarios producen ejecuciones consultables', () => {
    for (const id of SCENARIO_IDS) expect(Q(engineRun(id), { kind: 'upstream', from: 'tbl:gold.ventas_ciudad' } as unknown as LineageQuery).status).toBe('ok');
  });
});

describe('B2 · redacción (A6, I13)', () => {
  const run = () => engineRun('S0');
  it('la clasificación se propaga por aristas value', () => {
    const eff = effectiveClassification(run());
    expect(eff.get('crm.clientes.documento')).toBe('restricted');
    expect(eff.get('silver.ventas.documento')).toBe('restricted');
    expect(eff.get('gold.ventas_ciudad.total_cop')).not.toBe('restricted');
  });
  it('resolveValue por rol', () => {
    const ref = { dataset: 'crm.clientes', version: 1, ordinal: 1, column: 'documento' } as never;
    expect(resolveValue(run(), ref, 'custodio')).toEqual({ visibility: 'visible', value: '900100001' });
    expect(resolveValue(run(), ref, 'auditor')).toEqual({ visibility: 'masked', text: '•••••0001' });
    expect(resolveValue(run(), ref, 'analista')).toEqual({ visibility: 'hidden' });
  });
  it('medida restringida: el analista no ve valores y la cuenta de lo oculto cuadra (I18)', () => {
    const base = engineRun('S0');
    const forged = { ...base, catalog: { ...base.catalog, classification: { ...base.catalog.classification, 'ventas.transacciones.importe_cop': 'restricted' } } } as PipelineRun;
    const d = okData<ContributionsResult>(Q(forged, { kind: 'contributions', cell: total } as unknown as LineageQuery, 'analista'));
    expect(d.contributions).toEqual([]);
    expect(d.truncation.hiddenNodes).toBe(d.truncation.totalNodes);
    expect(JSON.stringify(d)).not.toContain('280000');
    expect(okData<ContributionsResult>(Q(forged, { kind: 'contributions', cell: total } as unknown as LineageQuery, 'custodio')).value).toEqual({ kind: 'value', value: 280000 });
  });
  it('el eco con un documento se barre para analista y auditor, no para custodio', () => {
    const q = { kind: 'impact', change: { kind: 'set-cell', source: 'clientes', row: { key: 'C01' }, column: 'documento', value: '900100001' }, mode: 'effective' } as LineageQuery;
    for (const role of ['analista', 'auditor'] as const) expect(JSON.stringify(Q(run(), q, role))).not.toContain('900100001');
    expect(JSON.stringify(Q(run(), q, 'custodio'))).toContain('900100001');
    expect(JSON.stringify(redactResult({ status: 'invalid', reason: 'x 900100002 y' }, run(), 'analista'))).not.toContain('900100002');
  });
});

describe('B2 · mutación focalizada de los QueryHooks', () => {
  it('includeInformativeInContributions rompe I1/I2', () => {
    const run = engineRun('S0');
    const ok = C(run, total);
    expect(ok.reconstruction.kind).toBe('exact');
    const bad = C(run, total, {}, { hooks: { includeInformativeInContributions: true } });
    expect(bad.reconstruction.kind).not.toBe('exact');
  });
  it('leakRestricted deja salir el literal', () => {
    const q = { kind: 'impact', change: { kind: 'set-cell', source: 'clientes', row: { key: 'C01' }, column: 'documento', value: '900100001' }, mode: 'potential' } as LineageQuery;
    expect(JSON.stringify(Q(engineRun('S0'), q, 'analista'))).not.toContain('900100001');
    expect(JSON.stringify(Q(engineRun('S0'), q, 'analista', { hooks: { leakRestricted: true } }))).toContain('900100001');
  });
  it('ignoreRecordedVersions rompe la reconstrucción histórica (I5)', () => {
    const asOf = { kind: 'version', dataset: 'ind.total_ventas', version: 1 };
    expect(C(engineRun('E7'), total, { asOf }).reconstruction.kind).toBe('exact');
    expect(C(engineRun('E7'), total, { asOf }, { hooks: { ignoreRecordedVersions: true } }).reconstruction.kind).toBe('mismatch');
  });
  it('skipCycleGuard repite nodos y no informa el ciclo (I8)', () => {
    const c = scenarioConfig('S0');
    const res = runPipeline({ ...c, options: { ...c.options, catalog: { extra: [{ from: 'tbl:gold.ventas_ciudad', to: 'tbl:silver.ventas', level: 'table', kind: 'value', role: 'copy' }], remove: [] } } } as never);
    if (res.status !== 'ok') throw new Error('rechazada');
    const q = { kind: 'downstream', from: 'tbl:silver.ventas' } as unknown as LineageQuery;
    const ok = okData<GraphResult>(Q(res.run, q));
    expect(new Set(ok.nodes.map((n) => n.id)).size).toBe(ok.nodes.length);
    expect(ok.cycles.length).toBeGreaterThan(0);
    const bad = okData<GraphResult>(Q(res.run, q, 'custodio', { hooks: { skipCycleGuard: true } }));
    expect(new Set(bad.nodes.map((n) => n.id)).size).toBeLessThan(bad.nodes.length);
    expect(bad.cycles).toEqual([]);
  });
});

describe('B2 · fugas: consultas × rol sin los literales de `documento` (I13)', () => {
  const froms = ['col:crm.clientes.documento', 'col:silver.ventas.documento', 'tbl:silver.ventas', 'tbl:crm.clientes', 'rec:silver.ventas@1#1', 'ver:silver.ventas@1', 'col:gold.ventas_ciudad.documento', 'tbl:gold.ventas_ciudad', 'rec:gold.ventas_ciudad@1#1'];
  const queries: LineageQuery[] = [
    ...froms.flatMap((from) => [{ kind: 'upstream', from }, { kind: 'downstream', from, includeInformative: true }] as unknown as LineageQuery[]),
    { kind: 'explainPath', from: 'col:crm.clientes.documento', to: 'col:silver.ventas.documento' } as unknown as LineageQuery,
    ...['*', 'Bogotá', '900100001'].map((k) => ({ kind: 'contributions', cell: { dataset: k === '*' ? 'ind.total_ventas' : 'gold.ventas_ciudad', rowKey: k, column: 'total_cop' } }) as unknown as LineageQuery),
    ...['Bogotá', '*'].map((k) => ({ kind: 'contributions', cell: { dataset: 'gold.ventas_ciudad', rowKey: k, column: 'documento' } }) as unknown as LineageQuery),
    { kind: 'rootCause', cell: total, expected: 1 } as unknown as LineageQuery,
    ...([E1_CHANGE, E2_CHANGE, E4_CHANGE,
      { kind: 'set-cell', source: 'clientes', row: { key: 'C01' }, column: 'documento', value: '900100001' },
      { kind: 'set-cell', source: 'clientes', row: { key: 'C02' }, column: 'documento', value: 900100002 },
      { kind: 'delete-row', source: 'clientes', row: { key: 'C03' } }] as Change[]).flatMap((change) => (['potential', 'effective'] as const).map((mode) => ({ kind: 'impact', change, mode }) as LineageQuery)),
  ];
  it.each(['analista', 'auditor', 'custodio'] as const)('rol %s', (role) => {
    let checked = 0;
    for (const id of ['S0', 'E2', 'E6', 'INC4', 'RG'] as const) {
      const run = engineRun(id);
      for (const q of queries) {
        const s = JSON.stringify(queryLineage(run, q, ctxFor(role)));
        checked++;
        if (role === 'custodio') continue;
        for (const lit of RESTRICTED_LITERALS) expect(s, `${id} ${JSON.stringify(q).slice(0, 80)}`).not.toContain(lit);
      }
    }
    expect(checked).toBe(5 * queries.length);
  });
});

describe('B2 · restrictedToGold (incidente 10): la clasificación restringida llega a Gold sin fugas', () => {
  const rg = (): PipelineRun => engineRun('RG');
  it('Gold proyecta documento y la clasificación efectiva lo marca restringido por aristas value', () => {
    expect(rg().tables['gold.ventas_ciudad@1'].length).toBeGreaterThan(0);
    expect(effectiveClassification(rg()).get('gold.ventas_ciudad.documento')).toBe('restricted');
    expect(effectiveClassification(engineRun('S0')).get('gold.ventas_ciudad.documento')).toBeUndefined();
  });
  it('analista oculta, auditor enmascara y custodio ve el documento de Gold', () => {
    const ref = { dataset: 'gold.ventas_ciudad', version: 1, ordinal: 1, column: 'documento' } as never;
    expect(resolveValue(rg(), ref, 'analista')).toEqual({ visibility: 'hidden' });
    expect(resolveValue(rg(), ref, 'auditor')?.visibility).toBe('masked');
    expect(resolveValue(rg(), ref, 'custodio')?.visibility).toBe('visible');
  });
  it('el mutante leakRestricted sí filtra con la opción activa (la prueba de fuga lo detecta)', () => {
    const q = { kind: 'contributions', cell: { dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá', column: 'documento' } } as unknown as LineageQuery;
    const s = (hooks?: { leakRestricted: boolean }): string => JSON.stringify(queryLineage(rg(), q, ctxFor('analista', hooks ? { hooks } : {})));
    for (const lit of RESTRICTED_LITERALS) expect(s()).not.toContain(lit);
    const q2 = { kind: 'impact', change: { kind: 'set-cell', source: 'clientes', row: { key: 'C01' }, column: 'documento', value: '900100001' }, mode: 'potential' } as LineageQuery;
    expect(JSON.stringify(queryLineage(rg(), q2, ctxFor('analista', { hooks: { leakRestricted: true } })))).toContain('900100001');
  });
});