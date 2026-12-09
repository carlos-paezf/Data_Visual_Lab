import { fmtDiff, fmtInt, RECON_GLYPH, RECON_LABEL } from '../../content/format';
import type { ReconStatus } from '../../domain';
import { variantTag, type CdcView, type TargetView } from '../../state/view';
import { NarrativeCard } from '../NarrativeCard';
import type { StageViewDef, StageViewProps } from './types';

export const ReconChip = ({ status }: { status: ReconStatus | 'not-evaluable' }) => (
  <span className="cdc-chip" data-recon={status}><span aria-hidden="true">{RECON_GLYPH[status]}</span> {RECON_LABEL[status]}</span>
);

interface Line { key: string; cliente: string; importe: string; status: ReconStatus | null; mark: string; }

function linesOf(t: TargetView, showCategory: boolean): Line[] {
  if (showCategory && t.recon.verdict === 'evaluated') {
    return t.recon.rows.filter((r) => r.status !== 'match' || r.actual.length > 0).map((r) => {
      const a = r.actual[0];
      return { key: r.key, cliente: a?.cliente ?? '—', importe: a ? (typeof a.importe === 'number' ? fmtInt(a.importe) : String(a.importe)) : '—', status: r.status, mark: t.rows.find((x) => x.key === r.key)?.mark ?? 'none' };
    });
  }
  return t.rows.filter((r) => r.mark !== 'removed').map((r) => ({ key: r.key, cliente: r.cliente ?? '—', importe: typeof r.importe === 'number' ? fmtInt(r.importe) : String(r.importe ?? '—'), status: null, mark: r.mark }));
}

function Column({ t, hidden }: { t: TargetView; hidden: ReadonlySet<string> }) {
  const showCat = !hidden.has('compare:divergence');
  const tablesHidden = hidden.has('compare:tables');
  const lines = linesOf(t, showCat);
  const r = t.recon;
  const n = r.counts ? r.counts.missing + r.counts.extra + r.counts.different + r.counts.duplicate : 0;
  return (
    <article className="cdc-col" data-testid={`compare-${t.id}`} data-strategy={t.strategy} aria-label={t.label}>
      <h3>{t.label}</h3>
      <p className="muted cdc-col-sub">{`operación ${t.position} de ${t.run.operations.length} de esta estrategia`}</p>
      {tablesHidden ? <p className="muted">Tabla oculta en evaluación.</p> : (
        <table className="cdc-table">
          <caption className="sr-only">{`Tabla de destino: ${t.label}`}</caption>
          <thead><tr><th scope="col">txn</th><th scope="col">cliente</th><th scope="col" className="num">importe</th>{showCat && <th scope="col">categoría</th>}</tr></thead>
          <tbody>
            {lines.length === 0 && <tr><td colSpan={showCat ? 4 : 3} className="muted">tabla vacía</td></tr>}
            {lines.map((l, i) => (
              <tr key={`${l.key}-${i}`} data-key={l.key} data-mark={l.mark} data-recon={l.status ?? undefined}>
                <th scope="row" className="mono">{l.key}</th><td>{l.cliente}</td><td className="num mono">{l.importe}</td>
                {showCat && <td>{l.status ? <ReconChip status={l.status} /> : null}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="cdc-col-foot">
        <div><dt>Filas</dt><dd data-testid={`compare-${t.id}-rows`}>{fmtInt(t.count)}</dd></div>
        <div><dt>Suma (COP)</dt><dd className="mono" data-testid={`compare-${t.id}-sum`}>{fmtInt(t.sum)}</dd></div>
        <div><dt>Filas leídas</dt><dd data-testid={`compare-${t.id}-read`}>{(() => { const m = t.metrics.find((x) => x.id === 'transfer.rowsRead'); return m && m.value !== null ? fmtInt(m.value) : 'no disponible'; })()}</dd></div>
      </dl>
      <p className="cdc-col-verdict" data-testid={`compare-${t.id}-verdict`} data-kind={hidden.has('compare:divergence') ? 'hidden' : r.verdict === 'not-evaluable' ? 'na' : n === 0 ? 'ok' : 'diff'}>
        {hidden.has('compare:divergence') ? 'Reconciliación: oculta en evaluación'
          : r.verdict === 'not-evaluable' ? <><ReconChip status="not-evaluable" /> {r.reason}</>
            : n === 0 ? <><ReconChip status="match" /> sin divergencia con el origen</>
              : <><span aria-hidden="true">≠</span> {n} clave(s) divergente(s) · {fmtDiff(r.aggregates!.diffCOP)} COP</>}
      </p>
    </article>
  );
}

function OracleColumn({ view, hidden }: { view: CdcView; hidden: ReadonlySet<string> }) {
  const rows = Object.entries(view.expected).sort(([a], [b]) => a.localeCompare(b));
  const sum = rows.reduce((n, [, r]) => n + r.importe, 0);
  return (
    <article className="cdc-col cdc-col-oracle" data-testid="compare-oracle" aria-label="Origen confirmado (oráculo)">
      <h3>Origen confirmado</h3>
      <p className="muted cdc-col-sub">lo que calcula el oráculo en este instante</p>
      {hidden.has('compare:tables') ? <p className="muted">Tabla oculta en evaluación.</p> : (
        <table className="cdc-table">
          <caption className="sr-only">Estado esperado del origen confirmado</caption>
          <thead><tr><th scope="col">txn</th><th scope="col">cliente</th><th scope="col" className="num">importe</th></tr></thead>
          <tbody>{rows.map(([k, r]) => <tr key={k} data-key={k}><th scope="row" className="mono">{k}</th><td>{r.cliente}</td><td className="num mono">{fmtInt(r.importe)}</td></tr>)}</tbody>
        </table>
      )}
      <dl className="cdc-col-foot">
        <div><dt>Filas</dt><dd data-testid="compare-oracle-rows">{fmtInt(rows.length)}</dd></div>
        <div><dt>Suma (COP)</dt><dd className="mono" data-testid="compare-oracle-sum">{fmtInt(sum)}</dd></div>
      </dl>
    </article>
  );
}

/** Comparador de estrategias: tres destinos lado a lado al mismo corte, con totales y divergencia contra el oráculo. */
export function CompareView({ view, hidden, locked }: StageViewProps) {
  const at = Number.isFinite(view.clock) ? `instante virtual ${fmtInt(view.clock)} ms` : `corte final ${fmtInt(view.facts.cutAt)} ms`;
  return (
    <>
      <p className="cdc-compare-head" data-testid="compare-head">
        <b>Mismo origen y mismo corte.</b> {at}. {locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}. Al final de la reproducción cada estrategia ha completado su última extracción.
      </p>
      <div className="cdc-compare" data-testid="compare">
        <OracleColumn view={view} hidden={hidden} />
        {view.targets.map((t) => <Column key={t.id} t={t} hidden={hidden} />)}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const compareView: StageViewDef = { id: 'compare', label: 'Comparador de estrategias', hint: 'Tres destinos lado a lado al mismo corte, con totales y divergencia', Component: CompareView };
