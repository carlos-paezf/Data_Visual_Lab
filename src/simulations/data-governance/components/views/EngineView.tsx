import { fmtInt, list, plural } from '../../content/format';
import { ACTOR_LABEL, MAX_ROWS_SHOWN, PHASES, type EngineModel, type PolicyRow } from '../../state/model';
import { variantTag } from '../../content/variants';
import { Masked, OutcomeChip, StatusChip, TruthChip } from '../bits';
import type { StageViewProps } from './types';

const EFFECT_LABEL = (p: PolicyRow): string => (p.effect === 'permit' ? 'Permiso' : p.structural ? 'Prohibición estructural' : 'Denegación');

/** Políticas que apuntan a la solicitud, con el estado de tres valores de cada una (a partir de la fase «condición»). */
function PolicyList({ model, withStatus }: { model: EngineModel; withStatus: boolean }) {
  const n = model.targeted.length;
  return (
    <div data-testid="policies">
      {n === 0
        ? <p className="dg-none" data-testid="policies-none">Ninguna política apunta a esta solicitud ({fmtInt(n)} de {fmtInt(model.totalPolicies)}).</p>
        : (
          <ul className="dg-policies" aria-label="Políticas que aplican a la solicitud">
            {model.targeted.map((p) => (
              <li key={p.id} data-policy={p.id}>
                {withStatus ? <StatusChip status={p.status} /> : <span className="dg-chip s-pending"><b aria-hidden="true">·</b> Por evaluar</span>}
                <code>{p.id}</code> <span className="muted">{EFFECT_LABEL(p)}.</span> <span>{p.description}</span>
                {withStatus && p.status === 'indeterminada' && p.missing ? <span className="dg-why"> Falta el atributo <code>{p.missing}</code>.</span> : null}
              </li>
            ))}
          </ul>
        )}
      <p className="muted dg-count">{model.totalPolicies - n === 1 ? '1 política no aplica' : `${fmtInt(model.totalPolicies - n)} políticas no aplican`} a esta solicitud.</p>
    </div>
  );
}

/** Tarjeta de solicitud (§9–17): sujeto, recurso, finalidad, contexto, políticas con su estado, decisión, obligaciones y evidencia. */
/** 	ag sustituye al código del caso (Mxx) con el candado: el código aparece junto a la respuesta en los rótulos de exploración (A.18, R2). */
export function RequestCard({ model, position, hidden, tag }: { model: EngineModel; position: number; hidden: ReadonlySet<string>; tag?: string }) {
  const r = model.request;
  const shownId = tag ?? r.id;
  const subjectAttrs = r.subject.attributes.length === 0 ? 'sin atributos registrados' : r.subject.attributes.map((a) => `${a.label} = ${a.value}`).join(' · ');
  const decision = hidden.has('card:decision') ? <Masked /> : <OutcomeChip outcome={model.decision.outcome} testId="card-decision" />;
  const reasons = hidden.has('card:reasons') ? <Masked /> : (
    <ul className="dg-reasons" data-testid="card-reasons">{model.decision.reasons.map((x, i) => <li key={`${x.code}-${i}`}><code>{x.code}</code>{x.principal ? <b> · principal</b> : null}</li>)}</ul>
  );
  const obligations = hidden.has('card:obligations') ? <Masked /> : model.obligations.length === 0
    ? <span data-testid="card-obligations">Ninguna</span>
    : <ul className="dg-reasons" data-testid="card-obligations">{model.obligations.map((o, i) => <li key={`${o.kind}-${i}`}>{o.text}</li>)}</ul>;
  const pending = <span className="muted">Pendiente</span>;
  return (
    <article className="dg-card" data-testid="request-card" aria-label={`Tarjeta de solicitud ${shownId}`}>
      <header>
        <h2>Tarjeta de solicitud <code>{shownId}</code></h2>
        <span className="dg-fict" title="Las políticas, los usuarios y los datos de este simulador son ficticios">Políticas ficticias · datos sintéticos</span>
      </header>
      <dl className="dg-card-grid">
        <div data-k="subject"><dt>Sujeto</dt><dd><code>{r.subject.id}</code> · {r.subject.label}<br /><span className="muted">{r.subject.roles.join(', ')} · {subjectAttrs}</span></dd></div>
        <div data-k="resource"><dt>Recurso</dt><dd><code>{r.resource}</code><br /><span className="muted">{r.operationLabel} · columnas: {r.columns}</span></dd></div>
        <div data-k="purpose"><dt>Finalidad</dt><dd>{r.purpose ? <code>{r.purpose}</code> : <span className="muted">sin finalidad declarada</span>}</dd></div>
        <div data-k="context"><dt>Contexto</dt><dd>t = {r.t} · <code>{r.pep}</code><br /><span className="muted">política {r.policyVersion} (ficticia) · hash <code>{r.policyHash}</code></span></dd></div>
        <div className="wide" data-k="policies"><dt>Políticas aplicables</dt><dd>{position >= 1 ? <PolicyList model={model} withStatus={position >= 2} /> : pending}</dd></div>
        <div data-k="decision"><dt>Decisión</dt><dd>{position >= 3 ? decision : pending}</dd></div>
        <div data-k="reasons"><dt>Razones</dt><dd>{position >= 3 ? reasons : pending}</dd></div>
        <div data-k="obligations"><dt>Obligaciones</dt><dd>{position >= 4 ? obligations : pending}</dd></div>
        <div data-k="evidence"><dt>Evidencia</dt><dd>{position >= 6 ? <><code data-testid="card-audit-id">{model.evidence.id}</code> <span className="muted">hash <code>{model.evidence.hash}</code></span></> : pending}</dd></div>
      </dl>
    </article>
  );
}

/** Resultado entregado: lo que el punto de aplicación dejó salir tras aplicar las obligaciones. */
function DeliveryBody({ model }: { model: EngineModel }) {
  const d = model.delivery;
  if (!d.delivered) return <p data-testid="delivery-none">No se entregó ningún dato.</p>;
  return (
    <div data-testid="delivery">
      <p>
        {d.catalogColumns !== null ? <>Catálogo de {plural(d.catalogColumns, 'columna', 'columnas')}. </> : null}
        {plural(d.rowCount, 'fila', 'filas')} en {plural(d.columns.length, 'columna', 'columnas')}.
        {d.suppressedGroups > 0 ? <> <b data-testid="delivery-suppressed">{plural(d.suppressedGroups, 'grupo suprimido', 'grupos suprimidos')}</b> (sin nombrarlos).</> : null}
        {d.dropped.length > 0 ? <> Columnas eliminadas: {list(d.dropped)}.</> : null}
        {d.watermark ? <> Con marca de agua.</> : null}
      </p>
      {d.rows.length > 0 && (
        <div className="dg-table-wrap" role="region" aria-label="Resultado entregado" tabIndex={0}>
          <table className="dg-table" data-testid="delivery-table">
            <thead><tr>{d.columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>{d.rows.map((row, i) => <tr key={i}>{row.map((v, j) => <td key={`${i}-${j}`}>{v}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
      {d.rowCount > MAX_ROWS_SHOWN && <p className="muted">Se muestran {MAX_ROWS_SHOWN} de {fmtInt(d.rowCount)} filas.</p>}
      {d.effects.length > 0 && <ul className="dg-reasons" aria-label="Efectos de las obligaciones">{d.effects.map((e, i) => <li key={`${e.kind}-${i}`}><code>{e.text}</code></li>)}</ul>}
    </div>
  );
}

function PhaseBody({ id, model, hidden }: { id: (typeof PHASES)[number]['id']; model: EngineModel; hidden: ReadonlySet<string> }) {
  switch (id) {
    case 'target': {
      const n = model.targeted.length;
      return (
        <div>
          <p className="dg-big" data-testid="phase-target-count">{n === 0 ? 'Ninguna' : `${fmtInt(n)} de ${fmtInt(model.totalPolicies)}`}</p>
          {n > 0 ? <p>{model.targeted.map((p) => <code key={p.id} className="dg-id">{p.id}</code>)}</p> : <p className="muted">Ninguna política cubre este sujeto, recurso, operación y finalidad.</p>}
        </div>
      );
    }
    case 'condition':
      return model.targeted.length === 0
        ? <p className="muted">No hay condición que evaluar.</p>
        : <ul className="dg-conds">{model.targeted.map((p) => <li key={p.id} data-policy={p.id}><TruthChip truth={p.truth ?? 'indeterminada'} /> <code>{p.id}</code>{p.unconditional && p.truth === 'verdadera' ? <span className="muted"> · sin condición</span> : null}{p.missing ? <span className="muted"> · falta {p.missing}</span> : null}</li>)}</ul>;
    case 'combine':
      return hidden.has('engine:combine') ? <Masked /> : (
        <div>
          <p><OutcomeChip outcome={model.decision.outcome} testId="phase-decision" /></p>
          <ul className="dg-reasons">{model.decision.reasons.map((x, i) => <li key={`${x.code}-${i}`}><code>{x.code}</code> <span className="muted">· {x.label}</span></li>)}</ul>
        </div>
      );
    case 'obligations':
      return hidden.has('engine:obligations') ? <Masked /> : model.obligations.length === 0
        ? <p data-testid="phase-obligations">Sin obligaciones: no hay nada que aplicar antes de entregar.</p>
        : <ul className="dg-reasons" data-testid="phase-obligations">{model.obligations.map((o, i) => <li key={`${o.kind}-${i}`}>{o.text}</li>)}</ul>;
    case 'delivery':
      return hidden.has('engine:delivery') ? <Masked /> : <DeliveryBody model={model} />;
    case 'evidence': {
      const e = model.evidence;
      return (
        <div data-testid="phase-evidence">
          <p className="dg-big"><code>{e.id}</code></p>
          <p className="muted">hash <code>{e.hash}</code><br />anterior <code>{e.prevHash}</code><br />política {e.policyVersion} (ficticia) · <code>{e.policyHash}</code></p>
          <p>{hidden.has('audit:record') ? <Masked what="Resultado y razones del registro" /> : <>Resultado guardado: <b>{model.decision.label}</b> · {plural(e.reasonCount, 'razón', 'razones')}.</>} Cadena {e.chainValid ? 'íntegra' : 'rota'} ({plural(e.chainLength, 'registro', 'registros')}).</p>
        </div>
      );
    }
  }
}

/** Fases del motor: objetivo → condición → combinación → obligaciones → entrega → evidencia. Una fase futura queda pendiente. */
export function EngineBody({ model, position, hidden, reducedMotion, tag }: { model: EngineModel; position: number; hidden: ReadonlySet<string>; reducedMotion: boolean; tag?: string }) {
  return (
    <div className="dg-engine" data-testid="engine-view" data-reduced={reducedMotion ? 'true' : 'false'}>
      <RequestCard model={model} position={position} hidden={hidden} tag={tag} />
      <ol className="dg-phases" aria-label="Fases del motor de políticas" data-testid="phases">
        {PHASES.map((p, i) => {
          const index = i + 1;
          const state = position >= index ? (position === index ? 'active' : 'done') : 'pending';
          return (
            <li key={p.id} className={`dg-phase a-${p.actor}`} data-phase={p.id} data-state={state} data-testid={`phase-${p.id}`} aria-current={state === 'active' ? 'step' : undefined}>
              <header>
                <span className="dg-phase-n" aria-hidden="true">{index}</span>
                <h3>{p.title}</h3>
                <span className={`dg-actor a-${p.actor}`}>{ACTOR_LABEL[p.actor]}</span>
              </header>
              <p className="dg-q muted">{p.question}</p>
              <div className="dg-phase-body">{state === 'pending' ? <p className="muted">Pendiente: pulse «Siguiente fase».</p> : <PhaseBody id={p.id} model={model} hidden={hidden} />}</div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Vista `engine`: lee el modelo de la ejecución congelada; no calcula nada. */
export function EngineView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  return <EngineBody model={view.model} position={view.position} hidden={hidden} reducedMotion={reducedMotion} tag={locked ? variantTag(view.chapter, view.variant.id) : undefined} />;
}
