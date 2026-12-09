import { PROFILE_CAPABILITIES, PROFILES, type ProfileId } from '../../domain';
import { fmtInt, NOT_AVAILABLE, PROFILE_GLYPH, PROFILE_LABEL, SCHEMA_POLICY_LABEL, STATS_SOURCE_LABEL, STORAGE_LABEL, TRANSACTIONS_LABEL } from '../../content/format';
import { asNum, asObject, asText, queriesOf } from '../../state/runs';
import { playback, useWll } from '../../state/store';
import type { ColumnView } from '../../state/view';
import { Masked, VerdictBadge } from '../bits';
import type { StageViewProps } from './types';

const base = (path: string): string => path.split('/').slice(-1)[0];

/** Fuente del paso activo en un estrato: el registro bruto que valida o el archivo que escribe, para resaltarlo (con texto, no solo color). */
function activeTarget(col: ColumnView): { record: string | null; path: string | null } {
  const s = col.step;
  if (!s) return { record: null, path: null };
  return { record: s.kind === 'validate' ? asText(s.input['record']) : null, path: asText(s.output['path']) || asText(s.input['path']) || null };
}

function Raw({ col, hidden }: { col: ColumnView; hidden: ReadonlySet<string> }) {
  const rows = Object.entries(col.state.raw).map(([id, v]) => ({ id, o: asObject(v) }));
  const t = activeTarget(col);
  const statusHidden = hidden.has('cmp:raw-status');
  return (
    <section className="stratum" data-stratum="raw" aria-label={`Bruto · ${PROFILE_LABEL[col.profile]}`}>
      <h4>Bruto <small>lo que llegó ({rows.length})</small></h4>
      {rows.length === 0 ? <p className="muted">Todavía no llegó nada.</p> : (
        <table className="wll-table"><thead><tr><th scope="col">Id</th><th scope="col">Txn</th><th scope="col">Importe</th><th scope="col">Estado</th></tr></thead>
          <tbody>{rows.map((r) => {
            const status = asText(r.o['status']);
            return (
              <tr key={r.id} data-active={t.record === r.id || undefined} data-testid={`raw-${col.profile}-${r.id}`}>
                <th scope="row">{r.id}{t.record === r.id ? ' ▶' : ''}</th><td>{asText(r.o['txn'])}</td><td className="num">{fmtInt(asNum(r.o['importe']) ?? 0)}</td>
                <td data-testid={`raw-status-${col.profile}-${r.id}`}>{statusHidden ? <Masked /> : status === 'valid' ? 'válido' : status === '' ? 'sin validar' : status.startsWith('duplicate') ? `duplicado · ${status.split(':')[1] ?? ''}` : `rechazado · ${status.split(':')[1] ?? status}`}</td>
              </tr>
            );
          })}</tbody></table>
      )}
    </section>
  );
}

function Physical({ col }: { col: ColumnView }) {
  const files = Object.entries(col.state.physical).map(([path, v]) => ({ path, o: asObject(v) })).filter((f) => asText(f.o['role']) !== 'raw');
  const t = activeTarget(col);
  return (
    <section className="stratum" data-stratum="physical" aria-label={`Físico · ${PROFILE_LABEL[col.profile]}`}>
      <h4>Físico <small>archivos o segmentos ({files.length})</small></h4>
      {files.length === 0 ? <p className="muted">Todavía no se almacenó ningún archivo.</p> : (
        <ul className="wll-files">{files.map((f) => (
          <li key={f.path} data-active={t.path === f.path || undefined} data-testid={`file-${col.profile}`}>
            <b>{base(f.path)}</b> <span className="status-chip">{asText(f.o['status'])}</span> <small>{fmtInt(asNum(f.o['rows']) ?? 0)} filas · {fmtInt(asNum(f.o['bytes']) ?? 0)} B simulados{t.path === f.path ? ' · ▶ paso activo' : ''}</small>
          </li>
        ))}</ul>
      )}
    </section>
  );
}

function Logical({ col }: { col: ColumnView }) {
  const rows = Object.entries(col.state.logical).map(([k, v]) => ({ k, o: asObject(v) }));
  return (
    <section className="stratum" data-stratum="logical" aria-label={`Lógico · ${PROFILE_LABEL[col.profile]}`}>
      <h4>Lógico <small>filas que expone el perfil ({rows.length})</small></h4>
      {rows.length === 0 ? <p className="muted">Todavía no hay filas publicadas.</p> : (
        <table className="wll-table"><thead><tr><th scope="col">Txn</th><th scope="col">Cliente</th><th scope="col">Importe</th><th scope="col">Fecha</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.k} data-testid={`logical-${col.profile}`}><th scope="row">{r.k}</th><td>{asText(r.o['cliente'])}</td><td className="num">{fmtInt(asNum(r.o['importe']) ?? 0)}</td><td>{asText(r.o['fecha'])}</td></tr>)}</tbody></table>
      )}
    </section>
  );
}

function Analytic({ col, hidden }: { col: ColumnView; hidden: ReadonlySet<string> }) {
  if (hidden.has('cmp:analytic')) return <section className="stratum" data-stratum="analytic" aria-label={`Analítico · ${PROFILE_LABEL[col.profile]}`}><h4>Analítico <small>resultado de las consultas</small></h4><Masked /></section>;
  const queries = queriesOf(col.run).filter((q) => q.last < col.position && q.resultStep !== null);
  const verdictHidden = hidden.has('cmp:verdict');
  return (
    <section className="stratum" data-stratum="analytic" aria-label={`Analítico · ${PROFILE_LABEL[col.profile]}`}>
      <h4>Analítico <small>resultado de las consultas</small></h4>
      {queries.length === 0 ? <p className="muted">Ninguna consulta ejecutada todavía.</p> : (
        <ul className="wll-queries">{queries.slice(-3).map((q) => {
          const rows = Array.isArray(q.resultStep?.output['rows']) ? (q.resultStep!.output['rows'] as unknown[]).map((r) => asObject(r as never)) : [];
          const verdictKnown = q.verdictIndex !== null && q.verdictIndex < col.position;
          const verdict = q.verdictStep ? asText(q.verdictStep.output['kind']) : 'not-evaluable';
          return (
            <li key={q.queryId} data-testid={`query-${col.profile}`} data-intermediate={q.intermediate || undefined}>
              <b>{q.label}</b>
              <span className="wll-rows">{rows.map((r) => Object.entries(r).map(([k, v]) => `${k === 'ciudad' ? '' : ''}${typeof v === 'number' ? fmtInt(v) : String(v)}`).join(' ')).join(' · ') || NOT_AVAILABLE}</span>
              {verdictKnown ? (verdictHidden ? <Masked what="Veredicto" /> : <VerdictBadge kind={verdict} reason={asText(q.verdictStep?.output['reason']) || null} testId={`verdict-${col.profile}`} />) : <span className="muted">sin veredicto aún</span>}
            </li>
          );
        })}</ul>
      )}
    </section>
  );
}

function Capabilities({ profile, hidden }: { profile: ProfileId; hidden: ReadonlySet<string> }) {
  const c = PROFILE_CAPABILITIES[profile];
  return (
    <div className="wll-caps" data-testid={`caps-${profile}`}>
      {hidden.has('cmp:schema') ? <Masked what="Esquema" /> : <p data-testid={`schema-${profile}`}><b>Esquema.</b> {SCHEMA_POLICY_LABEL[c.schemaPolicy] ?? c.schemaPolicy}</p>}
      {hidden.has('cmp:profiles') ? <Masked what="Capacidades" /> : (
        <dl className="wll-caps-list">
          <div><dt>Almacenamiento</dt><dd>{STORAGE_LABEL[c.storage] ?? c.storage}</dd></div>
          <div><dt>Transacciones</dt><dd>{TRANSACTIONS_LABEL[c.transactions] ?? c.transactions}</dd></div>
          <div><dt>Estadísticas</dt><dd>{STATS_SOURCE_LABEL[c.statsSource] ?? c.statsSource}</dd></div>
        </dl>
      )}
    </div>
  );
}

function ProfileColumn({ col, focus, hidden }: { col: ColumnView; focus: boolean; hidden: ReadonlySet<string> }) {
  return (
    <article className="wll-col" data-profile={col.profile} data-focus={focus || undefined} aria-label={`Perfil ${PROFILE_LABEL[col.profile]}`} data-testid={`col-${col.profile}`}>
      <header>
        <h3><span className="wll-glyph" aria-hidden="true">{PROFILE_GLYPH[col.profile]}</span> {PROFILE_LABEL[col.profile]}</h3>
        <small>paso {col.position} de {col.total}{focus ? ' · conduce la reproducción' : ''}</small>
      </header>
      <Raw col={col} hidden={hidden} />
      <Physical col={col} />
      <Logical col={col} />
      <Analytic col={col} hidden={hidden} />
      <Capabilities profile={col.profile} hidden={hidden} />
    </article>
  );
}

/** Capítulo 1: el comparador de arquitecturas, con los tres perfiles en columnas y los cuatro estratos en filas. */
export function ComparatorView({ view, hidden }: StageViewProps) {
  const focus = useWll((s) => s.focus);
  const setFocus = useWll((s) => s.setFocus);
  return (
    <section className="wll-cmp" aria-label="Comparador de arquitecturas" data-testid="comparator">
      <div className="wll-cmp-bar">
        <div className="segmented" role="group" aria-label="Perfil que conduce la reproducción">
          {PROFILES.map((p) => <button key={p} type="button" className={focus === p ? 'on' : ''} aria-pressed={focus === p} data-testid={`focus-${p}`} onClick={() => { setFocus(p); }}>{PROFILE_LABEL[p]}</button>)}
        </div>
        <span className="muted wll-cmp-note">La reproducción avanza el perfil conductor; los otros se alinean con el mismo bloque del escenario.</span>
        <button type="button" className="wll-skip" onClick={() => playback.seek(view.total)} data-testid="go-end">Ir al final</button>
      </div>
      <div className="wll-cmp-grid">
        {view.columns.map((c) => <ProfileColumn key={c.profile} col={c} focus={c.profile === view.focus.profile} hidden={hidden} />)}
      </div>
    </section>
  );
}
