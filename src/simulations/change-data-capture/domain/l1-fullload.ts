import type { Run } from './types';

/**
 * Derivaciones puras de la línea L1 (capítulo 3, Full Load): reconstruye, a partir de las operaciones del motor, cada intento de carga
 * (lectura consistente, tabla temporal, publicación y fallo). No calcula dominio nuevo: solo agrupa lo que el motor ya emitió.
 */

export type LoadMode = 'atomic-replace' | 'append' | 'truncate-insert';
/** `reading`: leyendo; `read`: lectura terminada y publicada o a punto de publicarse; `failed`: abortada a mitad de la lectura. */
export type LoadState = 'reading' | 'read' | 'failed';

export interface LoadTrace {
  /** 1-based, en el orden de los intentos. */
  readonly index: number;
  /** Índice (1-based) de la operación que inició el intento. */
  readonly startOp: number;
  readonly asOf: number;
  readonly totalRows: number;
  readonly mode: LoadMode;
  /** Claves leídas hasta la posición, en orden de lectura. */
  readonly readKeys: readonly string[];
  /** El destino se vació al empezar (solo truncate-insert). */
  readonly truncated: boolean;
  /** Filas insertadas una a una en el destino publicado (truncate-insert). */
  readonly insertedLive: number;
  /** La carga se publicó completa (atomic-replace: intercambio de tabla; append: inserción final). */
  readonly published: boolean;
  readonly state: LoadState;
  readonly failedAfter: number | null;
}

type Mut = { -readonly [K in keyof LoadTrace]: LoadTrace[K] };

const num = (v: unknown, d: number): number => (typeof v === 'number' ? v : d);

/** Intentos de carga iniciados hasta `position` (0 = ninguno). Los de la estrategia de triggers (carga inicial) se reconocen igual. */
export function loadTraces(run: Run, position: number): LoadTrace[] {
  const mode: LoadMode = run.config?.strategy === 'full-load' ? run.config.writeMode : 'atomic-replace';
  const out: Mut[] = [];
  const n = Math.min(Math.max(0, position), run.operations.length);
  for (let i = 0; i < n; i++) {
    const op = run.operations[i];
    const id = `${op.actor}.${op.kind}`;
    const cur = out[out.length - 1];
    if (id === 'snapshot.start' && op.codeRef === 'sql.fullload.select') {
      out.push({ index: out.length + 1, startOp: op.index, asOf: num(op.detail?.asOf, op.at), totalRows: num(op.detail?.rows, 0), mode, readKeys: [], truncated: false, insertedLive: 0, published: false, state: 'reading', failedAfter: null });
    } else if (!cur) continue;
    else if (id === 'target.truncate') cur.truncated = true;
    else if (id === 'snapshot.row' && op.codeRef === 'sql.fullload.select') cur.readKeys = [...cur.readKeys, op.refs.key as string];
    else if (id === 'snapshot.fail') { cur.state = 'failed'; cur.failedAfter = cur.readKeys.length; }
    else if (id === 'snapshot.end' && op.codeRef === 'sql.fullload.select') cur.state = 'read';
    else if (id === 'target.commit' && op.codeRef === 'sql.fullload.insert' && cur.mode === 'truncate-insert') cur.insertedLive += 1;
    else if (id === 'target.commit' && (op.codeRef === 'sql.fullload.swap' || op.codeRef === 'sql.fullload.insert')) cur.published = true;
  }
  return out;
}

/** Fase de publicación del destino en `position`, para el rótulo del estado (texto de interpretación, no de cálculo). */
export type PublicationPhase = 'none' | 'old-intact' | 'empty-window' | 'partial-live' | 'complete' | 'duplicated' | 'failed-discarded' | 'failed-partial';

export function publicationPhase(run: Run, position: number): PublicationPhase {
  const traces = loadTraces(run, position);
  const last = traces[traces.length - 1];
  if (!last) return 'none';
  if (last.state === 'failed') return last.mode === 'truncate-insert' ? 'failed-partial' : 'failed-discarded';
  if (last.mode === 'truncate-insert') return last.state === 'read' ? 'complete' : last.insertedLive === 0 ? 'empty-window' : 'partial-live';
  if (last.published) return last.mode === 'append' && traces.length > 1 ? 'duplicated' : 'complete';
  return 'old-intact';
}
