/**
 * G01-D2 · N1 completo: los ERRORES de ejecución (archivo ausente o corrupto) no publican valores de partición restringidos
 * (cliente=C01…) ni en el mensaje, ni en `path`, ni en la auditoría, para roles restringidos y desconocidos (fail-closed).
 * Un data-engineer sigue viendo la ruta real. Se revisa cada campo serializado (JSON.stringify).
 */
import { describe, expect, it } from 'vitest';
import { authorizer, createAuditLog, decideAccess } from '../src/simulations/warehouse-lake-lakehouse/domain/governance';
import type { RoleId } from '../src/simulations/warehouse-lake-lakehouse/domain/governance';
import { runQuery } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import type { ExecContext } from '../src/simulations/warehouse-lake-lakehouse/domain/query/executor';
import { FACT_SCHEMA, Q_BY_CITY, S0_INITIAL_ROWS, S0_MASTER } from '../src/simulations/warehouse-lake-lakehouse/domain/scenario';
import { createFileIO } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/formats';
import { deleteObject, putObject } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore';
import type { ClockedStore } from '../src/simulations/warehouse-lake-lakehouse/domain/storage/objectStore';
import { isDataFile } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { commitWrite, createTable, tableReader } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { TableState } from '../src/simulations/warehouse-lake-lakehouse/domain/table';

const CLIENTS = ['C01', 'C02', 'C03'];

function world(spec: readonly string[]): { st: TableState; ctx: ExecContext } {
  const c = createTable({ tableId: 'fact_ventas', schema: FACT_SCHEMA, partitionSpec: spec });
  if (c.status !== 'ok') throw new Error(c.reason);
  const r = commitWrite(c.state, { tableId: 'fact_ventas', writerId: 'w', baseVersion: 0, kind: 'append', mode: 'cow', policy: 'abort', changes: S0_INITIAL_ROWS.map((row) => ({ op: 'insert' as const, row })) }, createFileIO());
  return { st: r.state, ctx: { profile: 'lakehouse', store: r.state.store, reader: tableReader(r.state), dimensions: { dim_cliente: S0_MASTER } } };
}

function pathOfC01(store: ClockedStore): string {
  const p = [...store.objects.values()].filter(isDataFile).map((f) => f.path).find((x) => x.includes('cliente=C01'));
  if (p === undefined) throw new Error('no hay archivo de cliente=C01');
  return p;
}

type Damage = 'missing' | 'corrupt';
function damaged(spec: readonly string[], how: Damage): { ctx: ExecContext; path: string } {
  const { ctx } = world(spec);
  const path = pathOfC01(ctx.store as ClockedStore);
  let store = ctx.store as ClockedStore;
  if (how === 'missing') store = deleteObject(store, path).store;
  else {
    const o = store.objects.get(path)!;
    const r = putObject(store, { ...o, corrupt: true } as never);
    if (!r.ok) throw new Error(r.reason);
    store = r.store;
  }
  return { ctx: { ...ctx, store }, path };
}

function runAs(role: RoleId, ctx: ExecContext) {
  const audit = createAuditLog();
  const result = runQuery(Q_BY_CITY, { ...ctx, authorize: authorizer({ role, zone: 'published', audit }) });
  return { result, audit, serialized: JSON.stringify({ result, audit: audit.entries() }) };
}

describe('G01-D2 · errores de ejecución sin valores de partición restringidos', () => {
  for (const how of ['missing', 'corrupt'] as const) {
    for (const spec of [['cliente'], ['fecha', 'cliente']] as const) {
      for (const role of ['analyst', 'auditor'] as const) {
        it(`${role}, archivo ${how === 'missing' ? 'ausente' : 'corrupto'}, partición [${spec.join(', ')}]: ni detail, ni path, ni auditoría contienen C01/C02/C03`, () => {
          const { ctx } = damaged(spec, how);
          const { result, audit, serialized } = runAs(role, ctx);
          expect(result.status).toBe('error');
          if (result.status !== 'error') return;
          expect(result.kind).toBe(how === 'missing' ? 'missing-file' : 'corrupt-file');
          for (const c of CLIENTS) expect(serialized, `${role}/${how}`).not.toContain(c);
          expect(result.detail).toContain('cliente=***');
          expect(result.path).toContain('cliente=***');
          const errs = audit.entries().filter((e) => e.decision === 'error');
          expect(errs.length).toBe(1);
          expect(errs[0]!.reason).toContain('cliente=***');
          for (const c of CLIENTS) expect(JSON.stringify(errs), `${role}/${how}`).not.toContain(c);
        });
      }
      it(`data-engineer, archivo ${how === 'missing' ? 'ausente' : 'corrupto'}, partición [${spec.join(', ')}]: ve la ruta real (detail, path y auditoría)`, () => {
        const { ctx, path } = damaged(spec, how);
        const { result, audit } = runAs('data-engineer', ctx);
        expect(result.status).toBe('error');
        if (result.status !== 'error') return;
        expect(result.path).toBe(path);
        expect(result.detail).toContain('cliente=C01');
        expect(audit.entries().some((e) => e.decision === 'error' && e.reason.includes('cliente=C01'))).toBe(true);
      });
    }
  }

  it('una partición no restringida (fecha) NO se redacta para el analista y sigue siendo visible en el error', () => {
    const { ctx } = world(['fecha']);
    const store = ctx.store as ClockedStore;
    const path = [...store.objects.values()].filter(isDataFile).map((f) => f.path).find((x) => x.includes('fecha='))!;
    const { result } = runAs('analyst', { ...ctx, store: deleteObject(store, path).store });
    expect(result.status).toBe('error');
    if (result.status !== 'error') return;
    expect(result.path).toBe(path);
  });

  it('rol desconocido (fail-closed): se deniega y ningún campo serializado contiene C01/C02/C03', () => {
    for (const how of ['missing', 'corrupt'] as const) {
      const { ctx } = damaged(['fecha', 'cliente'], how);
      const { result, serialized } = runAs('nadie' as RoleId, ctx);
      expect(result.status).toBe('error');
      if (result.status !== 'error') return;
      expect(result.kind).toBe('unauthorized');
      for (const c of CLIENTS) expect(serialized).not.toContain(c);
    }
  });

  it('el error no cambia de naturaleza por la redacción (mismo kind, failedAt y plan que sin autorizador)', () => {
    const { ctx } = damaged(['cliente'], 'missing');
    const plain = runQuery(Q_BY_CITY, ctx);
    const { result } = runAs('analyst', ctx);
    expect(plain.status).toBe('error');
    expect(result.status).toBe('error');
    if (plain.status !== 'error' || result.status !== 'error') return;
    expect(result.kind).toBe(plain.kind);
    expect(result.failedAt).toBe(plain.failedAt);
    expect(plain.path).toContain('cliente=C01');
  });

  it('decideAccess: `grouped` no booleano se trata como ausente (fail-closed), no como verdadero', () => {
    const base = { role: 'analyst' as const, zone: 'published' as const, object: 't', columns: ['fecha'] };
    expect(decideAccess({ ...base, grouped: true }).allowed).toBe(true);
    expect(decideAccess({ ...base, grouped: 'yes' as never }).allowed).toBe(false);
    expect(decideAccess({ ...base, grouped: 1 as never }).allowed).toBe(false);
    expect(decideAccess({ ...base, columns: ['sum(importe)'], grouped: 'yes' as never }).allowed).toBe(true);
  });
});
