/**
 * B1 · escenarios S0 y E1–E8 con las cifras de la spec §4.3 y del Apéndice A2 (calculadas por el motor, afirmadas aquí).
 */
import { describe, expect, it } from 'vitest';
import { INCIDENT4_CONFLICTING, INCIDENT4_JOIN_DUPLICATION, INCIDENT4_RECOVERED, E1_UNPROCESSED, SCENARIO_IDS } from '../src/simulations/data-lineage/domain/data/scenario';
import { ok, goldCities, latestVersion, rowsOf, runOf, runsOfProcess, totalOf, versionsOf } from './dl-b1-util';
import type { OpRecord, PipelineRun } from '../src/simulations/data-lineage/domain';

const opOf = (run: PipelineRun, runIndex: number, name: string): OpRecord => {
  const o = run.runs[runIndex].ops.find((x) => x.opId.endsWith(`/${name}`));
  if (!o) throw new Error(`sin op ${name}`);
  return o;
};
/** Conservación global de una ejecución completa (época 0 de S0): 7 = 4 + 1 + 1 + 1. */
const lastRun = (run: PipelineRun, processId: string) => runsOfProcess(run, processId).filter((r) => r.status === 'succeeded').at(-1);

describe('S0 · escenario inicial', () => {
  const run = runOf('S0');
  it('Bogotá 175000, Medellín 50000, Cali 55000, total 280000', () => {
    expect(goldCities(run)).toEqual({ Bogotá: 175000, Medellín: 50000, Cali: 55000 });
    expect(totalOf(run)).toBe(280000);
  });
  it('conservación: 7 = 4 + 1 rechazada + 1 duplicada + 1 huérfana', () => {
    const val = opOf(run, 2, 'validate');
    const dedupe = opOf(run, 3, 'dedupe');
    const join = opOf(run, 4, 'join');
    expect([val.inputRows, val.outputRows, val.rejected]).toEqual([7, 6, 1]);
    expect([dedupe.inputRows, dedupe.outputRows, dedupe.duplicates]).toEqual([6, 5, 1]);
    expect([join.inputRows, join.outputRows, join.orphans, join.fanOutExtra]).toEqual([5, 4, 1, 0]);
  });
  it('todas las versiones son v1 y hay 8 ejecuciones exitosas', () => {
    expect(new Set(run.versions.map((v) => v.version))).toEqual(new Set([1]));
    expect(run.runs.map((r) => r.status)).toEqual(Array(8).fill('succeeded'));
    expect(run.runs.map((r) => r.processId)).toEqual(['ingest-crm', 'ingest-ventas', 'validate', 'dedupe', 'integrate', 'aggregate', 'indicators', 'consume']);
  });
  it('Silver ampliado (A6): cliente_id, mes, ciudad y documento; Gold con n_ventas', () => {
    const silver = run.versions.find((v) => v.dataset === 'silver.ventas');
    expect(silver?.schema).toEqual(['txn', 'cliente_id', 'importe_cop', 'fecha', 'mes', 'ciudad', 'documento']);
    expect(rowsOf(run, 'silver.ventas')[0]).toEqual(['T001', 'C01', 100000, '2026-11-02', '2026-11', 'Bogotá', '900100001']);
    expect(rowsOf(run, 'gold.ventas_ciudad')).toEqual([['Bogotá', 175000, 2], ['Medellín', 50000, 1], ['Cali', 55000, 1]]);
    expect(silver?.classification.documento).toBe('restricted');
    expect(run.versions.find((v) => v.dataset === 'gold.ventas_ciudad')?.schema).not.toContain('documento');
  });
});

describe('E1–E4, E8 (una época que aplica el cambio y reprocesa)', () => {
  it('E1: T002 → 65000: total 295000 (v2); contribuyentes iguales', () => {
    const run = runOf('E1');
    expect(goldCities(run)).toEqual({ Bogotá: 175000, Medellín: 65000, Cali: 55000 });
    expect(totalOf(run)).toBe(295000);
    expect(totalOf(run, 1)).toBe(280000);
  });
  it('E2: Bogotá 225000, Medellín AUSENTE (no 0), Cali 55000, total 280000', () => {
    const run = runOf('E2');
    const g = goldCities(run);
    expect(g).toEqual({ Bogotá: 225000, Cali: 55000 });
    expect('Medellín' in g).toBe(false);
    expect(totalOf(run)).toBe(280000);
    // T006 sigue huérfana y el resto del pipeline no se reejecuta aguas arriba
    expect(opOf(run, runsIndex(run, 'integrate', 1), 'join').orphans).toBe(1);
    expect(runsOfProcess(run, 'validate')[1].status).toBe('skipped');
    expect(runsOfProcess(run, 'validate')[1].reason).toBe('no-change');
  });
  it('E3: sin T003: Bogotá 100000, total 205000', () => {
    const run = runOf('E3');
    expect(goldCities(run)).toEqual({ Bogotá: 100000, Medellín: 50000, Cali: 55000 });
    expect(totalOf(run)).toBe(205000);
    expect(totalOf(run, 1)).toBe(280000); // T003 sigue existiendo en v1
  });
  it('E4: regla ≥ 60000: total 175000; T006 rechazada por la regla y 0 huérfanas (7 = 2 + 4 + 1 + 0)', () => {
    const run = runOf('E4');
    expect(goldCities(run)).toEqual({ Bogotá: 175000 });
    expect(totalOf(run)).toBe(175000);
    const v = runsOfProcess(run, 'validate')[1];
    const dedupe = runsOfProcess(run, 'dedupe')[1];
    const join = runsOfProcess(run, 'integrate')[1];
    expect(v.ops[0]).toMatchObject({ inputRows: 7, outputRows: 3, rejected: 4, rule: { id: 'importe-positivo', version: 2 } });
    expect(dedupe.ops[0]).toMatchObject({ inputRows: 3, outputRows: 2, duplicates: 1 });
    expect(join.ops[0]).toMatchObject({ inputRows: 2, outputRows: 2, orphans: 0 });
    // T006 (ordinal 6 de raw) tiene destino `rejected` por la regla v2
    const prov = run.provenance.find((p) => p.opId === v.ops[0].opId);
    expect(prov?.dispositions[0][5]).toEqual({ kind: 'rejected', ruleId: 'importe-positivo', ruleVersion: 2 });
    expect(prov?.dispositions[0][3]).toEqual({ kind: 'rejected', ruleId: 'importe-positivo', ruleVersion: 2 }); // T004 también
  });
  it('E8: T007 = 550000: Cali 550000, total 775000', () => {
    const run = runOf('E8');
    expect(goldCities(run)).toEqual({ Bogotá: 175000, Medellín: 50000, Cali: 550000 });
    expect(totalOf(run)).toBe(775000);
  });
});

const runsIndex = (run: PipelineRun, processId: string, nth: number): number => {
  let seen = -1;
  for (let i = 0; i < run.runs.length; i++) if (run.runs[i].processId === processId && ++seen === nth) return i;
  throw new Error('ejecución inexistente');
};

describe('E5 · renombre → falla la validación (A2)', () => {
  const run = runOf('E5');
  it('la ingesta de Ventas v2 tiene éxito; la validación falla con column-not-found; el resto queda skipped (upstream-failed)', () => {
    const epoch1 = run.runs.filter((r) => r.epoch === 1);
    const by = Object.fromEntries(epoch1.map((r) => [r.processId, r]));
    expect(by['ingest-crm']).toMatchObject({ status: 'skipped', reason: 'no-change' });
    expect(by['ingest-ventas'].status).toBe('succeeded');
    expect(by.validate).toMatchObject({ status: 'failed', reason: 'column-not-found' });
    expect(by.validate.ops[0]).toMatchObject({ status: 'failed', reason: 'column-not-found', column: 'importe_cop' });
    for (const p of ['dedupe', 'integrate', 'aggregate', 'indicators', 'consume']) {
      expect(by[p], p).toMatchObject({ status: 'skipped', reason: 'upstream-failed' });
      expect(by[p].ops.every((o) => o.status === 'skipped' && o.reason === 'upstream-failed')).toBe(true);
    }
  });
  it('Gold e indicadores conservan v1 (280000); raw.transacciones v2 existe con monto_cop', () => {
    expect(versionsOf(run, 'gold.ventas_ciudad')).toEqual([1]);
    expect(versionsOf(run, 'ind.total_ventas')).toEqual([1]);
    expect(totalOf(run)).toBe(280000);
    expect(versionsOf(run, 'raw.transacciones')).toEqual([1, 2]);
    expect(run.versions.find((v) => v.dataset === 'raw.transacciones' && v.version === 2)?.schema).toContain('monto_cop');
    expect(versionsOf(run, 'val.transacciones')).toEqual([1]);
  });
  it('la ejecución fallida lee su entrada (consumed) pero no produce nada', () => {
    const failed = run.runs.find((r) => r.status === 'failed');
    expect(failed?.inputs).toEqual([{ dataset: 'raw.transacciones', version: 2 }]);
    expect(failed?.outputs).toEqual([]);
    const id = `ver:raw.transacciones@2|execution|consumed|run:${failed?.runId}`;
    expect(run.emitted.edges.some((e) => e.id === id)).toBe(true);
    expect(run.emitted.edges.some((e) => e.from === `run:${failed?.runId}` && e.role === 'produced')).toBe(false);
  });
});

describe('E6 · pérdida de metadatos de la ejecución de integración', () => {
  const run = runOf('E6');
  it('los datos son los de S0 (280000)', () => {
    expect(goldCities(run)).toEqual({ Bogotá: 175000, Medellín: 50000, Cali: 55000 });
    expect(totalOf(run)).toBe(280000);
  });
  it('la ejecución sin evidencia no emite aristas ni procedencia; sus OpRecord se conservan', () => {
    const integrate = run.runs.find((r) => r.processId === 'integrate');
    expect(integrate?.evidencePresent).toBe(false);
    expect(integrate?.ops.map((o) => o.op)).toEqual(['join', 'project']);
    expect(integrate?.ops[0]).toMatchObject({ inputRows: 5, outputRows: 4, orphans: 1 });
    expect(run.emitted.edges.every((e) => e.evidence.every((ev) => ev.runId !== integrate?.runId))).toBe(true);
    expect(run.provenance.some((p) => p.opId.startsWith(`${integrate?.runId}/`))).toBe(false);
    expect(run.emitted.edges.some((e) => e.to === 'tbl:silver.ventas')).toBe(false);
  });
  it('el catálogo sigue declarando las aristas perdidas (raw.clientes → silver.ventas)', () => {
    expect(run.catalog.edges.some((e) => e.from === 'tbl:raw.clientes' && e.to === 'tbl:silver.ventas')).toBe(true);
    expect(run.catalog.edges.some((e) => e.from === 'col:raw.clientes.ciudad' && e.to === 'col:silver.ventas.ciudad')).toBe(true);
  });
});

describe('E7 · reprocesamiento tras E1', () => {
  const run = runOf('E7');
  it('v2 = 295000 (175000 / 65000 / 55000) y as-of v1 = 280000', () => {
    expect(goldCities(run, 2)).toEqual({ Bogotá: 175000, Medellín: 65000, Cali: 55000 });
    expect(totalOf(run, 2)).toBe(295000);
    expect(totalOf(run, 1)).toBe(280000);
    expect(goldCities(run, 1)).toEqual({ Bogotá: 175000, Medellín: 50000, Cali: 55000 });
  });
  it('Clientes sigue en v1 y la ingesta de CRM se omite sin cambios; la segunda ejecución lee raw.clientes v1', () => {
    expect(versionsOf(run, 'crm.clientes')).toEqual([1]);
    expect(versionsOf(run, 'raw.clientes')).toEqual([1]);
    expect(versionsOf(run, 'ventas.transacciones')).toEqual([1, 2]);
    const second = run.runs.filter((r) => r.epoch === 2);
    expect(second.find((r) => r.processId === 'ingest-crm')).toMatchObject({ status: 'skipped', reason: 'no-change' });
    const integrate = second.find((r) => r.processId === 'integrate');
    expect(integrate?.inputs).toEqual([{ dataset: 'dedup.transacciones', version: 2 }, { dataset: 'raw.clientes', version: 1 }]);
  });
  it('la época sin reprocesar no ejecuta nada (E1 sin reprocesar: Gold sigue en v1)', () => {
    const r = ok(E1_UNPROCESSED);
    expect(versionsOf(r, 'ventas.transacciones')).toEqual([1, 2]);
    expect(versionsOf(r, 'gold.ventas_ciudad')).toEqual([1]);
    expect(r.runs.every((x) => x.epoch === 0)).toBe(true);
  });
});

describe('Incidente 4 · dimensión C01 duplicada (fan-out declarado)', () => {
  it('Bogotá 275000 y total 380000; el join declara fanOutExtra = 1 (5 → 5 salidas con 4 sobrevivientes)', () => {
    const run = ok(INCIDENT4_JOIN_DUPLICATION);
    expect(goldCities(run)).toEqual({ Bogotá: 275000, Medellín: 50000, Cali: 55000 });
    expect(totalOf(run)).toBe(380000);
    const join = run.runs.find((r) => r.processId === 'integrate')?.ops[0];
    expect(join).toMatchObject({ inputRows: 5, outputRows: 5, orphans: 1, fanOutExtra: 1 });
  });
  it('con dimensionDedupe vuelve a 280000 y aparece dedup.clientes', () => {
    const run = ok(INCIDENT4_RECOVERED);
    expect(goldCities(run)).toEqual({ Bogotá: 175000, Medellín: 50000, Cali: 55000 });
    expect(totalOf(run)).toBe(280000);
    expect(versionsOf(run, 'dedup.clientes')).toEqual([1]);
    const dedupe = run.runs.find((r) => r.processId === 'dedupe-clientes')?.ops[0];
    expect(dedupe).toMatchObject({ inputRows: 5, outputRows: 4, duplicates: 1 });
  });
  it('variante contradictoria: T001 aporta a Bogotá y a Medellín (total 380000 = 175000 + 150000 + 55000)', () => {
    const run = ok(INCIDENT4_CONFLICTING);
    expect(goldCities(run)).toEqual({ Bogotá: 175000, Medellín: 150000, Cali: 55000 });
    expect(totalOf(run)).toBe(380000);
  });
});

describe('cobertura de los escenarios', () => {
  it('todos los escenarios nombrados producen una ejecución válida', () => {
    for (const id of SCENARIO_IDS) expect(runOf(id).fingerprint, id).toMatch(/^[0-9a-f]{14}$/);
  });
  it('lastRun ayuda: la última ejecución exitosa de validate en E4 usa la regla v2', () => {
    expect(lastRun(runOf('E4'), 'validate')?.ops[0].rule?.version).toBe(2);
    expect(latestVersion(runOf('E4'), 'val.transacciones')).toBe(2);
  });
});
