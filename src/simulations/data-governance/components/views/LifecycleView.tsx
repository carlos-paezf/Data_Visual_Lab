import { CONTACT_COLUMNS } from '../../domain';
import { fmtInt, list, plural } from '../../content/format';
import { STAGE_REGISTRY } from '../../content/stages';
import { lifecycleModel, lifecycleRunOf, lifecycleSourceOf, UNIT_GLYPH, UNIT_LABEL, type LifecycleModel, type TimelineEntry } from '../../state/models/lifecycle';
import { runFor } from '../../state/run';
import { Masked } from '../bits';
import { useGridNav } from './comparator/gridNav';
import '../../styles/views/lifecycle.css';
import type { StageViewProps } from './types';

const CAUSE_TEXT: Readonly<Record<string, string>> = {
  'delete-request': 'por la solicitud de supresión', 'hold-lifted': 'al levantarse la conservación', retention: 'por retención vencida', 'subject-exit': 'por la baja del titular',
};
const ACTION_GLYPH: Readonly<Record<string, string>> = { executed: '✓', deferred: '⏸', scheduled: '◔', 'hold-lifted': '⤴', 'subject-exit': '⏏' };

function entryText(e: TimelineEntry): string {
  switch (e.action) {
    case 'executed': return `Se ejecuta ${e.unit} ${CAUSE_TEXT[e.cause] ?? e.cause}${e.ignoredHold ? `, IGNORANDO la conservación ${e.holdId ?? ''}` : ''}.`;
    case 'deferred': return e.cause === 'delete-request' && e.holdId !== undefined && e.ignoredHold === false && e.unit !== undefined ? `Se difiere ${e.unit}: la conservación ${e.holdId} lo frena.` : `Se difiere ${e.unit ?? 'la unidad'}${e.holdId ? ` (conservación ${e.holdId})` : ''}.`;
    case 'scheduled': return `Se programa ${e.unit} ${CAUSE_TEXT[e.cause] ?? e.cause}.`;
    case 'hold-lifted': return `Se levanta la conservación ${e.holdId ?? ''}.`;
    case 'subject-exit': return `Baja de ${e.dataSubject}${e.count > 1 ? ` (${plural(e.count, 'registro', 'registros')})` : ''}.`;
    default: return `${e.action}${e.unit ? ` ${e.unit}` : ''}.`;
  }
}

function Holds({ model, hidden }: { model: LifecycleModel; hidden: ReadonlySet<string> }) {
  return (
    <section className="dg-lc-sec" aria-labelledby="dg-lc-hold-h" data-testid="lifecycle-holds">
      <h4 id="dg-lc-hold-h">Conservación justificada</h4>
      {hidden.has('lifecycle:hold') ? <Masked /> : model.holds.length === 0 ? <p className="muted">Sin conservaciones.</p> : (
        <ul className="dg-lc-list">
          {model.holds.map((h) => (
            <li key={h.id} data-hold={h.id}>
              <code>{h.id}</code> cubre {list(h.assets)} de {list(h.dataSubjects)}, desde t = {fmtInt(h.from)}{h.liftedAt !== undefined ? <>; se levanta en t = {fmtInt(h.liftedAt)}</> : <>; sigue en vigor</>}. <span className="muted">{h.reason}.</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function UnitGrid({ model }: { model: LifecycleModel }) {
  const nav = useGridNav();
  if (model.units.length === 0) return <p className="muted" data-testid="lifecycle-units-none">Ninguna solicitud de supresión generó unidades en esta ejecución.</p>;
  return (
    <>
      <p className="muted dg-legend">Contacto: {list(CONTACT_COLUMNS)} · resto: las demás columnas del titular · fila: las ventas del titular. Cada fila es una unidad de supresión; cada columna, un instante.</p>
      <div className="dg-table-wrap" role="region" aria-label="Unidades de supresión por instante" tabIndex={-1}>
        <table className="dg-table dg-lc-grid" role="grid" aria-label="Estado de cada unidad de supresión en cada tick" data-testid="lifecycle-units" ref={nav.ref} onKeyDown={nav.onKeyDown}>
          <thead><tr><th scope="col">Unidad</th>{model.ticks.map((t) => <th key={t} scope="col">t = {fmtInt(t)}</th>)}</tr></thead>
          <tbody>
            {model.units.map((u, r) => (
              <tr key={u.key} data-unit={u.key}>
                <th scope="row" {...nav.cell(r, 0)}><code>{u.asset}</code> · {u.kind}</th>
                {model.ticks.map((t, c) => {
                  const s = u.at[t];
                  return (
                    <td key={t} {...nav.cell(r, c + 1)} data-state={s}>
                      <b aria-hidden="true">{UNIT_GLYPH[s]}</b> {UNIT_LABEL[s]}{s === 'diferida' && u.holdId ? <span className="muted"> · {u.holdId}</span> : null}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Detector({ model }: { model: LifecycleModel }) {
  const n = model.contradictions.length;
  return (
    <div data-testid="lifecycle-detector">
      <p data-testid="lifecycle-i9" data-found={n > 0 ? 'true' : 'false'}>
        <b aria-hidden="true">{n > 0 ? '⚠' : '✓'}</b> Detector de I9 (suprimido y conservado a la vez): {n > 0 ? <b>{plural(n, 'contradicción', 'contradicciones')}</b> : 'sin contradicciones'}.
      </p>
      {n > 0 && (
        <ul className="dg-lc-list">
          {model.contradictions.map((c) => <li key={c.unit} data-contradiction={c.unit}>{c.kind === 'suppressed-and-held' ? <><code>{c.unit}</code> se ejecutó en t = {fmtInt(c.executedAt)} con la conservación <code>{c.holdId}</code> en vigor.</> : <><code>{c.unit}</code>: {c.kind}.</>}</li>)}
        </ul>
      )}
      <p data-testid="lifecycle-retention-detector" data-found={model.overdue.length > 0 ? 'true' : 'false'}>
        <b aria-hidden="true">{model.overdue.length > 0 ? '⚠' : '✓'}</b> Registros fuera de retención: {model.outOfRetention !== null ? <b>{fmtInt(model.outOfRetention)}</b> : 'sin dato'}{model.overdue.length > 0 ? <> — {list(model.overdue.map((o) => `${o.dataSubject} en ${o.asset} (vencía en t = ${fmtInt(o.dueAt)}, ${plural(o.overdueBy, 'tick', 'ticks')} de retraso)`))}</> : null}.
      </p>
      {model.incidents.length > 0 && <p className="muted">Incidentes en la ejecución: {list(model.incidents.map((i) => `${i.incident} ${i.active ? 'activo' : 'recuperado'} en t = ${fmtInt(i.t)}`))}.</p>}
    </div>
  );
}

/**
 * Vista `lifecycle`: unidades de supresión, conservación diferida, cuarentena, retención y detector. Es una proyección de la
 * ejecución congelada (la del capítulo o la del incidente de la variante); nunca ejecuta el ciclo de vida.
 */
export function LifecycleView({ view, hidden }: StageViewProps) {
  const { label } = STAGE_REGISTRY.lifecycle;
  const source = lifecycleSourceOf(view.variant.id);
  const model = lifecycleModel(lifecycleRunOf(source, runFor(view.variant.scenario)), source);
  const r = model.retention;
  return (
    <div className="dg-lc" data-testid="lifecycle-view" data-source={model.source}>
      <header className="dg-lc-head">
        <h3>{label}</h3>
        <span className="dg-fict" title="Las políticas, los usuarios y los datos de este simulador son ficticios">Políticas ficticias · datos sintéticos</span>
        {!hidden.has('lifecycle:units') && model.units.length > 0 && (
          <span className="dg-lc-counts" data-testid="lifecycle-counts"><b aria-hidden="true">Σ</b> {plural(model.counts.executed, 'unidad ejecutada', 'unidades ejecutadas')} · {plural(model.counts.deferred, 'diferida', 'diferidas')}</span>
        )}
      </header>
      <Holds model={model} hidden={hidden} />
      <section className="dg-lc-sec" aria-labelledby="dg-lc-units-h">
        <h4 id="dg-lc-units-h">Unidades de supresión</h4>
        {hidden.has('lifecycle:units') ? <Masked /> : <UnitGrid key={model.source} model={model} />}
      </section>
      <section className="dg-lc-sec" aria-labelledby="dg-lc-time-h" data-testid="lifecycle-timeline">
        <h4 id="dg-lc-time-h">Línea de tiempo</h4>
        {hidden.has('lifecycle:timeline') ? <Masked /> : model.timeline.length === 0 ? <p className="muted">Sin eventos de ciclo de vida.</p> : (
          <ol className="dg-lc-time">
            {model.timeline.map((e, i) => (
              <li key={`${e.t}-${i}`} data-action={e.action} data-ignored={e.ignoredHold ? 'true' : 'false'}>
                <span className="dg-lc-t">t = {fmtInt(e.t)}</span> <b aria-hidden="true">{ACTION_GLYPH[e.action] ?? '•'}</b> {entryText(e)}
              </li>
            ))}
          </ol>
        )}
      </section>
      <section className="dg-lc-sec" aria-labelledby="dg-lc-q-h" data-testid="lifecycle-quarantine">
        <h4 id="dg-lc-q-h">Cuarentena</h4>
        {hidden.has('lifecycle:quarantine') ? <Masked /> : (
          <>
            {model.quarantine.length === 0 ? <p className="muted">Ningún titular quedó en cuarentena.</p> : (
              <ul className="dg-lc-list">
                {model.quarantine.map((q, i) => <li key={`${q.t}-${i}`} data-quarantined={q.subjects.length > 0 ? 'true' : 'false'}><span className="dg-lc-t">t = {fmtInt(q.t)}</span> <b aria-hidden="true">{q.subjects.length > 0 ? '⛔' : '✓'}</b> {q.subjects.length > 0 ? <>En cuarentena: <code>{q.subjects.join(', ')}</code></> : 'Nadie en cuarentena'} <span className="muted">({q.source})</span></li>)}
              </ul>
            )}
            <p className="muted dg-lc-note">Un titular con una supresión pendiente queda fuera de las lecturas con finalidades analíticas. Sus datos conservados siguen siendo personales: es un residuo que se declara.</p>
          </>
        )}
      </section>
      <section className="dg-lc-sec" aria-labelledby="dg-lc-ret-h" data-testid="lifecycle-retention">
        <h4 id="dg-lc-ret-h">Retención</h4>
        {hidden.has('lifecycle:retention') ? <Masked /> : (
          <>
            <p><code>{r.ruleId}</code>: {fmtInt(r.ticksAfterExit)} ticks tras la baja, sobre {list(r.assets)}.</p>
            {r.exits.length === 0 ? <p className="muted">Ninguna baja en esta ejecución: la retención no se activa.</p> : (
              <ul className="dg-lc-list">
                {r.exits.map((x) => <li key={x.dataSubject}>Baja de <code>{x.dataSubject}</code> en t = {fmtInt(x.t)}; el plazo vence en t = {fmtInt(x.dueAt)}.</li>)}
              </ul>
            )}
            {r.late.length > 0 && <p className="muted" data-testid="lifecycle-late">Se ejecutó {plural(r.late.length, 'unidad', 'unidades')} por retención con {plural(Math.max(...r.late.map((l) => l.executedAt - l.dueAt)), 'tick', 'ticks')} de retraso.</p>}
          </>
        )}
      </section>
      <section className="dg-lc-sec" aria-labelledby="dg-lc-det-h">
        <h4 id="dg-lc-det-h">Detector</h4>
        {hidden.has('lifecycle:detector') ? <Masked /> : <Detector model={model} />}
      </section>
    </div>
  );
}
