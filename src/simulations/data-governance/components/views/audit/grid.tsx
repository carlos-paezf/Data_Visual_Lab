import type { KeyboardEvent, ReactNode } from 'react';

/**
 * Matriz con teclado (Incremento D, agente D3): `role="grid"`, una sola parada de tabulación (la celda activa) y las flechas,
 * Inicio y Fin para recorrer las celdas. El foco es visible con el contorno global. Se comparte entre `audit`, `impact` e `indicators`.
 */
export interface GridCol<T> {
  readonly key: string;
  readonly header: string;
  readonly cell: (row: T, index: number) => ReactNode;
  readonly className?: string;
}

const NAV = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

/** Mueve el foco a una celda vecina; devuelve `true` si la tecla era de navegación. */
export function gridKeyDown(e: KeyboardEvent<HTMLElement>): boolean {
  if (!NAV.has(e.key)) return false;
  const table = e.currentTarget.closest('table');
  const cell = (e.target as HTMLElement).closest('td');
  if (!table || !cell) return false;
  const row = cell.parentElement as HTMLTableRowElement;
  const rows = Array.from(table.tBodies[0]?.rows ?? []);
  const r = rows.indexOf(row);
  const c = (cell as HTMLTableCellElement).cellIndex;
  if (r < 0) return false;
  const last = rows.length - 1;
  const width = row.cells.length - 1;
  let nr = r;
  let nc = c;
  switch (e.key) {
    case 'ArrowUp': nr = Math.max(0, r - 1); break;
    case 'ArrowDown': nr = Math.min(last, r + 1); break;
    case 'ArrowLeft': nc = Math.max(0, c - 1); break;
    case 'ArrowRight': nc = Math.min(width, c + 1); break;
    case 'Home': if (e.ctrlKey) nr = 0; else nc = 0; break;
    default: if (e.ctrlKey) nr = last; else nc = width; break;
  }
  const target = rows[nr]?.cells[Math.min(nc, rows[nr].cells.length - 1)];
  if (!target) return false;
  e.preventDefault();
  for (const el of Array.from(table.querySelectorAll('td[tabindex="0"]'))) el.setAttribute('tabindex', '-1');
  target.setAttribute('tabindex', '0');
  target.focus();
  return true;
}

export function GridTable<T>({ label, columns, rows, rowKey, rowClass, testId, empty }: {
  label: string;
  columns: readonly GridCol<T>[];
  rows: readonly T[];
  rowKey: (row: T, index: number) => string;
  rowClass?: (row: T) => string | undefined;
  testId?: string;
  empty?: string;
}) {
  if (rows.length === 0) return <p className="muted dg-none" data-testid={testId ? `${testId}-empty` : undefined}>{empty ?? 'Sin filas.'}</p>;
  return (
    <div className="dg-table-wrap dg-grid-wrap">
      <table className="dg-table dg-grid" role="grid" aria-label={label} data-testid={testId} onKeyDown={gridKeyDown}>
        <thead><tr>{columns.map((c) => <th key={c.key} scope="col" className={c.className}>{c.header}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={rowKey(row, i)} className={rowClass?.(row)}>
              {columns.map((c, j) => <td key={c.key} className={c.className} tabIndex={i === 0 && j === 0 ? 0 : -1}>{c.cell(row, i)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Celda o bloque ocultos por el candado: texto accesible completo y marca visible corta. */
export function MaskedCell() {
  return <span className="muted dg-masked" data-masked="true">Oculto<span className="sr-only"> durante la evaluación</span></span>;
}
