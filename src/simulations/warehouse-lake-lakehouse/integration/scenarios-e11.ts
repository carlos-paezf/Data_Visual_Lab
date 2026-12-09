/**
 * `E11-concurrency` (capítulo 11): dos escritores (A y B) y lectores sobre la misma tabla Lakehouse. A y B parten de la misma versión base (V1);
 * A publica primero; la política de B (`abort`, `retry`, `fail-on-any`) y lo que tocan decide el resultado, según las reglas de conflicto del
 * Apéndice A5 que evalúa el motor real (`publish`). El resultado final se compara SIEMPRE con el oráculo independiente.
 *
 * Variantes (perfil Lakehouse; V1 = T001/T002 en un archivo y T003/T007 en otro):
 *  - `abort-disjuntas` / `retry-disjuntas` / `fail-on-any-disjuntas`: A actualiza T001 y B actualiza T003 (claves y archivos disjuntos): solo la política difiere.
 *  - `retry-misma-clave`: ambos actualizan T001 → conflicto por CLAVE.
 *  - `retry-mismo-archivo`: A actualiza T001 y B actualiza T002 (claves distintas, mismo archivo, Copy-on-Write) → conflicto por ARCHIVO.
 *  - `retry-appends-misma-clave`: ambos insertan T008; el rebase de `retry` revalida y aborta por invariante.
 */
import type { ConflictPolicy, ProfileId, RowChange } from '../domain/contract';
import type { HistoryEntry } from '../domain/reference';
import type { TableWriteRequest } from '../domain/table';
import { done, prepare, reqOf } from './scenarios-d-a-kit';
import type { EBuilders } from './scenarios-e';
import { addActor, beginWrite, publishWrite, readerQuery, readerStart, startHarness } from './scenarios-e10';
import type { RunResult, ScenarioOptions } from './scenarios-run';
import { FACT, guard } from './scenarios-run';

const upd = (txn: string, importe: number): RowChange => ({ op: 'update', key: [txn], set: { importe } });
const ins = (txn: string, importe: number): RowChange => ({ op: 'insert', row: { txn, cliente: 'C01', importe, fecha: '2026-12-04' } });

interface Plan {
  readonly policy: ConflictPolicy;
  readonly kind: 'update' | 'append';
  readonly a: readonly RowChange[];
  readonly b: readonly RowChange[];
  readonly aText: string;
  readonly bText: string;
  readonly note: string;
}

/** Entradas del escenario (qué hace cada escritor): no son resultados. */
export const E11_PLANS: Readonly<Record<string, Plan>> = {
  'abort-disjuntas': { policy: 'abort', kind: 'update', a: [upd('T001', 110000)], b: [upd('T003', 80000)], aText: 'actualiza T001', bText: 'actualiza T003', note: 'claves y archivos disjuntos con política abort' },
  'retry-disjuntas': { policy: 'retry', kind: 'update', a: [upd('T001', 110000)], b: [upd('T003', 80000)], aText: 'actualiza T001', bText: 'actualiza T003', note: 'claves y archivos disjuntos con política retry' },
  'fail-on-any-disjuntas': { policy: 'fail-on-any', kind: 'update', a: [upd('T001', 110000)], b: [upd('T003', 80000)], aText: 'actualiza T001', bText: 'actualiza T003', note: 'claves y archivos disjuntos con política fail-on-any' },
  'retry-misma-clave': { policy: 'retry', kind: 'update', a: [upd('T001', 110000)], b: [upd('T001', 90000)], aText: 'actualiza T001', bText: 'actualiza también T001', note: 'la misma clave con política retry' },
  'retry-mismo-archivo': { policy: 'retry', kind: 'update', a: [upd('T001', 110000)], b: [upd('T002', 65000)], aText: 'actualiza T001', bText: 'actualiza T002 (otro registro del mismo archivo)', note: 'claves distintas en el mismo archivo con política retry' },
  'retry-appends-misma-clave': { policy: 'retry', kind: 'append', a: [ins('T008', 20000)], b: [ins('T008', 35000)], aText: 'inserta T008', bText: 'inserta también T008', note: 'dos inserciones de la misma clave con política retry' },
};
export const E11_VARIANTS: Readonly<Record<string, ProfileId>> = Object.fromEntries(Object.keys(E11_PLANS).map((k) => [k, 'lakehouse' as ProfileId]));

export function buildE11(opts: ScenarioOptions): RunResult {
  return guard(() => {
    const p = prepare(opts, E11_VARIANTS);
    if (typeof p === 'string') return { status: 'rejected', reason: p };
    const plan = E11_PLANS[p.variant];
    const h = startHarness(opts, 'E11-concurrency', p.seed, p.variant);
    if (typeof h === 'string') return { status: 'rejected', reason: h };
    addActor(h, { id: 'A', label: 'Escritor A', role: 'writer', what: plan.aText });
    addActor(h, { id: 'B', label: `Escritor B (${plan.policy})`, role: 'writer', what: plan.bText });
    addActor(h, { id: 'R', label: 'Lector R (snapshot fijo)', role: 'reader', what: 'fija su snapshot al empezar' });
    addActor(h, { id: 'R2', label: 'Lector R2 (al final)', role: 'reader', what: 'lee la versión vigente al terminar' });
    const base = h.box.st.meta.current ?? 0;
    const snap = readerStart(h, 'R', 'current', 'R · fijar el snapshot');
    const reqA: TableWriteRequest = reqOf(FACT, 'A', base, plan.kind, plan.a, { policy: 'abort' });
    const reqB: TableWriteRequest = reqOf(FACT, 'B', base, plan.kind, plan.b, { policy: plan.policy });
    const hA = beginWrite(h, 'A', reqA, `A · ${plan.aText}`);
    const hB = beginWrite(h, 'B', reqB, `B · ${plan.bText}`);
    readerQuery(h, 'lector R · snapshot fijo · con A y B escribiendo', snap, [], snap);
    const outA = publishWrite(h, 'A', hA, 'A · publicar');
    if (outA.status !== 'committed') return { status: 'rejected', reason: 'A publica primero y debía confirmar' };
    const outB = publishWrite(h, 'B', hB, 'B · publicar');
    readerQuery(h, 'lector R · snapshot fijo · tras los intentos de A y B', snap, [], snap);
    const entries: HistoryEntry[] = [{ kind: 'data', changes: plan.a }, ...(outB.status === 'committed' ? [{ kind: 'data' as const, changes: plan.b }] : [])];
    const finalV = h.box.st.meta.current ?? 0;
    readerStart(h, 'R2', 'current', 'R2 · empezar a leer');
    readerQuery(h, 'lector R2 · versión vigente al terminar', 'current', entries, finalV);
    return done(h.s);
  });
}

export const E_BUILDERS_11: EBuilders = { 'E11-concurrency': buildE11 };
