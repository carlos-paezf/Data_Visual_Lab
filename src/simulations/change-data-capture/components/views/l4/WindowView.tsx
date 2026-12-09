import { useMemo } from 'react';
import { fmtInt } from '../../../content/format';
import { retentionSeries, type RetentionPoint } from '../../../domain/l4-derive';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';

const STATUS_TEXT: Readonly<Record<string, string>> = {
  idle: 'inactivo', snapshotting: 'lectura inicial', streaming: 'leyendo el log', disconnected: 'desconectado', 'recovery-required': 'recovery-required', stopped: 'detenido',
};
const dash = (n: number | null): string => (n === null ? '—' : String(n));

/** Checkpoint y retención (capítulo 14): restartLsn frente a retainedFrom por estrategia y la serie del retraso con unidades separadas. */
export function WindowView({ view, hidden, locked }: StageViewProps) {
  const run = view.primary.run;
  const pos = view.primary.position;
  const series = useMemo(() => retentionSeries(run), [run]);
  const rows = useMemo(() => {
    // Un renglón por instante virtual distinto hasta la posición actual (el último de cada instante), para que la tabla sea legible.
    const out: RetentionPoint[] = [];
    for (const p of series.slice(1, pos + 1)) {
      if (out.length > 0 && out[out.length - 1].clock === p.clock) out[out.length - 1] = p;
      else out.push(p);
    }
    return out.filter((p) => p.lastLsn > 0);
  }, [series, pos]);
  const verdictHidden = hidden.has('retention:verdict');
  const phasesHidden = hidden.has('retention:phases');
  const lagHidden = hidden.has('retention:lag');
  const positionsHidden = hidden.has('retention:positions');
  const max = Math.max(1, ...rows.map((r) => r.oldestPendingMs));

  return (
    <section className="cdc-l4 cdc-l4-window" aria-label="Checkpoint y retención" data-testid="window">
      <div className="cdc-l4-card">
        <h3>Checkpoint del conector y ventana de recuperación</h3>
        {positionsHidden ? <p className="muted">Posiciones ocultas en evaluación.</p> : (
          <div className="cdc-l4-scroll" tabIndex={0} role="region" aria-label="Checkpoint y retención por estrategia (desplazable)">
            <table className="cdc-table cdc-l4-table" data-testid="window-table">
              <caption className="sr-only">restartLsn y retainedFrom por estrategia en el mismo instante virtual</caption>
              <thead>
                <tr>
                  <th scope="col">Estrategia</th><th scope="col" className="num">restartLsn</th><th scope="col" className="num">confirmedCommitLsn</th><th scope="col" className="num">retainedFrom</th>
                  <th scope="col" className="num">Ventana (posiciones)</th><th scope="col">restartLsn ≥ retainedFrom</th><th scope="col">Conector</th>
                </tr>
              </thead>
              <tbody>
                {view.targets.map((t) => {
                  const s = t.state;
                  const window = Math.max(0, s.source.lastLsn - s.source.retainedFrom + 1);
                  const ok = s.connector.restartLsn === null ? null : s.connector.restartLsn >= s.source.retainedFrom;
                  return (
                    <tr key={t.id} data-testid={`window-${t.id}`}>
                      <th scope="row">{t.label}</th>
                      <td className="num mono">{dash(s.connector.restartLsn)}</td>
                      <td className="num mono">{dash(s.connector.confirmedCommitLsn)}</td>
                      <td className="num mono">{s.source.retainedFrom}</td>
                      <td className="num mono">{window}</td>
                      <td data-testid={`window-${t.id}-check`}>{verdictHidden ? 'oculta en evaluación' : ok === null ? 'sin comparar' : ok ? '✓ sí: recuperable' : '✕ no: ventana perdida'}</td>
                      <td>{phasesHidden ? 'oculto en evaluación' : STATUS_TEXT[s.connector.status] ?? s.connector.status}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted cdc-l4-note">restartLsn es la primera posición que el conector necesita volver a leer; retainedFrom, la primera que el origen todavía conserva. Si restartLsn queda por debajo de retainedFrom, la posición necesaria ya no existe.</p>
      </div>

      <div className="cdc-l4-card">
        <h3>Crecimiento del retraso (estrategia mostrada: {view.primary.label})</h3>
        {lagHidden ? <p className="muted">Retraso oculto en evaluación.</p> : (
          <div className="cdc-l4-scroll" tabIndex={0} role="region" aria-label="Serie del retraso (desplazable)">
            <table className="cdc-table cdc-l4-table" data-testid="window-series">
              <caption className="sr-only">Serie del retraso por instante virtual, con milisegundos y posiciones en columnas separadas</caption>
              <thead>
                <tr>
                  <th scope="col" className="num">Reloj (ms)</th><th scope="col">Conector</th><th scope="col" className="num">Última posición</th><th scope="col" className="num">Leída</th>
                  <th scope="col" className="num">Retraso (posiciones)</th><th scope="col" className="num">Espera más antigua (ms)</th><th scope="col" className="num">retainedFrom</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={7} className="muted">Sin cambios en el origen hasta esta operación.</td></tr>}
                {rows.map((r) => (
                  <tr key={r.position} data-clock={r.clock} data-status={phasesHidden ? undefined : r.status}>
                    <td className="num mono">{fmtInt(r.clock)}</td>
                    <td>{phasesHidden ? '—' : STATUS_TEXT[r.status] ?? r.status}</td>
                    <td className="num mono">{r.lastLsn}</td>
                    <td className="num mono">{r.readLsn}</td>
                    <td className="num mono" data-testid={`series-${r.clock}-positions`}>{r.positionsBehind === null ? 'no disponible' : r.positionsBehind}</td>
                    <td className="num mono" data-testid={`series-${r.clock}-ms`}>
                      {fmtInt(r.oldestPendingMs)} <span className="cdc-l4-bar" aria-hidden="true" style={{ width: `${Math.round((r.oldestPendingMs / max) * 60)}px` }} />
                    </td>
                    <td className="num mono">{r.retainedFrom}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="muted cdc-l4-note">Las columnas «posiciones» y «ms» no se pueden sumar ni convertir entre sí: la primera cuenta registros del log; la segunda, tiempo virtual desde el COMMIT del cambio pendiente más antiguo.</p>
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </section>
  );
}

export const windowView: StageViewDef = {
  id: 'l4-window', label: 'Checkpoint y retención', hint: 'restartLsn frente a retainedFrom por estrategia y serie del retraso en ms y en posiciones', Component: WindowView,
};
