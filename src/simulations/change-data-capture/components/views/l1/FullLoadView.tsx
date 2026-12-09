import { fmtInt } from '../../../content/format';
import { loadTraces, publicationPhase, type LoadMode, type LoadTrace, type PublicationPhase } from '../../../domain/l1-fullload';
import { expectedAt } from '../../../state/scenario';
import { variantTag, type CdcView, type TargetView } from '../../../state/view';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';
import { animClass, MetricStrip, MiniTable, Verdict } from './shared';

const MODE_TEXT: Readonly<Record<LoadMode, string>> = {
  'atomic-replace': 'reemplazo atómico: se escribe una tabla temporal y se publica en un solo paso',
  append: 'añadir: cada carga se inserta a continuación de lo ya publicado',
  'truncate-insert': 'vaciar e insertar: se vacía la tabla publicada y se insertan las filas una a una',
};

const PHASE: Readonly<Record<PublicationPhase, { glyph: string; text: (m: number, n: number) => string }>> = {
  none: { glyph: '○', text: () => 'sin cargas todavía' },
  'old-intact': { glyph: '▣', text: () => 'la tabla publicada no cambia mientras se lee: la carga va a la tabla temporal' },
  'empty-window': { glyph: '∅', text: () => 'vaciada: quien consulte ahora la tabla publicada ve cero filas' },
  'partial-live': { glyph: '◐', text: (m, n) => `parcial: ${m} de ${n} filas publicadas; quien consulte ahora ve un estado intermedio` },
  complete: { glyph: '✓', text: () => 'completa: coincide con la lectura consistente de la última carga' },
  duplicated: { glyph: '⧉', text: () => 'con claves repetidas: la última carga se añadió a lo que ya estaba publicado' },
  'failed-discarded': { glyph: '✕', text: () => 'carga fallida: la tabla temporal se descartó y sigue publicado lo anterior' },
  'failed-partial': { glyph: '◐', text: (m, n) => `carga fallida: quedó publicado un estado parcial (${m} de ${n} filas)` },
};

function traceText(t: LoadTrace, hidden: boolean): string {
  const head = `Carga ${t.index}: lectura consistente al corte ${fmtInt(t.asOf)} ms, ${t.totalRows} filas`;
  if (hidden) return `${head} · ${t.state === 'reading' ? 'en curso' : 'terminada'}`;
  if (t.state === 'failed') return `${head} · falló tras ${t.failedAfter} filas`;
  if (t.state === 'reading') return `${head} · leyendo (${t.readKeys.length}/${t.totalRows})`;
  return `${head} · ${t.published ? 'publicada' : 'leída'}${t.mode === 'truncate-insert' ? ' (inserciones directas)' : ''}`;
}

function LoadCard({ view, t, hidden, reducedMotion }: { view: CdcView; t: TargetView; hidden: ReadonlySet<string>; reducedMotion: boolean }) {
  const traces = loadTraces(t.run, t.position);
  const cur = traces[traces.length - 1];
  const phase = publicationPhase(t.run, t.position);
  const statusHidden = hidden.has('fullload:status');
  const tablesHidden = hidden.has('fullload:tables');
  const oracle = cur ? expectedAt(view.cr.script, cur.asOf) : {};
  const op = t.primary ? view.op : null;
  const stagedKeys = cur && cur.mode !== 'truncate-insert' && !cur.published && cur.state !== 'failed' ? cur.readKeys : [];
  const discarded = cur && cur.mode !== 'truncate-insert' && cur.state === 'failed' ? cur.readKeys : [];
  const staged = (stagedKeys.length > 0 ? stagedKeys : discarded).map((k) => ({ key: k, cliente: oracle[k]?.cliente ?? null, importe: oracle[k]?.importe ?? null, mark: 'none' }));
  const lastKey = op && op.actor === 'snapshot' && op.kind === 'row' ? (op.refs.key as string) : null;
  const published = t.rows.map((r) => ({ key: r.key, cliente: r.cliente, importe: r.importe, copies: r.copies, mark: r.mark }));
  const p = PHASE[phase];
  const progress = cur ? `${cur.readKeys.length} de ${cur.totalRows} filas leídas` : 'sin lectura todavía';
  const swapNow = !reducedMotion && op !== null && op.actor === 'target' && (op.codeRef === 'sql.fullload.swap' || op.kind === 'truncate');
  return (
    <article className="cdc-l1-card" data-testid={`fl-${t.id}`} data-phase={statusHidden ? undefined : phase} aria-label={t.label}>
      <h3>{t.label}</h3>
      <p className="muted cdc-l1-sub">{cur ? MODE_TEXT[cur.mode] : MODE_TEXT[(t.run.config?.strategy === 'full-load' ? t.run.config.writeMode : 'atomic-replace')]}</p>
      <p className="cdc-l1-status" data-testid={`fl-${t.id}-status`} data-kind={statusHidden ? 'hidden' : phase}>
        <b>Estado de la publicación.</b> {statusHidden ? <span className="muted">oculto en evaluación</span> : <><span aria-hidden="true" className="glyph">{p.glyph}</span> {p.text(published.filter((r) => r.mark !== 'removed').length, cur?.totalRows ?? 0)}</>}
      </p>
      {tablesHidden ? <p className="muted">Tablas ocultas en evaluación.</p> : (
        <div className="cdc-l1-panels">
          <section className="cdc-l1-panel" aria-label="Lectura consistente del origen">
            <h4>Lectura consistente</h4>
            <p className="muted" data-testid={`fl-${t.id}-progress`}>{cur ? `al corte ${fmtInt(cur.asOf)} ms · ` : ''}{progress}</p>
            <div className="cdc-l1-bar" role="img" aria-label={progress}>
              <span style={{ width: `${cur && cur.totalRows > 0 ? Math.round((100 * cur.readKeys.length) / cur.totalRows) : 0}%` }} className={animClass(reducedMotion, 'grow')} key={`${t.position}-bar`} />
            </div>
            <p className="mono cdc-l1-keys">{cur && cur.readKeys.length > 0 ? cur.readKeys.join(' ') : '—'}</p>
          </section>
          <section className="cdc-l1-panel" aria-label="Tabla temporal">
            <h4>Tabla temporal <span className="mono">ventas_tmp</span></h4>
            {cur && cur.mode === 'truncate-insert' ? <p className="muted">No hay tabla temporal: las filas se insertan directamente en la publicada.</p>
              : <>
                <MiniTable caption={`Tabla temporal de ${t.label}`} rows={staged.map((r) => ({ ...r, mark: r.key === lastKey ? 'new' : 'none' }))} empty={cur && cur.published ? 'publicada: ya no existe como tabla aparte' : 'sin filas todavía'} testId={`fl-${t.id}-staged`} />
                {discarded.length > 0 && !statusHidden && <p className="cdc-l1-note"><span aria-hidden="true">✕</span> descartada: sus {discarded.length} filas no se publican</p>}
              </>}
          </section>
          <section className={`cdc-l1-panel cdc-l1-published ${swapNow ? animClass(reducedMotion, 'swap') : ''}`} key={`pub-${t.position}`} aria-label="Tabla publicada">
            <h4>Tabla publicada <span className="mono">ventas_replica</span></h4>
            <MiniTable caption={`Tabla publicada de ${t.label}`} rows={published} empty="vacía" testId={`fl-${t.id}-published`} />
            <p className="muted" data-testid={`fl-${t.id}-count`}>{fmtInt(t.count)} filas · {fmtInt(t.sum)} COP</p>
          </section>
        </div>
      )}
      <ol className="cdc-l1-loads" aria-label="Intentos de carga">
        {traces.length === 0 && <li className="muted">Ninguna carga iniciada.</li>}
        {traces.map((x) => <li key={x.index} data-testid={`fl-${t.id}-load-${x.index}`} data-state={statusHidden ? undefined : x.state}>{traceText(x, statusHidden)}</li>)}
      </ol>
      <MetricStrip t={t} ids={['transfer.rowsRead', 'target.rows', 'target.inserted', 'target.deleted', 'reconcile.diffCOP']} mask={hidden.has('metrics:reconcile')} />
      <Verdict t={t} hidden={hidden.has('compare:divergence')} testId={`fl-${t.id}-verdict`} />
    </article>
  );
}

/** Full Load: lectura consistente, tabla temporal, tabla publicada y fallo a mitad de la carga, por forma de escritura. */
export function FullLoadView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  return (
    <>
      <p className="cdc-compare-head" data-testid="fullload-head">
        <b>La carga completa vuelve a leer toda la tabla.</b> {locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}. Se compara qué ve quien consulte la tabla publicada mientras la carga avanza y cuando termina o falla.
      </p>
      <div className="cdc-l1-cards" data-testid="fullload">
        {view.targets.map((t) => <LoadCard key={t.id} view={view} t={t} hidden={hidden} reducedMotion={reducedMotion} />)}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const fullLoadView: StageViewDef = { id: 'fullload', label: 'Full Load', hint: 'Lectura consistente, tabla temporal y tabla publicada de la carga completa', Component: FullLoadView };
