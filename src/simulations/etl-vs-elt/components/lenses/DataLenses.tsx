import { CATEGORY_LABEL, show } from '../../content/explain';
import { tableOf, tablesOf, type RowStatus, type TableId } from '../../domain/tables';
import { CANONICAL, type Strategy, type Value } from '../../domain/types';
import { useEtl } from '../../state/store';
import type { View } from '../../state/view';
import { maskStatus, NODES, STATUS, statusOf, STRATEGY_LABEL } from '../format';
import type { LensProps } from '../LensArea';

/** Selector de la tubería que muestran las vistas de una sola tubería. */
export function LaneSwitch() {
  const focus = useEtl((s) => s.focus);
  const set = useEtl((s) => s.set);
  return (
    <div className="segmented" role="group" aria-label="Tubería mostrada">
      {(['etl', 'elt'] as const).map((s) => (
        <button key={s} type="button" className={focus === s ? 'on' : ''} aria-pressed={focus === s} onClick={() => set({ focus: s, page: 0 })} data-testid={`focus-${s}`}>{STRATEGY_LABEL[s]}</button>
      ))}
    </div>
  );
}

export const PAGE_SIZE = 10;
const FILTERS: (RowStatus | 'all')[] = ['all', 'original', 'active', 'transformed', 'quarantined', 'duplicate', 'dropped', 'published'];

/** Explorador tabular: esquema, tipos, claves, nulos, estados, filtro y paginación. */
export function TablesLens({ view, locked }: LensProps) {
  const focus = useEtl((s) => s.focus);
  const table = useEtl((s) => s.table);
  const filter = useEtl((s) => s.filter);
  const page = useEtl((s) => s.page);
  const selected = useEtl((s) => s.selected);
  const set = useEtl((s) => s.set);
  const lane = view[focus];
  // Con candado no se separa la tabla de duplicados ni se ofrece filtrar por duplicado o perdido.
  const tables = tablesOf(view.scenario, focus, lane.state).filter((x) => !locked || x.id !== 'duplicates');
  const id: TableId = tables.some((t) => t.id === table) ? table : 'work';
  const t = tableOf(view.scenario, focus, lane.state, id);
  const visible = t.rows.filter((r) => !(locked && r.status === 'dropped')).map((r) => (locked ? { ...r, status: maskStatus(r.status, true) } : r));
  const active = locked && (filter === 'duplicate' || filter === 'dropped') ? 'all' : filter;
  const rows = active === 'all' ? visible : visible.filter((r) => r.status === active);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const at = Math.min(page, pages - 1);
  const shown = rows.slice(at * PAGE_SIZE, (at + 1) * PAGE_SIZE);
  const changed = (rid: string | null, field: string) => Boolean(rid && id !== 'landing' && !id.startsWith('source') && lane.state.records.find((r) => r.rid === rid)?.changes.some((c) => c.field === field));
  return (
    <div className="tables" data-testid="tables">
      <div className="lens-bar">
        <LaneSwitch />
        <label>Tabla
          <select value={id} onChange={(e) => set({ table: e.target.value as TableId, page: 0 })} data-testid="table-select">
            {tables.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.count})</option>)}
          </select>
        </label>
        <label>Estado
          <select value={active} onChange={(e) => set({ filter: e.target.value as RowStatus | 'all', page: 0 })} data-testid="table-filter">
            {FILTERS.filter((f) => !locked || (f !== 'duplicate' && f !== 'dropped')).map((f) => <option key={f} value={f}>{f === 'all' ? 'Todos' : STATUS[f].label}</option>)}
          </select>
        </label>
        <span className="lens-meta"><b>{t.schema}.{t.name}</b> · {t.source} · {t.meta.map(([k, v]) => `${k}: ${v}`).join(' · ')}</span>
      </div>
      <div className="table-wrap">
        <table className="grid" data-testid="grid">
          <caption className="sr-only">{t.name}: {rows.length} filas{active !== 'all' ? ` con estado ${STATUS[active].label}` : ''}</caption>
          <thead>
            <tr>
              <th scope="col">Estado</th>
              {t.columns.map((c) => (
                <th key={c.name} scope="col">
                  {c.name}
                  <small>
                    {c.type}{c.pk ? ' · PK' : ''}{c.fk ? ` · FK → ${c.fk}` : ''}{c.required ? ' · obligatorio' : ''}{c.nulls ? ` · ${c.nulls} nulos` : ''}
                  </small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className={`st-row-${r.status} ${selected?.rid === r.rid ? 'picked' : ''}`} data-row={r.id}>
                <td><span className={`badge st-${r.status}`}><i aria-hidden="true">{STATUS[r.status].glyph}</i> {STATUS[r.status].label}</span></td>
                {t.columns.map((c) => {
                  const v: Value | undefined = r.cells[c.name];
                  const mod = changed(r.rid, c.name);
                  const text = <>{show(v)}{mod && <span className="sr-only"> (modificado)</span>}</>;
                  return (
                    <td key={c.name} className={`${mod ? 'changed' : ''} ${v === null || v === undefined ? 'null' : ''}`}>
                      {r.rid ? <button type="button" className="cell" onClick={() => set({ selected: { rid: r.rid as string, field: c.name } })} aria-label={`${r.rid}, ${c.name}: ${show(v)}. Inspeccionar`}>{text}</button> : text}
                    </td>
                  );
                })}
              </tr>
            ))}
            {!shown.length && <tr><td colSpan={t.columns.length + 1} className="muted">Sin filas{active !== 'all' ? ' con este estado' : ' en este paso'}.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <span data-testid="table-count">{rows.length} filas · página {at + 1} de {pages}</span>
        <button type="button" className="btn small" disabled={at === 0} onClick={() => set({ page: at - 1 })}>Anterior</button>
        <button type="button" className="btn small" disabled={at >= pages - 1} onClick={() => set({ page: at + 1 })}>Siguiente</button>
      </div>
    </div>
  );
}

/** Comparador de registros: un registro, campo a campo, en las dos tuberías, con cada cambio clasificado. */
export function RecordLens({ view, locked }: LensProps) {
  const selected = useEtl((s) => s.selected);
  const set = useEtl((s) => s.set);
  const all = view.scenario.batches.flatMap((b) => b.records.map((r) => ({ rid: r.rid, batch: b })));
  const rid = selected?.rid ?? all[0]?.rid;
  const batch = all.find((x) => x.rid === rid)?.batch;
  const recOf = (s: Strategy) => view[s].state.records.find((r) => r.rid === rid);
  const etl = recOf('etl');
  const elt = recOf('elt');
  const fields = [...CANONICAL, ...(['city', 'segment'] as const).filter((f) => (etl && f in etl.values) || (elt && f in elt.values))];
  const cell = (s: Strategy, f: string) => {
    const rec = s === 'etl' ? etl : elt;
    if (!rec) return <td className="muted">sin extraer</td>;
    if (!Object.keys(rec.values).length) return <td className="muted">sin estandarizar</td>;
    const mod = rec.changes.some((c) => c.field === f);
    return <td className={mod ? 'changed' : ''} data-testid={`cmp-${s}-${f}`}>{show(rec.values[f])} <small>{rec.types[f] ?? ''}</small></td>;
  };
  const meta = (s: Strategy) => {
    const rec = recOf(s);
    if (!rec) return 'sin extraer';
    const st = maskStatus(statusOf(rec), locked);
    return `${STATUS[st].glyph} ${STATUS[st].label} · en ${NODES[s].find((n) => n.id === rec.node)?.label ?? rec.node}`;
  };
  const changes = (etl ?? elt)?.changes ?? [];
  return (
    <div className="record" data-testid="record">
      <div className="lens-bar">
        <label>Registro
          <select value={rid ?? ''} onChange={(e) => set({ selected: { rid: e.target.value, field: null } })} data-testid="record-select">
            {/* Con lotes grandes el desplegable ofrece los primeros registros y el seleccionado; el resto se elige desde Tablas o desde una ficha. */}
            {all.filter((x, i) => i < 200 || x.rid === rid).map((x) => <option key={x.rid} value={x.rid}>{x.rid} · {x.batch.sourceId} · {x.batch.batchId}</option>)}
          </select>
        </label>
        {!locked && <span className="lens-meta">El valor original nunca se pierde: cada cambio guarda el valor anterior, la regla y su versión.</span>}
      </div>
      <table className="grid compare">
        <caption className="sr-only">Registro {rid}: valor original y valor actual en ETL y en ELT</caption>
        <thead><tr><th scope="col">Campo</th><th scope="col">Original (fuente)</th><th scope="col">ETL · {meta('etl')}</th><th scope="col">ELT · {meta('elt')}</th></tr></thead>
        <tbody>
          {fields.map((f) => {
            const key = (batch?.fieldMap as Record<string, string | undefined> | undefined)?.[f];
            const src = etl ?? elt;
            return (
              <tr key={f} className={selected?.field === f ? 'picked' : ''}>
                <th scope="row">{f}<small>{key ?? 'añadido por el JOIN'}</small></th>
                <td>{key && src ? show(src.native[key]) : key ? show(view.scenario.batches.flatMap((b) => b.records).find((r) => r.rid === rid)?.native[key]) : '—'}</td>
                {cell('etl', f)}{cell('elt', f)}
              </tr>
            );
          })}
        </tbody>
      </table>
      <table className="mini" data-testid="record-changes">
        <caption>Cambios aplicados ({changes.length}) y su clase</caption>
        <thead><tr><th scope="col">Paso</th><th scope="col">Campo</th><th scope="col">Antes</th><th scope="col">Después</th><th scope="col">Clase</th><th scope="col">Regla</th></tr></thead>
        <tbody>
          {changes.map((c, i) => (
            <tr key={i}><td>{c.opIndex + 1}</td><td>{c.field}</td><td>{show(c.before)} <small>{c.beforeType}</small></td><td>{show(c.after)} <small>{c.afterType}</small></td><td>{locked ? '—' : CATEGORY_LABEL[c.category]}</td><td>{c.ruleId} v{c.ruleVersion}</td></tr>
          ))}
          {!changes.length && <tr><td colSpan={6} className="muted">Ningún valor ha cambiado todavía.</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

/** Convierte claves con puntos («order.customer.id») en un objeto anidado, como llega el JSON de la tienda web. */
function nest(native: Readonly<Record<string, Value>>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [path, value] of Object.entries(native)) {
    const parts = path.split('.');
    let node = out;
    parts.slice(0, -1).forEach((p) => { node[p] = (node[p] as Record<string, unknown> | undefined) ?? {}; node = node[p] as Record<string, unknown>; });
    node[parts[parts.length - 1]] = value;
  }
  return out;
}

const SAMPLE = 3;

/** Fuentes heterogéneas: cada una con su estructura original y la correspondencia con el esquema canónico. */
export function SourcesLens({ view }: { view: View }) {
  const { batches, catalog, segments } = view.scenario;
  return (
    <div className="sources" data-testid="sources">
      {batches.map((b) => {
        const keys = [...new Set(b.records.flatMap((r) => Object.keys(r.native)))];
        const text = b.format === 'JSON'
          ? JSON.stringify(b.records.slice(0, SAMPLE).map((r) => nest(r.native)), null, 1)
          : [keys.join(';'), ...b.records.slice(0, SAMPLE + 1).map((r) => keys.map((k) => r.native[k] ?? '').join(';'))].join('\n');
        return (
          <section key={b.batchId} className="source-card">
            <h3>{b.sourceId === 'web' ? 'Tienda web' : 'Tiendas físicas'} <span className="badge">{b.format}</span></h3>
            <p className="muted">Lote {b.batchId} · total de control {b.declared} · {b.format === 'JSON' ? 'estructura anidada' : 'archivo plano separado por «;»'}</p>
            <pre tabIndex={0} aria-label={`Muestra del lote ${b.batchId} en ${b.format}`}>{text}{b.records.length > SAMPLE ? '\n…' : ''}</pre>
          </section>
        );
      })}
      <section className="source-card">
        <h3>CRM: clientes <span className="badge">SQL</span></h3>
        <p className="muted">Catálogo maestro · {catalog.length} filas · el correo es un dato personal (ficticio)</p>
        <pre tabIndex={0} aria-label="Tabla de clientes del CRM">{['customer_id | city        | email', ...catalog.map((c) => `${c.customer_id.padEnd(11)} | ${`«${c.city}»`.padEnd(11)} | ${c.email}`)].join('\n')}</pre>
      </section>
      <section className="source-card">
        <h3>Servicios comerciales <span className="badge">API REST simulada</span></h3>
        <p className="muted">Respuesta local, sin red · no todos los clientes tienen segmento</p>
        <pre tabIndex={0} aria-label="Respuesta de la API de segmentos">{JSON.stringify({ data: segments }, null, 1)}</pre>
      </section>
      <table className="mini source-map">
        <caption>Correspondencia con el esquema canónico</caption>
        <thead><tr><th scope="col">Campo canónico</th>{batches.map((b) => <th key={b.batchId} scope="col">{b.sourceId} ({b.format})</th>)}</tr></thead>
        <tbody>{CANONICAL.map((f) => <tr key={f}><th scope="row">{f}</th>{batches.map((b) => <td key={b.batchId}>{b.fieldMap[f]}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
