import type { IncrementalCfg, TargetRow } from './types';
import type { CommittedChange, SourceTimeline } from './source';
import { TargetModel } from './target';
import type { PendingOp } from './ops';
import { lastAppliedOf, manualEditOp, mkOp, toTargetRow } from './ops';

type Cursor = number | [number, string];

interface ViewRow {
  key: string;
  txn: string;
  cliente: string;
  importe: number;
  updated_at: number;
  row_version: number;
  change_seq: number;
  deleted: boolean;
  tombstone: boolean;
  commitLsn: number;
  commitAt: number;
}

function cmpCursor(a: Cursor, b: Cursor): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const x = a as [number, string];
  const y = b as [number, string];
  return x[0] !== y[0] ? x[0] - y[0] : x[1] < y[1] ? -1 : x[1] > y[1] ? 1 : 0;
}

const showCursor = (c: Cursor | null): number | string | null => (c === null ? null : typeof c === 'number' ? c : `${c[0]}|${c[1]}`);

/** Instantes de extracción por defecto (A4): 500 y `endAt + 500` tras cada transacción confirmada. */
export function defaultSchedule(tl: SourceTimeline): number[] {
  const ts = new Set<number>([500]);
  for (const t of tl.txs) if (t.commitLsn !== null && t.commitLsn <= tl.cutLsn) ts.add(t.endAt + 500);
  return [...ts].sort((a, b) => a - b);
}

/** Aplicador de cambios confirmados a la «tabla visible» del origen (con borrado lógico o tabla de tombstones). */
class Table {
  readonly rows = new Map<string, ViewRow>();
  readonly aux: ViewRow[] = [];
  private ptr = 0;
  constructor(
    private readonly tl: SourceTimeline,
    private readonly cfg: Pick<IncrementalCfg, 'deleteHandling'> & { appSkips: ReadonlySet<string> },
  ) {
    for (const r of tl.initialRows) this.rows.set(r.txn, { ...r, key: r.txn, deleted: false, tombstone: false, commitLsn: 0, commitAt: 0 });
  }
  advance(t: number): void {
    const ch = this.tl.changes;
    while (this.ptr < ch.length && ch[this.ptr].commitAt <= t) this.apply(ch[this.ptr++]);
  }
  private apply(c: CommittedChange): void {
    if (c.op === 'delete') {
      const b = c.before as NonNullable<CommittedChange['before']>;
      if (this.cfg.deleteHandling === 'soft-delete') {
        const touched = this.cfg.appSkips.has(c.txId) ? b.updated_at : c.touchedAt;
        this.rows.set(c.key, { ...b, key: c.key, updated_at: touched, row_version: b.row_version + 1, change_seq: c.changeSeq, deleted: true, tombstone: false, commitLsn: c.commitLsn, commitAt: c.commitAt });
      } else {
        this.rows.delete(c.key);
        if (this.cfg.deleteHandling === 'tombstone-table') {
          this.aux.push({ ...b, key: c.key, updated_at: c.touchedAt, change_seq: c.changeSeq, deleted: true, tombstone: true, commitLsn: c.commitLsn, commitAt: c.commitAt });
        }
      }
    } else {
      const a = c.after as NonNullable<CommittedChange['after']>;
      this.rows.set(c.key, { ...a, key: c.key, deleted: false, tombstone: false, commitLsn: c.commitLsn, commitAt: c.commitAt });
    }
  }
}

export function runIncremental(tl: SourceTimeline, cfg: IncrementalCfg, out: PendingOp[], model: TargetModel = new TargetModel()): TargetModel {
  const table = new Table(tl, { deleteHandling: cfg.deleteHandling, appSkips: new Set(cfg.source.appSkipsUpdatedAt) });
  const cursorOf = (r: ViewRow): Cursor => (cfg.cursorKind === 'timestamp' ? r.updated_at : cfg.cursorKind === 'sequence' ? r.change_seq : [r.updated_at, r.txn]);
  const steps: Array<{ t: number; kind: 'extract' | 'manual' }> = (cfg.schedule ?? defaultSchedule(tl)).map((t) => ({ t, kind: 'extract' as const }));
  if (cfg.manualTargetEdit) steps.push({ t: cfg.manualTargetEdit.at, kind: 'manual' });
  steps.sort((a, b) => a.t - b.t || (a.kind === 'extract' ? -1 : 1));
  let wm: Cursor | null = null;
  const colName = cfg.cursorKind === 'timestamp' ? 'updated_at' : cfg.cursorKind === 'sequence' ? 'change_seq' : '(updated_at, txn)';
  const op = cfg.comparison === 'strict' ? '>' : '>=';

  for (const step of steps) {
    if (step.kind === 'manual') {
      out.push(manualEditOp(model, cfg.manualTargetEdit as NonNullable<IncrementalCfg['manualTargetEdit']>));
      continue;
    }
    const t = step.t;
    table.advance(t);
    let wmEff: Cursor | null = wm;
    if (wm !== null && cfg.lookbackMs > 0 && cfg.cursorKind !== 'sequence') {
      wmEff = typeof wm === 'number' ? wm - cfg.lookbackMs : [(wm as [number, string])[0] - cfg.lookbackMs, ''];
    }
    const pass = (r: ViewRow): boolean => {
      if (wmEff === null) return true;
      const c = cmpCursor(cursorOf(r), wmEff);
      return cfg.comparison === 'strict' ? c > 0 : c >= 0;
    };
    const cands: ViewRow[] = [];
    for (const r of table.rows.values()) if (pass(r)) cands.push(r);
    for (const r of table.aux) if (pass(r)) cands.push(r);
    cands.sort((a, b) => cmpCursor(cursorOf(a), cursorOf(b)) || (a.tombstone === b.tombstone ? (a.key < b.key ? -1 : a.key > b.key ? 1 : 0) : a.tombstone ? -1 : 1));

    // Watermark posterior
    let wmAfter: Cursor | null = wm;
    if (cfg.watermarkFrom === 'extraction-time') wmAfter = cfg.cursorKind === 'composite' ? [t, ''] : t;
    else for (const r of cands) if (wmAfter === null || cmpCursor(cursorOf(r), wmAfter) > 0) wmAfter = cursorOf(r);

    const wmText = wm === null ? 'null (carga inicial: lee todo)' : String(showCursor(wm));
    out.push(
      mkOp(
        t,
        'extractor',
        'query',
        'sql.incremental.where',
        {},
        `SELECT * FROM ventas WHERE ${colName} ${op} ${wmText}${cfg.lookbackMs > 0 && wm !== null ? ` − ${cfg.lookbackMs} ms` : ''} → ${cands.length} fila(s)`,
        { wm: showCursor(wmAfter), ctr: { extractions: 1, rowsRead: cands.length } },
        {
          detail: { watermarkBefore: showCursor(wm), watermarkAfter: showCursor(wmAfter), rowsRead: cands.length, keys: cands.map((r) => r.key) },
        },
      ),
    );
    wm = wmAfter;
    if (cands.length === 0) continue;

    let ins = 0;
    let upd = 0;
    let del = 0;
    for (const r of cands) {
      const exists = model.rows.has(r.key);
      if (r.deleted) {
        if (exists) {
          model.setRows(r.key, null);
          del++;
        }
      } else {
        const row: TargetRow = toTargetRow(r);
        if (cfg.writeMode === 'append') {
          // R1-13: solo hay inconsistencia (clave repetida) si la clave ya existía en el destino.
          if (exists) model.inconsistent = true;
          model.setRows(r.key, [...(model.rows.get(r.key) ?? []), row]);
          ins++;
        } else {
          model.setRows(r.key, [row]);
          exists ? upd++ : ins++;
        }
      }
    }
    const la = lastAppliedOf(cands, t);
    out.push(
      mkOp(t, 'target', 'commit', 'sql.target.commit', {}, `Aplica ${cands.length} fila(s) al destino (${cfg.writeMode}): +${ins} ~${upd} −${del}`, { tgt: { ...model.takePatch(), ...(la ? { lastApplied: la } : {}) }, ctr: { tgtInserted: ins, tgtUpdated: upd, tgtDeleted: del } }),
    );
  }
  return model;
}
