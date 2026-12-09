import type { ReactNode } from 'react';
import { fmtDiff, fmtInt, metricText, METRIC_LABEL, UNIT_LABEL } from '../../../content/format';
import type { TargetView } from '../../../state/view';

/** Clase de animación derivada de la operación activa: sin movimiento reducido el elemento entra con un resaltado o desplazamiento corto. */
export const animClass = (reducedMotion: boolean, name: string): string => (reducedMotion ? '' : `cdc-l1-anim cdc-l1-${name}`);

/** Instante virtual de una vista: finito durante la reproducción; al final (infinito) se usa el corte de la ejecución. */
export const clockOf = (clock: number, cutAt: number): number => (Number.isFinite(clock) ? clock : cutAt + 1);

/** Veredicto de reconciliación del destino en texto con símbolo (no solo color); `hidden` lo sustituye bajo el candado. */
export function Verdict({ t, hidden, testId }: { t: TargetView; hidden: boolean; testId: string }): ReactNode {
  const r = t.recon;
  if (hidden) return <p className="cdc-col-verdict" data-testid={testId} data-kind="hidden">Veredicto: oculto en evaluación</p>;
  if (r.verdict === 'not-evaluable') return <p className="cdc-col-verdict" data-testid={testId} data-kind="na"><span aria-hidden="true">?</span> no evaluable: {r.reason}</p>;
  const n = r.counts ? r.counts.missing + r.counts.extra + r.counts.different + r.counts.duplicate : 0;
  return n === 0
    ? <p className="cdc-col-verdict" data-testid={testId} data-kind="ok"><span aria-hidden="true">✓</span> sin divergencia con el origen</p>
    : <p className="cdc-col-verdict" data-testid={testId} data-kind="diff"><span aria-hidden="true">≠</span> {n} clave(s) divergente(s) · {fmtDiff(r.aggregates!.diffCOP)} COP</p>;
}

/** Métricas del motor de un destino (valor y unidad; un valor no calculable se muestra «no disponible» con su motivo, nunca como 0). */
export function MetricStrip({ t, ids, mask = false }: { t: TargetView; ids: readonly string[]; mask?: boolean }): ReactNode {
  const byId = new Map(t.metrics.map((m) => [m.id, m]));
  return (
    <dl className="cdc-l1-metrics" aria-label={`Métricas de ${t.label}`}>
      {ids.filter((id) => byId.has(id)).map((id) => {
        const m = byId.get(id)!;
        const isRec = id.startsWith('reconcile.');
        if (isRec && mask) return <div key={id} data-testid={`l1m-${t.id}-${id}`}><dt>{METRIC_LABEL[id] ?? id}</dt><dd className="muted">oculto en evaluación</dd></div>;
        const x = metricText(m, id === 'reconcile.diffCOP' ? fmtDiff : fmtInt);
        return (
          <div key={id} data-testid={`l1m-${t.id}-${id}`} data-available={x.reason === null}>
            <dt>{METRIC_LABEL[id] ?? id}</dt>
            <dd className={x.reason === null ? '' : 'na'}><span data-testid={`l1m-${t.id}-${id}-value`}>{x.text}</span>{' '}
              {x.reason === null ? <small>{UNIT_LABEL[m.unit] ?? m.unit}</small> : <small>{x.reason}</small>}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Tabla pequeña de claves con importe. `copies` > 1 se rotula «×n» (texto, no solo color). */
export function MiniTable({ caption, rows, empty = 'vacía', testId }: {
  caption: string;
  rows: readonly { key: string; cliente: string | null; importe: number | string | null; copies?: number; mark?: string }[];
  empty?: string;
  testId?: string;
}): ReactNode {
  return (
    <table className="cdc-table cdc-l1-mini" data-testid={testId}>
      <caption className="sr-only">{caption}</caption>
      <thead><tr><th scope="col">txn</th><th scope="col">cliente</th><th scope="col" className="num">importe</th></tr></thead>
      <tbody>
        {rows.length === 0 && <tr><td colSpan={3} className="muted">{empty}</td></tr>}
        {rows.map((r, i) => (
          <tr key={`${r.key}-${i}`} data-key={r.key} data-mark={r.mark ?? 'none'} className={r.mark === 'removed' ? 'removed' : undefined}>
            <th scope="row" className="mono">{r.key}{r.copies && r.copies > 1 ? <span className="cdc-l1-copies"> ×{r.copies}</span> : null}</th>
            <td>{r.cliente ?? '—'}</td>
            <td className="num mono">{typeof r.importe === 'number' ? fmtInt(r.importe) : String(r.importe ?? '—')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
