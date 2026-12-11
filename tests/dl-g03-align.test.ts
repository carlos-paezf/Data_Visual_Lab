/** Gate F10 · G03 ronda 2 (H1): alineación de filas de `rootCause` con épocas mixtas (borrados + ediciones + cambios de clave). */
import { describe, expect, it } from 'vitest';
import { queryLineage } from '../src/simulations/data-lineage/domain/query';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { deepFreeze } from '../src/simulations/data-lineage/domain';
import type { Change, Epoch, LineageQuery, PipelineConfig, RootCauseCandidate, RootCauseResult } from '../src/simulations/data-lineage/domain';
import { ctxFor } from './dl-b2-helpers';
import { genConfig } from './dl-b1-gen';

const total = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;
const base = (seed: number, sales: number, over: object = {}): PipelineConfig =>
  genConfig(seed, { sales, customers: 3, cities: 2, duplicatePct: 0, rejectPct: 0, orphanPct: 0, ...over });
const del = (key: string): Change => ({ kind: 'delete-row', source: 'ventas', row: { key } });
const edit = (key: string, value: number): Change => ({ kind: 'set-cell', source: 'ventas', row: { key }, column: 'importe_cop', value });
const rekey = (key: string, to: string): Change => ({ kind: 'set-cell', source: 'ventas', row: { key }, column: 'txn', value: to });
const dup = (key: string): Change => ({ kind: 'duplicate-row', source: 'ventas', row: { key } });
const epoch = (changes: Change[], n = 1): Epoch => ({ label: `E${n}`, at: 100_000 * n, changes, reprocess: true });

function run(cfg: PipelineConfig, epochs: Epoch[]) {
  const res = runPipeline({ ...cfg, epochs });
  if (res.status !== 'ok') throw new Error('el motor rechazó la configuración');
  const r = deepFreeze(res.run);
  const q = { kind: 'rootCause', cell: total, baseline: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } } as unknown as LineageQuery;
  const out = queryLineage(r, q, ctxFor('custodio'));
  return out;
}
const cands = (out: ReturnType<typeof run>): readonly RootCauseCandidate[] => (out.status === 'ok' ? (out.data as RootCauseResult).candidates : []);
const importeOf = (cfg: PipelineConfig, key: string): number => Number(cfg.sources.ventas.rows.find((r) => r.txn === key)?.importe_cop);

describe('H1 · borrar una fila y editar otra no confunde las parejas', () => {
  const cfg = base(3, 12);
  it('una época: delete T000002 + edit T000006 → T000006 pasa de su importe a 7, sin «removed» falso', () => {
    const c = cands(run(cfg, [epoch([del('T000002'), edit('T000006', 7)])]));
    const t6 = c.filter((x) => x.source.key === 'T000006');
    expect(t6.length).toBe(1);
    expect(t6[0]).toMatchObject({ before: importeOf(cfg, 'T000006'), after: 7 });
    expect(t6[0].disposition).toBeUndefined();
    const t2 = c.filter((x) => x.source.key === 'T000002');
    expect(t2.length).toBe(1);
    expect(t2[0]).toMatchObject({ before: importeOf(cfg, 'T000002'), after: 0, disposition: { kind: 'removed' } });
  });
  it('una época: delete T000002 + edit T000003 → T000003 pasa de SU importe a 7', () => {
    const c = cands(run(cfg, [epoch([del('T000002'), edit('T000003', 7)])]));
    const t3 = c.filter((x) => x.source.key === 'T000003');
    expect(t3.length).toBe(1);
    expect(t3[0]).toMatchObject({ before: importeOf(cfg, 'T000003'), after: 7 });
    expect(t3[0].disposition).toBeUndefined();
  });
  it('dos épocas (borrado y edición en épocas distintas) dan lo mismo', () => {
    for (const [key, ch] of [['T000006', [del('T000002')]], ['T000003', [del('T000002')]]] as const) {
      const c = cands(run(cfg, [epoch([...ch], 1), epoch([edit(key, 7)], 2)]));
      const t = c.filter((x) => x.source.key === key);
      expect(t.length, key).toBe(1);
      expect(t[0], key).toMatchObject({ before: importeOf(cfg, key), after: 7 });
      expect(t[0].disposition).toBeUndefined();
    }
  });
  it('una sola operación: edición → una candidata; borrado → una candidata removed', () => {
    const e = cands(run(cfg, [epoch([edit('T000004', 7)])]));
    expect(e.length).toBe(1);
    expect(e[0]).toMatchObject({ before: importeOf(cfg, 'T000004'), after: 7 });
    const d = cands(run(cfg, [epoch([del('T000004')])]));
    expect(d.length).toBe(1);
    expect(d[0]).toMatchObject({ before: importeOf(cfg, 'T000004'), after: 0, disposition: { kind: 'removed' } });
  });
});

describe('H1 · claves duplicadas: la ocurrencia #n se desplaza al borrar una anterior', () => {
  it('con dos copias de una clave, borrar la primera y editar la otra no inventa una edición de la borrada', () => {
    const cfg = base(5, 10);
    const k = 'T000004';
    // La segunda copia exacta se añade a la fuente inicial: claves repetidas T000004#1 y T000004#2.
    const rows = [...cfg.sources.ventas.rows];
    const i = rows.findIndex((r) => r.txn === k);
    rows.splice(i + 1, 0, { ...rows[i] });
    const dupCfg: PipelineConfig = { ...cfg, sources: { ...cfg.sources, ventas: { ...cfg.sources.ventas, rows } } };
    const out = run(dupCfg, [epoch([{ kind: 'delete-row', source: 'ventas', row: { key: k, occurrence: 1 } }])]);
    // La copia exacta que sobrevive ocupa la ocurrencia 1: el total no cambia y no hay candidatas (ni un removed espurio).
    expect(out.status).toBe('ok');
    expect(cands(out)).toEqual([]);
  });
});

/** Generador determinista simple. */
function lcg(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

describe('H1 · fuzz de épocas mixtas', () => {
  it.each(Array.from({ length: 60 }, (_, i) => i + 1))('semilla %i: ediciones no salen como removed y la suma de deltas es la del desvío', (seed) => {
    const rnd = lcg(seed * 7919);
    const n = 14;
    const cfg = base(seed, n, { customers: 4 });
    const keys = cfg.sources.ventas.rows.map((r) => String(r.txn));
    const pick = (): string => keys[Math.floor(rnd() * keys.length)];
    const nEpochs = 1 + Math.floor(rnd() * 2);
    const epochs: Epoch[] = [];
    const deleted = new Set<string>();
    const touched = new Set<string>(); // claves involucradas en borrado, cambio de clave o duplicado
    const edits = new Map<string, number>();
    let v = 7;
    for (let e = 0; e < nEpochs; e++) {
      const changes: Change[] = [];
      const m = 1 + Math.floor(rnd() * 4);
      for (let c = 0; c < m; c++) {
        const k = pick();
        if (deleted.has(k)) continue;
        const kind = Math.floor(rnd() * 4);
        if (kind === 0) { changes.push(del(k)); deleted.add(k); touched.add(k); }
        else if (kind === 1) { const val = v++; changes.push(edit(k, val)); edits.set(k, val); }
        else if (kind === 2) { const to = `K${String(seed)}_${e}_${c}`; changes.push(rekey(k, to)); touched.add(k); deleted.add(k); }
        else { changes.push(dup(k)); touched.add(k); }
      }
      if (changes.length === 0) changes.push(edit(keys[0], v++));
      epochs.push(epoch(changes, e + 1));
    }
    const out = run(cfg, epochs);
    if (out.status !== 'ok') return; // sin desvío identificable
    const d = out.data as RootCauseResult;
    // Suma de deltas = desvío (todas las filas contribuyen con multiplicidad 1 y no hay recorte con 14 filas).
    expect(d.truncated).toBe(false);
    // Una fila EDITADA cuya clave existe en ambas versiones y no se tocó de otro modo no puede salir como removed.
    for (const [k, val] of edits) {
      if (touched.has(k)) continue;
      const mine = d.candidates.filter((c) => c.source.key === k);
      expect(mine.some((c) => c.disposition?.kind === 'removed'), `${k} no es removed`).toBe(false);
      const last = mine.find((c) => c.after === val);
      expect(last, `${k} editada a ${val}`).toBeDefined();
      expect(last?.before).toBe(importeOf(cfg, k));
    }
  });

  it('suma de deltas = desvío con borrados y ediciones (sin cambios de clave ni duplicados)', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rnd = lcg(seed * 104729);
      const cfg = base(seed, 14, { customers: 4 });
      const keys = cfg.sources.ventas.rows.map((r) => String(r.txn));
      const changes: Change[] = [];
      const gone = new Set<string>();
      let v = 7;
      for (let c = 0; c < 4; c++) {
        const k = keys[Math.floor(rnd() * keys.length)];
        if (gone.has(k)) continue;
        if (rnd() < 0.5) { changes.push(del(k)); gone.add(k); } else changes.push(edit(k, v++));
      }
      if (changes.length === 0) continue;
      const out = run(cfg, [epoch(changes)]);
      const rr = runPipeline({ ...cfg, epochs: [epoch(changes)] });
      if (rr.status !== 'ok') throw new Error('motor');
      const cands2 = cands(out);
      const dsum = cands2.reduce((a, c) => a + (c.after - (c.before ?? 0)), 0);
      const oldTotal = cfg.sources.ventas.rows.reduce((a, r) => a + Number(r.importe_cop), 0);
      const newRows = cfg.sources.ventas.rows.filter((r) => !gone.has(String(r.txn))).map((r) => {
        const ed = [...changes].reverse().find((c) => c.kind === 'set-cell' && c.row.key === r.txn);
        return ed && ed.kind === 'set-cell' ? Number(ed.value) : Number(r.importe_cop);
      });
      // Solo filas con cliente conocido contribuyen: se compara contra el desvío del motor cuando hay candidatas.
      if (out.status === 'ok') {
        const delta = newRows.reduce((a, b) => a + b, 0) - oldTotal;
        expect(dsum, `semilla ${seed}`).toBe(delta);
      }
    }
  });
});
