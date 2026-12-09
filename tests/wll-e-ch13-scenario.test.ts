import { describe, expect, it } from 'vitest';
import { stateAt } from '../src/simulations/warehouse-lake-lakehouse/domain';
import { S0_INITIAL_ROWS } from '../src/simulations/warehouse-lake-lakehouse/domain';
import { buildE13, E13_VARIANTS, R_T008, R_T009, R_T010, R_T011 } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e13';
import { buildAnyScenario } from '../src/simulations/warehouse-lake-lakehouse/integration';
import { compactionModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-compact';
import { queriesOf, resultOf, stateOf, totalsOf, verdictOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';

const VARIANTS = Object.keys(E13_VARIANTS) as (keyof typeof E13_VARIANTS)[];
const run = (variantId: string) => {
  const r = buildE13({ profile: 'lakehouse', variantId });
  if (r.status !== 'ok') throw new Error(r.reason);
  return r.run;
};
const end = (r: ReturnType<typeof run>) => stateOf(r, r.steps.length);
const total = (q: ReturnType<typeof queriesOf>[number]): number | null => {
  const rows = resultOf(q)?.rows ?? [];
  const v = rows.length === 1 ? Object.values(rows[0]).find((x) => typeof x === 'number') : undefined;
  return typeof v === 'number' ? v : null;
};
const byLabel = (r: ReturnType<typeof run>, text: string) => {
  const hit = queriesOf(r).find((q) => q.label.includes(text));
  if (!hit) throw new Error(`consulta «${text}»`);
  return hit;
};
const opened = (q: ReturnType<typeof queriesOf>[number]): number => totalsOf(q.operators).filesOpened;

describe('Incremento E · capítulo 13 · escenario E13-writes', () => {
  it('se registra en EXTENSION_BUILDERS y se construye con el motor real en las cuatro variantes', () => {
    for (const v of VARIANTS) {
      const r = buildAnyScenario('E13-writes', { profile: 'lakehouse', variantId: v });
      expect(r.status, v).toBe('ok');
    }
  });

  it('rechaza opciones inválidas con motivo y nunca lanza (I15)', () => {
    expect(buildE13({ profile: 'lake', variantId: 'estrategias' })).toMatchObject({ status: 'rejected' });
    expect(buildE13({ profile: 'warehouse', variantId: 'cow-vs-mor' })).toMatchObject({ status: 'rejected' });
    const unknown = buildE13({ profile: 'lakehouse', variantId: 'inexistente' });
    expect(unknown.status).toBe('rejected');
    expect(unknown.status === 'rejected' && unknown.reason).toMatch(/desconocida/);
    expect(buildE13({ profile: 'lakehouse', variantId: 'estrategias', seed: 1.5 }).status).toBe('rejected');
    expect(buildE13({ profile: 'lakehouse', variantId: 'estrategias', keyframeEvery: 0 }).status).toBe('rejected');
    expect(buildE13(null as never).status).toBe('rejected');
  });

  it('es determinista y la semilla se registra (I20)', () => {
    for (const v of VARIANTS) {
      const a = run(v), b = run(v);
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
      expect(a.seed).toBe(buildE13({ profile: 'lakehouse', variantId: v, seed: a.seed }).status === 'ok' ? a.seed : -1);
    }
    const r = buildE13({ profile: 'lakehouse', variantId: 'estrategias', seed: 7 });
    expect(r.status === 'ok' && r.run.seed).toBe(7);
  });

  it('toda consulta coincide con el oráculo independiente en las cuatro variantes (I1, I10, I21)', () => {
    for (const v of VARIANTS) {
      const qs = queriesOf(run(v));
      expect(qs.length, v).toBeGreaterThan(0);
      for (const q of qs) expect(verdictOf(q)?.kind, `${v} · ${q.label}`).toBe('equivalent');
    }
  });

  it('estrategias: append, merge, overwrite de partición y overwrite de tabla (cifras del motor, no a mano)', () => {
    const r = run('estrategias');
    const totals = queriesOf(r).map(total);
    expect(totals).toEqual([280000, 300000, 355000, 360000, 30000]);
    const ops = compactionModel(end(r)).tables[0].ops;
    expect(ops.map((o) => o.kind)).toEqual(['append', 'append', 'merge', 'overwrite', 'overwrite']);
    expect(ops.every((o) => o.status === 'committed')).toBe(true);
    const part = ops[3];
    // overwrite de partición: reemplaza solo los archivos de su partición
    expect(part.filesRemoved).toBeGreaterThanOrEqual(1);
    const table = ops[4];
    expect(table.filesRemoved).toBeGreaterThan(part.filesRemoved);
    // el overwrite de tabla deja solo sus archivos activos
    const m = compactionModel(end(r)).tables[0];
    expect(m.count.activeData).toBe(table.filesAdded);
  });

  it('cow-vs-mor: el mismo resultado lógico, distinto lugar del trabajo', () => {
    const r = run('cow-vs-mor');
    const qs = queriesOf(r);
    const upd = qs.filter((q) => q.label.startsWith('después del UPDATE'));
    const del = qs.filter((q) => q.label.startsWith('después del DELETE'));
    expect(upd.map(total)).toEqual([315000, 315000, 315000]);
    expect(del.map(total)).toEqual([240000, 240000, 240000]);
    const m = compactionModel(end(r));
    const [cow, pos, eq] = m.tables;
    expect([cow.mode, pos.mode, eq.mode]).toEqual(['cow', 'mor', 'mor']);
    const dml = (t: typeof cow) => t.ops.filter((o) => o.kind === 'update' || o.kind === 'delete');
    expect(dml(cow).every((o) => o.deleteFilesAdded === 0)).toBe(true);
    expect(dml(pos).every((o) => o.deleteFilesAdded >= 1)).toBe(true);
    expect(dml(eq).every((o) => o.deleteFilesAdded >= 1)).toBe(true);
    // CoW reescribe archivos de datos que MoR deja intactos
    expect(dml(cow).reduce((a, o) => a + o.filesRemoved, 0)).toBeGreaterThan(0);
    expect(dml(pos).reduce((a, o) => a + o.filesRemoved, 0)).toBe(0);
    // lectura combinada: solo MoR lee archivos de borrado
    expect(totalsOf(del[0].operators).deleteFilesRead).toBe(0);
    expect(totalsOf(del[1].operators).deleteFilesRead).toBeGreaterThan(0);
    expect(totalsOf(del[2].operators).deleteFilesRead).toBeGreaterThan(0);
    expect(pos.count.activeDelete).toBeGreaterThan(0);
    expect(cow.count.activeDelete).toBe(0);
  });

  it('archivos pequeños y compactación: mismo conjunto lógico (I4), menos archivos abiertos, versión anterior legible', () => {
    const r = run('archivos-pequenos');
    const before = byLabel(r, 'antes de compactar · total');
    const after = byLabel(r, 'después de compactar · total');
    const old = byLabel(r, 'versión anterior');
    expect(total(before)).toBe(total(after));
    expect(total(old)).toBe(total(before));
    expect(opened(before)).toBeGreaterThan(opened(after));
    expect(opened(old)).toBe(opened(before));
    const m = compactionModel(end(r)).tables[0];
    const compact = m.ops.find((o) => o.kind === 'compact');
    expect(compact?.status).toBe('committed');
    expect(compact!.filesRemoved).toBeGreaterThan(compact!.filesAdded);
    // los archivos antiguos siguen referenciados por la versión retenida (no se borran)
    expect(m.count.retained).toBe(compact!.filesRemoved);
    expect(m.count.activeData).toBe(1);
    // la consulta selectiva: el resultado no cambia
    expect(total(byLabel(r, 'antes de compactar · ventas'))).toBe(total(byLabel(r, 'después de compactar · ventas')));
  });

  it('fallo y limpieza: huérfanos sin cambiar la versión vigente (I6), conflicto (A5) e I13', () => {
    const r = run('fallo-y-limpieza');
    const m = compactionModel(end(r)).tables[0];
    const aborted = m.ops.filter((o) => o.status === 'aborted');
    expect(aborted.length).toBe(2);
    expect(aborted[0].reason).toMatch(/failure-before-cas/);
    expect(aborted[0].orphans).toBeGreaterThan(0);
    expect(aborted[1].reason).toMatch(/conflict/);
    // la lectura posterior al fallo ve la misma versión que antes
    const loaded = S0_INITIAL_ROWS.reduce((a, x) => a + Number(x['importe']), 0) + [R_T008, R_T009, R_T010].reduce((a, x) => a + Number(x['importe']), 0);
    expect(total(byLabel(r, 'tras el fallo'))).toBe(loaded);
    const clean = r.steps.filter((s) => s.kind === 'maintenance');
    expect(clean.length).toBe(2);
    expect(clean[0].output['deleted']).toBe(0);
    expect(Number(clean[0].output['protectedByThreshold'])).toBeGreaterThan(0);
    expect(Number(clean[1].output['deleted'])).toBeGreaterThan(0);
    expect(Number(clean[1].output['protectedByThreshold'])).toBeGreaterThan(0);
    // I13: la escritura en curso sobrevive, publica, y toda versión retenida referencia solo archivos existentes (I8)
    const st = end(r);
    const phys = new Set(Object.keys(st.physical));
    for (const id of (st.metadata['versions'] as number[])) for (const p of (st.metadata[`v${id}`] as { paths: string[] }).paths) expect(phys.has(p), `v${id} ${p}`).toBe(true);
    expect(m.ops.at(-2)).toMatchObject({ kind: 'append', status: 'committed' });
    expect(m.ops.at(-1)).toMatchObject({ kind: 'compact', status: 'committed' });
    expect(total(byLabel(r, 'tras la compactación'))).toBe(Number(total(byLabel(r, 'tras la limpieza'))) + Number(R_T011['importe']));
  });

  it('retroceder reconstruye el estado esperado (I19) y el estado es el observado en el motor', () => {
    for (const v of VARIANTS) {
      const r = run(v);
      const forward: string[] = [];
      for (let p = 0; p <= r.steps.length; p++) { const s = stateAt(r, p); expect(s.status).toBe('ok'); forward.push(JSON.stringify(s.status === 'ok' ? s.state : null)); }
      for (let p = r.steps.length; p >= 0; p--) { const s = stateAt(r, p); expect(JSON.stringify(s.status === 'ok' ? s.state : null), `${v}@${p}`).toBe(forward[p]); }
    }
  });

  it('cada paso lleva entrada, ubicación, componente, código generado, explicación y limitación', () => {
    for (const v of VARIANTS) for (const s of run(v).steps) {
      expect(s.explanation.length, `${v} ${s.id}`).toBeGreaterThan(20);
      expect(s.limitation.length).toBeGreaterThan(10);
      expect(s.codeRef.text.length).toBeGreaterThan(2);
      expect(s.component.length).toBeGreaterThan(0);
    }
  });
});
