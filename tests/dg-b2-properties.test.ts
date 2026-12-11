/**
 * B2 · Propiedades: I14 (ningún grupo entregado con menos de k titulares), I3 (ningún valor protegido sale), I8 (barrido
 * de fugas con LEAK_PATTERNS), I15 (seudónimo sin clave reversible; con clave, no) e I19 (metamórfica).
 */
import { describe, expect, it } from 'vitest';
import { enforce } from '../src/simulations/data-governance/domain/enforce';
import { ASSETS, CLIENTES_ROWS, LEAK_PATTERNS, MATRIX, POLICY_V1, VENTAS_ROWS, type Obligation, type Request, type Row } from '../src/simulations/data-governance/domain';
import { PSEUDONYM_KEY } from '../src/simulations/data-governance/domain/data/scenario';
import { fingerprintOf } from '../src/simulations/data-governance/domain/util/hash';
import { deepFreeze } from '../src/simulations/data-governance/domain/util/freeze';
import { ctxOf, DEPS, decisionFor, keyedPseudonym, leaksIn, obligationsOf, reqOf, run, surfaceText, tablesWith, twinClientes, withShape } from './dg-b2-support';

/** Generador pseudoaleatorio determinista (mulberry32) para las propiedades. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function synthetic(seed: number): { clientes: Row[]; ventas: Row[] } {
  const next = rng(seed);
  const cities = ['Bogotá', 'Medellín', 'Cali', 'Pereira', 'Cúcuta'];
  const n = 8 + Math.floor(next() * 40);
  const clientes: Row[] = [];
  const ventas: Row[] = [];
  for (let i = 1; i <= n; i++) {
    const id = `C${String(i).padStart(3, '0')}`;
    clientes.push({ cliente: id, nombre: `Cliente ${i}`, documento: `900200${String(i).padStart(3, '0')}`, correo: `${id.toLowerCase()}@x.test`, ciudad: cities[Math.floor(next() * cities.length)], rango_edad: '25-34', segmento: 'pyme', consentimiento_marketing: next() < 0.5 });
    for (let j = Math.floor(next() * 4); j > 0; j--) ventas.push({ txn: `T${ventas.length}`, cliente: id, fecha: '2026-11-01', importe: 1000 * (1 + Math.floor(next() * 90)), canal: 'web' });
  }
  return { clientes, ventas };
}

describe('B2 · I14: ningún grupo entregado tiene menos de k titulares distintos', () => {
  it('en 60 conjuntos sintéticos y k de 1 a 7, contando titulares con ventas por ciudad desde las tablas base', () => {
    const cityOf = (rows: readonly Row[]): Map<string, string> => new Map(rows.map((r) => [String(r.cliente), String(r.ciudad)]));
    let delivered = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const { clientes, ventas } = synthetic(seed);
      const tables = tablesWith(ASSETS.silverVentas, ventas).map((t) => (t.asset === ASSETS.silverClientes ? { asset: t.asset, rows: clientes } : t));
      const city = cityOf(clientes);
      for (let k = 1; k <= 7; k++) {
        const out = run('M17b', [{ kind: 'suppress-small-groups', k }], { tables });
        for (const g of out.result?.rows ?? []) {
          const holders = new Set(ventas.filter((v) => city.get(String(v.cliente)) === g.ciudad).map((v) => String(v.cliente)));
          expect(holders.size, `semilla ${seed}, k=${k}`).toBeGreaterThanOrEqual(k);
          expect(g.n_clientes).toBe(holders.size);
          delivered++;
        }
        expect(out.result?.rows.length).toBeLessThanOrEqual(5);
      }
    }
    expect(delivered).toBeGreaterThan(100);
  });

  it('la población entregada nunca contiene a un titular de un grupo suprimido', () => {
    const out = run('M17b', [{ kind: 'suppress-small-groups', k: 3 }]);
    expect(out.result?.population).not.toContain('C07'); // único titular de Cali
    expect(out.result?.suppressedGroups).toBe(1);
  });
});

describe('B2 · I3 e I8: ningún valor protegido ni literal sale por resultado, traza o razones', () => {
  const originals = (col: string): string[] => CLIENTES_ROWS.map((r) => String(r[col]));

  it('M05: ni documentos, ni correos originales, en ninguna superficie', () => {
    const text = surfaceText(run('M05', obligationsOf('P-AUD')));
    for (const v of [...originals('documento'), ...originals('correo')]) expect(text).not.toContain(v);
  });

  it('M09 (máscara total) y M24 (proyección + seudónimo): nombres, documentos, correos y clientes originales no salen', () => {
    const m09 = surfaceText(run('M09', obligationsOf('P-ENG-TEMP')));
    for (const v of [...originals('nombre'), ...originals('documento'), ...originals('correo')]) expect(m09).not.toContain(v);
    const m24 = run('M24', obligationsOf('P-SCI'));
    const rowsText = JSON.stringify(m24.result?.rows) + JSON.stringify(m24.result?.columns) + m24.trace.join('\n');
    for (const v of [...originals('nombre'), ...originals('documento'), ...originals('correo'), ...originals('cliente')]) expect(rowsText).not.toContain(v);
  });

  it('el literal de un filtro nunca sale: ni en una denegación ni en una consulta entregada', () => {
    const denied = run('M16', [], { outcome: 'DENY', reasons: [{ code: 'indirect-use', usage: 'filter', column: 'documento' }] });
    expect(surfaceText(denied)).not.toContain('900100006');
    const served = run('M19c-A-v1', obligationsOf('P-ANA-AGG-SILVER'));
    expect(served.result).not.toBeNull();
    expect(served.trace.join('\n')).toContain('literal:str');
    expect(served.trace.some((l) => l.includes('Bogotá'))).toBe(false);
  });

  it('barrido de fugas (A.7): resultado, traza y mensajes de todos los casos con datos protegidos', () => {
    const cases: [string, readonly Obligation[], Parameters<typeof run>[2]?][] = [
      ['M05', obligationsOf('P-AUD')],
      ['M09', obligationsOf('P-ENG-TEMP')],
      ['M24', obligationsOf('P-SCI')],
      ['M25', obligationsOf('P-AUD')],
      ['M26-con-rol', obligationsOf('P-CUS')],
      ['M22', obligationsOf('P-CAT-REST')],
      ['M22b', obligationsOf('P-CAT-REST')],
      ['M23', []],
      ['M01', obligationsOf('P-ANA-AGG')],
      ['M17b', obligationsOf('P-ANA-AGG-SILVER')],
      ['M19-A-v1', obligationsOf('P-ANA-AGG-SILVER')],
      ['M19c-B-v1', obligationsOf('P-ANA-AGG-SILVER')],
      ['M20', [...obligationsOf('P-ANA-AGG'), ...obligationsOf('P-EXPORT-AGG')]],
      ['M13a', [{ kind: 'project-only', columns: ['cliente', 'ciudad', 'segmento'] }, { kind: 'pseudonymize', column: 'cliente', mode: 'con-clave' }]],
      ['M16', [], { outcome: 'DENY', reasons: [{ code: 'indirect-use', usage: 'filter', column: 'documento' }] }],
      ['M17a', [], { outcome: 'DENY', reasons: [{ code: 'indirect-use', usage: 'join', column: 'documento' }] }],
      ['M03', [], { outcome: 'DENY', reasons: [{ code: 'rule-deny', ruleId: 'D-FINALIDAD', column: 'correo' }, { code: 'default-deny' }] }],
      ['M18', [], { outcome: 'DENY', reasons: [{ code: 'indirect-use', usage: 'sort', column: 'correo' }] }],
      ['M06', obligationsOf('P-AUD')],
    ];
    for (const [id, obligations, opts] of cases) expect(leaksIn(run(id, obligations, opts)), id).toEqual([]);
  });

  it('el barrido detecta una fuga real (control negativo): M05 sin obligaciones entrega originales', () => {
    const unprotected = run('M05', []);
    expect(leaksIn(unprotected).length).toBeGreaterThan(0);
    expect(LEAK_PATTERNS.some((p) => p.test(JSON.stringify(unprotected.result)))).toBe(true);
  });

  it('toda decisión de la matriz con solicitud de consulta o catálogo deja la traza libre de patrones aunque la decisión sea DENY', () => {
    for (const c of MATRIX) {
      for (const e of c.events) {
        if (e.kind !== 'request') continue;
        const out = run(e.request.id, [], { req: e.request, outcome: 'DENY', reasons: [{ code: 'default-deny' }] });
        expect(out.trace.join('\n'), `${c.id}/${e.request.id}`).not.toMatch(/9001000|\b900100\d{3}\b|c0\d@correo|Cliente 0\d/);
      }
    }
  });
});

describe('B2 · I19 (metamórfica): dos conjuntos de originales con la misma representación protegida dan la misma salida', () => {
  const ref = (c: string) => ({ asset: ASSETS.silverClientes, column: c });
  const sortBy = (column: string): Request => withShape('M25', { projection: ['cliente', 'documento', 'correo'].map(ref), sort: [ref(column)] });

  it('ordenar por documento o por correo: salida idéntica con originales distintos y en orden inverso', () => {
    for (const col of ['documento', 'correo']) {
      const a = run('M25', obligationsOf('P-AUD'), { req: sortBy(col) });
      const b = run('M25', obligationsOf('P-AUD'), { req: sortBy(col), tables: tablesWith(ASSETS.silverClientes, twinClientes()) });
      expect(JSON.stringify(a.result)).toBe(JSON.stringify(b.result));
      expect(a.result?.rows.map((r) => r.cliente)).toEqual(['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08']);
    }
  });

  it('filtrar evalúa el valor protegido: el original no coincide y la forma protegida sí', () => {
    const filter = (value: string): Request => withShape('M25', { sort: undefined, predicates: [{ col: ref('documento'), op: 'eq', value }] });
    expect(run('M25', obligationsOf('P-AUD'), { req: filter('900100006') }).result?.rows).toEqual([]);
    expect(run('M25', obligationsOf('P-AUD'), { req: filter('*****0006') }).result?.rows.map((r) => r.cliente)).toEqual(['C06']);
  });

  it('unir y agrupar sobre el valor protegido: una columna con máscara total colapsa todo en un grupo', () => {
    const out = run('M17b', [{ kind: 'mask', column: 'ciudad', method: 'total' }, { kind: 'suppress-small-groups', k: 3 }]);
    expect(out.result?.rows).toEqual([{ ciudad: '████', n_clientes: 8, n_ventas: 12, total: 2_610_000 }]);
  });
});

describe('B2 · I15: seudónimos', () => {
  const ref = (c: string) => ({ asset: ASSETS.silverClientes, column: c });
  const ids = CLIENTES_ROWS.map((r) => String(r.cliente));
  const pseudonyms = (mode: 'con-clave' | 'sin-clave'): string[] => {
    const out = run('M24', [{ kind: 'pseudonymize', column: 'cliente', mode }], { req: withShape('M24', { source: [ASSETS.silverClientes], projection: [ref('cliente')], predicates: [] }, true) });
    return (out.result?.rows ?? []).map((r) => String(r.cliente));
  };

  it('sin clave: un diccionario de C01…C08 lo revierte', () => {
    const dictionary = new Map(ids.map((id) => [fingerprintOf(id), id]));
    expect(pseudonyms('sin-clave').map((p) => dictionary.get(p))).toEqual(ids);
  });

  it('con clave: el mismo diccionario no lo revierte, ni con una clave o finalidad equivocadas', () => {
    const delivered = pseudonyms('con-clave');
    const plain = new Set(ids.map((id) => fingerprintOf(id)));
    expect(delivered.some((p) => plain.has(p))).toBe(false);
    const wrongKey = new Set(ids.map((id) => fingerprintOf(`otra-clave|modelado-analitico|${id}`)));
    const wrongPurpose = new Set(ids.map((id) => keyedPseudonym('analisis-comercial', id)));
    expect(delivered.some((p) => wrongKey.has(p) || wrongPurpose.has(p))).toBe(false);
    // Solo quien posee la clave y la finalidad lo reproduce.
    expect(delivered).toEqual(ids.map((id) => fingerprintOf(`${PSEUDONYM_KEY}|modelado-analitico|${id}`)));
  });

  it('el seudónimo con clave no se presenta como anonimización: es determinista y 1 a 1', () => {
    const delivered = pseudonyms('con-clave');
    expect(new Set(delivered).size).toBe(ids.length);
    expect(pseudonyms('con-clave')).toEqual(delivered);
  });
});

describe('B2 · determinismo y pureza', () => {
  it('dos ejecuciones dan exactamente el mismo resultado y la misma traza', () => {
    const a = run('M01', obligationsOf('P-ANA-AGG'));
    const b = run('M01', obligationsOf('P-ANA-AGG'));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('no muta las entradas: con decisión, solicitud, tablas y contexto congelados no lanza y no los cambia', () => {
    const req = reqOf('M05');
    const d = decisionFor(req, obligationsOf('P-AUD'));
    const tables = tablesWith(ASSETS.ventas, VENTAS_ROWS);
    const ctx = ctxOf({ quarantined: ['C05'] });
    const before = JSON.stringify([d, req, tables, ctx]);
    const frozen = <T,>(v: T): T => deepFreeze(JSON.parse(JSON.stringify(v)) as T);
    expect(() => enforce(frozen(d), frozen(req), frozen(tables), frozen(ctx), DEPS)).not.toThrow();
    enforce(d, req, tables, ctx, DEPS);
    expect(JSON.stringify([d, req, tables, ctx])).toBe(before);
    expect(POLICY_V1.version).toBe('v1');
  });
});
