import { fmtInt, list } from '../../content/format';
import { STAGE_REGISTRY } from '../../content/stages';
import { grantsModel, listText, STATE_GLYPH, STATE_LABEL, type GrantsModel, type TemporalRow } from '../../state/models/grants';
import { runFor } from '../../state/run';
import { Masked, OutcomeChip } from '../bits';
import { useGridNav } from './comparator/gridNav';
import '../../styles/views/grants.css';
import type { StageViewProps } from './types';

const KIND_LABEL: Readonly<Record<TemporalRow['kind'], string>> = { autorizacion: 'Autorización', excepcion: 'Excepción' };

/** Estado de cada autorización y excepción en cada tick: matriz con flechas, estado con símbolo y texto. */
function StateGrid({ model }: { model: GrantsModel }) {
  const nav = useGridNav();
  return (
    <div className="dg-table-wrap" role="region" aria-label="Estado por tick" tabIndex={-1}>
      <table className="dg-table dg-gr-grid" role="grid" aria-label="Estado de cada autorización y excepción en cada tick" data-testid="grants-states" ref={nav.ref} onKeyDown={nav.onKeyDown}>
        <thead><tr><th scope="col">Autorización o excepción</th>{model.ticks.map((t) => <th key={t} scope="col">t = {fmtInt(t)}</th>)}</tr></thead>
        <tbody>
          {model.rows.map((row, r) => (
            <tr key={row.id} data-grant={row.id}>
              <th scope="row" {...nav.cell(r, 0)}><code>{row.id}</code> <span className="muted">{KIND_LABEL[row.kind]}</span></th>
              {row.states.map((s, c) => (
                <td key={model.ticks[c]} {...nav.cell(r, c + 1)} data-state={s}><b aria-hidden="true">{STATE_GLYPH[s]}</b> {STATE_LABEL[s]}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ScopeCard({ row }: { row: TemporalRow }) {
  return (
    <article className="dg-gr-card" data-testid={`grants-scope-${row.id}`} aria-label={`Alcance de ${row.id}`}>
      <h5><code>{row.id}</code> · {KIND_LABEL[row.kind]}</h5>
      <dl className="dg-gr-dl">
        <div><dt>Pidió</dt><dd>{row.requestedBy}</dd></div>
        <div><dt>Aprobó</dt><dd>{row.approvedBy} en t = {fmtInt(row.approvedAt)}</dd></div>
        <div><dt>Vigencia</dt><dd>[{fmtInt(row.from)}, {fmtInt(row.to)}){row.revokedAt !== undefined ? <>; revocada en t = {fmtInt(row.revokedAt)}</> : null}</dd></div>
        <div><dt>Sujetos y operaciones</dt><dd>{listText(row.scope.subjects)} · {listText(row.scope.operations)}</dd></div>
        <div><dt>Recursos y columnas</dt><dd>{listText(row.scope.resources)}</dd></div>
        <div data-k="purposes"><dt>Finalidad</dt><dd><b aria-hidden="true">◎</b> {listText(row.scope.purposes)}</dd></div>
        {row.obligations.length > 0 && <div><dt>Obligaciones</dt><dd>{list(row.obligations)}</dd></div>}
        {row.justification && <div><dt>Justificación</dt><dd className="muted">{row.justification}</dd></div>}
      </dl>
    </article>
  );
}

/**
 * Vista `grants`: línea temporal de autorizaciones y excepciones con su alcance (también por finalidad) y su estado en cada tick.
 * Lee el estado final de la ejecución congelada y las decisiones que cada una cubrió o dejó de cubrir.
 */
export function GrantsView({ view, hidden }: StageViewProps) {
  const { label } = STAGE_REGISTRY.grants;
  const model = grantsModel(runFor(view.variant.scenario));
  const focus = view.variant.request;
  return (
    <div className="dg-gr" data-testid="grants-view">
      <header className="dg-gr-head">
        <h3>{label}</h3>
        <span className="dg-fict" title="Las políticas, los usuarios y los datos de este simulador son ficticios">Políticas ficticias · datos sintéticos</span>
      </header>
      {model.rows.length === 0 ? <p className="dg-none" data-testid="grants-none">Esta ejecución no registra autorizaciones ni excepciones.</p> : (
        <>
          <section className="dg-gr-sec" aria-labelledby="dg-gr-scope-h">
            <h4 id="dg-gr-scope-h">Alcance: quién, qué, sobre qué y para qué</h4>
            {hidden.has('grants:scope') ? <Masked /> : <div className="dg-gr-cards">{model.rows.map((row) => <ScopeCard key={row.id} row={row} />)}</div>}
          </section>
          <section className="dg-gr-sec" aria-labelledby="dg-gr-states-h">
            <h4 id="dg-gr-states-h">Estado por tick</h4>
            {hidden.has('grants:states') ? <Masked /> : <StateGrid key={view.variant.id} model={model} />}
          </section>
          <section className="dg-gr-sec" aria-labelledby="dg-gr-eval-h" data-testid="grants-evaluations">
            <h4 id="dg-gr-eval-h">Solicitudes que dependieron de ellas</h4>
            {model.evaluations.length === 0 ? <p className="muted">Ninguna solicitud de la ejecución dependió de una autorización o excepción.</p> : (
              <div className="dg-table-wrap" role="region" aria-label="Solicitudes evaluadas" tabIndex={0}>
                <table className="dg-table">
                  <thead><tr><th scope="col">Solicitud</th><th scope="col">t</th><th scope="col">Sujeto</th><th scope="col">Finalidad</th><th scope="col">Decisión</th><th scope="col">Razón principal</th></tr></thead>
                  <tbody>
                    {model.evaluations.map((e) => (
                      <tr key={e.requestId} data-request={e.requestId} data-focus={e.requestId === focus ? 'true' : 'false'}>
                        <th scope="row"><code>{e.requestId}</code>{e.requestId === focus ? <> <b aria-hidden="true">◂</b><span className="sr-only"> (la solicitud de la variante)</span></> : null}</th>
                        <td>{fmtInt(e.t)}</td>
                        <td>{e.subject}</td>
                        <td>{e.purpose ?? <span className="muted">sin finalidad</span>}</td>
                        <td>{hidden.has('grants:evaluations') ? <Masked /> : <OutcomeChip outcome={e.outcome} />}</td>
                        <td>{hidden.has('grants:evaluations') ? <Masked /> : <code>{e.principal ?? '—'}</code>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
