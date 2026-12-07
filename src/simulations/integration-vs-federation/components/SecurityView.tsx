import { fmt } from '../content/format';
import { securityNote } from '../content/conclusions';
import type { CacheOutcome } from '../domain/cache';
import { CLASSIFICATION, ENFORCEMENT_POINTS, RETENTION, ROLE_LABEL } from '../domain/security';
import { cacheKeyRows, optimizationRows, SEC_PRINCIPALS, SEC_REQUESTS, SEC_ROLES, securityCache, securityFor } from '../state/govern';
import { useIvf } from '../state/store';
import { resultOf, type IvfView } from '../state/view';
import { ResultTable } from './ResultCard';

const OUTCOME_GLYPH: Record<CacheOutcome, string> = {
  'sin caché': '○', fallo: '✕', acierto: '✓', 'acierto desactualizado': '▲', expirada: '◐', invalidada: '↻', denegada: '⊗',
};
const secs = (ms: number): string => `${String(ms / 1000).replace('.', ',')} s`;
const WHO: Record<string, string> = { 'u-analista': 'Analista comercial', 'u-gestor': 'Gestor regional (Bogotá)' };

/**
 * Capítulo 13: seguridad y privacidad. Rol y solicitud producen una decisión (`authorize`), una consulta efectiva con la política
 * inyectada y, si se autoriza, un resultado (`secureExecute`) con las columnas personales enmascaradas. Las cuatro rutas del
 * mismo rol muestran que la delegación y la copia no cambian lo que se entrega; la caché lleva el contexto de autorización.
 * Es un modelo educativo y local, no una implementación de seguridad empresarial.
 */
export function SecurityView({ view, hidden, locked = false }: { view: IvfView; hidden: ReadonlySet<string>; locked?: boolean }) {
  const role = useIvf((s) => s.secRole);
  const reqId = useIvf((s) => s.secRequest);
  const set = useIvf((s) => s.set);
  const req = SEC_REQUESTS.find((r) => r.id === reqId) ?? SEC_REQUESTS[0];
  const aggregate = req.request.kind === 'aggregate';
  const res = securityFor(role, req.id, view.strategy, view.variant.pushdown);
  const opts = optimizationRows(role, req.id);
  const d = res.outcome.decision;
  const a = res.outcome.audit;
  const cache = securityCache();
  const keys = cacheKeyRows();
  const detail = res.outcome.detail;
  return (
    <div className="security operate" data-testid="security-view" data-role={role} data-allowed={d.allowed ? 'true' : 'false'}>
      <div className="join-controls" role="group" aria-label="Rol y solicitud">
        <div className="segmented" role="group" aria-label="Rol">
          {SEC_ROLES.map((r) => (
            <button key={r} type="button" className={role === r ? 'on' : ''} aria-pressed={role === r} data-testid={`sec-role-${r}`} onClick={() => set({ secRole: r })}>{ROLE_LABEL[r]}</button>
          ))}
        </div>
        <label>Solicitud <select value={req.id} data-testid="sec-request" onChange={(e) => set({ secRequest: e.target.value })}>
          {SEC_REQUESTS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
        </select></label>
      </div>

      {!hidden.has('sec:decision') && (
        <section className="pl-card" aria-label="Decisión de la política" data-testid="sec-decision">
          <h3>Decisión <small>antes de planificar</small></h3>
          <p className="status-line" data-testid="sec-status" data-status={d.allowed ? 'complete' : 'failed'}><i className="glyph" aria-hidden="true">{d.allowed ? '✓' : '⊗'}</i> <b>{d.allowed ? 'Autorizada' : 'Denegada'}</b> <span className="muted">para {SEC_PRINCIPALS[role].name}</span></p>
          <dl className="facts-list">
            <div><dt>Contexto de autorización</dt><dd data-testid="sec-context">{d.authContext}</dd></div>
            <div><dt>Políticas aplicadas</dt><dd><ul className="notes" data-testid="sec-policies">{d.policies.map((p) => <li key={p}>{p}</li>)}</ul></dd></div>
            <div><dt>Filtro añadido</dt><dd data-testid="sec-filter">{res.effectiveFilter ?? 'ninguno'}</dd></div>
            <div><dt>Tipo de join</dt><dd data-testid="sec-join">{res.effectiveJoin ?? (aggregate && d.allowed ? 'el de la consulta' : 'no aplica')}</dd></div>
            <div><dt>Columnas enmascaradas</dt><dd data-testid="sec-masked">{d.masked.length ? d.masked.join(', ') : 'ninguna'}</dd></div>
            {!hidden.has('text:security') && d.reasons.length > 0 && <div><dt>Motivo</dt><dd data-testid="sec-reasons">{d.reasons.join(' ')}</dd></div>}
          </dl>
        </section>
      )}

      {!hidden.has('sec:result') && (
        <section className="pl-card" aria-label="Resultado entregado" data-testid="sec-result" data-kind={res.outcome.run ? 'aggregate' : detail ? 'detail' : 'none'}>
          <h3>Resultado <small>tras la política</small></h3>
          {res.outcome.run && res.outcome.run.status !== 'failed' && (
            <ResultTable result={resultOf(res.outcome.run)} testId="sec-table" caption={`Ventas por ciudad para ${SEC_PRINCIPALS[role].name}`} />
          )}
          {detail && (
            <div className="rel-wrap">
              <table className="mini" data-testid="sec-detail">
                <caption>Detalle de clientes para {SEC_PRINCIPALS[role].name}</caption>
                <thead><tr>{detail.columns.map((c) => <th key={c.name} scope="col">{c.name}{d.masked.includes(c.name) ? ' (enmascarada)' : ''}</th>)}</tr></thead>
                <tbody>{detail.rows.map((r, i) => <tr key={i}>{detail.columns.map((c) => <td key={c.name}>{String(r[c.name] ?? 'NULL')}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
          {!d.allowed && <p className="join-error" data-testid="sec-denied"><i className="glyph" aria-hidden="true">⊗</i> Solicitud denegada: no se devuelve ninguna fila. No es «cero filas»; el dato no se entrega.</p>}
          {d.allowed && res.outcome.error && <p className="join-error" data-testid="sec-error"><i className="glyph" aria-hidden="true">✕</i> Autorizada, pero sin resultado: {res.outcome.error}</p>}
          {res.outcome.run && res.matchesReference !== null && (
            <p className="muted" data-testid="sec-reference" data-match={res.matchesReference ? 'true' : 'false'}><i className="glyph" aria-hidden="true">{res.matchesReference ? '✓' : '✕'}</i> {res.matchesReference ? 'Coincide' : 'No coincide'} con la referencia independiente evaluada con la consulta efectiva.</p>
          )}
          <dl className="facts-list" data-testid="sec-audit">
            <div><dt>Auditoría</dt><dd>t = {secs(a.at)} · {a.principal} · {a.request} · {a.allowed ? 'permitida' : 'denegada'}</dd></div>
          </dl>
        </section>
      )}

      {!hidden.has('sec:exposure') && (
        <section className="pl-card" aria-label="Exposición en el motor" data-testid="sec-exposure">
          <h3>Exposición en el motor <small>columnas personales fuera de la fuente</small></h3>
          {!aggregate || !res.outcome.run
            ? <p className="muted">Solo se evalúa en consultas agregadas autorizadas.</p>
            : res.exposure.length
              ? (
                <div className="rel-wrap">
                  <table className="mini" data-testid="sec-exposure-table">
                    <caption>Operadores con datos personales en memoria{locked ? '' : ` (${view.variant.label})`}</caption>
                    <thead><tr><th scope="col">Operador</th><th scope="col">Ubicación</th><th scope="col">Columnas personales</th></tr></thead>
                    <tbody>{res.exposure.map((x) => <tr key={x.node}><th scope="row">{x.node}</th><td className="txt">{x.location}</td><td className="txt">{x.columns.join(', ')}</td></tr>)}</tbody>
                  </table>
                </div>
              )
              : <p className="muted" data-testid="sec-exposure-none"><i className="glyph" aria-hidden="true">✓</i> Ninguna columna personal llega al motor con esta ruta{locked ? '' : ` (${view.variant.label})`}.</p>}
        </section>
      )}

      {!hidden.has('sec:optimization') && (
        <section className="pl-card wide" aria-label="La misma solicitud con cada optimización" data-testid="sec-optimization">
          <h3>Con cada optimización <small>mismo rol y misma solicitud</small></h3>
          {aggregate
            ? (
              <div className="rel-wrap">
                <table className="mini counts" data-testid="sec-opt-table">
                  <caption>Ruta y cifra entregada a {SEC_PRINCIPALS[role].name}</caption>
                  <thead><tr><th scope="col">Ruta</th><th scope="col">Estado</th><th scope="col">Transacc.</th><th scope="col">Ventas</th><th scope="col">Coincide con la referencia</th><th scope="col">Columnas personales en el motor</th></tr></thead>
                  <tbody>
                    {opts.map((o) => (
                      <tr key={o.id} data-route={o.id}>
                        <th scope="row">{o.label}</th>
                        <td className="txt"><i className="glyph" aria-hidden="true">{o.result.outcome.decision.allowed ? '✓' : '⊗'}</i> {o.result.outcome.decision.allowed ? 'autorizada' : 'denegada'}</td>
                        <td>{o.result.total ? o.result.total.transacciones : '—'}</td><td>{o.result.total ? fmt(o.result.total.ventas) : '—'}</td>
                        <td className="txt">{o.result.matchesReference === null ? '—' : o.result.matchesReference ? '✓ sí' : '✕ no'}</td>
                        <td>{o.result.exposure.length}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
            : <p className="muted">Las optimizaciones (delegación, copia, caché) se comparan con la solicitud de ventas agregadas.</p>}
        </section>
      )}

      {!hidden.has('sec:cache') && (
        <section className="pl-card wide" aria-label="Caché y autorización" data-testid="sec-cache">
          <h3>Caché con contexto de autorización <small>TTL de 100 s · reloj simulado</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="sec-keys">
              <caption>Clave de caché de la consulta de ventas</caption>
              <thead><tr><th scope="col">Rol</th><th scope="col">Contexto de autorización</th><th scope="col">Consulta efectiva</th></tr></thead>
              <tbody>{keys.map((k) => <tr key={k.role}><th scope="row">{k.name}</th><td className="txt">{k.authContext}</td><td className="txt">{k.effectiveQuery}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="rel-wrap">
            <table className="mini counts timeline-table" data-testid="sec-cache-table">
              <caption>Solicitudes en orden de tiempo</caption>
              <thead><tr><th scope="col">Instante</th><th scope="col">Solicitante</th><th scope="col">Resultado</th></tr></thead>
              <tbody>
                {cache.events.map((e, i) => (
                  <tr key={i} data-outcome={e.outcome}>
                    <th scope="row">{secs(e.at)}</th><td className="txt">{WHO[e.principal] ?? e.principal}</td>
                    <td className="txt"><i className="glyph" aria-hidden="true">{OUTCOME_GLYPH[e.outcome]}</i> {e.outcome}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="pl-card wide" aria-label="Controles y clasificación">
        <h3>Dónde se aplica cada control <small>modelo educativo y local</small></h3>
        <div className="rel-wrap">
          <table className="mini" data-testid="sec-enforcement">
            <caption>Puntos de aplicación</caption>
            <thead><tr><th scope="col">Punto</th><th scope="col">Control</th></tr></thead>
            <tbody>{ENFORCEMENT_POINTS.map((p) => <tr key={p.point}><th scope="row">{p.point}</th><td className="txt">{p.control}</td></tr>)}</tbody>
          </table>
        </div>
        <div className="rel-wrap">
          <table className="mini" data-testid="sec-classification">
            <caption>Clasificación de columnas y retención declarada</caption>
            <thead><tr><th scope="col">Elemento</th><th scope="col">Clasificación o retención</th></tr></thead>
            <tbody>
              {Object.entries(CLASSIFICATION).map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td className="txt">{v}</td></tr>)}
              {Object.entries(RETENTION).map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td className="txt">{v}</td></tr>)}
            </tbody>
          </table>
        </div>
      </section>

      {!hidden.has('text:security') && <p className="diff wide" data-testid="security-note">{securityNote(SEC_PRINCIPALS[role].name, res, opts)}</p>}
    </div>
  );
}
