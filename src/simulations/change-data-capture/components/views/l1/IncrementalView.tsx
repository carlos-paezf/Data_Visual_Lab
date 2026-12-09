import { fmtInt } from '../../../content/format';
import { cursorSetupOf, originChips, queryTraces, type Cursor, type CursorChip, type CursorSetup } from '../../../domain/l1-incremental';
import { variantTag, type CdcView, type TargetView } from '../../../state/view';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';
import { animClass, clockOf, MetricStrip, Verdict } from './shared';

const showCursor = (c: Cursor): string => (c === null ? 'null (carga inicial: lee todo)' : typeof c === 'number' ? fmtInt(c) : String(c).split('|').map((p, i) => (i === 0 ? fmtInt(Number(p)) : p)).join(' · '));
const COLUMN: Readonly<Record<CursorSetup['cursorKind'], string>> = { timestamp: 'updated_at', sequence: 'change_seq', composite: '(updated_at, txn)' };
const CHIP_STATE = (c: CursorChip): { glyph: string; text: string } =>
  c.pending ? { glyph: '◌', text: 'sin confirmar' } : c.ahead ? { glyph: '●', text: 'se lee' } : { glyph: '○', text: 'no se lee' };

function setupText(s: CursorSetup): string {
  return `cursor ${COLUMN[s.cursorKind]} · comparación ${s.comparison === 'strict' ? '> (estricta)' : '>= (inclusiva)'} · ventana hacia atrás ${fmtInt(s.lookbackMs)} ms`;
}

function IncCard({ view, t, hidden, reducedMotion }: { view: CdcView; t: TargetView; hidden: ReadonlySet<string>; reducedMotion: boolean }) {
  const setup = cursorSetupOf(t.run);
  if (!setup) return null;
  const traces = queryTraces(t.run, t.position);
  const last = traces[traces.length - 1];
  const wmNow = t.state.extractor.watermark;
  const at = clockOf(view.clock, t.run.cut.at);
  const chips = originChips(t.run, view.cr.script, at, setup, wmNow);
  const verdictHidden = hidden.has('incremental:verdict');
  const queriesHidden = hidden.has('incremental:queries');
  const activeQuery = t.primary && view.op !== null && view.op.actor === 'extractor' && view.op.kind === 'query';
  const firstAhead = chips.findIndex((c) => c.ahead);
  const divider = firstAhead === -1 ? chips.length : firstAhead;
  const lastKeys = new Set(last?.keys ?? []);
  const mismatched = new Set(t.recon.rows.filter((r) => r.status === 'missing' || r.status === 'different' || r.status === 'extra').map((r) => r.key));
  const strip: Array<CursorChip | 'wm'> = [...chips.slice(0, divider), 'wm', ...chips.slice(divider)];
  return (
    <article className="cdc-l1-card" data-testid={`inc-${t.id}`} aria-label={t.label}>
      <h3>{t.label}</h3>
      <p className="muted cdc-l1-sub" data-testid={`inc-${t.id}-setup`}>{setupText(setup)}</p>
      {queriesHidden ? <p className="muted">Consultas ocultas en evaluación.</p> : (
        <div className={`cdc-l1-query ${activeQuery ? animClass(reducedMotion, 'pulse') : ''}`} key={`q-${t.position}`} data-testid={`inc-${t.id}-query`}>
          {last ? (
            <>
              <p><code data-testid={`inc-${t.id}-sql`}>{last.sql}</code></p>
              <p>Watermark <b>antes → después</b>: <span className="mono" data-testid={`inc-${t.id}-wm`}>{showCursor(last.watermarkBefore)} → {showCursor(last.watermarkAfter)}</span></p>
              <p>Filas leídas en esta consulta: <b data-testid={`inc-${t.id}-read`}>{last.rowsRead}</b>{last.keys.length > 0 ? <span className="mono"> ({last.keys.join(', ')})</span> : null} · acumuladas: <b data-testid={`inc-${t.id}-cumulative`}>{last.cumulativeRead}</b> · instante {fmtInt(last.at)} ms</p>
            </>
          ) : <p className="muted" data-testid={`inc-${t.id}-sql`}>Todavía no se ejecutó ninguna consulta: el watermark es null y la primera lee toda la tabla.</p>}
        </div>
      )}
      <div className="cdc-l1-strip-wrap">
        <p className="muted cdc-l1-sub">Tabla visible del origen ordenada por {COLUMN[setup.cursorKind]}; la línea marca el watermark: lo que queda a su derecha lo lee la siguiente consulta.</p>
        <ul className="cdc-l1-strip" aria-label={`Filas del origen ordenadas por cursor, ${t.label}`} data-testid={`inc-${t.id}-strip`}>
          {strip.map((c, i) => {
            if (c === 'wm') return <li key="wm" className="cdc-l1-wm" data-testid={`inc-${t.id}-wm-line`}><span aria-hidden="true">┃</span> watermark {wmNow === null ? 'null' : showCursor(wmNow)}{setup.lookbackMs > 0 && wmNow !== null ? ` − ${fmtInt(setup.lookbackMs)} ms` : ''}</li>;
            const s = CHIP_STATE(c);
            const read = lastKeys.has(c.key) && !c.pending;
            return (
              <li key={`${c.key}-${c.tombstone ? 't' : c.pending ? 'p' : 'r'}-${i}`} className={`cdc-l1-chip ${read && activeQuery ? animClass(reducedMotion, 'pulse') : ''}`}
                data-key={c.key} data-ahead={c.ahead} data-pending={c.pending} data-deleted={c.deleted}>
                <b className="mono">{c.key}{c.tombstone ? ' ✝' : ''}</b>
                <span className="mono">{fmtInt(c.cursor)}</span>
                <span>{fmtInt(c.importe)}{c.deleted ? ' · borrada' : ''}</span>
                <span className="cdc-l1-chip-state"><span aria-hidden="true">{s.glyph}</span> {s.text}{read ? ' · leída' : ''}</span>
                {!verdictHidden && !c.pending && mismatched.has(c.key) && !c.tombstone ? <span className="cdc-l1-chip-bad"><span aria-hidden="true">≠</span> destino distinto</span> : null}
              </li>
            );
          })}
        </ul>
      </div>
      {!queriesHidden && (
        <table className="cdc-table cdc-l1-hist" data-testid={`inc-${t.id}-hist`}>
          <caption className="sr-only">{`Consultas ejecutadas por ${t.label}`}</caption>
          <thead><tr><th scope="col">Instante</th><th scope="col">Watermark antes → después</th><th scope="col">Filas leídas</th><th scope="col" className="num">Acum.</th></tr></thead>
          <tbody>
            {traces.length === 0 && <tr><td colSpan={4} className="muted">sin consultas</td></tr>}
            {traces.map((x) => (
              <tr key={x.opIndex} data-op={x.opIndex}>
                <td className="mono">{fmtInt(x.at)} ms</td>
                <td className="mono">{showCursor(x.watermarkBefore)} → {showCursor(x.watermarkAfter)}</td>
                <td className="mono">{x.rowsRead}{x.keys.length > 0 ? ` (${x.keys.join(', ')})` : ''}</td>
                <td className="num mono">{x.cumulativeRead}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted" data-testid={`inc-${t.id}-count`}>Destino: {fmtInt(t.count)} filas · {fmtInt(t.sum)} COP</p>
      <MetricStrip t={t} ids={['transfer.rowsRead', 'reconcile.diffCOP']} mask={hidden.has('metrics:reconcile')} />
      <Verdict t={t} hidden={verdictHidden} testId={`inc-${t.id}-verdict`} />
    </article>
  );
}

/** Incremental: consulta con watermark antes y después, filas leídas, ventana y filas por encima o por debajo del cursor. */
export function IncrementalView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  return (
    <>
      <p className="cdc-compare-head" data-testid="incremental-head">
        <b>La consulta incremental solo lee lo que supera al watermark.</b> {locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}. Cada tarjeta ejecuta el mismo guion con otro cursor o ventana.
      </p>
      <div className="cdc-l1-cards" data-testid="incremental">
        {view.targets.map((t) => <IncCard key={t.id} view={view} t={t} hidden={hidden} reducedMotion={reducedMotion} />)}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const incrementalView: StageViewDef = { id: 'incremental', label: 'Incremental', hint: 'Consulta con watermark antes y después, filas leídas, ventana y cursor', Component: IncrementalView };
