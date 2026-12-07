import { CodeListing } from '../../../shared/code-viewer/CodeListing';
import { InspectorPanel, PropertyList } from '../../../shared/inspectors/InspectorPanel';
import { OperationHistory, OperationLog } from '../../../shared/inspectors/OperationLog';
import { Tabs } from '../../../shared/ui/Tabs';
import { listingOf, PY_KEYWORDS, SQL_KEYWORDS } from '../content/code';
import { CATEGORY_LABEL, explainOp, FIELD_LABEL, ISSUE_LABEL, show } from '../content/explain';
import { ruleById } from '../domain/rules';
import { CANONICAL, type OpKind } from '../domain/types';
import { playback, useEtl, type SideTab } from '../state/store';
import type { LaneView, View } from '../state/view';
import { maskStatus, NODES, STATUS, statusOf, STRATEGY_LABEL } from './format';
import { useReducedMotion } from '../../../shared/ui/motion';

const lineKind = (lane: LaneView): Exclude<OpKind, 'retry'> | null => {
  const op = lane.op;
  return op ? ((op.kind === 'retry' ? op.of : op.kind) as Exclude<OpKind, 'retry'>) : null;
};

function Listing({ lane, view, instant, locked }: { lane: LaneView; view: View; instant: boolean; locked: boolean }) {
  const listing = listingOf(lane.strategy, view.scenario.options, locked);
  const kind = lineKind(lane);
  const op = lane.op;
  return (
    <CodeListing file={listing.file} kind={listing.kind} kindTitle={listing.kindTitle}
      status={op ? `▶ ${op.title}` : '○ sin ejecutar'}
      variables={[['entrada', String(op?.inputCount ?? 0)], ['salida', String(op?.outputCount ?? 0)], ['apartados', String(op?.issues.length ?? 0)]]}
      notice={op?.status === 'failed' ? (locked ? 'La operación falló.' : `La operación falló: ${op.note}`) : op?.status === 'skipped' ? 'Operación omitida en esta configuración.' : undefined}
      lines={listing.lines} activeIndex={kind ? listing.lineOf[kind] : -1}
      annotation={op ? `${op.inputCount} → ${op.outputCount}` : undefined} footer={listing.footer} instant={instant}
      keywords={lane.strategy === 'etl' ? PY_KEYWORDS : SQL_KEYWORDS} comment={lane.strategy === 'etl' ? '#' : '--'} />
  );
}

function Explain({ view }: { view: View }) {
  const lanes = [view.etl, view.elt];
  return (
    <div className="explain" data-testid="explain">
      {lanes.map((lane) => {
        const x = lane.op ? explainOp(lane.op) : null;
        return (
          <section key={lane.strategy} className={`explain-block lane-${lane.strategy}`}>
            <h3><span className="lane-tag">{STRATEGY_LABEL[lane.strategy]}</span> {lane.op?.title ?? 'Sin ejecutar'}</h3>
            {x ? (
              <dl className="eos">
                <div><dt>Entrada</dt><dd>{x.input}</dd></div>
                <div><dt>Operación</dt><dd>{x.operation}</dd></div>
                <div><dt>Salida</dt><dd>{x.output}</dd></div>
                <div className="why"><dt>Explicación</dt><dd>{x.why}</dd></div>
              </dl>
            ) : <p className="muted">Avance un paso para ver la primera operación.</p>}
          </section>
        );
      })}
    </div>
  );
}

function History({ view }: { view: View }) {
  const entries = Array.from({ length: view.step }, (_, i) => {
    const k = i + 1;
    const { etl, elt } = view.comparison.positions[k];
    const a = view.comparison.etl.ops[etl - 1];
    const b = view.comparison.elt.ops[elt - 1];
    return {
      key: k, at: `Paso ${k}`, source: `ETL ${a.phase} · ELT ${b.phase}`, sourceClass: a.status === 'failed' || b.status === 'failed' ? 'failed' : '',
      label: a.title === b.title ? a.title : `${a.title} / ${b.title}`, note: `${a.inputCount} → ${a.outputCount}${a.issues.length ? ` · ${a.issues.length} apartados` : ''}`,
      onSelect: () => playback.seek(k),
    };
  });
  return <OperationLog entries={entries} empty="Sin operaciones todavía." label="Historial de operaciones de las dos tuberías" />;
}

/** Inspector de un registro: procedencia, valores originales y actuales, incidencia y cambios aplicados. */
export function RecordInspector({ view, locked = false }: { view: View; locked?: boolean }) {
  const selected = useEtl((s) => s.selected);
  const focus = useEtl((s) => s.focus);
  const set = useEtl((s) => s.set);
  const lane = view[focus];
  const rec = lane.state.records.find((r) => r.rid === selected?.rid);
  const batch = view.scenario.batches.find((b) => b.records.some((r) => r.rid === selected?.rid));
  if (!selected) return null;
  const close = () => set({ selected: null });
  const switcher = (
    <div className="segmented" role="group" aria-label="Tubería inspeccionada">
      {(['etl', 'elt'] as const).map((s) => <button key={s} type="button" className={focus === s ? 'on' : ''} aria-pressed={focus === s} onClick={() => set({ focus: s })}>{STRATEGY_LABEL[s]}</button>)}
    </div>
  );
  if (!rec || !batch) {
    return (
      <InspectorPanel label={`Inspector del registro ${selected.rid}`} eyebrow="Inspector de registro" title={selected.rid} onClose={close}>
        {switcher}
        <p className="muted">En este paso, {STRATEGY_LABEL[focus]} todavía no ha extraído el registro {selected.rid}.</p>
      </InspectorPanel>
    );
  }
  const status = maskStatus(statusOf(rec), locked);
  const node = NODES[focus].find((n) => n.id === rec.node);
  const standardized = Object.keys(rec.values).length > 0;
  return (
    <InspectorPanel label={`Inspector del registro ${rec.rid}`} eyebrow={`Inspector de registro · ${STRATEGY_LABEL[focus]}`} title={<>{rec.rid} <span className={`badge st-${status}`}><i aria-hidden="true">{STATUS[status].glyph}</i> {STATUS[status].label}</span></>} onClose={close}>
      {switcher}
      <PropertyList items={[
        { label: 'Registro de origen', value: rec.rid },
        { label: 'Clave de negocio', value: standardized ? show(rec.values.transaction_id) : '— (sin estandarizar)' },
        { label: 'Fuente', value: `${rec.sourceId} · ${batch.format}` },
        { label: 'Lote', value: rec.batchId },
        { label: 'Ejecución', value: rec.runId },
        { label: 'Ubicación', value: node?.label ?? rec.node },
        { label: 'Filas en el destino', value: rec.targetIds.join(', ') || '—' },
        { label: 'Fila de catálogo', value: rec.catalogKey ?? '—' },
      ]} />
      <table className="mini diff" data-testid="record-diff">
        <caption>Valor original y valor actual</caption>
        <thead><tr><th scope="col">Campo</th><th scope="col">Original (fuente)</th><th scope="col">Actual</th><th scope="col">Tipo</th></tr></thead>
        <tbody>
          {[...CANONICAL, ...(['city', 'segment'] as const).filter((f) => f in rec.values)].map((f) => {
            const nativeKey = (batch.fieldMap as Record<string, string | undefined>)[f];
            const original = nativeKey ? rec.native[nativeKey] : undefined;
            const changed = rec.changes.some((c) => c.field === f);
            return (
              <tr key={f} className={`${selected.field === f ? 'picked' : ''} ${rec.issue?.field === f ? 'bad' : ''}`} data-field={f}>
                <th scope="row">{f}{nativeKey ? <small>{nativeKey}</small> : <small>añadido por el JOIN</small>}</th>
                <td>{nativeKey ? show(original) : '—'}</td>
                <td className={changed ? 'changed' : ''}>{standardized ? show(rec.values[f]) : '—'}{changed && <span className="sr-only"> (modificado)</span>}</td>
                <td>{rec.types[f] ?? '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rec.issue && (
        <section className="issue" data-testid="record-issue" aria-label="Motivo por el que el registro está apartado">
          <span className="eyebrow">{locked ? 'Apartado' : ISSUE_LABEL[rec.issue.kind]} · regla {rec.issue.ruleId} v{rec.issue.ruleVersion}</span>
          {!locked && <p>{ruleById(rec.issue.ruleId).statement}</p>}
          <PropertyList items={[
            { label: 'Campo', value: FIELD_LABEL[rec.issue.field] ?? rec.issue.field },
            { label: 'Valor encontrado', value: show(rec.issue.found) },
            ...(locked ? [] : [{ label: 'Valor esperado', value: rec.issue.expected }]),
            { label: 'Operación', value: lane.trace.ops[rec.issue.opIndex]?.title ?? rec.issue.opKind },
            ...(rec.issue.related.length ? [{ label: 'Relacionados', value: rec.issue.related.join(', ') }] : []),
          ]} />
          {!locked && <p className="remedy"><b>Posible corrección:</b> {rec.issue.remedy}</p>}
        </section>
      )}
      <span className="eyebrow">Cambios aplicados ({rec.changes.length})</span>
      <OperationHistory empty="Ningún valor ha cambiado todavía." entries={rec.changes.map((c, i) => ({
        key: i, at: `Paso ${c.opIndex + 1}`, source: c.field, label: `${show(c.before)} → ${show(c.after)}`, note: locked ? `${c.ruleId} v${c.ruleVersion}` : `${CATEGORY_LABEL[c.category]} · ${c.ruleId} v${c.ruleVersion}`,
        onSelect: () => playback.seek(c.opIndex + 1),
      }))} />
    </InspectorPanel>
  );
}

const TABS: { id: SideTab; label: string; testId: string }[] = [
  { id: 'code', label: 'Código', testId: 'side-code' },
  { id: 'explain', label: 'Explicación', testId: 'side-explain' },
  { id: 'history', label: 'Historial', testId: 'side-history' },
];

/** Panel lateral: código sincronizado de las dos tuberías, explicación e historial navegable. */
export function SidePanel({ view, locked }: { view: View; locked: boolean }) {
  const tab = useEtl((s) => s.sideTab);
  const reducedMotion = useReducedMotion(useEtl((s) => s.motion));
  const set = useEtl((s) => s.set);
  // Con el candado de evaluación la explicación no se ofrece.
  const items = locked ? TABS.filter((t) => t.id !== 'explain') : TABS;
  const current = items.some((t) => t.id === tab) ? tab : 'code';
  return (
    <div className="side-panel">
      <Tabs items={items} value={current} onChange={(id) => set({ sideTab: id })} label="Contenido del panel lateral" panelId="etl-side-panel" />
      <div id="etl-side-panel" role="tabpanel" className="side-body">
        {current === 'code' && (
          <div className="editors">
            <Listing lane={view.etl} view={view} instant={reducedMotion} locked={locked} />
            <Listing lane={view.elt} view={view} instant={reducedMotion} locked={locked} />
          </div>
        )}
        {current === 'explain' && <Explain view={view} />}
        {current === 'history' && <History view={view} />}
      </div>
    </div>
  );
}
