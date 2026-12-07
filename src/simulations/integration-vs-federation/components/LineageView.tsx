import { lineageNote } from '../content/conclusions';
import { fmt, fmtValue, LOCATION_LABEL, plural } from '../content/format';
import type { Location } from '../domain/types';
import { LINEAGE_COLUMNS, LINEAGE_GROUPS, LINEAGE_SCENARIOS, lineageFor } from '../state/govern';
import { useIvf } from '../state/store';
import type { IvfView } from '../state/view';

const secs = (ms: number): string => `${String(ms / 1000).replace('.', ',')} s`;

/**
 * Capítulo 14: gobernanza y linaje. Se elige una cifra del resultado (un grupo y una columna) y `lineageOf` la rastrea hasta
 * los registros de origen (procedencia), los operadores que los transformaron (ejecución) y las versiones leídas (versión).
 * El linaje se reconstruye desde las versiones registradas en la ejecución, no desde el estado actual de las fuentes.
 */
export function LineageView({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const group = useIvf((s) => s.lineageGroup);
  const column = useIvf((s) => s.lineageColumn);
  const scenario = useIvf((s) => s.lineageScenario);
  const set = useIvf((s) => s.set);
  const res = lineageFor(view.strategy, view.join, scenario, group);
  const x = res.lineage;
  const chosen = LINEAGE_COLUMNS.find((c) => c.id === column) ?? LINEAGE_COLUMNS[1];
  return (
    <div className="lineage operate" data-testid="lineage-view" data-strategy={view.strategy} data-scenario={scenario}>
      <div className="join-controls" role="group" aria-label="Cifra y estado de las fuentes">
        <label>Grupo <select value={group} data-testid="lin-group" onChange={(e) => set({ lineageGroup: e.target.value })}>
          {LINEAGE_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
        </select></label>
        <div className="segmented" role="group" aria-label="Columna">
          {LINEAGE_COLUMNS.map((c) => (
            <button key={c.id} type="button" className={column === c.id ? 'on' : ''} aria-pressed={column === c.id} data-testid={`lin-col-${c.id}`} onClick={() => set({ lineageColumn: c.id })}>{c.label}</button>
          ))}
        </div>
        <label>Estado de las fuentes <select value={scenario} data-testid="lin-scenario" onChange={(e) => set({ lineageScenario: e.target.value as 'base' | 'cambio' })}>
          {LINEAGE_SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select></label>
      </div>

      {!hidden.has('lineage:value') && (
        <section className="pl-card" aria-label="Cifra elegida" data-testid="lin-value">
          <h3>Cifra elegida <small>{view.strategy === 'federation' ? 'federación' : 'integración'} · {view.join === 'left' ? 'LEFT' : 'INNER'} JOIN</small></h3>
          {x.value
            ? (
              <dl className="facts">
                <div><dt>Grupo</dt><dd data-testid="lin-group-value">{String(x.group)}</dd></div>
                <div><dt>{chosen.label} <small>(elegida)</small></dt><dd data-testid="lin-cell">{fmt(Number(chosen.id === 'ventas' ? x.value.ventas : x.value.transacciones))}</dd></div>
                <div><dt>Transacciones</dt><dd data-testid="lin-cell-count">{fmt(Number(x.value.transacciones))}</dd></div>
                <div><dt>Ventas</dt><dd data-testid="lin-cell-sales">{fmt(Number(x.value.ventas))}</dd></div>
              </dl>
            )
            : <p className="join-error" data-testid="lin-absent"><i className="glyph" aria-hidden="true">⊘</i> El grupo «{group}» no aparece en el resultado de esta ejecución (con INNER JOIN no hay grupo sin correspondencia).</p>}
          <p className="status-line" data-testid="lin-reconstructs" data-ok={x.reconstructs ? 'true' : 'false'} data-status={x.reconstructs ? 'complete' : 'failed'}>
            <i className="glyph" aria-hidden="true">{x.reconstructs ? '✓' : '✕'}</i> <b>{x.reconstructs ? 'Se reconstruye' : 'No se reconstruye'}</b> <span className="muted">suma de importes {fmt(res.sum)} · {plural(x.provenance.length, 'registro', 'registros')}</span>
          </p>
          <p className="muted">Instante de evaluación: t = {secs(x.evaluatedAt)} (reloj simulado).</p>
        </section>
      )}

      {!hidden.has('lineage:versions') && (
        <section className="pl-card" aria-label="Versiones leídas" data-testid="lin-versions">
          <h3>Versiones <small>lo que se leyó en la ejecución</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="lin-versions-table">
              <caption>Versión, lectura y modificación de cada tabla</caption>
              <thead><tr><th scope="col">Tabla</th><th scope="col">Versión leída</th><th scope="col">Modificada en</th><th scope="col">Leída en</th></tr></thead>
              <tbody>{x.versions.map((v) => <tr key={v.table} data-table={v.table}><th scope="row">{v.table}</th><td>v{v.version}</td><td>{secs(v.modifiedAt)}</td><td>{secs(v.readAt)}</td></tr>)}</tbody>
            </table>
          </div>
          {x.excluded.length > 0 && <p className="muted">Fuentes ausentes: {x.excluded.join(', ')}.</p>}
        </section>
      )}

      {!hidden.has('lineage:provenance') && (
        <section className="pl-card wide" aria-label="Procedencia" data-testid="lin-provenance">
          <h3>Procedencia <small>registros de origen que contribuyen</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="lin-provenance-table">
              <caption>Registros de hechos y fila de la dimensión con la que se emparejaron</caption>
              <thead><tr><th scope="col">Registro</th><th scope="col">Fuente y tabla</th><th scope="col">Versión</th><th scope="col">Cliente</th><th scope="col">Importe</th><th scope="col">Fila de la dimensión</th><th scope="col">Versión de la dimensión</th></tr></thead>
              <tbody>
                {x.provenance.map((c) => (
                  <tr key={`${c.source}${c.key}`} data-record={c.key}>
                    <th scope="row">{c.key}</th><td className="txt">{c.source}.{c.table}</td><td>v{c.version}</td><td className="txt">{fmtValue(c.customer)}</td><td>{fmtValue(c.amount)}</td>
                    <td className="txt">{c.dimKey ?? 'ninguna'}</td><td>{c.dimVersion === null ? '—' : `v${c.dimVersion}`}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th scope="row">Total</th><td colSpan={3}>{plural(x.provenance.length, 'registro', 'registros')}</td><td data-testid="lin-sum">{fmt(res.sum)}</td><td colSpan={2} /></tr></tfoot>
            </table>
          </div>
        </section>
      )}

      {!hidden.has('lineage:execution') && (
        <section className="pl-card wide" aria-label="Ejecución" data-testid="lin-execution">
          <h3>Ejecución <small>operadores que transformaron los registros</small></h3>
          <div className="rel-wrap">
            <table className="mini" data-testid="lin-execution-table">
              <caption>Operadores del plan que intervienen, en orden de ejecución</caption>
              <thead><tr><th scope="col">Operador</th><th scope="col">Descripción</th><th scope="col">Dónde corrió</th><th scope="col">Delegado</th></tr></thead>
              <tbody>
                {x.execution.map((e) => (
                  <tr key={e.node} data-op={e.op}>
                    <th scope="row">{e.node}</th><td className="txt">{e.label}</td><td className="txt">{LOCATION_LABEL[e.location as Location] ?? e.location}</td>
                    <td className="txt"><i className="glyph" aria-hidden="true">{e.pushed ? '◆' : '·'}</i> {e.pushed ? 'sí' : 'no'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {!hidden.has('text:lineage') && <p className="diff wide" data-testid="lineage-note">{lineageNote(res, chosen.id, scenario)}</p>}
    </div>
  );
}
