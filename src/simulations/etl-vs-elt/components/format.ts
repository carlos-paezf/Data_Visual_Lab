import type { RowStatus } from '../domain/tables';
import type { NodeId, Phase, Rec, Strategy } from '../domain/types';

/** Estado visible de un registro: el estado lógico más «transformado» (vigente y con cambios). */
export const statusOf = (r: Rec): RowStatus => (r.status === 'active' ? (r.changes.length ? 'transformed' : 'active') : r.status);
/** Con candado de evaluación, duplicado y perdido se muestran como «En cuarentena»: el motivo es lo que se evalúa. */
export const maskStatus = (st: RowStatus, locked: boolean): RowStatus => (locked && (st === 'duplicate' || st === 'dropped') ? 'quarantined' : st);
/** Registros apartados que se muestran. Con candado, lo perdido por un JOIN no deja rastro (como en un pipeline real). */
export const apartOf = (records: readonly Rec[], locked: boolean): Rec[] =>
  records.filter((r) => r.status === 'quarantined' || r.status === 'duplicate' || (r.status === 'dropped' && !locked));

/** Cada estado tiene símbolo y texto propios: el color nunca es el único indicador. */
export const STATUS: Record<RowStatus, { glyph: string; label: string }> = {
  original: { glyph: '○', label: 'Original' },
  active: { glyph: '●', label: 'Vigente' },
  transformed: { glyph: '◆', label: 'Transformado' },
  quarantined: { glyph: '!', label: 'En cuarentena' },
  duplicate: { glyph: '2×', label: 'Duplicado' },
  dropped: { glyph: '✕', label: 'Perdido' },
  published: { glyph: '✓', label: 'Publicado' },
};

export const STRATEGY_LABEL: Record<Strategy, string> = { etl: 'ETL', elt: 'ELT' };
export const PHASE_LABEL: Record<Phase, string> = { E: 'Extract', T: 'Transform', L: 'Load', V: 'Validación', C: 'Consumo' };

export interface NodeSpec { id: NodeId; label: string; sub: string; dest: boolean }
/** Nodos de cada tubería, en orden. `dest` = dentro de la plataforma de destino. */
export const NODES: Record<Strategy, readonly NodeSpec[]> = {
  etl: [
    { id: 'sources', label: 'Fuentes', sub: 'JSON · CSV · SQL · API', dest: false },
    { id: 'extract', label: 'Extracción', sub: 'conectores', dest: false },
    { id: 'landing', label: 'Staging', sub: 'copia original', dest: false },
    { id: 'transform', label: 'Transformación', sub: 'motor externo · pandas', dest: false },
    { id: 'validate', label: 'Validación de salida', sub: 'antes de cargar', dest: false },
    { id: 'target', label: 'analytics.ventas', sub: 'tabla publicada', dest: true },
    { id: 'consume', label: 'Consumo', sub: 'indicadores', dest: true },
  ],
  elt: [
    { id: 'sources', label: 'Fuentes', sub: 'JSON · CSV · SQL · API', dest: false },
    { id: 'extract', label: 'Extracción', sub: 'conectores', dest: false },
    { id: 'landing', label: 'Zona Raw', sub: 'copia original', dest: true },
    { id: 'transform', label: 'Transformación', sub: 'SQL en el destino', dest: true },
    { id: 'validate', label: 'Validación de salida', sub: 'antes de publicar', dest: true },
    { id: 'target', label: 'analytics.ventas', sub: 'tabla publicada', dest: true },
    { id: 'consume', label: 'Consumo', sub: 'indicadores', dest: true },
  ],
};

/** Máximo de filas que una vista lista a la vez; por encima se indica cuántas quedan fuera. */
export const MAX_ROWS = 50;
/** Texto del aviso de lista recortada, o null si cabe completa. */
export const cutNote = (total: number, max = MAX_ROWS): string | null => (total > max ? `Se muestran ${max} de ${total}. Use la vista Tablas para filtrar y paginar el resto.` : null);

export const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
