import type { FileFormat, Json } from '../../domain';
import { traitsOf } from '../../domain';
import { fmtInt, NOT_AVAILABLE } from '../../content/format';
import { storageObjects } from '../../state/models-d';
import { resultOf, totalsOf, verdictOf, type QueryRecord } from '../../state/runs';
import { Masked, VerdictBadge } from '../bits';
import type { StageViewProps } from './types';
import type { WllView } from '../../state/view';

const FORMATS: readonly { readonly id: FileFormat; readonly label: string }[] = [
  { id: 'csv', label: 'CSV' }, { id: 'json', label: 'JSON' }, { id: 'avro', label: 'Avro' }, { id: 'parquet', label: 'Parquet' },
];
const yesNo = (v: boolean): string => (v ? 'sí' : 'no');

const cell = (v: Json | undefined): string => (v === null || v === undefined ? NOT_AVAILABLE : typeof v === 'number' ? fmtInt(v) : String(v));

/** Texto del resultado de una consulta: las filas que devolvió el motor (nada recalculado). */
export function resultText(q: QueryRecord): string {
  const r = resultOf(q);
  if (!r) return NOT_AVAILABLE;
  if (r.rows.length === 0) return 'sin filas';
  return r.rows.map((row) => r.columns.map((c) => cell(row[c])).join(' ')).join(' · ');
}

/** Consultas con veredicto ya mostrado en la posición actual (lecturas intermedias incluidas), tal como las entregó el motor. */
export function readsShown(view: WllView): readonly QueryRecord[] {
  return (view.facts.run?.queries ?? []).filter((x) => x.verdictIndex !== null && x.verdictIndex < view.position);
}

/** Tabla de lecturas: resultado y veredicto del oráculo de cada consulta ya ejecutada. */
export function ReadsTable({ view, hidden, hiddenKey, title, testId }: { view: WllView; hidden: ReadonlySet<string>; hiddenKey: string; title: string; testId: string }) {
  if (hidden.has(hiddenKey)) return <section aria-label={title} data-testid={testId}><h4>{title}</h4><Masked /></section>;
  const shown = readsShown(view);
  return (
    <section aria-label={title} data-testid={testId}>
      <h4>{title}</h4>
      {shown.length === 0 ? <p className="muted">Aún no se ejecutó ninguna consulta: avance la reproducción.</p> : (
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label={`${title} (tabla desplazable)`}>
          <table className="wll-table">
            <thead><tr><th scope="col">Consulta</th><th scope="col">Resultado</th><th scope="col">Veredicto del oráculo</th></tr></thead>
            <tbody>{shown.map((x) => {
              const v = verdictOf(x);
              return (
                <tr key={x.queryId} data-testid={`${testId}-row`} data-intermediate={x.intermediate || undefined}>
                  <th scope="row">{x.label}</th>
                  <td>{resultText(x)}</td>
                  <td>{v ? <VerdictBadge kind={v.kind} reason={v.kind === 'divergent' ? v.reason : null} /> : NOT_AVAILABLE}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Capítulo 6: el mismo contenido en cuatro formatos. Las propiedades salen de la especificación del formato; tamaños y bytes leídos, de la ejecución. */
export function FileFormatExplorer({ view, hidden }: StageViewProps) {
  const files = storageObjects(view.focus.state);
  const byFormat = (f: FileFormat) => files.filter((x) => x.format === f);
  const queries = view.facts.run?.queries ?? [];
  const readBytes = (f: FileFormat): number | null => {
    const x = queries.find((y) => y.label === `consulta · ${f}`);
    if (!x || x.operators.length === 0 || !x.operators.every((o) => o.index < view.position)) return null;
    return totalsOf(x.operators).bytesSimulated;
  };
  return (
    <section className="wll-formats" aria-label="Explorador de formatos de archivo" data-testid="format-explorer">
      <p className="wll-sim-label" data-testid="formats-simulated"><b>Bytes SIMULADOS</b> (no hay codificación binaria ni compresión real): anchos fijos de la especificación.</p>
      <section aria-label="Propiedades de cada formato" data-testid="formats-traits">
        <h4>Propiedades de cada formato</h4>
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Propiedades de cada formato (tabla desplazable)">
          <table className="wll-table">
            <thead><tr><th scope="col">Formato</th><th scope="col">Orientación</th><th scope="col">Tipos</th><th scope="col">Identificador de campo</th><th scope="col">Estadísticas por grupo</th><th scope="col">Bytes fijos (pie)</th></tr></thead>
            <tbody>{hidden.has('formats:traits') ? <tr><td colSpan={6}><Masked /></td></tr> : FORMATS.map((f) => {
              const t = traitsOf(f.id);
              return (
                <tr key={f.id} data-testid={`format-row-${f.id}`}>
                  <th scope="row">{f.label}</th>
                  <td data-testid={`format-orientation-${f.id}`}>{t.columnar ? 'por columnas' : 'por filas'}</td>
                  <td>{t.typed ? 'con tipos' : 'todo texto'}</td>
                  <td>{yesNo(t.fieldIds)}</td>
                  <td>{yesNo(t.groupStats)}</td>
                  <td className="num">{fmtInt(t.fixedBytes)}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      </section>
      <section aria-label="Tamaño y lectura" data-testid="formats-sizes">
        <h4>Tamaño y bytes leídos por la consulta <small className="muted">· SIMULADOS</small></h4>
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Tamaño y bytes leídos por formato (tabla desplazable)">
          <table className="wll-table">
            <thead><tr><th scope="col">Formato</th><th scope="col">Archivos</th><th scope="col">Grupos</th><th scope="col">Tamaño del archivo (SIMULADO)</th><th scope="col">Bytes leídos por la consulta (SIMULADOS)</th></tr></thead>
            <tbody>{FORMATS.map((f) => {
              const mine = byFormat(f.id);
              const bytes = mine.reduce((a, x) => a + x.bytes, 0);
              const groups = mine.reduce((a, x) => a + (x.detail?.groups.length ?? 0), 0);
              const read = readBytes(f.id);
              return (
                <tr key={f.id} data-testid={`format-size-row-${f.id}`}>
                  <th scope="row">{f.label}</th>
                  <td className="num">{fmtInt(mine.length)}</td>
                  <td className="num">{mine.length === 0 ? '—' : fmtInt(groups)}</td>
                  <td className="num" data-testid={`format-size-${f.id}`} data-value={hidden.has('formats:sizes') || mine.length === 0 ? undefined : bytes}>
                    {hidden.has('formats:sizes') ? <Masked /> : mine.length === 0 ? <span className="muted">aún no puesto</span> : fmtInt(bytes)}
                  </td>
                  <td className="num" data-testid={`format-read-${f.id}`} data-value={hidden.has('formats:read') || read === null ? undefined : read}>
                    {hidden.has('formats:read') ? <Masked /> : read === null ? <span className="muted">aún no consultado</span> : fmtInt(read)}
                  </td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      </section>
      <ReadsTable view={view} hidden={hidden} hiddenKey="formats:result" title="Lecturas: resultado y veredicto" testId="formats-reads" />
    </section>
  );
}
