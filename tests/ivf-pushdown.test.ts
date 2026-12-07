import { describe, expect, it } from 'vitest';
import {
  LAB_COLUMNS, LAB_DEFAULTS, LAB_DISCLAIMER, LAB_THRESHOLD, generateLab, labQuery, passingRows, runLab, sanitizeLab,
  type LabParams, type LabRun, type LabVariant,
} from '../src/simulations/integration-vs-federation/domain/pushdownLab';
import { filter } from '../src/simulations/integration-vs-federation/domain/operators';
import { mulberry32 } from '../src/shared/random/rng';
import { tableOf } from '../src/simulations/integration-vs-federation/domain/catalog';

const params = (over: Partial<LabParams> = {}): LabParams => ({ ...LAB_DEFAULTS, ...over });
const v = (r: LabRun, id: LabVariant['id']) => r.variants.find((x) => x.id === id)!;

describe('sanitizeLab', () => {
  it('sin entrada: defaults del encargo y sin ajustes', () => {
    const s = sanitizeLab({});
    expect(s.accepted).toEqual({ records: 10_000, bytesPerRecord: 500, selectivityPct: 10, projectedColumns: 5, seed: 42, netLatencyMs: 40, bandwidthMBps: 100, sourceLoadFactor: 1 });
    expect(s.adjustments).toEqual([]);
    expect(LAB_COLUMNS).toHaveLength(5);
  });

  it('acota a los rangos, redondea y registra cada ajuste', () => {
    const s = sanitizeLab({ records: 50, bytesPerRecord: 9_999, selectivityPct: 0, projectedColumns: 9, seed: -3, netLatencyMs: 5_000, bandwidthMBps: 0, sourceLoadFactor: 1_000 });
    expect(s.accepted).toEqual({ records: 100, bytesPerRecord: 5_000, selectivityPct: 1, projectedColumns: 5, seed: 0, netLatencyMs: 2_000, bandwidthMBps: 1, sourceLoadFactor: 100 });
    expect(s.adjustments).toHaveLength(8);
    expect(sanitizeLab({ records: 20_000 }).accepted.records).toBe(10_000);
    const r = sanitizeLab({ selectivityPct: 10.6, records: 1234.4 });
    expect(r.accepted).toMatchObject({ selectivityPct: 11, records: 1234 });
    expect(r.adjustments.join(' ')).toContain('entero');
    expect(r.requested).toEqual({ selectivityPct: 10.6, records: 1234.4 });
  });

  it('NaN, infinitos y tipos erróneos toman el defecto y quedan registrados', () => {
    const s = sanitizeLab({ records: Number.NaN, bytesPerRecord: '500', selectivityPct: null, projectedColumns: Infinity, seed: {}, netLatencyMs: true, bandwidthMBps: [] });
    expect(s.accepted).toEqual(LAB_DEFAULTS);
    expect(s.adjustments).toHaveLength(7);
    expect(s.adjustments[0]).toContain('no es un número válido');
  });

  it('los valores en los límites se aceptan sin ajustes', () => {
    const s = sanitizeLab({ records: 100, bytesPerRecord: 50, selectivityPct: 100, projectedColumns: 1, seed: 2_147_483_647, netLatencyMs: 0, bandwidthMBps: 1_000, sourceLoadFactor: 1 });
    expect(s.adjustments).toEqual([]);
    expect(s.accepted.seed).toBe(2_147_483_647);
  });
});

describe('generateLab', () => {
  it('es determinista con la semilla y cambia con otra', () => {
    const a = generateLab(params({ records: 500 }));
    const b = generateLab(params({ records: 500 }));
    const c = generateLab(params({ records: 500, seed: 7 }));
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    expect(mulberry32(1)()).toBe(mulberry32(1)());
    const rng = mulberry32(99);
    for (let i = 0; i < 100; i++) { const x = rng(); expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThan(1); }
  });

  it('exactamente round(N × s) filas cumplen el filtro, en posiciones barajadas', () => {
    for (const [records, pct] of [[10_000, 10], [100, 1], [333, 50], [1_001, 7], [250, 100], [999, 33]] as const) {
      const p = params({ records, selectivityPct: pct });
      const cat = generateLab(p);
      const t = tableOf(cat.sources[0], 'records');
      const passing = filter({ columns: t.columns, rows: t.rows }, labQuery(p).filter!).rows.length;
      expect(passing).toBe(Math.round((records * pct) / 100));
      expect(passing).toBe(passingRows(p));
      expect(t.rows).toHaveLength(records);
    }
    // Barajadas: no son las primeras k posiciones.
    const p = params({ records: 1_000, selectivityPct: 10 });
    const rows = tableOf(generateLab(p).sources[0], 'records').rows;
    const first100Pass = rows.slice(0, 100).filter((r) => Number(r.amount) >= LAB_THRESHOLD).length;
    expect(first100Pass).toBeLessThan(100);
    expect(first100Pass).toBeGreaterThan(0);
  });

  it('fuente de laboratorio: capacidades completas, rowBytes = bytes por registro, 5 columnas', () => {
    const cat = generateLab(params({ records: 100, bytesPerRecord: 777, sourceLoadFactor: 4 }));
    const s = cat.sources[0];
    expect(cat.sources).toHaveLength(1);
    expect(s.rowBytes).toBe(777);
    expect(s.capabilities).toMatchObject({ predicate: true, projection: true, aggregation: true, join: true });
    expect(s.capabilities.ops).toEqual(['=', '!=', '>', '>=', '<', '<=']);
    expect(s.tables[0].columns).toHaveLength(5);
    expect(s.latency.perRowMs).toBeCloseTo(0.02 * 4);
    expect(new Set(s.tables[0].rows.map((r) => r.id)).size).toBe(100);
  });
});

describe('runLab: cifras que salen del motor real', () => {
  const ref = runLab(params());

  it('referencia al 10 % con 10.000 × 500 B', () => {
    const none = v(ref, 'none');
    expect(none).toMatchObject({ examined: 10_000, transferred: 10_000, finalRows: 1_000, bytes: 5_000_000, transferredColumns: 5, reductionPct: 0 });
    const pred = v(ref, 'predicate');
    expect(pred).toMatchObject({ examined: 10_000, transferred: 1_000, finalRows: 1_000, bytes: 500_000, transferredColumns: 5, reductionPct: 90 });
    const proj = v(ref, 'predicate+projection');
    // Con las 5 columnas (valor por defecto) la proyección no ahorra nada; con 1 columna, 100.000 B (-98 %).
    expect(proj).toMatchObject({ examined: 10_000, transferred: 1_000, finalRows: 1_000, transferredColumns: 5, bytes: 500_000, reductionPct: 90 });
    expect(v(runLab(params({ projectedColumns: 1 })), 'predicate+projection')).toMatchObject({ transferredColumns: 1, bytes: 100_000, reductionPct: 98 });
    expect(ref.disclaimer).toBe('El ejemplo no considera índices, compresión, metadatos ni sobrecarga de protocolo.');
    expect(LAB_DISCLAIMER).toBe(ref.disclaimer);
  });

  it('las cifras provienen del motor: coinciden con las métricas de cada ejecución', () => {
    for (const x of ref.variants) {
      expect(x.bytes).toBe(x.run.metrics.observed.queryBytes);
      expect(x.transferred).toBe(x.run.metrics.observed.rowsTransferred);
      expect(x.examined).toBe(x.run.metrics.observed.rowsRead);
      expect(x.latencyMs).toBe(x.run.metrics.estimated.latencyMs);
      expect(x.run.status).toBe('complete');
    }
    expect(v(ref, 'predicate').run.plan.nodes.find((n) => n.id === 'filter:lab')).toMatchObject({ location: 'source', pushed: true });
    expect(v(ref, 'none').run.plan.nodes.find((n) => n.id === 'filter:lab')).toMatchObject({ location: 'federation-engine' });
  });

  it('el resultado de la consulta es el mismo en las tres variantes', () => {
    const [a, b, c] = ref.variants.map((x) => x.run.result.rows);
    expect(b).toEqual(a);
    expect(c.length).toBe(1);
    expect(c[0].registros).toBe(1_000);
    expect(c[0].monto).toBe(a[0].monto);
  });

  it('al variar la selectividad cambian las cifras (nada está codificado)', () => {
    const seen = new Set<number>();
    for (const pct of [1, 5, 10, 25, 50, 100]) {
      const r = runLab(params({ selectivityPct: pct }));
      const k = Math.round((10_000 * pct) / 100);
      expect(v(r, 'none')).toMatchObject({ examined: 10_000, transferred: 10_000, finalRows: k, bytes: 5_000_000 });
      expect(v(r, 'predicate')).toMatchObject({ examined: 10_000, transferred: k, finalRows: k, bytes: k * 500 });
      expect(v(r, 'predicate').reductionPct).toBeCloseTo(100 - pct, 5);
      seen.add(v(r, 'predicate').bytes);
    }
    expect(seen.size).toBe(6);
    expect(v(runLab(params({ selectivityPct: 100 })), 'predicate').reductionPct).toBe(0);
  });

  it('al variar registros y bytes por registro cambian las cifras', () => {
    const r = runLab(params({ records: 2_000, bytesPerRecord: 200, selectivityPct: 25 }));
    expect(v(r, 'none')).toMatchObject({ examined: 2_000, transferred: 2_000, bytes: 400_000, finalRows: 500 });
    expect(v(r, 'predicate')).toMatchObject({ transferred: 500, bytes: 100_000, reductionPct: 75 });
  });

  it('las columnas proyectadas fijan los bytes por fila transferida', () => {
    for (const k of [1, 2, 3, 4, 5]) {
      const r = runLab(params({ projectedColumns: k }));
      expect(v(r, 'predicate+projection').transferredColumns).toBe(k);
      expect(v(r, 'predicate+projection').bytes).toBe(1_000 * Math.round((500 * k) / 5));
      // El predicado solo no proyecta: siempre viajan las 5 columnas.
      expect(v(r, 'predicate').transferredColumns).toBe(5);
      expect(v(r, 'none').transferredColumns).toBe(5);
    }
  });

  it('la semilla cambia los datos pero no las cifras de transferencia', () => {
    const a = runLab(params({ seed: 1 }));
    const b = runLab(params({ seed: 2 }));
    expect(v(a, 'predicate').bytes).toBe(v(b, 'predicate').bytes);
    expect(v(a, 'predicate').run.result.rows[0].monto).not.toBe(v(b, 'predicate').run.result.rows[0].monto);
  });

  it('latencia de red y ancho de banda afectan a la latencia estimada', () => {
    const base = v(ref, 'none').latencyMs;
    expect(v(runLab(params({ netLatencyMs: 400 })), 'none').latencyMs).toBeCloseTo(base + 360, 3);
    expect(v(runLab(params({ bandwidthMBps: 10 })), 'none').latencyMs).toBeGreaterThan(base);
    expect(v(runLab(params({ bandwidthMBps: 1_000 })), 'none').latencyMs).toBeLessThan(base);
  });
});

describe('menos transferencia no garantiza menos latencia', () => {
  it('con la fuente en estado normal, delegar reduce bytes y latencia', () => {
    const r = runLab(params({ sourceLoadFactor: 1 }));
    expect(v(r, 'predicate').bytes).toBeLessThan(v(r, 'none').bytes);
    expect(v(r, 'predicate').latencyMs).toBeLessThan(v(r, 'none').latencyMs);
    expect(r.fewestBytes).not.toBe('none');
    expect(r.fastest).not.toBe('none');
  });

  it('con la fuente muy cargada, la delegación mueve menos bytes pero tarda más', () => {
    const r = runLab(params({ sourceLoadFactor: 5 }));
    expect(v(r, 'predicate').bytes).toBeLessThan(v(r, 'none').bytes);
    expect(v(r, 'predicate').reductionPct).toBe(90);
    expect(v(r, 'predicate').latencyMs).toBeGreaterThan(v(r, 'none').latencyMs);
    expect(r.fastest).toBe('none');
    expect(r.fewestBytes).not.toBe(r.fastest);
    expect(r.insight).toContain('Menos transferencia no garantiza menos latencia');
  });

  it('la ventaja se invierte al subir el factor de carga (existe un punto de cruce)', () => {
    const wins = [1, 2, 3, 5, 10, 50].map((f) => v(runLab(params({ sourceLoadFactor: f })), 'predicate').latencyMs < v(runLab(params({ sourceLoadFactor: f })), 'none').latencyMs);
    expect(wins[0]).toBe(true);
    expect(wins[wins.length - 1]).toBe(false);
    // Una vez invertida, no vuelve a ganar.
    const firstLoss = wins.indexOf(false);
    expect(wins.slice(firstLoss).every((w) => !w)).toBe(true);
  });

  it('una red lenta y estrecha devuelve la ventaja a la delegación aunque la fuente esté cargada', () => {
    const r = runLab(params({ sourceLoadFactor: 5, bandwidthMBps: 1, netLatencyMs: 40 }));
    expect(v(r, 'predicate').latencyMs).toBeLessThan(v(r, 'none').latencyMs);
  });
});

describe('determinismo', () => {
  it('runLab con los mismos parámetros devuelve las mismas cifras', () => {
    const strip = (r: LabRun) => r.variants.map(({ run, ...rest }) => ({ ...rest, rows: run.result.rows }));
    expect(strip(runLab(params({ records: 1_000 })))).toEqual(strip(runLab(params({ records: 1_000 }))));
  });
});

