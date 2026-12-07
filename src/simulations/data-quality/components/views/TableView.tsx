import { KIND_LABEL } from '../../content/labels';
import { show } from '../../domain/evaluate';
import { PAGE_SIZE, useDq } from '../../state/store';
import { paginate, type DqView } from '../../state/view';

/** Tablas que ofrece el explorador, en el orden de los capítulos. */
const TABLES = ['ventas', 'clientes', 'facturacion'] as const;

/**
 * Explorador de las tablas de origen: ventas (la que evalúan las reglas), clientes (CRM) y facturación (referencia
 * autorizada). Paginado: como máximo `PAGE_SIZE` filas por página. Es la fuente de los valores que cita la evidencia.
 */
export function TableView({ view, tableOverride }: { view: DqView; locked: boolean; /** Tabla inyectada (render estático en pruebas). */ tableOverride?: string }) {
  const stored = useDq((s) => s.table);
  const name = tableOverride ?? stored;
  const page = useDq((s) => s.tablePage);
  const selected = useDq((s) => s.selected);
  const set = useDq((s) => s.set);
  const select = useDq((s) => s.select);
  const tables = view.evaluation.dataset.tables;
  const table = tables[name] ?? tables[view.evaluation.dataset.main];
  const info = paginate(table.rows.length, page, PAGE_SIZE);
  const rows = table.rows.slice(info.from, info.to);
  const isMain = table.id === view.evaluation.dataset.main;
  const idColumn = table.idColumn ?? table.columns[0].name;
  return (
    <div className="table-view" data-testid="table-view">
      <div className="lens-bar">
        <div className="segmented" role="group" aria-label="Tabla que se muestra">
          {TABLES.map((t) => (
            <button key={t} type="button" className={table.id === t ? 'on' : ''} aria-pressed={table.id === t} disabled={!(t in tables)}
              title={t in tables ? undefined : 'Tabla no disponible en este escenario'} onClick={() => set({ table: t })} data-testid={`table-${t}`}>{t}</button>
          ))}
        </div>
        <p className="lens-meta" data-testid="table-meta"><b>{table.label}</b> · {table.source} · {table.rows.length} filas, {table.columns.length} columnas</p>
      </div>
      {!('facturacion' in tables) && <p className="verdict bad" role="status" data-testid="table-missing">La tabla «facturacion» no está disponible en este escenario.</p>}
      <div className="table-wrap" tabIndex={0} role="region" aria-label={`Filas de ${table.label}`}>
        <table className="grid" data-testid="grid">
          <thead>
            <tr>
              {table.columns.map((c) => <th key={c.name} scope="col">{c.label}<small>{c.name} · {KIND_LABEL[c.kind]}{c.required ? '' : ' · opcional'}</small></th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const id = String(row[idColumn] ?? '');
              const on = isMain && selected?.record === id;
              return (
                <tr key={id} className={on ? 'picked' : ''} data-record={isMain ? id : undefined}>
                  {table.columns.map((c, k) => {
                    const v = row[c.name];
                    const text = show(v);
                    const cls = v === null || v === undefined || text.startsWith('«»') ? 'null' : '';
                    return k === 0
                      ? <th key={c.name} scope="row">{isMain
                        ? <button type="button" className="cell" onClick={() => select(on && selected?.rule === null ? null : { record: id, rule: null })} aria-pressed={on} data-testid={`trow-${id}`}>{text}</button>
                        : text}</th>
                      : <td key={c.name} className={cls}>{text}</td>;
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <button type="button" className="btn small" disabled={info.page === 0} onClick={() => set({ tablePage: info.page - 1 })}>Anterior</button>
        <span data-testid="table-count">Filas {table.rows.length ? info.from + 1 : 0}–{info.to} de {table.rows.length}</span>
        <button type="button" className="btn small" disabled={info.page >= info.pages - 1} onClick={() => set({ tablePage: info.page + 1 })}>Siguiente</button>
      </div>
    </div>
  );
}
