import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as labDomain from '../src/simulations/medallion/domain/lab';
import { createRng } from '../src/shared/random/rng';
import {
  labAccept, labCheckHypothesis, labCompareFacts, labCompareStrategies, labExecute, labGenerate, labPlan, labRefConfig, labRefRuns, labTable, LAB_DEFAULTS, LAB_KEYS, LAB_LIMITS, LAB_PARAMS,
  LAB_PRESETS, LAB_STRATEGY_PAIRS, type LabExecution, type LabNumberKey, type LabParams,
} from '../src/simulations/medallion/domain/lab';
import { labReference, refAmount, refCity, refDateOk } from '../src/simulations/medallion/domain/labReference';
import { conservation } from '../src/simulations/medallion/domain/silver';
import { silverAt } from '../src/simulations/medallion/domain/versions';
import type { Metric } from '../src/simulations/medallion/domain/types';
import { ch16 } from '../src/simulations/medallion/content/chapters/ch16';
import { concealedKeys, ELEMENT_KEYS, questionsOf } from '../src/simulations/medallion/content/questions';
import { LabViewWith } from '../src/simulations/medallion/components/views/LabView';
import { stageViewById } from '../src/simulations/medallion/components/views';
import { runScenario } from '../src/simulations/medallion/state/scenario';
import { useLab } from '../src/simulations/medallion/state/lab';

const accept = (o: Record<string, unknown> = {}): LabParams => labAccept(o).accepted;
const exec = (o: Record<string, unknown> = {}): LabExecution => labExecute(accept(o));

/** Configuración aleatoria que recorre todos los parámetros (los valores se escogen para que haya de todo: lotes, reentregas, incidentes…). */
export function randomRequest(seed: number): Record<string, unknown> {
  const r = createRng(seed * 7919 + 13);
  const p: Record<string, unknown> = {};
  for (const s of LAB_PARAMS) {
    if (s.kind === 'number') {
      if (s.key === 'seed') p.seed = r.int(0, 1_000_000);
      else if (s.key === 'records') p.records = r.pick([1, 2, 3, 5, 8, 20, 41, 60, 100]);
      else if (s.key === 'sources') p.sources = r.int(1, 3);
      else if (s.key === 'batches') p.batches = r.int(1, 5);
      else if (s.key === 'minRows') p.minRows = r.pick([0, 1, 1, 1, 3, 10, 30]);
      else if (s.key === 'maxRejectRate') p.maxRejectRate = r.pick([0.1, 0.3, 0.5, 0.5, 0.9, 1]);
      else if (s.key === 'minCoverage') p.minCoverage = r.pick([0, 0.5, 0.5, 0.8, 1]);
      else if (s.key === 'minSourceCoverage') p.minSourceCoverage = r.pick([0, 1, 1, 0.5]);
      else p[s.key] = r.pick([0, 0, 0.05, 0.1, 0.2, 0.4, 0.7]);
    } else if (s.kind === 'enum') p[s.key] = r.pick(s.options.map((o) => o.value));
    else if (s.kind === 'bool') p[s.key] = r.random() < (s.key === 'idempotent' ? 0.6 : 0.3);
    else p[s.key] = s.options.map((o) => o.value).filter(() => r.random() < 0.2);
    if (s.key === 'dataSource' && r.random() < 0.85) p.dataSource = 'generated';
  }
  return p;
}

const isNoResult = (e: LabExecution) => e.result.outcome === 'failed' || e.result.outcome === 'blocked' || e.result.outcome === 'review-required';

describe('Laboratorio: reproducibilidad por semilla', () => {
  it('la misma semilla produce exactamente los mismos datos y el mismo resultado', () => {
    const a = labGenerate(accept({ seed: 77, records: 120, batches: 3, deliveryDupRate: 0.3 }));
    const b = labGenerate(accept({ seed: 77, records: 120, batches: 3, deliveryDupRate: 0.3 }));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    const e1 = exec({ seed: 77, records: 120, batches: 3, deliveryDupRate: 0.3 });
    const e2 = exec({ seed: 77, records: 120, batches: 3, deliveryDupRate: 0.3 });
    expect(JSON.stringify(e1.result)).toBe(JSON.stringify(e2.result));
    expect(JSON.stringify(e1.runs.map((r) => r.operations))).toBe(JSON.stringify(e2.runs.map((r) => r.operations)));
  });

  it('otra semilla produce otros datos', () => {
    const a = labGenerate(accept({ seed: 1, records: 60 }));
    const b = labGenerate(accept({ seed: 2, records: 60 }));
    expect(JSON.stringify(a.batches)).not.toBe(JSON.stringify(b.batches));
  });

  it('la estrategia no cambia los datos: dos estrategias comparan exactamente las mismas entregas', () => {
    const base = { seed: 9, records: 80, batches: 2, deliveryDupRate: 0.3, referentialErrorRate: 0.2 };
    const variants = [{}, { policy: 'block-all' }, { writeMode: 'append' }, { idempotent: false }, { rulesVersion: 'rules-v2' }, { minRows: 5, maxRejectRate: 0.1 }, { incidents: ['I12'] }, { reprocess: true }];
    const reference = JSON.stringify(labGenerate(accept(base)).batches);
    for (const v of variants) expect(JSON.stringify(labGenerate(accept({ ...base, ...v })).batches), JSON.stringify(v)).toBe(reference);
  });

  it('los reenvíos usan un flujo de azar propio: cambiarlos no altera ningún registro de venta', () => {
    const ventas = (o: Record<string, unknown>) => labGenerate(accept({ seed: 5, records: 50, ...o })).batches.flat().filter((d) => d.dataset === 'bronze.ventas_raw').flatMap((d) => d.records).map((r) => JSON.stringify(r)); const uniq = (x: string[]) => [...new Set(x)].sort();
    expect(uniq(ventas({ deliveryDupRate: 0 }))).toEqual(uniq(ventas({ deliveryDupRate: 0.6 })));
  });

  it('los datos generados usan COP con separador de miles, clientes ficticios y ciudades del catálogo', () => {
    const d = labGenerate(accept({ seed: 3, records: 30, nullRate: 0, invalidRate: 0, businessDupRate: 0, referentialErrorRate: 0, deliveryDupRate: 0 }));
    const sales = d.batches.flat().filter((x) => x.dataset === 'bronze.ventas_raw').flatMap((x) => x.records);
    expect(sales).toHaveLength(30);
    for (const r of sales) {
      expect(r.payload.importe).toMatch(/^\d{1,3}(\.\d{3})*$/);
      expect(r.payload.fecha).toMatch(/^\d{2}\/12\/2026$/);
      expect(r.payload.cliente).toMatch(/^C\d{3}$/);
    }
    const catalog = d.batches.flat().find((x) => x.dataset === 'bronze.clientes_raw')!;
    expect(catalog.records.length).toBeGreaterThanOrEqual(24);
  });
});

describe('Laboratorio: rechazo controlado de configuraciones inválidas (labAccept)', () => {
  const hostile: [string, unknown][] = [
    ['null', null], ['undefined', undefined], ['texto', 'records=50'], ['número', 42], ['lista', [1, 2, 3]], ['función', () => 1], ['símbolo', Symbol('x')], ['NaN', Number.NaN], ['booleano', true],
  ];
  for (const [name, input] of hostile) {
    it(`una entrada «${name}» no lanza y se sustituye por los valores por defecto`, () => {
      const r = labAccept(input);
      expect(r.accepted).toEqual(LAB_DEFAULTS);
      expect(r.adjustments.length).toBeGreaterThan(0);
      expect(r.adjustments[0].reason.length).toBeGreaterThan(0);
      expect(() => labExecute(input as never)).not.toThrow();
    });
  }

  it('NaN, infinitos, negativos y tipos erróneos se rechazan o se acotan con su motivo', () => {
    const r = labAccept({ records: Number.NaN, seed: -5, sources: Infinity, batches: '3', nullRate: 7, invalidRate: -1, policy: 'nope', idempotent: 'sí', incidents: 'I12', writeMode: 3 });
    const a = r.accepted;
    expect(a.records).toBe(LAB_DEFAULTS.records);
    expect(a.seed).toBe(0);
    expect(a.sources).toBe(LAB_DEFAULTS.sources);
    expect(a.batches).toBe(LAB_DEFAULTS.batches);
    expect(a.nullRate).toBe(1);
    expect(a.invalidRate).toBe(0);
    expect(a.policy).toBe(LAB_DEFAULTS.policy);
    expect(a.idempotent).toBe(LAB_DEFAULTS.idempotent);
    expect(a.incidents).toEqual([]);
    expect(a.writeMode).toBe(LAB_DEFAULTS.writeMode);
    for (const key of ['records', 'seed', 'sources', 'batches', 'nullRate', 'invalidRate', 'policy', 'idempotent', 'incidents', 'writeMode']) {
      const adj = r.adjustments.find((x) => x.key === key);
      expect(adj, key).toBeDefined();
      expect(adj!.reason.length, key).toBeGreaterThan(10);
    }
  });

  it('los límites de cada parámetro numérico se aplican por arriba y por abajo', () => {
    for (const [key, { min, max }] of Object.entries(LAB_LIMITS) as [LabNumberKey, { min: number; max: number }][]) {
      expect(accept({ [key]: max + 1 })[key], `${key} máx`).toBeLessThanOrEqual(max);
      expect(accept({ [key]: min - 1 })[key], `${key} mín`).toBeGreaterThanOrEqual(min);
    }
    expect(accept({ records: 0 }).records).toBe(1);
    expect(accept({ records: 10_001 }).records).toBe(10_000);
    expect(accept({ records: 12.6 }).records).toBe(13);
    expect(labAccept({ records: 12.6 }).adjustments.some((x) => x.kind === 'rounding')).toBe(true);
  });

  it('las claves desconocidas (incluida __proto__) se ignoran y nunca llegan a lo aceptado', () => {
    const input = JSON.parse('{"records": 30, "__proto__": {"polluted": true}, "constructor": 1, "hack": "x", "toString": 2}');
    const r = labAccept(input);
    expect(r.accepted.records).toBe(30);
    expect(Object.keys(r.accepted).sort()).toEqual([...LAB_KEYS].sort());
    expect(r.adjustments.filter((x) => x.kind === 'unknown-key').map((x) => x.key).sort()).toEqual(['__proto__', 'constructor', 'hack', 'toString']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('un getter o un Proxy que lanzan no rompen la aceptación', () => {
    const getter = { get records(): number { throw new Error('boom'); }, seed: 5 };
    expect(() => labAccept(getter)).not.toThrow();
    expect(labAccept(getter).accepted.seed).toBe(5);
    expect(labAccept(getter).accepted.records).toBe(LAB_DEFAULTS.records);
    const proxy = new Proxy({}, { get() { throw new Error('boom'); }, ownKeys() { throw new Error('boom'); }, has() { throw new Error('boom'); }, getOwnPropertyDescriptor() { throw new Error('boom'); } });
    expect(() => labAccept(proxy)).not.toThrow();
    expect(labAccept(proxy).accepted).toEqual(LAB_DEFAULTS);
  });

  it('aceptar lo aceptado es idempotente y lo aceptado queda congelado', () => {
    for (let i = 1; i <= 60; i++) {
      const a = labAccept(randomRequest(i)).accepted;
      const again = labAccept(a);
      expect(again.adjustments, `#${i}`).toEqual([]);
      expect(again.accepted).toEqual(a);
      expect(Object.isFrozen(a)).toBe(true);
    }
  });

  it('coordina parámetros que dependen entre sí, con su motivo', () => {
    const a = labAccept({ records: 4, batches: 6 });
    expect(a.accepted.batches).toBe(4);
    expect(a.adjustments.find((x) => x.key === 'batches')?.kind).toBe('coupling');
    const c = labAccept({ contractVersion: '2.0', rulesVersion: 'rules-v1' });
    expect(c.accepted.rulesVersion).toBe('rules-v2');
    expect(c.adjustments.find((x) => x.key === 'rulesVersion')?.reason).toContain('rules-v2');
    const i = labAccept({ sources: 1, incidents: ['I02', 'I12'] });
    expect(i.accepted.incidents).toEqual(['I12']);
    const retry = labAccept({ retry: true });
    expect(retry.accepted.retry).toBe(false);
    expect(labAccept({ retry: true, incidents: ['I11'] }).accepted.retry).toBe(true);
    const base = labAccept({ dataSource: 'base-v1', records: 500, nullRate: 0.9 });
    expect(base.accepted.records).toBe(8);
    expect(base.accepted.nullRate).toBe(0);
    expect(base.adjustments.filter((x) => x.kind === 'fixed-data').length).toBeGreaterThan(0);
  });
});

describe('Laboratorio: solicitado, aceptado y efectivo', () => {
  it('con ocho registros, una proporción de 0,10 de inválidos es 1 registro (12,5 %): lo efectivo no es lo solicitado', () => {
    const acceptance = labAccept({ seed: 4, records: 8, invalidRate: 0.1, nullRate: 0, businessDupRate: 0, referentialErrorRate: 0, deliveryDupRate: 0 });
    expect(acceptance.accepted.invalidRate).toBe(0.1);
    const e = labExecute(acceptance.accepted);
    expect(e.data.profile.negatives + e.data.profile.badDates).toBe(1);
    const row = labTable(acceptance, e).find((r) => r.key === 'invalidRate')!;
    expect(row.requested).toBe('0,1');
    expect(row.accepted).toBe('0,1');
    expect(row.effective).toContain('12,5 %');
    expect(row.effective).toContain('1 de 8');
  });

  it('el efectivo sale de los datos entregados: coincide con lo que creó el generador', () => {
    for (let i = 1; i <= 60; i++) {
      const a = accept({ ...randomRequest(i), dataSource: 'generated', schemaChange: 'none' });
      const d = labGenerate(a);
      expect(d.profile.records, `#${i} registros`).toBe(d.generated.records);
      expect(d.profile.nulls, `#${i} nulos`).toBe(d.generated.nulls);
      expect(d.profile.negatives, `#${i} negativos`).toBe(d.generated.negatives);
      expect(d.profile.badDates, `#${i} fechas`).toBe(d.generated.badDates);
      expect(d.profile.unknownCustomers, `#${i} referenciales`).toBe(d.generated.unknownCustomers);
      expect(d.profile.businessDuplicates, `#${i} duplicados de negocio`).toBe(d.generated.businessDuplicates);
      expect(d.profile.events, `#${i} eventos`).toBe(d.generated.events);
      expect(d.profile.redeliveries, `#${i} reenvíos`).toBe(d.generated.redeliveries);
    }
  });

  it('los conteos siguen a la proporción cuando caben, y se recortan sin solaparse cuando no caben', () => {
    const fits = labGenerate(accept({ seed: 1, records: 100, nullRate: 0.1, invalidRate: 0.2, referentialErrorRate: 0.05, businessDupRate: 0.15, deliveryDupRate: 0 }));
    expect(fits.generated.nulls).toBe(10);
    expect(fits.generated.negatives + fits.generated.badDates).toBe(20);
    expect(fits.generated.unknownCustomers).toBe(5);
    expect(fits.generated.businessDuplicates).toBe(15);
    const over = labGenerate(accept({ seed: 1, records: 100, nullRate: 0.6, invalidRate: 0.6, referentialErrorRate: 0.6, businessDupRate: 0.6 }));
    expect(over.generated.nulls + over.generated.negatives + over.generated.badDates + over.generated.unknownCustomers + over.generated.businessDuplicates).toBeLessThanOrEqual(100);
    expect(over.generated.nulls).toBeLessThan(60);
  });

  it('la tabla distingue las tres columnas y marca el ajuste', () => {
    const acceptance = labAccept({ records: 99999, policy: 'block-all', seed: 12 });
    const rows = labTable(acceptance, exec({ records: 99999, policy: 'block-all', seed: 12 }));
    const records = rows.find((r) => r.key === 'records')!;
    expect(records.requested).toBe('99.999');
    expect(records.accepted).toBe('10.000');
    expect(records.adjusted).toBe(true);
    expect(records.adjustment).toContain('rango');
    expect(rows.find((r) => r.key === 'policy')!.effective).toBe('block-all');
    expect(rows.every((r) => r.effective.length > 0 && r.accepted.length > 0)).toBe(true);
    const before = labTable(acceptance, null);
    expect(before.find((r) => r.key === 'records')!.effective).toBe('se mide al ejecutar');
  }, 60_000);

  it('la política, el modo de escritura y las reglas efectivos salen del motor (no del valor aceptado)', () => {
    const e = exec({ seed: 2, records: 30, policy: 'require-review', writeMode: 'append', rulesVersion: 'rules-v2', referentialErrorRate: 0 });
    const last = e.runs[e.runs.length - 1];
    const sv = silverAt(e.state, last.silverVersion!)!;
    expect(sv.policy).toBe('require-review');
    expect(sv.writeMode).toBe('append');
    expect(sv.rulesVersion).toBe('rules-v2');
    const rows = labTable(labAccept({ seed: 2, records: 30, policy: 'require-review', writeMode: 'append', rulesVersion: 'rules-v2', referentialErrorRate: 0 }), e);
    expect(rows.find((r) => r.key === 'policy')!.effective).toBe('require-review');
    expect(rows.find((r) => r.key === 'rulesVersion')!.effective).toBe('rules-v2');
  });

  it('la idempotencia efectiva se observa en las recepciones y en las filas de Bronze', () => {
    const on = exec({ seed: 6, records: 60, deliveryDupRate: 0.5, nullRate: 0, invalidRate: 0, businessDupRate: 0, referentialErrorRate: 0, idempotent: true });
    const off = exec({ seed: 6, records: 60, deliveryDupRate: 0.5, nullRate: 0, invalidRate: 0, businessDupRate: 0, referentialErrorRate: 0, idempotent: false });
    expect(on.result.ingest.duplicateDeliveries).toBeGreaterThan(0);
    expect(on.result.ingest.salesRows).toBe(60);
    expect(off.result.ingest.duplicateDeliveries).toBe(0);
    expect(off.result.ingest.salesRows).toBeGreaterThan(60);
  });
});

describe('Laboratorio: equivalencia del motor con la referencia independiente', () => {
  it('200 semillas y configuraciones aleatorias: el motor y la referencia coinciden en todo', () => {
    const bad: string[] = [];
    const seen = { published: 0, blocked: 0, failed: 0, review: 0, append: 0, retry: 0, incomplete: 0 };
    for (let seed = 1; seed <= 250; seed++) {
      const e = exec(randomRequest(seed));
      if (!e.check.equivalent) bad.push(`#${seed}: ${e.check.differences.slice(0, 2).join(' | ')}`);
      const o = e.result.outcome;
      if (o === 'failed') seen.failed++; else if (o === 'blocked') seen.blocked++; else if (o === 'review-required') seen.review++; else seen.published++;
      if (e.accepted.writeMode === 'append' && e.accepted.batches > 1) seen.append++;
      if (e.accepted.retry) seen.retry++;
      if (e.result.published?.complete === false) seen.incomplete++;
    }
    expect(bad).toEqual([]);
    // La muestra recorre todos los desenlaces: si no, la equivalencia no probaría nada.
    for (const k of ['published', 'blocked', 'failed', 'review', 'append', 'retry', 'incomplete'] as const) expect(seen[k], k).toBeGreaterThan(5);
  });

  it('con volúmenes mayores (hasta 400 registros) también coinciden', () => {
    for (let seed = 1; seed <= 12; seed++) {
      const r = createRng(seed + 500);
      const req = { ...randomRequest(seed + 1000), records: r.pick([150, 250, 400]), batches: r.int(1, 4), dataSource: 'generated' };
      const e = exec(req);
      expect(e.check.differences, `#${seed}`).toEqual([]);
    }
  }, 60_000);

  it('el escenario base da 280.000 con la referencia (Bogotá 2/175.000, Medellín 1/50.000, Cali 1/55.000)', () => {
    const e = exec({ dataSource: 'base-v1' });
    const ref = e.check.reference.published!;
    expect(ref.total).toBe(280_000);
    expect(ref.transactions).toBe(4);
    expect(ref.byCity).toEqual({ Bogotá: { n: 2, total: 175_000 }, Medellín: { n: 1, total: 50_000 }, Cali: { n: 1, total: 55_000 } });
    expect(e.result.published?.total.value).toBe(280_000);
    expect(e.result.silver.accepted.value).toBe(4);
    expect(e.result.silver.rejected.value).toBe(3);
    expect(e.result.silver.duplicates.value).toBe(1);
    expect(e.check.equivalent).toBe(true);
  });

  it('el escenario base con reprocesamiento (cat-v2 resuelve C99) coincide con la referencia', () => {
    const e = exec({ dataSource: 'base-v1', reprocess: true });
    expect(e.result.published?.total.value).toBe(360_000);
    expect(e.check.equivalent).toBe(true);
  });

  it('la referencia detecta un motor distinto: cambiar la política de la referencia produce diferencias', () => {
    const e = exec({ dataSource: 'base-v1' });
    const wrong = labReference(labRefRuns(e.plan), { ...labRefConfig(e.accepted), policy: 'block-all' });
    expect(labCompareFacts({ ...e.check.reference }, wrong).length).toBeGreaterThan(0);
    const engineLike = labReference(labRefRuns(e.plan), labRefConfig(e.accepted));
    expect(labCompareFacts(engineLike, e.check.reference)).toEqual([]);
    const noDedupe = labReference(labRefRuns(e.plan), { ...labRefConfig(e.accepted), minAmount: 60_000 });
    expect(labCompareFacts(noDedupe, e.check.reference).length).toBeGreaterThan(0);
  });

  it('las primitivas de la referencia coinciden con la especificación', () => {
    expect(refAmount('100.000')).toBe(100_000);
    expect(refAmount('-5.000')).toBe(-5_000);
    expect(refAmount('1000')).toBe(1000);
    expect(refAmount('1.00')).toBeNull();
    expect(refAmount('1000.000')).toBeNull();
    expect(refAmount('cien mil')).toBeNull();
    expect(refAmount('')).toBeNull();
    expect(refDateOk('31/11/2026')).toBe(false);
    expect(refDateOk('29/02/2028')).toBe(true);
    expect(refDateOk('29/02/2026')).toBe(false);
    expect(refDateOk('01/12/2026')).toBe(true);
    expect(refCity(' bogotá ')).toBe('Bogotá');
    expect(refCity('MEDELLÍN')).toBe('Medellín');
  });

  it('la referencia no importa nada del motor (ni siquiera sus tipos)', () => {
    const src = readFileSync('src/simulations/medallion/domain/labReference.ts', 'utf8');
    expect(src).not.toMatch(/^\s*import\s/m);
    expect(src).not.toMatch(/from\s+['"]\./);
    for (const name of ['parseAmount', 'parseStrictDate', 'normalizeCity', 'evaluateRule', 'decideGate', 'buildSilver', 'aggregateByCity', 'runPipeline', 'compareByPrecedence']) {
      expect(src, name).not.toContain(name);
    }
  });
});

describe('Laboratorio: invariantes', () => {
  it('conservación por dataset: originales = aceptados + rechazados + duplicados excedentes (+ válidos retenidos), con todos los resultados disponibles', () => {
    let checked = 0;
    for (let seed = 1; seed <= 220; seed++) {
      const e = exec(randomRequest(seed + 3000));
      const c = e.result.conservation;
      if (isNoResult(e)) { expect(c, `#${seed}`).toBeNull(); continue; }
      expect(c, `#${seed}`).not.toBeNull();
      expect(c!.ok, `#${seed}`).toBe(true);
      expect(c!.originals, `#${seed}`).toBe(c!.accepted + c!.rejected + c!.duplicates + c!.held);
      // La misma cuenta con la función del motor sobre la versión de Silver.
      const sv = silverAt(e.state, e.runs[e.runs.length - 1].silverVersion!)!;
      expect(conservation(sv).ok, `#${seed}`).toBe(true);
      expect(e.result.silver.originals.value, `#${seed}`).toBe(c!.originals);
      checked++;
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('la conservación también se cumple entre lotes con escritura append y reentregas sin idempotencia', () => {
    const e = exec({ seed: 11, records: 150, batches: 4, writeMode: 'append', idempotent: false, deliveryDupRate: 0.6, businessDupRate: 0.1 });
    expect(e.result.conservation?.ok).toBe(true);
    expect(e.check.equivalent).toBe(true);
  });

  it('la suma de las filas de ciudad es el total publicado y cada ciudad es una de las del catálogo (más «Sin correspondencia»)', () => {
    for (let seed = 1; seed <= 80; seed++) {
      const e = exec({ ...randomRequest(seed + 6000), dataSource: 'generated' });
      const pub = e.result.published;
      if (!pub || pub.total.value === null) continue;
      expect(pub.byCity.reduce((t, c) => t + c.total, 0), `#${seed}`).toBe(pub.total.value);
      expect(pub.byCity.reduce((t, c) => t + c.transactions, 0), `#${seed}`).toBe(pub.transactions.value);
    }
  });
});

describe('Laboratorio: ningún indicador no disponible se muestra como 0', () => {
  const metrics = (e: LabExecution): Metric[] => [e.result.silver.originals, e.result.silver.accepted, e.result.silver.rejected, e.result.silver.duplicates, e.result.silver.held, e.result.gold.rows, e.result.gold.transactions, e.result.gold.total, e.result.gold.average];

  it('una ejecución bloqueada, fallida o pendiente de revisión devuelve null con motivo en todas sus cifras', () => {
    const cases: Record<string, unknown>[] = [
      { dataSource: 'base-v1', policy: 'block-all' }, { dataSource: 'base-v1', policy: 'require-review' }, { dataSource: 'base-v1', incidents: ['I12'] }, { dataSource: 'base-v1', incidents: ['I10'] },
      { dataSource: 'base-v1', incidents: ['I11'] }, { dataSource: 'base-v1', minRows: 10 },
    ];
    for (const c of cases) {
      const e = exec(c);
      expect(isNoResult(e), JSON.stringify(c)).toBe(true);
      for (const m of metrics(e)) { expect(m.value, JSON.stringify(c)).toBeNull(); expect(m.reason?.length ?? 0, JSON.stringify(c)).toBeGreaterThan(5); }
      expect(e.result.conservation).toBeNull();
    }
  });

  it('en toda la muestra aleatoria, sin resultado nunca hay un cero: hay null con motivo', () => {
    for (let seed = 1; seed <= 250; seed++) {
      const e = exec(randomRequest(seed + 9000));
      if (isNoResult(e)) for (const m of metrics(e)) { expect(m.value, `#${seed}`).toBeNull(); expect(m.reason, `#${seed}`).toBeTruthy(); }
      else for (const m of [e.result.silver.originals, e.result.silver.accepted, e.result.silver.rejected, e.result.silver.duplicates]) expect(m.value, `#${seed}`).not.toBeNull();
      if (e.result.published) {
        const t = e.result.published.total;
        if (t.value === null) expect(t.reason).toBeTruthy();
        else expect(t.value, `#${seed}`).toBeGreaterThan(0);
      }
    }
  });

  it('sin transacciones aceptadas el total es no disponible, no 0 (filas mínimas = 0 y todo rechazado)', () => {
    const e = exec({ seed: 1, records: 5, minRows: 0, invalidRate: 1, nullRate: 0, businessDupRate: 0, referentialErrorRate: 0, deliveryDupRate: 0 });
    // Todos los registros incumplen: el gate bronze→silver bloquea y nada se publica.
    expect(e.result.published).toBeNull();
    expect(e.result.gold.total.value).toBeNull();
    expect(e.check.equivalent).toBe(true);
  });

  it('la tabla y la hipótesis tratan lo no disponible como indeterminado, nunca como 0', () => {
    const e = exec({ dataSource: 'base-v1', policy: 'block-all' });
    const check = labCheckHypothesis({ accepted: 0, total: 0, gate: 'blocked' }, e.result);
    expect(check.accepted.ok).toBeNull();
    expect(check.accepted.observed.value).toBeNull();
    expect(check.total.ok).toBe(false);
    expect(check.total.observed.value).toBeNull();
    expect(check.gate.ok).toBe(true);
    const none = labCheckHypothesis({ accepted: 0, total: null, gate: 'blocked' }, e.result);
    expect(none.total.ok).toBe(true);
    const rows = labTable(labAccept({ dataSource: 'base-v1', policy: 'block-all' }), e);
    const minRows = rows.find((r) => r.key === 'minRows')!;
    expect(minRows.effective).toContain('no disponible');
    expect(minRows.effective).not.toMatch(/\b0 filas/);
  });

  it('una hipótesis acertada o errada se compara con las cifras del motor', () => {
    const e = exec({ dataSource: 'base-v1' });
    const hit = labCheckHypothesis({ accepted: 4, total: 280_000, gate: 'partial' }, e.result);
    expect([hit.accepted.ok, hit.total.ok, hit.gate.ok]).toEqual([true, true, true]);
    const miss = labCheckHypothesis({ accepted: 5, total: 300_000, gate: 'authorized' }, e.result);
    expect([miss.accepted.ok, miss.total.ok, miss.gate.ok]).toEqual([false, false, false]);
  });
});

describe('Laboratorio: presets y comparación de estrategias', () => {
  it('cada preset se ejecuta y coincide con la referencia', () => {
    for (const p of LAB_PRESETS) expect(exec(p.params as Record<string, unknown>).check.differences, p.id).toEqual([]);
  });

  it('el preset base reproduce el escenario base: 280.000, 4 válidas, 3 rechazadas y 1 duplicado', () => {
    const preset = LAB_PRESETS.find((p) => p.id === 'base')!;
    const e = exec(preset.params as Record<string, unknown>);
    expect(e.result.published?.total.value).toBe(280_000);
    expect([e.result.silver.accepted.value, e.result.silver.rejected.value, e.result.silver.duplicates.value]).toEqual([4, 3, 1]);
    expect(e.result.silver.gate).toBe('partial');
    expect(e.data.profile).toMatchObject({ records: 8, nulls: 0, negatives: 1, badDates: 1, unknownCustomers: 1, businessDuplicates: 1 });
  });

  it('reject-affected frente a block-all sobre los mismos datos: publica 280.000 frente a nada', () => {
    const pair = LAB_STRATEGY_PAIRS.find((p) => p.id === 'policy')!;
    const c = labCompareStrategies(accept({ dataSource: 'base-v1' }), pair);
    expect(c.sameData).toBe(true);
    expect(c.a.result.published?.total.value).toBe(280_000);
    expect(c.b.result.published).toBeNull();
    expect(c.b.result.outcome).toBe('blocked');
    expect(c.a.check.equivalent && c.b.check.equivalent).toBe(true);
  });

  it('merge frente a append con reentregas sin idempotencia: append cuenta de más entre lotes', () => {
    const pair = LAB_STRATEGY_PAIRS.find((p) => p.id === 'write')!;
    const c = labCompareStrategies(accept({ seed: 21, records: 120, batches: 3, deliveryDupRate: 0.5, nullRate: 0, invalidRate: 0, businessDupRate: 0, referentialErrorRate: 0, idempotent: false }), pair);
    expect(c.sameData).toBe(true);
    const merge = c.a.result.published!.total.value!;
    const append = c.b.result.published!.total.value!;
    expect(append).toBeGreaterThan(merge);
    expect(c.a.check.equivalent && c.b.check.equivalent).toBe(true);
  });

  it('con ingestión idempotente append y merge coinciden; sin ella, no', () => {
    const idem = labCompareStrategies(accept({ seed: 21, records: 120, batches: 3, deliveryDupRate: 0.5, nullRate: 0, invalidRate: 0, businessDupRate: 0, referentialErrorRate: 0, idempotent: true }), LAB_STRATEGY_PAIRS.find((p) => p.id === 'write')!);
    expect(idem.a.result.published?.total.value).toBe(idem.b.result.published?.total.value);
  });

  it('idempotente frente a no idempotente: la ingestión idempotente evita las filas repetidas en Bronze', () => {
    const c = labCompareStrategies(accept({ seed: 8, records: 60, deliveryDupRate: 0.5 }), LAB_STRATEGY_PAIRS.find((p) => p.id === 'idempotency')!);
    expect(c.a.result.ingest.salesRows).toBeLessThan(c.b.result.ingest.salesRows);
    expect(c.sameData).toBe(true);
  });
});

describe('Laboratorio: plan de ejecuciones', () => {
  it('un lote por ejecución, reprocesamiento y reintento, con los incidentes en la última ejecución planificada', () => {
    const a = accept({ records: 60, batches: 3, reprocess: true, incidents: ['I12'], retry: true });
    const plan = labPlan(a, labGenerate(a));
    expect(plan.map((r) => r.kind)).toEqual(['initial', 'incremental', 'incremental', 'reprocess', 'retry']);
    expect(plan[3].request.failPublish).toBe(true);
    expect(plan.filter((r) => r.request.failPublish)).toHaveLength(1);
    const e = labExecute(a);
    expect(e.runs).toHaveLength(5);
    expect(e.result.runs[3].outcome).toBe('failed');
    expect(e.result.runs[4].outcome).not.toBe('failed');
    expect(e.result.outcome).not.toBe('failed');
  });

  it('I02 deja las entregas de tiendas en error de transporte y la publicación queda rotulada incompleta', () => {
    const e = exec({ seed: 3, records: 40, sources: 2, incidents: ['I02'], nullRate: 0, invalidRate: 0, businessDupRate: 0, referentialErrorRate: 0, deliveryDupRate: 0 });
    expect(e.result.ingest.failed).toBeGreaterThan(0);
    expect(e.result.published?.complete).toBe(false);
    expect(e.check.equivalent).toBe(true);
  });
});

describe('Laboratorio: estado, hipótesis previa y candado', () => {
  const render = (hidden: ReadonlySet<string>, locked: boolean) => renderToStaticMarkup(createElement(LabViewWith, { state: useLab.getState(), view: undefined as never, hidden, locked, reducedMotion: true }));
  const wait = () => new Promise((r) => setTimeout(r, 5));
  beforeEach(() => { useLab.getState().reset(); });

  it('no se ejecuta sin hipótesis registrada y los parámetros se congelan al registrarla', async () => {
    const lab = useLab.getState();
    lab.setParam('records', 20);
    lab.execute(); await wait();
    expect(useLab.getState().execution).toBeNull();
    expect(lab.registerHypothesis({ accepted: -1, total: null, gate: 'blocked' })).toBe(false);
    expect(lab.registerHypothesis({ accepted: 3.5, total: null, gate: 'blocked' })).toBe(false);
    expect(lab.registerHypothesis({ accepted: 3, total: null, gate: 'otra' as never })).toBe(false);
    expect(useLab.getState().hypothesis).toBeNull();
    expect(lab.registerHypothesis({ accepted: 15, total: 1_000_000, gate: 'partial' })).toBe(true);
    const frozen = useLab.getState().hypothesis;
    useLab.getState().setParam('records', 999);
    useLab.getState().applyPreset('dirty');
    expect(useLab.getState().draft.records).toBe(20);
    expect(useLab.getState().registerHypothesis({ accepted: 1, total: null, gate: 'blocked' })).toBe(false);
    expect(useLab.getState().hypothesis).toEqual(frozen);
    expect(Object.isFrozen(frozen)).toBe(true);
    useLab.getState().execute(); await wait();
    const s = useLab.getState();
    expect(s.execution?.accepted.records).toBe(20);
    expect(s.check).not.toBeNull();
    s.execute(); // una segunda ejecución sobre el mismo experimento no hace nada
    useLab.getState().compare('policy');
    expect(useLab.getState().comparison?.sameData).toBe(true);
    useLab.getState().reset();
    expect(useLab.getState().hypothesis).toBeNull();
    expect(useLab.getState().execution).toBeNull();
  });

  it('el preset base ejecutado desde la vista da 280.000, y sin ejecutar no se muestra ningún resultado', async () => {
    expect(render(new Set(), false)).not.toContain('lab-table');
    useLab.getState().applyPreset('base');
    useLab.getState().registerHypothesis({ accepted: 4, total: 280_000, gate: 'partial' });
    useLab.getState().execute(); await wait();
    const open = render(new Set(), false);
    expect(open).toContain('280.000');
    expect(open).toContain('lab-table');
    expect(open).toContain('Solicitado');
  });

  it('bajo el candado el laboratorio no revela resultados, decisiones, reglas ni el veredicto', async () => {
    const hidden = concealedKeys(16, true);
    for (const k of ['lab:result', 'lab:gate', 'lab:comparison', 'lab:strategies']) expect(hidden.has(k), k).toBe(true);
    for (const k of ['lab:params', 'lab:data']) expect(hidden.has(k), k).toBe(false);
    const words = [...new Set(runScenario('v1').run.operations.map((o) => o.result))];
    for (const preset of ['base', 'base-strict']) {
      useLab.getState().reset();
      useLab.getState().applyPreset(preset);
      useLab.getState().registerHypothesis({ accepted: 5, total: 123_456, gate: 'authorized' });
      useLab.getState().execute(); await wait();
      useLab.getState().compare('policy');
      const locked = render(hidden, true);
      const open = render(new Set(), false);
      expect(open).toContain('lab-comparison');
      expect(locked).not.toContain('280.000');
      expect(locked).not.toMatch(/data-testid="lab-(layers|gates|comparison|strategy-table|reference|strategies|silver-accepted|published-total|gold-total)"/);
      expect(locked).not.toMatch(/data-(v|outcome|decision|state|status)=/);
      expect(locked).not.toMatch(/R-[A-Z]+(-[A-Z]+)+/);
      for (const w of words) expect(new RegExp(`(?<![\\p{L}\\p{N}_-])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_-])`, 'u').test(locked), `${preset}: «${w}»`).toBe(false);
      // Lo que no revela una conclusión sigue visible: parámetros y datos entregados.
      expect(locked).toContain('lab-params');
      expect(locked).toContain('lab-profile');
      // Las dos presets (publica y no publica) dejan exactamente el mismo marcado bajo el candado salvo la hipótesis y lo medido.
    }
  });

  it('el marcado bloqueado de un experimento que publica y de otro que bloquea no se distingue por el resultado', async () => {
    const hidden = concealedKeys(16, true);
    const markup = async (policy: string) => {
      useLab.getState().reset();
      useLab.getState().setParam('dataSource', 'base-v1'); useLab.getState().setParam('policy', policy);
      useLab.getState().registerHypothesis({ accepted: 4, total: 280_000, gate: 'partial' });
      useLab.getState().execute(); await wait();
      return render(hidden, true);
    };
    const strip = (m: string) => m.replace(/(<td>|<option[^>]*>)[^<]*(<\/td>|<\/option>)/g, '$1$2').replace(/ (selected|value|checked)(="[^"]*")?/g, '');
    const a = strip(await markup('reject-affected')); const b = strip(await markup('block-all'));
    expect(a).toBe(b);
  });

  it('el capítulo 16 está disponible, declara la vista del laboratorio, sus claves y al menos dos preguntas situacionales', () => {
    expect(ch16.chapter.status).toBe('available');
    expect(ch16.chapter.stage).toBe('lab');
    expect(stageViewById('lab')).toBeDefined();
    const qs = ch16.questions;
    expect(qs.length).toBeGreaterThanOrEqual(2);
    for (const x of qs) {
      expect(x.chapter).toBe(16);
      expect(x.evidence.length).toBeGreaterThan(0);
      expect(x.reveals.length).toBeGreaterThan(0);
      for (const k of [...x.evidence, ...x.reveals]) expect(k in ELEMENT_KEYS, k).toBe(true);
    }
    expect(questionsOf(16)).toHaveLength(qs.length);
  });
});

describe('Laboratorio: un cálculo diferido que lanza no deja la interfaz ocupada', () => {
  it('execute restablece running y deja un mensaje de error', async () => {
    useLab.getState().reset();
    useLab.getState().registerHypothesis({ accepted: 0, total: null, gate: 'blocked' } as never);
    const spy = vi.spyOn(labDomain, 'labExecute').mockImplementation(() => { throw new Error('fallo forzado'); });
    try {
      useLab.getState().execute();
      expect(useLab.getState().running).toBe(true);
      await new Promise((r) => setTimeout(r, 30));
      expect(useLab.getState().running).toBe(false);
      expect(useLab.getState().execution).toBeNull();
      expect(useLab.getState().error).toContain('fallo forzado');
    } finally { spy.mockRestore(); useLab.getState().reset(); }
  });
});
