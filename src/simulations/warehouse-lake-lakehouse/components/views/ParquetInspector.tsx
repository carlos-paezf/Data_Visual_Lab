import { useState } from 'react';
import type { Json } from '../../domain';
import { fmtInt, NOT_AVAILABLE } from '../../content/format';
import { storageObjects, type GroupModel } from '../../state/models-d';
import { Masked } from '../bits';
import type { StageViewProps } from './types';

export const PARQUET_SIM_LABEL = 'bytes SIMULADOS (no hay codificación binaria ni compresión real)';

const val = (v: Json | undefined): string => (v === null || v === undefined ? NOT_AVAILABLE : typeof v === 'number' ? fmtInt(v) : String(v));

function GroupStats({ group, hidden }: { group: GroupModel; hidden: ReadonlySet<string> }) {
  if (hidden.has('parquet:stats')) return <section aria-label="Estadísticas del grupo" data-testid="parquet-stats"><h4>Estadísticas del grupo</h4><Masked /></section>;
  return (
    <section aria-label="Estadísticas del grupo" data-testid="parquet-stats">
      <h4>Estadísticas del grupo <small className="muted">· {group.id}</small></h4>
      {group.stats === null ? <p className="muted">Este grupo no tiene estadísticas: no es posible descartarlo sin leerlo.</p> : (
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Estadísticas por columna (tabla desplazable)">
          <table className="wll-table">
            <thead><tr><th scope="col">Columna</th><th scope="col">Mínimo</th><th scope="col">Máximo</th><th scope="col">Nulos</th></tr></thead>
            <tbody>{Object.entries(group.stats).map(([c, s]) => (
              <tr key={c} data-testid={`parquet-stat-${c}`}><th scope="row">{c}</th><td>{val(s.min)}</td><td>{val(s.max)}</td><td className="num">{s.nulls === null ? NOT_AVAILABLE : fmtInt(s.nulls)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Capítulo 6: abre un archivo Parquet simulado (pie, grupos de filas, fragmentos de columna y estadísticas). Todo sale del estado físico de la ejecución. */
export function ParquetInspector({ view, hidden }: StageViewProps) {
  const [fileSel, setFileSel] = useState<string | null>(null);
  const [groupSel, setGroupSel] = useState<string | null>(null);
  const files = storageObjects(view.focus.state).filter((f) => f.format === 'parquet' && f.detail !== null);
  const label = <p className="wll-sim-label" data-testid="parquet-simulated-label"><b>{PARQUET_SIM_LABEL}</b></p>;
  if (files.length === 0) {
    return (
      <section className="wll-parquet" aria-label="Inspector de Parquet" data-testid="parquet-inspector">
        {label}
        <p className="wll-empty" role="status" data-testid="parquet-empty">No hay archivos Parquet en esta ejecución (todavía). Avance la reproducción o elija una variante que ponga archivos Parquet.</p>
      </section>
    );
  }
  const file = files.find((f) => f.path === fileSel) ?? files[0];
  const detail = file.detail!;
  const group = detail.groups.find((g) => g.id === groupSel) ?? detail.groups[0];
  return (
    <section className="wll-parquet" aria-label="Inspector de Parquet" data-testid="parquet-inspector">
      {label}
      <div className="wll-selectors">
        <label>Archivo Parquet{' '}
          <select value={file.path} onChange={(e) => { setFileSel(e.target.value); setGroupSel(null); }} data-testid="parquet-file-select" aria-label="Archivo Parquet">
            {files.map((f) => <option key={f.path} value={f.path}>{f.path}</option>)}
          </select>
        </label>
        {group ? (
          <label>Grupo de filas{' '}
            <select value={group.id} onChange={(e) => setGroupSel(e.target.value)} data-testid="parquet-group-select" aria-label="Grupo de filas">
              {detail.groups.map((g) => <option key={g.id} value={g.id}>{g.id} ({fmtInt(g.rows)} filas)</option>)}
            </select>
          </label>
        ) : null}
      </div>
      {hidden.has('parquet:footer') ? <section aria-label="Pie del archivo" data-testid="parquet-footer"><h4>Pie del archivo</h4><Masked /></section> : (
        <section aria-label="Pie del archivo" data-testid="parquet-footer">
          <h4>Pie del archivo</h4>
          <dl className="wll-kv">
            <div><dt>Ruta</dt><dd>{file.path}</dd></div>
            <div><dt>Filas</dt><dd data-testid="parquet-rows">{fmtInt(file.rows)}</dd></div>
            <div><dt>Grupos de filas</dt><dd data-testid="parquet-group-count">{fmtInt(detail.groups.length)}</dd></div>
            <div><dt>Bytes fijos del pie</dt><dd data-testid="parquet-footer-bytes">{fmtInt(detail.footerBytes)}</dd></div>
            <div><dt>Versión del archivo</dt><dd>{fmtInt(file.fileVersion)}</dd></div>
            <div><dt>Estadísticas por grupo</dt><dd>{detail.groupStats ? 'sí' : 'no'}</dd></div>
          </dl>
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Esquema del archivo (tabla desplazable)">
            <table className="wll-table">
              <thead><tr><th scope="col">Identificador de campo</th><th scope="col">Columna</th><th scope="col">Tipo</th></tr></thead>
              <tbody>{detail.schema.map((c) => <tr key={`${c.fieldId}-${c.name}`}><td className="num">{c.fieldId === null ? '—' : fmtInt(c.fieldId)}</td><th scope="row">{c.name}</th><td>{c.type}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )}
      {hidden.has('parquet:groups') ? <section aria-label="Grupos de filas" data-testid="parquet-groups"><h4>Grupos de filas</h4><Masked /></section> : (
        <section aria-label="Grupos de filas" data-testid="parquet-groups">
          <h4>Grupos de filas</h4>
          <ul className="wll-chips">{detail.groups.map((g) => (
            <li key={g.id} data-testid={`parquet-group-${g.id}`} data-selected={g.id === group?.id || undefined}><b>{g.id}</b> · {fmtInt(g.rows)} filas{g.id === group?.id ? ' (seleccionado)' : ''}</li>
          ))}</ul>
        </section>
      )}
      {group ? <GroupStats group={group} hidden={hidden} /> : null}
      {group ? (hidden.has('parquet:chunks') ? <section aria-label="Fragmentos de columna" data-testid="parquet-chunks"><h4>Fragmentos de columna</h4><Masked /></section> : (
        <section aria-label="Fragmentos de columna" data-testid="parquet-chunks">
          <h4>Fragmentos de columna <small className="muted">· {group.id} · {PARQUET_SIM_LABEL}</small></h4>
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Fragmentos de columna (tabla desplazable)">
            <table className="wll-table">
              <thead><tr><th scope="col">Columna</th><th scope="col">Bytes (SIMULADOS)</th></tr></thead>
              <tbody>{group.chunks.map((c) => <tr key={c.column} data-testid={`parquet-chunk-${c.column}`}><th scope="row">{c.column}</th><td className="num">{fmtInt(c.bytes)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
      )) : null}
    </section>
  );
}
