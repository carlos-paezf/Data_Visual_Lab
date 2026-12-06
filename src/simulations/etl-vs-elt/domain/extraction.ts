/**
 * Modelo del capítulo de extracción: una tabla de origen cambia entre dos extracciones y cada estrategia
 * captura cosas distintas. Es un modelo aparte del pipeline principal, deliberadamente pequeño: no es un
 * simulador de Change Data Capture (CDC).
 */
export type ExtractStrategy = 'full' | 'incremental' | 'cdc';

export interface SrcRow { id: string; amount: number; updatedAt: string; committedAt: string }
export type ChangeKind = 'insert' | 'update' | 'delete';
export interface SourceChange { kind: ChangeKind; id: string; amount?: number; updatedAt: string; committedAt: string; note: string }

/** Punto de control: instante de la extracción anterior. */
export const CHECKPOINT = '2026-12-02 00:00';

export const DAY1: readonly SrcRow[] = [
  { id: 'T001', amount: 100000, updatedAt: '2026-12-01 09:00', committedAt: '2026-12-01 09:00' },
  { id: 'T002', amount: 50000, updatedAt: '2026-12-01 10:30', committedAt: '2026-12-01 10:30' },
  { id: 'T003', amount: 75000, updatedAt: '2026-12-01 16:45', committedAt: '2026-12-01 16:45' },
];

/** Cambios en la fuente tras la primera extracción, en orden de confirmación. */
export const CHANGES: readonly SourceChange[] = [
  { kind: 'update', id: 'T001', amount: 110000, updatedAt: '2026-12-01 23:58', committedAt: '2026-12-02 00:05',
    note: 'Modificado antes del punto de control, pero confirmado después (transacción larga).' },
  { kind: 'update', id: 'T002', amount: 45000, updatedAt: '2026-12-02 09:00', committedAt: '2026-12-02 09:00', note: 'Modificado después del punto de control.' },
  { kind: 'insert', id: 'T008', amount: 60000, updatedAt: '2026-12-02 11:20', committedAt: '2026-12-02 11:20', note: 'Registro nuevo.' },
  { kind: 'delete', id: 'T003', updatedAt: '2026-12-02 12:00', committedAt: '2026-12-02 12:00', note: 'Eliminado físicamente en la fuente: ya no hay fila que leer.' },
];

function applyChanges(rows: readonly SrcRow[], changes: readonly SourceChange[]): SrcRow[] {
  let out = [...rows];
  for (const c of changes) {
    if (c.kind === 'delete') out = out.filter((r) => r.id !== c.id);
    else {
      const row = { id: c.id, amount: c.amount ?? 0, updatedAt: c.updatedAt, committedAt: c.committedAt };
      out = out.some((r) => r.id === c.id) ? out.map((r) => (r.id === c.id ? row : r)) : [...out, row];
    }
  }
  return out;
}

/** Estado real de la fuente en el momento de la segunda extracción. */
export const DAY2: readonly SrcRow[] = applyChanges(DAY1, CHANGES);

export interface ExtractionOutcome {
  strategy: ExtractStrategy;
  /** Filas o eventos leídos de la fuente en la segunda extracción. */
  read: number;
  captured: readonly SourceChange[];
  missed: readonly SourceChange[];
  /** Destino tras aplicar lo extraído. */
  target: readonly SrcRow[];
  /** Diferencias entre el destino y la fuente real. */
  drift: readonly { id: string; problem: string }[];
}

/** Segunda extracción con cada estrategia, partiendo de un destino igual al día 1. */
export function extractSecondRun(strategy: ExtractStrategy): ExtractionOutcome {
  let captured: SourceChange[];
  let target: SrcRow[];
  let read: number;
  if (strategy === 'full') {
    // Carga completa: se lee toda la tabla y se reemplaza el destino. Las eliminaciones se reflejan por ausencia.
    captured = [...CHANGES];
    target = [...DAY2];
    read = DAY2.length;
  } else if (strategy === 'incremental') {
    // Incremental por marca temporal: solo filas con updated_at posterior al punto de control. No ve filas borradas.
    const rows = DAY2.filter((r) => r.updatedAt > CHECKPOINT);
    captured = CHANGES.filter((c) => c.kind !== 'delete' && rows.some((r) => r.id === c.id));
    target = applyChanges(DAY1, captured);
    read = rows.length;
  } else {
    // CDC: se leen del registro de transacciones todos los cambios confirmados tras el punto de control, en orden.
    captured = CHANGES.filter((c) => c.committedAt > CHECKPOINT);
    target = applyChanges(DAY1, captured);
    read = captured.length;
  }
  const missed = CHANGES.filter((c) => !captured.includes(c));
  const drift = [
    ...target.filter((t) => !DAY2.some((s) => s.id === t.id)).map((t) => ({ id: t.id, problem: 'Sigue en el destino, pero ya no existe en la fuente.' })),
    ...DAY2.filter((s) => !target.some((t) => t.id === s.id)).map((s) => ({ id: s.id, problem: 'Existe en la fuente y falta en el destino.' })),
    ...DAY2.flatMap((s) => { const t = target.find((x) => x.id === s.id); return t && t.amount !== s.amount ? [{ id: s.id, problem: `Importe desactualizado: destino ${t.amount}, fuente ${s.amount}.` }] : []; }),
  ];
  return { strategy, read, captured, missed, target, drift };
}

/** Pasos del capítulo (posición lógica 0…EXTRACTION_STEPS). */
export const EXTRACTION_STEPS = 4;
