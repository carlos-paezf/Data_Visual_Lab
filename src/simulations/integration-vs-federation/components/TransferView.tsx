import type { PushdownId } from '../content/chapters';
import { aggregationNote, predicateNote, semanticNote } from '../content/conclusions';
import { fmt, fmtMs } from '../content/format';
import { LAB_DISCLAIMER, LAB_SPECS } from '../domain/pushdownLab';
import { aggregateRows, labFor, reductionPct, transferRows } from '../state/explore';
import { semanticFor, type SemanticRow } from '../state/operate';
import { useIvf } from '../state/store';
import type { IvfView } from '../state/view';

const STATE_TEXT: Record<SemanticRow['state'], { glyph: string; text: string }> = {
  coincide: { glyph: '✓', text: 'coincide' }, difiere: { glyph: '≠', text: 'difiere' }, sobra: { glyph: '+', text: 'sobra: la referencia no lo tiene' }, falta: { glyph: '−', text: 'falta' },
};

/**
 * Variante de semántica distinta (capítulo 6): el CRM compara texto sin mayúsculas ni tildes. Resultado por grupo frente a la
 * referencia independiente; la decisión del planificador y la lectura quedan bajo `text:semantic`.
 */
function SemanticCard({ pushdown, label, hidden }: { pushdown: PushdownId; label: string; hidden: ReadonlySet<string> }) {
  const c = semanticFor(pushdown);
  // Con el candado solo se muestran las cifras obtenidas y las de la referencia: «coincide / sobra / no coincide» y la
  // configuración insegura son el veredicto (también sus atributos data-*).
  const verdict = !hidden.has('semantic:verdict');
  return (
    <section className="pl-card wide semantic-card" aria-label="Semántica de comparación" data-testid="semantic-card" {...(verdict ? { 'data-unsafe': c.unsafe ? 'true' : 'false' } : {})}>
      <h3>Semántica de comparación <small>observado: el resultado y la referencia independiente los calcula el dominio</small></h3>
      <dl className="facts-list">
        <div><dt>Comparación del CRM</dt><dd data-testid="semantic-collation">{c.crmCollation === 'ci-ai' ? 'ci-ai: sin distinguir mayúsculas ni tildes' : 'binaria'}</dd></div>
        <div><dt>Ciudades en el CRM</dt><dd>{c.crmCities.map((x) => `${x.customer}: ${x.city}`).join('; ')}</dd></div>
        <div><dt>Filtro delegado al CRM</dt><dd data-testid="semantic-pushed"><i className="glyph" aria-hidden="true">{c.pushedFilter ? '✓' : '✕'}</i> {c.pushedFilter ? 'sí' : 'no: se filtra en el motor federado'}</dd></div>
        {verdict && <div><dt>Configuración</dt><dd>{c.unsafe ? 'insegura (ignoreSemantics): solo para mostrar el error' : 'segura (el planificador comprueba la semántica)'}</dd></div>}
      </dl>
      <div className="rel-wrap">
        <table className="mini counts" data-testid="semantic-table">
          <caption>{verdict ? `Resultado de «${label}» frente a la referencia independiente` : 'Resultado obtenido frente a la referencia independiente'}</caption>
          <thead><tr><th scope="col">Grupo</th><th scope="col">Transacc.</th><th scope="col">Ventas</th><th scope="col">Referencia: transacc.</th><th scope="col">Referencia: ventas</th>{verdict && <th scope="col">Estado</th>}</tr></thead>
          <tbody>
            {c.rows.map((r) => (
              <tr key={r.city} data-group={r.city} {...(verdict ? { 'data-state': r.state } : {})}>
                <th scope="row">{r.city}</th><td>{r.transacciones ?? '—'}</td><td>{r.ventas === null ? '—' : fmt(r.ventas)}</td><td>{r.refTransacciones ?? '—'}</td><td>{r.refVentas === null ? '—' : fmt(r.refVentas)}</td>
                {verdict && <td className="txt"><i className="glyph" aria-hidden="true">{STATE_TEXT[r.state].glyph}</i> {STATE_TEXT[r.state].text}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot><tr data-total="true"><th scope="row">Total</th><td data-testid="semantic-count">{c.total.transacciones}</td><td data-testid="semantic-sales">{fmt(c.total.ventas)}</td><td>{c.refTotal.transacciones}</td><td>{fmt(c.refTotal.ventas)}</td>{verdict && <td className="txt" data-testid="semantic-match" data-match={c.matches ? 'true' : 'false'}><i className="glyph" aria-hidden="true">{c.matches ? '✓' : '✕'}</i> {c.matches ? 'coincide con la referencia' : 'no coincide con la referencia'}</td>}</tr></tfoot>
        </table>
      </div>
      {!hidden.has('text:semantic') && (
        <>
          <p className="diff" data-testid="semantic-note">{semanticNote(c)}</p>
          {c.decisions.length > 0 && <ul className="decision-list" data-testid="semantic-decisions">{c.decisions.map((d) => <li key={d}>{d}</li>)}</ul>}
        </>
      )}
    </section>
  );
}

const pctText =(plain: number, now: number): string => {
  const p = reductionPct(plain, now);
  return p === 0 ? '0 %' : p > 0 ? `−${p} %` : `+${-p} %`;
};

/**
 * Capítulos 6 y 7: explorador de transferencia. Por fuente, filas, columnas y bytes con y sin delegación (los observa el
 * motor con la misma consulta); un laboratorio con la selectividad y las columnas proyectadas (`runLab`); y, en el
 * capítulo 7, qué agregados se pueden delegar como parciales.
 */
export function TransferView({ view, hidden, locked = false }: { view: IvfView; hidden: ReadonlySet<string>; locked?: boolean }) {
  const selectivity = useIvf((s) => s.labSelectivity);
  const columns = useIvf((s) => s.labColumns);
  const set = useIvf((s) => s.set);
  const ch7 = view.chapter.id === 7;
  const semantic = view.variant.shape === 'bogota';
  const rows = transferRows(view.join, view.variant.pushdown, view.variant.shape ?? 'base');
  const lab = labFor(selectivity, columns);
  const total = rows.reduce((a, r) => ({ read: a.read + r.read, plainRows: a.plainRows + r.plainRows, plainBytes: a.plainBytes + r.plainBytes, rows: a.rows + r.rows, bytes: a.bytes + r.bytes }),
    { read: 0, plainRows: 0, plainBytes: 0, rows: 0, bytes: 0 });
  return (
    // Con el candado el id y el rótulo de la variante pueden nombrar la respuesta («Semántica distinta: delegación insegura»).
    <div className="transfer" data-testid="transfer-view" {...(locked ? {} : { 'data-variant': view.variant.id })}>
      <section className="pl-card wide" aria-label="Transferencia por fuente">
        <h3>Transferencia por fuente <small>observado: lo cuenta el motor con la consulta del escenario</small></h3>
        <div className="rel-wrap">
          <table className="mini counts transfer-table" data-testid="transfer-table">
            <caption>{locked ? 'Filas, columnas y bytes que cruzan la red: sin delegación y con la variante elegida' : `Filas, columnas y bytes que cruzan la red: sin delegación y con «${view.variant.label}»`}</caption>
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

      {semantic && !hidden.has('semantic:table') && <SemanticCard pushdown={view.variant.pushdown} label={view.variant.label} hidden={hidden} />}


      {!semantic && !hidden.has('transfer:table') && (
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

      {!semantic && !hidden.has(ch7 ? 'text:aggregation' : 'text:predicate') && (
        <p className="diff wide" data-testid={ch7 ? 'aggregation-note' : 'predicate-note'}>{ch7 ? aggregationNote() : predicateNote(rows, lab)}</p>
      )}
    </div>
  );
}
