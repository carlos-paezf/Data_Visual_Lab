import { useState, type ReactNode } from 'react';
import { CodeListing } from '../../../../shared/code-viewer/CodeListing';
import type { ListingDef } from '../../content/chapters/e2-listings';
import { LAYER_SHORT, metricText, OP_LABEL } from '../../content/format';
import type { Metric, ProductId } from '../../domain/types';
import type { MedView } from '../../state/view';
import '../../styles/views/product.css';

/**
 * Piezas comunes de las vistas de los capítulos 9, 11 y 12 (tarjetas, tablas accesibles, listado de código, texto de tiempos).
 * No es una vista: no se registra y ninguna vista importa a otra.
 */

const T0 = Date.UTC(2026, 11, 1);
/** Tick (minutos desde 2026-12-01T00:00) como fecha y hora UTC legible. `null` → «—». */
export const tickText = (t: number | null | undefined): string =>
  t === null || t === undefined ? '—' : `${new Date(T0 + t * 60000).toISOString().slice(0, 16).replace('T', ' ')} (t=${t})`;

/** Porcentaje entero con coma decimal innecesaria: 0,75 → «75 %». */
export const pct = (p: number | null | undefined): string => (p === null || p === undefined ? NA : `${Math.round(p * 100)} %`);
export const NA = 'no disponible';

/**
 * Versión vigente de un producto antes de la ejecución, en la posición actual y al terminar. La publicación vigente solo cambia
 * cuando se aplica la operación `publish` de ese producto; un fallo, un bloqueo o un «sin cambios» la dejan donde estaba.
 */
export function pointerAt(view: MedView, productId: ProductId): { before: number | null; now: number | null; after: number | null } {
  const { state, run } = view.mr;
  const after = state.published[productId];
  const idx = run.operations.findIndex((o) => o.kind === 'publish' && o.state === 'applied' && o.input.product === productId);
  if (idx < 0) return { before: after, now: after, after };
  const previous = run.operations[idx].output.previous;
  const before = typeof previous === 'number' ? previous : null;
  return { before, now: view.position > idx ? after : before, after };
}

/** Panel con título (región con nombre). */
export function Panel({ id, title, hint, children, testId }: { id: string; title: string; hint?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section className="kit-panel" aria-labelledby={id} data-testid={testId}>
      <h3 id={id}>{title}{hint !== undefined && <small>{hint}</small>}</h3>
      {children}
    </section>
  );
}

/** Marcador de lo que la evaluación oculta: no revela el contenido ni el estado de lo que oculta. */
export function Concealed({ what }: { what: string }) {
  return <p className="kit-concealed" role="note" data-testid="kit-concealed"><span className="glyph" aria-hidden="true">⊘</span> {what}: oculto durante la evaluación.</p>;
}

/** Marca con glifo y texto: el estado nunca depende solo del color. */
export function Mark({ glyph, text, kind }: { glyph: string; text: string; kind?: string }) {
  return <span className="kit-mark" data-kind={kind}><b aria-hidden="true">{glyph}</b> {text}</span>;
}

/**
 * Operación actual. Con `neutral` solo informa posición y capa: el nombre de la operación («Publicación fallida», «Sin cambios»)
 * es parte de la conclusión.
 */
export function OpStrip({ view, neutral }: { view: MedView; neutral: boolean }) {
  const op = view.op;
  return (
    <p className="kit-opstrip" data-testid="kit-opstrip">
      <span className="kit-opno">{view.position}/{view.total}</span>
      {op ? <span>{neutral ? 'Operación' : OP_LABEL[op.kind]} <small>· {LAYER_SHORT[op.layer]}</small></span> : <span>Ejecución sin iniciar: avance para aplicar la primera operación.</span>}
    </p>
  );
}

/** Tabla accesible con título, encabezados de columna y, si se pide, de fila. Región enfocable para el desplazamiento por teclado. */
export function DataTable({ caption, head, rows, rowHeader = true, current }: {
  caption: string; head: readonly string[]; rows: readonly (readonly ReactNode[])[]; rowHeader?: boolean; current?: number;
}) {
  return (
    <div className="kit-scroll" role="region" aria-label={caption} tabIndex={0}>
      <table className="kit-table">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} aria-current={current === i ? 'true' : undefined}>
              {r.map((c, j) => (rowHeader && j === 0 ? <th key={j} scope="row">{c}</th> : <td key={j}>{c}</td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Pares nombre/valor (lista de definiciones). */
export function Facts({ items, label }: { items: readonly (readonly [string, ReactNode])[]; label: string }) {
  return (
    <dl className="kit-facts" aria-label={label}>
      {items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  );
}

/** Un indicador: su valor con formato o «no disponible» con el motivo; nunca 0 por ausencia. */
export function MetricText({ metric, format }: { metric: Metric; format?: (n: number) => string }) {
  const t = metricText(metric, format);
  return t.reason === null ? <>{t.text}</> : <span className="kit-na">{t.text} <small>({t.reason})</small></span>;
}

/** Listado de código con selector de formato; `focus` es la clave de concepto que se resalta (`null` = ninguna línea). */
export function ListingPane({ listings, focus, annotation, instant, notice }: {
  listings: readonly ListingDef[]; focus: string | null; annotation?: string; instant: boolean; notice?: string;
}) {
  const [id, setId] = useState(listings[0].id);
  const def = listings.find((l) => l.id === id) ?? listings[0];
  const active = focus ? def.lines.findIndex((l) => l.keys.includes(focus)) : -1;
  return (
    <div className="kit-code">
      <div className="segmented" role="group" aria-label="Formato del código">
        {listings.map((l) => <button key={l.id} type="button" className={def.id === l.id ? 'on' : ''} aria-pressed={def.id === l.id} data-testid={`kit-code-${l.id}`} onClick={() => setId(l.id)}>{l.label}</button>)}
      </div>
      <div className="editors">
        <CodeListing file={def.file} kind={def.dialect} kindTitle={def.disclaimer} status={active >= 0 ? '▶ línea resaltada' : '○ sin resaltar'}
          lines={def.lines.map((l) => ({ text: l.text }))} activeIndex={active} annotation={active >= 0 ? annotation : undefined}
          notice={notice ?? (focus && active < 0 ? 'Este formato no tiene una línea propia para ese concepto.' : undefined)}
          footer={def.disclaimer} instant={instant} keywords={def.keywords} comment={def.comment} />
      </div>
    </div>
  );
}

/** Botones de elección única (grupo con nombre accesible). */
export function Choice<T extends string | number>({ label, value, options, onChange, testId }: {
  label: string; value: T; options: readonly { id: T; text: string }[]; onChange: (id: T) => void; testId?: string;
}) {
  return (
    <div className="segmented kit-choice" role="group" aria-label={label} data-testid={testId}>
      {options.map((o) => <button key={String(o.id)} type="button" className={value === o.id ? 'on' : ''} aria-pressed={value === o.id} onClick={() => onChange(o.id)}>{o.text}</button>)}
    </div>
  );
}
