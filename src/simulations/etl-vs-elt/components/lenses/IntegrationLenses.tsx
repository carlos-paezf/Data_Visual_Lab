import { useState } from 'react';
import { show, STATUS_LABEL } from '../../content/explain';
import { join, joinInputs, type JoinType } from '../../domain/joins';
import { COLUMN_LINEAGE, lineageOf, type LineageNode, type LineageSelection } from '../../domain/lineage';
import { cop, RULES } from '../../domain/rules';
import type { Strategy } from '../../domain/types';
import { useEtl } from '../../state/store';
import type { LaneView } from '../../state/view';
import { cutNote, MAX_ROWS, plural, STRATEGY_LABEL } from '../format';
import type { LensProps } from '../LensArea';
import { LaneSwitch } from './DataLenses';

const JOIN_TYPES: { id: JoinType; label: string; tip: string }[] = [
  { id: 'inner', label: 'INNER', tip: 'Solo las filas con pareja en ambos lados.' },
  { id: 'left', label: 'LEFT', tip: 'Todas las transacciones; sin pareja, la ciudad queda en NULL.' },
  { id: 'right', label: 'RIGHT', tip: 'Todos los clientes del catálogo; sin ventas, la transacción queda en NULL.' },
  { id: 'full', label: 'FULL', tip: 'Todas las filas de ambos lados.' },
];

/** Visualizador de JOIN: correspondencias, filas sin pareja, cardinalidad y efecto sobre la suma. */
export function JoinLens({ view, locked }: LensProps) {
  const focus = useEtl((s) => s.focus);
  const type = useEtl((s) => s.joinType);
  const key = useEtl((s) => s.joinKey);
  const set = useEtl((s) => s.set);
  const lane = view[focus];
  const { left, right } = joinInputs(lane.state);
  if (!left.length) {
    return <div className="join"><div className="lens-bar"><LaneSwitch /></div><p className="muted">Las transacciones todavía no tienen estructura común: avance hasta «Estandarizar la estructura».</p></div>;
  }
  const result = join(left, right, type);
  const leftOnly = new Set(result.leftOnly);
  const rightOnly = new Set(result.rightOnly);
  const cut = cutNote(Math.max(left.length, right.length, result.pairs.length));
  const labelOf = (id: string | null, rows: typeof left) => (id ? rows.find((r) => r.id === id)?.label ?? id : null);
  const inflated = result.sum !== result.sumBefore;
  const mode = view.scenario.options.joinMode;
  const pick = (k: string) => set({ joinKey: key === k ? null : k });
  return (
    <div className="join" data-testid="join">
      <div className="lens-bar">
        <LaneSwitch />
        <div className="segmented" role="group" aria-label="Tipo de JOIN que se explora">
          {JOIN_TYPES.map((t) => <button key={t.id} type="button" className={type === t.id ? 'on' : ''} aria-pressed={type === t.id} title={locked ? undefined : t.tip} onClick={() => set({ joinType: t.id })} data-testid={`join-${t.id}`}>{t.label}</button>)}
        </div>
        <span className="lens-meta">
          Exploración: no cambia la ejecución. El pipeline usa <b>{mode === 'validated' ? 'validación referencial + INNER JOIN' : mode === 'left' ? 'LEFT JOIN sin validación previa' : 'INNER JOIN sin validación previa'}</b>.
        </span>
      </div>
      {cut && <p className="muted cut-note" data-testid="cut-note">{cut}</p>}
      <div className="join-grid">
        <table className="mini">
          <caption>Izquierda: transacciones ({left.length})</caption>
          <thead><tr><th scope="col">Registro</th><th scope="col">Transacción · cliente</th><th scope="col">Importe</th></tr></thead>
          <tbody>
            {left.slice(0, MAX_ROWS).map((r) => (
              <tr key={r.id} className={`${String(r.key) === key ? 'picked' : ''} ${leftOnly.has(r.id) ? 'orphan' : ''}`}>
                <td><button type="button" className="link" onClick={() => pick(String(r.key))}>{r.id}</button></td><td>{r.label}</td><td>{cop(r.amount ?? 0)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="mini">
          <caption>Derecha: catálogo de clientes ({right.length})</caption>
          <thead><tr><th scope="col">Fila</th><th scope="col">Cliente · ciudad</th></tr></thead>
          <tbody>
            {right.slice(0, MAX_ROWS).map((r) => (
              <tr key={r.id} className={`${String(r.key) === key ? 'picked' : ''} ${rightOnly.has(r.id) ? 'orphan' : ''}`}>
                <td><button type="button" className="link" onClick={() => pick(String(r.key))}>{r.id}</button></td><td>{r.label}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table className="mini" data-testid="join-result">
          <caption>Resultado del {type.toUpperCase()} JOIN ({result.pairs.length} filas)</caption>
          <thead><tr><th scope="col">Clave</th><th scope="col">Transacción</th><th scope="col">Cliente del catálogo</th></tr></thead>
          <tbody>
            {result.pairs.slice(0, MAX_ROWS).map((p, i) => (
              <tr key={i} className={`${String(p.key) === key ? 'picked' : ''} ${!p.left || !p.right ? 'orphan' : ''}`}>
                <td>{show(p.key)}</td>
                <td>{labelOf(p.left, left) ?? <em>NULL (sin venta)</em>}</td>
                <td>{labelOf(p.right, right) ?? <em>NULL (sin correspondencia)</em>}</td>
              </tr>
            ))}
            {!result.pairs.length && <tr><td colSpan={3} className="muted">Sin filas.</td></tr>}
          </tbody>
        </table>
      </div>
      <dl className="facts" data-testid="join-facts">
        <div><dt>Cardinalidad</dt><dd>{result.cardinality} (transacciones : clientes)</dd></div>
        <div><dt>Coincidencias</dt><dd>{result.matches.length}</dd></div>
        <div><dt>Transacciones sin cliente</dt><dd className={result.leftOnly.length ? 'bad' : ''}>{result.leftOnly.join(', ') || 'ninguna'}</dd></div>
        <div><dt>Clientes sin ventas</dt><dd>{result.rightOnly.join(', ') || 'ninguno'}</dd></div>
        <div><dt>Filas multiplicadas</dt><dd className={result.multiplied ? 'bad' : ''}>{result.multiplied}</dd></div>
        <div><dt>Suma de importes</dt><dd className={inflated ? 'bad' : ''}>{cop(result.sumBefore)} → {cop(result.sum)}{locked ? '' : inflated ? (result.sum > result.sumBefore ? ' (inflada por clave repetida)' : ' (filas sin pareja fuera del resultado)') : ' (sin cambio)'}</dd></div>
      </dl>
    </div>
  );
}

/** De los registros al indicador: cada total se abre en las filas que lo componen. */
/** Filas que componen un agregado: las primeras, y cuántas más hay. */
function composition(lane: LaneView, targetIds: readonly string[]): string {
  const ids = new Set(targetIds);
  const rows = lane.state.target.filter((t) => ids.has(t.targetId));
  const head = rows.slice(0, 6).map((t) => `${t.transaction_id} ${cop(t.amount)}`).join(' + ');
  return rows.length > 6 ? `${head} + … (${rows.length - 6} más)` : head;
}

export function AggregateLens({ view, locked }: LensProps) {
  const set = useEtl((s) => s.set);
  const column = (lane: LaneView) => {
    const agg = lane.state.aggregates;
    return (
      <section key={lane.strategy} className={`flow-col lane-${lane.strategy}`} data-testid={`agg-${lane.strategy}`}>
        <h3><span className="lane-tag">{STRATEGY_LABEL[lane.strategy]}</span> Indicadores sobre analytics.ventas</h3>
        {!agg ? <p className="muted">Los indicadores se calculan en el último paso, sobre las {plural(lane.state.target.length, 'fila publicada', 'filas publicadas')}.</p> : (
          <>
            <dl className="facts">
              <div><dt>Transacciones</dt><dd>{agg.count} <small>COUNT(*)</small></dd></div>
              <div><dt>Valor total</dt><dd>{cop(agg.total)} <small>SUM(amount)</small></dd></div>
              <div><dt>Promedio</dt><dd>{cop(agg.average)} <small>{cop(agg.total)} ÷ {agg.count}</small></dd></div>
            </dl>
            <table className="mini">
              <caption>Por ciudad: GROUP BY city</caption>
              <thead><tr><th scope="col">Ciudad</th><th scope="col">Ventas</th><th scope="col">Valor</th><th scope="col">Filas que lo componen</th><th scope="col"><span className="sr-only">Linaje</span></th></tr></thead>
              <tbody>
                {agg.byCity.map((c) => (
                  <tr key={c.city}>
                    <th scope="row">{c.city}</th><td>{c.count}</td><td>{cop(c.total)}</td>
                    <td>{composition(lane, c.targetIds)}</td>
                    <td><button type="button" className="link" onClick={() => set({ lens: 'lineage', focus: lane.strategy, lineage: { type: 'indicator', id: `city:${c.city}` } })}>linaje</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>
    );
  };
  const a = view.etl.state.aggregates;
  const b = view.elt.state.aggregates;
  return (
    <div className="aggregate" data-testid="aggregate">
      {a && b && !locked && <p className={`verdict ${a.total === b.total && a.count === b.count ? '' : 'bad'}`} data-testid="agg-verdict">
        {a.total === b.total && a.count === b.count ? 'ETL y ELT publican los mismos indicadores: aplican las mismas reglas a la misma entrada.' : 'ETL y ELT publican indicadores distintos en esta configuración: revise qué quedó escrito en cada destino.'}
      </p>}
      <div className="flow">{column(view.etl)}{column(view.elt)}</div>
    </div>
  );
}

const LOAD_TEXT: Record<string, string> = {
  merge: 'MERGE / UPSERT: inserta las claves nuevas y actualiza las existentes. Repetir la carga no cambia el resultado.',
  append: 'APPEND: añade filas sin comprobar la clave. Repetir la carga duplica las filas.',
  overwrite: 'OVERWRITE: vacía la tabla y la vuelve a escribir. Repetir la carga deja el mismo contenido.',
  insert: 'INSERT con clave primaria: la base de datos rechaza una clave que ya existe.',
};

/** Carga y persistencia: qué queda escrito en el destino tras cada ejecución, reintento o fallo. */
export function LoadLens({ view, locked }: LensProps) {
  const strategy = view.scenario.options.loadStrategy;
  const column = (lane: LaneView) => {
    const { target } = lane.state;
    const distinct = new Set(target.map((t) => t.transaction_id)).size;
    const events = lane.trace.ops.slice(0, lane.applied).filter((o) => o.kind === 'load' || o.kind === 'rerun' || o.kind === 'retry' || o.status === 'failed');
    return (
      <section key={lane.strategy} className={`flow-col lane-${lane.strategy}`} data-testid={`load-${lane.strategy}`}>
        <h3><span className="lane-tag">{STRATEGY_LABEL[lane.strategy]}</span> analytics.ventas · {plural(target.length, 'fila', 'filas')}</h3>
        <p className={`where ${target.length !== distinct ? 'bad' : ''}`} data-testid={`load-dups-${lane.strategy}`}>
          <b>Claves de negocio distintas:</b> {distinct} · <b>filas repetidas:</b> {target.length - distinct} · <b>ejecuciones:</b> {lane.state.runs} · <b>reintentos:</b> {lane.state.retries}
        </p>
        <table className="mini">
          <caption className="sr-only">Filas publicadas en {STRATEGY_LABEL[lane.strategy]}</caption>
          <thead><tr><th scope="col">Fila</th><th scope="col">Transacción</th><th scope="col">Importe</th><th scope="col">Ciudad</th><th scope="col">Origen</th><th scope="col">Ejecución</th></tr></thead>
          <tbody>
            {target.slice(0, 12).map((t) => <tr key={t.targetId}><td>{t.targetId}</td><td>{t.transaction_id}</td><td>{cop(t.amount)}</td><td>{t.city ?? 'NULL'}</td><td>{t.rid}</td><td>{t.runId}</td></tr>)}
            {!target.length && <tr><td colSpan={6} className="muted">La tabla está vacía.</td></tr>}
          </tbody>
          {target.length > 12 && <tfoot><tr><td colSpan={6}>… y {target.length - 12} filas más (vista Tablas)</td></tr></tfoot>}
        </table>
        <ol className="load-events" aria-label="Cargas, reintentos y fallos hasta este paso">
          {events.map((o) => <li key={o.index} className={o.status}><b>Paso {o.index + 1} · {o.title}{locked ? ` · ${STATUS_LABEL[o.status]}` : ':'}</b>{locked ? '' : ` ${o.note}`}</li>)}
          {!events.length && <li className="muted">Todavía no se ha cargado nada en la tabla analítica.</li>}
        </ol>
        {lane.state.halted && <p className="halted"><b>{lane.state.halted.kind === 'gate' ? 'Publicación bloqueada' : 'Ejecución detenida'}{locked ? '' : ':'}</b>{locked ? '' : ` ${lane.state.halted.reason}`}</p>}
      </section>
    );
  };
  return (
    <div className="load" data-testid="load">
      {/* En evaluación no se nombra ni se explica la estrategia: es lo que el estudiante debe deducir de la tabla. */}
      {!locked && <p className="verdict"><b>Estrategia de carga:</b> {LOAD_TEXT[strategy]}</p>}
      <div className="flow">{column(view.etl)}{column(view.elt)}</div>
    </div>
  );
}

const KIND_LABEL: Record<LineageNode['kind'], string> = { source: 'Fuentes', origin: 'Elementos de origen', op: 'Operaciones', target: 'Elementos de destino', indicator: 'Indicadores' };
const SEL_TYPES: { id: LineageSelection['type']; label: string }[] = [
  { id: 'indicator', label: 'Indicador' }, { id: 'record', label: 'Registro' }, { id: 'column', label: 'Columna' }, { id: 'rule', label: 'Regla' }, { id: 'table', label: 'Tabla' },
];

/** Linaje: de un indicador, registro, columna, regla o tabla hasta sus fuentes, operaciones y reglas. */
/** Máximo de registros ofrecidos en un desplegable; el resto se alcanza desde Tablas o desde una ficha. */
const MAX_OPTIONS = 200;

export function LineageLens({ view, locked }: LensProps) {
  const focus: Strategy = useEtl((s) => s.focus);
  const sel = useEtl((s) => s.lineage);
  const set = useEtl((s) => s.set);
  const [picked, setActive] = useState<string | null>(null);
  const lane = view[focus];
  const graph = lineageOf(view.scenario, lane.trace, lane.applied, sel);
  // El nodo resaltado deja de valer si el grafo cambia (otro paso, otra tubería) y ya no lo contiene.
  const active = picked && graph.layers.some((l) => l.some((n) => n.id === picked)) ? picked : null;
  const rids = view.scenario.batches.flatMap((b) => b.records.map((r) => r.rid)).slice(0, MAX_OPTIONS);
  const cities = lane.state.aggregates?.byCity.map((c) => c.city) ?? [];
  const options: Record<LineageSelection['type'], { value: string; label: string }[]> = {
    indicator: [{ value: 'total', label: 'Valor total de ventas' }, { value: 'average', label: 'Promedio por transacción' }, ...cities.map((c) => ({ value: `city:${c}`, label: `Ventas de ${c}` }))],
    record: rids.map((r) => ({ value: r, label: r })),
    column: Object.keys(COLUMN_LINEAGE).map((c) => ({ value: c, label: `analytics.ventas.${c}` })),
    rule: RULES.map((r) => ({ value: r.id, label: r.label })),
    table: [{ value: 'analytics', label: 'analytics.ventas' }, { value: 'quarantine', label: 'Cuarentena' }],
  };
  const make = (type: LineageSelection['type'], value: string): LineageSelection =>
    (type === 'indicator' ? { type, id: value } : type === 'record' ? { type, rid: value } : type === 'column' ? { type, column: value } : type === 'rule' ? { type, ruleId: value } : { type, table: value as 'analytics' | 'quarantine' });
  const value = sel.type === 'indicator' ? sel.id : sel.type === 'record' ? sel.rid : sel.type === 'column' ? sel.column : sel.type === 'rule' ? sel.ruleId : sel.table;
  // Nodos relacionados con el nodo activo, aguas arriba y aguas abajo.
  const related = new Set<string>();
  if (active) {
    // Índice de adyacencia: recorrer todas las aristas por nodo sería cuadrático con miles de registros.
    const next = { to: new Map<string, string[]>(), from: new Map<string, string[]>() };
    for (const e of graph.edges) {
      next.to.set(e.from, [...(next.to.get(e.from) ?? []), e.to]);
      next.from.set(e.to, [...(next.from.get(e.to) ?? []), e.from]);
    }
    const walk = (id: string, dir: 'from' | 'to') => {
      related.add(id);
      for (const n of next[dir].get(id) ?? []) if (!related.has(n)) walk(n, dir);
    };
    walk(active, 'to');
    related.delete(active);
    walk(active, 'from');
  }
  const column = sel.type === 'column' ? COLUMN_LINEAGE[sel.column] : null;
  const shown = graph.contributors.slice(0, 12).join(', ') + (graph.contributors.length > 12 ? ` y ${graph.contributors.length - 12} más` : '');
  return (
    <div className="lineage" data-testid="lineage">
      <div className="lens-bar">
        <LaneSwitch />
        <label>Linaje de
          <select value={sel.type} onChange={(e) => { const t = e.target.value as LineageSelection['type']; setActive(null); set({ lineage: make(t, options[t][0]?.value ?? '') }); }} data-testid="lineage-type">
            {SEL_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
        <label><span className="sr-only">Elemento</span>
          <select value={value} onChange={(e) => { setActive(null); set({ lineage: make(sel.type, e.target.value) }); }} data-testid="lineage-value">
            {options[sel.type].map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        <span className="lens-meta"><b>{graph.title}</b> · {plural(graph.contributors.length, 'registro de origen', 'registros de origen')}: <span data-testid="lineage-contributors">{shown || 'ninguno todavía'}</span></span>
      </div>
      {column && <p className="muted">Campos de origen: {column.from.join(', ')}.</p>}
      {active && <p className="muted cut-note">Nodo seleccionado con borde continuo grueso; su procedencia y su impacto, con borde discontinuo.</p>}
      <div className="lineage-graph" role="group" aria-label={`Grafo de linaje de ${graph.title}. Seleccione un nodo para resaltar su procedencia y su impacto.`}>
        {graph.layers.map((layer, i) => layer.length > 0 && (
          <section key={i} className="lineage-layer">
            <h4>{KIND_LABEL[layer[0].kind]}</h4>
            <ul>
              {layer.slice(0, MAX_ROWS).map((n) => (
                <li key={n.id}>
                  <button type="button" className={`lin-node k-${n.kind} ${active === n.id ? 'on' : related.has(n.id) ? 'rel' : active ? 'dim' : ''}`} aria-pressed={active === n.id}
                    onClick={() => setActive(active === n.id ? null : n.id)} data-node={n.id}>
                    {/* En evaluación, el nodo de un registro apartado no dice por qué lo está. */}
                    <b>{locked && n.id.startsWith('out:') ? 'Apartado' : n.label}</b><small>{locked && n.id.startsWith('out:') ? '' : n.detail}</small>
                    {related.has(n.id) && <span className="sr-only"> (relacionado con el nodo seleccionado)</span>}
                  </button>
                </li>
              ))}
            </ul>
            {cutNote(layer.length) && <p className="muted cut-note" data-testid="cut-note">Se muestran {MAX_ROWS} de {layer.length} nodos.</p>}
          </section>
        ))}
        {!graph.layers.some((l) => l.length) && <p className="muted">Todavía no hay nada que rastrear en este paso.</p>}
      </div>
      <p className="lineage-rules" data-testid="lineage-rules">
        <b>Reglas aplicadas:</b> {graph.rules.length ? graph.rules.map((r) => `${r.label} (v${r.version})`).join(' · ') : 'ninguna todavía'}
      </p>
    </div>
  );
}
