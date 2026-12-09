import { fmtInt } from '../../../content/format';
import { captureOutcome, changeRows, type CaptureOutcome, type CaptureState, type ChangeRow } from '../../../domain/l1-mechanisms';
import { variantTag, type CdcView, type TargetView } from '../../../state/view';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';
import { animClass, MetricStrip, Verdict } from './shared';

const MECH: Readonly<Record<string, { title: string; source: string; adds: string; needs: string }>> = {
  'incremental': { title: 'Polling por cursor', source: 'consulta la tabla ventas con WHERE updated_at > watermark', adds: 'nada en el origen', needs: 'una columna de marca temporal fiable' },
  'trigger': { title: 'Triggers y tabla de cambios', source: 'lee ventas_changes por change_seq; el trigger escribe dentro de la transacción', adds: 'una escritura adicional por sentencia, también en las que luego abortan', needs: 'crear y mantener triggers sobre las tablas de origen' },
  'log-cdc': { title: 'Lectura del log de transacciones', source: 'lee el log desde su checkpoint y emite al ver el COMMIT', adds: 'nada en las sentencias; retiene posiciones del log', needs: 'acceso al log y un conector que lo decodifique' },
};

const CELL: Readonly<Record<CaptureState, { glyph: string; text: (o: CaptureOutcome) => string }>> = {
  future: { glyph: '·', text: () => 'la transacción aún no termina' },
  waiting: { glyph: '◔', text: () => 'terminó; espera la próxima lectura' },
  captured: { glyph: '✓', text: (o) => `capturado (operación ${o.opIndex})` },
  unseen: { glyph: '✕', text: () => 'ninguna lectura posterior lo devolvió' },
  discarded: { glyph: '↯', text: (o) => `leído y descartado al ver el ROLLBACK (operación ${o.opIndex})` },
  'no-trace': { glyph: '∅', text: () => 'sin huella: la fuente no conserva nada de ella' },
};

const rowLabel = (r: ChangeRow, view: CdcView): string => {
  const rec = view.cr.primary.run.log.find((x) => x.lsn === r.lsn);
  const v = r.type === 'DELETE' ? fmtInt(rec?.before?.importe ?? 0) : r.type === 'UPDATE' ? `${fmtInt(rec?.before?.importe ?? 0)} → ${fmtInt(rec?.after?.importe ?? 0)}` : fmtInt(rec?.after?.importe ?? 0);
  return `${r.txId} · ${r.type} ${r.key} · ${v}`;
};

function MatrixCell({ t, row, hidden, reducedMotion, view }: { t: TargetView; row: ChangeRow; hidden: boolean; reducedMotion: boolean; view: CdcView }) {
  const o = captureOutcome(t.run, t.position, { txId: row.txId, key: row.key });
  const c = CELL[o.state];
  const fresh = !reducedMotion && t.primary && view.op !== null && o.opIndex === view.op.index;
  if (hidden) return <td data-testid={`mx-${t.id}-${row.lsn}`}><span className="muted">oculto en evaluación</span></td>;
  return (
    <td data-testid={`mx-${t.id}-${row.lsn}`} data-state={o.state} className={fresh ? animClass(reducedMotion, 'pulse') : ''}>
      <span aria-hidden="true" className="glyph">{c.glyph}</span> {c.text(o)}
    </td>
  );
}

/** Mecanismos: polling, triggers y log frente a cada cambio del origen (un DELETE, una transacción abortada, las demás sentencias). */
export function MechanismsView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  const rows = changeRows(view.cr.primary.run);
  const captureHidden = hidden.has('mechanisms:capture');
  return (
    <>
      <p className="cdc-compare-head" data-testid="mechanisms-head">
        <b>Tres formas de enterarse de un cambio.</b> {locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}. La reproducción sigue a un mecanismo; los otros dos se muestran en el mismo instante virtual.
      </p>
      <div className="cdc-l1-cards cdc-l1-three" data-testid="mechanisms">
        {view.targets.map((t) => {
          const m = MECH[t.strategy];
          return (
            <article className="cdc-l1-card" key={t.id} data-testid={`mech-${t.id}`} data-primary={t.primary} aria-label={t.label}>
              <h3>{m.title}{t.primary ? <span className="cdc-l1-badge"> · sigue la reproducción</span> : null}</h3>
              <dl className="cdc-l1-defs" data-testid={`mech-${t.id}-info`}>
                <div><dt>Fuente</dt><dd>{m.source}</dd></div>
                <div><dt>Agrega al origen</dt><dd>{m.adds}</dd></div>
                <div><dt>Exige</dt><dd>{m.needs}</dd></div>
              </dl>
              <MetricStrip t={t} ids={['transfer.rowsRead', 'source.triggerWrites', 'events.captured', 'target.rows']} />
              <p className="muted" data-testid={`mech-${t.id}-count`}>Destino: {fmtInt(t.count)} filas · {fmtInt(t.sum)} COP</p>
              <Verdict t={t} hidden={hidden.has('compare:divergence')} testId={`mech-${t.id}-verdict`} />
            </article>
          );
        })}
      </div>
      <section className="cdc-l1-matrix" aria-label="Qué captura cada mecanismo ante cada cambio del origen">
        <div className="cdc-recon-scroll" tabIndex={0} role="region" aria-label="Matriz de captura (desplazable)">
          <table className="cdc-table" data-testid="mechanisms-matrix">
            <caption className="sr-only">Resultado de cada mecanismo ante cada sentencia del origen</caption>
            <thead><tr><th scope="col">Cambio en el origen</th>{view.targets.map((t) => <th scope="col" key={t.id}>{MECH[t.strategy].title}</th>)}</tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.lsn} data-tx={r.txId} data-type={r.type}>
                  <th scope="row" className="mono">{rowLabel(r, view)}</th>
                  {view.targets.map((t) => <MatrixCell key={t.id} t={t} row={r} hidden={captureHidden} reducedMotion={reducedMotion} view={view} />)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const mechanismsView: StageViewDef = { id: 'mechanisms', label: 'Mecanismos', hint: 'Polling, triggers y log ante un DELETE, una transacción abortada y las demás sentencias', Component: MechanismsView };
