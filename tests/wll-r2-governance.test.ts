/**
 * R2 (revisión independiente) · gobernanza: R2-01 alias que evaden la autorización, R2-03 decideAccess total y fail-closed,
 * R2-04 auditoría de cada intento, R2-05 la máscara viaja con la decisión, R2-06 identificadores y umbral mínimo de celda,
 * R2-10 retención validada, R2-13 la bitácora solo registra decisiones del motor de decisión.
 */
import { describe, expect, it } from 'vitest';
import { maskValue } from '../src/simulations/warehouse-lake-lakehouse/domain/classification';
import {
  auditedDecision, authorizer, createAuditLog, decideAccess, minimizeQuery, retentionImpact, type AccessDecision,
} from '../src/simulations/warehouse-lake-lakehouse/domain/governance';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { baseColumnsOf } from '../src/simulations/warehouse-lake-lakehouse/domain/query/validate';
import { FACT_SCHEMA, Q_BY_CITY, S0_INITIAL_ROWS, S0_MASTER } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { commitWrite, createTable, tableReader } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { Query } from '../src/simulations/warehouse-lake-lakehouse/domain/types';

function world(): ExecContext {
  const c = createTable({ tableId: 'fact_ventas', schema: FACT_SCHEMA });
  if (c.status !== 'ok') throw new Error(c.reason);
  const r = commitWrite(c.state, { tableId: 'fact_ventas', writerId: 'w', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort', changes: S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })) }, createFileIO());
  return { profile: 'lakehouse', store: r.state.store, reader: tableReader(r.state), dimensions: { dim_cliente: S0_MASTER } };
}
const as = (role: Parameters<typeof authorizer>[0]['role']) => {
  const audit = createAuditLog();
  return { audit, ctx: { ...world(), authorize: authorizer({ role, zone: 'published', audit }) } as ExecContext };
};
const q = (p: Partial<Query>): Query => ({ table: 'fact_ventas', select: [], filters: [], groupBy: [], aggregates: [], ...p });
const CLIENTS = S0_INITIAL_ROWS.map((r) => String((r as Record<string, unknown>)['cliente']));
const leaksClient = (x: unknown): boolean => { const s = JSON.stringify(x); return CLIENTS.some((c) => s.includes(`"${c}"`)); };

describe('R2-01 · los alias no evaden la autorización (se autoriza sobre las columnas base)', () => {
  it('max(cliente) con alias «fecha» no entrega el identificador al Analista', () => {
    const { ctx, audit } = as('analyst');
    const r = runQuery(q({ groupBy: ['ciudad'], select: ['ciudad'], join: { dim: 'dim_cliente', on: 'cliente' }, aggregates: [{ fn: 'max', column: 'cliente', alias: 'fecha' }] }), ctx);
    expect(r.status).not.toBe('ok');
    expect(leaksClient(r)).toBe(false);
    expect(audit.entries().length).toBeGreaterThan(0);
  });
  it('con un alias que no coincide con ninguna columna, el agregado se autoriza como max(cliente) y se rechaza', () => {
    const { ctx } = as('analyst');
    const r = runQuery(q({ groupBy: ['ciudad'], select: ['ciudad'], join: { dim: 'dim_cliente', on: 'cliente' }, aggregates: [{ fn: 'max', column: 'cliente', alias: 'zeta' }] }), ctx);
    expect(r.status === 'error' && r.kind).toBe('unauthorized');
    expect(leaksClient(r)).toBe(false);
  });
  it('el Data Scientist tampoco obtiene cliente en claro con min/max y alias', () => {
    const { ctx } = as('data-scientist');
    const r = runQuery(q({ groupBy: ['fecha'], select: ['fecha'], aggregates: [{ fn: 'min', column: 'cliente', alias: 'omega' }] }), ctx);
    expect(r.status === 'error' && r.kind).toBe('unauthorized');
  });
  it('un alias no puede coincidir con una columna del esquema ni con un atributo clasificado ni imitar fn(col)', () => {
    const { ctx } = as('analyst');
    for (const alias of ['importe', 'ciudad', 'txn', 'sum(importe)', 'count(*)']) {
      const r = runQuery(q({ groupBy: ['ciudad'], select: ['ciudad'], join: { dim: 'dim_cliente', on: 'cliente' }, aggregates: [{ fn: 'sum', column: 'importe', alias }] }), ctx);
      expect(r.status, `alias ${alias}`).toBe('error');
      expect(r.status === 'error' && r.kind, `alias ${alias}`).toBe('invalid-query');
    }
  });
  it('sin autorizador la regla de alias sigue valiendo (también en la validación contra el esquema)', () => {
    const r = runQuery(q({ groupBy: ['ciudad'], select: ['ciudad'], join: { dim: 'dim_cliente', on: 'cliente' }, aggregates: [{ fn: 'sum', column: 'importe', alias: 'fecha' }] }), world());
    expect(r.status).toBe('error');
  });
  it('baseColumnsOf devuelve fn(columna) real y no el alias', () => {
    expect(baseColumnsOf(q({ select: ['ciudad'], groupBy: ['ciudad'], filters: [{ column: 'fecha', op: '=', value: 'x' }], aggregates: [{ fn: 'max', column: 'cliente', alias: 'a' }] }))).toEqual(['ciudad', 'max(cliente)', 'fecha']);
  });
  it('un alias legítimo sobre una cifra permitida sigue funcionando', () => {
    const { ctx } = as('analyst');
    const r = runQuery(q({ groupBy: ['ciudad'], select: ['ciudad'], join: { dim: 'dim_cliente', on: 'cliente' }, aggregates: [{ fn: 'sum', column: 'importe', alias: 'total_ventas' }] }), ctx);
    expect(r.status).toBe('ok');
  });
});

describe('R2-03 · decideAccess es total y fail-closed', () => {
  const ok = { role: 'analyst', zone: 'published', object: 't' } as const;
  it('columns que no es una lista de textos se deniega (antes se leía como lista vacía y se permitía)', () => {
    for (const columns of ['cliente', 7, null, undefined, { 0: 'cliente' }, [1, 2], ['cliente', 3], [['cliente']]]) {
      const d = decideAccess({ ...ok, columns } as never);
      expect(d.allowed, JSON.stringify(columns)).toBe(false);
    }
  });
  it('opaqueKind con claves heredadas del prototipo se deniega', () => {
    for (const opaqueKind of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
      expect(decideAccess({ ...ok, columns: [], opaqueKind } as never).allowed, opaqueKind).toBe(false);
    }
  });
  it('rol y zona heredados del prototipo o ausentes se deniegan', () => {
    for (const role of ['constructor', 'toString', '__proto__', undefined, null, 5]) expect(decideAccess({ ...ok, role, columns: [] } as never).allowed).toBe(false);
    for (const zone of ['constructor', '__proto__', 'toString', undefined]) expect(decideAccess({ ...ok, zone, columns: [] } as never).allowed).toBe(false);
  });
  it('una solicitud que lanza al leerse o que no es un objeto se deniega sin lanzar', () => {
    const boom = { role: 'analyst', zone: 'published', object: 't', get columns(): string[] { throw new Error('boom'); } };
    expect(() => decideAccess(boom as never)).not.toThrow();
    expect(decideAccess(boom as never).allowed).toBe(false);
    for (const a of [null, undefined, 5, 'x', []]) {
      expect(() => decideAccess(a as never)).not.toThrow();
      expect(decideAccess(a as never).allowed).toBe(false);
    }
  });
  it('la denegación por entrada defectuosa queda auditada', () => {
    const audit = createAuditLog();
    const d = auditedDecision({ ...ok, columns: 'cliente' } as never, audit);
    expect(d.allowed).toBe(false);
    expect(audit.entries().map((e) => e.decision)).toEqual(['denied']);
  });
});

describe('R2-04 · cada intento al ejecutor queda auditado (permitido, rechazado o con error)', () => {
  it('una consulta inválida deja una entrada de error', () => {
    const { ctx, audit } = as('analyst');
    const r = runQuery({ table: 'fact_ventas', select: 'ciudad' }, ctx);
    expect(r.status === 'error' && r.kind).toBe('invalid-query');
    expect(audit.entries().map((e) => e.decision)).toEqual(['error']);
    expect(audit.entries()[0]?.reason).toMatch(/inválida/);
    expect(audit.summary()).toMatchObject({ errors: 1, total: 1 });
  });
  it('una consulta que ni siquiera es un objeto también se audita', () => {
    const { ctx, audit } = as('analyst');
    runQuery(null, ctx);
    runQuery('SELECT *', ctx);
    expect(audit.entries().map((e) => e.decision)).toEqual(['error', 'error']);
  });
  it('versión desconocida y tabla desconocida: decisión y luego error', () => {
    const { ctx, audit } = as('analyst');
    const v = runQuery({ ...Q_BY_CITY, version: 99 }, ctx);
    expect(v.status).toBe('unavailable');
    const t = runQuery({ ...Q_BY_CITY, table: 'no_existe' }, ctx);
    expect(t.status).toBe('unavailable');
    expect(audit.entries().map((e) => e.decision)).toEqual(['allowed', 'error', 'allowed', 'error']);
    expect(audit.entries()[1]?.reason).toMatch(/versión|unknown|no existe/i);
  });
  it('consulta inválida contra el esquema (columna inexistente): decisión y error', () => {
    const { ctx, audit } = as('data-engineer');
    const r = runQuery(q({ select: ['columna_que_no_existe'] }), ctx);
    expect(r.status === 'error' && r.kind).toBeDefined();
    expect(audit.entries().some((e) => e.decision === 'error' || e.decision === 'denied')).toBe(true);
  });
  it('una consulta rechazada deja UNA entrada denied (sin entrada de error duplicada) y una permitida, una allowed', () => {
    const { ctx, audit } = as('analyst');
    runQuery(q({ select: ['cliente'], groupBy: ['cliente'], aggregates: [{ fn: 'sum', column: 'importe' }] }), ctx);
    runQuery(Q_BY_CITY, ctx);
    expect(audit.entries().map((e) => e.decision)).toEqual(['denied', 'allowed']);
  });
});

describe('R2-05 · la máscara viaja con la decisión: el ejecutor enmascara', () => {
  it('el Data Scientist recibe cliente seudonimizado directamente del motor', () => {
    const { ctx } = as('data-scientist');
    const r = runQuery(q({ select: ['txn', 'cliente', 'importe'] }), ctx);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(r.masked).toEqual(['cliente']);
    expect(r.rows.length).toBe(S0_INITIAL_ROWS.length);
    for (const row of r.rows) expect(String(row['cliente'])).toMatch(/^h[0-9a-f]{8}$/);
    expect(r.rows[0]?.['cliente']).toBe(maskValue('cliente', 'C01'));
    expect(r.rows[0]?.['importe']).toBe(100000);
    expect(leaksClient(r.rows)).toBe(false);
  });
  it('el Data Engineer lo recibe en claro (sin máscara)', () => {
    const { ctx } = as('data-engineer');
    const r = runQuery(q({ select: ['txn', 'cliente', 'importe'] }), ctx);
    expect(r.status === 'ok' && r.rows[0]?.['cliente']).toBe('C01');
  });
  it('si la columna enmascarada no está en la salida (p. ej. se usa de filtro) se deniega: no se puede enmascarar', () => {
    const { ctx } = as('data-scientist');
    const r = runQuery(q({ select: ['txn'], filters: [{ column: 'cliente', op: '=', value: 'C01' }] }), ctx);
    expect(r.status === 'error' && r.kind).toBe('unauthorized');
    const r2 = runQuery(q({ select: ['txn', 'cliente'], filters: [{ column: 'cliente', op: '=', value: 'C01' }] }), ctx);
    expect(r2.status === 'error' && r2.kind).toBe('unauthorized');
  });
  it('un autorizador que declara masked sobre una columna de la salida obtiene esa columna enmascarada; sobre una ausente, deniega', () => {
    const base = world();
    const mk = (masked: string[]): ExecContext => ({ ...base, authorize: () => ({ allowed: true, reason: 'x', masked }) });
    const a = runQuery(q({ select: ['txn', 'importe'] }), mk(['importe']));
    expect(a.status === 'ok' && a.rows.every((r) => r['importe'] === '***')).toBe(true);
    const b = runQuery(q({ select: ['txn'] }), mk(['importe']));
    expect(b.status === 'error' && b.kind).toBe('unauthorized');
  });
});

describe('R2-06 · roles de solo agregados: sin valores concretos de identificadores y umbral mínimo de celda k=2', () => {
  it('min/max de un identificador se rechaza al Analista y al Auditor; count(txn) sigue permitido', () => {
    for (const role of ['analyst', 'auditor'] as const) {
      for (const fn of ['min', 'max'] as const) {
        const d = decideAccess({ role, zone: 'published', object: 'fact_ventas', columns: [`${fn}(txn)`], grouped: true });
        expect(d.allowed, `${role} ${fn}(txn)`).toBe(false);
      }
      expect(decideAccess({ role, zone: 'published', object: 'fact_ventas', columns: ['count(txn)'], grouped: true }).allowed).toBe(true);
    }
    const { ctx } = as('analyst');
    const r = runQuery(q({ groupBy: ['ciudad'], select: ['ciudad'], join: { dim: 'dim_cliente', on: 'cliente' }, aggregates: [{ fn: 'max', column: 'txn', alias: 'ultima' }] }), ctx);
    expect(r.status === 'error' && r.kind).toBe('unauthorized');
  });
  it('las filas sin agrupar se rechazan a un rol de solo agregados aunque no toquen identificadores', () => {
    const { ctx } = as('analyst');
    const r = runQuery(q({ select: ['fecha', 'ciudad'], join: { dim: 'dim_cliente', on: 'cliente' } }), ctx);
    expect(r.status === 'error' && r.kind).toBe('unauthorized');
  });
  it('los grupos con menos de 2 filas se suprimen con un motivo visible y no se devuelven', () => {
    const { ctx } = as('analyst');
    const r = runQuery(Q_BY_CITY, ctx);
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(Object.fromEntries(r.rows.map((x) => [x['ciudad'], x['sum(importe)']]))).toEqual({ Bogotá: 175000 });
    expect(r.suppressed).toMatchObject({ groups: 2, minGroupSize: 2 });
    expect(r.suppressed?.reason).toMatch(/suprimieron 2 grupo/);
    expect(JSON.stringify(r.rows)).not.toMatch(/Cali|Medell/);
    expect(r.trace.totals.rowsReturned).toBe(1);
  });
  it('un total global (un solo grupo con todas las filas) se entrega', () => {
    const { ctx } = as('auditor');
    const r = runQuery(q({ aggregates: [{ fn: 'sum', column: 'importe' }] }), ctx);
    expect(r.status === 'ok' && r.rows[0]?.['sum(importe)']).toBe(280000);
    expect(r.status === 'ok' && r.suppressed?.groups).toBe(0);
  });
  it('un rol que recibe filas no tiene umbral', () => {
    const { ctx } = as('data-engineer');
    const r = runQuery(Q_BY_CITY, ctx);
    expect(r.status === 'ok' && r.rows.length).toBe(3);
    expect(r.status === 'ok' && r.suppressed).toBeUndefined();
  });
  it('minimizeQuery sigue sustituyendo por el agregado por ciudad', () => {
    const m = minimizeQuery('analyst', q({ select: ['txn', 'cliente'] }));
    expect(m.minimized).toBe(true);
    const { ctx } = as('analyst');
    expect(runQuery(m.query, ctx).status).toBe('ok');
  });
});

describe('R2-10 · retentionImpact valida sus entradas', () => {
  const store = world().store;
  it('reloj o ventana NaN, Infinity, negativos, no enteros o no numéricos → sin resultado y con motivo', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 1.5, '5', null, undefined] as unknown[]) {
      const a = retentionImpact(store, bad as never);
      expect(a.affected, `reloj ${String(bad)}`).toBeNull();
      expect(a.reason, `reloj ${String(bad)}`).toMatch(/reloj/);
      if (bad !== undefined) {
        const b = retentionImpact(store, 100, bad as never);
        expect(b.affected, `ventana ${String(bad)}`).toBeNull();
        expect(b.reason).toMatch(/ventana/);
      }
    }
  });
  it('entradas válidas siguen funcionando', () => {
    const ok = retentionImpact(store, 5);
    expect(ok.reason).toBeNull();
    expect(ok.affected).toEqual([]);
    expect(retentionImpact(store, 100, 10).affected?.length).toBeGreaterThan(0);
  });
});

describe('R2-13 · la bitácora solo registra decisiones producidas por decideAccess', () => {
  it('una decisión fabricada a mano no se registra', () => {
    const audit = createAuditLog();
    const forged: AccessDecision = { allowed: true, role: 'analyst', zone: 'raw', object: 'x', columns: [], masked: [], minGroupSize: null, reason: 'fabricada' };
    expect(() => audit.record(forged)).toThrow();
    expect(() => audit.record({ ...decideAccess({ role: 'analyst', zone: 'raw', object: 'x', columns: [] }), allowed: true })).toThrow();
    expect(audit.entries()).toEqual([]);
  });
  it('una decisión de decideAccess sí se registra', () => {
    const audit = createAuditLog();
    audit.record(decideAccess({ role: 'analyst', zone: 'raw', object: 'x', columns: [] }));
    expect(audit.entries().map((e) => e.decision)).toEqual(['denied']);
  });
});
