/** Gate F10 · G03: `rootCause` informa cuando recorta las candidatas a `MAX_CANDIDATES` (total y `truncated`). */
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { queryLineage } from '../src/simulations/data-lineage/domain/query';
import { MAX_CANDIDATES } from '../src/simulations/data-lineage/domain/query/rootCause';
import { scenarioConfig } from '../src/simulations/data-lineage/domain/data/scenario';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { deepFreeze } from '../src/simulations/data-lineage/domain';
import type { Change, LineageQuery, PipelineRun, RootCauseResult, SourceRow } from '../src/simulations/data-lineage/domain';
import { RootCauseView } from '../src/simulations/data-lineage/components/views/RootCauseView';
import { concealedKeys } from '../src/simulations/data-lineage/content/questions';
import { ctxFor } from './dl-b2-helpers';
import { renderLive } from './dl-c-render';

const total = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;

/** `rows` ventas de 1000 COP; el epoch edita `edited` de ellas a 2000: el desvío se reparte en `edited` filas pequeñas. */
function spread(rows: number, edited: number): PipelineRun {
  const base = scenarioConfig('E1');
  const ventas: SourceRow[] = Array.from({ length: rows }, (_, i) => ({ txn: `X${String(i).padStart(3, '0')}`, cliente: 'C01', importe_cop: 1000, fecha: '2026-11-02' }));
  const changes: Change[] = Array.from({ length: edited }, (_, i) => ({ kind: 'set-cell', source: 'ventas', row: { key: `X${String(i).padStart(3, '0')}` }, column: 'importe_cop', value: 2000 }));
  const res = runPipeline({ ...base, sources: { ...base.sources, ventas: { ...base.sources.ventas, rows: ventas } }, epochs: [{ label: 'g03', at: 100_000, changes, reprocess: true }] });
  if (res.status !== 'ok') throw new Error('el motor rechazó el escenario G03');
  return deepFreeze(res.run);
}
function rootCause(run: PipelineRun, role: 'custodio' | 'analista' = 'custodio'): RootCauseResult {
  const q = { kind: 'rootCause', cell: total, baseline: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } } as unknown as LineageQuery;
  const r = queryLineage(run, q, ctxFor(role));
  if (r.status !== 'ok') throw new Error(`${r.status}`);
  return r.data as RootCauseResult;
}

describe('G03 · rootCause informa el recorte de candidatas', () => {
  it('desvío repartido en 25 filas: se devuelven MAX_CANDIDATES y se declara total=25, truncated=true', () => {
    expect(MAX_CANDIDATES).toBe(20);
    const d = rootCause(spread(30, 25));
    expect(d.candidates.length).toBe(MAX_CANDIDATES);
    expect(d.totalCandidates).toBe(25);
    expect(d.truncated).toBe(true);
  });
  it('exactamente MAX_CANDIDATES candidatas: no hay recorte', () => {
    const d = rootCause(spread(30, 20));
    expect(d.candidates.length).toBe(20);
    expect(d.totalCandidates).toBe(20);
    expect(d.truncated).toBe(false);
  });
  it('desvío en 15 filas (≤ 20): truncated=false y total = candidatas', () => {
    const d = rootCause(spread(30, 15));
    expect(d.candidates.length).toBe(15);
    expect(d.totalCandidates).toBe(15);
    expect(d.truncated).toBe(false);
  });
  it('sin desvío: total 0 y sin recorte', () => {
    const q = { kind: 'rootCause', cell: total, expected: 30000 } as unknown as LineageQuery;
    const r = queryLineage(spread(30, 0), q, ctxFor('custodio'));
    expect(r.status).toBe('ok');
    if (r.status === 'ok') expect(r.data).toMatchObject({ candidates: [], totalCandidates: 0, truncated: false });
  });
});

describe('G03 · la indicación en la vista y el candado de evaluación', () => {
  const model = (truncated: boolean) => ({
    status: 'ok', reason: null, cell: total, observed: '55.000', reference: { kind: 'previous', text: 'la versión 1' }, expected: '30.000', delta: 25000,
    candidates: Array.from({ length: 20 }, (_, i) => ({ identity: `X${i}`, where: `ventas v1, fila ${i + 1}`, column: 'importe_cop', before: '1.000', after: '2.000', explains: false, reaches: 0 })),
    totalCandidates: truncated ? 25 : 20, truncated, ascent: [], consumers: [], propagatedNodes: 0,
  });
  const html = (truncated: boolean, hidden: ReadonlySet<string>) =>
    renderLive(createElement(RootCauseView, { view: { rootCause: model(truncated) } as never, hidden, locked: false, reducedMotion: true }));

  it('con recorte muestra «Se muestran 20 de 25 candidatas» como nota accesible; sin recorte no hay nota', () => {
    const on = html(true, new Set());
    expect(on).toContain('data-testid="rootcause-truncated"');
    expect(on).toContain('role="note"');
    expect(on.replace(/<[^>]*>/g, '')).toContain('Se muestran 20 de 25 candidatas');
    expect(html(false, new Set())).not.toContain('rootcause-truncated');
  });
  it('bajo el candado del capítulo 12 el total y el recorte quedan ocultos junto con las candidatas y el resumen', () => {
    const out = html(true, concealedKeys(12, true));
    expect(out).not.toContain('rootcause-truncated');
    expect(out).not.toMatch(/de 25|25 filas|\b25\b/);
  });
});
