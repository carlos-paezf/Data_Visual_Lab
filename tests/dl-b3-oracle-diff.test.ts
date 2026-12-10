/**
 * Prueba diferencial del motor real (B1) contra el oráculo independiente (B3), I10: en TODOS los escenarios y épocas el
 * motor coincide con el oráculo en agregados, indicadores, conteos de disposición y filas de Silver. Además, cada
 * escenario de §4.3 se afirma contra las cifras de la especificación, calculadas aquí por el oráculo y no por el motor.
 */
import { describe, expect, it } from 'vitest';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { INCIDENT4_CONFLICTING, INCIDENT4_JOIN_DUPLICATION, INCIDENT4_RECOVERED, SCENARIO_IDS, SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import { compareWithOracle, oracleStateAt, oracleSummary } from '../src/simulations/data-lineage/domain/reference';
import type { PipelineConfig } from '../src/simulations/data-lineage/domain/contract';
import type { PipelineRun } from '../src/simulations/data-lineage/domain/types';

function runOf(config: PipelineConfig): PipelineRun {
  const r = runPipeline(config);
  if (r.status !== 'ok') throw new Error('el motor rechazó el escenario');
  return r.run;
}

describe('motor frente a oráculo (I10): escenarios S0, E1–E8', () => {
  for (const id of SCENARIO_IDS) {
    it(`${id}: cada época reprocesada es equivalente al oráculo`, () => {
      const cfg = SCENARIOS[id];
      const run = runOf(cfg);
      for (let epoch = 0; epoch <= cfg.epochs.length; epoch++) {
        const reprocessed = epoch === 0 || cfg.epochs[epoch - 1].reprocess;
        const v = compareWithOracle(run, epoch);
        if (reprocessed) expect(v, `${id} época ${epoch}`).toEqual({ kind: 'equivalent' });
        else expect(v.kind, `${id} época ${epoch}`).toBe('not-evaluable');
      }
    });
  }

  it('variantes del incidente 4 (fan-out, recuperación, dimensión contradictoria) son equivalentes', () => {
    for (const cfg of [INCIDENT4_JOIN_DUPLICATION, INCIDENT4_RECOVERED, INCIDENT4_CONFLICTING]) {
      expect(compareWithOracle(runOf(cfg), 0)).toEqual({ kind: 'equivalent' });
    }
  });

  it('las cifras de §4.3 salen del oráculo y coinciden con la especificación', () => {
    const totalAt = (id: (typeof SCENARIO_IDS)[number], epoch: number): number | null => {
      const st = oracleStateAt(SCENARIOS[id], epoch);
      if (!st) return null;
      const s = oracleSummary(st.sources, st.rule, SCENARIOS[id].options);
      return s.status === 'ok' ? s.total : null;
    };
    expect(totalAt('S0', 0)).toBe(280000);
    expect(totalAt('E1', 1)).toBe(295000);
    expect(totalAt('E2', 1)).toBe(280000);
    expect(totalAt('E3', 1)).toBe(205000);
    expect(totalAt('E4', 1)).toBe(175000);
    expect(totalAt('E7', 2)).toBe(295000);
    expect(totalAt('E8', 1)).toBe(775000);
    const e5 = oracleStateAt(SCENARIOS.E5, 1);
    expect(e5 && oracleSummary(e5.sources, e5.rule, SCENARIOS.E5.options)).toMatchObject({ status: 'failed', failedAt: 'validate', reason: 'column-not-found' });
  });

  it('un valor de Gold alterado en el resultado del motor se detecta como divergente', () => {
    const run = runOf(SCENARIOS.S0);
    const gold = run.versions.find((v) => v.dataset === 'gold.ventas_ciudad');
    expect(gold).toBeDefined();
    const key = `gold.ventas_ciudad@${gold?.version}`;
    const rows = run.tables[key].map((r) => r.slice());
    const idx = (gold?.schema ?? []).indexOf('total_cop');
    rows[0][idx] = (rows[0][idx] as number) + 1;
    const tampered: PipelineRun = { ...run, tables: { ...run.tables, [key]: rows } };
    const v = compareWithOracle(tampered, 0);
    expect(v.kind).toBe('divergent');
  });
});
