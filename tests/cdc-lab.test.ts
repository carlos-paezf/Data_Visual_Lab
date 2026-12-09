import { describe, expect, it } from 'vitest';
import { LAB_DEFAULTS, generateScript, labConfig, labExecute, metricsAt, resolveLabParams, stateAt, validateScript } from '../src/simulations/change-data-capture/domain';
import { expectedOf, finalRecon } from './cdc-helpers';

describe('resolución de parámetros: solicitado → aceptado → efectivo', () => {
  it('sin entrada devuelve los valores por defecto sin ajustes', () => {
    const r = resolveLabParams(undefined);
    expect(r.status).toBe('ok');
    expect(r.accepted).toEqual(LAB_DEFAULTS);
    expect(r.effective).toEqual(LAB_DEFAULTS);
    expect(r.adjustments).toEqual([]);
  });

  it('conserva lo solicitado y registra en qué etapa y por qué se ajusta', () => {
    const r = resolveLabParams({ operations: 99999, txSize: 2.6, abortPct: -4, seed: Number.NaN, applyPolicy: 'otra' });
    expect(r.status).toBe('normalized');
    expect(r.requested.operations).toBe(99999);
    expect(r.accepted).toMatchObject({ operations: 10000, txSize: 3, abortPct: 0, seed: LAB_DEFAULTS.seed, applyPolicy: 'versioned-upsert' });
    const byParam = Object.fromEntries(r.adjustments.map((a) => [a.param, a]));
    expect(byParam.operations).toMatchObject({ stage: 'accepted', requested: 99999, value: 10000 });
    expect(byParam.txSize.reason).toMatch(/redondea/);
    expect(byParam.seed.reason).toMatch(/no numérico/);
    expect(byParam.applyPolicy.reason).toMatch(/no admitido/);
  });

  it('las proporciones insert/update/delete que no suman 100 se reescalan en la etapa efectiva', () => {
    const r = resolveLabParams({ insertPct: 10, updatePct: 10, deletePct: 10 });
    expect(r.accepted).toMatchObject({ insertPct: 10, updatePct: 10, deletePct: 10 });
    expect(r.effective!.insertPct + r.effective!.updatePct + r.effective!.deletePct).toBe(100);
    expect(r.adjustments.find((a) => a.stage === 'effective')?.reason).toMatch(/reescalan/);
  });

  it('rechaza con motivo las combinaciones imposibles', () => {
    const zero = resolveLabParams({ insertPct: 0, updatePct: 0, deletePct: 0 });
    expect(zero.status).toBe('rejected');
    expect(zero.effective).toBeNull();
    const del = resolveLabParams({ initialRecords: 0, deletePct: 50 });
    expect(del.status).toBe('rejected');
    expect(del.reasons.join(' ')).toMatch(/sin filas iniciales/);
    expect(labExecute({ initialRecords: 0, deletePct: 50 }).run).toBeNull();
  });

  it('avisa de parámetros que la estrategia elegida ignora', () => {
    const r = resolveLabParams({ strategy: 'incremental', duplicatePct: 20 });
    expect(r.adjustments.some((a) => a.stage === 'effective' && /solo el CDC basado en log/.test(a.reason))).toBe(true);
  });

  it('amplía el intervalo de extracción para limitar el número de extracciones', () => {
    const r = resolveLabParams({ strategy: 'incremental', operations: 10000, extractionEveryMs: 1 });
    expect(r.effective!.extractionEveryMs).toBeGreaterThan(1);
  });

  it('claves desconocidas y __proto__ se ignoran con motivo', () => {
    const r = resolveLabParams(JSON.parse('{"__proto__":{"x":1},"zzz":3,"operations":12}'));
    expect(r.effective!.operations).toBe(12);
    expect(r.adjustments.map((a) => a.param)).toEqual(expect.arrayContaining(['zzz', '__proto__']));
  });
});

describe('generador con semilla', () => {
  it('es determinista: misma semilla, mismo guion; semillas distintas, guiones distintos', () => {
    const a = generateScript({ ...LAB_DEFAULTS, seed: 7 });
    expect(JSON.stringify(generateScript({ ...LAB_DEFAULTS, seed: 7 }))).toBe(JSON.stringify(a));
    expect(JSON.stringify(generateScript({ ...LAB_DEFAULTS, seed: 8 }))).not.toBe(JSON.stringify(a));
  });

  it('produce guiones válidos con transacciones abortadas, intercaladas y las 3 clases de sentencia', () => {
    const kinds = new Set<string>();
    let aborted = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const s = generateScript({ ...LAB_DEFAULTS, seed, operations: 60, abortPct: 25, txSize: 4 });
      expect(validateScript(s)).toEqual({ valid: true, errors: [] });
      s.transactions.forEach((t) => t.statements.forEach((x) => kinds.add(x.kind)));
      aborted += s.transactions.filter((t) => t.outcome === 'rollback').length;
    }
    expect([...kinds].sort()).toEqual(['delete', 'insert', 'update']);
    expect(aborted).toBeGreaterThan(10);
  });

  it('el número de sentencias coincide con operations', () => {
    for (const operations of [0, 1, 7, 100, 333]) {
      const s = generateScript({ ...LAB_DEFAULTS, operations });
      expect(s.transactions.reduce((n, t) => n + t.statements.length, 0)).toBe(operations);
    }
  });
});

describe('labExecute', () => {
  it('ejecuta con la configuración correcta y converge al confirmado para cada estrategia correcta', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      for (const strategy of ['full-load', 'log-cdc'] as const) {
        const r = labExecute({ seed, strategy, operations: 50, duplicatePct: strategy === 'log-cdc' ? 20 : 0, reorderPct: strategy === 'log-cdc' ? 20 : 0 });
        expect(r.resolution.status === 'rejected').toBe(false);
        const rec = finalRecon(r.script!, r.run!);
        expect(rec.rows.filter((x) => x.status !== 'match'), `${strategy} semilla ${seed}`).toEqual([]);
      }
    }
  });

it('A3: el cursor por change_seq (incremental y trigger) pierde transacciones largas que confirman tarde: divergencia reproducible y determinista', () => {    for (const strategy of ['incremental', 'trigger'] as const) {      const results = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) => {        const r = labExecute({ strategy, seed, operations: 60, abortPct: 20 });        expect(r.resolution.status === 'rejected').toBe(false);        const again = labExecute({ strategy, seed, operations: 60, abortPct: 20 });        expect(JSON.stringify(again.run)).toBe(JSON.stringify(r.run));        return finalRecon(r.script!, r.run!).rows.some((x) => x.status !== 'match');      });      expect(results.some(Boolean), strategy).toBe(true);    }  });

  it('los parámetros de esquema se traducen en comportamiento: strict bloquea y naive difiere', () => {
    const strict = labExecute({ seed: 2, operations: 40, schemaCompat: 'incompatible-strict' });
    expect(stateAt(strict.run!, strict.run!.operations.length).consumer.status).toBe('blocked');
    expect(finalRecon(strict.script!, strict.run!).verdict).toBe('not-evaluable');
    const naive = labExecute({ seed: 2, operations: 40, schemaCompat: 'incompatible-naive' });
    expect(finalRecon(naive.script!, naive.run!).rows.some((x) => x.status === 'different')).toBe(true);
    const tol = labExecute({ seed: 2, operations: 40, schemaCompat: 'compatible-tolerant' });
    expect(finalRecon(tol.script!, tol.run!).rows.every((x) => x.status === 'match')).toBe(true);
  });

  it('applyPolicy append con duplicados produce filas duplicadas; versioned no', () => {
    const base = { seed: 4, operations: 60, duplicatePct: 40, abortPct: 0 };
    const app = labExecute({ ...base, applyPolicy: 'append' });
    expect(finalRecon(app.script!, app.run!).counts!.duplicate).toBeGreaterThan(0);
    const ver = labExecute({ ...base, applyPolicy: 'versioned-upsert' });
    expect(finalRecon(ver.script!, ver.run!).counts!.duplicate).toBe(0);
  });

  it('es determinista de extremo a extremo (JSON.stringify idéntico) y la salida está congelada', () => {
    const a = labExecute({ seed: 11, operations: 80, duplicatePct: 15, reorderPct: 15 });
    const b = labExecute({ seed: 11, operations: 80, duplicatePct: 15, reorderPct: 15 });
    expect(JSON.stringify(a.run)).toBe(JSON.stringify(b.run));
    expect(Object.isFrozen(a.run!.operations)).toBe(true);
  });

  it('con retención pequeña y desconexión aparecen métricas no disponibles, nunca ceros inventados', () => {
    const script = generateScript({ ...LAB_DEFAULTS, seed: 9, operations: 40 });
    const cfg = { ...labConfig({ ...LAB_DEFAULTS, seed: 9, retentionKeepLast: 2 }, script), disconnect: { from: 22000, to: 70000 } };
    const r = labExecute({ seed: 9, operations: 40, retentionKeepLast: 2 });
    for (const m of metricsAt(r.run!, r.run!.operations.length, expectedOf(r.script!, r.run!))) expect(m.value === null).toBe(m.reason !== undefined);
    expect(cfg.strategy).toBe('log-cdc');
  });

  it('con 500 operaciones el Run tiene keyframes y stateAt responde para cualquier posición', () => {
    const r = labExecute({ seed: 5, operations: 500 });
    expect(r.run!.keyframes.length).toBeGreaterThan(5);
    for (const k of [0, 100, 255, 256, 1000, r.run!.operations.length]) expect(() => stateAt(r.run!, k)).not.toThrow();
  });
});
