import { describe, expect, it } from 'vitest';
import { baseCatalog, bogotaSales, salesByCity, semanticCatalog } from '../src/simulations/integration-vs-federation/domain/catalog';
import { DEFAULT_COST, run } from '../src/simulations/integration-vs-federation/domain/execute';
import { lineageOf } from '../src/simulations/integration-vs-federation/domain/lineage';
import { FULL_PUSHDOWN, NO_PUSHDOWN, plan } from '../src/simulations/integration-vs-federation/domain/planner';
import { referenceResult } from '../src/simulations/integration-vs-federation/domain/reference';
import { authorize, secureExecute, type Principal } from '../src/simulations/integration-vs-federation/domain/security';
import type { Query, Relation, Value } from '../src/simulations/integration-vs-federation/domain/types';

// Correcciones de dominio tras las revisiones independientes R1–R4 (docs/integration-vs-federation/hallazgos.md).
const ctx = { queryAt: 120_000, syncAt: 0, cost: DEFAULT_COST };
const byGroup = (rel: Relation, g: string) => new Map<Value, Record<string, Value>>(rel.rows.map(({ [g]: k, ...rest }) => [k ?? null, rest as Record<string, Value>]));
const auditor: Principal = { id: 'u-aud', role: 'auditoria', name: 'Auditoría' };
const analyst: Principal = { id: 'u-an', role: 'analista', name: 'Analista' };
const manager: Principal = { id: 'u-ge', role: 'gestor-bogota', name: 'Gestor' };

describe('R1-01: agregación parcial con agrupamiento de hechos distinto de la clave del join', () => {
  const q: Query = { ...salesByCity('left'), id: 'por-tx', groupBy: 'tx_id', orderBy: null };
  it('no se delega, se explica y el resultado coincide con la referencia', () => {
    const cat = baseCatalog();
    const p = plan(cat, q, { strategy: 'federation', pushdown: FULL_PUSHDOWN });
    expect(p.nodes.some((n) => n.id.startsWith('pagg:'))).toBe(false);
    expect(p.decisions.some((d) => /clave compuesta/.test(d))).toBe(true);
    const ref = referenceResult(cat, q, ctx.queryAt);
    for (const pd of [NO_PUSHDOWN, FULL_PUSHDOWN]) {
      expect(byGroup(run(plan(cat, q, { strategy: 'federation', pushdown: pd }), { ...ctx, catalog: cat }).result, 'tx_id')).toEqual(ref);
    }
  });
});

describe('R2-04: la ruta segura no admite la delegación que ignora la semántica', () => {
  it('con ignoreSemantics el gestor obtiene la cifra correcta (sin «bogota» de C03)', () => {
    const cat = semanticCatalog();
    const o = secureExecute(cat, manager, { kind: 'aggregate', query: salesByCity('left') }, { strategy: 'federation', pushdown: { ...FULL_PUSHDOWN, ignoreSemantics: true } }, { queryAt: 0, syncAt: 0, cost: DEFAULT_COST });
    expect(o.run!.plan.nodes.find((n) => n.id === 'filter:crm')?.location).toBe('federation-engine');
    expect(byGroup(o.run!.result, 'city')).toEqual(referenceResult(cat, bogotaSales(), 0));
  });
});

describe('R2-03: el detalle respeta disponibilidad y timeout', () => {
  const req = { kind: 'detail' as const, source: 'crm', table: 'customers', columns: ['customer_id', 'name'] };
  const cfg = { strategy: 'federation' as const, pushdown: FULL_PUSHDOWN };
  it('fuente caída: sin detalle, con error y auditado', () => {
    const o = secureExecute(baseCatalog(), auditor, req, cfg, { ...ctx, unavailable: new Set(['crm']) });
    expect(o).toMatchObject({ detail: null, audit: { allowed: true } });
    expect(o.error).toMatch(/no respondió/);
  });
  it('timeout: sin detalle', () => {
    const o = secureExecute(baseCatalog(), auditor, req, cfg, { ...ctx, timeoutMs: 1, latencyFactor: { crm: 50 } });
    expect(o.detail).toBeNull();
    expect(o.error).toMatch(/timeout/);
  });
  it('sin incidentes, el detalle llega enmascarado', () => {
    const o = secureExecute(baseCatalog(), auditor, req, cfg, ctx);
    expect(o.error).toBeUndefined();
    expect(String(o.detail!.rows[0].name)).toMatch(/\*\*\*/);
  });
});

describe('R4-08 / R4-11 / R2-10: autorización', () => {
  it('una columna personal en el mapa de hechos también se rechaza', () => {
    const q: Query = { ...salesByCity(), facts: [{ source: 'crm', table: 'customers', map: { tx_id: 'customer_id', customer_id: 'customer_id', amount: 'email' } }] };
    const d = authorize(analyst, { kind: 'aggregate', query: q }, 0);
    expect(d.allowed).toBe(false);
    expect(d.reasons.join(' ')).toMatch(/email/);
  });
  it('un instante de revocación no válido deniega (falla cerrado)', () => {
    expect(authorize({ ...analyst, revokedAt: Number.NaN }, { kind: 'aggregate', query: salesByCity() }, 0).allowed).toBe(false);
    expect(authorize({ ...analyst, revokedAt: 100_000 }, { kind: 'aggregate', query: salesByCity() }, 50_000).allowed).toBe(true);
  });
  it('el gestor no puede sustituir la política por fila con su propio filtro de dimensión', () => {
    const q: Query = { ...salesByCity(), dimFilter: { column: 'city', op: '=', value: 'Medellín' } };
    expect(authorize(manager, { kind: 'aggregate', query: q }, 0).allowed).toBe(false);
    expect(authorize(manager, { kind: 'aggregate', query: bogotaSales() }, 0).allowed).toBe(true);
  });
});

describe('R4-09: linaje de «Sin correspondencia»', () => {
  it('incluye la dimensión consultada, su versión y sus operadores', () => {
    const cat = baseCatalog();
    const q = salesByCity('left');
    const r = run(plan(cat, q, { strategy: 'federation', pushdown: FULL_PUSHDOWN }), { ...ctx, catalog: cat });
    const l = lineageOf(cat, q, r, q.unmatchedLabel);
    expect(l.provenance.length).toBeGreaterThan(0);
    expect(l.versions.some((v) => v.table === 'crm.customers')).toBe(true);
    expect(l.execution.some((e) => e.node === 'scan:crm')).toBe(true);
    expect(l.reconstructs).toBe(true);
  });
});

describe('verificación independiente de la Fase 5: observaciones bajas', () => {
  it('incidente 12: la latencia se escribe con coma decimal y «fallar» explica cuándo se emite el error', async () => {
    const { runIncident } = await import('../src/simulations/integration-vs-federation/domain/incidents');
    expect(runIncident(12, 'cancelar').explanation).toMatch(/\(641,5 ms\)/);
    expect(runIncident(12, 'fallar').explanation).toMatch(/al agotarlo/);
  });
  it('pandas: «!=» descarta nulos como SQL', async () => {
    const { pythonFor } = await import('../src/simulations/integration-vs-federation/domain/code');
    const q: Query = { ...salesByCity('inner'), dimFilter: { column: 'city', op: '!=', value: 'Bogotá' }, filter: { column: 'customer_id', op: '!=', value: 'C01' } };
    const lines = pythonFor(q).lines.join('\n');
    expect(lines).toContain('.notna()');
    expect(lines.match(/notna\(\)/g)).toHaveLength(2);
    expect(pythonFor(bogotaSales()).lines.join('\n')).not.toContain('notna');
  });
});
