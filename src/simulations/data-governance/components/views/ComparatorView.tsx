import { fmtInt, list, plural } from '../../content/format';
import { STAGE_REGISTRY } from '../../content/stages';
import { comparatorModel, FIT_GLYPH, FIT_LABEL, TREATMENT_GLYPH, TREATMENT_LABEL, type ComparatorModel } from '../../state/models/comparator';
import { runFor } from '../../state/run';
import { Masked } from '../bits';
import { useGridNav } from './comparator/gridNav';
import '../../styles/views/comparator.css';
import type { StageViewProps } from './types';

/** Fase del motor desde la que el comparador muestra lo entregado (la fase «Entrega»). */
const DELIVERY_PHASE = 5;

/** Lente por columna: lo que la columna admite, para qué finalidad se pidió y cómo se trató. Matriz con flechas. */
/* Las rejillas con foco itinerante son UNA parada de tabulación: el contenedor desplazable no se enfoca (tabIndex -1), solo la celda activa. */
function ColumnLens({ model }: { model: ComparatorModel }) {
  const nav = useGridNav();
  if (model.lens.length === 0) return <p className="muted" data-testid="comparator-columns-none">Esta solicitud no tiene columnas de origen que comparar.</p>;
  return (
    <div className="dg-table-wrap" role="region" aria-label="Lente por columna" tabIndex={-1}>
      <table className="dg-table dg-cmp-grid" role="grid" aria-label="Columnas pedidas, finalidad y tratamiento" data-testid="comparator-columns" ref={nav.ref} onKeyDown={nav.onKeyDown}>
        <thead><tr><th scope="col">Columna</th><th scope="col">Clasificación</th><th scope="col">Finalidad {model.purpose ? <code>{model.purpose}</code> : null}</th><th scope="col">Tratamiento aplicado</th></tr></thead>
        <tbody>
          {model.lens.map((l, r) => (
            <tr key={l.column} data-column={l.column}>
              <th scope="row" {...nav.cell(r, 0)}><code>{l.column}</code></th>
              <td {...nav.cell(r, 1)}>{l.classification}<span className="muted"> · {l.tags.length > 0 ? l.tags.join(', ') : 'sin etiquetas'}</span></td>
              <td {...nav.cell(r, 2)} data-fit={l.fit}><b aria-hidden="true">{FIT_GLYPH[l.fit]}</b> {FIT_LABEL[l.fit]}</td>
              <td {...nav.cell(r, 3)} data-treatment={l.treatment}><b aria-hidden="true">{TREATMENT_GLYPH[l.treatment]}</b> {TREATMENT_LABEL[l.treatment]}<span className="muted"> · {l.detail}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Celda a celda: el original y lo que recibió quien solicitó. Matriz con flechas. */
function CellGrid({ model }: { model: ComparatorModel }) {
  const nav = useGridNav();
  if (model.aligned === null) return <p className="muted" data-testid="comparator-cells-none">Las filas entregadas no se pueden alinear con el origen: se comparan por columna.</p>;
  return (
    <>
      <p className="muted dg-legend" data-testid="comparator-legend">
        <span><b aria-hidden="true">=</b> sin cambio</span> · <span><b aria-hidden="true">≠</b> transformada</span> · <span><b aria-hidden="true">✗</b> eliminada</span>.
        {' '}Alineación por {model.aligned === 'cliente' ? 'identificador de titular' : 'posición de la fila'}.
      </p>
      <div className="dg-table-wrap" role="region" aria-label="Celdas: original frente a protegido" tabIndex={-1}>
        <table className="dg-table dg-cmp-grid dg-cmp-cells" role="grid" aria-label="Original frente a protegido, por celda" data-testid="comparator-cells" ref={nav.ref} onKeyDown={nav.onKeyDown}>
          <thead><tr><th scope="col">Titular</th>{model.rowColumns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>
            {model.rows.map((row, r) => (
              <tr key={row.holder}>
                <th scope="row" {...nav.cell(r, 0)}><code>{row.holder}</code></th>
                {row.cells.map((cell, c) => {
                  const gone = cell.protectedValue === 'eliminada';
                  const glyph = gone ? '✗' : cell.changed ? '≠' : '=';
                  return (
                    <td key={cell.column} {...nav.cell(r, c + 1)} data-changed={cell.changed ? 'true' : 'false'}>
                      <span className="dg-o" title="Valor original">{cell.original}</span>
                      <span className="dg-p"><b aria-hidden="true">{glyph}</b> {gone ? 'eliminada' : cell.protectedValue}<span className="sr-only"> ({gone ? 'eliminada' : cell.changed ? 'transformada' : 'sin cambio'})</span></span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function GroupGrid({ model }: { model: ComparatorModel }) {
  const nav = useGridNav();
  return (
    <div className="dg-table-wrap" role="region" aria-label="Grupos originales y entregados" tabIndex={-1}>
      <table className="dg-table dg-cmp-grid" role="grid" aria-label="Grupos: original frente a entregado" data-testid="comparator-groups" ref={nav.ref} onKeyDown={nav.onKeyDown}>
        <thead><tr><th scope="col">Grupo</th><th scope="col">Titulares</th><th scope="col">Ventas</th><th scope="col">Total</th><th scope="col">Entrega</th></tr></thead>
        <tbody>
          {model.groups.map((g, r) => (
            <tr key={g.key} data-group={g.key} data-delivered={g.delivered ? 'true' : 'false'}>
              <th scope="row" {...nav.cell(r, 0)}>{g.key}</th>
              <td {...nav.cell(r, 1)}>{fmtInt(g.holders)}</td>
              <td {...nav.cell(r, 2)}>{fmtInt(g.sales)}</td>
              <td {...nav.cell(r, 3)}>{fmtInt(g.total)}</td>
              <td {...nav.cell(r, 4)}>{g.delivered ? <><b aria-hidden="true">✓</b> Entregado</> : <><b aria-hidden="true">∅</b> Suprimido</>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Límites de cada técnica, con las cifras de la ejecución. Nunca presenta una técnica como anonimización. */
function Limits({ model }: { model: ComparatorModel }) {
  const items: { id: string; text: string }[] = [];
  for (const m of model.masks) {
    items.push({
      id: `mask-${m.column}`,
      text: `Máscara de «${m.column}» (${m.method}): ${plural(m.transformed, 'celda transformada', 'celdas transformadas')}; de ${fmtInt(m.distinctOriginal)} valores originales distintos quedan ${fmtInt(m.distinctProtected)} protegidos distintos. ${m.distinctProtected === m.distinctOriginal ? 'Cada titular sigue siendo distinguible: enmascarar no es anonimizar.' : 'Aquí la máscara colapsa los valores, pero eso no la vuelve anonimización.'}`,
    });
  }
  if (model.identifiersInClear.length > 0) {
    items.push({ id: 'clear', text: `Siguen en claro: ${list(model.identifiersInClear.map((x) => `${x.column} (${x.tag})`))}. Con ellos y el resto de la fila, quien conozca a un titular puede reidentificarlo aunque otras columnas estén enmascaradas.` });
  }
  for (const p of model.pseudonyms) {
    items.push({
      id: `pseudo-${p.column}`,
      text: `Seudónimo ${p.mode === 'con-clave' ? 'con clave' : 'sin clave'} de «${p.column}»: ${fmtInt(p.distinctProtected)} seudónimos distintos. Un diccionario de ${plural(p.candidates, 'candidato', 'candidatos')} sin la clave revierte ${fmtInt(p.reversed)} de ${fmtInt(p.distinctProtected)}; el mismo campo seudonimizado sin clave se revertiría ${fmtInt(p.reversedIfUnkeyed)} de ${fmtInt(p.candidates)} (I15). Seudonimizar no es anonimizar.`,
    });
  }
  if (model.sort) {
    for (const s of model.sort.columns) {
      items.push({ id: `sort-${s.column}`, text: `Orden por «${s.column}»: se calcula sobre el valor protegido (${plural(s.distinctProtected, 'valor distinto', 'valores distintos')}${s.distinctOriginal !== null ? ` frente a ${fmtInt(s.distinctOriginal)} originales` : ''}); con empates, manda el orden de origen y el orden real no se revela (I19).` });
    }
  }
  if (model.k) {
    const cali = model.k.groups.map((g) => `${g.key} (${plural(g.holders, 'titular', 'titulares')}, ${plural(g.sales, 'venta', 'ventas')})`);
    items.push({
      id: 'k',
      text: `Umbral k = ${fmtInt(model.k.k)}: ${plural(model.k.suppressed, 'grupo suprimido', 'grupos suprimidos')}${cali.length > 0 ? ` — ${list(cali)}` : ''}. El umbral cuenta titulares, no filas; y protege cada respuesta por separado, no la resta entre dos respuestas.`,
    });
  }
  const r = model.reconstruction;
  if (r) {
    items.push({
      id: 'diff',
      text: r.blocked
        ? `Par de consultas ${r.a.id} y ${r.b.id}: la segunda no se entregó, así que no hay diferencia que calcular. El control de diferenciación bloquea la resta, a costa de negar una consulta que por sí sola sería válida.`
        : `Par de consultas ${r.a.id} y ${r.b.id}: ${fmtInt(r.a.total ?? 0)} − ${fmtInt(r.b.total ?? 0)} = ${fmtInt(r.difference ?? 0)}${r.isolated.length === 1 ? `, el importe del titular ${r.isolated[0]}${r.isolatedCity ? ` (${r.isolatedCity})` : ''}` : ''}. Cada respuesta cumple k, y aun así la diferencia aísla a un titular.`,
    });
  }
  return (
    <section className="dg-cmp-sec" aria-labelledby="dg-cmp-limits-h" data-testid="comparator-limits">
      <h4 id="dg-cmp-limits-h">Límites de la técnica</h4>
      {items.length === 0 ? <p className="muted">Sin transformación que medir en esta solicitud.</p> : <ul className="dg-limits">{items.map((x) => <li key={x.id} data-limit={x.id}><b aria-hidden="true">⚠</b> <span className="sr-only">Límite: </span>{x.text}</li>)}</ul>}
      <p className="muted dg-cmp-note">Ninguna de estas transformaciones vuelve anónimo el dato, y el umbral k no basta por sí solo: reducen la exposición, no la eliminan. Las políticas son ficticias.</p>
    </section>
  );
}

function Body({ model, position }: { model: ComparatorModel; position: number }) {
  const delivered = position >= DELIVERY_PHASE;
  return (
    <>
      <section className="dg-cmp-sec" aria-labelledby="dg-cmp-cols-h">
        <h4 id="dg-cmp-cols-h">Columnas: finalidad y tratamiento</h4>
        {position >= 4 ? <ColumnLens key={model.requestId} model={model} /> : <p className="muted">Pendiente: el tratamiento aparece cuando la solicitud llega a la fase «Obligaciones».</p>}
      </section>
      {model.mode === 'denied' && position >= 3 && (
        <p data-testid="comparator-denied" className="dg-cmp-denied"><b aria-hidden="true">–</b> No se entregó ningún dato: no hay celdas que comparar. {model.lens.filter((l) => l.fit === 'no-admitida').length > 0 ? `${list(model.lens.filter((l) => l.fit === 'no-admitida').map((l) => l.column))} no admite${model.lens.filter((l) => l.fit === 'no-admitida').length === 1 ? '' : 'n'} la finalidad ${model.purpose ?? 'declarada'}.` : ''}</p>
      )}
      {model.mode === 'none' && <p className="muted" data-testid="comparator-none">Esta solicitud no entrega filas que comparar.</p>}
      {model.mode === 'rows' && (
        <section className="dg-cmp-sec" aria-labelledby="dg-cmp-cells-h">
          <h4 id="dg-cmp-cells-h">Celdas: original → protegido</h4>
          {delivered ? <CellGrid key={model.requestId} model={model} /> : <p className="muted">Pendiente: lo entregado aparece en la fase «Entrega».</p>}
        </section>
      )}
      {model.mode === 'groups' && (
        <section className="dg-cmp-sec" aria-labelledby="dg-cmp-groups-h">
          <h4 id="dg-cmp-groups-h">Grupos: original → entregado</h4>
          {delivered ? <GroupGrid key={model.requestId} model={model} /> : <p className="muted">Pendiente: lo entregado aparece en la fase «Entrega».</p>}
        </section>
      )}
      {model.mode === 'total' && (
        <section className="dg-cmp-sec" aria-labelledby="dg-cmp-total-h" data-testid="comparator-total">
          <h4 id="dg-cmp-total-h">Totales entregados</h4>
          {delivered ? (
            <div className="dg-table-wrap" role="region" aria-label="Totales entregados" tabIndex={0}>
              <table className="dg-table"><thead><tr>{model.totalColumns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead><tbody>{model.totalRows.map((row, i) => <tr key={i}>{row.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table>
            </div>
          ) : <p className="muted">Pendiente: lo entregado aparece en la fase «Entrega».</p>}
        </section>
      )}
      {(delivered || model.mode === 'denied') && model.mode !== 'none' && <Limits model={model} />}
    </>
  );
}

/**
 * Vista `comparator`: original frente a protegido, por celda. Es la ÚNICA superficie con valores originales: se rotula «vista del
 * gobierno del dato» y se oculta bajo el candado (`locked`) o con su clave. Lee la ejecución congelada; no la recalcula.
 */
export function ComparatorView({ view, hidden, locked }: StageViewProps) {
  const { label } = STAGE_REGISTRY.comparator;
  const title = (
    <header className="dg-cmp-head">
      <h3>{label}</h3>
      <span className="dg-lens" data-testid="comparator-lens"><b aria-hidden="true">◈</b> Vista del gobierno del dato</span>
      <span className="dg-fict" title="Las políticas, los usuarios y los datos de este simulador son ficticios">Políticas ficticias · datos sintéticos</span>
    </header>
  );
  if (locked || hidden.has('comparator:view')) {
    return <div className="dg-cmp" data-testid="comparator-view" data-hidden="true">{title}<Masked what="Valores originales y protegidos" /></div>;
  }
  const model = comparatorModel(runFor(view.variant.scenario), view.variant.request);
  return (
    <div className="dg-cmp" data-testid="comparator-view" data-request={model.requestId}>
      {title}
      <p className="dg-cmp-warn" data-testid="comparator-warning"><b aria-hidden="true">⚠</b> Esta vista muestra valores originales. Quien solicita nunca la ve: lo que recibe está en «Motor de políticas». Solo el gobierno del dato la consulta.</p>
      <Body model={model} position={view.position} />
    </div>
  );
}
