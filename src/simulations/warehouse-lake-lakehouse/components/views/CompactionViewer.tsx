import { fmtInt, NOT_AVAILABLE } from '../../content/format';
import { compactionModel, compareOf, isSmallData, readsOf, type CompactionOp, type CompactionRead, type CompactionTable } from '../../state/models-e-compact';
import type { StorageObject } from '../../state/models-d';
import { Masked, VerdictBadge } from '../bits';
import { STATUS_TEXT } from './StorageExplorer';
import type { StageViewProps } from './types';

const KIND_TEXT: Readonly<Record<string, string>> = { append: 'append', overwrite: 'overwrite', merge: 'merge (upsert)', update: 'UPDATE', delete: 'DELETE', compact: 'compactación' };
const MODE_TEXT: Readonly<Record<string, string>> = { cow: 'Copy-on-Write', mor: 'Merge-on-Read' };
const partitionText = (p: Readonly<Record<string, string>> | null): string => (p ? Object.entries(p).map(([k, v]) => `${k}=${v}`).join(', ') : '—');
const num = (n: number | null | undefined): string => (n === null || n === undefined ? NOT_AVAILABLE : fmtInt(n));

function Counter({ k, label, value, table }: { k: string; label: string; value: number; table: string }) {
  return <div data-testid={`ct-${table}-${k}`} data-value={value}><dt>{label}</dt><dd>{fmtInt(value)}</dd></div>;
}

function FilesTable({ t, limit, hidden }: { t: CompactionTable; limit: number; hidden: ReadonlySet<string> }) {
  if (hidden.has('compaction:files')) return <Masked />;
  if (t.files.length === 0) return <p className="muted" data-testid={`ct-${t.id}-empty`}>La tabla todavía no tiene archivos en el almacén.</p>;
  return (
    <div className="wll-table-wrap" tabIndex={0} role="region" aria-label={`Archivos de ${t.label} (tabla desplazable)`}>
      <table className="wll-table wll-cv-files">
        <thead><tr><th scope="col">Archivo</th><th scope="col">Rol</th><th scope="col">Partición</th><th scope="col">Filas</th><th scope="col">Bytes SIMULADOS</th><th scope="col">Estado</th></tr></thead>
        <tbody>{t.files.map((f: StorageObject) => (
          <tr key={f.path} data-testid={`cf-${f.name}`} data-role={f.role} data-status={f.status} data-small={isSmallData(f, limit) || undefined}>
            <th scope="row"><span className="mono">{f.name}</span></th>
            <td>{f.role === 'delete' ? '▤ borrado' : '▦ datos'}</td>
            <td>{partitionText(f.partition)}</td>
            <td className="num">{f.role === 'delete' ? '—' : fmtInt(f.rows)}</td>
            <td className="num">{fmtInt(f.bytes)}{isSmallData(f, limit) && f.status === 'active' ? ' ▫ pequeño' : ''}</td>
            <td>{STATUS_TEXT[f.status] ?? f.status}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function TableCard({ t, limit, hidden }: { t: CompactionTable; limit: number; hidden: ReadonlySet<string> }) {
  const c = t.count;
  const masked = hidden.has('compaction:files');
  return (
    <article className="wll-cv-card" aria-label={`Tabla ${t.label}`} data-testid={`ct-${t.id}`}>
      <h4>{t.label} <small className="muted">{t.id} · {t.current === null ? 'sin versión publicada' : `versión vigente ${t.current}`}</small></h4>
      {masked ? null : (
        <dl className="wll-cv-counts" aria-label={`Resumen de archivos de ${t.label}`}>
          <Counter table={t.id} k="active-data" label="Archivos de datos activos" value={c.activeData} />
          <Counter table={t.id} k="active-delete" label="Archivos de borrado activos" value={c.activeDelete} />
          <Counter table={t.id} k="small" label="Archivos pequeños (activos)" value={c.small} />
          <Counter table={t.id} k="retained" label="Retenidos (versión anterior)" value={c.retained} />
          <Counter table={t.id} k="orphan" label="Huérfanos" value={c.orphan} />
          <Counter table={t.id} k="candidate" label="Candidatos (en curso)" value={c.candidate} />
          <Counter table={t.id} k="active-bytes" label="Bytes SIMULADOS activos" value={c.activeBytes} />
        </dl>
      )}
      <FilesTable t={t} limit={limit} hidden={hidden} />
    </article>
  );
}

function OpsTable({ ops, hidden }: { ops: readonly CompactionOp[]; hidden: ReadonlySet<string> }) {
  if (hidden.has('compaction:ops')) return <section aria-label="Operaciones de escritura" data-testid="compaction-ops"><h4>Operaciones de escritura</h4><Masked /></section>;
  return (
    <section aria-label="Operaciones de escritura" data-testid="compaction-ops">
      <h4>Operaciones de escritura publicadas o abortadas <small className="muted">bytes SIMULADOS</small></h4>
      {ops.length === 0 ? <p className="muted">Todavía no terminó ninguna escritura: avance la reproducción.</p> : (
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Operaciones de escritura (tabla desplazable)">
          <table className="wll-table">
            <thead><tr><th scope="col">#</th><th scope="col">Operación</th><th scope="col">Estrategia</th><th scope="col">Resultado</th><th scope="col">Archivos añadidos</th><th scope="col">Archivos quitados</th><th scope="col">Archivos de borrado añadidos</th><th scope="col">Bytes escritos</th><th scope="col">Huérfanos</th></tr></thead>
            <tbody>{ops.map((o) => (
              <tr key={o.n} data-testid="op-row" data-status={o.status} data-kind={o.kind} data-orphans={o.orphans}>
                <td className="num">{o.n}</td>
                <th scope="row">{o.label}<small className="muted"> · {KIND_TEXT[o.kind] ?? o.kind}</small></th>
                <td>{MODE_TEXT[o.mode] ?? o.mode}</td>
                <td>{o.status === 'committed' ? `✓ publicada · versión ${num(o.version)}` : `✕ abortada · ${o.reason ?? 'sin motivo'}`}</td>
                <td className="num" data-testid="op-added">{fmtInt(o.filesAdded)}</td><td className="num" data-testid="op-removed">{fmtInt(o.filesRemoved)}</td>
                <td className="num" data-testid="op-delete-added">{fmtInt(o.deleteFilesAdded)}</td><td className="num" data-testid="op-bytes">{fmtInt(o.bytesWritten)}</td>
                <td className="num" data-testid="op-orphans">{fmtInt(o.orphans)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ReadsTable({ reads, hidden }: { reads: readonly CompactionRead[]; hidden: ReadonlySet<string> }) {
  if (hidden.has('compaction:reads')) return <section aria-label="Lecturas" data-testid="compaction-reads"><h4>Lecturas</h4><Masked /></section>;
  return (
    <section aria-label="Lecturas" data-testid="compaction-reads">
      <h4>Lecturas: archivos abiertos y archivos de borrado leídos <small className="muted">bytes SIMULADOS</small></h4>
      {reads.length === 0 ? <p className="muted">Aún no terminó ninguna consulta: avance la reproducción.</p> : (
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Lecturas (tabla desplazable)">
          <table className="wll-table">
            <thead><tr><th scope="col">Consulta</th><th scope="col">Resultado</th><th scope="col">Archivos abiertos</th><th scope="col">Descartados por estadísticas</th><th scope="col">Archivos de borrado leídos</th><th scope="col">Bytes leídos</th><th scope="col">Veredicto del oráculo</th></tr></thead>
            <tbody>{reads.map((r) => (
              <tr key={r.queryId} data-testid="read-row" data-opened={r.filesOpened} data-delete-read={r.deleteFilesRead} data-bytes={r.bytesSimulated}>
                <th scope="row">{r.label}</th>
                <td className="num">{r.total === null ? NOT_AVAILABLE : fmtInt(r.total)}</td>
                <td className="num" data-testid="read-opened">{fmtInt(r.filesOpened)}</td><td className="num">{fmtInt(r.filesSkippedByStats)}</td>
                <td className="num" data-testid="read-delete">{fmtInt(r.deleteFilesRead)}</td><td className="num">{fmtInt(r.bytesSimulated)}</td>
                <td>{r.verdict ? <VerdictBadge kind={r.verdict.kind} reason={r.verdict.kind === 'divergent' ? r.verdict.reason : null} /> : NOT_AVAILABLE}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Capítulo 13: archivos de datos y de borrado con su estado, operaciones de escritura, lecturas y comparación entre estrategias; todo del motor. */
export function CompactionViewer({ view, hidden }: StageViewProps) {
  const model = compactionModel(view.focus.state);
  const reads = readsOf(view);
  const compare = compareOf(model, reads);
  const ops = model.tables.flatMap((t) => t.ops).sort((a, b) => a.n - b.n);
  return (
    <section className="wll-cv" aria-label="Visor de compactación" data-testid="compaction-viewer">
      <p className="wll-sim-label" data-testid="compaction-simulated"><b>Bytes SIMULADOS</b> (anchos fijos de la especificación, sin compresión real). «Archivo pequeño» = menos de {fmtInt(model.smallFileBytes || 0)} bytes SIMULADOS (decisión del escenario).</p>
      {!model.present || model.tables.every((t) => t.files.length === 0) ? <p className="wll-empty" role="status" data-testid="compaction-empty">Todavía no hay archivos de tabla: avance la reproducción.</p> : null}
      <div className="wll-cv-grid">{model.tables.map((t) => <TableCard key={t.id} t={t} limit={model.smallFileBytes} hidden={hidden} />)}</div>
      <OpsTable ops={ops} hidden={hidden} />
      <ReadsTable reads={reads} hidden={hidden} />
      {compare.length > 0 ? (
        <section aria-label="Comparación entre estrategias" data-testid="compaction-compare">
          <h4>Comparación entre estrategias <small className="muted">UPDATE y DELETE acumulados · bytes SIMULADOS</small></h4>
          {hidden.has('compaction:compare') ? <Masked /> : (
            <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Comparación entre estrategias (tabla desplazable)">
              <table className="wll-table">
                <thead><tr><th scope="col">Estrategia</th><th scope="col">Bytes escritos</th><th scope="col">Archivos de datos escritos</th><th scope="col">Archivos de borrado escritos</th><th scope="col">Archivos de borrado activos</th><th scope="col">Última lectura: archivos abiertos</th><th scope="col">Última lectura: archivos de borrado leídos</th></tr></thead>
                <tbody>{compare.map((r) => (
                  <tr key={r.table} data-testid={`cmp-${r.table}`} data-bytes={r.bytesWritten} data-delete-files={r.deleteFilesWritten} data-delete-read={r.lastRead?.deleteFilesRead ?? undefined}>
                    <th scope="row">{r.label}</th><td className="num">{fmtInt(r.bytesWritten)}</td><td className="num">{fmtInt(r.dataFilesWritten)}</td><td className="num">{fmtInt(r.deleteFilesWritten)}</td><td className="num">{fmtInt(r.activeDelete)}</td>
                    <td className="num">{num(r.lastRead?.filesOpened)}</td><td className="num">{num(r.lastRead?.deleteFilesRead)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </section>
  );
}
