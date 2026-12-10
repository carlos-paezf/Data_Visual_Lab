/** Contrato de B3: congelación, pureza (sin reloj ni azar global) y fronteras de los módulos de verificación. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INCIDENTS } from '../src/simulations/data-lineage/domain/incidents';
import { LAB_DEFAULTS, LAB_NUM_SPECS, resolveLabParams } from '../src/simulations/data-lineage/domain/lab';
import { METRIC_CATALOG } from '../src/simulations/data-lineage/domain/metrics';
import { ORACLE_BY_CITY, ORACLE_GOLD, ORACLE_TOTAL } from '../src/simulations/data-lineage/domain/reference';
import { MAX_ABS, MAX_COLUMNS, MAX_EPOCHS } from '../src/simulations/data-lineage/domain/engine';
import { computeMetrics } from '../src/simulations/data-lineage/domain/metrics';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';

const DOMAIN = join(__dirname, '..', 'src', 'simulations', 'data-lineage', 'domain');
const B3_FILES = ['reference.ts', 'incidents.ts', 'lab.ts', 'metrics.ts', 'steps.ts', 'replay.ts'];
const src = (f: string): string => readFileSync(join(DOMAIN, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

describe('pureza de los módulos de B3', () => {
  for (const f of B3_FILES) {
    it(`${f}: sin Date, Math.random, performance ni estado global`, () => {
      const t = src(f);
      expect(t).not.toMatch(/\bDate\b|Math\.random|performance\.|\bsetTimeout\b|\bwindow\b|\bdocument\b|localStorage|sessionStorage|process\.env/);
    });
  }

  it('el oráculo no importa valores del motor ni del grafo (solo tipos)', () => {
    const imports = src('reference.ts').match(/^import .*$/gm) ?? [];
    for (const i of imports) expect(i.startsWith('import type'), i).toBe(true);
  });

  it('ni el laboratorio ni los incidentes importan el motor ni el grafo: se inyectan', () => {
    for (const f of ['lab.ts', 'incidents.ts', 'steps.ts', 'replay.ts', 'metrics.ts']) expect(src(f), f).not.toMatch(/from '\.\/(engine|graph|query)(\/|')/);
  });
});

describe('catálogos congelados', () => {
  it('INCIDENTS, METRIC_CATALOG y LAB_DEFAULTS están congelados en profundidad', () => {
    expect(Object.isFrozen(INCIDENTS)).toBe(true);
    expect(INCIDENTS.every((d) => Object.isFrozen(d) && Object.isFrozen(d.evidence) && Object.isFrozen(d.activation))).toBe(true);
    expect(Object.isFrozen(METRIC_CATALOG)).toBe(true);
    expect(Object.isFrozen(LAB_DEFAULTS) && Object.isFrozen(LAB_DEFAULTS.evidenceLoss)).toBe(true);
    expect(() => { (LAB_DEFAULTS as { seed: number }).seed = 1; }).toThrow();
  });

  it('las claves del oráculo son las de los datasets del contrato', () => {
    expect([ORACLE_GOLD, ORACLE_TOTAL, ORACLE_BY_CITY]).toEqual(['gold.ventas_ciudad', 'ind.total_ventas', 'ind.ventas_por_ciudad']);
  });
});

describe('cotas', () => {
  it('el laboratorio sanea dentro de las cotas de validación del motor', () => {
    expect(MAX_ABS).toBe(1_000_000_000);
    expect(MAX_COLUMNS).toBe(32);
    expect(MAX_EPOCHS).toBe(8);
    const epochs = LAB_NUM_SPECS.find((s) => s.key === 'epochs')!;
    expect(epochs.max).toBeLessThanOrEqual(MAX_EPOCHS);
    const extreme = resolveLabParams({ epochs: 99, sourceRows: 1e12, customers: 1e12, seed: 2 ** 60 });
    expect(extreme.accepted?.epochs).toBeLessThanOrEqual(MAX_EPOCHS);
    expect(extreme.accepted?.seed).toBeLessThanOrEqual(4_294_967_295);
  });

  it('las métricas son una función pura y determinista de la ejecución', () => {
    const r = runPipeline(SCENARIOS.E7);
    if (r.status !== 'ok') throw new Error('E7');
    expect(JSON.stringify(computeMetrics(r.run))).toBe(JSON.stringify(computeMetrics(r.run)));
    for (const m of computeMetrics(r.run)) expect(m.value === null ? (m.reason ?? '').length > 0 : Number.isFinite(m.value)).toBe(true);
  });
});
