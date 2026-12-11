/**
 * B2 · Unitarias del PEP y de las consultas: operaciones relacionales, enmascaramiento, seudónimos, generalización,
 * supresión, escala de fuerza, plan de obligaciones, diferenciación y degradaciones a DENY.
 */
import { describe, expect, it } from 'vitest';
import { answeredPopulation, isBlockedByDifferencing } from '../src/simulations/data-governance/domain/query';
import { aggregateRel, colKey, compareScalars, filterRel, joinRel, sortRel, type Rel, type RelRow } from '../src/simulations/data-governance/domain/query/relation';
import { MASK_TOTAL, maskValue } from '../src/simulations/data-governance/domain/enforce/mask';
import { generalizeValue } from '../src/simulations/data-governance/domain/enforce/generalize';
import { pseudonymize } from '../src/simulations/data-governance/domain/enforce/pseudonym';
import { suppressSmallGroups } from '../src/simulations/data-governance/domain/enforce/suppress';
import { resolvePlan } from '../src/simulations/data-governance/domain/enforce/obligations';
import { STAGES, STRENGTH, stageIndex } from '../src/simulations/data-governance/domain/enforce/strength';
import { createRedactor, literalClass, REDACTED } from '../src/simulations/data-governance/domain/enforce/redact';
import { ASSETS } from '../src/simulations/data-governance/domain';
import { isDeepFrozen } from '../src/simulations/data-governance/domain/util/freeze';
import type { Obligation } from '../src/simulations/data-governance/domain';
import { obligationsOf, reqOf, run, withShape } from './dg-b2-support';

const row = (cells: Record<string, string | number | boolean | null>, holders: string[] = []): RelRow => ({ cells, holders });
const rel = (keys: string[], rows: RelRow[]): Rel => ({ keys, rows });

describe('B2 · relation.ts', () => {
  const people = rel(['p/id', 'p/city'], [row({ 'p/id': 'a', 'p/city': 'X' }, ['a']), row({ 'p/id': 'b', 'p/city': 'Y' }, ['b']), row({ 'p/id': 'c', 'p/city': 'X' }, ['c'])]);

  it('filter: eq, neq e in', () => {
    expect(filterRel(people, 'p/city', 'eq', 'X').rows.map((r) => r.cells['p/id'])).toEqual(['a', 'c']);
    expect(filterRel(people, 'p/city', 'neq', 'X').rows.map((r) => r.cells['p/id'])).toEqual(['b']);
    expect(filterRel(people, 'p/city', 'in', ['Y', 'Z']).rows.map((r) => r.cells['p/id'])).toEqual(['b']);
    expect(filterRel(people, 'p/city', 'eq', 'nada').rows).toEqual([]);
  });

  it('join por hash: orden de la tabla izquierda, varias coincidencias y nulos sin pareja', () => {
    const sales = rel(['s/id', 's/amt'], [row({ 's/id': 'c', 's/amt': 3 }, ['c']), row({ 's/id': 'a', 's/amt': 1 }, ['a']), row({ 's/id': 'a', 's/amt': 2 }, ['a']), row({ 's/id': null, 's/amt': 9 })]);
    const joined = joinRel(people, sales, 'p/id', 's/id');
    expect(joined.rows.map((r) => [r.cells['p/id'], r.cells['s/amt']])).toEqual([['a', 1], ['a', 2], ['c', 3]]);
    expect(joined.keys).toEqual(['p/id', 'p/city', 's/id', 's/amt']);
    expect(joined.rows[0].holders).toEqual(['a']);
  });

  it('sort: estable (los empates conservan el origen) y por varias claves', () => {
    const r = rel(['k', 'n'], [row({ k: 'x', n: 2 }), row({ k: 'x', n: 1 }), row({ k: 'a', n: 5 }), row({ k: 'x', n: 0 })]);
    expect(sortRel(r, ['k']).rows.map((x) => x.cells.n)).toEqual([5, 2, 1, 0]);
    expect(sortRel(r, ['k', 'n']).rows.map((x) => x.cells.n)).toEqual([5, 0, 1, 2]);
    expect(compareScalars(null, 'a')).toBeLessThan(0);
    expect(compareScalars(2, 10)).toBeLessThan(0);
  });

  it('aggregate: grupos por primera aparición, count, count-distinct, sum y titulares', () => {
    const r = rel(['c', 'p', 'v'], [row({ c: 'X', p: 'a', v: 10 }, ['a']), row({ c: 'Y', p: 'b', v: 5 }, ['b']), row({ c: 'X', p: 'a', v: 20 }, ['a']), row({ c: 'X', p: 'c', v: 1 }, ['c'])]);
    const agg = aggregateRel(r, ['c'], [{ fn: 'count', as: 'n' }, { fn: 'count-distinct', key: 'p', as: 'd' }, { fn: 'sum', key: 'v', as: 's' }]);
    expect(agg.ok && agg.groups.map((g) => g.cells)).toEqual([{ c: 'X', n: 3, d: 2, s: 31 }, { c: 'Y', n: 1, d: 1, s: 5 }]);
    expect(agg.ok && agg.groups.map((g) => g.holders)).toEqual([['a', 'c'], ['b']]);
  });

  it('aggregate sin groupBy forma un único grupo, también con cero filas; sum no numérico falla', () => {
    const empty = aggregateRel(rel(['v'], []), [], [{ fn: 'count', as: 'n' }, { fn: 'sum', key: 'v', as: 's' }]);
    expect(empty.ok && empty.groups).toEqual([{ cells: { n: 0, s: 0 }, holders: [] }]);
    const text = aggregateRel(rel(['v'], [row({ v: 'x' })]), [], [{ fn: 'sum', key: 'v', as: 's' }]);
    expect(text.ok).toBe(false);
  });

  it('colKey cualifica por activo', () => expect(colKey({ asset: 'a.b', column: 'c' })).toBe('a.b/c'));
});

describe('B2 · transformaciones', () => {
  it('mask: formatos exactos de M05 y máscara total fija', () => {
    expect(maskValue('ultimos-4', '900100001')).toBe('*****0001');
    expect(maskValue('dominio', 'c01@correo.test')).toBe('***@correo.test');
    expect(maskValue('total', 'lo que sea')).toBe('████');
    expect(MASK_TOTAL).toBe('████');
  });

  it('mask: un valor demasiado corto o sin dominio no se enseña (máscara total)', () => {
    expect(maskValue('ultimos-4', '1234')).toBe(MASK_TOTAL);
    expect(maskValue('dominio', 'sin-arroba')).toBe(MASK_TOTAL);
  });

  it('seudónimo con clave depende de la finalidad; sin clave es la huella del valor', () => {
    const a = pseudonymize('con-clave', 'C01', 'analisis-comercial');
    expect(a).not.toBe(pseudonymize('con-clave', 'C01', 'modelado-analitico'));
    expect(a).toBe(pseudonymize('con-clave', 'C01', 'analisis-comercial'));
    expect(pseudonymize('sin-clave', 'C01', 'analisis-comercial')).toBe(pseudonymize('sin-clave', 'C01', 'modelado-analitico'));
    expect(pseudonymize('sin-clave', 'C01', null)).not.toBe(a);
  });

  it('generalize: ciudad → región y edad → rango más ancho', () => {
    expect(generalizeValue('ciudad', 1, 'Bogotá')).toBe('Región Andina');
    expect(generalizeValue('ciudad', 1, 'Medellín')).toBe('Región Andina');
    expect(generalizeValue('ciudad', 1, 'Cali')).toBe('Región Pacífica');
    expect(generalizeValue('ciudad', 1, 'Otra')).toBe('Otra región');
    expect(generalizeValue('ciudad', 2, 'Cali')).toBe('Colombia');
    expect(generalizeValue('rango_edad', 1, '25-34')).toBe('20-39');
    expect(generalizeValue('rango_edad', 1, '45-54')).toBe('40-59');
    expect(generalizeValue('rango_edad', 1, 'ilegible')).toBe('Todas las edades');
  });

  it('suppress: cuenta titulares distintos, no filas', () => {
    const groups = [{ id: 'cali', holders: ['C07', 'C07', 'C07'] }, { id: 'med', holders: ['C02', 'C05', 'C08'] }];
    const { kept, suppressed } = suppressSmallGroups(groups, 3);
    expect(kept.map((g) => g.id)).toEqual(['med']);
    expect(suppressed).toBe(1);
  });
});

describe('B2 · escala de fuerza y plan', () => {
  it('la escala es eliminada > mask(total) > con clave > sin clave > parcial > generalize > en claro', () => {
    const order = ['dropped', 'mask-total', 'pseudonym-keyed', 'pseudonym-open', 'mask-partial', 'generalize', 'clear'] as const;
    for (let i = 0; i + 1 < order.length; i++) expect(STRENGTH[order[i]]).toBeGreaterThan(STRENGTH[order[i + 1]]);
  });

  it('el orden de etapas es el de §5.3', () => {
    expect(STAGES).toEqual(['row-filter', 'project-only', 'generalize', 'mask-pseudonymize', 'aggregate', 'suppress-small-groups', 'watermark']);
    expect(stageIndex('row-filter')).toBeLessThan(stageIndex('project-only'));
    expect(stageIndex('generalize')).toBeLessThan(stageIndex('mask'));
    expect(stageIndex('mask')).toBe(stageIndex('pseudonymize'));
    expect(stageIndex('suppress-small-groups')).toBeLessThan(stageIndex('watermark'));
  });

  it('por columna gana la más fuerte, entre varios k el mayor y las proyecciones se intersectan', () => {
    const plan = resolvePlan([
      { kind: 'mask', column: 'documento', method: 'ultimos-4' },
      { kind: 'pseudonymize', column: 'documento', mode: 'sin-clave' },
      { kind: 'mask', column: 'documento', method: 'total' },
      { kind: 'suppress-small-groups', k: 3 },
      { kind: 'suppress-small-groups', k: 5 },
      { kind: 'project-only', columns: ['a', 'b', 'c'] },
      { kind: 'project-only', columns: ['b', 'c', 'd'] },
    ]);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.columns.get('documento')?.map((c) => c.strength)).toEqual(['mask-total', 'pseudonym-open', 'mask-partial']);
    expect(plan.plan.k).toBe(5);
    expect([...(plan.plan.projection ?? [])].sort()).toEqual(['b', 'c']);
  });

  it('obligación desconocida o con parámetros inválidos: incumplible', () => {
    for (const bad of [{ kind: 'bogus' }, { kind: 'suppress-small-groups', k: 0 }, { kind: 'mask', column: 'x', method: 'raro' }, { kind: 'generalize', column: 'ciudad', level: 0 }]) {
      const r = resolvePlan([bad as unknown as Obligation]);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('obligation-unfulfillable');
    }
  });
});

describe('B2 · redact.ts', () => {
  it('clase de literal', () => {
    expect([literalClass('x'), literalClass(3), literalClass(true), literalClass(null), literalClass(['a'])]).toEqual(['literal:str', 'literal:num', 'literal:bool', 'literal:null', 'literal:list']);
  });

  it('barre valores protegidos, correos y secuencias largas de dígitos', () => {
    const R = createRedactor();
    R.protect(['Secreto Largo', true, 'ab']);
    const out = R.line('valor Secreto Largo, c01@correo.test y 900100001 pero ab y true quedan');
    expect(out).not.toMatch(/Secreto|correo|9001/);
    expect(out).toContain(REDACTED);
    expect(out).toContain('ab y true');
  });

  it('el literal sale como clase; con el mutante sale el valor', () => {
    expect(createRedactor().literal('900100006')).toBe('literal:str');
    expect(createRedactor({ leak: true }).literal('900100006')).toBe('900100006');
  });
});

describe('B2 · diferenciación', () => {
  const base = { subject: 'U-ANA', purpose: 'analisis-comercial' as const, t: 26, seq: 1, k: 5, windowTicks: 30, maxHistory: 64 };
  const ids = (n: number): string[] => Array.from({ length: n }, (_, i) => `C0${i + 1}`);
  const prev = (population: string[], over: Partial<{ t: number; seq: number; subject: string; purpose: 'analisis-comercial' | 'marketing-directo'; requestId: string }> = {}) => ({ requestId: 'h', subject: 'U-ANA', purpose: 'analisis-comercial' as const, t: 26, seq: 0, population, ...over });

  it('bloquea P′ ⊂ Q con 1 ≤ |P′ △ Q| ≤ k − 1, en ambos sentidos', () => {
    expect(isBlockedByDifferencing({ ...base, population: ids(7), history: [prev(ids(8))] })).toBe(true);
    expect(isBlockedByDifferencing({ ...base, population: ids(8), history: [prev(ids(7))] })).toBe(true);
  });

  it('no bloquea con diferencia ≥ k, igual población, población no anidada o vacía', () => {
    expect(isBlockedByDifferencing({ ...base, k: 3, population: ids(4), history: [prev(ids(8))] })).toBe(false);
    expect(isBlockedByDifferencing({ ...base, population: ids(8), history: [prev(ids(8))] })).toBe(false);
    expect(isBlockedByDifferencing({ ...base, population: ['C01', 'C09'], history: [prev(['C01', 'C02'])] })).toBe(false);
    expect(isBlockedByDifferencing({ ...base, population: [], history: [prev(ids(3))] })).toBe(false);
  });

  it('solo cuenta el mismo sujeto y finalidad, dentro de la ventana y con otro requestId (A.18: el mismo (t, seq) también cuenta)', () => {
    const p = ids(7);
    expect(isBlockedByDifferencing({ ...base, population: p, history: [prev(ids(8), { subject: 'U-MKT' })] })).toBe(false);
    expect(isBlockedByDifferencing({ ...base, population: p, history: [prev(ids(8), { purpose: 'marketing-directo' })] })).toBe(false);
    expect(isBlockedByDifferencing({ ...base, population: p, history: [prev(ids(8), { t: 26 - 30 })] })).toBe(false);
    expect(isBlockedByDifferencing({ ...base, population: p, history: [prev(ids(8), { t: 26 - 29 })] })).toBe(true);
    // R1-6: toda respuesta ya procesada con otro requestId cuenta, aunque comparta (t, seq) o lo supere.
    expect(isBlockedByDifferencing({ ...base, population: p, history: [prev(ids(8), { seq: 2 })] })).toBe(true);
    expect(isBlockedByDifferencing({ ...base, population: p, history: [prev(ids(8), { seq: 1 })] })).toBe(true);
    expect(isBlockedByDifferencing({ ...base, requestId: 'mismo', population: p, history: [prev(ids(8), { seq: 1, requestId: 'mismo' })] })).toBe(false);
  });

  it('maxHistory recorre las respuestas más recientes', () => {
    const history = [prev(ids(8), { t: 20 }), prev(['X1', 'X2', 'X3'], { t: 25 })];
    expect(isBlockedByDifferencing({ ...base, population: ids(7), history, maxHistory: 2 })).toBe(true);
    expect(isBlockedByDifferencing({ ...base, population: ids(7), history, maxHistory: 1 })).toBe(false);
  });

  it('answeredPopulation solo existe si se entregó algo', () => {
    const req = reqOf('M19-A-v1');
    expect(answeredPopulation(req, null)).toBeNull();
    const out = run('M19-A-v1', obligationsOf('P-ANA-AGG-SILVER'));
    expect(answeredPopulation(req, out.result)).toMatchObject({ requestId: 'M19-A-v1', subject: 'U-ANA', purpose: 'analisis-comercial', t: 1, seq: 0 });
    expect(answeredPopulation(req, out.result)?.population).toHaveLength(8);
    const none = run('M19c-A-v2', obligationsOf('P-ANA-AGG-SILVER'), { policy: undefined });
    expect(none.result).not.toBeNull();
  });
});

describe('B2 · degradaciones y casos límite del PEP', () => {
  it('DENY: sin resultado y con traza redactada', () => {
    const out = run('M16', [], { outcome: 'DENY', reasons: [{ code: 'indirect-use', usage: 'filter', column: 'documento' }] });
    expect(out.result).toBeNull();
    expect(out.decision.outcome).toBe('DENY');
    expect(out.trace.join('\n')).toContain('literal:str');
    expect(out.trace.join('\n')).toContain('indirect-use(filter, documento)');
  });

  it('suppress sobre una lectura por filas: DENY obligation-unfulfillable en la fase enforce', () => {
    const out = run('M04', [{ kind: 'suppress-small-groups', k: 3 }]);
    expect(out.decision).toMatchObject({ outcome: 'DENY', phase: 'enforce' });
    expect(out.decision.reasons[0].code).toBe('obligation-unfulfillable');
    expect(out.result).toBeNull();
  });

  it('método incompatible con el tipo de la columna: DENY', () => {
    const out = run('M05', [{ kind: 'mask', column: 'ciudad', method: 'ultimos-4' }, { kind: 'mask', column: 'cliente', method: 'dominio' }]);
    expect(out.decision.outcome).toBe('PERMIT+O'); // string admite ambos
    const bool = run('M26-sin-rol', [{ kind: 'mask', column: 'segmento', method: 'ultimos-4' }, { kind: 'generalize', column: 'segmento', level: 1 }]);
    expect(bool.decision.outcome).toBe('DENY');
    expect(bool.decision.reasons[0]).toMatchObject({ code: 'obligation-unfulfillable', column: 'segmento' });
  });

  it('una columna explícita fuera de la proyección: DENY (no hay concesión parcial)', () => {
    const out = run('M05', [{ kind: 'project-only', columns: ['cliente', 'ciudad'] }]);
    expect(out.decision).toMatchObject({ outcome: 'DENY', phase: 'enforce' });
    expect(out.decision.reasons[0].code).toBe('obligation-unfulfillable');
  });

  it('obligación desconocida: DENY', () => {
    const out = run('M05', [{ kind: 'bogus' } as unknown as Obligation]);
    expect(out.decision.outcome).toBe('DENY');
  });

  it('no-export sobre una exportación que llega al PEP: DENY obligation-incompatible', () => {
    const out = run('M06', obligationsOf('P-AUD'));
    expect(out.decision).toMatchObject({ outcome: 'DENY', phase: 'enforce' });
    expect(out.decision.reasons[0].code).toBe('obligation-incompatible');
  });

  it('usar una columna que project-only eliminó es incumplible', () => {
    const req = withShape('M26-sin-rol', { sort: [{ asset: ASSETS.silverClientes, column: 'correo' }] });
    const out = run('x', [{ kind: 'project-only', columns: ['cliente', 'ciudad', 'segmento'] }], { req });
    expect(out.decision.outcome).toBe('DENY');
    expect(out.decision.reasons[0]).toMatchObject({ code: 'obligation-unfulfillable', column: 'correo' });
  });

  it('row-filter sobre una columna que ningún origen tiene: incumplible', () => {
    const out = run('M01', [{ kind: 'row-filter', column: 'consentimiento_marketing', equals: true }]);
    expect(out.decision.outcome).toBe('DENY');
  });

  it('suppress en un agregado sobre un activo sin linaje falla cerrado (todo suprimido)', () => {
    const req = withShape('M01', { source: [ASSETS.goldSegmentos], projection: 'all', predicates: [] }, true);
    const out = run('x', [{ kind: 'suppress-small-groups', k: 3 }], { req });
    expect(out.result?.rows).toEqual([]);
    expect(out.result?.suppressedGroups).toBe(8);
  });

  it('publish, delete y grant-approve no entregan filas', () => {
    for (const id of ['M12', 'M14', 'M08']) {
      const out = run(id, []);
      expect(out.result).toMatchObject({ rows: [], columns: [], population: [] });
    }
  });

  it('el resultado y la traza quedan congelados y la decisión de entrada no se toca', () => {
    const out = run('M01', obligationsOf('P-ANA-AGG'));
    expect(isDeepFrozen(out.result)).toBe(true);
    expect(Object.isFrozen(out.trace)).toBe(true);
    expect(Object.isFrozen(out)).toBe(true);
  });
});
