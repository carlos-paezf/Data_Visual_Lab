import { describe, expect, it } from 'vitest';
import { baseCatalog, bogotaSales, semanticCatalog } from '../src/simulations/integration-vs-federation/domain/catalog';
import { DEFAULT_COST, run } from '../src/simulations/integration-vs-federation/domain/execute';
import { compare, foldText } from '../src/simulations/integration-vs-federation/domain/operators';
import { FULL_PUSHDOWN, NO_PUSHDOWN, plan } from '../src/simulations/integration-vs-federation/domain/planner';
import { referenceResult } from '../src/simulations/integration-vs-federation/domain/reference';
import type { Catalog, PushdownConfig, Relation, Strategy, Value } from '../src/simulations/integration-vs-federation/domain/types';

// Variante «diferencia semántica que impide delegar» (§ especificación: delegación con capacidades y semántica).
const exec = (catalog: Catalog, strategy: Strategy, pushdown: PushdownConfig) =>
  run(plan(catalog, bogotaSales(), { strategy, pushdown }), { catalog, queryAt: 0, syncAt: 0, cost: DEFAULT_COST });
const asMap = (rel: Relation) => new Map<Value, Record<string, Value>>(rel.rows.map(({ city, ...rest }) => [city ?? null, rest as Record<string, Value>]));
const filterAt = (r: ReturnType<typeof exec>, id: string) => r.plan.nodes.find((n) => n.id === id);

describe('diferencia semántica que impide delegar', () => {
  it('la comparación ci-ai ignora mayúsculas y tildes; la binaria no', () => {
    expect(foldText('Bogotá')).toBe('bogota');
    expect(compare('bogota', '=', 'Bogotá')).toBe(false);
    expect(compare('bogota', '=', 'Bogotá', 'ci-ai')).toBe(true);
    expect(compare(5, '=', 5, 'ci-ai')).toBe(true);
  });

  it('el planificador no delega el filtro de texto en una fuente con otra semántica y lo explica', () => {
    const r = exec(semanticCatalog(), 'federation', FULL_PUSHDOWN);
    expect(filterAt(r, 'filter:crm')?.location).toBe('federation-engine');
    expect(r.plan.decisions.some((d) => /sin distinguir mayúsculas ni tildes/.test(d) && /cambiaría el resultado/.test(d))).toBe(true);
  });

  it('con la delegación correcta el resultado coincide con la referencia independiente y con la integración', () => {
    const cat = semanticCatalog();
    const ref = referenceResult(cat, bogotaSales(), 0);
    for (const s of ['federation', 'integration'] as const) {
      for (const pd of [NO_PUSHDOWN, FULL_PUSHDOWN]) expect(asMap(exec(cat, s, pd).result), `${s}`).toEqual(ref);
    }
    // Solo C01 es «Bogotá» en binario: T001 + T003.
    expect(ref.get('Bogotá')).toMatchObject({ transacciones: 2, ventas: 175_000 });
  });

  it('delegar de todos modos (configuración insegura) cambia el resultado: entra C03 «bogota»', () => {
    const cat = semanticCatalog();
    const unsafe = exec(cat, 'federation', { ...FULL_PUSHDOWN, ignoreSemantics: true });
    expect(filterAt(unsafe, 'filter:crm')?.location).toBe('source');
    expect(unsafe.plan.decisions.some((d) => /configuración insegura/.test(d))).toBe(true);
    expect(asMap(unsafe.result)).not.toEqual(referenceResult(cat, bogotaSales(), 0));
    expect(asMap(unsafe.result).get('bogota')).toMatchObject({ transacciones: 1, ventas: 40_000 });
  });

  it('en el catálogo base (semántica binaria) el filtro sí se delega', () => {
    const r = exec(baseCatalog(), 'federation', FULL_PUSHDOWN);
    expect(filterAt(r, 'filter:crm')?.location).toBe('source');
    expect(r.plan.decisions.some((d) => /sin distinguir mayúsculas/.test(d))).toBe(false);
  });
});
