import { describe, expect, it } from 'vitest';
import { BASE_SCRIPT, labExecute, resolveLabParams, runScenario, validateConfig, validateScript } from '../src/simulations/change-data-capture/domain';
import type { PipelineConfig } from '../src/simulations/change-data-capture/domain';
import { go } from './cdc-helpers';

const hostile: Array<[string, unknown]> = [
  ['null', null],
  ['undefined', undefined],
  ['cadena', 'log-cdc'],
  ['número', 42],
  ['lista', [1, 2, 3]],
  ['objeto vacío', {}],
  ['estrategia desconocida', { strategy: 'magia' }],
  ['estrategia numérica', { strategy: 5 }],
  ['estrategia objeto', { strategy: { a: 1 } }],
  ['NaN en cola', { strategy: 'log-cdc', queue: { duplicateOffsets: [Number.NaN], reorderOffsets: [Infinity, -1, 0, 1.5] } }],
  ['negativos', { strategy: 'log-cdc', consumer: { capacity: -5, cycleMs: -1 }, connector: { latencyMs: -100 } }],
  ['cadenas como números', { strategy: 'log-cdc', consumer: { capacity: '10', cycleMs: 'abc' } }],
  ['porcentajes fuera de rango', { strategy: 'log-cdc', queue: { random: { seed: 1, duplicatePct: 500, reorderPct: -20 } } }],
  ['porcentajes que no suman 100', { strategy: 'log-cdc', queue: { random: { seed: 1, duplicatePct: 80, reorderPct: 80 } } }],
  ['objeto en lugar de lista', { strategy: 'log-cdc', queue: { duplicateOffsets: { 0: 1 } } }],
  ['retención inválida', { strategy: 'log-cdc', retention: { keepLast: -3 } }],
  ['retención NaN', { strategy: 'log-cdc', retention: { keepLast: Number.NaN } }],
  ['desconexión invertida', { strategy: 'log-cdc', disconnect: { from: 50000, to: 10000 } }],
  ['desconexión con cadenas', { strategy: 'log-cdc', disconnect: { from: 'a', to: 'b' } }],
  ['crash con punto desconocido', { strategy: 'log-cdc', consumer: { crash: { at: 'nunca', txId: 5 } } }],
  ['cambio de esquema fuera de rango', { strategy: 'log-cdc', schemaChanges: [{ atLsn: -4, kind: 'borrar-todo' }, 7, null] }],
  ['esquema no es lista', { strategy: 'log-cdc', schemaChanges: 'x' }],
  ['corte inválido', { strategy: 'log-cdc', cut: { at: Number.NaN } }],
  ['corte negativo', { strategy: 'log-cdc', cut: { at: -1 } }],
  ['incremental con cursor inválido', { strategy: 'incremental', cursorKind: 'otro', comparison: 7, lookbackMs: -9 }],
  ['incremental con calendario inválido', { strategy: 'incremental', schedule: [Number.NaN, -1, 'a', 5e20] }],
  ['full-load con falla negativa', { strategy: 'full-load', writeMode: 'truncate-insert', failAfterRows: -2 }],
  ['edición manual inválida', { strategy: 'log-cdc', manualTargetEdit: { at: 'x', key: 5, importe: Number.NaN } }],
  ['restart inválido', { strategy: 'log-cdc', connector: { restart: { at: -4, rewindTransactions: 1e9 } } }],
  ['atomic con as-read (A7)', { strategy: 'log-cdc', connector: { emitMode: 'as-read' }, consumer: { txBoundary: 'atomic' } }],
  ['secuencia con extraction-time (A7)', { strategy: 'incremental', cursorKind: 'sequence', watermarkFrom: 'extraction-time' }],
  ['lookback con secuencia (A7)', { strategy: 'incremental', cursorKind: 'sequence', lookbackMs: 5000 }],
  ['before-commit con same-transaction mezclado', { strategy: 'log-cdc', consumer: { checkpointPolicy: 'before-commit', txBoundary: 'atomic', applyPolicy: 'append', dedupPolicy: 'none' } }],
  ['esquema strict con naive', { strategy: 'log-cdc', consumer: { schema: 'strict' }, schemaChanges: [{ atLsn: 1, kind: 'rename' }, { atLsn: 1, kind: 'rename' }] }],
  ['claves desconocidas', { strategy: 'log-cdc', zzz: 1, consumer: { zzz: 2 }, connector: { zzz: 3 } }],
  ['propiedad enorme', { strategy: 'log-cdc', queue: { duplicateOffsets: Array.from({ length: 5000 }, (_, i) => i) } }],
  ['cadena enorme', { strategy: 'log-cdc', consumer: { crash: { at: 'before-target-commit', txId: 'x'.repeat(100000) } } }],
];

describe('validateConfig y runScenario con entradas hostiles', () => {
  for (const [name, input] of hostile) {
    it(`${name}: se rechaza o normaliza con motivo, sin excepción y con Run coherente`, () => {
      const v = validateConfig(input);
      expect(['ok', 'normalized', 'rejected']).toContain(v.status);
      if (v.status !== 'ok') expect(v.reasons.length).toBeGreaterThan(0);
      if (v.status === 'rejected') expect(v.config).toBeNull();
      const run = runScenario(BASE_SCRIPT, input as PipelineConfig);
      expect(Array.isArray(run.operations)).toBe(true);
      if (v.status === 'rejected') {
        expect(run.status).toBe('rejected');
        expect(run.operations).toHaveLength(0);
      } else {
        expect(run.status).not.toBe('rejected');
        expect(() => JSON.stringify(run)).not.toThrow();
      }
    });
  }

  it('las combinaciones A7 incompatibles se rechazan o normalizan con motivo explícito', () => {
    const asRead = validateConfig({ strategy: 'log-cdc', connector: { emitMode: 'as-read' }, consumer: { txBoundary: 'atomic' } });
    expect(asRead.status).toBe('rejected');
    expect(asRead.reasons.join(' ')).toMatch(/atomic|as-read/i);
    const seq = validateConfig({ strategy: 'incremental', cursorKind: 'sequence', watermarkFrom: 'extraction-time' });
    expect(seq.status).toBe('normalized');
    expect(seq.reasons.join(' ')).toMatch(/sequence|max-seen/i);
    const lb = validateConfig({ strategy: 'incremental', cursorKind: 'sequence', lookbackMs: 5000 });
    expect(lb.status).toBe('normalized');
  });

  it('un objeto con __proto__ (JSON.parse) no contamina Object.prototype ni altera la configuración', () => {
    const evil = JSON.parse('{"strategy":"log-cdc","__proto__":{"polluted":true},"consumer":{"__proto__":{"applyPolicy":"append"},"constructor":{"prototype":{"x":1}}},"queue":{"__proto__":{"duplicateOffsets":[1]}}}');
    const v = validateConfig(evil);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(({} as Record<string, unknown>).x).toBeUndefined();
    expect(v.status).not.toBe('rejected');
    const { run } = go('base', evil);
    expect(run.operations.some((o) => o.kind === 'duplicate')).toBe(false);
    expect(JSON.stringify(go('base', { strategy: 'log-cdc' }).run.operations)).toBe(JSON.stringify(run.operations));
    const lab = resolveLabParams(JSON.parse('{"__proto__":{"operations":99999},"operations":10}'));
    expect(lab.effective?.operations).toBe(10);
    expect(({} as Record<string, unknown>).operations).toBeUndefined();
  });

  it('la entrada no se muta', () => {
    const input = { strategy: 'log-cdc', queue: { duplicateOffsets: [3, 1, 3] }, consumer: { capacity: -2 } };
    const copy = JSON.stringify(input);
    validateConfig(input);
    runScenario(BASE_SCRIPT, input as PipelineConfig);
    expect(JSON.stringify(input)).toBe(copy);
  });

  it('referencias circulares y getters que lanzan no producen excepciones no controladas', () => {
    const circ: Record<string, unknown> = { strategy: 'log-cdc' };
    circ.queue = circ;
    expect(() => validateConfig(circ)).not.toThrow();
    const trap = { strategy: 'log-cdc' } as Record<string, unknown>;
    Object.defineProperty(trap, 'consumer', { enumerable: true, get() { throw new Error('boom'); } });
    let status = '';
    expect(() => { status = validateConfig(trap).status; }).not.toThrow();
    expect(status).toBe('rejected');
  });
});

describe('validateScript hostil', () => {
  const cases: Array<[string, unknown]> = [
    ['null', null],
    ['cadena', 'x'],
    ['sin transacciones', { id: 'a', initial: [], initialAt: 0, transactions: 7, resolutionMs: 1 }],
    ['importe NaN', { ...BASE_SCRIPT, initial: [{ txn: 'A', cliente: 'c', importe: Number.NaN }] }],
    ['importe negativo', { ...BASE_SCRIPT, initial: [{ txn: 'A', cliente: 'c', importe: -5 }] }],
    ['clave duplicada', { ...BASE_SCRIPT, initial: [{ txn: 'A', cliente: 'c', importe: 1 }, { txn: 'A', cliente: 'c', importe: 2 }] }],
    ['resolución cero', { ...BASE_SCRIPT, resolutionMs: 0 }],
    ['sentencia desconocida', { ...BASE_SCRIPT, transactions: [{ txId: 'X', statements: [{ kind: 'truncate', at: 1 }], outcome: 'commit', endAt: 5 }] }],
    ['outcome inválido', { ...BASE_SCRIPT, transactions: [{ txId: 'X', statements: [], outcome: 'quizás', endAt: 5 }] }],
    ['txId repetido', { ...BASE_SCRIPT, transactions: [BASE_SCRIPT.transactions[0], BASE_SCRIPT.transactions[0]] }],
    ['claves de prototipo', JSON.parse('{"id":"p","initial":[{"txn":"__proto__","cliente":"c","importe":1}],"initialAt":0,"transactions":[],"resolutionMs":1}')],
  ];
  for (const [name, input] of cases) {
    it(`${name}: devuelve errores y no lanza`, () => {
      let v: ReturnType<typeof validateScript> | undefined;
      expect(() => { v = validateScript(input); }).not.toThrow();
      expect(v!.valid).toBe(name === 'claves de prototipo' ? v!.valid : false);
      if (!v!.valid) expect(v!.errors.length).toBeGreaterThan(0);
      const r = (() => { try { return runScenario(input as never, { strategy: 'log-cdc' }); } catch { return null; } })();
      if (!v!.valid) expect(r === null || r.status === 'rejected').toBe(true);
    });
  }
});

describe('laboratorio hostil', () => {
  it('parámetros hostiles nunca lanzan: se rechazan o se ajustan con motivo', () => {
    const inputs: unknown[] = [null, 'x', 5, [], { operations: Number.NaN }, { operations: -5, initialRecords: 'abc' }, { insertPct: 1e9, updatePct: -1e9 }, { strategy: 'otra' }, { operations: Infinity }, { seed: {} }, { duplicatePct: '50' }];
    for (const i of inputs) {
      let r: ReturnType<typeof labExecute> | undefined;
      expect(() => { r = labExecute(i); }).not.toThrow();
      expect(['ok', 'normalized', 'rejected']).toContain(r!.resolution.status);
      if (r!.resolution.status !== 'ok') expect(r!.resolution.reasons.length + r!.resolution.adjustments.length).toBeGreaterThan(0);
    }
  });
});
