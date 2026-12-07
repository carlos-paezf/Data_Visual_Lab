import type { Relation } from '../domain/types';
import { fmtValue, plural } from '../content/format';

/** Tabla pequeña de una relación (resultado intermedio): encabezados con el tipo de columna y un máximo de filas visibles. */
export function RelationTable({ rel, caption, limit = 6, testId }: { rel: Relation; caption: string; limit?: number; testId?: string }) {
  if (!rel.columns.length) return <p className="muted" data-testid={testId}>Sin columnas: este operador no produjo datos.</p>;
  const shown = rel.rows.slice(0, limit);
  const more = rel.rows.length - shown.length;
  return (
    <div className="rel-wrap" data-testid={testId} data-rows={rel.rows.length} data-cols={rel.columns.length}>
      <table className="mini rel">
        <caption>{caption}</caption>
        <thead><tr>{rel.columns.map((c) => <th key={c.name} scope="col">{c.name}<small>{c.type === 'number' ? 'número' : 'texto'}</small></th>)}</tr></thead>
        <tbody>
          {shown.map((r, i) => (
            <tr key={i}>{rel.columns.map((c) => <td key={c.name} className={r[c.name] === null ? 'null' : c.type === 'number' ? 'num' : undefined}>{fmtValue(r[c.name] ?? null)}</td>)}</tr>
          ))}
          {!rel.rows.length && <tr><td colSpan={rel.columns.length} className="null">Sin filas</td></tr>}
        </tbody>
      </table>
      {more > 0 && <p className="muted rel-more">… y {plural(more, 'fila más', 'filas más')}</p>}
    </div>
  );
}
