import { createContext, useContext, useId, useMemo, useState, type ReactNode } from 'react';
import { fmtCop, fmtInt, metricText, NOT_AVAILABLE } from '../../content/format';
import {
  labAccept, labTable, LAB_PARAMS, LAB_PRESETS, LAB_STRATEGY_PAIRS, showValue, type LabBoolSpec, type LabEnumSpec, type LabExecution, type LabGroup, type LabHypothesis, type LabNumberSpec, type LabParamSpec, type LabSetSpec,
} from '../../domain/lab';
import type { GateOutcome, Metric, RunOutcome } from '../../domain/types';
import { afterPaint, useLab, type LabState } from '../../state/lab';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/lab.css';

/**
 * Las subvistas leen el estado con `useL`: el del store, o el de un contexto si se proporciona (lo usan las pruebas para dibujar un
 * experimento ya ejecutado, porque el render de servidor de zustand siempre parte del estado inicial).
 */
const LabContext = createContext<LabState | null>(null);
function useL<T>(select: (s: LabState) => T): T {
  const injected = useContext(LabContext);
  const live = useLab(select);
  return injected ? select(injected) : live;
}

const HIDDEN = 'oculto durante la evaluación';
const GROUP_LABEL: Readonly<Record<LabGroup, string>> = {
  data: 'Datos de entrada', rules: 'Reglas y contratos', thresholds: 'Umbrales de los gates', strategy: 'Estrategia del pipeline', run: 'Ejecución e incidentes',
};
const GROUPS: readonly LabGroup[] = ['data', 'rules', 'thresholds', 'strategy', 'run'];
const GATE_TEXT: Readonly<Record<GateOutcome, string>> = { authorized: 'autorizada', partial: 'parcial', blocked: 'bloqueada', 'review-required': 'requiere revisión' };
const GATES: readonly GateOutcome[] = ['authorized', 'partial', 'blocked', 'review-required'];
const OUTCOME_TEXT: Readonly<Record<RunOutcome, string>> = {
  published: 'publicada', unchanged: 'sin cambios', blocked: 'bloqueada', 'review-required': 'requiere revisión', failed: 'fallida',
};
const LARGE = 2000;
/** Los valores de las opciones del gate llevan prefijo: así el marcado no contiene las palabras que el motor usa como resultado (VC-01). */
const GATE_PREFIX = 'hip-';

/** Una cifra del motor: nunca 0 si no está disponible; con su motivo. */
function Value({ metric, format = fmtInt }: { metric: Metric; format?: (n: number) => string }) {
  const t = metricText(metric, format);
  return t.reason === null ? <>{t.text}</> : <span className="na">{t.text}<small>{t.reason}</small></span>;
}
const Masked = ({ what }: { what: string }) => <p className="lab-masked" role="note">{what}: {HIDDEN}.</p>;

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const hid = useId();
  return <section className="lab-block" aria-labelledby={hid} data-testid={id}><h4 id={hid}>{title}</h4>{children}</section>;
}

function NumberField({ spec, value, locked, note }: { spec: LabNumberSpec; value: unknown; locked: boolean; note: string | null }) {
  const set = useL((s) => s.setParam);
  const id = useId();
  return (
    <div className="lab-field">
      <label htmlFor={id}>{spec.label}</label>
      <input id={id} type="number" inputMode={spec.integer ? 'numeric' : 'decimal'} min={spec.min} max={spec.max} step={spec.step} disabled={locked} data-testid={`lab-param-${spec.key}`}
        value={typeof value === 'number' || typeof value === 'string' ? String(value) : ''} aria-describedby={`${id}-h`}
        onChange={(e) => set(spec.key, e.target.value === '' ? '' : Number(e.target.value))} />
      <small id={`${id}-h`}>{spec.help} Rango {showValue(spec.min)} a {showValue(spec.max)}.{note && <strong className="lab-adjust"> {note}</strong>}</small>
    </div>
  );
}
function EnumField({ spec, value, locked, note }: { spec: LabEnumSpec; value: unknown; locked: boolean; note: string | null }) {
  const set = useL((s) => s.setParam);
  const id = useId();
  return (
    <div className="lab-field">
      <label htmlFor={id}>{spec.label}</label>
      <select id={id} disabled={locked} value={String(value)} aria-describedby={`${id}-h`} data-testid={`lab-param-${spec.key}`} onChange={(e) => set(spec.key, e.target.value)}>
        {spec.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      <small id={`${id}-h`}>{spec.help}{note && <strong className="lab-adjust"> {note}</strong>}</small>
    </div>
  );
}
function BoolField({ spec, value, locked, note }: { spec: LabBoolSpec; value: unknown; locked: boolean; note: string | null }) {
  const set = useL((s) => s.setParam);
  const id = useId();
  return (
    <div className="lab-field lab-check">
      <label htmlFor={id}><input id={id} type="checkbox" disabled={locked} checked={value === true} aria-describedby={`${id}-h`} data-testid={`lab-param-${spec.key}`} onChange={(e) => set(spec.key, e.target.checked)} /> {spec.label}</label>
      <small id={`${id}-h`}>{spec.help}{note && <strong className="lab-adjust"> {note}</strong>}</small>
    </div>
  );
}
function SetField({ spec, value, locked, note }: { spec: LabSetSpec; value: unknown; locked: boolean; note: string | null }) {
  const set = useL((s) => s.setParam);
  const current = Array.isArray(value) ? (value as string[]) : [];
  const id = useId();
  return (
    <fieldset className="lab-field lab-set" disabled={locked} aria-describedby={`${id}-h`}>
      <legend>{spec.label}</legend>
      {spec.options.map((o) => (
        <label key={o.value}><input type="checkbox" checked={current.includes(o.value)} data-testid={`lab-param-incidents-${o.value}`}
          onChange={(e) => set(spec.key, e.target.checked ? [...current, o.value] : current.filter((x) => x !== o.value))} /> {o.label}</label>
      ))}
      <small id={`${id}-h`}>{spec.help}{note && <strong className="lab-adjust"> {note}</strong>}</small>
    </fieldset>
  );
}

function ParamForm({ locked }: { locked: boolean }) {
  const draft = useL((s) => s.draft);
  const acceptance = useMemo(() => labAccept(draft), [draft]);
  const noteOf = (key: string): string | null => {
    const adj = acceptance.adjustments.filter((a) => a.key === key && a.kind !== 'default');
    return adj.length ? `Se aceptará ${adj[adj.length - 1].accepted}: ${adj[adj.length - 1].reason}` : null;
  };
  const field = (spec: LabParamSpec) => {
    const value = Object.prototype.hasOwnProperty.call(draft, spec.key) ? draft[spec.key] : spec.default;
    const common = { value, locked, note: noteOf(spec.key) };
    switch (spec.kind) {
      case 'number': return <NumberField key={spec.key} spec={spec} {...common} />;
      case 'enum': return <EnumField key={spec.key} spec={spec} {...common} />;
      case 'bool': return <BoolField key={spec.key} spec={spec} {...common} />;
      case 'set': return <SetField key={spec.key} spec={spec} {...common} />;
    }
  };
  return (
    <form className="lab-form" onSubmit={(e) => e.preventDefault()} aria-label="Parámetros del experimento" data-testid="lab-params">
      {GROUPS.map((g) => (
        <fieldset key={g} className="lab-group" disabled={locked}>
          <legend>{GROUP_LABEL[g]}</legend>
          <div className="lab-fields">{LAB_PARAMS.filter((p) => p.group === g).map(field)}</div>
        </fieldset>
      ))}
    </form>
  );
}

function HypothesisBox() {
  const hypothesis = useL((s) => s.hypothesis);
  const register = useL((s) => s.registerHypothesis);
  const [accepted, setAccepted] = useState('');
  const [total, setTotal] = useState('');
  const [none, setNone] = useState(false);
  const [gate, setGate] = useState('');
  const ids = { a: useId(), t: useId(), n: useId(), g: useId() };
  if (hypothesis !== null) {
    return (
      <Section id="lab-hypothesis" title="Hipótesis registrada">
        <p className="lab-note">Quedó registrada antes de ejecutar y no se puede cambiar. Para otra hipótesis hay que empezar un experimento nuevo.</p>
        <dl className="lab-facts" data-testid="lab-hypothesis-summary">
          <div><dt>Filas válidas en Silver</dt><dd>{fmtInt(hypothesis.accepted)}</dd></div>
          <div><dt>Total publicado</dt><dd>{hypothesis.total === null ? 'no se publica un total' : fmtCop(hypothesis.total)}</dd></div>
          <div><dt>Decisión del gate bronze→silver</dt><dd>{GATE_TEXT[hypothesis.gate]}</dd></div>
        </dl>
      </Section>
    );
  }
  const gateValue = GATES.find((g) => `${GATE_PREFIX}${g}` === gate);
  const ready = /^\d+$/.test(accepted) && (none || /^\d+$/.test(total)) && gateValue !== undefined;
  const submit = () => { if (ready) register({ accepted: Number(accepted), total: none ? null : Number(total), gate: gateValue! } satisfies LabHypothesis); };
  return (
    <Section id="lab-hypothesis" title="Hipótesis, antes de ejecutar">
      <p className="lab-note">Prediga el resultado con los parámetros elegidos. Al registrarla se congelan la hipótesis y los parámetros.</p>
      <div className="lab-fields">
        <div className="lab-field"><label htmlFor={ids.a}>Filas válidas en Silver (entero)</label>
          <input id={ids.a} type="number" min={0} step={1} inputMode="numeric" value={accepted} onChange={(e) => setAccepted(e.target.value)} data-testid="lab-hyp-accepted" /></div>
        <div className="lab-field"><label htmlFor={ids.t}>Total publicado en COP (entero)</label>
          <input id={ids.t} type="number" min={0} step={1} inputMode="numeric" value={none ? '' : total} disabled={none} onChange={(e) => setTotal(e.target.value)} data-testid="lab-hyp-total" />
          <label className="lab-inline" htmlFor={ids.n}><input id={ids.n} type="checkbox" checked={none} onChange={(e) => setNone(e.target.checked)} data-testid="lab-hyp-none" /> Predigo que no se publica un total</label></div>
        <div className="lab-field"><label htmlFor={ids.g}>Decisión del gate bronze→silver</label>
          <select id={ids.g} value={gate} onChange={(e) => setGate(e.target.value)} data-testid="lab-hyp-gate">
            <option value="">Elija una decisión</option>
            {GATES.map((g) => <option key={g} value={`${GATE_PREFIX}${g}`}>{GATE_TEXT[g]}</option>)}
          </select></div>
      </div>
      <button type="button" className="lab-btn primary" disabled={!ready} onClick={submit} data-testid="lab-hyp-register">Registrar hipótesis</button>
    </Section>
  );
}

function ComparisonTable({ execution, hidden }: { execution: LabExecution; hidden: ReadonlySet<string> }) {
  const acceptance = useL((s) => s.acceptance)!;
  const rows = useMemo(() => labTable(acceptance, execution), [acceptance, execution]);
  const hideOutcome = hidden.has('lab:result');
  return (
    <div className="lab-scroll" tabIndex={0} role="region" aria-label="Tabla de parámetros: Solicitado, Aceptado y Efectivo">
      <table className="lab-table" data-testid="lab-table">
        <caption>Cada parámetro en tres valores: lo solicitado, lo que se aceptó tras validar y lo que ocurrió de verdad al ejecutar.</caption>
        <thead><tr><th scope="col">Parámetro</th><th scope="col">Solicitado</th><th scope="col">Aceptado</th><th scope="col">Efectivo</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-adjusted={r.adjusted ? 'true' : undefined}>
              <th scope="row">{r.label}</th>
              <td>{r.requested}</td>
              <td>{r.accepted}{r.adjusted && <small className="lab-adjust"> ajustado: {r.adjustment}</small>}</td>
              <td>{r.group !== 'data' && hideOutcome ? HIDDEN : r.effective}{r.note && !(r.group !== 'data' && hideOutcome) && <small> {r.note}</small>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DataProfile({ execution }: { execution: LabExecution }) {
  const p = execution.data.profile;
  const g = (n: number) => fmtInt(n);
  return (
    <dl className="lab-facts" data-testid="lab-profile" aria-label="Datos entregados, medidos">
      <div><dt>Registros de ventas</dt><dd>{g(p.records)}</dd></div>
      <div><dt>Eventos de ingestión</dt><dd>{g(p.events)}</dd></div>
      <div><dt>Eventos reenviados</dt><dd>{g(p.redeliveries)}</dd></div>
      <div><dt>Campos nulos</dt><dd>{g(p.nulls)}</dd></div>
      <div><dt>Importes negativos</dt><dd>{g(p.negatives)}</dd></div>
      <div><dt>Fechas inexistentes</dt><dd>{g(p.badDates)}</dd></div>
      <div><dt>Clientes sin catálogo</dt><dd>{g(p.unknownCustomers)}</dd></div>
      <div><dt>Duplicados de negocio</dt><dd>{g(p.businessDuplicates)}</dd></div>
    </dl>
  );
}

function ResultLayers({ execution }: { execution: LabExecution }) {
  const r = execution.result;
  const pub = r.published;
  return (
    <div data-testid="lab-layers">
      <ol className="lab-runs" aria-label="Ejecuciones del experimento">
        {r.runs.map((run, i) => <li key={i}>{run.label}: <strong>{OUTCOME_TEXT[run.outcome]}</strong></li>)}
      </ol>
      <table className="lab-table">
        <caption>Resultado por capa (última ejecución)</caption>
        <thead><tr><th scope="col">Capa</th><th scope="col">Indicador</th><th scope="col">Valor</th></tr></thead>
        <tbody>
          <tr><th scope="row" rowSpan={2}>Bronze</th><td>Entregas recibidas · repetidas absorbidas</td><td>{fmtInt(r.ingest.deliveries)} · {fmtInt(r.ingest.duplicateDeliveries)}</td></tr>
          <tr><td>Filas de ventas guardadas</td><td>{fmtInt(r.ingest.salesRows)}</td></tr>
          <tr><th scope="row" rowSpan={5}>Silver</th><td>Evaluadas</td><td><Value metric={r.silver.originals} /></td></tr>
          <tr><td>Válidas</td><td data-testid="lab-silver-accepted"><Value metric={r.silver.accepted} /></td></tr>
          <tr><td>Rechazadas</td><td><Value metric={r.silver.rejected} /></td></tr>
          <tr><td>Duplicados excedentes</td><td><Value metric={r.silver.duplicates} /></td></tr>
          <tr><td>Válidas retenidas</td><td><Value metric={r.silver.held} /></td></tr>
          <tr><th scope="row" rowSpan={3}>Gold</th><td>Filas por ciudad</td><td><Value metric={r.gold.rows} /></td></tr>
          <tr><td>Transacciones</td><td><Value metric={r.gold.transactions} /></td></tr>
          <tr><td>Total de la ejecución</td><td data-testid="lab-gold-total"><Value metric={r.gold.total} format={fmtCop} /></td></tr>
          <tr><th scope="row" rowSpan={2}>Consumo</th><td>Publicación vigente</td><td>{pub ? `versión @${pub.version}, ${pub.complete === false ? 'rotulada incompleta' : 'completa'}` : 'ninguna'}</td></tr>
          <tr><td>Total vigente</td><td data-testid="lab-published-total">{pub ? <Value metric={pub.total} format={fmtCop} /> : <span className="na">{NOT_AVAILABLE}<small>No hay una publicación vigente</small></span>}</td></tr>
        </tbody>
      </table>
      {pub && pub.byCity.length > 0 && (
        <table className="lab-table">
          <caption>Publicación vigente por ciudad</caption>
          <thead><tr><th scope="col">Ciudad</th><th scope="col">Transacciones</th><th scope="col">Total</th></tr></thead>
          <tbody>{pub.byCity.map((c) => <tr key={c.city}><th scope="row">{c.city}</th><td>{fmtInt(c.transactions)}</td><td>{fmtCop(c.total)}</td></tr>)}</tbody>
        </table>
      )}
      {r.conservation && <p className="lab-note" data-testid="lab-conservation">Conservación: {fmtInt(r.conservation.originals)} evaluadas = {fmtInt(r.conservation.accepted)} válidas + {fmtInt(r.conservation.rejected)} rechazadas + {fmtInt(r.conservation.duplicates)} duplicados + {fmtInt(r.conservation.held)} retenidas ({r.conservation.ok ? 'se cumple' : 'NO se cumple'}).</p>}
    </div>
  );
}

function GateList({ execution }: { execution: LabExecution }) {
  const r = execution.result;
  return (
    <div data-testid="lab-gates">
      <p>Decisión del gate bronze→silver: <strong>{r.silver.gate ? GATE_TEXT[r.silver.gate] : NOT_AVAILABLE}</strong></p>
      {r.gates.length === 0 ? <p className="lab-note">Ningún gate llegó a evaluarse.</p> : (
        <ul className="lab-list">{r.gates.map((g, i) => <li key={i}><code>{g.gate}</code>: <strong>{GATE_TEXT[g.decision]}</strong>{g.reasons.length > 0 && <> · {g.reasons.join('; ')}</>}</li>)}</ul>
      )}
      {r.incidents.length > 0 && <ul className="lab-list" aria-label="Incidentes registrados">{r.incidents.map((i, k) => <li key={k}><code>{i.code}</code> {i.warning ? '(advertencia) ' : ''}{i.message}</li>)}</ul>}
    </div>
  );
}

function Verdict({ ok }: { ok: boolean | null }) {
  return ok === null ? <span className="lab-verdict" data-v="na">○ no se puede juzgar</span> : ok ? <span className="lab-verdict" data-v="yes">✓ acierto</span> : <span className="lab-verdict" data-v="no">✕ distinto</span>;
}
function HypothesisComparison({ execution }: { execution: LabExecution }) {
  const check = useL((s) => s.check);
  if (!check) return null;
  const same = execution.check.equivalent;
  return (
    <div data-testid="lab-comparison">
      <table className="lab-table">
        <caption>Hipótesis frente al resultado del motor</caption>
        <thead><tr><th scope="col">Predicción</th><th scope="col">Hipótesis</th><th scope="col">Resultado</th><th scope="col">Veredicto</th></tr></thead>
        <tbody>
          <tr><th scope="row">Filas válidas en Silver</th><td>{fmtInt(check.accepted.predicted)}</td><td><Value metric={check.accepted.observed} /></td><td><Verdict ok={check.accepted.ok} /></td></tr>
          <tr><th scope="row">Total publicado</th><td>{check.total.predicted === null ? 'no se publica' : fmtCop(check.total.predicted)}</td><td><Value metric={check.total.observed} format={fmtCop} /></td><td><Verdict ok={check.total.ok} /></td></tr>
          <tr><th scope="row">Decisión del gate bronze→silver</th><td>{GATE_TEXT[check.gate.predicted]}</td><td>{check.gate.observed ? GATE_TEXT[check.gate.observed] : NOT_AVAILABLE}</td><td><Verdict ok={check.gate.ok} /></td></tr>
        </tbody>
      </table>
      <p className="lab-note" data-testid="lab-reference">
        Referencia independiente: {same ? 'el motor y la referencia coinciden en todas las cifras comparadas.' : `el motor y la referencia difieren en ${execution.check.differences.length} cifras: ${execution.check.differences.slice(0, 3).join('; ')}.`}
      </p>
    </div>
  );
}

function Strategies({ hidden }: { hidden: ReadonlySet<string> }) {
  const comparison = useL((s) => s.comparison);
  const pairId = useL((s) => s.pairId);
  const compare = useL((s) => s.compare);
  const [pick, setPick] = useState(pairId);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const id = useId();
  if (hidden.has('lab:strategies')) return <Masked what="Comparación de estrategias" />;
  const rowsOf = (e: LabExecution) => ({
    outcome: OUTCOME_TEXT[e.result.outcome], accepted: e.result.silver.accepted, rejected: e.result.silver.rejected, duplicates: e.result.silver.duplicates,
    total: (e.result.published ? e.result.published.total : { value: null, reason: 'No hay una publicación vigente' }) as Metric,
    gate: e.result.silver.gate ? GATE_TEXT[e.result.silver.gate] : NOT_AVAILABLE, bronze: e.result.ingest.salesRows, same: e.check.equivalent ? 'coincide' : 'difiere',
  });
  return (
    <div data-testid="lab-strategies">
      <div className="lab-row">
        <label htmlFor={id}>Estrategias a comparar</label>
        <select id={id} value={pick} onChange={(e) => setPick(e.target.value)} data-testid="lab-pair">
          {LAB_STRATEGY_PAIRS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
        <button type="button" className="lab-btn" disabled={busy} onClick={() => { setBusy(true); setErr(null); afterPaint(() => { try { compare(pick); } catch (e) { setErr(`La comparación falló: ${e instanceof Error ? e.message : String(e)}`); } finally { setBusy(false); } }); }} data-testid="lab-compare">{busy ? 'Comparando…' : 'Comparar sobre los mismos datos'}</button>
      </div>
      <p role="status" aria-live="polite" className="lab-note" data-testid="lab-compare-status">{busy ? 'Comparando las dos estrategias' : (err ?? '')}</p>
      {comparison && (() => {
        const a = rowsOf(comparison.a); const b = rowsOf(comparison.b);
        return (
          <table className="lab-table" data-testid="lab-strategy-table">
            <caption>{comparison.pair.label}. {comparison.sameData ? 'Las dos ejecuciones usan exactamente las mismas entregas.' : 'Atención: los datos no coinciden.'}</caption>
            <thead><tr><th scope="col">Indicador</th><th scope="col">{comparison.pair.a.label}</th><th scope="col">{comparison.pair.b.label}</th></tr></thead>
            <tbody>
              <tr><th scope="row">Resultado final</th><td>{a.outcome}</td><td>{b.outcome}</td></tr>
              <tr><th scope="row">Decisión del gate bronze→silver</th><td>{a.gate}</td><td>{b.gate}</td></tr>
              <tr><th scope="row">Filas válidas</th><td><Value metric={a.accepted} /></td><td><Value metric={b.accepted} /></td></tr>
              <tr><th scope="row">Filas rechazadas</th><td><Value metric={a.rejected} /></td><td><Value metric={b.rejected} /></td></tr>
              <tr><th scope="row">Duplicados excedentes</th><td><Value metric={a.duplicates} /></td><td><Value metric={b.duplicates} /></td></tr>
              <tr><th scope="row">Filas de ventas en Bronze</th><td>{fmtInt(a.bronze)}</td><td>{fmtInt(b.bronze)}</td></tr>
              <tr><th scope="row">Total publicado vigente</th><td data-testid="lab-strategy-a-total"><Value metric={a.total} format={fmtCop} /></td><td data-testid="lab-strategy-b-total"><Value metric={b.total} format={fmtCop} /></td></tr>
              <tr><th scope="row">Motor frente a referencia</th><td>{a.same}</td><td>{b.same}</td></tr>
            </tbody>
          </table>
        );
      })()}
    </div>
  );
}

/** Vista del capítulo 16: laboratorio experimental (parámetros → hipótesis registrada → ejecución → comparación). */
export function LabView({ hidden, reducedMotion }: StageViewProps) {
  const hypothesis = useL((s) => s.hypothesis);
  const execution = useL((s) => s.execution);
  const running = useL((s) => s.running);
  const error = useL((s) => s.error);
  const run = useL((s) => s.execute);
  const reset = useL((s) => s.reset);
  const preset = useL((s) => s.applyPreset);
  const draft = useL((s) => s.draft);
  const acceptance = useMemo(() => labAccept(draft), [draft]);
  const large = acceptance.accepted.records >= LARGE;

  return (
    <div className="lab" data-testid="lab-view" data-reduced={reducedMotion ? 'true' : undefined}>
      <header className="lab-head">
        <h3>Laboratorio experimental</h3>
        <p className="lab-note">Defina un experimento, registre qué espera que ocurra y compárelo con lo que produce el motor. La referencia independiente recalcula las mismas cifras sin usar el código del motor.</p>
        <div className="lab-presets" role="group" aria-label="Escenarios predefinidos">
          {LAB_PRESETS.map((p) => <button key={p.id} type="button" className="lab-btn" disabled={hypothesis !== null} title={p.description} onClick={() => preset(p.id)} data-testid={`lab-preset-${p.id}`}>{p.label}</button>)}
          <button type="button" className="lab-btn" onClick={reset} data-testid="lab-reset">Nuevo experimento</button>
        </div>
        {hypothesis !== null && <p className="lab-note" data-testid="lab-frozen">Parámetros congelados por la hipótesis registrada.</p>}
      </header>

      <ParamForm locked={hypothesis !== null} />
      <HypothesisBox />

      <div className="lab-runbar">
        <button type="button" className="lab-btn primary" disabled={hypothesis === null || execution !== null || running} onClick={run} aria-describedby="lab-run-note" data-testid="lab-run">{running ? 'Ejecutando…' : 'Ejecutar experimento'}</button>
        <span id="lab-run-note" className="lab-note">{hypothesis === null ? 'Registre una hipótesis para poder ejecutar.' : large ? `Con ${fmtInt(acceptance.accepted.records)} registros la ejecución puede tardar varios segundos.` : 'Ejecuta el motor real sobre los datos generados.'}</span>
      </div>
      <p role="status" aria-live="polite" className="lab-status" data-testid="lab-status">{running ? 'Ejecutando el experimento' : error ? error : execution ? 'Experimento ejecutado' : ''}</p>

      {execution && (
        <>
          <Section id="lab-data" title="Datos entregados (medidos)"><DataProfile execution={execution} /></Section>
          <Section id="lab-table-block" title="Valores: Solicitado, Aceptado y Efectivo"><ComparisonTable execution={execution} hidden={hidden} /></Section>
          <Section id="lab-result" title="Resultado por capa">{hidden.has('lab:result') ? <Masked what="Resultado por capa" /> : <ResultLayers execution={execution} />}</Section>
          <Section id="lab-gate" title="Decisión de los gates">{hidden.has('lab:gate') ? <Masked what="Decisión de los gates" /> : <GateList execution={execution} />}</Section>
          <Section id="lab-comparison-block" title="Hipótesis frente al resultado">{hidden.has('lab:comparison') ? <Masked what="Comparación con la hipótesis" /> : <HypothesisComparison execution={execution} />}</Section>
          <Section id="lab-strategies-block" title="Dos estrategias sobre los mismos datos"><Strategies hidden={hidden} /></Section>
        </>
      )}
    </div>
  );
}

/** La vista con un estado dado (pruebas): mismas subvistas, sin leer el store. */
export function LabViewWith({ state, ...props }: StageViewProps & { state: LabState }) {
  return <LabContext.Provider value={state}><LabView {...props} /></LabContext.Provider>;
}

export const labView: StageViewDef = {
  id: 'lab', label: 'Laboratorio', hint: 'Laboratorio experimental: parámetros, hipótesis previa, ejecución real y comparación con la referencia', Component: LabView,
};
