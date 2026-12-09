import { useMemo, useSyncExternalStore } from 'react';
import { answersLocked } from '../../../shared/modes/modes';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { chapterById, variantOf, variantsOf, type Chapter, type ChapterVariant, type Facts } from '../content/chapters';
import { fmtInt } from '../content/format';
import { maskedEffect, maskedLabel } from '../content/narrative';
import {
  metricsAt, reconcileAt, stateAt,
  type LogRecord, type Metric, type Operation, type Reconciliation, type Run, type RunState, type SourceTx, type Strategy, type TargetRow,
} from '../domain';
import { expectedAt, positionAtClock, runVariant, type CdcRun, type ExpectedRows } from './scenario';
import { modes, playback, useCdc } from './store';

/** Rótulo neutro de una variante bajo el candado: el nombre («con A201 abortada») puede ser la respuesta. Coincide con el de la cabecera. */
export function variantTag(chapter: Chapter, variantId: string): string {
  const i = Math.max(0, variantsOf(chapter).findIndex((v) => v.id === variantId));
  return `Variante ${String.fromCharCode(65 + i)}`;
}

/** Modo docente del módulo y candado de evaluación. */
export function useMode() {
  const state = useSyncExternalStore(modes.subscribe, modes.getState, modes.getState);
  return { ...state, locked: answersLocked(state) };
}

export type RowCol = 'cliente' | 'importe';
export type RowMark = 'none' | 'new' | 'changed' | 'removed';

export interface PendingStmt {
  readonly lsn: number;
  readonly txId: string;
  readonly type: 'INSERT' | 'UPDATE' | 'DELETE';
  readonly key: string;
  readonly before: number | null;
  readonly after: number | null;
}

export interface SourceRowView {
  readonly key: string;
  readonly cliente: string;
  readonly importe: number;
  readonly mark: RowMark;
  readonly cols: readonly RowCol[];
  /** Cambio escrito por una transacción abierta y todavía no confirmado. */
  readonly pending: PendingStmt | null;
}
export interface TargetRowView {
  readonly key: string;
  readonly cliente: string | null;
  readonly importe: number | string | null;
  readonly rowVersion: number | null;
  readonly mark: RowMark;
  readonly cols: readonly RowCol[];
  /** Número de filas con esa clave en el destino (más de una solo con `append`). */
  readonly copies: number;
}

export interface TargetView {
  readonly id: string;
  readonly label: string;
  /** Rótulo bajo el candado (neutro si el nombre de la estrategia delata el desenlace). */
  readonly lockedLabel: string;
  readonly strategy: Strategy;
  readonly primary: boolean;
  readonly run: Run;
  readonly position: number;
  readonly state: RunState;
  readonly rows: readonly TargetRowView[];
  readonly count: number;
  readonly sum: number;
  readonly recon: Reconciliation;
  readonly metrics: readonly Metric[];
}

export interface TxView {
  readonly txId: string;
  readonly status: 'pending' | 'open' | 'committed' | 'aborted';
  readonly statements: readonly { lsn: number; text: string; applied: boolean }[];
  readonly beginLsn: number | null;
  readonly endLsn: number | null;
  readonly beginAt: number;
  readonly endAt: number;
  /** Cambio del total confirmado producido al terminar (solo si ya terminó). */
  readonly net: number | null;
}

/** Lo que se ve en un instante: función pura de (variante, posición). Ir y volver da el mismo resultado. */
export interface CdcView {
  readonly chapter: Chapter;
  readonly variant: ChapterVariant;
  readonly cr: CdcRun;
  readonly position: number;
  readonly total: number;
  /** Instante virtual (ms); `Infinity` al final de la reproducción (cada estrategia ha terminado). */
  readonly clock: number;
  readonly state: RunState;
  readonly op: Operation | null;
  readonly next: Operation | null;
  readonly sourceRows: readonly SourceRowView[];
  readonly openTx: readonly { txId: string; statements: readonly PendingStmt[] }[];
  readonly log: readonly LogRecord[];
  readonly targets: readonly TargetView[];
  readonly primary: TargetView;
  readonly txs: readonly TxView[];
  readonly facts: Facts;
  /** Estado esperado del oráculo en el instante de la vista (independiente del motor). */
  readonly expected: ExpectedRows;
  readonly changes: { readonly before: string; readonly after: string; readonly label: string }[];
}

const colsOf = (a: { cliente: string | null; importe: number | string | null } | undefined, b: { cliente: string | null; importe: number | string | null } | undefined): RowCol[] => {
  if (!a || !b) return ['cliente', 'importe'];
  const cols: RowCol[] = [];
  if (a.cliente !== b.cliente) cols.push('cliente');
  if (a.importe !== b.importe) cols.push('importe');
  return cols;
};

const sameRows = (a: readonly TargetRow[] | undefined, b: readonly TargetRow[] | undefined): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function targetRows(prev: RunState | null, cur: RunState, withGhosts: boolean): TargetRowView[] {
  const out: TargetRowView[] = [];
  const keys = Object.keys(cur.target.rows).sort();
  for (const key of keys) {
    const list = cur.target.rows[key];
    const before = prev?.target.rows[key];
    const changed = prev !== null && !sameRows(before, list);
    list.forEach((r, i) => {
      const old = before?.[i];
      out.push({
        key, cliente: r.cliente, importe: r.importe, rowVersion: r.rowVersion, copies: list.length,
        mark: !changed ? 'none' : before === undefined || before.length === 0 ? 'new' : 'changed',
        cols: !changed ? [] : old ? colsOf(old, r) : ['cliente', 'importe'],
      });
    });
  }
  if (withGhosts && prev) {
    for (const key of Object.keys(prev.target.rows)) {
      if (cur.target.rows[key] !== undefined) continue;
      const r = prev.target.rows[key][0];
      out.push({ key, cliente: r.cliente, importe: r.importe, rowVersion: r.rowVersion, copies: 1, mark: 'removed', cols: ['cliente', 'importe'] });
    }
    out.sort((a, b) => a.key.localeCompare(b.key));
  }
  return out;
}

/** Cambios escritos por transacciones abiertas (BEGIN leído y sin COMMIT ni ROLLBACK), derivados del log hasta la última posición. */
function openTransactions(log: readonly LogRecord[], lastLsn: number): { txId: string; statements: PendingStmt[] }[] {
  const open = new Map<string, PendingStmt[]>();
  for (const r of log) {
    if (r.lsn > lastLsn) break;
    if (r.type === 'BEGIN') open.set(r.txId, []);
    else if (r.type === 'COMMIT' || r.type === 'ROLLBACK') open.delete(r.txId);
    else open.get(r.txId)?.push({ lsn: r.lsn, txId: r.txId, type: r.type, key: r.key as string, before: r.before?.importe ?? null, after: r.after?.importe ?? null });
  }
  return [...open.entries()].map(([txId, statements]) => ({ txId, statements }));
}

function statementText(r: Pick<LogRecord, 'type' | 'key' | 'before' | 'after'>): string {
  if (r.type === 'INSERT') return `INSERT ${r.key} · ${r.after?.cliente} · ${fmtInt(r.after?.importe ?? 0)}`;
  if (r.type === 'UPDATE') return `UPDATE ${r.key} · importe ${fmtInt(r.before?.importe ?? 0)} → ${fmtInt(r.after?.importe ?? 0)}`;
  return `DELETE ${r.key} · ${fmtInt(r.before?.importe ?? 0)}`;
}

function txViews(cr: CdcRun, lastLsn: number, netOf: Readonly<Record<string, number>>): TxView[] {
  const log = cr.primary.run.log;
  const out: TxView[] = [];
  const ordered = [...cr.script.transactions].sort((a, b) => a.statements[0].at - b.statements[0].at || a.endAt - b.endAt);
  for (const t of ordered as readonly SourceTx[]) {
    const recs = log.filter((r) => r.txId === t.txId);
    const begin = recs.find((r) => r.type === 'BEGIN');
    const end = recs.find((r) => r.type === 'COMMIT' || r.type === 'ROLLBACK');
    const began = begin !== undefined && begin.lsn <= lastLsn;
    const ended = end !== undefined && end.lsn <= lastLsn;
    out.push({
      txId: t.txId,
      status: !began ? 'pending' : !ended ? 'open' : end?.type === 'COMMIT' ? 'committed' : 'aborted',
      statements: recs.filter((r) => r.type === 'INSERT' || r.type === 'UPDATE' || r.type === 'DELETE').map((r) => ({ lsn: r.lsn, text: statementText(r), applied: r.lsn <= lastLsn })),
      beginLsn: begin?.lsn ?? null, endLsn: end?.lsn ?? null, beginAt: t.statements[0].at, endAt: t.endAt,
      net: ended && end?.type === 'COMMIT' ? netOf[t.txId] ?? 0 : ended ? 0 : null,
    });
  }
  return out;
}

const clockOf = (run: Run, position: number): number => (position <= 0 ? 0 : position >= run.operations.length ? Number.POSITIVE_INFINITY : run.operations[position - 1].at);

function buildTarget(cr: CdcRun, i: number, position: number, clock: number, activeIsPrimary: boolean): TargetView {
  const sr = cr.strategies[i];
  const run = sr.run;
  const isPrimary = sr === cr.primary;
  const pos = isPrimary ? position : position <= 0 ? 0 : position >= cr.primary.run.operations.length ? run.operations.length : positionAtClock(run, clock);
  const state = stateAt(run, pos);
  const prev = pos > 0 && (isPrimary || activeIsPrimary) ? stateAt(run, pos - 1) : null;
  const at = Number.isFinite(clock) ? Math.min(clock, run.cut.at) : run.cut.at;
  const exp = expectedAt(cr.script, at);
  const rows = targetRows(prev, state, true);
  return {
    id: sr.spec.id, label: sr.spec.label, lockedLabel: sr.spec.lockedLabel ?? sr.spec.label, strategy: run.config?.strategy ?? 'full-load', primary: isPrimary, run, position: pos, state, rows,
    count: Object.values(state.target.rows).reduce((n, l) => n + l.length, 0),
    sum: Object.values(state.target.rows).reduce((n, l) => n + l.reduce((m, r) => m + (typeof r.importe === 'number' ? r.importe : 0), 0), 0),
    recon: reconcileAt(run, pos, exp), metrics: metricsAt(run, pos, exp),
  };
}

export function viewAt(chapter: Chapter, variantId: string | null, position: number): CdcView {
  const variant = variantOf(chapter, variantId);
  const cr = runVariant(variant);
  const run = cr.primary.run;
  const total = run.operations.length;
  const at = Number.isFinite(position) ? Math.max(0, Math.min(total, Math.round(position))) : 0;
  const clock = clockOf(run, at);
  const state = stateAt(run, at);
  const prevState = at > 0 ? stateAt(run, at - 1) : null;
  const op = at > 0 ? run.operations[at - 1] : null;
  const next = at < total ? run.operations[at] : null;
  const targets = cr.strategies.map((_, i) => buildTarget(cr, i, at, clock, true));
  const primary = targets[cr.strategies.indexOf(cr.primary)];

  const open = openTransactions(run.log, state.source.lastLsn);
  const pendingByKey = new Map<string, PendingStmt>();
  for (const t of open) for (const s of t.statements) pendingByKey.set(s.key, s);
  const sourceRows: SourceRowView[] = [];
  const keys = new Set([...Object.keys(state.source.rows), ...(prevState ? Object.keys(prevState.source.rows) : []), ...pendingByKey.keys()]);
  for (const key of [...keys].sort()) {
    const cur = state.source.rows[key];
    const old = prevState?.source.rows[key];
    const pending = pendingByKey.get(key) ?? null;
    if (cur) {
      const changed = prevState !== null && (old === undefined || old.importe !== cur.importe || old.cliente !== cur.cliente);
      sourceRows.push({ key, cliente: cur.cliente, importe: cur.importe, mark: changed ? (old === undefined ? 'new' : 'changed') : 'none', cols: changed ? colsOf(old && { cliente: old.cliente, importe: old.importe }, cur) : [], pending });
    } else if (old && prevState) {
      sourceRows.push({ key, cliente: old.cliente, importe: old.importe, mark: 'removed', cols: ['cliente', 'importe'], pending: null });
    } else if (pending && pending.type === 'INSERT') {
      sourceRows.push({ key, cliente: '', importe: pending.after ?? 0, mark: 'none', cols: [], pending });
    }
  }

  // Valores antes y después de la operación activa (de la sentencia o de la diferencia entre estados).
  const changes: { before: string; after: string; label: string }[] = [];
  if (op && prevState) {
    const rec = op.refs.lsn !== undefined && (op.kind === 'insert' || op.kind === 'update' || op.kind === 'delete') ? run.log.find((r) => r.lsn === op.refs.lsn) : undefined;
    if (rec) changes.push({ label: `${rec.key} · importe (sin confirmar)`, before: rec.before ? fmtInt(rec.before.importe) : '—', after: rec.after ? fmtInt(rec.after.importe) : 'eliminada' });
    for (const k of new Set([...Object.keys(prevState.source.rows), ...Object.keys(state.source.rows)])) {
      const a = prevState.source.rows[k]; const b = state.source.rows[k];
      if (a?.importe !== b?.importe) changes.push({ label: `${k} · origen confirmado`, before: a ? fmtInt(a.importe) : '—', after: b ? fmtInt(b.importe) : 'eliminada' });
    }
    for (const k of new Set([...Object.keys(prevState.target.rows), ...Object.keys(state.target.rows)])) {
      const a = prevState.target.rows[k]; const b = state.target.rows[k];
      if (!sameRows(a, b)) changes.push({ label: `${k} · destino`, before: a?.length ? fmtInt(Number(a[0].importe)) : '—', after: b?.length ? `${fmtInt(Number(b[0].importe))}${b.length > 1 ? ` (×${b.length})` : ''}` : 'eliminada' });
    }
  }

  const lastLsn = state.source.lastLsn;
  const netByTx = cr.facts.netByTx;
  return {
    chapter, variant, cr, position: at, total, clock, state, op, next, sourceRows, openTx: open, log: run.log.filter((r) => r.lsn <= lastLsn), targets, primary,
    txs: txViews(cr, lastLsn, netByTx), facts: cr.facts, changes,
    expected: expectedAt(cr.script, Number.isFinite(clock) ? Math.min(clock, run.cut.at) : run.cut.at),
  };
}

export function useView(): CdcView {
  const chapterId = useCdc((s) => s.chapterId);
  const variantId = useCdc((s) => s.variantId);
  const snapshot = usePlaybackSnapshot(playback);
  return useMemo(() => viewAt(chapterById(chapterId), variantId, snapshot.position), [chapterId, variantId, snapshot.position]);
}

/** Descripción de una línea del instante actual (anuncio y detalle de la línea de progreso). */
export function describe(view: CdcView, hidden: ReadonlySet<string> = new Set()): string {
  if (!view.op) return 'Ejecución sin iniciar: avance para aplicar la primera operación.';
  return `Operación ${view.position} de ${view.total}: ${maskedLabel(view.op, hidden)}. ${maskedEffect(view.op, hidden)}`;
}
