export interface LogEntry {
  key: string | number;
  /** Posición del registro («4,60 s», «Paso 2»). */
  at: string;
  /** Origen (carril, etapa, componente) y clase de estilo propia del módulo para distinguirlo. */
  source?: string;
  sourceClass?: string;
  label: string;
  note?: string;
  /** Ir a ese punto de la reproducción. */
  onSelect?: () => void;
}

function LogRow({ entry }: { entry: LogEntry }) {
  return (
    <button className={`log-row ${entry.sourceClass ?? ''}`} onClick={entry.onSelect} disabled={!entry.onSelect} title={entry.onSelect ? 'Ir a este instante' : undefined}>
      <span className="log-t">{entry.at}</span>
      <span className="log-lane">{entry.source ?? ''}</span>
      <span className="log-op">{entry.label}</span>
      <span className="log-note">{entry.note ?? ''}</span>
    </button>
  );
}

/** Historial navegable de operaciones como panel propio. */
export function OperationLog({ entries, empty, label = 'Historial de operaciones' }: { entries: readonly LogEntry[]; empty: string; label?: string }) {
  return (
    <section className="log" aria-label={label}>
      {entries.length === 0 && <p className="muted">{empty}</p>}
      {entries.map((e) => <LogRow key={e.key} entry={e} />)}
    </section>
  );
}

/** Historial navegable de operaciones dentro de un inspector (lista ordenada). */
export function OperationHistory({ entries, empty }: { entries: readonly LogEntry[]; empty: string }) {
  return (
    <ol className="hist">
      {entries.map((e) => <li key={e.key}><LogRow entry={e} /></li>)}
      {!entries.length && <li className="muted">{empty}</li>}
    </ol>
  );
}
