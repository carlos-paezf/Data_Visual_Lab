import { fmtInt, NOT_AVAILABLE } from '../../content/format';
import { actorOfStep, txModel, type TxActorModel } from '../../state/models-e-tx';
import { metadataModel, storageObjects } from '../../state/models-d';
import { asNum } from '../../state/runs';
import type { WllView } from '../../state/view';
import { Masked } from '../bits';
import { STATUS_TEXT } from './StorageExplorer';
import { ReadsTable } from './FileFormatExplorer';
import type { StageViewProps } from './types';

/** Las cuatro fases de la frontera de atomicidad (D.6): solo la última publica. */
export const BOUNDARY: readonly { readonly n: number; readonly label: string; readonly note: string }[] = [
  { n: 1, label: 'Escribir archivos candidatos', note: 'visibles al listar, ninguna versión los referencia' },
  { n: 2, label: 'Construir la versión candidata', note: 'manifiesto y resumen; todavía no se publica' },
  { n: 3, label: 'Validar contra la versión vigente', note: 'invariantes y regla de conflicto' },
  { n: 4, label: 'Compare-and-swap de current', note: 'único paso que publica' },
];

const READ_NOTE = 'Aislamiento por snapshot: un lector conserva la versión con la que empezó.';

/** Resultado de un actor en texto con glifo (el estado nunca depende solo del color). */
function resultText(a: TxActorModel): string {
  const o = a.outcome;
  switch (a.result) {
    case 'committed': return `✓ publicó la versión ${o?.versionId === null || o === null ? NOT_AVAILABLE : `V${fmtInt(o.versionId as number)}`}${o && o.retries > 0 ? ` tras ${fmtInt(o.retries)} reintento` : ''}`;
    case 'aborted': return `✕ abortó (${o?.reason ?? 'sin motivo'})`;
    case 'rejected': return `✕ rechazada (${o?.reason ?? 'sin motivo'})`;
    case 'pending': return '▶ en curso';
    case 'reading': return a.base === null ? '▶ leyendo' : `▶ lee la versión V${fmtInt(a.base)}`;
    default: return '○ sin empezar';
  }
}

function detailText(a: TxActorModel): string {
  const o = a.outcome;
  if (o === null) return a.staged.length > 0 ? `${fmtInt(a.staged.length)} archivo(s) candidato(s): ${a.staged.join(', ')}` : '—';
  const parts = [o.detail];
  if (o.conflictKeys.length > 0) parts.push(`conflicto: ${o.conflictKeys.join('; ')}`);
  if (o.orphans > 0) parts.push(`${fmtInt(o.orphans)} archivo(s) quedan huérfanos`);
  return parts.filter((p) => p !== '').join(' · ');
}

/** Escritor mostrado en la frontera: el del paso activo o el último que escribió. */
function focusedWriter(view: WllView, actors: readonly TxActorModel[]): TxActorModel | null {
  const writers = actors.filter((a) => a.role === 'writer');
  const steps = view.focus.run.steps.slice(0, view.position);
  for (let i = steps.length - 1; i >= 0; i--) {
    const id = actorOfStep(steps[i]);
    const hit = id === null ? undefined : writers.find((a) => a.id === id);
    if (hit) return hit;
  }
  return writers[0] ?? null;
}

function Boundary({ actor, hidden }: { actor: TxActorModel | null; hidden: ReadonlySet<string> }) {
  if (hidden.has('tx:boundary')) return <section aria-label="Frontera de atomicidad" data-testid="tx-boundary"><h4>Frontera de atomicidad</h4><Masked /></section>;
  const showFail = !hidden.has('tx:outcomes');
  return (
    <section aria-label="Frontera de atomicidad" data-testid="tx-boundary">
      <h4>Frontera de atomicidad{actor ? <small className="muted"> · {actor.label}</small> : null}</h4>
      {actor === null ? <p className="muted">Todavía no hay una escritura: avance la reproducción.</p> : (
        <ol className="wll-tx-boundary" data-actor={actor.id}>
          {BOUNDARY.map((b) => {
            const done = b.n <= actor.reached;
            const failed = showFail && actor.failedStep === b.n && !done;
            const next = !done && !failed && actor.result === 'pending' && b.n === actor.reached + 1;
            const state = done ? 'hecho' : failed ? 'falló' : next ? 'siguiente' : 'pendiente';
            const glyph = done ? '✓' : failed ? '✕' : next ? '▶' : '○';
            return (
              <li key={b.n} data-testid={`tx-phase-${b.n}`} data-state={state} data-publishes={b.n === 4 || undefined}>
                <b aria-hidden="true">{glyph}</b> <b>{b.n}. {b.label}</b> <small className="muted">· {state} · {b.note}</small>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function Actors({ actors, hidden }: { actors: readonly TxActorModel[]; hidden: ReadonlySet<string> }) {
  const masked = hidden.has('tx:outcomes');
  return (
    <section aria-label="Escritores y lectores" data-testid="tx-actors">
      <h4>Escritores y lectores</h4>
      <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Escritores y lectores (tabla desplazable)">
        <table className="wll-table">
          <thead><tr><th scope="col">Actor</th><th scope="col">Qué hace</th><th scope="col">Versión base o snapshot</th><th scope="col">Fases cumplidas</th><th scope="col">Resultado</th><th scope="col">Detalle</th></tr></thead>
          <tbody>{actors.map((a) => (
            <tr key={a.id} data-testid={`tx-actor-${a.id}`} data-role={a.role}>
              <th scope="row">{a.label}{a.policy && a.role === 'writer' ? <small className="muted"> · política {a.policy}</small> : null}</th>
              <td>{a.what}{a.role === 'reader' ? <small className="muted"> · {READ_NOTE}</small> : null}</td>
              <td className="num">{a.base === null ? '—' : `V${fmtInt(a.base)}`}</td>
              <td className="num">{a.role === 'writer' ? `${fmtInt(a.reached)} de 4` : '—'}</td>
              <td data-testid={`tx-result-${a.id}`} data-result={masked ? undefined : a.result}>{masked ? <Masked /> : resultText(a)}</td>
              <td data-testid={`tx-detail-${a.id}`}>{masked ? <Masked /> : detailText(a)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

export function TransactionViewer({ view, hidden }: StageViewProps) {
  const state = view.focus.state;
  const m = txModel(state);
  const files = storageObjects(state).filter((f) => f.role !== 'raw');
  const orphans = files.filter((f) => f.status === 'orphan').length;
  const candidates = files.filter((f) => f.status === 'candidate').length;
  const versions = metadataModel(state).versions;
  const commits = asNum(state.counters['commits']);
  const aborts = asNum(state.counters['aborts']);
  const writer = focusedWriter(view, m.actors);
  const outcomesHidden = hidden.has('tx:outcomes');
  return (
    <section className="wll-tx" aria-label="Visor de transacciones" data-testid="transaction-viewer">
      <p className="wll-sim-label">Bytes y tiempos SIMULADOS. Estado observado en el motor del perfil Lakehouse: ninguna cifra se calcula en la interfaz.</p>
      <dl className="wll-kv" aria-label="Resumen de la tabla">
        <div data-testid="tx-current-box"><dt>Versión vigente (puntero current)</dt><dd>{hidden.has('tx:current') ? <Masked /> : <span data-testid="tx-current" data-value={m.current ?? undefined}>{m.current === null ? NOT_AVAILABLE : `V${fmtInt(m.current)}`}</span>}</dd></div>
        <div data-testid="tx-commits-box"><dt>Commits · abortos del CAS</dt><dd>{outcomesHidden ? <Masked /> : <span><span data-testid="tx-commits" data-value={commits ?? undefined}>{commits === null ? NOT_AVAILABLE : fmtInt(commits)}</span> · <span data-testid="tx-aborts" data-value={aborts ?? undefined}>{aborts === null ? NOT_AVAILABLE : fmtInt(aborts)}</span></span>}</dd></div>
        <div data-testid="tx-conflicts-box"><dt>Conflictos · reintentos</dt><dd>{outcomesHidden ? <Masked /> : <span><span data-testid="tx-conflicts" data-value={m.conflicts}>{fmtInt(m.conflicts)}</span> · <span data-testid="tx-retries" data-value={m.retries}>{fmtInt(m.retries)}</span></span>}</dd></div>
        <div data-testid="tx-files-box"><dt>Candidatos · huérfanos</dt><dd>{hidden.has('tx:files') ? <Masked /> : <span><span data-testid="tx-candidates" data-value={candidates}>{fmtInt(candidates)}</span> · <span data-testid="tx-orphans" data-value={orphans}>{fmtInt(orphans)}</span></span>}</dd></div>
      </dl>
      <Boundary actor={writer} hidden={hidden} />
      <Actors actors={m.actors} hidden={hidden} />
      <section aria-label="Archivos de la tabla" data-testid="tx-files">
        <h4>Archivos de la tabla <small className="muted">bytes SIMULADOS</small></h4>
        {hidden.has('tx:files') ? <Masked /> : files.length === 0 ? <p className="muted">Todavía no hay archivos.</p> : (
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Archivos de la tabla (tabla desplazable)">
            <table className="wll-table">
              <thead><tr><th scope="col">Archivo</th><th scope="col">Filas</th><th scope="col">Bytes SIMULADOS</th><th scope="col">Estado</th></tr></thead>
              <tbody>{files.map((f) => (
                <tr key={f.path} data-testid="tx-file-row" data-status={f.status}><th scope="row"><span className="mono">{f.name}</span></th><td className="num">{fmtInt(f.rows)}</td><td className="num">{fmtInt(f.bytes)}</td><td>{STATUS_TEXT[f.status] ?? f.status}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
      <section aria-label="Versiones publicadas" data-testid="tx-versions">
        <h4>Versiones publicadas</h4>
        {hidden.has('tx:current') ? <Masked /> : versions.length === 0 ? <p className="muted">Todavía no hay versiones publicadas.</p> : (
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Versiones publicadas (tabla desplazable)">
            <table className="wll-table">
              <thead><tr><th scope="col">Versión</th><th scope="col">Operación</th><th scope="col">Padre</th><th scope="col">Archivos</th><th scope="col">Esquema</th></tr></thead>
              <tbody>{versions.map((v) => (
                <tr key={v.id} data-testid="tx-version-row" data-current={v.current || undefined}>
                  <th scope="row">V{fmtInt(v.id)}{v.current ? ' · vigente' : ''}</th><td>{v.operation}</td><td className="num">{v.parent === null ? '—' : `V${fmtInt(v.parent)}`}</td><td className="num">{fmtInt(v.files)}</td><td className="num">{fmtInt(v.schemaId)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
      <ReadsTable view={view} hidden={hidden} hiddenKey="tx:reads" title="Lecturas: resultado y veredicto" testId="tx-reads" />
    </section>
  );
}
