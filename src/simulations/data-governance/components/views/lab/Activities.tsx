import { useId, type ReactNode } from 'react';
import { OUTCOME_LABEL } from '../../../content/format';
import { useLab, type ActivityId } from '../../../state/labStore';
import {
  ATTACK_PAIRS, AUDIT_CHOICES, AUDIT_FILES, DENY_RULES, EXCEPTION_COLUMNS, IMPACT_KIND_LABEL, QUEUE_APPROVERS, QUEUE_DRAFTS,
  runAttack, runAuditFile, runCommittee, runException, runQueue, sanitizeException, scoreAudit, scoreCommittee, scoreQueue,
  type ImpactKind, type Verdict,
} from '../../../state/labActivities';
import { reasonLabel } from '../../../state/models/lab';
import { Masked } from '../../bits';

const ACTIVITIES: readonly { readonly id: ActivityId; readonly title: string; readonly role: string; readonly key: string }[] = [
  { id: 'cola', title: 'Cola de autorizaciones', role: 'Owner', key: 'lab:activity-queue' },
  { id: 'excepcion', title: 'Redactar una excepción', role: 'Steward', key: 'lab:activity-exception' },
  { id: 'atacante', title: 'Atacante por diferencia', role: 'Atacante', key: 'lab:activity-attacker' },
  { id: 'comite', title: 'Comité de cambio', role: 'Comité', key: 'lab:activity-committee' },
  { id: 'auditor', title: 'Auditor que concilia', role: 'Auditor', key: 'lab:activity-auditor' },
];

const V = ({ v }: { v: Verdict | null }) => (v ? <>{OUTCOME_LABEL[v.outcome]} · {reasonLabel(v.principal)}</> : <>sin oráculo</>);
const Agree = ({ ok }: { ok: boolean }) => <span className={`lab-mark ${ok ? 'is-ok' : 'is-bad'}`}><b aria-hidden="true">{ok ? '✓' : '!'}</b> {ok ? 'motor y oráculo coinciden' : 'motor y oráculo difieren'}</span>;

function Panel({ id, title, hidden, children, result }: { id: ActivityId; title: string; hidden: ReadonlySet<string>; children: ReactNode; result: (shown: boolean) => ReactNode }) {
  const key = ACTIVITIES.find((a) => a.id === id)!.key;
  return (
    <section className="lab-activity" data-testid={`lab-act-${id}`} aria-label={title}>
      <h3>{title}</h3>
      {children}
      <div className="lab-act-result" role="status">{hidden.has(key) ? <Masked what="Resultado de la actividad" /> : result(true)}</div>
    </section>
  );
}

function Queue({ hidden }: { hidden: ReadonlySet<string> }) {
  const s = useLab();
  const result = runQueue(s.queueApprover);
  const score = scoreQueue(result, s.queueChoices);
  return (
    <Panel id="cola" title="Cola de autorizaciones" hidden={hidden} result={() => (
      s.queueRan ? (
        <>
          <p data-testid="queue-score">Aciertos: {score.correct} de {score.answered} respondidos ({score.total} borradores).</p>
          <ul className="lab-list">{result.rows.map((r) => <li key={r.id}>{r.id}: motor «<V v={r.engine} />» · <Agree ok={r.agree} /></li>)}</ul>
        </>
      ) : <p className="muted">Decida cada borrador y pulse «Comprobar».</p>
    )}>
      <p className="muted">Usted firma la cola. Apruebe o rechace cada borrador; el motor decide si habría aceptado la firma con el aprobador elegido.</p>
      <label className="lab-field">Aprobador
        <select value={s.queueApprover} onChange={(e) => s.patch({ queueApprover: e.target.value, queueRan: false })} data-testid="queue-approver">{QUEUE_APPROVERS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select>
      </label>
      <ul className="lab-list">
        {QUEUE_DRAFTS.map((d) => (
          <li key={d.id}>
            <span><b>{d.id}</b> ({d.kind === 'grant' ? 'acceso' : 'excepción'}) {result.rows.find((r) => r.id === d.id)?.description}</span>
            <span className="lab-choice" role="group" aria-label={`Decisión sobre ${d.id}`}>
              {(['approve', 'deny'] as const).map((c) => (
                <label key={c} className="lab-opt"><input type="radio" name={`q-${d.id}`} checked={s.queueChoices[d.id] === c} onChange={() => s.patch({ queueChoices: { ...s.queueChoices, [d.id]: c }, queueRan: false })} data-testid={`queue-${d.id}-${c}`} /> {c === 'approve' ? 'Aprobar' : 'Rechazar'}</label>
              ))}
            </span>
          </li>
        ))}
      </ul>
      <button type="button" className="btn" onClick={() => s.patch({ queueRan: true })} data-testid="queue-run">Comprobar</button>
    </Panel>
  );
}

function ExceptionAct({ hidden }: { hidden: ReadonlySet<string> }) {
  const s = useLab();
  const input = sanitizeException(s.exception);
  const result = s.exceptionRan ? runException(input) : null;
  const set = (p: Partial<typeof s.exception>) => s.patch({ exception: { ...s.exception, ...p }, exceptionRan: false });
  const toggle = (list: readonly string[], x: string): string[] => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
  return (
    <Panel id="excepcion" title="Redactar una excepción" hidden={hidden} result={() => (result ? (
      <>
        <p data-testid="exception-state">{result.rejectedAsStructural ? 'La excepción se rechazó: pretende anular una prohibición estructural.' : result.accepted ? (result.bounded ? 'Excepción aceptada y acotada: deja leer lo declarado y no más, y vence.' : 'Excepción aceptada, pero no queda acotada.') : 'La excepción se rechazó.'}</p>
        <p><Agree ok={result.approval.agree} /> · Aprobación: <V v={result.approval.engine} /></p>
        <ul className="lab-list">{result.probes.map((p) => <li key={p.label}>{p.label} (t = {p.tick}): <V v={p.engine} /> · <Agree ok={p.agree} /></li>)}</ul>
      </>
    ) : <p className="muted">Defina el alcance y pulse «Probar».</p>)}>
      <p className="muted">Redacte una excepción para el análisis comercial: su alcance (sujeto y columnas), su vigencia y las reglas de denegación que pretende anular. Una prohibición estructural no se puede anular.</p>
      <div className="lab-row">
        <label className="lab-field">Sujeto
          <select value={input.subject} onChange={(e) => set({ subject: e.target.value })} data-testid="exception-subject">
            {[['U-ANA', 'Analista (U-ANA)'], ['U-SCI', 'Científico (U-SCI)'], ['U-MKT', 'Marketing (U-MKT)']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="lab-field">Desde (t)<input type="number" min={1} max={60} value={s.exception.from} onChange={(e) => set({ from: e.target.valueAsNumber })} data-testid="exception-from" /></label>
        <label className="lab-field">Hasta (t, exclusivo)<input type="number" min={2} max={61} value={s.exception.to} onChange={(e) => set({ to: e.target.valueAsNumber })} data-testid="exception-to" /></label>
      </div>
      <fieldset><legend>Columnas del alcance</legend>
        <div className="lab-kinds">{EXCEPTION_COLUMNS.map((c) => <label key={c} className="lab-opt"><input type="checkbox" checked={input.columns.includes(c)} onChange={() => set({ columns: toggle(input.columns, c) })} data-testid={`exception-col-${c}`} /> {c}</label>)}</div>
      </fieldset>
      <fieldset><legend>Reglas de denegación que anula (overrides)</legend>
        <div className="lab-kinds">{DENY_RULES.map((r) => <label key={r.id} className="lab-opt"><input type="checkbox" checked={input.overrides.includes(r.id)} onChange={() => set({ overrides: toggle(input.overrides, r.id) })} data-testid={`exception-ov-${r.id}`} /> {r.id}{r.structural ? ' (estructural)' : ''}</label>)}</div>
      </fieldset>
      <button type="button" className="btn" onClick={() => s.patch({ exceptionRan: true })} data-testid="exception-run">Probar</button>
    </Panel>
  );
}

function Attacker({ hidden }: { hidden: ReadonlySet<string> }) {
  const s = useLab();
  const r = runAttack(s.attackPair);
  const side = (x: typeof r.v1) => (
    <li key={x.version} data-testid={`attack-${x.version}`} data-reconstructed={x.reconstructed ? 'true' : 'false'}>
      <b>Política {x.version}</b> (t = {x.tick}): {x.blockedBy !== null
        ? <>bloqueado: {reasonLabel(x.blockedBy)}. No se entregó la diferencia.</>
        : <>consulta A: {x.aHolders} titulares, total {x.aTotal}; consulta B: {x.bHolders} titulares, total {x.bTotal}. Diferencia {x.difference}: {x.reconstructed ? <b>un solo titular reconstruido</b> : `${x.isolatedHolders} titulares, sin aislar a uno`}.</>}
      {' '}<Agree ok={x.agree} />
    </li>
  );
  return (
    <Panel id="atacante" title="Atacante por diferencia" hidden={hidden} result={() => (s.attackRan ? <ul className="lab-list">{side(r.v1)}{side(r.v2)}</ul> : <p className="muted">Elija un par de consultas y pulse «Atacar».</p>)}>
      <p className="muted">Dos consultas casi iguales cuya diferencia aísla a un titular. Se lanzan con la política v1 y con la v2.</p>
      <label className="lab-field">Par de consultas
        <select value={s.attackPair} onChange={(e) => s.patch({ attackPair: e.target.value, attackRan: false })} data-testid="attack-pair">{ATTACK_PAIRS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}</select>
      </label>
      <button type="button" className="btn" onClick={() => s.patch({ attackRan: true })} data-testid="attack-run">Atacar</button>
    </Panel>
  );
}

const IMPACT_OPTIONS = Object.entries(IMPACT_KIND_LABEL) as [ImpactKind, string][];

function Committee({ hidden }: { hidden: ReadonlySet<string> }) {
  const s = useLab();
  const r = runCommittee();
  const score = scoreCommittee(r, s.committeeGuesses);
  return (
    <Panel id="comite" title="Comité de cambio" hidden={hidden} result={() => (s.committeeRan ? (
      <>
        <p data-testid="committee-score">Aciertos: {score.correct} de {score.answered} respondidos ({score.total} consumidores).</p>
        <ul className="lab-list">{r.rows.map((x) => <li key={x.consumer}>{x.label}: {IMPACT_KIND_LABEL[x.kind]} ({OUTCOME_LABEL[x.before]} a {OUTCOME_LABEL[x.after]}). <Agree ok={x.agree} /></li>)}</ul>
        <p>Excepciones que revisar: {r.exceptionsToReview.length === 0 ? 'ninguna' : r.exceptionsToReview.join(', ')}. Reglas que cambian: {r.changedRules.join(', ') || 'ninguna'}. Las decisiones pasadas {r.pastDecisionsUnchanged ? 'no cambian' : 'cambian'}.</p>
      </>
    ) : <p className="muted">Indique el efecto esperado en cada consumidor y pulse «Comprobar».</p>)}>
      <p className="muted">El cambio de {r.from} a {r.to} entra en vigor en t = {r.at}. Prediga el efecto sobre cada consumidor.</p>
      <ul className="lab-list">
        {r.rows.map((x) => (
          <li key={x.consumer}>
            <label className="lab-field">{x.label}
              <select value={s.committeeGuesses[x.consumer] ?? ''} onChange={(e) => s.patch({ committeeGuesses: { ...s.committeeGuesses, [x.consumer]: (e.target.value || undefined) as ImpactKind | undefined }, committeeRan: false })} data-testid={`committee-${x.consumer}`}>
                <option value="">Elija el efecto</option>
                {IMPACT_OPTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
          </li>
        ))}
      </ul>
      <button type="button" className="btn" onClick={() => s.patch({ committeeRan: true })} data-testid="committee-run">Comprobar</button>
    </Panel>
  );
}

function Auditor({ hidden }: { hidden: ReadonlySet<string> }) {
  const s = useLab();
  const idc = useId();
  const file = runAuditFile(s.auditFile);
  const choice = s.auditChoices[s.auditFile];
  const checked = s.auditChecked[s.auditFile] === true;
  return (
    <Panel id="auditor" title="Auditor que concilia" hidden={hidden} result={() => (checked && choice !== undefined ? (
      <p data-testid="audit-verdict" data-correct={scoreAudit(s.auditFile, choice) ? 'true' : 'false'}>
        {scoreAudit(s.auditFile, choice) ? 'Correcto.' : 'No coincide.'} {file.hidden === null ? 'La ejecución estaba sana.' : `El incidente era: ${AUDIT_CHOICES.find((c) => c.id === file.hidden)?.label}.`}
      </p>
    ) : <p className="muted">Concilie el expediente, elija qué ocurrió y pulse «Comprobar».</p>)}>
      <p className="muted">Cada expediente puede ocultar un incidente o estar sano. Compare los accesos con las decisiones y los hallazgos de la conciliación.</p>
      <label className="lab-field">Expediente
        <select value={s.auditFile} onChange={(e) => s.patch({ auditFile: e.target.value })} data-testid="audit-file">{AUDIT_FILES.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select>
      </label>
      <dl className="lab-facts" data-testid="audit-facts">
        <div><dt>Accesos registrados</dt><dd>{file.accesses}</dd></div>
        <div><dt>Entregas</dt><dd>{file.delivered}</dd></div>
        <div><dt>Decisiones auditadas</dt><dd>{file.decisions}</dd></div>
        <div><dt>Hallazgos de conciliación</dt><dd>{file.findings.length}</dd></div>
        <div><dt>Huecos de secuencia</dt><dd>{file.pepSeqGaps}</dd></div>
      </dl>
      {file.findings.length > 0 && <ul className="lab-list">{file.findings.map((f, i) => <li key={i}>{f.requestId} · t = {f.t} · {f.pep}: {f.kind}</li>)}</ul>}
      <fieldset aria-describedby={idc}><legend>¿Qué ocurrió?</legend>
        {AUDIT_CHOICES.map((c) => <label key={c.id} className="lab-opt"><input type="radio" name="audit-choice" checked={choice === c.id} onChange={() => s.patch({ auditChoices: { ...s.auditChoices, [s.auditFile]: c.id }, auditChecked: Object.fromEntries(Object.entries(s.auditChecked).filter(([k]) => k !== s.auditFile)) as Record<string, true> })} data-testid={`audit-choice-${c.id}`} /> {c.label}</label>)}
      </fieldset>
      <button type="button" className="btn" disabled={choice === undefined} onClick={() => s.patch({ auditChecked: { ...s.auditChecked, [s.auditFile]: true } })} data-testid="audit-run">Comprobar</button>
      <span id={idc} className="muted"> El expediente se corrige contra los incidentes que el detector confirma.</span>
    </Panel>
  );
}

export function Activities({ hidden }: { hidden: ReadonlySet<string> }) {
  const activity = useLab((s) => s.activity);
  const setActivity = useLab((s) => s.setActivity);
  return (
    <div className="lab-activities" data-testid="lab-activities">
      <div className="lab-acts-tabs" role="group" aria-label="Actividades por rol">
        {ACTIVITIES.map((a) => <button key={a.id} type="button" className={`btn toggle${activity === a.id ? ' on' : ''}`} aria-pressed={activity === a.id} onClick={() => setActivity(a.id)} data-testid={`lab-tab-${a.id}`}>{a.role}: {a.title}</button>)}
      </div>
      {activity === 'cola' && <Queue hidden={hidden} />}
      {activity === 'excepcion' && <ExceptionAct hidden={hidden} />}
      {activity === 'atacante' && <Attacker hidden={hidden} />}
      {activity === 'comite' && <Committee hidden={hidden} />}
      {activity === 'auditor' && <Auditor hidden={hidden} />}
    </div>
  );
}
