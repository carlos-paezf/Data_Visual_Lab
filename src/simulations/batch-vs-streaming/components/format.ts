import type { Arch, Status } from '../engine/types';

export const cop = (v: number) => `$${Math.round(v).toLocaleString('es-CO')}`;
export const copShort = (v: number | null) =>
  v === null ? 'sin monto' : Math.abs(v) >= 1000 ? `$${Math.round(v / 1000)}k` : `$${v}`;
export const secs = (ms: number | null | undefined, digits = 1) =>
  ms === null || ms === undefined ? '—' : `${(ms / 1000).toLocaleString('es-CO', { minimumFractionDigits: digits, maximumFractionDigits: digits })} s`;
export const num = (v: number | null, digits = 2) =>
  v === null ? '—' : v.toLocaleString('es-CO', { maximumFractionDigits: digits });

export const ARCH_COLOR: Record<Arch, string> = { batch: 'var(--batch)', micro: 'var(--micro)', stream: 'var(--stream)' };
export const ARCH_TITLE: Record<Arch, string> = { batch: 'Batch Processing', micro: 'Microbatch Processing', stream: 'Stream Processing' };

/** Clase visual y glifo por estado: el color nunca es el único canal de información. */
export function statusLook(status: Status): { cls: string; glyph: string; text: string } {
  switch (status) {
    case 'GENERATED': return { cls: 'pending', glyph: '○', text: 'Generado' };
    case 'INGESTED': return { cls: 'pending', glyph: '○', text: 'Ingerido' };
    case 'BUFFERED': return { cls: 'pending', glyph: '○', text: 'En staging (pendiente)' };
    case 'QUEUED': return { cls: 'pending', glyph: '○', text: 'En cola (pendiente)' };
    case 'PROCESSING': return { cls: 'working', glyph: '◐', text: 'En procesamiento' };
    case 'VALIDATED': return { cls: 'working', glyph: '◐', text: 'Validado' };
    case 'TRANSFORMED': return { cls: 'working', glyph: '◐', text: 'Transformado' };
    case 'PROCESSED': return { cls: 'working', glyph: '◑', text: 'Procesado (sin publicar)' };
    case 'PUBLISHED': return { cls: 'done', glyph: '✓', text: 'Publicado' };
    case 'REJECTED': return { cls: 'bad', glyph: '✕', text: 'Rechazado' };
    case 'RETRYING': return { cls: 'retry', glyph: '↻', text: 'Reintentando' };
    case 'FAILED': return { cls: 'bad', glyph: '!', text: 'Perdido' };
  }
}
