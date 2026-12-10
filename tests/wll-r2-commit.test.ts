/**
 * R2-02 (huella confirmada tras un rebase) y R2-07 (publish valida tabla y no repite handles).
 * El fuzz compara la huella GUARDADA en cada versión con la huella REAL derivada del diff entre versiones y exige que ningún
 * commit con retry se solape con lo que realmente cambiaron las versiones intercaladas.
 */
import { describe, expect, it } from 'vitest';
import type { Row } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import { createTable, publish, stage } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import type { ConflictPolicy, MutationHooks } from '../src/simulations/warehouse-lake-lakehouse/domain/contract';
import type { StageHandle, TableState, TableWriteRequest } from '../src/simulations/warehouse-lake-lakehouse/domain/table';
import { S0_ROWS, T008, TABLE, VENTAS, byTxn, ins, mk, ok, reqOf, rowsAt, testIO, upd, del } from './wll-b2-helpers';
function createTableWith(o: { rowsPerFile: number; hooks: MutationHooks }): TableState {
  const c = createTable({ tableId: TABLE, schema: VENTAS, ...o });
  if (c.status !== 'ok') throw new Error(c.reason);
  return c.state;
}

const base = (hooks?: MutationHooks): TableState => ok(hooks ? createTableWith({ rowsPerFile: 2, hooks }) : mk({ rowsPerFile: 2 }), { kind: 'append', changes: S0_ROWS.map(ins) });
const key = (txn: string): string => JSON.stringify([txn]);

/*
 * G01-D1 (decisión de Opus): cambio de expectativa de R2-02. El escenario original hacía que Y (merge) actualizara T008, una clave que
 * NO existía en la base de Y y que X añadió con un append concurrente; la expectativa era «Y confirma V3 actualizando T008». Eso es
 * precisamente el defecto D1 (un retry que modifica una fila que el escritor no vio) y el comportamiento contrario al de los formatos
 * reales (en Delta Lake un MERGE/UPDATE/DELETE que leería archivos añadidos concurrentemente falla por conflicto de append concurrente).
 * Ahora esa combinación ABORTA por conflicto con la clave T008. El rebase legítimo de R2-02 (huella rebasada) sigue cubierto con
 * (1) un merge que toca claves que SÍ existían en la base de Y y (2) una compactación cuyo plan rebasado retira el archivo de X.
 */
describe('R2-02 · tres escritores: la versión confirmada tras un rebase guarda la huella del plan rebasado', () => {
  /** Merge de Y sobre claves de su base (T002) más un insert nuevo; X añade T008 antes; Z actualiza T002 sobre V2. */
  function scenario(hooks?: MutationHooks) {
    const v1 = base(hooks);
    const x = stage(v1, reqOf({ kind: 'append', baseVersion: 1, writerId: 'X', policy: 'retry', changes: [ins(T008)] }), testIO);
    const y = stage(x.state, reqOf({ kind: 'merge', baseVersion: 1, writerId: 'Y', policy: 'retry', changes: [upd('T002', 777), ins({ ...T008, txn: 'T010', importe: 10 })] }), testIO);
    const px = publish(y.state, x.handle); // V2
    const z = stage(px.state, reqOf({ kind: 'update', baseVersion: 2, writerId: 'Z', policy: 'retry', changes: [upd('T002', 999)] }), testIO);
    const py = publish(z.state, y.handle); // V3 (rebase de Y sobre V2)
    const pz = publish(py.state, z.handle); // Z debe abortar por conflicto con V3
    return { x, y, z, px, py, pz };
  }
  /** Y compacta sobre V1; X añade T008 (archivo nuevo); Z actualiza T008 sobre V2. El plan rebasado de Y también retira el archivo de X. */
  function compactScenario(hooks?: MutationHooks) {
    const v1 = base(hooks);
    const x = stage(v1, reqOf({ kind: 'append', baseVersion: 1, writerId: 'X', policy: 'retry', changes: [ins(T008)] }), testIO);
    const y = stage(x.state, reqOf({ kind: 'compact', baseVersion: 1, writerId: 'Y', policy: 'retry', changes: [] }), testIO);
    const px = publish(y.state, x.handle); // V2
    const z = stage(px.state, reqOf({ kind: 'update', baseVersion: 2, writerId: 'Z', policy: 'retry', changes: [upd('T008', 999)] }), testIO);
    const py = publish(z.state, y.handle); // V3 (compactación rebasada sobre V2)
    const pz = publish(py.state, z.handle);
    const xFile = px.state.meta.versions.find((v) => v.id === 2)!.manifest.find((f) => f.addedInVersion === 2)!.path;
    return { y, py, pz, xFile };
  }
  it('Y (merge sobre T002 y un insert) confirma V3 con la huella REAL y Z aborta por conflicto A5', () => {
    const { py, pz } = scenario();
    expect(py.outcome).toMatchObject({ status: 'committed', versionId: 3, retries: 1 });
    const v3 = py.state.meta.versions.find((v) => v.id === 3)!;
    expect(v3.footprint.writeKeys).toContain(key('T002'));
    expect(v3.footprint.insertKeys).toContain(key('T010'));
    expect(v3.footprint.removedFiles.length).toBeGreaterThan(0);
    expect(pz.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
    expect(pz.state.meta.current).toBe(3);
    expect(byTxn(rowsAt(pz.state, 'current'))['T002']).toBe(777);
  });
  it('G01-D1: un merge que actualiza T008 (clave que Y no vio y X añadió) ABORTA por conflicto con la clave, no confirma', () => {
    const v1 = base();
    const x = stage(v1, reqOf({ kind: 'append', baseVersion: 1, writerId: 'X', policy: 'retry', changes: [ins(T008)] }), testIO);
    const y = stage(x.state, reqOf({ kind: 'merge', baseVersion: 1, writerId: 'Y', policy: 'retry', changes: [upd('T008', 777), ins({ ...T008, txn: 'T010', importe: 10 })] }), testIO);
    const px = publish(y.state, x.handle);
    const py = publish(px.state, y.handle);
    expect(py.outcome.status).toBe('aborted');
    if (py.outcome.status !== 'aborted') return;
    expect(py.outcome.reason).toBe('conflict');
    expect(py.outcome.conflictKeys).toContain(`clave ${key('T008')}`);
    expect(py.state.meta.current).toBe(2);
    expect(byTxn(rowsAt(py.state, 'current'))['T008']).toBe(20000);
    expect(byTxn(rowsAt(py.state, 'current'))['T010']).toBeUndefined();
  });
  it('la compactación rebasada confirma V3 con la huella REAL (retira también el archivo de X) y Z aborta por archivo', () => {
    const { py, pz, xFile } = compactScenario();
    expect(py.outcome).toMatchObject({ status: 'committed', versionId: 3, retries: 1 });
    const v3 = py.state.meta.versions.find((v) => v.id === 3)!;
    expect(v3.footprint.removedFiles).toContain(xFile);
    expect(pz.outcome).toMatchObject({ status: 'aborted', reason: 'conflict' });
    if (pz.outcome.status === 'aborted') expect(pz.outcome.conflictKeys).toContain(`archivo ${xFile}`);
    expect(pz.state.meta.current).toBe(3);
    expect(byTxn(rowsAt(pz.state, 'current'))['T008']).toBe(20000);
  });
  it('con la huella obsoleta (mutación) Z se confirma y pisa a Y: la regresión detecta el defecto', () => {
    const { pz } = compactScenario({ keepStaleFootprintOnRebase: true });
    expect(pz.outcome.status).toBe('committed');
  });
});
/* ───────────── fuzz de intercalados ───────────── */

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const row = (txn: string, importe: number): Row => ({ txn, cliente: 'C01', importe, fecha: '2026-12-01' });
const UNIVERSE = Array.from({ length: 12 }, (_, i) => `T${String(i + 1).padStart(3, '0')}`);

const keysOf = (rows: readonly Row[]): Map<string, string> => new Map(rows.map((r) => [r['txn'] as string, JSON.stringify(r)]));

/** Huella real de una versión: diff de filas y de manifiesto contra su padre. */
function actualDiff(s: TableState, id: number) {
  const v = s.meta.versions.find((x) => x.id === id)!;
  const parent = s.meta.versions.find((x) => x.id === v.parent)!;
  const a = keysOf(rowsAt(s, parent.id)), b = keysOf(rowsAt(s, id));
  const written = [...a.keys()].filter((k) => !b.has(k) || b.get(k) !== a.get(k));
  const inserted = [...b.keys()].filter((k) => !a.has(k));
  const pPaths = new Set(parent.manifest.map((f) => f.path)), cPaths = new Set(v.manifest.map((f) => f.path));
  return { v, written, inserted, removed: [...pPaths].filter((p) => !cPaths.has(p)), cPaths };
}

export function fuzzCase(seed: number, hooks?: MutationHooks): string[] {
  const rnd = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)]!;
  const violations: string[] = [];
  let s = base(hooks);
  const n = 3 + Math.floor(rnd() * 2);
  type W = { id: string; policy: ConflictPolicy; handle: StageHandle | null; baseVersion: number; staged: boolean; done: boolean };
  const ws: W[] = Array.from({ length: n }, (_, i) => ({ id: `W${i}`, policy: pick<ConflictPolicy>(['retry', 'retry', 'retry', 'abort', 'fail-on-any']), handle: null, baseVersion: 0, staged: false, done: false }));
  const commits: { id: number; base: number; retries: number }[] = [];
  let guard = 0;
  while (ws.some((w) => !w.done) && guard++ < 100) {
    const w = pick(ws.filter((x) => !x.done));
    if (!w.staged) {
      const cur = rowsAt(s, 'current');
      const have = new Set(cur.map((r) => r['txn'] as string));
      const free = UNIVERSE.filter((k) => !have.has(k));
      const kind = pick(['append', 'update', 'delete', 'merge', 'compact'] as const);
      const bv = s.meta.current ?? 1;
      let changes: TableWriteRequest['changes'] = [];
      if (kind === 'append' && free.length > 0) changes = [ins(row(pick(free), 1 + Math.floor(rnd() * 99)))];
      else if (kind === 'update' && cur.length > 0) changes = [upd(pick(cur)['txn'] as string, 1 + Math.floor(rnd() * 99))];
      else if (kind === 'delete' && cur.length > 1) changes = [del(pick(cur)['txn'] as string)];
      else if (kind === 'compact') changes = [];
      else if (kind === 'merge') changes = [upd(pick(UNIVERSE), 1 + Math.floor(rnd() * 99)), ...(free.length > 0 ? [ins(row(pick(free), 5))] : [])];
      const st = stage(s, reqOf({ kind: kind === 'append' && changes.length === 0 ? 'update' : kind, baseVersion: bv, writerId: w.id, policy: w.policy, changes }), testIO);
      s = st.state;
      w.handle = st.handle; w.baseVersion = bv; w.staged = true;
      if (st.handle.status !== 'staged') w.done = true;
    } else {
      const p = publish(s, w.handle!);
      s = p.state; w.done = true;
      if (p.outcome.status === 'committed') commits.push({ id: p.outcome.versionId, base: w.baseVersion, retries: p.outcome.retries });
    }
  }
  const diffs = new Map(commits.map((c) => [c.id, actualDiff(s, c.id)]));
  for (const c of commits) {
    const d = diffs.get(c.id)!;
    const fp = d.v.footprint;
    const wk = new Set(fp.writeKeys), ik = new Set(fp.insertKeys), rf = new Set(fp.removedFiles);
    for (const k of d.written) if (!wk.has(key(k))) violations.push(`seed ${seed} V${c.id}: clave modificada ${k} ausente de la huella guardada`);
    for (const k of d.inserted) if (!ik.has(key(k))) violations.push(`seed ${seed} V${c.id}: clave insertada ${k} ausente de la huella guardada`);
    for (const p of d.removed) if (!rf.has(p)) violations.push(`seed ${seed} V${c.id}: archivo retirado ${p} ausente de la huella guardada`);
    // oráculo: un commit no puede solaparse con lo que REALMENTE cambiaron las versiones intercaladas (A5)
    // Solo las claves que el escritor conocía en su base: una actualización «ciega» de una clave que aparece después (merge/upsert) no declara intención sobre ella.
    const baseKeys = keysOf(rowsAt(s, c.base));
    const mine = new Set(d.written.filter((k) => baseKeys.has(k)));
    for (const other of commits) {
      if (other.id <= c.base || other.id >= c.id) continue;
      const od = diffs.get(other.id)!;
      const touched = new Set([...od.written, ...od.inserted]);
      const overlap = [...mine].filter((k) => touched.has(k));
      if (overlap.length > 0 && c.retries > 0) violations.push(`seed ${seed} V${c.id} (base V${c.base}) pisa ${overlap.join(',')} cambiadas por V${other.id}`);
    }
  }
  // oráculo serial: aplicar en orden de versión lo realmente cambiado reproduce el estado final
  const model = keysOf(rowsAt(s, 1));
  for (const c of commits.slice().sort((a, b) => a.id - b.id)) {
    const d = diffs.get(c.id)!;
    const after = keysOf(rowsAt(s, c.id));
    for (const k of d.written) { if (after.has(k)) model.set(k, after.get(k)!); else model.delete(k); }
    for (const k of d.inserted) model.set(k, after.get(k)!);
  }
  const final = keysOf(rowsAt(s, 'current'));
  if (JSON.stringify([...model].sort()) !== JSON.stringify([...final].sort())) violations.push(`seed ${seed}: el estado final no coincide con la aplicación serial`);
  return violations;
}

describe('R2-02 · fuzz de intercalados con varios escritores (huella guardada = huella real; oráculo serial)', () => {
  const SEEDS = Array.from({ length: 240 }, (_, i) => 1000 + i * 7);
  it('240 casos con semillas fijas: sin violaciones', () => {
    const bad = SEEDS.flatMap((sd) => fuzzCase(sd));
    expect(bad.slice(0, 5)).toEqual([]);
  });
  it('prueba de mutación: con la huella obsoleta tras el rebase el fuzz detecta violaciones', () => {
    const bad = SEEDS.flatMap((sd) => fuzzCase(sd, { keepStaleFootprintOnRebase: true }));
    expect(bad.length).toBeGreaterThan(0);
  });
});

describe('R2-07 · publish valida la tabla del handle y no publica dos veces', () => {
  it('un handle de otra tabla se rechaza', () => {
    const s = base();
    const st = stage(s, reqOf({ kind: 'append', baseVersion: 1, changes: [ins(T008)] }), testIO);
    const other = mk({});
    const otherState = { ...other, meta: { ...other.meta, tableId: 'otra' } };
    const r = publish(otherState, st.handle);
    expect(r.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
    expect(r.state.meta.current).toBe(other.meta.current);
  });
  it('un handle ya publicado no se publica otra vez (no duplica la versión)', () => {
    const s = base();
    const st = stage(s, reqOf({ kind: 'update', baseVersion: 1, policy: 'retry', changes: [upd('T001', 5)] }), testIO);
    const p1 = publish(st.state, st.handle);
    expect(p1.outcome.status).toBe('committed');
    const p2 = publish(p1.state, st.handle);
    expect(p2.outcome).toMatchObject({ status: 'aborted', reason: 'invariant' });
    expect(p2.state.meta.current).toBe(2);
    expect(p2.state.meta.versions.length).toBe(p1.state.meta.versions.length);
  });
});
void TABLE; void VENTAS;
