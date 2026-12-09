import { describe, expect, it } from 'vitest';
import { BASE_SCRIPT, buildTimeline, engineConfirmedState, metricsAt, reconcile, reconcileAt, runScenario, validateConfig, validateScript } from '../src/simulations/change-data-capture/domain';
import type { PipelineConfig, SourceScript } from '../src/simulations/change-data-capture/domain';
import { expectedState } from '../src/simulations/change-data-capture/domain/reference';
import type { OracleScript } from '../src/simulations/change-data-capture/domain/reference';
import { MAX_AMOUNT_COP, MAX_INSTANT_MS } from '../src/simulations/change-data-capture/domain/util';

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const script = (mut: (s: any) => void): unknown => {
  const s = clone(BASE_SCRIPT) as any;
  mut(s);
  return s;
};
const errorsOf = (s: unknown): string[] => {
  const v = validateScript(s);
  return v.valid ? [] : v.errors;
};
const BAD: Array<[string, number]> = [['NaN', NaN], ['Infinity', Infinity], ['-Infinity', -Infinity], ['2^53', 2 ** 53], ['1.5', 1.5], ['-0', -0], ['-1', -1]];

describe('CDC numérico: cotas documentadas', () => {
  it('constantes de la política', () => {
    expect(MAX_AMOUNT_COP).toBe(1e11);
    expect(MAX_INSTANT_MS).toBe(1e12);
  });
});

describe('CDC numérico: importe del guion', () => {
  it('1e11 se acepta y 1e11+1 se rechaza (fila inicial, INSERT y UPDATE)', () => {
    expect(errorsOf(script((s) => (s.initial[0].importe = 1e11)))).toEqual([]);
    expect(errorsOf(script((s) => (s.transactions[0].statements[0].row.importe = 1e11)))).toEqual([]);
    expect(errorsOf(script((s) => (s.transactions[1].statements[0].set.importe = 1e11)))).toEqual([]);
    const over = errorsOf(script((s) => (s.initial[0].importe = 1e11 + 1)));
    expect(over.join(' ')).toMatch(/importe.*fuera de \[0, 100000000000\]/);
    expect(errorsOf(script((s) => (s.transactions[0].statements[0].row.importe = 1e11 + 1))).length).toBeGreaterThan(0);
    expect(errorsOf(script((s) => (s.transactions[1].statements[0].set.importe = 1e11 + 1))).length).toBeGreaterThan(0);
  });
  it('valores inválidos con motivo claro', () => {
    const places: Array<[string, (s: any, v: unknown) => void]> = [
      ['initial', (s, v) => (s.initial[0].importe = v)],
      ['insert', (s, v) => (s.transactions[0].statements[0].row.importe = v)],
      ['update', (s, v) => (s.transactions[1].statements[0].set.importe = v)],
    ];
    for (const [, set] of places) {
      for (const [, v] of BAD) {
        // JSON no conserva NaN/Infinity/-0: se asigna después de clonar.
        const s = clone(BASE_SCRIPT) as any;
        set(s, v);
        const e = errorsOf(s);
        expect(e.length, String(v)).toBeGreaterThan(0);
        expect(e.join(' ')).toMatch(/importe/);
      }
      for (const v of ['100', '1e3', '', null, true]) {
        const s = clone(BASE_SCRIPT) as any;
        set(s, v);
        expect(errorsOf(s).length, String(v)).toBeGreaterThan(0);
      }
    }
  });
});

describe('CDC numérico: instantes del guion', () => {
  const places: Array<[string, (s: any, v: unknown) => void]> = [
    ['initialAt', (s, v) => (s.initialAt = v)],
    ['updatedAt', (s, v) => (s.initial[0].updatedAt = v)],
    ['endAt', (s, v) => (s.transactions[0].endAt = v)],
    ['at', (s, v) => (s.transactions[0].statements[0].at = v)],
  ];
  it('rechaza NaN, ±Infinity, 2^53, fracciones, -0, cadenas y fuera de cota', () => {
    for (const [name, set] of places) {
      for (const [label, v] of [...BAD, ['1e12+1', MAX_INSTANT_MS + 1], ['cadena', '10000']] as Array<[string, unknown]>) {
        const s = clone(BASE_SCRIPT) as any;
        set(s, v);
        const e = errorsOf(s);
        expect(e.length, `${name}=${label}`).toBeGreaterThan(0);
      }
    }
  });
  it('resolutionMs: fracción, NaN y cadena rechazados', () => {
    for (const v of [1.5, NaN, Infinity, '1', 0, 60_001, -0]) {
      const s = clone(BASE_SCRIPT) as any;
      s.resolutionMs = v;
      expect(errorsOf(s).join(' '), String(v)).toMatch(/resolutionMs/);
    }
  });
  it('el instante máximo admitido se acepta', () => {
    const s = clone(BASE_SCRIPT) as any;
    s.transactions = [{ txId: 'X1', statements: [{ kind: 'insert', at: MAX_INSTANT_MS - 1, row: { txn: 'T900', cliente: 'C', importe: 1 } }], outcome: 'commit', endAt: MAX_INSTANT_MS }];
    expect(errorsOf(s)).toEqual([]);
  });
});

describe('CDC numérico: runScenario nunca lanza', () => {
  it('con entradas numéricas hostiles devuelve un Run rechazado', () => {
    const cfgs: PipelineConfig[] = [{ strategy: 'full-load' }, { strategy: 'incremental' }, { strategy: 'trigger' }, { strategy: 'log-cdc' }];
    const hostile = [NaN, Infinity, -Infinity, 2 ** 53, 1.5, -0, 1e300, '5'];
    for (const v of hostile) {
      for (const set of [
        (s: any) => (s.initial[0].importe = v),
        (s: any) => (s.initialAt = v),
        (s: any) => (s.transactions[0].endAt = v),
        (s: any) => (s.transactions[0].statements[0].at = v),
        (s: any) => (s.transactions[1].statements[0].set.importe = v),
      ]) {
        const s = clone(BASE_SCRIPT) as any;
        set(s);
        for (const cfg of cfgs) {
          let run: ReturnType<typeof runScenario> | undefined;
          expect(() => (run = runScenario(s, cfg))).not.toThrow();
          expect(run?.status).toBe('rejected');
          expect(run?.reasons.length).toBeGreaterThan(0);
        }
      }
    }
  });
  it('con configuración hostil devuelve ok normalizado o rechazado, sin lanzar', () => {
    for (const v of [NaN, Infinity, 2 ** 53, 1.5, -0, '5', 1e300]) {
      const cfg = { strategy: 'log-cdc', connector: { latencyMs: v, snapshot: { startAt: v } }, queue: { latencyMs: v, duplicateOffsets: [v] }, cut: { at: v } } as unknown as PipelineConfig;
      expect(() => runScenario(BASE_SCRIPT, cfg)).not.toThrow();
    }
  });
});

describe('CDC numérico: configuración (normalización con ajuste registrado)', () => {
  const adj = (cfg: unknown) => validateConfig(cfg);
  it('NaN, Infinity, 2^53, fracción, -0, cadena y fuera de cota se normalizan con motivo', () => {
    for (const v of [NaN, Infinity, -Infinity, 2 ** 53, 1.5, -0, '100', 1e9 + 1]) {
      const r = adj({ strategy: 'log-cdc', connector: { latencyMs: v } });
      expect(r.status, String(v)).toBe('normalized');
      expect(r.reasons.join(' ')).toMatch(/connector\.latencyMs/);
      expect((r.config as any).connector.latencyMs).toBe(100);
    }
    expect(adj({ strategy: 'log-cdc', connector: { latencyMs: 1e9 } }).status).toBe('ok');
  });
  it('instantes: cut.at, restart.at, listas de cargas y offsets', () => {
    for (const v of [NaN, Infinity, 2 ** 53, 1.5, -0, '1', MAX_INSTANT_MS + 1]) {
      expect(adj({ strategy: 'full-load', cut: { at: v } }).reasons.join(' '), String(v)).toMatch(/cut\.at/);
      expect(adj({ strategy: 'full-load', loadAts: [0, v] }).reasons.join(' '), String(v)).toMatch(/loadAts/);
      expect(adj({ strategy: 'log-cdc', queue: { duplicateOffsets: [v] } }).reasons.join(' '), String(v)).toMatch(/duplicateOffsets/);
    }
    expect(adj({ strategy: 'full-load', cut: { at: MAX_INSTANT_MS } }).status).toBe('ok');
  });
  it('importe de la edición manual del destino: 1e11 sí, 1e11+1 se ignora', () => {
    expect(adj({ strategy: 'full-load', manualTargetEdit: { at: 1, key: 'T001', importe: 1e11 } }).status).toBe('ok');
    const r = adj({ strategy: 'full-load', manualTargetEdit: { at: 1, key: 'T001', importe: 1e11 + 1 } });
    expect(r.status).toBe('normalized');
    expect((r.config as any).manualTargetEdit).toBeNull();
  });
  it('semilla, posiciones de esquema y cuentas', () => {
    expect(adj({ strategy: 'log-cdc', queue: { random: { seed: 2 ** 32 } } }).status).toBe('normalized');
    expect(adj({ strategy: 'log-cdc', queue: { random: { seed: 4294967295 } } }).status).toBe('ok');
    const sc = adj({ strategy: 'log-cdc', schemaChanges: [{ atLsn: 2 ** 53, kind: 'rename' }, { atLsn: NaN, kind: 'rename' }, { atLsn: 3, kind: 'rename' }] });
    expect((sc.config as any).schemaChanges).toEqual([{ atLsn: 3, kind: 'rename' }]);
    expect(sc.status).toBe('normalized');
    expect(adj({ strategy: 'full-load', failAfterRows: 1e7 + 1 }).status).toBe('normalized');
  });
});

describe('CDC numérico: agregados con suma comprobada', () => {
  it('reconcile: un total desbordado es no evaluable con motivo, nunca 0', () => {
    const big = 2 ** 52;
    const expected = { A: { cliente: 'c', importe: big, rowVersion: 1 }, B: { cliente: 'c', importe: big, rowVersion: 1 } };
    const target = { A: [{ txn: 'A', cliente: 'c', importe: big, rowVersion: 1 }], B: [{ txn: 'B', cliente: 'c', importe: big, rowVersion: 1 }] };
    const r = reconcile(expected as any, target as any);
    expect(r.verdict).toBe('not-evaluable');
    expect(r.aggregates).toBeNull();
    expect(r.counts).toBeNull();
    expect(r.reason).toMatch(/exacta/);
  });
  it('reconcile: un importe no seguro o fraccionario en el destino no se acepta en silencio', () => {
    const expected = { A: { cliente: 'c', importe: 1, rowVersion: 1 } };
    for (const v of [2 ** 53, 1.5, '1.5']) {
      const r = reconcile(expected as any, { A: [{ txn: 'A', cliente: 'c', importe: v, rowVersion: 1 }] } as any);
      expect(r.verdict, String(v)).toBe('not-evaluable');
    }
  });
  it('reconcile: sumas normales siguen exactas', () => {
    const r = reconcile({ A: { cliente: 'c', importe: 5, rowVersion: 1 } } as any, { A: [{ txn: 'A', cliente: 'c', importe: '7', rowVersion: 1 }] } as any);
    expect(r.aggregates).toMatchObject({ expectedSum: 5, actualSum: 7, diffCOP: 2 });
  });
});

describe('CDC numérico: 10 000 filas de 1e11 contra suma BigInt independiente', () => {
  const N = 10_000;
  const big: SourceScript = {
    id: 'big-amounts',
    initial: Array.from({ length: N }, (_, i) => ({ txn: `K${String(i).padStart(5, '0')}`, cliente: 'C', importe: 1e11 })),
    initialAt: 0,
    resolutionMs: 1,
    transactions: [{ txId: 'U1', statements: [{ kind: 'update', at: 10, key: 'K00000', set: { importe: 1e11 - 7 } }], outcome: 'commit', endAt: 20 }],
  };
  // Suma de referencia calculada AQUÍ con BigInt, a partir del propio guion (no del motor ni del oráculo).
  const bigTotal = (() => {
    let t = 0n;
    const cur = new Map(big.initial.map((r) => [r.txn, BigInt(r.importe)]));
    for (const tx of big.transactions) if (tx.outcome === 'commit') for (const s of tx.statements) if (s.kind === 'update' && s.set.importe !== undefined) cur.set(s.key, BigInt(s.set.importe));
    for (const v of cur.values()) t += v;
    return t;
  })();

  it('el guion es válido y el total BigInt supera 2^49 pero cabe en un entero seguro', () => {
    expect(validateScript(big)).toEqual({ valid: true, errors: [] });
    expect(bigTotal).toBe(10_000n * 100_000_000_000n - 7n);
    expect(bigTotal <= BigInt(Number.MAX_SAFE_INTEGER)).toBe(true);
  });
  it('motor, oráculo y reconciliación coinciden con la suma BigInt', () => {
    for (const cfg of [{ strategy: 'full-load' }, { strategy: 'log-cdc' }] as PipelineConfig[]) {
      const run = runScenario(big, cfg);
      expect(run.status, run.reasons.join('|')).toBe('ok');
      const cut = run.cut.at;
      const engineSum = [...engineConfirmedState(buildTimeline(big, { appSkipsUpdatedAt: [] }, cut)).values()].reduce((n, r) => BigInt(n) + BigInt(r.importe), 0n);
      expect(engineSum).toBe(bigTotal);
      const oracle = expectedState(big as unknown as OracleScript, { at: cut });
      expect(oracle.total).not.toBeNull();
      expect(BigInt(oracle.total as number)).toBe(bigTotal);
      const k = run.operations.length;
      const rec = reconcileAt(run, k, oracle.rows);
      expect(rec.verdict).toBe('evaluated');
      expect(BigInt(rec.aggregates!.expectedSum)).toBe(bigTotal);
      expect(BigInt(rec.aggregates!.actualSum)).toBe(bigTotal);
      expect(rec.aggregates!.diffCOP).toBe(0);
      const diff = metricsAt(run, k, oracle.rows).find((m) => m.id === 'reconcile.diffCOP');
      expect(diff?.value).toBe(0);
    }
  }, 60_000);
});
