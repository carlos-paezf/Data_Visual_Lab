import { useMemo, useState } from 'react';
import { list } from '../../content/format';
import { runFor } from '../../state/run';
import { DUTY_LABEL, RACI_VALUE, activityOfDuty, matrixConflicts, raciModel, type ActivityId, type RaciModel, type RaciRoleId } from '../../state/models/raci';
import { Masked } from '../bits';
import { useGridNav } from './raci/gridNav';
import '../../styles/views/raci.css';
import type { StageViewProps } from './types';

const ROLE_LABEL_OF = (m: RaciModel, id: RaciRoleId): string => m.roles.find((r) => r.id === id)?.label ?? id;

const Ok = ({ children }: { children: string }) => <span className="dg-chip dg-v-ok"><b aria-hidden="true">✓</b> {children}</span>;
const Bad = ({ children }: { children: string }) => <span className="dg-chip dg-v-bad"><b aria-hidden="true">✗</b> {children}</span>;

/** Matriz RACI: una fila por actividad y una columna por rol. Las flechas recorren las celdas; el valor lleva letra, forma y texto. */
function Matrix({ model }: { model: RaciModel }) {
  const nav = useGridNav(model.activities.length, model.roles.length);
  const [selected, setSelected] = useState<{ activity: ActivityId; role: RaciRoleId } | null>(null);
  const acting = (activity: ActivityId, role: RaciRoleId) => model.actors.filter((a) => a.subject !== null && a.role === role && activityOfDuty(a.duty) === activity);
  const detail = selected ? model.activities.find((a) => a.id === selected.activity) : undefined;
  return (
    <section className="dg-raci-block" aria-labelledby="raci-matrix-h">
      <h3 id="raci-matrix-h">Matriz RACI de la actividad sobre el dato <span className="dg-fict">ejemplo ficticio</span></h3>
      <div className="dg-table-wrap" role="region" aria-label="Matriz RACI" tabIndex={-1}>
        <table className="dg-raci" data-testid="raci-matrix" role="grid" aria-label="Matriz RACI">
          <caption className="sr-only">Matriz RACI: una fila por actividad y una columna por rol. R es Responsable, A es Aprobador, C es Consultado e I es Informado. Use las flechas para recorrer las celdas.</caption>
          <thead>
            <tr role="row">
              <th scope="col" role="columnheader">Actividad</th>
              {model.roles.map((r) => (
                <th scope="col" role="columnheader" key={r.id} data-role={r.id}>
                  {r.label}
                  <span className="dg-raci-holder muted">{r.holders.length > 0 ? r.holders.join(', ') : 'sin sujeto en esta solicitud'}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={nav.ref} onKeyDown={nav.onKeyDown}>
            {model.activities.map((a, r) => (
              <tr key={a.id} data-activity={a.id} role="row">
                <th scope="row" role="rowheader">{a.label}<span className="dg-raci-detail muted">{a.detail}</span></th>
                {model.roles.map((role, c) => {
                  const v = a.cells[role.id];
                  const who = acting(a.id, role.id);
                  const token = RACI_VALUE[v];
                  return (
                    <td key={role.id} role="gridcell" className={who.length > 0 ? 'dg-raci-acted' : undefined}>
                      <button type="button" {...nav.cell(r, c)} className="dg-raci-cell" aria-pressed={selected?.activity === a.id && selected.role === role.id}
                        data-testid={`raci-cell-${a.id}-${role.id}`} data-value={v}
                        onClick={() => setSelected(selected?.activity === a.id && selected.role === role.id ? null : { activity: a.id, role: role.id })}>
                        <span className="sr-only">{role.label}, {a.label}: </span>
                        <b aria-hidden="true" className="dg-raci-glyph">{token.glyph}</b>
                        <span className="dg-raci-v" aria-hidden="true">{v === 'AR' ? 'A/R' : v}</span>
                        <span className="dg-raci-l">{token.label}</span>
                        {who.length > 0 && <span className="dg-raci-who" data-testid="raci-acted"><span aria-hidden="true">◀</span> actuó {who.map((x) => x.subject).join(', ')}</span>}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted dg-raci-note" role="status" data-testid="raci-detail">
        {selected && detail
          ? <>{ROLE_LABEL_OF(model, selected.role)} · {detail.label}: <b>{RACI_VALUE[detail.cells[selected.role]].label}</b>. Hay {detail.check.accountable === 1 ? 'un solo Aprobador' : `${detail.check.accountable} Aprobadores`} y {detail.check.responsible} {detail.check.responsible === 1 ? 'Responsable' : 'Responsables'} en esta actividad.</>
          : <>Elija una celda para leer su papel. R es Responsable, A es Aprobador, C es Consultado e I es Informado; cada actividad debe tener un solo Aprobador y al menos un Responsable.</>}
      </p>
      <p className="dg-raci-note" data-testid="raci-valid">
        {model.activities.every((a) => a.check.ok) ? <Ok>Matriz válida: cada actividad tiene un solo Aprobador y algún Responsable</Ok> : <Bad>Matriz inválida: alguna actividad no tiene un solo Aprobador</Bad>}
        {' '}{matrixConflicts().length === 0 ? <Ok>Ningún rol aprueba y a la vez usa o aplica los controles</Ok> : <Bad>Un rol aprueba y a la vez usa o aplica los controles</Bad>}
      </p>
    </section>
  );
}

/** Quién ocupó cada papel en la solicitud: son datos de la solicitud, no una conclusión del motor. */
function Actors({ model, hidden }: { model: RaciModel; hidden: ReadonlySet<string> }) {
  const concealed = hidden.has('raci:verdict');
  const c = model.checks;
  return (
    <section className="dg-raci-block" aria-labelledby="raci-actors-h" data-testid="raci-actors">
      <h3 id="raci-actors-h">Quién ocupó cada papel en <code>{model.requestId}</code></h3>
      <dl className="dg-raci-actors">
        {model.actors.map((a) => (
          <div key={a.duty} data-duty={a.duty}>
            <dt>{DUTY_LABEL[a.duty]}</dt>
            <dd>{a.subject ? <><code>{a.subject}</code> <span className="muted">· papel RACI: {a.role ? ROLE_LABEL_OF(model, a.role) : 'sin papel'}</span></> : <span className="muted">nadie en esta solicitud</span>}</dd>
          </div>
        ))}
        <div data-k="owners"><dt>Owner del activo</dt><dd><code>{model.roles.find((r) => r.id === 'owner')?.holders.join(', ') || '—'}</code> <span className="muted">· {model.assets.length > 0 ? list(model.assets) : 'sin activo'}</span></dd></div>
      </dl>
      <div className="dg-raci-verdict" data-testid="raci-verdict">
        {c === null ? <span className="muted">Esta solicitud no pone en juego una aprobación ni el uso de una autorización: no hay papeles que separar.</span>
          : concealed ? <Masked what="Separación de funciones y autorización del aprobador" />
            : (
              <>
                {c.separated ? <Ok>Separación de funciones: quien aprueba, quien custodia y quien usa son sujetos distintos</Ok>
                  : <Bad>{`Separación de funciones rota: ${list(c.conflicts.map(([x, y]) => `${DUTY_LABEL[x]} y ${DUTY_LABEL[y]} son el mismo sujeto`))}`}</Bad>}
                {' '}
                {c.authorized ? <Ok>Quien aprueba es el Owner del activo</Ok> : <Bad>Quien aprueba no es el Owner del activo</Bad>}
              </>
            )}
      </div>
    </section>
  );
}

/** Aprobaciones de la ejecución, una a una: quién pidió, quién aprobó y qué decidió el motor. */
function Approvals({ model, hidden }: { model: RaciModel; hidden: ReadonlySet<string> }) {
  if (model.approvals.length === 0) return null;
  const concealed = hidden.has('raci:verdict');
  return (
    <section className="dg-raci-block" aria-labelledby="raci-appr-h">
      <h3 id="raci-appr-h">Aprobaciones de la ejecución</h3>
      <div className="dg-table-wrap" role="region" aria-label="Aprobaciones de la ejecución" tabIndex={0}>
        <table className="dg-table" data-testid="raci-approvals">
          <thead>
            <tr>
              <th scope="col">Solicitud</th><th scope="col">Pide</th><th scope="col">Aprueba</th><th scope="col">Owner</th>
              <th scope="col">Separación</th><th scope="col">Aprobador autorizado</th><th scope="col">Decisión</th>
            </tr>
          </thead>
          <tbody>
            {model.approvals.map((a) => (
              <tr key={a.requestId} data-request={a.requestId} aria-current={a.requestId === model.requestId ? 'true' : undefined}>
                <th scope="row"><code>{a.requestId}</code>{a.requestId === model.requestId ? <span className="muted"> (activa)</span> : null}</th>
                <td><code>{a.requester}</code></td><td><code>{a.approver}</code></td><td><code>{a.owners.join(', ') || '—'}</code></td>
                {concealed ? <td colSpan={3}><Masked /></td> : (
                  <>
                    <td>{a.separated ? <Ok>Separadas</Ok> : <Bad>Mismo sujeto</Bad>}</td>
                    <td>{a.authorized ? <Ok>Es el Owner</Ok> : <Bad>No es el Owner</Bad>}</td>
                    <td><span className={`dg-chip o-${a.outcome === 'DENY' ? 'deny' : a.outcome === 'PERMIT' ? 'permit' : 'permit-o'}`} data-outcome={a.outcome}><b aria-hidden="true">{a.outcomeGlyph}</b> {a.outcomeLabel}</span> <code className="muted">{a.principal}</code></td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Cuerpo de la vista, sin el almacén: lo usan la vista y las pruebas. */
export function RaciBody({ model, hidden, reducedMotion }: { model: RaciModel; hidden: ReadonlySet<string>; reducedMotion: boolean }) {
  return (
    <div className="dg-raci-view" data-testid="raci-view" data-reduced={reducedMotion ? 'true' : 'false'}>
      <Matrix model={model} />
      <Actors model={model} hidden={hidden} />
      <Approvals model={model} hidden={hidden} />
    </div>
  );
}

/** Vista `raci`: proyección de la ejecución congelada del capítulo; no calcula decisiones. */
export function RaciView({ view, hidden, reducedMotion }: StageViewProps) {
  const run = runFor(view.variant.scenario);
  const model = useMemo(() => raciModel(run, view.variant.request), [run, view.variant.request]);
  return <RaciBody model={model} hidden={hidden} reducedMotion={reducedMotion} />;
}
