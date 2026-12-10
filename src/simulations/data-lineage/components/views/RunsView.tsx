import { EDGE_ROLE_LABEL, fmtInt, plural } from '../../content/format';
import type { RunRow } from '../../state/model';
import { useDl } from '../../state/store';
import { Masked, StatusBadge } from '../bits';
import type { StageViewProps } from './types';

const STATE_GLYPH: Readonly<Record<RunRow['state'], string>> = { pendiente: '○', 'en curso': '◐', terminada: '●' };

/** Barra de la ejecución en el eje del tiempo simulado: decorativa (el tiempo va escrito en la fila). */
/** Situación de una ejecución en este paso: una omitida dice «omitida» y una fallida «fallida» (nunca «terminada», que sugiere que hizo su trabajo). */
function situation(x: RunRow): string {
  if (x.state !== 'terminada') return x.state;
  return x.status === 'omitida' || x.status === 'fallida' ? x.status : x.state;
}

function Bar({ row, max }: { row: RunRow; max: number }) {
  const left = max === 0 ? 0 : (row.startedAt / max) * 100;
  const width = max === 0 ? 100 : Math.max(1.5, ((row.finishedAt - row.startedAt) / max) * 100);
  return <span className={`dl-bar s-${row.state.replace(' ', '-')}`} aria-hidden="true"><i style={{ left: `${left}%`, width: `${width}%` }} /></span>;
}

/** Línea de tiempo de las ejecuciones: proceso, estado, versiones de entrada y de salida, y las aristas `execution` de la elegida. */
export function RunsView({ view, hidden }: StageViewProps) {
  const m = view.runs;
  const sel = useDl((s) => s.run);
  const setRun = useDl((s) => s.setRun);
  if (!m) return null;
  const max = Math.max(0, ...m.rows.map((r) => r.finishedAt));
  const r = m.selected;
  return (
    <div className="dl-runs" data-testid="runs-view">
      {hidden.has('runs:summary') ? <p className="dl-summary" data-testid="runs-summary"><Masked what="Recuento de ejecuciones" /></p> : <p className="dl-summary" data-testid="runs-summary">
        <b>{plural(m.counts.runs, 'ejecución', 'ejecuciones')}</b> en el registro; en este paso {fmtInt(m.counts.started)} {m.counts.started === 1 ? 'ha comenzado' : 'han comenzado'} y {fmtInt(m.counts.ended)} {m.counts.ended === 1 ? 'ha terminado' : 'han terminado'}.
        {' '}Tocan {plural(m.versionNodes, 'versión distinta', 'versiones distintas')} de datasets.
      </p>}
      <section className="dl-box" aria-label="Ejecuciones" data-testid="runs-timeline">
        <h4>Ejecuciones en el tiempo simulado</h4>
        {hidden.has('runs:timeline') ? <Masked what="Ejecuciones" /> : (
          <table className="dl-table dl-runs-table">
            <thead><tr><th scope="col">Ejecución</th><th scope="col">Proceso</th><th scope="col">Situación</th><th scope="col">Estado final</th><th scope="col">Lee (entrada)</th><th scope="col">Produce (salida)</th><th scope="col">Tiempo simulado</th></tr></thead>
            <tbody>
              {m.rows.map((x) => (
                <tr key={x.runId} className={x.runId === sel ? 'on' : ''} data-run={x.runId} data-state={x.state}>
                  <th scope="row"><button type="button" className="dl-linkbtn" aria-pressed={x.runId === sel} data-testid={`run-${x.runId}`} onClick={() => setRun(x.runId)}>{x.runId}</button></th>
                  <td><code>{x.process}</code></td>
                  <td><span className="dl-status"><b aria-hidden="true">{STATE_GLYPH[x.state]}</b> {situation(x)}</span></td>
                  <td>{x.state === 'terminada' ? (x.reason ? `${x.status} · ${x.reason}` : x.status) : '—'}</td>
                  <td>{x.state === 'pendiente' ? '—' : x.inputs.join(', ')}</td>
                  <td>{x.state === 'terminada' ? (x.outputs.length === 0 ? 'ninguna tabla' : x.outputs.join(', ')) : '—'}</td>
                  <td><span className="muted">{x.startedAt}–{x.finishedAt} ms</span> <Bar row={x} max={max} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {m.status !== 'ok' || !r ? <p className="muted" data-testid="runs-invalid">{m.reason}</p> : (
        <section className="dl-box" aria-label={`Detalle de ${r.runId}`} data-testid="run-detail">
          <h4>Ejecución {r.runId} · {r.process}</h4>
          {hidden.has('runs:edges') ? <Masked what="Aristas de ejecución" /> : (
            <>
              <p className="muted">Aristas <b>de ejecución</b>: la ejecución consumió versiones y produjo otras. Cada versión es un nodo propio.</p>
              {m.edges.length === 0 ? <p className="muted" data-testid="run-edges-empty">Ninguna arista de ejecución visible todavía: la ejecución no ha empezado o aún no produjo su versión.</p> : (
                <ul className="dl-evidence" data-testid="run-edges">
                  {m.edges.map((e) => <li key={e.id} data-role={e.role}><code>{e.from}</code> → <code>{e.to}</code> <b>{EDGE_ROLE_LABEL[e.role]}</b> <StatusBadge status={e.status} /></li>)}
                </ul>
              )}
            </>
          )}
          {hidden.has('runs:detail') ? <Masked what="Operaciones" /> : (
            <p className="muted" data-testid="run-ops">
              Operaciones: {r.ops.map((o) => `${o.opId} (${o.op}: ${fmtInt(o.rowsIn)}→${fmtInt(o.rowsOut)} filas)`).join('; ')}.{' '}
              {r.evidence ? 'La ejecución dejó evidencia.' : 'La ejecución perdió su evidencia: ninguna arista suya está confirmada.'}
            </p>
          )}
        </section>
      )}
    </div>
  );
}
