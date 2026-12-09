import type { ReactNode } from 'react';
import { fmtInt } from '../../../content/format';
import type { KeyValue } from '../../../domain/l3-order';
import type { TargetView } from '../../../state/view';

/** Marca de un elemento que el candado oculta (la vista no muestra la respuesta). */
export const Masked = ({ what = 'oculto en evaluación' }: { what?: string }) => <span className="muted" data-masked="true">{what}</span>;

/** Importe o «eliminada» (valor nulo de una clave). */
export const valueText = (v: KeyValue): string => (v === null ? 'eliminada' : fmtInt(v));

/** Valores que tiene un destino para una clave (más de una fila solo con `append`). */
export function targetValue(t: TargetView, key: string): string {
  const rows = t.state.target.rows[key];
  return rows?.length ? rows.map((r) => (typeof r.importe === 'number' ? fmtInt(r.importe) : String(r.importe ?? '—'))).join(' + ') : 'ausente';
}

/** Ficha con icono y texto: el color nunca es el único canal. */
export const Pill = ({ glyph, text, tone, testId }: { glyph: string; text: ReactNode; tone?: 'ok' | 'warn' | 'bad' | 'info'; testId?: string }) => (
  <span className="cdc-pill" data-tone={tone ?? 'info'} data-testid={testId}><span aria-hidden="true">{glyph}</span> {text}</span>
);

/** Instante de la vista en texto. */
export const atText = (clock: number, cutAt: number): string => (Number.isFinite(clock) ? `instante virtual ${fmtInt(clock)} ms` : `corte final ${fmtInt(cutAt)} ms`);
