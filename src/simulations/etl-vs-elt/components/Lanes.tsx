import { cop } from '../domain/rules';
import { tally } from '../domain/engine';
import type { NodeId, Phase, Rec, Strategy } from '../domain/types';
import { useEtl } from '../state/store';
import type { LaneView, View } from '../state/view';
import { NODES, PHASE_LABEL, plural, STATUS, statusOf, STRATEGY_LABEL, type NodeSpec } from './format';

/** A partir de este número de registros en un nodo se muestra el recuento en lugar de una ficha por registro. */
export const MAX_CHIPS = 24;

/** Ficha de un registro: identificador, símbolo de estado y selección. */
/** Con candado, todo registro apartado se muestra igual («En cuarentena»): el motivo es lo que se evalúa. */
export function Chip({ rec, strategy, locked = false }: { rec: Rec; strategy: Strategy; locked?: boolean }) {
  const selected = useEtl((s) => s.selected?.rid === rec.rid);
  const set = useEtl((s) => s.set);
  const real = statusOf(rec);
  const status = locked && (real === 'duplicate' || real === 'dropped') ? 'quarantined' : real;
  return (
    <button type="button" className={`chip st-${status} ${selected ? 'sel' : ''}`} aria-pressed={selected} data-rid={rec.rid} data-status={status}
      title={`${rec.rid} · ${STATUS[status].label}${rec.issue ? ` · ${rec.issue.ruleId}` : ''}`}
      onClick={() => set({ selected: selected ? null : { rid: rec.rid, field: null }, focus: strategy })}>
      <i aria-hidden="true">{STATUS[status].glyph}</i>{rec.rid}<span className="sr-only">, {STATUS[status].label.toLowerCase()}, {STRATEGY_LABEL[strategy]}</span>
    </button>
  );
}

function Chips({ recs, strategy, empty, over, locked }: { recs: readonly Rec[]; strategy: Strategy; empty?: string; over?: string; locked: boolean }) {
  if (!recs.length) return empty ? <span className="node-empty">{empty}</span> : null;
  // Por encima del límite no se dibuja una ficha por registro: se da el recuento (o el texto que indique el nodo).
  if (recs.length > MAX_CHIPS) return <span className="node-count" data-testid="node-count">{over ?? `${recs.length} registros`}</span>;
  return <span className="chips">{recs.map((r) => <Chip key={r.rid} rec={r} strategy={strategy} locked={locked} />)}</span>;
}

function Node({ spec, lane, available, noStaging, locked }: { spec: NodeSpec; lane: LaneView; available: number; noStaging: boolean; locked: boolean }) {
  const landed = lane.trace.ops.slice(0, lane.applied).some((o) => o.kind === 'land' && o.status !== 'skipped');
  const { state, op, strategy } = lane;
  const here = state.records.filter((r) => r.node === spec.id && (r.status === 'active' || r.status === 'published'));
  const current = op?.node === spec.id;
  const id: NodeId = spec.id;
  return (
    <li className={`node ${current ? 'current' : ''} ${op && current ? `op-${op.status}` : ''}`} data-node={id} data-current={current}>
      <span className="node-head"><b>{spec.label}</b><small>{spec.sub}</small></span>
      <span className="node-body">
        {id === 'sources' && <span className="node-count">{plural(available, 'registro disponible', 'registros disponibles')}</span>}
        {id === 'landing' && (
          <span className="node-note" data-testid={`landing-${strategy}`}>
            {noStaging ? 'sin staging: en memoria' : !landed ? 'vacío' : state.landing.rows === 0 ? 'purgado tras la carga' : `${plural(state.landing.rows, 'copia', 'copias')} · ${state.landing.persistent ? 'se conserva' : 'temporal'}`}
          </span>
        )}
        {id === 'target' && <span className="node-note" data-testid={`target-${strategy}`}>{plural(state.target.length, 'fila', 'filas')}{here.length !== state.target.length && here.length > 0 ? ` de ${plural(here.length, 'registro', 'registros')}` : ''}</span>}
        {id === 'consume' && (
          <span className="node-note" data-testid={`kpi-${strategy}`}>
            {state.aggregates ? `${plural(state.aggregates.count, 'venta', 'ventas')} · ${cop(state.aggregates.total)}` : 'sin calcular'}
          </span>
        )}
        {id !== 'sources' && id !== 'consume' && <Chips recs={here} strategy={strategy} locked={locked} over={id === 'target' ? 'detalle en Tablas' : undefined} />}
      </span>
    </li>
  );
}

const SEQUENCE: Record<Strategy, readonly Phase[]> = { etl: ['E', 'T', 'L'], elt: ['E', 'L', 'T'] };

function Lane({ lane, available, noStaging, locked }: { lane: LaneView; available: number; noStaging: boolean; locked: boolean }) {
  const { strategy, state, op } = lane;
  const t = tally(state);
  const nodes = NODES[strategy];
  const outside = nodes.filter((n) => !n.dest);
  const inside = nodes.filter((n) => n.dest);
  // Con candado, lo perdido por un JOIN no aparece apartado (un pipeline real no deja ese rastro) ni se cuenta aparte.
  const apart = state.records.filter((r) => r.status === 'quarantined' || r.status === 'duplicate' || (r.status === 'dropped' && !locked));
  return (
    <section className={`lane lane-${strategy}`} aria-label={`Tubería ${STRATEGY_LABEL[strategy]}`} data-testid={`lane-${strategy}`}>
      <header className="lane-head">
        <strong className="lane-tag">{STRATEGY_LABEL[strategy]}</strong>
        <ol className="lane-seq" aria-label={`Orden de las fases en ${STRATEGY_LABEL[strategy]}`}>
          {SEQUENCE[strategy].map((p) => (
            <li key={p} className={op?.phase === p ? 'on' : ''} aria-current={op?.phase === p ? 'step' : undefined}><i>{p}</i>{PHASE_LABEL[p]}</li>
          ))}
        </ol>
        <span className="lane-now" data-testid={`now-${strategy}`}>{op ? `${op.title} · ${op.where}` : 'Sin ejecutar'}</span>
        <span className="lane-tally" data-testid={`tally-${strategy}`}>
          adquiridos <b>{t.acquired}</b> · publicados <b>{t.published}</b> · cuarentena <b>{t.quarantined}</b> · duplicados <b>{t.duplicate}</b>
          {t.dropped > 0 && !locked && <> · perdidos <b className="bad">{t.dropped}</b></>}
        </span>
      </header>
      <div className="lane-flow">
        <ol className="nodes">{outside.map((n) => <Node key={n.id} spec={n} lane={lane} available={available} noStaging={noStaging} locked={locked} />)}</ol>
        <div className="dest" role="group" aria-label="Plataforma de destino analítico">
          <span className="dest-label">Plataforma de destino</span>
          <ol className="nodes">{inside.map((n) => <Node key={n.id} spec={n} lane={lane} available={available} noStaging={noStaging} locked={locked} />)}</ol>
        </div>
      </div>
      <div className="lane-tray">
        <span className="tray-label">Apartados ({apart.length})</span>
        <Chips recs={apart} strategy={strategy} locked={locked} empty="ninguno" over="detalle en la vista Cuarentena" />
        {state.halted && <span className="halted" role="status" data-testid={`halted-${strategy}`}><b>{state.halted.kind === 'gate' ? 'Publicación bloqueada' : 'Ejecución detenida'}{locked ? '' : ':'}</b>{locked ? '' : ` ${state.halted.reason}`}</span>}
      </div>
    </section>
  );
}

/** Diagrama de dos carriles: la misma entrada recorre ETL y ELT; la frontera del destino queda a la vista. */
export function Lanes({ view, mini = false, locked = false }: { view: View; mini?: boolean; locked?: boolean }) {
  const available = view.scenario.batches.reduce((n, b) => n + b.declared, 0);
  return (
    // «mini»: en pantallas compactas, cuando la vista abierta no es Operación, cada carril se resume en su línea de
    // cabecera (fase, operación y recuentos) para dejar el alto a la vista del capítulo.
    <div className={`lanes ${mini ? 'mini' : ''}`} data-testid="lanes" data-mini={mini}>
      <Lane lane={view.etl} available={available} noStaging={view.scenario.options.staging === 'none'} locked={locked} />
      <Lane lane={view.elt} available={available} noStaging={false} locked={locked} />
    </div>
  );
}
