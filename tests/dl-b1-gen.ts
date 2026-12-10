/**
 * Generador de configuraciones para propiedades y rendimiento del motor (B1). Determinista (`shared/random`).
 * Produce ventas con rechazadas, duplicadas (exactas y contradictorias) y huérfanas, clientes con ciudades y duplicados de
 * dimensión, y épocas con cambios VÁLIDOS (selectores que existen).
 */
import { createRng, deriveSeed } from '../src/shared/random/rng';
import type { Change, Epoch, PipelineConfig, SourceRow } from '../src/simulations/data-lineage/domain';

export interface GenParams {
  readonly sales: number;
  readonly customers: number;
  readonly cities: number;
  readonly rejectPct: number;
  readonly duplicatePct: number;
  readonly conflictingPct: number;
  readonly orphanPct: number;
  readonly dimDuplicatePct: number;
  readonly epochs: number;
  readonly policy: 'keep-first' | 'keep-last';
  readonly dimensionDedupe: boolean;
  readonly withLoss: boolean;
}

export const DEFAULT_GEN: GenParams = {
  sales: 40,
  customers: 8,
  cities: 4,
  rejectPct: 10,
  duplicatePct: 10,
  conflictingPct: 30,
  orphanPct: 8,
  dimDuplicatePct: 0,
  epochs: 0,
  policy: 'keep-first',
  dimensionDedupe: false,
  withLoss: false,
};

const pct = (r: () => number, p: number): boolean => r() * 100 < p;

export function genConfig(seed: number, over: Partial<GenParams> = {}): PipelineConfig {
  const p = { ...DEFAULT_GEN, ...over };
  const rows = createRng(deriveSeed(seed, 1));
  const dim = createRng(deriveSeed(seed, 2));
  const chg = createRng(deriveSeed(seed, 3));

  const clientes: SourceRow[] = [];
  for (let i = 1; i <= p.customers; i++) {
    clientes.push({
      cliente: `C${String(i).padStart(4, '0')}`,
      nombre: `Cliente ${i}`,
      ciudad: `Ciudad ${dim.int(1, p.cities)}`,
      segmento: dim.random() < 0.5 ? 'pyme' : 'empresa',
      documento: String(900000000 + i),
    });
  }
  const extraDim = Math.floor((p.customers * p.dimDuplicatePct) / 100);
  for (let i = 0; i < extraDim; i++) clientes.push({ ...clientes[dim.int(0, p.customers - 1)] });

  const ventas: SourceRow[] = [];
  for (let i = 0; i < p.sales; i++) {
    if (ventas.length > 0 && pct(rows.random, p.duplicatePct)) {
      const src = ventas[rows.int(0, ventas.length - 1)];
      ventas.push(pct(rows.random, p.conflictingPct) ? { ...src, importe_cop: rows.int(1, 100000) } : { ...src });
      continue;
    }
    const orphan = pct(rows.random, p.orphanPct);
    const rejected = pct(rows.random, p.rejectPct);
    ventas.push({
      txn: `T${String(i).padStart(6, '0')}`,
      cliente: orphan ? 'C9999' : `C${String(rows.int(1, p.customers)).padStart(4, '0')}`,
      importe_cop: rejected ? -rows.int(0, 5000) : rows.int(1, 100000),
      fecha: `2026-${String(rows.int(1, 12)).padStart(2, '0')}-${String(rows.int(1, 28)).padStart(2, '0')}`,
    });
  }

  const epochs: Epoch[] = [];
  for (let e = 0; e < p.epochs; e++) {
    const changes: Change[] = [];
    const n = chg.int(1, 3);
    for (let k = 0; k < n; k++) {
      const pick = ventas[chg.int(0, Math.max(0, ventas.length - 1))];
      const key = String(pick?.txn ?? 'T000000');
      const c = chg.int(0, 4);
      if (ventas.length === 0) break;
      if (c === 0) changes.push({ kind: 'set-cell', source: 'ventas', row: { key }, column: 'importe_cop', value: chg.int(1, 100000) });
      else if (c === 1) changes.push({ kind: 'duplicate-row', source: 'ventas', row: { key } });
      else if (c === 2) changes.push({ kind: 'set-rule', rule: { id: 'importe-positivo', version: 2 + e, column: 'importe_cop', min: chg.int(0, 50000), inclusive: chg.random() < 0.5 } });
      else if (c === 3 && changes.length === 0) changes.push({ kind: 'set-cell', source: 'clientes', row: { key: 'C0001' }, column: 'ciudad', value: `Ciudad ${chg.int(1, p.cities)}` });
      else changes.push({ kind: 'set-cell', source: 'ventas', row: { key }, column: 'cliente', value: `C${String(chg.int(1, p.customers)).padStart(4, '0')}` });
    }
    epochs.push({ label: `Época ${e + 1}`, at: 100_000 * (e + 1), changes, reprocess: chg.random() < 0.8 });
  }

  return {
    schemaVersion: 1,
    seed: seed >>> 0,
    sources: {
      ventas: { version: 1, loadedAt: 0, schema: ['txn', 'cliente', 'importe_cop', 'fecha'], rows: ventas },
      clientes: { version: 1, loadedAt: 0, schema: ['cliente', 'nombre', 'ciudad', 'segmento', 'documento'], rows: clientes },
    },
    rule: { id: 'importe-positivo', version: 1, column: 'importe_cop', min: 0, inclusive: false },
    epochs,
    options: {
      dedupePolicy: p.policy,
      dimensionDedupe: p.dimensionDedupe,
      catalog: { extra: [], remove: [] },
      evidenceLoss: p.withLoss ? [{ processId: 'integrate', epoch: 0 }] : [],
      emissionGaps: [],
      restrictedToGold: false,
      inference: false,
    },
  };
}

/** Modelo ingenuo e independiente del motor: gold esperado de una configuración sin épocas (ciudad → suma). */
export function naiveGold(config: PipelineConfig): Record<string, number> {
  const rule = config.rule;
  const valid = config.sources.ventas.rows.filter((r) => {
    const v = r[rule.column];
    return typeof v === 'number' && (rule.inclusive ? v >= rule.min : v > rule.min);
  });
  const chosen = new Map<string, SourceRow>();
  for (const r of valid) {
    const k = String(r.txn);
    if (config.options.dedupePolicy === 'keep-last' || !chosen.has(k)) chosen.set(k, r);
  }
  let dim = config.sources.clientes.rows;
  if (config.options.dimensionDedupe) {
    const first = new Map<string, SourceRow>();
    for (const r of dim) {
      const k = String(r.cliente);
      if (config.options.dedupePolicy === 'keep-last' || !first.has(k)) first.set(k, r);
    }
    dim = [...first.values()];
  }
  const out: Record<string, number> = {};
  for (const r of chosen.values()) {
    for (const d of dim) {
      if (d.cliente !== r.cliente) continue;
      out[String(d.ciudad)] = (out[String(d.ciudad)] ?? 0) + (r.importe_cop as number);
    }
  }
  return out;
}
