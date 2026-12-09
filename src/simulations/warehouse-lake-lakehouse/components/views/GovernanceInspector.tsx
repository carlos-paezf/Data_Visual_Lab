import type { Json } from '../../domain';
import { formatMilli } from '../../domain';
import { fmtInt, NOT_AVAILABLE } from '../../content/format';
import { govModel, type GovDecision, type GovModel, type GovRead } from '../../state/models-e-gov';
import { Masked, VerdictBadge } from '../bits';
import type { StageViewProps } from './types';

const ZONES = [['raw', 'Bruto'], ['published', 'Publicado'], ['catalog', 'Catálogo'], ['audit-log', 'Auditoría']] as const;
const ZONE_NAME: Readonly<Record<string, string>> = { raw: 'bruto', published: 'publicado', catalog: 'catálogo', 'audit-log': 'registro de auditoría' };
const cell = (v: Json | undefined): string => (v === null || v === undefined ? NOT_AVAILABLE : typeof v === 'number' ? fmtInt(v) : String(v));
const verdictKind = (v: string | null): 'equivalent' | 'divergent' | 'not-evaluable' => (v === 'equivalent' || v === 'divergent' ? v : 'not-evaluable');

function Section({ k, label, hidden, testId, children }: { k: string; label: string; hidden: ReadonlySet<string>; testId: string; children: React.ReactNode }) {
  return (
    <section aria-label={label} data-testid={testId} data-k={k}>
      <h4>{label}</h4>
      {hidden.has(k) ? <Masked /> : children}
    </section>
  );
}

function Roles({ m, hidden }: { m: GovModel; hidden: ReadonlySet<string> }) {
  return (
    <Section k="gov:roles" label="Roles y autorización" hidden={hidden} testId="gov-roles">
      <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Roles (tabla desplazable)">
        <table className="wll-table">
          <thead><tr><th scope="col">Rol</th><th scope="col">Autorización máxima</th><th scope="col">Si la supera</th><th scope="col">Entrega</th><th scope="col">Responsabilidad</th></tr></thead>
          <tbody>{m.roles.map((r) => (
            <tr key={r.id} data-testid={`gov-role-${r.id}`}>
              <th scope="row">{r.label}</th><td>{r.clearance}</td><td>{r.aboveClearance}</td><td>{r.aggregatesOnly ? 'solo agregados' : 'filas'}</td><td>{r.rationale}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Section>
  );
}

function Matrix({ m, hidden }: { m: GovModel; hidden: ReadonlySet<string> }) {
  const rows = m.roles.filter((r) => m.matrix[r.id]);
  return (
    <Section k="gov:matrix" label="Matriz de roles y zonas (decisiones del motor)" hidden={hidden} testId="gov-matrix">
      <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Matriz de roles y zonas (tabla desplazable)">
        <table className="wll-table wll-gov-matrix">
          <thead><tr><th scope="col">Rol</th>{ZONES.map(([z, l]) => <th key={z} scope="col">{l}</th>)}</tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id} data-testid={`gov-row-${r.id}`}>
              <th scope="row">{r.label}</th>
              {ZONES.map(([z]) => {
                const c = m.matrix[r.id][z];
                return (
                  <td key={z} data-testid={`gov-cell-${r.id}-${z}`} data-allowed={c.allowed} title={c.reason}>
                    <span className={`wll-gov-chip ${c.allowed ? 'ok' : 'no'}`}><b aria-hidden="true">{c.allowed ? '✓' : '✕'}</b> {c.allowed ? 'permitido' : 'rechazado'}</span>
                  </td>
                );
              })}
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="muted wll-gov-note">Cada celda es una solicitud real a la regla de acceso del rol: bruto = txn, cliente e importe; publicado = ciudad y suma de importe. Cada decisión quedó en la bitácora. El motivo de cada decisión está en el título de la celda.</p>
    </Section>
  );
}

function Classification({ m, hidden }: { m: GovModel; hidden: ReadonlySet<string> }) {
  return (
    <Section k="gov:classification" label="Clasificación única de atributos" hidden={hidden} testId="gov-classification">
      <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Clasificación (tabla desplazable)">
        <table className="wll-table">
          <thead><tr><th scope="col">Atributo</th><th scope="col">Nivel</th><th scope="col">Papel</th><th scope="col">Presentación a quien no tiene acceso pleno</th><th scope="col">Retención (ticks lógicos)</th></tr></thead>
          <tbody>{m.classification.map((c) => (
            <tr key={c.attribute} data-testid={`gov-class-${c.attribute}`} data-level={c.level}>
              <th scope="row">{c.attribute}</th><td>{c.level}</td><td>{c.kind}</td><td>{c.mask}</td><td className="num">{fmtInt(c.retentionTicks)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <p className="muted wll-gov-note">Máscaras, retención, políticas y motivos de rechazo derivan de esta única tabla. Un atributo sin clasificar se trata como el más sensible.</p>
    </Section>
  );
}

function RowsTable({ rows, label, testId }: { rows: NonNullable<GovRead['rowsShown']>; label: string; testId: string }) {
  const cols = rows.length > 0 ? Object.keys(rows[0]) : [];
  return (
    <div className="wll-table-wrap" tabIndex={0} role="region" aria-label={`${label} (tabla desplazable)`} data-testid={testId}>
      <table className="wll-table">
        <caption className="wll-cap">{label}</caption>
        <thead><tr>{cols.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{cols.map((c) => <td key={c} className={typeof r[c] === 'number' ? 'num' : undefined}>{cell(r[c])}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

function Reads({ m, hidden }: { m: GovModel; hidden: ReadonlySet<string> }) {
  return (
    <Section k="gov:reads" label="Lecturas gobernadas: con y sin enmascaramiento" hidden={hidden} testId="gov-reads">
      <div className="wll-gov-reads">
        {m.reads.map((r) => (
          <article key={r.id} className="wll-gov-read" data-testid={`gov-read-${r.id}`} data-allowed={r.allowed} data-masked={r.masked.join(',') || undefined} aria-label={`${r.role}: ${r.label}`}>
            <header>
              <b>{r.role}</b> · {r.label}{' '}
              <span className={`wll-gov-chip ${r.allowed ? 'ok' : 'no'}`}><b aria-hidden="true">{r.allowed ? '✓' : '✕'}</b> {r.allowed ? 'permitida' : 'rechazada'}</span>{' '}
              {r.verdict ? <VerdictBadge kind={verdictKind(r.verdict)} /> : null}
            </header>
            <p data-testid={`gov-read-${r.id}-reason`}>{r.reason}</p>
            {r.minimizedFrom ? <p className="muted" data-testid={`gov-read-${r.id}-minimized`}>{r.minimizedFrom}</p> : null}
            {r.masked.length > 0 ? <p data-testid={`gov-read-${r.id}-masked`}>Columnas enmascaradas por el motor: {r.masked.join(', ')}</p> : null}
            {r.suppressed ? <p data-testid={`gov-read-${r.id}-suppressed`} data-groups={r.suppressed.groups} className="wll-gov-suppressed"><b>Umbral mínimo de celda (k = {r.suppressed.minGroupSize}):</b> {r.suppressed.reason}.</p> : null}
            <div className="wll-gov-rows">
              {r.rowsClear && r.masked.length > 0 ? <RowsTable rows={r.rowsClear} label="Sin enmascarar (lo que calcula el motor)" testId={`gov-read-${r.id}-clear`} /> : null}
              {r.rowsShown ? <RowsTable rows={r.rowsShown} label={r.masked.length > 0 ? 'Con enmascaramiento (lo que recibe el rol)' : 'Lo que recibe el rol'} testId={`gov-read-${r.id}-shown`} /> : <p className="muted" data-testid={`gov-read-${r.id}-none`}>No se entregó ningún resultado: {NOT_AVAILABLE}.</p>}
            </div>
          </article>
        ))}
      </div>
    </Section>
  );
}

function Audit({ m, hidden }: { m: GovModel; hidden: ReadonlySet<string> }) {
  const s = m.auditSummary;
  return (
    <Section k="gov:audit" label="Bitácora de auditoría (incluye los rechazos)" hidden={hidden} testId="gov-audit">
      <p data-testid="gov-audit-summary" className="wll-gov-summary">
        Decisiones registradas: <b data-testid="gov-audit-total" data-value={s.total}>{fmtInt(s.total)}</b> · permitidas: <b data-testid="gov-audit-allowed" data-value={s.allowed}>{fmtInt(s.allowed)}</b> · rechazadas: <b data-testid="gov-audit-denied" data-value={s.denied}>{fmtInt(s.denied)}</b>{s.errors > 0 ? <> · con error: <b data-testid="gov-audit-errors" data-value={s.errors}>{fmtInt(s.errors)}</b></> : null}
        {m.auditRead ? <> · el Auditor vio <b data-testid="gov-audit-seen" data-value={m.auditRead.entriesSeen}>{fmtInt(m.auditRead.entriesSeen)}</b> entradas</> : null}
      </p>
      <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Bitácora de auditoría (tabla desplazable)">
        <table className="wll-table">
          <thead><tr><th scope="col">N.º</th><th scope="col">Decisión</th><th scope="col">Rol</th><th scope="col">Zona</th><th scope="col">Objeto</th><th scope="col">Motivo</th></tr></thead>
          <tbody>{m.audit.map((a) => (
            <tr key={a.seq} data-testid="gov-audit-row" data-decision={a.decision}>
              <td className="num">{fmtInt(a.seq)}</td>
              <td><span className={`wll-gov-chip ${a.decision === 'allowed' ? 'ok' : 'no'}`}><b aria-hidden="true">{a.decision === 'allowed' ? '✓' : a.decision === 'error' ? '!' : '✕'}</b> {a.decision === 'allowed' ? 'permitido' : a.decision === 'error' ? 'con error' : 'rechazado'}</span></td>
              <td>{m.roles.find((r) => r.id === a.role)?.label ?? a.role}</td><td>{ZONE_NAME[a.zone] ?? a.zone}</td><td>{a.object}</td><td>{a.reason}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </Section>
  );
}

function Retention({ m, hidden }: { m: GovModel; hidden: ReadonlySet<string> }) {
  return (
    <Section k="gov:retention" label="Retención derivada de la clasificación (reloj lógico)" hidden={hidden} testId="gov-retention">
      {m.retention.map((r) => (
        <div key={r.clock} data-testid={`gov-retention-${r.clock}`}>
          <p className="wll-gov-summary">Reloj lógico {fmtInt(r.clock)}: elementos afectados <b data-testid={`gov-retention-affected-${r.clock}`} data-value={r.affected.length}>{fmtInt(r.affected.length)}</b> de {fmtInt(r.examined)}</p>
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label={`Retención en el reloj ${r.clock} (tabla desplazable)`}>
            <table className="wll-table">
              <thead><tr><th scope="col">Objeto</th><th scope="col">Contenido</th><th scope="col">Ventana (ticks)</th><th scope="col">Antigüedad (ticks)</th><th scope="col">Estado</th></tr></thead>
              <tbody>{r.objects.map((o) => (
                <tr key={o.path} data-testid="gov-retention-row" data-affected={o.affected}>
                  <th scope="row">{o.path}</th><td>{o.columns}</td><td className="num">{fmtInt(o.window)}</td><td className="num">{fmtInt(o.age)}</td>
                  <td><span className={`wll-gov-chip ${o.affected ? 'no' : 'ok'}`}><b aria-hidden="true">{o.affected ? '✕' : '✓'}</b> {o.affected ? 'afectado: supera la ventana' : 'dentro de la ventana'}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      ))}
    </Section>
  );
}

function CriteriaList({ d, hidden }: { d: GovDecision; hidden: ReadonlySet<string> }) {
  return hidden.has('gov:criteria') ? <Masked what="Criterios" /> : (
    <ul className="wll-chips" aria-label={`Criterios de ${d.id}`} data-testid={`gov-criteria-${d.id}`}>{d.criteria.map((c) => <li key={c.id}>{c.label}</li>)}</ul>
  );
}

function Decisions({ m, hidden }: { m: GovModel; hidden: ReadonlySet<string> }) {
  const crit = (d: GovDecision) => d.criteria;
  return (
    <section aria-label="Decisión arquitectónica por criterios" data-testid="gov-decisions">
      <h4>Decisión arquitectónica por criterios <small>(costos en milli-uc ILUSTRATIVAS; ningún precio real)</small></h4>
      {m.decisions.map((d) => (
        <article key={d.id} className="wll-gov-decision" data-testid={`gov-decision-${d.id}`} aria-label={`Carga ${d.id}`}>
          <header><b>{d.id}</b> · {d.title}</header>
          <p className="muted">{d.description}</p>
          <CriteriaList d={d} hidden={hidden} />
          {hidden.has('gov:decision') ? <Masked what="Evaluación" /> : (
            <>
              <div className="wll-table-wrap" tabIndex={0} role="region" aria-label={`Opciones de ${d.id} (tabla desplazable)`}>
                <table className="wll-table">
                  <thead><tr><th scope="col">Opción</th>{crit(d).map((c) => <th key={c.id} scope="col">{c.label}</th>)}<th scope="col">Costo ilustrativo</th><th scope="col">Resultado</th></tr></thead>
                  <tbody>{d.options.map((o) => (
                    <tr key={o.option} data-testid={`gov-option-${d.id}-${o.option}`} data-feasible={o.feasible} data-winner={o.option === d.winner || undefined}>
                      <th scope="row">{o.label}</th>
                      {crit(d).map((c) => <td key={c.id}><b aria-hidden="true">{o.met[c.id] ? '✓' : '✕'}</b> {o.met[c.id] ? 'cumple' : 'incumple'}</td>)}
                      <td className="num" data-value={o.totalMilli ?? undefined}>{formatMilli(o.totalMilli)}</td>
                      <td>{o.option === d.winner ? '★ recomendada' : o.feasible ? 'factible' : 'descartada'}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
              <p data-testid={`gov-winner-${d.id}`} data-value={d.winner} className="wll-gov-summary">Recomendación: <b>{d.winner === 'none' ? 'ninguna opción cumple las restricciones' : d.winnerLabel}</b>. <span className="muted">{d.reason}</span></p>
              {d.options.some((o) => !o.feasible && o.blockers.length > 0) ? (
                <ul className="wll-gov-blockers" aria-label={`Motivos de descarte en ${d.id}`}>{d.options.filter((o) => !o.feasible).map((o) => <li key={o.option}><b>{o.label}</b>: {o.blockers[0] ?? 'costo no disponible'}</li>)}</ul>
              ) : null}
            </>
          )}
        </article>
      ))}
      {m.tally && !hidden.has('gov:decision') ? (
        <p data-testid="gov-tally" data-value={Object.keys(m.tally).length} className="wll-gov-summary">Ganadores distintos entre {fmtInt(m.decisions.length)} cargas: <b>{fmtInt(Object.keys(m.tally).length)}</b> ({Object.entries(m.tally).map(([k, n]) => `${k === 'none' ? 'ninguna' : k} ×${n}`).join(', ')}).</p>
      ) : null}
    </section>
  );
}

/** Capítulo 15: roles, clasificación, enmascaramiento, auditoría, retención y decisión por criterios (todo del estado publicado por el motor; K2). */
export function GovernanceInspector({ view, hidden }: StageViewProps) {
  const m = govModel(view.focus.state);
  return (
    <section className="wll-gov" aria-label="Inspector de gobernanza" data-testid="governance-inspector">
      <p className="wll-sim-label" data-testid="gov-sim-label">Controles SIMULADOS: no protegen nada real y el catálogo técnico no es la gobernanza completa. Clasificar un atributo no lo cifra: la política debe aplicarse.</p>
      {m === null ? <p className="wll-empty" role="status" data-testid="gov-empty">Todavía no hay decisiones de gobernanza: avance la reproducción.</p> : (
        <>
          {m.roles.length > 0 ? <Roles m={m} hidden={hidden} /> : null}
          {Object.keys(m.matrix).length > 0 ? <Matrix m={m} hidden={hidden} /> : null}
          {m.classification.length > 0 ? <Classification m={m} hidden={hidden} /> : null}
          {m.reads.length > 0 ? <Reads m={m} hidden={hidden} /> : null}
          {m.audit.length > 0 ? <Audit m={m} hidden={hidden} /> : null}
          {m.retention.length > 0 ? <Retention m={m} hidden={hidden} /> : null}
          {m.decisions.length > 0 ? <Decisions m={m} hidden={hidden} /> : null}
        </>
      )}
    </section>
  );
}
