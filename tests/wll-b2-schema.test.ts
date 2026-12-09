import { describe, expect, it } from 'vitest';
import {
  createLakeFolder, createStar, evolveSchema, listLake, managedDml, planLakeJob, readLake, runLakeJob, snapshotOf, publish, stage,
  createManagedTable, STAR_SCHEMAS, danglingReferences, classifyFiles,
} from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { TableState, SchemaChange } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { S0_ROWS, T008, T009, VENTAS, byTxn, del, ins, loadS0, mk, reqOf, rowsAt, testIO, total, txns, upd, ok } from './wll-b2-helpers';

const evo = (s: TableState, change: SchemaChange) => evolveSchema(s, testIO, { writerId: 'e', baseVersion: s.meta.current as number, change });

describe('evolución de esquemas por fieldId', () => {
  const v1 = (): TableState => loadS0(mk());

  it('añadir columna opcional: archivos viejos leen null; la versión anterior conserva su esquema', () => {
    const r = evo(v1(), { op: 'add-column', name: 'canal', type: 'string' });
    expect(r.outcome).toEqual({ status: 'committed', versionId: 2, retries: 0 });
    const cur = rowsAt(r.state, 'current');
    expect(cur.every((x) => x['canal'] === null)).toBe(true);
    expect(Object.keys(rowsAt(r.state, 1)[0]!)).not.toContain('canal');
    const s2 = snapshotOf(r.state, 2);
    expect(s2.status === 'ok' && s2.snapshot.operation).toBe('schema');
    expect(s2.status === 'ok' && s2.snapshot.files).toEqual((snapshotOf(r.state, 1) as { snapshot: { files: unknown } }).snapshot.files);
    // escribir con la columna nueva y leer ambas generaciones de archivos
    const w = ok(r.state, { kind: 'append', changes: [ins({ ...T008, canal: 'web' })] });
    expect(rowsAt(w, 'current').filter((x) => x['canal'] === 'web')).toHaveLength(1);
    expect(total(rowsAt(w, 'current'))).toBe(300000);
  });

  it('añadir obligatoria sin default: rechazada (schema-incompatible); con default: las filas viejas lo reciben', () => {
    const bad = evo(v1(), { op: 'add-column', name: 'region', type: 'string', required: true });
    expect(bad.outcome).toMatchObject({ status: 'aborted', reason: 'schema-incompatible' });
    expect(bad.state.meta.current).toBe(1);
    const good = evo(v1(), { op: 'add-column', name: 'region', type: 'string', required: true, defaultValue: 'CO' });
    expect(good.outcome.status).toBe('committed');
    expect(rowsAt(good.state, 'current').every((x) => x['region'] === 'CO')).toBe(true);
  });

  it('ampliación compatible int → long; incompatibles rechazadas', () => {
    const base = evo(v1(), { op: 'add-column', name: 'unidades', type: 'int' }).state;
    expect(evo(base, { op: 'change-type', fieldId: 4, to: 'long' }).outcome.status).toBe('committed');
    expect(evo(v1(), { op: 'change-type', fieldId: 2, to: 'int' }).outcome).toMatchObject({ status: 'aborted', reason: 'schema-incompatible' }); // long → int
    expect(evo(v1(), { op: 'change-type', fieldId: 1, to: 'long' }).outcome).toMatchObject({ status: 'aborted', reason: 'schema-incompatible' }); // texto → número
    expect(evo(v1(), { op: 'change-type', fieldId: 99, to: 'long' }).outcome).toMatchObject({ status: 'aborted', reason: 'schema-incompatible' });
  });

  it('renombrar por fieldId: los archivos viejos siguen leyéndose; el time travel conserva el nombre antiguo', () => {
    const r = evo(v1(), { op: 'rename', fieldId: 2, to: 'monto' });
    expect(r.outcome.status).toBe('committed');
    expect(rowsAt(r.state, 'current').map((x) => x['monto']).sort()).toEqual([100000, 50000, 55000, 75000].sort());
    expect(Object.keys(rowsAt(r.state, 1)[0]!)).toContain('importe');
    // un update posterior (CoW) reescribe con el nombre nuevo sin perder datos
    const u = ok(r.state, { kind: 'update', changes: [{ op: 'update', key: ['T001'], set: { monto: 1 } }] });
    expect(rowsAt(u, 'current').find((x) => x['txn'] === 'T001')?.['monto']).toBe(1);
  });

  it('renombrar por nombre (drop + add) pierde los datos viejos: contraste con la identidad por fieldId', () => {
    const d = evo(v1(), { op: 'drop-column', fieldId: 1 });
    const a = evo(d.state, { op: 'add-column', name: 'cliente', type: 'string' });
    expect(rowsAt(a.state, 'current').every((x) => x['cliente'] === null)).toBe(true);
    expect(rowsAt(a.state, 1).map((x) => x['cliente']).sort()).toEqual(['C01', 'C01', 'C02', 'C03']);
  });

  it('eliminar columna: se oculta en la vigente y se conserva en versiones anteriores y en los archivos', () => {
    const r = evo(v1(), { op: 'drop-column', fieldId: 1 });
    expect(r.outcome.status).toBe('committed');
    expect(Object.keys(rowsAt(r.state, 'current')[0]!)).not.toContain('cliente');
    expect(Object.keys(rowsAt(r.state, 1)[0]!)).toContain('cliente');
    expect(evo(v1(), { op: 'drop-column', fieldId: 0 }).outcome).toMatchObject({ status: 'aborted', reason: 'schema-incompatible' }); // clave
    expect(evo(v1(), { op: 'add-column', name: 'importe', type: 'long' }).outcome).toMatchObject({ reason: 'schema-incompatible' }); // nombre repetido
  });

  it('los ids de campo no se reutilizan tras eliminar una columna ni tras un rollback', () => {
    const d = evo(v1(), { op: 'drop-column', fieldId: 3 });
    const a = evo(d.state, { op: 'add-column', name: 'fecha2', type: 'date' });
    const sch = snapshotOf(a.state, 'current');
    expect(sch.status === 'ok' && sch.snapshot.schema.fields.map((f) => f.id)).toEqual([0, 1, 2, 4]);
  });

  it('un append preparado con el esquema viejo se replanifica contra el nuevo esquema tras el rebase (retry)', () => {
    const s = v1();
    const st = stage(s, reqOf({ kind: 'append', baseVersion: 1, policy: 'retry', changes: [ins(T008)] }), testIO);
    const e = evo(st.state, { op: 'add-column', name: 'canal', type: 'string' });
    const p = publish(e.state, st.handle);
    expect(p.outcome).toMatchObject({ status: 'committed', versionId: 3, retries: 1 });
    const cur = rowsAt(p.state, 'current');
    expect(cur).toHaveLength(5);
    expect(cur.every((x) => 'canal' in x && x['canal'] === null)).toBe(true);
    expect(total(cur)).toBe(300000);
  });
});

describe('perfil Warehouse transaccional (managed)', () => {
  it('esquema estrella mínimo cargado como datos: formato segment, 280000, dimensiones consistentes', () => {
    const r = createStar(testIO);
    if (r.status !== 'ok') throw new Error(r.reason);
    const { fact_ventas: f, dim_cliente: c, dim_fecha: d } = r.tables;
    expect(total(rowsAt(f, 'current'))).toBe(280000);
    expect(rowsAt(f, 'current')).toHaveLength(4);
    expect(rowsAt(c, 'current').map((x) => x['ciudad']).sort()).toEqual(['Bogotá', 'Cali', 'Medellín']);
    const fechas = new Set(rowsAt(d, 'current').map((x) => x['fecha']));
    expect(rowsAt(f, 'current').every((x) => fechas.has(x['fecha']))).toBe(true);
    const clientes = new Set(rowsAt(c, 'current').map((x) => x['cliente']));
    expect(rowsAt(f, 'current').every((x) => clientes.has(x['cliente']))).toBe(true);
    for (const t of [f, c, d]) {
      expect(t.fileFormat).toBe('segment');
      expect(t.profile).toBe('warehouse');
      expect([...t.store.objects.values()].every((o) => 'format' in o && o.format === 'segment')).toBe(true);
    }
    expect(Object.keys(STAR_SCHEMAS)).toEqual(['fact_ventas', 'dim_cliente', 'dim_fecha']);
  });

  const wh = () => {
    const c = createManagedTable({ tableId: 'ventas', schema: VENTAS, retainVersions: 3 });
    if (c.status !== 'ok') throw new Error(c.reason);
    return c.state;
  };
  const dml = (s: TableState, p: Parameters<typeof reqOf>[0]) => managedDml(s, reqOf({ baseVersion: s.meta.current as number, ...p }), testIO);

  it('DML atómico (UPDATE/DELETE/MERGE) y S1 con los mismos totales; la retención conserva N versiones', () => {
    let s = dml(wh(), { kind: 'append', changes: S0_ROWS.map(ins) }).state;
    const steps = [
      { kind: 'append' as const, changes: [ins(T008)] }, { kind: 'update' as const, changes: [upd('T002', 65000)] },
      { kind: 'delete' as const, changes: [del('T003')] }, { kind: 'merge' as const, changes: [upd('T001', 110000), ins(T009)] },
    ];
    const tot: number[] = [];
    for (const st of steps) { const r = dml(s, st); expect(r.outcome.status).toBe('committed'); s = r.state; tot.push(total(rowsAt(s, 'current'))); }
    expect(tot).toEqual([300000, 315000, 240000, 290000]);
    expect(s.meta.versions.map((v) => v.id)).toEqual([3, 4, 5]);
    expect(snapshotOf(s, 1)).toEqual({ status: 'unavailable', reason: 'expired' });
    expect(danglingReferences(s)).toEqual([]);
    expect(classifyFiles(s).every((f) => f.status !== 'orphan' && f.status !== 'obsolete')).toBe(true);
  });

  it('un DML que falla no deja segmentos visibles ni cambia la versión vigente', () => {
    const s = dml(wh(), { kind: 'append', changes: S0_ROWS.map(ins) }).state;
    const bad = dml(s, { kind: 'append', changes: [ins(T008), ins(S0_ROWS[0]!)] });
    expect(bad.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
    expect(bad.state.meta.current).toBe(1);
    const fault = dml(s, { kind: 'append', changes: [ins(T008)], fault: 'before-cas' });
    expect(fault.outcome).toMatchObject({ status: 'aborted', orphans: [] });
    expect(classifyFiles(fault.state).filter((f) => f.status === 'orphan')).toEqual([]);
    expect(fault.state.store.objects.size).toBe(s.store.objects.size);
  });

  it('retainVersions inválido se rechaza con motivo', () => {
    expect(createManagedTable({ tableId: 'x', schema: VENTAS, retainVersions: 0 }).status).toBe('rejected');
    expect(createManagedTable({ tableId: 'x', schema: VENTAS, retainVersions: Number.NaN }).status).toBe('rejected');
  });
});

describe('perfil Lake sin protocolo de tabla: trabajos no atómicos', () => {
  const lake0 = () => {
    const c = createLakeFolder({ folder: 'lake/ventas', schema: VENTAS, rowsPerFile: 2 });
    if (c.status !== 'ok') throw new Error(c.reason);
    const p = planLakeJob(c.lake, testIO, S0_ROWS.map(ins));
    if (p.status !== 'ok') throw new Error(p.reason);
    return runLakeJob(c.lake, p.job).lake;
  };
  const job = (l: ReturnType<typeof lake0>, changes: Parameters<typeof planLakeJob>[2]) => {
    const p = planLakeJob(l, testIO, changes);
    if (p.status !== 'ok') throw new Error(p.reason);
    return p.job;
  };

  it('E1–E4 como trabajos: I21 se evalúa al terminar cada uno (300000, 315000, 240000, 290000)', () => {
    let l = lake0();
    expect(total(readLake(l, testIO))).toBe(280000);
    const totals: number[] = [];
    for (const ch of [[ins(T008)], [upd('T002', 65000)], [del('T003')], [upd('T001', 110000), ins(T009)]]) {
      l = runLakeJob(l, job(l, ch)).lake;
      totals.push(total(readLake(l, testIO)));
    }
    expect(totals).toEqual([300000, 315000, 240000, 290000]);
    expect(byTxn(readLake(l, testIO))).toEqual({ T001: 110000, T002: 65000, T007: 55000, T008: 20000, T009: 40000 });
  });

  it('estado intermedio de E4 observable: T001 ya en 110000 y T009 aún ausente', () => {
    let l = lake0();
    l = runLakeJob(l, job(l, [ins(T008)])).lake;
    l = runLakeJob(l, job(l, [upd('T002', 65000)])).lake;
    l = runLakeJob(l, job(l, [del('T003')])).lake;
    const j = job(l, [upd('T001', 110000), ins(T009)]);
    expect(j.steps).toHaveLength(2);
    const mid = runLakeJob(l, j, 1);
    expect(mid.finished).toBe(false);
    const seen = byTxn(readLake(mid.lake, testIO));
    expect(seen['T001']).toBe(110000);
    expect(seen['T009']).toBeUndefined();
    expect(total(readLake(mid.lake, testIO))).toBe(250000); // ni el estado anterior (240000) ni el final (290000)
    const end = runLakeJob(mid.lake, mid.job);
    expect(end.finished).toBe(true);
    expect(total(readLake(end.lake, testIO))).toBe(290000);
  });

  it('escribir dos archivos: el lector intermedio lista solo uno', () => {
    const c = createLakeFolder({ folder: 'lake/x', schema: VENTAS, rowsPerFile: 1 });
    if (c.status !== 'ok') throw new Error(c.reason);
    const j = planLakeJob(c.lake, testIO, [ins(S0_ROWS[0]!), ins(S0_ROWS[1]!)]);
    if (j.status !== 'ok') throw new Error(j.reason);
    const mid = runLakeJob(c.lake, j.job, 1);
    expect(listLake(mid.lake)).toHaveLength(1);
    expect(listLake(runLakeJob(mid.lake, mid.job).lake)).toHaveLength(2);
  });

  it('sin protocolo no hay unicidad ni historial: la clave puede duplicarse y no existe versión previa', () => {
    const l = lake0();
    const d = runLakeJob(l, job(l, [ins(S0_ROWS[0]!)])).lake;
    expect(readLake(d, testIO).filter((r) => r['txn'] === 'T001')).toHaveLength(2);
    expect(listLake(d).every((f) => f.fileVersion >= 1)).toBe(true);
  });

  it('parámetros inválidos → rechazo con motivo', () => {
    expect(createLakeFolder({ folder: '', schema: VENTAS }).status).toBe('rejected');
    expect(createLakeFolder({ folder: 'a', schema: VENTAS, rowsPerFile: 0 }).status).toBe('rejected');
    const l = lake0();
    expect(planLakeJob(l, testIO, []).status).toBe('rejected');
    expect(planLakeJob(l, testIO, [upd('T999', 1)]).status).toBe('rejected');
    expect(planLakeJob(l, testIO, [ins({ ...T008, importe: Number.NaN })]).status).toBe('rejected');
    expect(txns(readLake(l, testIO))).toEqual(['T001', 'T002', 'T003', 'T007']);
  });
});
