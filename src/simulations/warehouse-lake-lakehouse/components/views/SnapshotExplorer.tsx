import { fmtInt, NOT_AVAILABLE } from '../../content/format';
import { readsAt, snapshotModel, type SnapRead, type SnapVersion, type VersionState } from '../../state/models-e-snap';
import { VerdictBadge, Masked } from '../bits';
import { STATUS_TEXT } from './StorageExplorer';
import type { StageViewProps } from './types';

export const SNAP_SIM_LABEL = 'Bytes SIMULADOS (tamaños declarados, sin codificación real) y reloj lógico: ninguna cifra de esta vista es una medición.';
export const NO_VERSIONS_TEXT = 'Este perfil (Lake sin formato de tabla) no tiene versiones: no hay puntero de versión, manifiestos ni historial. Lo que se lista en la carpeta es lo único que existe ahora.';

export const VERSION_STATE_TEXT: Readonly<Record<VersionState, string>> = {
  current: '● vigente', retained: '◐ retenida (consultable)', expired: '✕ expirada (no consultable)', lost: '✕ perdida con el almacén',
};
const OPERATION_TEXT: Readonly<Record<string, string>> = {
  create: 'creación de la tabla (vacía)', append: 'añadir filas (append)', update: 'actualizar (update)', delete: 'eliminar (delete)', merge: 'upsert (merge)',
  rollback: 'rollback', schema: 'cambio de esquema', compact: 'compactación', overwrite: 'sobrescribir (overwrite)',
};
const FILE_STATUS_TEXT: Readonly<Record<string, string>> = { ...STATUS_TEXT, deleted: '✕ eliminado (ya no está en el almacén)', lost: '✕ perdido con el almacén' };
const operationText = (v: SnapVersion): string => {
  if (v.operation === null) return 'sin metadatos (expirada)';
  const base = OPERATION_TEXT[v.operation] ?? v.operation;
  return v.operation === 'rollback' && v.restoredFrom !== null ? `${base}: manifiesto de la versión ${fmtInt(v.restoredFrom)}` : base;
};
const requestedText = (r: SnapRead): string => (r.requested === 'current' ? 'vigente' : `versión ${fmtInt(r.requested)}`);

/** Texto del resultado de una lectura: lo que entregó el motor, o el motivo de que no esté disponible (nunca 0). */
export function readResultText(r: SnapRead): string {
  if (r.outcome === 'unavailable') return `no disponible (${r.reason ?? 'sin motivo'}): ${r.detail ?? ''}`.trim();
  if (r.outcome === 'error') return `error controlado: ${r.detail ?? 'sin detalle'}`;
  if (r.resultRows.length === 0) return 'sin filas';
  if (r.total !== null) return fmtInt(r.total);
  return r.resultRows.map((row) => r.columns.map((c) => { const x = row[c]; return x === null || x === undefined ? 'sin valor' : typeof x === 'number' ? fmtInt(x) : String(x); }).join(' ')).join(' · ');
}

const Section = ({ id, title, hiddenKey, hidden, children, testId }: { id: string; title: string; hiddenKey: string; hidden: ReadonlySet<string>; children: React.ReactNode; testId: string }) => (
  <section aria-labelledby={id} data-testid={testId} className="wll-snap-block">
    <h4 id={id}>{title}</h4>
    {hidden.has(hiddenKey) ? <Masked /> : children}
  </section>
);

/** Capítulo 12: línea de versiones, manifiestos, archivos y lecturas por versión del motor (nada recalculado). */
export function SnapshotExplorer({ view, hidden }: StageViewProps) {
  const m = snapshotModel(view.focus.state);
  const reads = readsAt(view.focus.run, view.position);
  const cur = m.counts.current;
  return (
    <section className="wll-snap" aria-label="Explorador de snapshots" data-testid="snapshot-explorer">
      <p className="wll-sim-label" data-testid="snap-simulated"><b>{SNAP_SIM_LABEL}</b></p>
      <Section id="snap-h-timeline" title="Línea de versiones" hiddenKey="snap:timeline" hidden={hidden} testId="snap-timeline">
        {!m.versioned ? (
          <p className="wll-empty" role="status" data-testid="snap-no-versions">{NO_VERSIONS_TEXT}</p>
        ) : (
          <>
            <p data-testid="snap-summary">
              Vigente: <b data-testid="snap-current" data-value={cur ?? undefined}>{cur === null ? NOT_AVAILABLE : `versión ${fmtInt(cur)}`}</b> ·
              {' '}retenidas: <b data-testid="snap-count-retained" data-value={m.counts.retained}>{fmtInt(m.counts.retained)}</b> ·
              {' '}expiradas: <b data-testid="snap-count-expired" data-value={m.counts.expired}>{fmtInt(m.counts.expired)}</b>{m.storeLost ? <> · perdidas con el almacén: <b data-testid="snap-count-lost" data-value={m.counts.lost}>{fmtInt(m.counts.lost)}</b></> : null}
            </p>
            <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Línea de versiones (tabla desplazable)">
              <table className="wll-table wll-snap-table">
                <thead><tr><th scope="col">Versión</th><th scope="col">Estado</th><th scope="col">Operación</th><th scope="col">Padre</th><th scope="col">Esquema</th><th scope="col">Filas</th></tr></thead>
                <tbody>{m.versions.map((v) => (
                  <tr key={v.id} data-testid="snap-version-row" data-version={v.id} data-state={v.state} data-current={v.state === 'current' || undefined} data-parent={v.parent ?? undefined} data-restored-from={v.restoredFrom ?? undefined}>
                    <th scope="row">V{fmtInt(v.id)}</th>
                    <td>{VERSION_STATE_TEXT[v.state]}</td>
                    <td>{operationText(v)}</td>
                    <td className="num">{v.parent === null ? '—' : `V${fmtInt(v.parent)}`}</td>
                    <td className="num">{v.schemaId === null ? '—' : fmtInt(v.schemaId)}</td>
                    <td className="num">{v.rows === null ? NOT_AVAILABLE : fmtInt(v.rows)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </>
        )}
      </Section>
      <Section id="snap-h-reads" title="Lecturas por versión: qué versión leyó cada consulta" hiddenKey="snap:reads" hidden={hidden} testId="snap-reads">
        {reads.length === 0 ? <p className="muted" data-testid="snap-reads-empty">Aún no se ejecutó ninguna consulta: avance la reproducción.</p> : (
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Lecturas por versión (tabla desplazable)">
            <table className="wll-table wll-snap-table">
              <thead><tr><th scope="col">Consulta</th><th scope="col">Pidió</th><th scope="col">Leyó</th><th scope="col">Resultado</th><th scope="col">Veredicto del oráculo</th></tr></thead>
              <tbody>{reads.map((r) => (
                <tr key={r.queryId} data-testid="snap-read-row" data-outcome={r.outcome} data-requested={r.requested} data-read={r.readVersion ?? undefined} data-total={r.total ?? undefined} data-verdict={r.verdict?.kind}>
                  <th scope="row">{r.label}</th>
                  <td>{requestedText(r)}</td>
                  <td>{r.readVersion === null ? NOT_AVAILABLE : `versión ${fmtInt(r.readVersion)}`}</td>
                  <td data-testid="snap-read-result">{readResultText(r)}</td>
                  <td>{r.verdict ? <VerdictBadge kind={r.verdict.kind} reason={r.verdict.kind === 'divergent' ? r.verdict.reason : null} /> : 'aún sin comparar'}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Section>
      <Section id="snap-h-files" title="Archivos del almacén y su estado" hiddenKey="snap:files" hidden={hidden} testId="snap-files">
        {m.files.length === 0 ? <p className="muted" data-testid="snap-files-empty">{m.storeLost ? 'El almacén está vacío: se perdió con todas sus versiones.' : 'Aún no hay archivos en el almacén.'}</p> : (
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Archivos del almacén (tabla desplazable)">
            <table className="wll-table wll-snap-table">
              <thead><tr><th scope="col">Archivo</th><th scope="col">Estado</th><th scope="col">Filas</th><th scope="col">Bytes SIMULADOS</th></tr></thead>
              <tbody>{m.files.map((f) => (
                <tr key={f.path} data-testid="snap-file-row" data-status={f.status} data-path={f.path}>
                  <th scope="row">{f.name}</th><td>{FILE_STATUS_TEXT[f.status] ?? f.status}</td>
                  <td className="num">{f.rows === null ? '—' : fmtInt(f.rows)}</td><td className="num">{f.bytes === null ? '—' : fmtInt(f.bytes)}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Section>
      {m.versioned ? (
        <Section id="snap-h-manifest" title="Manifiesto de cada versión (qué archivos referencia)" hiddenKey="snap:manifest" hidden={hidden} testId="snap-manifest">
          {m.files.length === 0 ? <p className="muted">Sin archivos que referenciar.</p> : (
            <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Manifiesto de cada versión (tabla desplazable)">
              <table className="wll-table wll-snap-matrix">
                <thead><tr><th scope="col">Archivo</th>{m.versions.map((v) => <th key={v.id} scope="col" className="num">V{fmtInt(v.id)}</th>)}</tr></thead>
                <tbody>{m.files.map((f) => (
                  <tr key={f.path}>
                    <th scope="row">{f.name}</th>
                    {m.versions.map((v) => {
                      const ref = v.paths === null ? 'unknown' : v.paths.includes(f.path) ? 'yes' : 'no';
                      return (
                        <td key={v.id} className="num" data-testid="snap-cell" data-file={f.name} data-version={v.id} data-ref={ref}>
                          <span aria-hidden="true">{ref === 'yes' ? '●' : ref === 'no' ? '○' : '—'}</span>
                          <span className="sr-only">{ref === 'yes' ? 'referenciado' : ref === 'no' ? 'no referenciado' : 'sin manifiesto'}</span>
                        </td>
                      );
                    })}
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <p className="muted"><small>● la versión referencia el archivo · ○ no lo referencia · — la versión ya no tiene manifiesto (expiró o se perdió).</small></p>
        </Section>
      ) : null}
      <Section id="snap-h-schema" title="Esquemas de la tabla" hiddenKey="snap:schema" hidden={hidden} testId="snap-schema">
        {m.schemas.length === 0 ? <p className="muted" data-testid="snap-schema-empty">Sin metadatos de tabla: no hay esquema de tabla ni versiones que lo usen.</p> : (
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Esquemas de la tabla (tabla desplazable)">
            <table className="wll-table wll-snap-table">
              <thead><tr><th scope="col">Esquema</th><th scope="col">Campos (identificador = nombre: tipo)</th></tr></thead>
              <tbody>{m.schemas.filter((s) => s.fields.length > 0).map((s) => (
                <tr key={s.id} data-testid="snap-schema-row" data-schema={s.id}>
                  <th scope="row">{fmtInt(s.id)}{s.id === m.meta.currentSchemaId ? ' · vigente' : ''}</th>
                  <td>{s.fields.map((f) => `${f.id} = ${f.name}: ${f.type}`).join(' · ')}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Section>
    </section>
  );
}
