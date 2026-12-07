import { useState } from 'react';
import { listingOf } from '../../content/code';
import { FIELD_LABEL, ISSUE_LABEL, show } from '../../content/explain';
import { COST_LIMITS, costOf, type CostParams } from '../../domain/cost';
import { CHANGES, CHECKPOINT, DAY1, DAY2, extractSecondRun, type SrcRow } from '../../domain/extraction';
import { cop, ruleById } from '../../domain/rules';
import { MAX_TEXT } from '../../domain/scenario';
import { CANONICAL, type Rec } from '../../domain/types';
import { extractStrategyOf, useEtl } from '../../state/store';
import type { LaneView } from '../../state/view';
import { cutNote, MAX_ROWS, plural, STATUS, statusOf, STRATEGY_LABEL } from '../format';
import type { LensProps } from '../LensArea';
import { NumberField } from '../NumberField';
import { LaneSwitch } from './DataLenses';

const DECISION_LABEL = { keep: 'Mantener en cuarentena', exclude: 'Excluir de la publicación', exception: 'Publicar con excepción documentada' } as const;

/** Acciones sobre un registro apartado. Solo en modo Laboratorio; cada una deja constancia en la auditoría. */
function Resolve({ rec }: { rec: Rec }) {
  const correct = useEtl((s) => s.correct);
  const decide = useEtl((s) => s.decide);
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const field = rec.issue?.field ?? '';
  const fixable = (CANONICAL as readonly string[]).includes(field);
  return (
    <form className="resolve" onSubmit={(e) => { e.preventDefault(); if (correct(rec.rid, field, value, note)) { setValue(''); setNote(''); } }}>
      {fixable && (
        <>
          <label>Valor corregido de «{field}»
            <input value={value} maxLength={MAX_TEXT} onChange={(e) => setValue(e.target.value)} data-testid={`fix-value-${rec.rid}`} autoComplete="off" spellCheck={false} />
          </label>
          <label>Justificación
            <input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} autoComplete="off" />
          </label>
          <button type="submit" className="btn small primary" disabled={!value.trim()} data-testid={`fix-${rec.rid}`} title="Guarda la corrección y reprocesa: el registro vuelve a pasar por todas las reglas">Corregir y revalidar</button>
        </>
      )}
      {(Object.keys(DECISION_LABEL) as (keyof typeof DECISION_LABEL)[]).filter((a) => a !== 'exception' || rec.issue?.ruleId === 'FK_CUSTOMER').map((a) => (
        <button key={a} type="button" className={`btn small ${rec.issue?.decision === a ? 'on' : ''}`} aria-pressed={rec.issue?.decision === a} onClick={() => decide(rec.rid, a, note)} data-testid={`decide-${a}-${rec.rid}`}>{DECISION_LABEL[a]}</button>
      ))}
    </form>
  );
}

/** Cuarentena: cada registro apartado conserva su evidencia; nada se elimina en silencio. */
export function QuarantineLens({ view, lab, locked }: LensProps) {
  const focus = useEtl((s) => s.focus);
  const audit = useEtl((s) => s.audit);
  const errors = useEtl((s) => s.errors);
  const set = useEtl((s) => s.set);
  const lane = view[focus];
  const apart = lane.state.records.filter((r) => r.status === 'quarantined' || r.status === 'duplicate' || r.status === 'dropped');
  return (
    <div className="quarantine" data-testid="quarantine">
      <div className="lens-bar">
        <LaneSwitch />
        <span className="lens-meta">
          {plural(apart.length, 'registro apartado', 'registros apartados')} en este paso. {lab ? 'Laboratorio: puede corregir, decidir y reprocesar.' : 'Las acciones de corrección están disponibles en modo Laboratorio.'}
        </span>
      </div>
      {errors.length > 0 && <p className="halted" role="alert">Cambio rechazado: {errors.join(' ')}</p>}
      {cutNote(apart.length) && <p className="muted cut-note" data-testid="cut-note">{cutNote(apart.length)}</p>}
      <ul className="q-list">
        {apart.slice(0, MAX_ROWS).map((r) => {
          const st = statusOf(r);
          const i = r.issue;
          return (
            <li key={r.rid} className={`q-item st-row-${st}`} data-rid={r.rid}>
              <header>
                <button type="button" className="link" onClick={() => set({ selected: { rid: r.rid, field: i?.field ?? null } })}>{r.rid}</button>
                <span className={`badge st-${st}`}><i aria-hidden="true">{STATUS[st].glyph}</i> {i && !locked ? ISSUE_LABEL[i.kind] : locked ? STATUS.quarantined.label : STATUS[st].label}</span>
                <span className="muted">{r.sourceId} · {r.batchId} · {r.runId}</span>
                {i?.decision && <span className="badge">{DECISION_LABEL[i.decision]}</span>}
              </header>
              {i ? (
                <dl className="facts">
                  {!locked && <div><dt>Regla incumplida</dt><dd>{ruleById(i.ruleId).label} ({i.ruleId} v{i.ruleVersion})</dd></div>}
                  <div><dt>Campo</dt><dd>{FIELD_LABEL[i.field] ?? i.field}</dd></div>
                  <div><dt>Valor encontrado</dt><dd>{show(i.found)}</dd></div>
                  {!locked && <div><dt>Valor esperado</dt><dd>{i.expected}</dd></div>}
                  <div><dt>Operación</dt><dd>Paso {i.opIndex + 1} · {lane.trace.ops[i.opIndex]?.title}</dd></div>
                  {i.related.length > 0 && <div><dt>Relacionados</dt><dd>{i.related.join(', ')}</dd></div>}
                  {!locked && <div className="wide"><dt>Posible corrección</dt><dd>{i.remedy}</dd></div>}
                </dl>
              ) : locked ? <p>Sin registro de auditoría asociado.</p> : <p className="bad">Descartado por un INNER JOIN sin validación previa: un pipeline real no dejaría rastro de esta pérdida.</p>}
              {lab && st === 'quarantined' && <Resolve rec={r} />}
            </li>
          );
        })}
        {!apart.length && <li className="muted">Ningún registro apartado en este paso.</li>}
      </ul>
      {audit.length > 0 && (
        <table className="mini" data-testid="audit">
          <caption>Auditoría de decisiones del laboratorio ({audit.length})</caption>
          <thead><tr><th scope="col">N.º</th><th scope="col">Acción</th><th scope="col">Detalle</th></tr></thead>
          <tbody>{audit.map((a) => <tr key={a.n}><td>{a.n}</td><td>{a.action}</td><td>{a.detail}</td></tr>)}</tbody>
        </table>
      )}
    </div>
  );
}

/** Zonas: dónde están los datos en este paso, si se conservan y cómo queda el dato personal. */
export function ZonesLens({ view, locked }: LensProps) {
  const pii = view.scenario.options.piiControl;
  const column = (lane: LaneView) => {
    const etl = lane.strategy === 'etl';
    const { state } = lane;
    const landed = lane.trace.ops.slice(0, lane.applied).some((o) => o.kind === 'land' && o.status !== 'skipped');
    const n = (s: Rec['status']) => state.records.filter((r) => r.status === s).length;
    const piiText = state.landing.pii === 'clear' ? 'correo en claro' : state.landing.pii === 'masked' ? 'correo enmascarado' : 'correo no almacenado';
    const exposed = !locked && state.landing.rows > 0 && state.landing.pii === 'clear';
    const zones = [
      { name: 'Fuentes', where: 'Sistemas de origen', rows: view.scenario.batches.reduce((x, b) => x + b.records.length, 0), note: 'Los originales viven aquí; el pipeline solo lee.', warn: false },
      { name: etl ? 'Área de staging' : 'Zona Raw', where: etl ? 'Fuera del destino' : 'Dentro del destino analítico',
        rows: state.landing.rows, warn: exposed,
        note: view.scenario.options.staging === 'none' && etl ? 'No existe: los datos viajan en memoria.'
          : !landed ? 'Vacía todavía.' : state.landing.rows === 0 ? 'Purgada: ya no quedan copias originales.' : `Copias originales · ${state.landing.persistent ? 'se conservan' : 'temporales'} · ${piiText}` },
      { name: etl ? 'Motor de transformación' : 'Capa intermedia', where: etl ? 'Fuera del destino' : 'Dentro del destino analítico', rows: state.records.filter((r) => Object.keys(r.values).length && r.status === 'active').length, note: 'Registros en transformación.', warn: false },
      { name: 'Cuarentena y duplicados', where: 'Auditoría', rows: n('quarantined') + n('duplicate'), note: 'Apartados con su evidencia; no se publican.', warn: false },
      { name: 'analytics.ventas', where: 'Dentro del destino analítico', rows: state.target.length, note: 'Tabla publicada para consumo. No contiene el correo.', warn: false },
    ];
    return (
      <section key={lane.strategy} className={`flow-col lane-${lane.strategy}`} data-testid={`zones-${lane.strategy}`}>
        <h3><span className="lane-tag">{STRATEGY_LABEL[lane.strategy]}</span> ¿Dónde están los datos ahora?</h3>
        <table className="mini">
          <thead><tr><th scope="col">Zona</th><th scope="col">Ubicación</th><th scope="col">Filas</th><th scope="col">Estado</th></tr></thead>
          <tbody>{zones.map((z) => <tr key={z.name} className={z.warn ? 'orphan' : ''}><th scope="row">{z.name}</th><td>{z.where}</td><td>{z.rows}</td><td>{z.note}{z.warn && <b className="bad"> Dato personal expuesto.</b>}</td></tr>)}</tbody>
        </table>
      </section>
    );
  };
  return (
    <div className="zones" data-testid="zones">
      {!locked && <p className="verdict"><b>Control sobre el dato personal (correo ficticio):</b> {pii === 'mask' ? 'se enmascara al aterrizar.' : pii === 'drop' ? 'minimización: no se carga.' : 'ninguno: se copia en claro allí donde aterricen los datos.'} Conservar o no los originales es una decisión de diseño de cada tubería, no una propiedad de la sigla.</p>}
      <div className="flow">{column(view.etl)}{column(view.elt)}</div>
    </div>
  );
}

/** Capas dentro del destino: qué contiene cada una y qué instrucción la produce. */
export function LayersLens({ view, locked }: LensProps) {
  const { elt, etl } = view;
  const sql = listingOf('elt', view.scenario.options, locked);
  const line = (k: keyof typeof sql.lineOf) => sql.lines[sql.lineOf[k]].text;
  const done = (kind: string) => elt.trace.ops.slice(0, elt.applied).some((o) => o.kind === kind && o.status !== 'skipped' && o.status !== 'failed');
  const work = elt.state.records.filter((r) => Object.keys(r.values).length).length;
  const layers = [
    { name: 'Raw', table: 'raw.ventas', rows: elt.state.landing.rows, ready: done('land'), text: 'Copia fiel de lo extraído, sin transformar. Permite reprocesar sin volver a la fuente.', code: line('land') },
    { name: 'Intermedia', table: 'stg_ventas · int_ventas', rows: work, ready: done('standardize'), text: 'Estructura común, tipos convertidos, reglas aplicadas. Los registros apartados se quedan aquí.', code: line('standardize') },
    { name: 'Analítica', table: 'analytics.ventas', rows: elt.state.target.length, ready: done('load'), text: 'Solo registros válidos, únicos y enriquecidos. Es lo que se consulta.', code: line('load') },
  ];
  return (
    <div className="layers" data-testid="layers">
      {!locked && <p className="verdict">En ELT las tres capas están <b>dentro</b> de la plataforma de destino y cada una se obtiene de la anterior con SQL. En ETL el destino solo recibe la última: <b>{plural(etl.state.target.length, 'fila', 'filas')}</b> en analytics.ventas.</p>}
      <ol className="layer-list">
        {layers.map((l) => (
          <li key={l.name} className={l.ready ? 'ready' : ''} data-testid={`layer-${l.name}`}>
            <h3>{l.name} <span className="badge">{l.ready ? `${plural(l.rows, 'fila', 'filas')}` : 'sin materializar'}</span></h3>
            <p><b>{l.table}</b>{locked ? '' : ` · ${l.text}`}</p>
            <pre tabIndex={0} aria-label={`Instrucción SQL que produce la capa ${l.name}`}>{l.code}</pre>
          </li>
        ))}
      </ol>
    </div>
  );
}

const COST_FIELDS: { key: keyof CostParams; label: string; step: number }[] = [
  { key: 'volume', label: 'Registros por ejecución', step: 1000 },
  { key: 'transfer', label: 'Transferencia (uc / 1.000 registros)', step: 0.5 },
  { key: 'engineCompute', label: 'Cómputo en motor externo (uc / 1.000 reg-op)', step: 0.5 },
  { key: 'destinationCompute', label: 'Cómputo en el destino (uc / 1.000 reg-op)', step: 0.5 },
  { key: 'storage', label: 'Almacenamiento (uc / 1.000 registros y mes)', step: 0.5 },
  { key: 'reprocessings', label: 'Reprocesos al mes', step: 1 },
  { key: 'historyMonths', label: 'Meses de histórico por reproceso', step: 1 },
];
const uc = (n: number) => `${n.toLocaleString('es-CO', { maximumFractionDigits: 2 })} uc`;

/** Costos: modelo ilustrativo en unidades de costo definidas por el docente; no son precios de ningún proveedor. */
export function CostLens({ view, lab, locked }: LensProps) {
  const params = useEtl((s) => s.cost);
  const setCost = useEtl((s) => s.setCost);
  const a = costOf(view.comparison.etl, params);
  const b = costOf(view.comparison.elt, params);
  const max = Math.max(a.total, b.total, 1);
  const rows: { label: string; key: 'transfer' | 'compute' | 'storage' | 'reprocess' | 'total' }[] = [
    { label: 'Transferencia', key: 'transfer' }, { label: 'Cómputo', key: 'compute' }, { label: 'Almacenamiento', key: 'storage' }, { label: 'Reproceso', key: 'reprocess' }, { label: 'Total mensual', key: 'total' },
  ];
  return (
    <div className="cost" data-testid="cost">
      <p className="verdict">Modelo ilustrativo en <b>unidades de costo (uc)</b> que usted define: no son precios de ningún proveedor ni una medida de rendimiento. El número de pasos de la animación tampoco lo es.</p>
      <div className="cost-grid">
        <fieldset disabled={!lab}>
          <legend>Parámetros {lab ? '' : '(editables en modo Laboratorio)'}</legend>
          {COST_FIELDS.map((f) => (
            <label key={f.key}>{f.label}
              <NumberField min={COST_LIMITS[f.key][0]} max={COST_LIMITS[f.key][1]} step={f.step} value={params[f.key]} onCommit={(n) => setCost({ [f.key]: n })} testId={`cost-${f.key}`} />
            </label>
          ))}
        </fieldset>
        <div>
          <table className="mini" data-testid="cost-table">
            <caption>Costo mensual con una ejecución diaria</caption>
            <thead><tr><th scope="col">Concepto</th><th scope="col">ETL</th><th scope="col">ELT</th></tr></thead>
            <tbody>
              {rows.map((r) => <tr key={r.key} className={r.key === 'total' ? 'total' : ''}><th scope="row">{r.label}</th><td>{uc(a[r.key])}</td><td>{uc(b[r.key])}</td></tr>)}
            </tbody>
          </table>
          <div className="bars" aria-hidden="true">
            <span className="lane-etl" style={{ width: `${(a.total / max) * 100}%` }}>ETL</span>
            <span className="lane-elt" style={{ width: `${(b.total / max) * 100}%` }}>ELT</span>
          </div>
          {!locked && <p data-testid="cost-verdict"><b>{a.total === b.total ? 'Con estos parámetros cuestan lo mismo.' : `Con estos parámetros resulta menor el costo de ${a.total < b.total ? 'ETL' : 'ELT'}.`}</b> Cambie un precio unitario o la frecuencia de reproceso y la comparación puede invertirse.</p>}
          <table className="mini">
            <caption>Proporciones medidas en la traza del escenario (por registro adquirido)</caption>
            <thead><tr><th scope="col">Magnitud</th><th scope="col">ETL</th><th scope="col">ELT</th></tr></thead>
            <tbody>
              <tr><th scope="row">Registros enviados al motor externo</th><td>{a.ratios.toEngine.toFixed(2)}</td><td>{b.ratios.toEngine.toFixed(2)}</td></tr>
              <tr><th scope="row">Registros enviados al destino</th><td>{a.ratios.toDestination.toFixed(2)}</td><td>{b.ratios.toDestination.toFixed(2)}</td></tr>
              <tr><th scope="row">Registros-operación fuera del destino</th><td>{a.ratios.engineOps.toFixed(2)}</td><td>{b.ratios.engineOps.toFixed(2)}</td></tr>
              <tr><th scope="row">Registros-operación dentro del destino</th><td>{a.ratios.destinationOps.toFixed(2)}</td><td>{b.ratios.destinationOps.toFixed(2)}</td></tr>
              <tr><th scope="row">Registros almacenados</th><td>{a.ratios.stored.toFixed(2)}</td><td>{b.ratios.stored.toFixed(2)}</td></tr>
              <tr><th scope="row">Reprocesar exige volver a extraer</th><td>{a.ratios.reExtract ? 'sí' : 'no'}</td><td>{b.ratios.reExtract ? 'sí' : 'no'}</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

const STEP_TEXT = [
  'Día 1: la primera extracción copió la tabla completa. El destino es idéntico a la fuente.',
  'La fuente cambia: dos modificaciones, una inserción y una eliminación. Una de las modificaciones se confirmó tarde.',
  'Segunda extracción: cada estrategia lee cosas distintas de la fuente.',
  'Lo extraído se aplica al destino.',
  'Comparación del destino con el estado real de la fuente.',
];
const KIND_TEXT = { insert: 'Inserción', update: 'Modificación', delete: 'Eliminación' } as const;

function SrcTable({ caption, rows, testId }: { caption: string; rows: readonly SrcRow[]; testId: string }) {
  return (
    <table className="mini" data-testid={testId}>
      <caption>{caption}</caption>
      <thead><tr><th scope="col">Transacción</th><th scope="col">Importe</th><th scope="col">updated_at</th></tr></thead>
      <tbody>{rows.map((r) => <tr key={r.id}><td>{r.id}</td><td>{cop(r.amount)}</td><td>{r.updatedAt}</td></tr>)}</tbody>
    </table>
  );
}

/** Extracción completa, incremental y CDC sobre una tabla que cambia entre dos extracciones. */
export function ExtractionLens({ view, locked }: LensProps) {
  const variantId = useEtl((s) => s.variantId);
  const strategy = extractStrategyOf(variantId);
  const out = extractSecondRun(strategy);
  const step = view.scriptStep;
  const name = strategy === 'full' ? 'Carga completa (Full Load)' : strategy === 'incremental' ? 'Incremental por marca temporal' : 'Change Data Capture (CDC)';
  const how = strategy === 'full' ? 'Lee toda la tabla y reemplaza el destino.' : strategy === 'incremental' ? `Lee las filas con updated_at > ${CHECKPOINT}.` : `Lee del registro de transacciones los cambios confirmados después de ${CHECKPOINT}.`;
  return (
    <div className="extraction" data-testid="extraction">
      <p className="verdict" data-testid="extraction-step"><b>Paso {step} de 4 · {name}.</b> {!locked && <>{STEP_TEXT[step]} {step >= 2 && how}</>}</p>
      <div className="join-grid">
        <SrcTable caption={step === 0 ? 'Fuente (día 1)' : 'Fuente (día 2, estado real)'} rows={step === 0 ? DAY1 : DAY2} testId="ext-source" />
        <table className="mini" data-testid="ext-changes">
          <caption>Cambios en la fuente{step >= 2 && !locked ? ` · leídos: ${out.read}` : ''}</caption>
          <thead><tr><th scope="col">Cambio</th><th scope="col">Transacción</th><th scope="col">Confirmado</th><th scope="col">¿Capturado?</th></tr></thead>
          <tbody>
            {step === 0 ? <tr><td colSpan={4} className="muted">Aún no hay cambios.</td></tr> : CHANGES.map((c, i) => {
              const hit = out.captured.includes(c);
              return (
                <tr key={i} className={step >= 2 && !hit && !locked ? 'orphan' : ''} title={locked ? undefined : c.note}>
                  <td>{KIND_TEXT[c.kind]}</td><td>{c.id}{c.amount !== undefined ? ` → ${cop(c.amount)}` : ''}</td><td>{c.committedAt}</td>
                  <td>{step < 2 || locked ? '—' : hit ? '✓ sí' : '✕ no'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <SrcTable caption={step < 3 ? 'Destino (copia del día 1)' : 'Destino tras la segunda extracción'} rows={step < 3 ? DAY1 : out.target} testId="ext-target" />
      </div>
      {step >= 4 && !locked && (
        <ul className="drift" data-testid="ext-drift">
          {out.drift.map((d) => <li key={d.id + d.problem} className="bad"><b>{d.id}:</b> {d.problem}</li>)}
          {!out.drift.length && <li>El destino coincide con la fuente.</li>}
          {out.missed.map((c, i) => <li key={i} className="muted">No capturado · {KIND_TEXT[c.kind].toLowerCase()} de {c.id}: {c.note}</li>)}
        </ul>
      )}
      <p className="muted">Modelo deliberadamente pequeño para comparar estrategias: no simula un sistema de Change Data Capture.</p>
    </div>
  );
}
