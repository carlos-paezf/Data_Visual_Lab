/**
 * Gate F10 · G03 ronda 3 (H1): `rootCause` alinea las filas de la línea base con las vigentes por IDENTIDAD FÍSICA derivada del
 * registro de operaciones de las épocas. El oráculo de esta prueba es independiente: sigue cada fila por las operaciones con su
 * propia resolución de selectores y NO importa la alineación del motor ni de las consultas.
 */
import { describe, expect, it } from 'vitest';
import { queryLineage } from '../src/simulations/data-lineage/domain/query';
import { runPipeline } from '../src/simulations/data-lineage/domain/engine';
import { deepFreeze } from '../src/simulations/data-lineage/domain';
import type { Change, Epoch, LineageQuery, PipelineConfig, PipelineRun, RootCauseResult } from '../src/simulations/data-lineage/domain';
import { ctxFor } from './dl-b2-helpers';
import { genConfig } from './dl-b1-gen';

const total = { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } as const;
const gen = (seed: number, sales: number): PipelineConfig => genConfig(seed, { sales, customers: 4, cities: 2, duplicatePct: 0, rejectPct: 0, orphanPct: 0 });

interface PRow { readonly id: number; key: string; importe: number }
/** Oráculo: lista de filas físicas de `ventas`; los selectores se resuelven en el momento de cada operación. */
class Oracle {
  rows: PRow[];
  private next = 1_000;
  constructor(cfg: PipelineConfig) {
    this.rows = cfg.sources.ventas.rows.map((r, i) => ({ id: i + 1, key: String(r.txn), importe: Number(r.importe_cop) }));
  }
  find(key: string, occurrence: number): number {
    let seen = 0;
    for (let i = 0; i < this.rows.length; i++) if (this.rows[i].key === key && ++seen === occurrence) return i;
    return -1;
  }
  occurrenceOf(i: number): number {
    return this.rows.slice(0, i + 1).filter((r) => r.key === this.rows[i].key).length;
  }
  apply(ch: Change): void {
    if (ch.kind === 'set-rule' || !('row' in ch)) return;
    const i = this.find(ch.row.key, ch.row.occurrence ?? 1);
    if (i < 0) throw new Error('selector inexistente en el oráculo');
    if (ch.kind === 'delete-row') this.rows.splice(i, 1);
    else if (ch.kind === 'duplicate-row') this.rows.push({ id: this.next++, key: this.rows[i].key, importe: this.rows[i].importe });
    else if (ch.kind === 'set-cell') {
      if (ch.column === 'txn') this.rows[i].key = String(ch.value);
      else if (ch.column === 'importe_cop') this.rows[i].importe = Number(ch.value);
    }
  }
  snapshot(): PRow[] {
    return this.rows.map((r) => ({ ...r }));
  }
}

function lcg(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

/** Épocas mixtas: borrados, ediciones de importe, cambios de clave (hacia claves existentes anteriores y posteriores, o nuevas), duplicados. */
function mixedEpochs(seed: number, cfg: PipelineConfig, extended = false): { epochs: Epoch[]; states: PRow[][] } {
  const rnd = lcg(seed);
  const o = new Oracle(cfg);
  const states: PRow[][] = [o.snapshot()];
  const epochs: Epoch[] = [];
  let val = 7;
  const nEpochs = 1 + Math.floor(rnd() * 3);
  for (let e = 0; e < nEpochs; e++) {
    const changes: Change[] = [];
    const m = 1 + Math.floor(rnd() * 4);
    for (let c = 0; c < m; c++) {
      if (o.rows.length < 4) break;
      const i = Math.floor(rnd() * o.rows.length);
      const row = { key: o.rows[i].key, occurrence: o.occurrenceOf(i) };
      const kind = Math.floor(rnd() * (extended ? 8 : 5));
      let ch: Change;
      if (kind === 0) ch = { kind: 'delete-row', source: 'ventas', row };
      else if (kind === 1) ch = { kind: 'set-cell', source: 'ventas', row, column: 'importe_cop', value: val++ };
      else if (kind === 2) ch = { kind: 'duplicate-row', source: 'ventas', row };
      else if (kind === 3) ch = { kind: 'set-cell', source: 'ventas', row, column: 'txn', value: o.rows[Math.floor(rnd() * o.rows.length)].key }; // hacia una clave existente
      else if (kind === 4) ch = { kind: 'set-cell', source: 'ventas', row, column: 'txn', value: `N${seed}_${e}_${c}` };
      else if (kind === 5) ch = { kind: 'set-cell', source: 'ventas', row, column: 'importe_cop', value: -(1 + Math.floor(rnd() * 5000)) }; // importe ≤ 0: lo rechaza la regla
      else if (kind === 6) ch = { kind: 'set-cell', source: 'ventas', row, column: 'cliente', value: 'C9999' }; // huérfana
      else ch = { kind: 'set-cell', source: 'ventas', row, column: 'importe_cop', value: 1 + Math.floor(rnd() * 90000) };
      o.apply(ch);
      changes.push(ch);
    }
    if (changes.length === 0) continue;
    epochs.push({ label: `E${e + 1}`, at: 100_000 * (epochs.length + 1), changes, reprocess: true });
    states.push(o.snapshot());
  }
  return { epochs, states };
}

function query(cfg: PipelineConfig, epochs: Epoch[]): { run: PipelineRun; data: RootCauseResult | null } {
  const res = runPipeline({ ...cfg, epochs });
  if (res.status !== 'ok') throw new Error(`el motor rechazó la configuración: ${res.reasons.join('; ')}`);
  const run = deepFreeze(res.run);
  const q = { kind: 'rootCause', cell: total, baseline: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } } as unknown as LineageQuery;
  const out = queryLineage(run, q, ctxFor('custodio'));
  return { run, data: out.status === 'ok' ? (out.data as RootCauseResult) : null };
}
const totalAt = (run: PipelineRun, which: 'first' | 'last'): number => {
  const vs = run.versions.filter((v) => v.dataset === 'ind.total_ventas').sort((a, b) => a.version - b.version);
  const v = which === 'first' ? vs[0] : vs[vs.length - 1];
  return run.tables[`ind.total_ventas@${v.version}`][0][v.schema.indexOf('total_cop')] as number;
};

/** Devuelve los incumplimientos del oráculo físico (vacío = correcto). */
function violations(cfg: PipelineConfig, epochs: Epoch[], states: PRow[][], strict = true): string[] {
  const bad: string[] = [];
  const { run, data } = query(cfg, epochs);
  const delta = totalAt(run, 'last') - totalAt(run, 'first');
  if (data === null) return delta === 0 ? [] : [`sin resultado y delta=${delta}`];
  if (delta === 0 && data.candidates.length === 0) return [];
  const base = states[0];
  const final = states[states.length - 1];
  /** Estado físico de una versión de entas: el último estado cuyo contenido (clave, importe) coincide con su tabla. */
  const stateOfVersion = (version: number): PRow[] | null => {
    const v = run.versions.find((x) => x.dataset === 'ventas.transacciones' && x.version === version);
    const t = run.tables[`ventas.transacciones@${version}`];
    if (!v || !t) return null;
    const ki = v.schema.indexOf('txn');
    const ii = v.schema.indexOf('importe_cop');
    for (let k = states.length - 1; k >= 0; k--) {
      const st = states[k];
      if (st.length === t.length && st.every((r, i) => r.key === String(t[i][ki]) && r.importe === Number(t[i][ii]))) return st;
    }
    return null;
  };
  const baseById = new Map(base.map((r) => [r.id, r]));
  const finalIds = new Set(final.map((r) => r.id));
  let sum = 0;
  for (const c of data.candidates) {
    if (c.source.dataset !== 'ventas.transacciones') continue;
    const list = c.source.version === 1 ? base : stateOfVersion(c.source.version);
    if (!list) { bad.push(`versión sin estado físico ${c.source.version}`); continue; }
    const phys = list[c.source.ordinal - 1];
    if (!phys) { bad.push(`ordinal ${c.source.ordinal} fuera de rango`); continue; }
    const b = baseById.get(phys.id);
    if (c.disposition?.kind === 'removed' && finalIds.has(phys.id)) bad.push(`«removed» falso: fila física ${phys.id} (${c.source.key}) sigue en la fuente`);
    if (c.disposition?.kind === 'unknown') bad.push(`disposición unknown en la fila física ${phys.id} (${c.source.key})`);
    if (strict && (c.before === null) !== (b === undefined)) bad.push(`before=${String(c.before)} pero la fila física ${phys.id} ${b ? 'estaba' : 'no estaba'} en la línea base`);
    else if (b && c.before !== null && c.before !== b.importe) bad.push(`before=${String(c.before)} ≠ importe físico ${b.importe} (fila ${phys.id})`);
    sum += c.after - (c.before ?? 0);
  }
  if (data.truncated) bad.push('truncado');
  if (data.alignment !== 'physical') bad.push(`alineación ${data.alignment}`);
  if (sum !== delta) bad.push(`suma de deltas ${sum} ≠ desvío ${delta}`);
  return bad;
}

describe('G03 r3 · repros P4-a y P4-b (cambio de clave hacia una clave existente + edición/borrado de la ocurrencia #2)', () => {
  const cfg = genConfig(3, { sales: 12, customers: 3, cities: 2, duplicatePct: 0, rejectPct: 0, orphanPct: 0 });
  const t = (s: string): string => `T${s.padStart(6, '0')}`;
  const second: Change[][] = [
    [{ kind: 'set-cell', source: 'ventas', row: { key: t('7'), occurrence: 2 }, column: 'importe_cop', value: 7 }],
    [{ kind: 'delete-row', source: 'ventas', row: { key: t('7'), occurrence: 2 } }],
  ];
  for (const policy of ['keep-first', 'keep-last'] as const) {
    it.each(second.map((s, i) => [i === 0 ? 'P4-a (edición)' : 'P4-b (borrado)', s] as const))(`${policy} · %s: sin «removed» falso y con el «antes» de la fila física`, (_n, s) => {
      const c2: PipelineConfig = { ...cfg, options: { ...cfg.options, dedupePolicy: policy } };
      const o = new Oracle(c2);
      const base = o.snapshot();
      const changes: Change[] = [{ kind: 'set-cell', source: 'ventas', row: { key: t('1') }, column: 'txn', value: t('7') }, ...s];
      changes.forEach((c) => o.apply(c));
      const epochs = [{ label: 'E1', at: 100_000, changes, reprocess: true }];
      expect(violations(c2, epochs, [base, o.snapshot()])).toEqual([]);
      const { data } = query(c2, epochs);
      expect(data?.candidates.some((c) => c.source.key === t('1') && c.disposition?.kind === 'removed')).toBe(false);
    });
  }
});

describe('G03 r3 · fuzz de épocas mixtas contra el oráculo físico (200 semillas)', () => {
  it('0 incumplimientos (incluidas las semillas 43, 73, 97, 117 y 142)', () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 200; seed++) {
      const cfg = gen(seed, 14);
      const { epochs, states } = mixedEpochs(seed, cfg);
      if (epochs.length === 0) continue;
      const v = violations(cfg, epochs, states);
      if (v.length > 0) failures.push(`semilla ${seed}: ${v.slice(0, 3).join(' | ')}`);
    }
    expect(failures).toEqual([]);
  });
  it('si las versiones no se derivan del registro de operaciones, cae al respaldo heurístico y lo marca', () => {
    const cfg = gen(5, 10);
    const changes: Change[] = [{ kind: 'delete-row', source: 'ventas', row: { key: 'T000002' } }];
    const { run, data } = query(cfg, [{ label: 'E1', at: 100_000, changes, reprocess: true }]);
    expect(data?.alignment).toBe('physical');
    // Un registro cuya configuración ya no explica las versiones (no es prefijo): sin identidad física.
    const tampered = { ...run, config: { ...run.config, epochs: [] } } as PipelineRun;
    const q = { kind: 'rootCause', cell: total, baseline: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } } as unknown as LineageQuery;
    const out = queryLineage(tampered, q, ctxFor('custodio'));
    expect(out.status).toBe('ok');
    if (out.status === 'ok') {
      const d = out.data as RootCauseResult;
      expect(d.alignment).toBe('heuristic');
      expect(d.candidates.length).toBeGreaterThan(0);
    }
  });
});

describe('G03 r4 · rechazos, huérfanas y épocas que cambian la fuente sin cambiar gold', () => {
  const genRej = (seed: number): PipelineConfig => genConfig(seed, { sales: 14, customers: 4, cities: 2, duplicatePct: 0, rejectPct: 12, orphanPct: 10 });
  const t = (n: number): string => `T${String(n).padStart(6, '0')}`;

  it('fuzz ampliado (200 semillas): sin «removed» falsos, «antes» físico, suma de deltas y ninguna disposición unknown', () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 200; seed++) {
      const cfg = genRej(seed);
      const { epochs, states } = mixedEpochs(seed, cfg, true);
      if (epochs.length === 0) continue;
      const v = violations(cfg, epochs, states, false);
      if (v.length > 0) failures.push(`semilla ${seed}: ${v.slice(0, 3).join(' | ')}`);
    }
    expect(failures).toEqual([]);
  });

  it('N1: una fila editada a importe ≤ 0 sigue «rejected» aunque una época posterior cambie la fuente sin cambiar gold', () => {
    const cfg = genConfig(3, { sales: 12, customers: 3, cities: 2, duplicatePct: 0, rejectPct: 0, orphanPct: 0 });
    const before = Number(cfg.sources.ventas.rows.find((r) => r.txn === t(4))?.importe_cop);
    const epochs: Epoch[] = [
      { label: 'E1', at: 100_000, reprocess: true, changes: [{ kind: 'set-cell', source: 'ventas', row: { key: t(4) }, column: 'importe_cop', value: -3 }] },
      { label: 'E2', at: 200_000, reprocess: true, changes: [{ kind: 'duplicate-row', source: 'ventas', row: { key: t(1) } }] },
    ];
    const { data } = query(cfg, epochs);
    const c = data?.candidates.find((x) => x.source.key === t(4));
    expect(c).toMatchObject({ before, after: 0, disposition: { kind: 'rejected', ruleId: 'importe-positivo', ruleVersion: 1 } });
    expect(data?.candidates.some((x) => x.disposition?.kind === 'unknown')).toBe(false);
    expect(data?.alignment).toBe('physical');
  });

  it('N2: una versión se asocia al estado de la época que la creó, no al de una época posterior de igual contenido', () => {
    const cfg = genConfig(5, { sales: 10, customers: 3, cities: 2, duplicatePct: 0, rejectPct: 0, orphanPct: 0 });
    const last = cfg.sources.ventas.rows[9];
    // E1 borra T000003 (v2). E2 borra la última fila y la repone con una copia (con override): contenido idéntico, sin versión nueva (A7) y con otro id físico.
    const epochs: Epoch[] = [
      { label: 'E1', at: 100_000, reprocess: true, changes: [{ kind: 'delete-row', source: 'ventas', row: { key: t(3) } }] },
      { label: 'E2', at: 200_000, reprocess: true, changes: [{ kind: 'delete-row', source: 'ventas', row: { key: String(last.txn) } }, { kind: 'duplicate-row', source: 'ventas', row: { key: t(1) }, override: { txn: last.txn, cliente: last.cliente, importe_cop: last.importe_cop, fecha: last.fecha } }] },
    ];
    const { run, data } = query(cfg, epochs);
    expect(run.versions.filter((v) => v.dataset === 'ventas.transacciones').length).toBe(2); // sin versión 3
    expect(data?.candidates.map((c) => [c.source.key, c.disposition?.kind ?? null])).toEqual([[t(3), 'removed']]);
  });

  it.todo('N3 (limitación conocida, fuera del gate F10; ver limitaciones.md): con clientes duplicados sin deduplicar, el «antes» de una candidata ausente multiplica por la multiplicidad del join (semilla 604: 116658, no 58329) y la suma de deltas cuadra');
});