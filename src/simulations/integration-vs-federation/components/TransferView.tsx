import { aggregationNote, predicateNote } from '../content/conclusions';
import { fmt, fmtMs } from '../content/format';
import { LAB_DISCLAIMER, LAB_SPECS } from '../domain/pushdownLab';
import { aggregateRows, labFor, reductionPct, transferRows } from '../state/explore';
import { useIvf } from '../state/store';
import type { IvfView } from '../state/view';

const pctText = (plain: number, now: number): string => {
  const p = reductionPct(plain, now);
  return p === 0 ? '0 %' : p > 0 ? `−${p} %` : `+${-p} %`;
};

/**
 * Capítulos 6 y 7: explorador de transferencia. Por fuente, filas, columnas y bytes con y sin delegación (los observa el
 * motor con la misma consulta); un laboratorio con la selectividad y las columnas proyectadas (`runLab`); y, en el
 * capítulo 7, qué agregados se pueden delegar como parciales.
 */
export function TransferView({ view, hidden }: { view: IvfView; hidden: ReadonlySet<string> }) {
  const selectivity = useIvf((s) => s.labSelectivity);
  const columns = useIvf((s) => s.labColumns);
  const set = useIvf((s) => s.set);
  const ch7 = view.chapter.id === 7;
  const rows = transferRows(view.join, view.variant.pushdown, view.variant.shape ?? 'base');
  const lab = labFor(selectivity, columns);
  const total = rows.reduce((a, r) => ({ read: a.read + r.read, plainRows: a.plainRows + r.plainRows, plainBytes: a.plainBytes + r.plainBytes, rows: a.rows + r.rows, bytes: a.bytes + r.bytes }),
    { read: 0, plainRows: 0, plainBytes: 0, rows: 0, bytes: 0 });
  return (
    <div className="transfer" data-testid="transfer-view" data-variant={view.variant.id}>
      <section className="pl-card wide" aria-label="Transferencia por fuente">
        <h3>Transferencia por fuente <small>observado: lo cuenta el motor con la consulta del escenario</small></h3>
        <div className="rel-wrap">
          <table className="mini counts transfer-table" data-testid="transfer-table">
            <caption>Filas, columnas y bytes que cruzan la red: sin delegación y con «{view.variant.label}»</caption>
            <thead>
              <tr><th scope="col">Fuente</th><th scope="col">Filas leídas</th><th scope="col">Filas sin delegar</th><th scope="col">Col. sin delegar</th><th scope="col">Bytes sin delegar</th>
                <th scope="col">Filas ahora</th><th scope="col">Col. ahora</th><th scope="col">Bytes ahora</th><th scope="col">Cambio de bytes</th><th scope="col">Delegado a la fuente</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.source} data-source={r.source}>
                  <th scope="row">{r.name}</th>
                  <td data-testid={`tr-${r.source}-read`}>{fmt(r.read)}</td>
                  <td data-testid={`tr-${r.source}-plain-rows`}>{fmt(r.plainRows)}</td><td>{r.plainColumns}</td><td data-testid={`tr-${r.source}-plain-bytes`}>{fmt(r.plainBytes)} B</td>
                  <td data-testid={`tr-${r.source}-rows`}>{fmt(r.rows)}</td><td>{r.columns}</td><td data-testid={`tr-${r.source}-bytes`}>{fmt(r.bytes)} B</td>
                  <td>{pctText(r.plainBytes, r.bytes)}</td>
                  <td className="txt">{r.pushed.length ? r.pushed.join(', ') : 'nada'}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr data-total="true">
                <th scope="row">Total</th><td>{fmt(total.read)}</td><td data-testid="tr-total-plain-rows">{fmt(total.plainRows)}</td><td />
                <td data-testid="tr-total-plain-bytes">{fmt(total.plainBytes)} B</td><td data-testid="tr-total-rows">{fmt(total.rows)}</td><td />
                <td data-testid="tr-total-bytes">{fmt(total.bytes)} B</td><td>{pctText(total.plainBytes, total.bytes)}</td><td />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>

      {ch7 && (
        <section className="pl-card" aria-label="Agregados delegables">
          <h3>Agregados <small>¿se delegan como parciales?</small></h3>
          <table className="mini agg" data-testid="agg-table">
            <caption>Función de agregación y decisión del planificador con delegación completa</caption>
            <thead><tr><th scope="col">Función</th><th scope="col">Se delega</th>{!hidden.has('text:aggregation') && <th scope="col">Motivo</th>}</tr></thead>
            <tbody>
              {aggregateRows().map((a) => (
                <tr key={a.fn} data-fn={a.fn} data-delegated={a.delegated ? 'true' : 'false'}>
                  <th scope="row">{a.fn.toUpperCase()}({a.column ?? '*'})</th>
                  <td><i className="glyph" aria-hidden="true">{a.delegated ? '✓' : '✕'}</i> {a.delegated ? 'sí' : 'no'}</td>
                  {!hidden.has('text:aggregation') && <td className="txt">{a.reason ?? (a.fn === 'avg' ? 'Se descompone en SUM y COUNT.' : 'Se combina a partir de parciales.')}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {!hidden.has('transfer:table') && (
        <section className="pl-card wide" aria-label="Laboratorio de delegación">
          <h3>Laboratorio <small>{fmt(lab.accepted.records)} registros sintéticos de una fuente simulada</small></h3>
          <div className="lab-controls">
            {ch7 ? (
              <label>Columnas proyectadas: <output data-testid="lab-columns-value">{columns}</output>
                <input type="range" min={LAB_SPECS.projectedColumns.min} max={LAB_SPECS.projectedColumns.max} step={1} value={columns} data-testid="lab-columns"
                  aria-valuetext={`${columns} columnas`} onChange={(e) => set({ labColumns: Number(e.target.value) })} />
              </label>
            ) : (
              <label>Selectividad del filtro: <output data-testid="lab-selectivity-value">{selectivity} %</output>
                <input type="range" min={LAB_SPECS.selectivityPct.min} max={LAB_SPECS.selectivityPct.max} step={1} value={selectivity} data-testid="lab-selectivity"
                  aria-valuetext={`${selectivity} por ciento de filas`} onChange={(e) => set({ labSelectivity: Number(e.target.value) })} />
              </label>
            )}
          </div>
          <div className="rel-wrap"><table className="mini counts lab-table" data-testid="lab-table">
            <caption>Tres planes con la misma consulta (observado y estimado por el modelo)</caption>
            <thead><tr><th scope="col">Plan</th><th scope="col">Filas leídas</th><th scope="col">Filas transferidas</th><th scope="col">Columnas</th><th scope="col">Bytes</th><th scope="col">Cambio</th><th scope="col">Latencia <small>(estimado por el modelo)</small></th></tr></thead>
            <tbody>
              {lab.variants.map((v) => (
                <tr key={v.id} data-variant={v.id}>
                  <th scope="row">{v.label}</th><td>{fmt(v.examined)}</td><td data-testid={`lab-${v.id}-rows`}>{fmt(v.transferred)}</td><td>{v.transferredColumns}</td>
                  <td data-testid={`lab-${v.id}-bytes`}>{fmt(v.bytes)} B</td><td>{v.reductionPct === 0 ? '0 %' : `−${v.reductionPct} %`}</td><td>{fmtMs(v.latencyMs)} ms</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <p className="muted note">{LAB_DISCLAIMER}</p>
        </section>
      )}

      {!hidden.has(ch7 ? 'text:aggregation' : 'text:predicate') && (
        <p className="diff wide" data-testid={ch7 ? 'aggregation-note' : 'predicate-note'}>{ch7 ? aggregationNote() : predicateNote(rows, lab)}</p>
      )}
    </div>
  );
}
