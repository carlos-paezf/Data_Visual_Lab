import { fmtInt } from '../../../content/format';
import { cursorSetupOf, originChips } from '../../../domain/l1-incremental';
import { captureOutcome, deleteRecords, type CaptureState, type DeleteRecord } from '../../../domain/l1-mechanisms';
import { variantTag, type CdcView, type TargetView } from '../../../state/view';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';
import { animClass, clockOf, MetricStrip, Verdict } from './shared';

const DETECT: Readonly<Record<CaptureState, string>> = {
  future: 'la transacción aún no termina',
  waiting: 'terminó; la próxima lectura todavía no ocurre',
  captured: 'detectada',
  unseen: 'ninguna lectura posterior la devolvió',
  discarded: 'descartada',
  'no-trace': 'sin huella',
};

function treatment(t: TargetView): { title: string; summary: string; extra: string } {
  const c = t.run.config;
  if (c?.strategy === 'log-cdc') return { title: 'Captura mediante el log', summary: 'el DELETE queda en el log con la imagen anterior de la fila y el conector emite un evento de borrado', extra: 'ninguno en la tabla: usa el log del motor' };
  if (c?.strategy === 'incremental' && c.deleteHandling === 'soft-delete') return { title: 'Borrado lógico', summary: 'la aplicación marca deleted = true y actualiza updated_at en lugar de borrar la fila', extra: 'una columna deleted y filas que nunca se eliminan' };
  if (c?.strategy === 'incremental' && c.deleteHandling === 'tombstone-table') return { title: 'Tabla de eliminados (tombstone)', summary: 'el origen anota la clave eliminada en ventas_deleted, que se consulta con el mismo cursor', extra: 'una tabla auxiliar que crece con cada eliminación' };
  return { title: 'Eliminación física sin tratamiento', summary: 'el DELETE quita la fila: no queda ninguna marca que la consulta por cursor pueda leer', extra: 'ninguno' };
}

function artifactText(t: TargetView, view: CdcView, d: DeleteRecord, committed: boolean): string {
  if (!committed) return 'la transacción del DELETE aún no se confirma';
  const c = t.run.config;
  if (c?.strategy === 'log-cdc') return `registro DELETE en la posición ${d.lsn} con la imagen anterior (${fmtInt(d.beforeImporte)} COP)`;
  const setup = cursorSetupOf(t.run);
  if (!setup) return 'ninguna';
  const chip = originChips(t.run, view.cr.script, clockOf(view.clock, t.run.cut.at), setup, t.state.extractor.watermark).find((x) => x.key === d.key && (x.deleted || x.tombstone));
  if (chip && chip.tombstone) return `fila ${d.key} en ventas_deleted con marca ${fmtInt(chip.updatedAt)}`;
  if (chip) return `fila ${d.key} se conserva con deleted = true y updated_at = ${fmtInt(chip.updatedAt)}${setup.skips.includes(d.txId) ? ' (la aplicación no lo actualizó)' : ''}`;
  return `ninguna: la fila ${d.key} deja de existir en ventas`;
}

function DelCard({ view, t, hidden, reducedMotion }: { view: CdcView; t: TargetView; hidden: ReadonlySet<string>; reducedMotion: boolean }) {
  const tr = treatment(t);
  const dels = deleteRecords(t.run);
  const d = dels[0];
  const lastLsn = t.state.source.lastLsn;
  const committed = d !== undefined && d.commitLsn !== null && d.commitLsn <= lastLsn;
  const out = d ? captureOutcome(t.run, t.position, { txId: d.txId, key: d.key }) : null;
  const inTarget = d ? t.state.target.rows[d.key] : undefined;
  const resultHidden = hidden.has('deletes:result');
  const activeNow = t.primary && view.op !== null && out !== null && out.opIndex === view.op.index;
  const strategyNote = t.run.config?.strategy === 'incremental' && t.run.config.source.appSkipsUpdatedAt.length > 0 ? ' · la aplicación no actualiza updated_at en C103' : '';
  return (
    <article className={`cdc-l1-card ${activeNow ? animClass(reducedMotion, 'pulse') : ''}`} data-testid={`del-${t.id}`} data-primary={t.primary} aria-label={t.label}>
      <h3>{t.label}{t.primary ? <span className="cdc-l1-badge"> · sigue la reproducción</span> : null}</h3>
      <p className="muted cdc-l1-sub">{tr.title}{strategyNote}: {tr.summary}.</p>
      <dl className="cdc-l1-defs">
        <div data-testid={`del-${t.id}-artifact`}><dt>Huella del DELETE en el origen</dt><dd>{d ? hidden.has('deletes:artifact') ? <span className="muted">oculto en evaluación</span> : artifactText(t, view, d, committed) : '—'}</dd></div>
        <div data-testid={`del-${t.id}-detect`}><dt>Lectura que la detecta</dt>
          <dd>{out === null ? '—' : resultHidden ? <span className="muted">oculto en evaluación</span> : <><span aria-hidden="true" className="glyph">{out.state === 'captured' ? '✓' : out.state === 'unseen' ? '✕' : '◔'}</span> {DETECT[out.state]}{out.state === 'captured' ? ` (operación ${out.opIndex})` : ''}</>}</dd></div>
        <div data-testid={`del-${t.id}-target`}><dt>{d ? `Clave ${d.key} en el destino` : 'Clave eliminada en el destino'}</dt>
          <dd>{d === undefined ? '—' : inTarget && inTarget.length > 0 ? <><span aria-hidden="true" className="glyph">＋</span> presente ({fmtInt(Number(inTarget[0].importe))} COP)</> : <><span aria-hidden="true" className="glyph">∅</span> ausente</>}</dd></div>
        <div><dt>Costo adicional</dt><dd>{tr.extra}</dd></div>
      </dl>
      <MetricStrip t={t} ids={['transfer.rowsRead', 'target.rows', 'target.deleted', 'reconcile.diffCOP']} mask={hidden.has('metrics:reconcile')} />
      <Verdict t={t} hidden={resultHidden} testId={`del-${t.id}-verdict`} />
    </article>
  );
}

/** Eliminaciones: qué deja un DELETE en cada tratamiento, qué lectura lo detecta y si la clave sale del destino. */
export function DeletesView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  return (
    <>
      <p className="cdc-compare-head" data-testid="deletes-head">
        <b>Una eliminación física no deja fila que leer.</b> {locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}. Cada tarjeta es un tratamiento del mismo DELETE; la reproducción sigue a uno y los demás se muestran en el mismo instante.
      </p>
      <div className="cdc-l1-cards" data-testid="deletes">
        {view.targets.map((t) => <DelCard key={t.id} view={view} t={t} hidden={hidden} reducedMotion={reducedMotion} />)}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const deletesView: StageViewDef = { id: 'deletes', label: 'Eliminaciones', hint: 'Comparación de destinos según cómo se trata el DELETE: sin tratamiento, borrado lógico, tombstone y log', Component: DeletesView };
