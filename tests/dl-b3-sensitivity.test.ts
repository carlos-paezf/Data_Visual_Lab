/** Sensibilidad (I23, I3 completo): perturbar una columna de origen y comparar con el grafo. Motor inyectado; mutantes detectados. */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import type { PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { LineageEdge, PipelineResult, PipelineRun } from '../src/simulations/data-lineage/domain/types';
import { sensitivityCheck } from './dl-b3-invariants';

const engine = (c: PipelineConfig): PipelineResult => runPipeline(c);
const base = (): PipelineRun => {
  const r = runPipeline(SCENARIOS.S0);
  if (r.status !== 'ok') throw new Error('S0');
  return r.run;
};
const withEdges = (run: PipelineRun, f: (e: readonly LineageEdge[]) => LineageEdge[]): PipelineRun => ({ ...run, emitted: { ...run.emitted, edges: f(run.emitted.edges) } });

describe('sensibilidad (I23)', () => {
  it('el motor real: cada perturbación cae dentro del alcance del grafo y no hay aristas copy espurias', () => {
    const rep = sensitivityCheck(base(), engine);
    expect(rep.perturbations).toBe(6);
    expect(rep.unsound).toEqual([]);
    expect(rep.spurious).toEqual([]);
  });

  it('también con una época previa (E8) y con la variante de dimensión duplicada', () => {
    for (const id of ['E8', 'E3', 'E1'] as const) {
      const r = runPipeline(SCENARIOS[id]);
      if (r.status !== 'ok') throw new Error(id);
      const rep = sensitivityCheck(r.run, engine);
      expect(rep.unsound, id).toEqual([]);
      expect(rep.spurious, id).toEqual([]);
    }
  });

  it('mutante: el linaje de columna hacia Gold se omite (falso negativo) y se detecta', () => {
    const m = withEdges(base(), (es) => es.filter((e) => !(e.level === 'column' && e.to.startsWith('col:gold.ventas_ciudad.'))));
    const rep = sensitivityCheck(m, engine);
    expect(rep.unsound.length).toBeGreaterThan(0);
    expect(rep.unsound.join(' ')).toContain('gold.ventas_ciudad.total_cop');
  });

  it('mutante: sobra una arista copy que no corresponde a ningún cálculo (espuria) y se detecta', () => {
    const real = base().emitted.edges.find((e) => e.level === 'column' && e.role === 'copy' && e.kind === 'value')!;
    const fake: LineageEdge = { ...real, id: `${real.id}#x` as LineageEdge['id'], from: 'col:crm.clientes.nombre' as LineageEdge['from'], to: 'col:raw.clientes.segmento' as LineageEdge['to'] };
    const rep = sensitivityCheck(withEdges(base(), (es) => [...es, fake]), engine);
    expect(rep.spurious.length).toBeGreaterThan(0);
  });

  it('un motor que rechaza las reejecuciones no produce perturbaciones evaluadas (no inventa un pass)', () => {
    const rep = sensitivityCheck(base(), () => ({ status: 'rejected', reasons: ['x'] }));
    expect(rep.perturbations).toBe(0);
  });
});
