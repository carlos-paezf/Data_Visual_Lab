import { COUNTER_LABEL, fmtInt, NOT_AVAILABLE, OPERATOR_LABEL, PROFILE_LABEL } from '../../content/format';
import { fmtValue, labelKey } from '../../content/narrative';
import { OPTIMIZATION_LABEL } from '../../content/chapters/ch09';
import { asText, resultOf, totalsOf, TOTAL_KEYS } from '../../state/runs';
import { playback } from '../../state/store';
import type { WllView } from '../../state/view';
import { Masked, VerdictBadge } from '../bits';
import { QueryControls } from './QueryControls';
import type { StageViewProps } from './types';

const COUNTER_ORDER = TOTAL_KEYS as readonly string[];

function paramText(params: Readonly<Record<string, unknown>>): string {
  const e = Object.entries(params);
  if (e.length === 0) return '—';
  // Etiquetas en español y valores formateados (R3-02): nunca `clave=valor` con nombres internos.
  return e.map(([k, v]) => `${labelKey(k, 0, '')}: ${fmtValue(v as never, k, 1)}`).join(' · ');
}

/** Resultado, veredicto, optimizaciones ignoradas y nota de la variante: los elementos que dan las conclusiones del capítulo 9. */
export function QueryOutcome({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const s2 = view.s2;
  const q = view.focus.query;
  if (!s2 || !q) return null;
  const result = q.complete ? resultOf(q.query) : null;
  const verdict = q.verdictShown ? s2.verdict : null;
  return (
    <div className="wll-outcome" data-testid="query-outcome">
      <section aria-label="Resultado de la consulta" data-testid="query-result">
        <h4>Resultado</h4>
        {hidden.has('query:result') ? <Masked /> : result ? (
          <table className="wll-table"><thead><tr><th scope="col">Ciudad</th><th scope="col">Suma del importe</th></tr></thead>
            <tbody>{result.rows.map((r, i) => <tr key={i} data-testid="result-row"><th scope="row">{asText(r['ciudad'])}</th><td className="num">{fmtInt(Number(Object.entries(r).find(([k]) => k.startsWith('sum('))?.[1] ?? 0))}</td></tr>)}</tbody></table>
        ) : <p className="muted">La consulta todavía no entregó el resultado.</p>}
      </section>
      <section aria-label="Veredicto del oráculo" data-testid="query-verdict">
        <h4>Veredicto del oráculo</h4>
        {hidden.has('query:verdict') ? <Masked /> : verdict ? <VerdictBadge kind={verdict.kind} reason={verdict.reason} testId="s2-verdict" /> : <p className="muted">Sin veredicto todavía.</p>}
      </section>
      <section aria-label="Optimizaciones no aplicables" data-testid="query-ignored">
        <h4>Optimizaciones pedidas y no aplicables</h4>
        {hidden.has('query:ignored') ? <Masked /> : s2.ignored.length === 0 ? <p className="muted">Todas las optimizaciones pedidas son aplicables en este perfil y formato.</p> : (
          <ul>{s2.ignored.map((i) => <li key={i.optimization} data-testid="ignored-item"><b>{i.optimization}</b>: {i.reason}</li>)}</ul>
        )}
      </section>
      <section aria-label="Estadísticas y política" data-testid="variant-section">
        <h4>Estadísticas y política</h4>
        {hidden.has('variant:note') ? <Masked /> : <p data-testid="variant-note-view">{view.variant.label}. {view.variant.note}</p>}
      </section>
    </div>
  );
}

/** Aviso visible de resultado divergente (nunca en silencio). */
export function DivergenceBanner({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const q = view.focus.query;
  if (!view.s2 || !q?.verdictShown || hidden.has('query:verdict') || view.s2.verdict.kind !== 'divergent') return null;
  return (
    <p className="wll-divergent" role="alert" data-testid="divergent-banner"><b aria-hidden="true">⚠</b> <b>Resultado DIVERGENTE.</b> {view.s2.verdict.reason ?? ''} Esta variante usa una política insegura a propósito: el resultado difiere del oráculo independiente.</p>
  );
}

/** Capítulo 9: visor del plan de consulta. Cada fila es un operador de la ejecución y sus contadores son los de la traza (I22). */
export function QueryPlanView({ view, hidden }: StageViewProps) {
  const s2 = view.s2;
  if (!s2) return null;
  const q = view.focus.query;
  const ops = s2.query.operators;
  const executedIds = new Set((q?.executed ?? []).map((o) => o.id));
  const totals = totalsOf(q?.executed ?? []);
  const started = view.queryStart !== null && view.position > view.queryStart;
  return (
    <section className="wll-plan" aria-label="Visor del plan de consulta" data-testid="plan-viewer">
      <QueryControls view={view} />
      <div className="wll-plan-head">
        <p data-testid="plan-config"><b>{PROFILE_LABEL[s2.cfg.profile]}</b> · {OPTIMIZATION_LABEL[s2.cfg.optimization]} · formato efectivo {s2.cfg.profile === 'warehouse' ? 'segmento' : s2.cfg.profile === 'lakehouse' ? 'parquet' : s2.cfg.format}</p>
        <span className={`wll-i22 ${s2.query.planMatchesTrace ? 'ok' : 'bad'}`} data-testid="i22-badge" data-i22={s2.query.planMatchesTrace}>
          <b aria-hidden="true">{s2.query.planMatchesTrace ? '✓' : '✗'}</b> {s2.query.planMatchesTrace ? 'El plan mostrado es la traza ejecutada: contadores medidos, no estimados' : 'El plan no coincide con la traza ejecutada'}
        </span>
        {view.queryStart !== null && view.position < view.queryStart + 1 && (
          <button type="button" className="wll-skip" data-testid="go-query" onClick={() => playback.seek(view.queryStart as number)}>Ir a la consulta (omitir las {view.queryStart} cargas previas)</button>
        )}
      </div>
      <table className="wll-table wll-plan-table" data-testid="plan-table">
        <caption className="sr-only">Operadores del plan, en orden de ejecución, con los contadores de la ejecución</caption>
        <thead><tr><th scope="col">#</th><th scope="col">Operador</th><th scope="col">Parámetros</th><th scope="col">Estado</th><th scope="col">Contadores de la ejecución</th></tr></thead>
        <tbody>
          {ops.map((o, i) => {
            const done = executedIds.has(o.id);
            const entries = Object.entries(o.counters).sort(([a], [b]) => COUNTER_ORDER.indexOf(a) - COUNTER_ORDER.indexOf(b));
            return (
              <tr key={o.id} data-testid={`op-${o.id}`} data-op-kind={o.kind} data-state={done ? 'done' : 'pending'} data-active={q?.executed.at(-1)?.id === o.id || undefined}>
                <td>{i + 1}</td>
                <th scope="row"><span title={o.description}>{OPERATOR_LABEL[o.kind] ?? o.kind}</span><small className="muted"> {o.id}</small></th>
                <td className="wll-params">{paramText(o.params)}</td>
                <td>{done ? '▶ ejecutado' : '○ pendiente'}</td>
                <td data-testid={`op-counters-${o.id}`}>
                  {!done ? <span className="muted" title="Se conocen al ejecutar (A4)">—</span> : hidden.has('plan:counters') ? <Masked /> : entries.length === 0 ? <span className="muted">sin contadores</span> : (
                    <ul className="wll-counters">{entries.map(([k, v]) => <li key={k} data-counter={k}><span>{COUNTER_LABEL[k] ?? k}</span> <b>{fmtInt(v)}</b></li>)}</ul>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          <tr data-testid="plan-totals">
            <th scope="row" colSpan={4}>Totales hasta el paso actual{started ? '' : ' (aún sin operadores ejecutados)'}</th>
            <td>{hidden.has('plan:totals') ? <Masked /> : !started ? <span className="muted">{NOT_AVAILABLE}</span> : (
              <ul className="wll-counters">{(['filesOpened', 'footersRead', 'groupsRead', 'groupsSkipped', 'columnsRead', 'rowsExamined', 'rowsAfterPushdown', 'bytesSimulated'] as const).map((k) => <li key={k} data-total={k}><span>{COUNTER_LABEL[k]}</span> <b>{fmtInt(totals[k])}</b></li>)}</ul>
            )}</td>
          </tr>
        </tfoot>
      </table>
      <DivergenceBanner view={view} hidden={hidden} />
      <QueryOutcome view={view} hidden={hidden} />
    </section>
  );
}
