import { useRef, useState, type KeyboardEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { cellLabel, STATE_GLYPH, STATE_HELP, STATE_LABEL } from '../../content/explain';
import { DIMENSION_LABEL } from '../../domain/metrics';
import { VALIDATION_STATES } from '../../domain/types';
import { MATRIX_FILTERS, PAGE_SIZE, useDq, type MatrixFilter, type Selection } from '../../state/store';
import { cellAt, filterRecords, matrixColumns, paginate, stateAt, type DqView } from '../../state/view';
import { Glyph, STATE_CLASS } from '../format';

const FILTER_LABEL: Record<MatrixFilter, string> = {
  all: 'Todos los registros', incidents: 'Solo con incidencias (✕)', UNKNOWN: 'Con resultados desconocidos (?)', NOT_APPLICABLE: 'Con reglas que no aplican (–)', ERROR: 'Con errores de regla (!)',
};

/** Estado de la interfaz que lee la matriz. Por defecto sale del almacén; se puede inyectar (render estático en pruebas). */
export interface MatrixUi { filter: MatrixFilter; group: boolean; multi: boolean; page: number; selected: Selection | null }

/**
 * Matriz de resultados: filas = registros, columnas = reglas. Cada celda muestra su estado con glifo y nombre
 * accesible; el color solo refuerza. El volumen lógico (todos los registros evaluados) es independiente de lo que
 * se dibuja: como máximo `PAGE_SIZE` filas por página (ARQ4-03).
 */
export function MatrixView({ view, locked, ui }: { view: DqView; locked: boolean; ui?: Partial<MatrixUi> }) {
  const stored = useDq(useShallow((s) => ({ filter: s.filter, group: s.group, multi: s.multi, page: s.page, selected: s.selected })));
  const { filter, group, multi, page, selected } = { ...stored, ...ui };
  const set = useDq((s) => s.set);
  const select = useDq((s) => s.select);
  const ev = view.evaluation;
  const columns = matrixColumns(ev, group);
  const records = filterRecords(ev, view.n, filter);
  const info = paginate(records.length, page);
  const shown = records.slice(info.from, info.to);
  // Resaltar registros con varias incidencias es un resultado derivado: con el candado no se ofrece.
  const multiple = new Set(locked || !multi ? [] : view.summary.multiple);
  const spans = group ? columns.reduce<{ dimension: string; span: number }[]>((acc, c) => {
    const last = acc[acc.length - 1];
    if (last && last.dimension === c.dimension) last.span++; else acc.push({ dimension: c.dimension, span: 1 });
    return acc;
  }, []) : [];
  const incidents = ev.incidents.filter((i) => i.at < view.n);
  const current = view.step?.ruleIndex ?? -1;

  // Navegación por teclado en la cuadrícula: una sola celda en el orden de tabulación; las flechas recorren el resto.
  const [cursor, setCursor] = useState({ r: 0, c: 0 });
  const body = useRef<HTMLTableSectionElement>(null);
  const move = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    const target = e.target as HTMLElement;
    if (!target.matches('.cell-btn')) return;
    const r = Number(target.dataset.r);
    const c = Number(target.dataset.c);
    let nr = r;
    let nc = c;
    if (e.key === 'ArrowRight') nc = Math.min(columns.length - 1, c + 1);
    else if (e.key === 'ArrowLeft') nc = Math.max(0, c - 1);
    else if (e.key === 'ArrowDown') nr = Math.min(shown.length - 1, r + 1);
    else if (e.key === 'ArrowUp') nr = Math.max(0, r - 1);
    else if (e.key === 'Home') nc = 0;
    else if (e.key === 'End') nc = columns.length - 1;
    else return;
    // Las flechas son de la cuadrícula: no deben mover también la reproducción.
    e.preventDefault();
    e.stopPropagation();
    setCursor({ r: nr, c: nc });
    body.current?.querySelector<HTMLElement>(`.cell-btn[data-r="${nr}"][data-c="${nc}"]`)?.focus();
  };
  const cr = Math.min(cursor.r, Math.max(0, shown.length - 1));
  const cc = Math.min(cursor.c, Math.max(0, columns.length - 1));

  // En el laboratorio del generador no hay nada que mostrar hasta la etapa que evalúa las reglas (la segunda).
  if (view.program === 'generator' && view.position < 2) {
    return (
      <div className="matrix-view" data-testid="matrix-view">
        <p className="verdict" role="status" data-testid="matrix-empty">Aún no se han evaluado reglas: avance hasta la etapa «Evaluar con las siete reglas».</p>
      </div>
    );
  }

  return (
    <div className="matrix-view" data-testid="matrix-view">
      <div className="lens-bar">
        <label>Mostrar
          <select value={filter} onChange={(e) => set({ filter: e.target.value as MatrixFilter, page: 0 })} data-testid="matrix-filter">
            {MATRIX_FILTERS.map((f) => <option key={f} value={f}>{FILTER_LABEL[f]}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={group} onChange={(e) => set({ group: e.target.checked })} data-testid="matrix-group" /> Agrupar columnas por dimensión</label>
        {!locked && <label className="check"><input type="checkbox" checked={multi} onChange={(e) => set({ multi: e.target.checked })} data-testid="matrix-multi" /> Resaltar registros con varias incidencias</label>}
      </div>

      <ul className="legend" aria-label="Leyenda de estados" data-testid="legend">
        {VALIDATION_STATES.map((s) => <li key={s} title={STATE_HELP[s]}><Glyph state={s} /> {STATE_LABEL[s]}</li>)}
      </ul>

      {info.truncated && <p className="matrix-note" role="status" data-testid="matrix-notice">Se muestran {shown.length} de {records.length} registros (volumen lógico: {ev.records.length} registros × {ev.rules.length} reglas = {ev.cells.length} celdas evaluadas; solo se dibujan las filas de la página). Página {info.page + 1} de {info.pages}.</p>}
      {!info.truncated && filter !== 'all' && <p className="matrix-note" role="status" data-testid="matrix-notice">Filtro activo: {records.length} de {ev.records.length} registros.</p>}

      <div className="matrix-wrap">
        <table className="matrix" data-testid="matrix">
          <caption className="sr-only">Matriz de resultados: una fila por registro y una columna por regla. Cada celda indica el resultado de la regla sobre el registro.</caption>
          <thead>
            {group && (
              <tr className="dims">
                <td />
                {spans.map((s) => <th key={s.dimension} scope="colgroup" colSpan={s.span}>{DIMENSION_LABEL[s.dimension as keyof typeof DIMENSION_LABEL]}</th>)}
              </tr>
            )}
            <tr>
              <th scope="col" className="corner">Registro</th>
              {columns.map((c) => (
                <th key={c.id} scope="col" className={`${current === c.index ? 'current' : ''} ${selected?.rule === c.id ? 'sel' : ''}`} data-rule={c.id}>
                  <button type="button" className="head-btn" aria-pressed={selected?.rule === c.id && selected.record === null}
                    onClick={() => select(selected?.rule === c.id && selected.record === null ? null : { record: null, rule: c.id })} data-testid={`col-${c.id}`}>
                    {c.id}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body} onKeyDown={move}>
            {shown.map((rid, r) => {
              const i = ev.records.indexOf(rid);
              return (
                <tr key={rid} className={`${selected?.record === rid ? 'sel' : ''} ${multiple.has(rid) ? 'multi' : ''}`} data-record={rid}>
                  <th scope="row">
                    <button type="button" className="head-btn" aria-pressed={selected?.record === rid && selected.rule === null}
                      onClick={() => select(selected?.record === rid && selected.rule === null ? null : { record: rid, rule: null })} data-testid={`row-${rid}`}>
                      {rid}{multiple.has(rid) && <span className="multi-mark"> ×{incidents.filter((x) => x.recordId === rid).length}<span className="sr-only"> incidencias</span></span>}
                    </button>
                  </th>
                  {columns.map((col, c) => {
                    const cell = cellAt(ev, col.index, i);
                    const state = stateAt(cell, view.n);
                    const fresh = cell.at >= view.prev && cell.at < view.n;
                    const on = selected?.record === rid && selected.rule === col.id;
                    return (
                      <td key={col.id} className={`${selected?.rule === col.id ? 'colsel' : ''}`}>
                        <button type="button" className={`cell-btn ${STATE_CLASS[state]} ${fresh ? 'fresh' : ''} ${on ? 'on' : ''}`}
                          tabIndex={r === cr && c === cc ? 0 : -1} data-r={r} data-c={c} data-record={rid} data-rule={col.id} data-state={state} data-fresh={fresh ? 'true' : undefined}
                          aria-label={cellLabel(rid, col.id, state)} aria-pressed={on}
                          onFocus={() => setCursor({ r, c })}
                          onClick={() => select(on ? null : { record: rid, rule: col.id })}>
                          <span aria-hidden="true">{STATE_GLYPH[state]}</span>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={columns.length + 1} className="muted">Ningún registro cumple el filtro en este paso.</td></tr>}
          </tbody>
        </table>
      </div>

      {info.truncated && (
        <div className="pager" data-testid="matrix-pager">
          <button type="button" className="btn small" disabled={info.page === 0} onClick={() => set({ page: info.page - 1 })}>Anterior</button>
          <span>Filas {info.from + 1}–{info.to} de {records.length}</span>
          <button type="button" className="btn small" disabled={info.page >= info.pages - 1} onClick={() => set({ page: info.page + 1 })}>Siguiente</button>
        </div>
      )}

      {ev.records.length > PAGE_SIZE && (
        <table className="mini counts" data-testid="matrix-counts">
          <caption>Recuentos por regla y estado de los {ev.records.length} registros evaluados</caption>
          <thead><tr><th scope="col">Regla</th>{VALIDATION_STATES.map((s) => <th key={s} scope="col">{STATE_GLYPH[s]} {STATE_LABEL[s]}</th>)}</tr></thead>
          <tbody>{view.indicators.map((x) => <tr key={x.ruleId}><th scope="row">{x.ruleId}</th>{VALIDATION_STATES.map((s) => <td key={s}>{x.counts[s]}</td>)}</tr>)}</tbody>
        </table>
      )}

      <details className="incident-list" data-testid="incident-list">
        <summary>Lista textual de incidencias (alternativa a la matriz)</summary>
        {incidents.length === 0 ? <p className="muted">Todavía no hay incidencias en los pasos recorridos.</p> : (
          <ol>
            {incidents.slice(0, PAGE_SIZE).map((i) => (
              <li key={i.id}><b>{i.recordId}</b> incumple <b>{i.ruleId}</b>{locked ? '' : ` — ${i.evidence}`}</li>
            ))}
            {incidents.length > PAGE_SIZE && <li className="muted">Se muestran {PAGE_SIZE} de {incidents.length} incidencias.</li>}
          </ol>
        )}
      </details>
    </div>
  );
}
