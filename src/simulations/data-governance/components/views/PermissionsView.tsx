import { useEffect, useMemo, useState } from 'react';
import { Tabs } from '../../../../shared/ui/Tabs';
import type { RunResult } from '../../domain';
import { STATUS_GLYPH, STATUS_LABEL, list } from '../../content/format';
import { engineModel } from '../../state/model';
import { runFor } from '../../state/run';
import {
  cellOf, permissionsModel, policyReading,
  type PermCell, type PermEntry, type PermissionsModel, type PolicyReading,
} from '../../state/models/permissions';
import { Masked, TruthChip } from '../bits';
import { useGridNav } from './raci/gridNav';
import '../../styles/views/permissions.css';
import type { StageViewProps } from './types';

type PermTab = 'matriz' | 'politica';
type Lens = 'rbac' | 'abac';
const TABS: { id: PermTab; label: string; testId: string }[] = [
  { id: 'matriz', label: 'Matriz sujeto × recurso × finalidad', testId: 'perm-tab-matriz' },
  { id: 'politica', label: 'Política versionada y precedencia', testId: 'perm-tab-politica' },
];

const outcomeClass = (o: PermEntry['outcome']): string => (o === 'DENY' ? 'deny' : o === 'PERMIT' ? 'permit' : 'permit-o');
const GLYPH: Readonly<Record<PermEntry['outcome'], string>> = { PERMIT: '✓', 'PERMIT+O': '✓+', DENY: '✗' };

/** Una entrada de la celda en la lente elegida. Bajo el candado, la lente ABAC oculta la decisión. */
function EntryLine({ entry, lens, hidden, current }: { entry: PermEntry; lens: Lens; hidden: ReadonlySet<string>; current?: boolean }) {
  const mark = current ? <span className="dg-perm-here"><b aria-hidden="true">◀</b> solicitud de la variante</span> : null;
  if (lens === 'rbac') {
    return (
      <span className="dg-perm-line" data-lens="rbac" data-version={entry.version} data-current={current ? 'true' : undefined}>
        <span className="dg-perm-v">{entry.version}</span>
        {entry.roleRules.length > 0
          ? <><b aria-hidden="true">●</b> El rol alcanza <code>{entry.roleRules.join(', ')}</code></>
          : <><b aria-hidden="true">○</b> Ningún permiso alcanza al rol</>}
        {mark}
      </span>
    );
  }
  return (
    <span className="dg-perm-line" data-lens="abac" data-version={entry.version} data-current={current ? 'true' : undefined}>
      <span className="dg-perm-v">{entry.version}</span>
      {entry.conditions.length > 0 && entry.conditions.map((c) => (
        <span key={c.rule} className="dg-perm-cond">{hidden.has('perm:conditions') ? <Masked /> : <><code>{c.rule}</code> <TruthChip truth={c.truth ?? 'indeterminada'} /></>}</span>
      ))}
      {hidden.has('perm:outcome') ? <Masked /> : (
        <span className={`dg-chip o-${outcomeClass(entry.outcome)}`} data-outcome={entry.outcome}><b aria-hidden="true">{GLYPH[entry.outcome]}</b> {entry.outcomeLabel}</span>
      )}
      {mark}
    </span>
  );
}

function Detail({ cell, model, hidden, requestId }: { cell: PermCell | undefined; model: PermissionsModel; hidden: ReadonlySet<string>; requestId: string }) {
  if (!cell) return <p className="muted" role="status" data-testid="perm-detail">Elija una celda para ver la solicitud, los atributos del sujeto y lo que la política evaluó.</p>;
  const subject = model.subjects.find((s) => s.id === cell.subject)!;
  const column = model.columns.find((c) => c.key === cell.column)!;
  return (
    <div className="dg-perm-detail" role="status" data-testid="perm-detail">
      <p><b>{subject.id}</b> · {subject.label} · {list(subject.roles)} → <code>{column.resource}</code> con finalidad <code>{column.purpose}</code></p>
      <p className="muted">Atributos: {subject.attributes.map((a) => `${a.label} = ${a.value ?? 'sin registrar'}`).join(' · ')}</p>
      <ul>
        {cell.entries.map((e) => (
          <li key={e.requestId} data-request={e.requestId} aria-current={e.requestId === requestId ? 'true' : undefined}>
            <code>{e.requestId}</code> · {e.operation} · t = {e.t} · política {e.version}:{' '}
            {hidden.has('perm:conditions') ? <Masked /> : e.conditions.length === 0 ? 'ningún permiso apunta a la solicitud' : e.conditions.map((c) => <span key={c.rule}><code>{c.rule}</code> {c.truth === 'indeterminada' && c.missing ? `(falta ${c.missing}) ` : ''}</span>)}
            {' '}
            {hidden.has('perm:outcome') ? <Masked /> : <><b>{e.outcomeLabel}</b> <code>{e.principal}</code>{e.obligations.length > 0 ? <> · {e.obligations.join('; ')}</> : null}</>}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Matrix({ model, hidden, lens, setLens, requestId }: { model: PermissionsModel; hidden: ReadonlySet<string>; lens: Lens; setLens: (l: Lens) => void; requestId: string }) {
  const nav = useGridNav(model.subjects.length, model.columns.length);
  // La celda de la solicitud de la variante: se resalta y su detalle se abre al cambiar de variante (A.18, R4-M4).
  const here = useMemo(() => {
    for (const s of model.subjects) for (const c of model.columns) if (cellOf(model, s.id, c.key)?.entries.some((e) => e.requestId === requestId)) return { subject: s.id, column: c.key };
    return null;
  }, [model, requestId]);
  const [pick, setPick] = useState<{ subject: string; column: string } | null>(here);
  useEffect(() => { setPick(here); }, [here]);
  return (
    <div className="dg-perm-matrix" data-testid="perm-matrix-wrap">
      <div className="dg-perm-bar">
        <div className="dg-perm-lens" role="group" aria-label="Lente de lectura">
          <button type="button" aria-pressed={lens === 'rbac'} onClick={() => setLens('rbac')} data-testid="lens-rbac">Solo el rol (RBAC)</button>
          <button type="button" aria-pressed={lens === 'abac'} onClick={() => setLens('abac')} data-testid="lens-abac">Rol y atributos (ABAC)</button>
        </div>
        <span className="dg-fict" title="Las políticas son ficticias">Políticas ficticias · datos sintéticos</span>
        {model.sharedRoles.length > 0 && <span className="muted" data-testid="perm-shared">Mismo rol, distintos sujetos: {model.sharedRoles.map((s) => `${s.role} (${s.subjects.join(' y ')})`).join('; ')}.</span>}
      </div>
      <div className="dg-table-wrap" role="region" aria-label="Matriz de permisos" tabIndex={-1}>
        <table className="dg-perm" data-testid="perm-matrix" data-lens={lens} role="grid" aria-label="Matriz de permisos">
          <caption className="sr-only">Matriz de permisos: una fila por sujeto y una columna por recurso y finalidad. Use las flechas para recorrer las celdas e Intro para ver el detalle.</caption>
          <thead>
            <tr role="row">
              <th scope="col" role="columnheader">Sujeto</th>
              {model.columns.map((c) => <th scope="col" role="columnheader" key={c.key}><code>{c.resource}</code><span className="dg-perm-purpose">{c.purpose}</span></th>)}
            </tr>
          </thead>
          <tbody ref={nav.ref} onKeyDown={nav.onKeyDown}>
            {model.subjects.map((s, r) => (
              <tr key={s.id} data-subject={s.id} role="row">
                <th scope="row" role="rowheader">
                  <b>{s.id}</b> <span className="muted">{list(s.roles)}</span>
                  <span className="dg-perm-attrs">{s.attributes.map((a) => <span key={a.key} className={a.value === null ? 'missing' : undefined}>{a.label}: {a.value ?? 'sin registrar'}</span>)}</span>
                </th>
                {model.columns.map((c, col) => {
                  const cell = cellOf(model, s.id, c.key);
                  const sel = pick?.subject === s.id && pick.column === c.key;
                  return (
                    <td key={c.key} role="gridcell">
                      <button type="button" {...nav.cell(r, col)} className={`dg-perm-cell${cell ? '' : ' empty'}${cell?.entries.some((e) => e.requestId === requestId) ? ' is-current' : ''}`} aria-pressed={sel} aria-disabled={cell ? undefined : true}
                        data-testid={`perm-${s.id}-${col}`} onClick={() => { if (cell) setPick(sel ? null : { subject: s.id, column: c.key }); }}>
                        <span className="sr-only">{s.id}, {c.resource} con finalidad {c.purpose}: </span>
                        {cell ? cell.entries.map((e) => <EntryLine key={e.requestId} entry={e} lens={lens} hidden={hidden} current={e.requestId === requestId} />) : <span className="muted"><span aria-hidden="true">—</span> sin solicitud</span>}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Detail cell={pick ? cellOf(model, pick.subject, pick.column) : undefined} model={model} hidden={hidden} requestId={requestId} />
    </div>
  );
}

function Policy({ run, requestVersion, statuses }: { run: RunResult; requestVersion: string; statuses: Readonly<Record<string, string>> }) {
  const [version, setVersion] = useState<string>(requestVersion);
  const reading: PolicyReading = useMemo(() => policyReading(run, version), [run, version]);
  const [onlyTargeted, setOnlyTargeted] = useState(false);
  const showStatus = version === requestVersion;
  return (
    <div className="dg-pol" data-testid="perm-policy">
      <div className="dg-perm-bar">
        <div className="dg-perm-lens" role="group" aria-label="Versión de la política">
          {reading.versions.map((v) => <button key={v} type="button" aria-pressed={v === version} onClick={() => setVersion(v)} data-testid={`policy-${v}`}>Política {v}</button>)}
        </div>
        <span className="muted" data-testid="policy-meta">rige desde t = {reading.validFrom} · hash <code>{reading.hash}</code></span>
        <span className="dg-fict" title="Las políticas son ficticias">Política ficticia</span>
        <label className="dg-pol-only"><input type="checkbox" checked={onlyTargeted} disabled={!showStatus} onChange={(e) => setOnlyTargeted(e.target.checked)} data-testid="policy-targeted" /> Solo las que apuntan a la solicitud</label>
      </div>
      <p className="dg-pol-rule" data-testid="policy-precedence">
        <b>Precedencia.</b> Se permite solo si no aplica ninguna prohibición estructural ni denegación y aplica algún permiso o una excepción; en cualquier otro caso se deniega, y sin permiso aplicable la denegación es por defecto. La denegación prevalece sobre el permiso. Una condición indeterminada no concede.
      </p>
      {reading.levels.map((l) => {
        const rules = l.rules.filter((r) => !onlyTargeted || (showStatus && statuses[r.id] !== undefined && statuses[r.id] !== 'no-aplica'));
        return (
          <section key={l.level} className="dg-pol-level" data-level={l.level} aria-label={l.label}>
            <h4>{l.label}</h4>
            {rules.length === 0 ? <p className="muted">Ninguna regla de este nivel apunta a la solicitud.</p> : (
              <div className="dg-table-wrap" role="region" aria-label={l.label} tabIndex={0}>
                <table className="dg-table dg-pol-table">
                  <thead><tr><th scope="col">Regla</th><th scope="col">Qué dice</th><th scope="col">Condición</th><th scope="col">Obligaciones</th>{showStatus && <th scope="col">Frente a la solicitud</th>}</tr></thead>
                  <tbody>
                    {rules.map((r) => {
                      const st = statuses[r.id];
                      return (
                        <tr key={r.id} data-rule={r.id} data-changed={r.changed ? 'true' : 'false'}>
                          <th scope="row"><code>{r.id}</code>{r.changed ? <span className="dg-pol-changed"><b aria-hidden="true">Δ</b> cambia entre versiones</span> : null}</th>
                          <td>{r.description}</td>
                          <td>{r.condition ?? <span className="muted">—</span>}</td>
                          <td>{r.obligations.length > 0 ? r.obligations.join('; ') : <span className="muted">—</span>}</td>
                          {showStatus && <td>{st ? <span className={`dg-chip s-${st}`} data-status={st}><b aria-hidden="true">{STATUS_GLYPH[st as keyof typeof STATUS_GLYPH]}</b> {STATUS_LABEL[st as keyof typeof STATUS_LABEL]}</span> : null}</td>}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
      <p className="dg-pol-default"><b>4 · Denegación por defecto.</b> Si ninguna regla anterior concede la solicitud, se deniega.</p>
      <section className="dg-pol-changes" aria-labelledby="pol-changes-h" data-testid="policy-changes">
        <h4 id="pol-changes-h">Qué cambia entre {reading.versions[0]} y {reading.versions[reading.versions.length - 1]}</h4>
        <ul>
          {reading.changes.map((c) => <li key={`${c.rule}-${c.field}`}><code>{c.rule}</code> · {c.field}: {c.from} → <b>{c.to}</b></li>)}
        </ul>
      </section>
    </div>
  );
}

/** Cuerpo de la vista, sin el almacén: lo usan la vista y las pruebas. */
export function PermissionsBody({ run, requestId, hidden, reducedMotion, initialTab = 'matriz' }: { run: RunResult; requestId: string; hidden: ReadonlySet<string>; reducedMotion: boolean; initialTab?: PermTab }) {
  const [tab, setTab] = useState<PermTab>(initialTab);
  const [lens, setLens] = useState<Lens>('rbac');
  const engine = useMemo(() => engineModel(run, requestId), [run, requestId]);
  const model = useMemo(() => permissionsModel(run), [run]);
  const statuses = useMemo(() => Object.fromEntries(engine.policies.map((p) => [p.id, p.status])), [engine]);
  return (
    <div className="dg-perm-view" data-testid="permissions-view" data-reduced={reducedMotion ? 'true' : 'false'} data-tab={tab}>
      <Tabs items={TABS} value={tab} onChange={setTab} label="Secciones de la matriz de permisos" panelId="dg-perm-panel" className="tabs dg-perm-tabs" />
      <div id="dg-perm-panel" role="tabpanel">
        {tab === 'matriz'
          ? <Matrix model={model} hidden={hidden} lens={lens} setLens={setLens} requestId={requestId} />
          : <Policy key={requestId} run={run} requestVersion={engine.request.policyVersion} statuses={statuses} />}
      </div>
    </div>
  );
}

/** Vista `permissions`: matriz de permisos y lectura de la política, proyectadas de la ejecución congelada del capítulo. */
export function PermissionsView({ view, hidden, reducedMotion }: StageViewProps) {
  const run = runFor(view.variant.scenario);
  return <PermissionsBody key={view.chapter.id} run={run} requestId={view.variant.request} hidden={hidden} reducedMotion={reducedMotion} initialTab={view.chapter.id === 5 ? 'politica' : 'matriz'} />;
}

