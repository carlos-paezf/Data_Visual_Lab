import { useRef, useState, type KeyboardEvent } from 'react';
import { LOCATION_LABEL, OP_STATE, fmt, type OpState } from '../content/format';
import { PHASE_CAPTION } from '../content/explain';
import { playback } from '../state/store';
import type { DiagramRow, IvfView, OpView, Zone } from '../state/view';

const ZONES: readonly Zone[] = ['source', 'network', 'engine'];

/** Ficha de un operador: glifo y texto de estado (el color solo los refuerza), número en la traza y marca de delegación. */
function Chip({ op, tab, onFocus }: { op: OpView; tab: boolean; onFocus: () => void }) {
  const n = op.step.node;
  const st = OP_STATE[op.state];
  const bytes = n.op === 'transfer' && op.state !== 'pending' && op.state !== 'skipped' && op.step.status === 'ok' ? `${fmt(op.step.bytes)} B` : '';
  // El nombre accesible empieza por el texto visible (número, nombre, estado, delegado, bytes) y añade el contexto completo.
  const label = `${op.index + 1} ${op.name} ${st.label}${n.pushed ? ' delegado' : ''}${bytes ? ` ${bytes}` : ''}. Operador ${op.index + 1}: ${n.label}. ${LOCATION_LABEL[n.location]}${n.pushed ? ', delegado a la fuente' : ''}.`;
  return (
    <button type="button" className="op" data-state={op.state} data-index={op.index} data-op={n.id} data-pushed={n.pushed ? 'true' : 'false'} data-input={op.isInput ? 'true' : 'false'}
      data-testid={`op-${n.id}`} aria-label={label} aria-current={op.state === 'current' ? 'step' : undefined}
      tabIndex={tab ? 0 : -1} onFocus={onFocus} onClick={() => playback.seek(op.index + 1)}>
      <span className="op-line"><i className="glyph" aria-hidden="true">{st.glyph}</i> <b>{op.index + 1}</b> <span className="op-name">{op.name}</span></span>{' '}
      <span className="op-sub">
        <span className="op-state">{st.label}</span>
        {n.pushed && <> <span className="op-tag">delegado</span></>}
        {bytes && <> <span className="op-bytes">{bytes}</span></>}
      </span>
    </button>
  );
}
function Row({ row, tabIndex, onFocus }: { row: DiagramRow; tabIndex: number; onFocus: (i: number) => void }) {
  const isSource = row.id !== 'common';
  return (
    <div className="dg-row" role="group" aria-label={`${row.label}${isSource ? `, ${row.sub}` : ''}`} data-branch={row.id}>
      <div className={`dg-src ${isSource ? 'is-source' : 'is-engine'}`}>
        <b>{row.label}</b>
        <small>{row.sub}</small>
      </div>
      {ZONES.map((z) => (
        <div key={z} className="dg-cell" data-zone={z}>
          {row.zones[z].map((op) => <Chip key={op.index} op={op} tab={op.index === tabIndex} onFocus={() => onFocus(op.index)} />)}
        </div>
      ))}
    </div>
  );
}

const STATES: readonly OpState[] = ['pending', 'current', 'done', 'failed', 'skipped'];

/**
 * Diagrama técnico del plan: fuentes a la izquierda con su motor simulado y, hacia la derecha, los operadores según su
 * ubicación (en la fuente, en la red o en el motor que combina). La integración separa las fases de carga y de consulta.
 * Cada ficha se activa para saltar a ese operador; las flechas recorren los operadores en el orden de la traza.
 */
export function PlanDiagram({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const box = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const last = Math.max(0, view.ops.length - 1);
  const tabIndex = Math.min(last, focus ?? view.active?.index ?? 0);
  const engine = view.strategy === 'integration' ? 'DWH' : 'Motor federado';

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (!t.matches('button.op')) return;
    const i = Number(t.dataset.index);
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
    const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : last;
    // Las flechas son del diagrama: no mueven la reproducción.
    e.preventDefault();
    e.stopPropagation();
    box.current?.querySelector<HTMLElement>(`button.op[data-index="${Math.max(0, Math.min(last, next))}"]`)?.focus();
  };

  return (
    <section className="diagram" aria-label="Diagrama del plan de ejecución" data-testid="diagram" data-strategy={view.strategy}>
      <ul className="legend" aria-label="Estados de un operador">
        {STATES.map((s) => <li key={s} data-state={s}><i className="glyph" aria-hidden="true">{OP_STATE[s].glyph}</i> {OP_STATE[s].label}</li>)}
        <li className="legend-input"><i className="glyph" aria-hidden="true">▭</i> entrada del operador activo</li>
        <li className="legend-hint">Pulse un operador para saltar a él. Flechas: recorrer operadores.</li>
      </ul>
      <div className="dg" ref={box} onKeyDown={onKeyDown}>
        <div className="dg-head" aria-hidden="true">
          <span>Fuentes</span><span>{LOCATION_LABEL.source}</span><span>{LOCATION_LABEL.network}</span><span>{engine}</span>
        </div>
        {view.groups.map((g) => (
          <div key={g.id} className="dg-group" data-phase={g.id}>
            {view.groups.length > 1 && <h3 className="dg-title" data-testid={`phase-${g.id}`}>{g.title}</h3>}
            {g.rows.map((r) => <Row key={`${g.id}:${r.id}`} row={r} tabIndex={tabIndex} onFocus={setFocus} />)}
          </div>
        ))}
      </div>
      {!hidden.has('text:phases') && <p className="phase-caption" data-testid="phase-caption">{PHASE_CAPTION[view.strategy]}</p>}
      {!hidden.has('plan:decisions') && view.run.plan.decisions.length > 0 && (
        <details className="decisions" data-testid="decisions">
          <summary>Decisiones del planificador ({view.run.plan.decisions.length})</summary>
          <ul>{view.run.plan.decisions.map((d) => <li key={d}>{d}</li>)}</ul>
        </details>
      )}
      <ol className="sr-only" aria-label="Plan de ejecución como lista ordenada de operadores" data-testid="plan-list">
        {view.ops.map((o) => (
          <li key={o.index}>{`${o.step.node.label}. ${LOCATION_LABEL[o.step.node.location]}${o.step.node.pushed ? ', delegado a la fuente' : ''}. Estado: ${OP_STATE[o.state].label}.`}</li>
        ))}
      </ol>
    </section>
  );
}
