import { useMemo } from 'react';
import { fmtInt } from '../../../content/format';
import { OP_LABEL } from '../../../content/narrative';
import { phasesUpTo, retentionSeries, VERDICT_LABEL, verdictAt } from '../../../domain/l4-derive';
import type { LogCdcCfg } from '../../../domain';
import { NarrativeCard } from '../../NarrativeCard';
import type { StageViewDef, StageViewProps } from '../types';

const STATUS_TEXT: Readonly<Record<string, string>> = {
  idle: 'inactivo', snapshotting: 'lectura inicial', streaming: 'leyendo el log', disconnected: 'desconectado', 'recovery-required': 'recovery-required (detenido)', stopped: 'detenido',
};
const fmtMs = (n: number): string => `${fmtInt(n)} ms`;

/** Retención y recuperación (capítulo 14): posiciones del log, retención, retraso con sus unidades y los hitos de la recuperación. */
export function RetentionView({ view, hidden, locked }: StageViewProps) {
  const run = view.primary.run;
  const pos = view.primary.position;
  const cfg = run.config?.strategy === 'log-cdc' ? (run.config as LogCdcCfg) : null;
  const pt = useMemo(() => retentionSeries(run)[pos], [run, pos]);
  const phases = useMemo(() => phasesUpTo(run, pos), [run, pos]);
  const verdict = useMemo(() => verdictAt(run, pos), [run, pos]);
  const positionsHidden = hidden.has('retention:positions');
  const lagHidden = hidden.has('retention:lag');
  const verdictHidden = hidden.has('retention:verdict');
  const phasesHidden = hidden.has('retention:phases');
  const cells = Array.from({ length: pt.lastLsn }, (_, i) => i + 1);
  const keep = cfg?.retention.keepLast;
  const disc = cfg?.disconnect;

  return (
    <section className="cdc-l4 cdc-l4-retention" aria-label="Retención y recuperación del conector" data-testid="retention">
      <div className="cdc-l4-card">
        <h3>Posiciones del log y ventana de retención</h3>
        <p className="muted">
          Estrategia mostrada: {view.primary.label}. Desconexión: {disc ? `${fmtInt(disc.from)} a ${fmtInt(disc.to)} ms` : 'ninguna'}. Retención: {keep === null || keep === undefined ? 'sin límite por posiciones' : `las últimas ${keep} posiciones`}.
        </p>
        {positionsHidden ? <p className="muted">Posiciones ocultas en evaluación.</p> : (
          <>
            <ol className="cdc-l4-strip" aria-label="Posiciones del log" data-testid="retention-strip">
              {cells.length === 0 && <li className="muted">El log aún no tiene registros.</li>}
              {cells.map((n) => {
                const kept = n >= pt.retainedFrom;
                const marks = [n === pt.restartLsn ? 'restartLsn' : null, n === pt.readLsn ? 'última leída' : null].filter((x): x is string => x !== null);
                return (
                  <li key={n} data-lsn={n} data-kept={kept} data-read={n <= pt.readLsn} data-restart={n === pt.restartLsn}>
                    <span className="cdc-l4-lsn mono">{n}</span>
                    <span>{kept ? 'retenida' : 'no disponible'}</span>
                    <span className="muted">{n <= pt.readLsn ? 'leída' : 'sin leer'}</span>
                    {marks.length > 0 && <strong>{marks.join(' · ')}</strong>}
                  </li>
                );
              })}
            </ol>
            <dl className="cdc-l4-kv" data-testid="retention-numbers">
              <div><dt>Última posición del origen</dt><dd className="mono" data-testid="ret-last">{pt.lastLsn}</dd></div>
              <div><dt>Última posición leída</dt><dd className="mono" data-testid="ret-read">{pt.readLsn}</dd></div>
              <div><dt>restartLsn (la posición necesaria)</dt><dd className="mono" data-testid="ret-restart">{pt.restartLsn ?? 'no disponible: aún sin checkpoint'}</dd></div>
              <div><dt>retainedFrom (primera posición disponible)</dt><dd className="mono" data-testid="ret-from">{pt.retainedFrom}</dd></div>
            </dl>
          </>
        )}
      </div>

      <div className="cdc-l4-card">
        <h3>Retraso: en milisegundos y en posiciones</h3>
        {lagHidden ? <p className="muted">Retraso oculto en evaluación.</p> : (
          <>
            <dl className="cdc-l4-kv" data-testid="retention-lag">
              <div><dt>Distancia hasta el origen (posiciones del log)</dt><dd className="mono" data-testid="lag-positions">{pt.positionsBehind === null ? 'no disponible: el conector está detenido' : `${fmtInt(pt.positionsBehind)} posiciones`}</dd></div>
              <div><dt>Cambio confirmado más antiguo sin aplicar (tiempo virtual)</dt><dd className="mono" data-testid="lag-oldest">{fmtMs(pt.oldestPendingMs)}</dd></div>
              <div><dt>Tiempo desde el último COMMIT sin aplicar (métrica del motor)</dt><dd className="mono" data-testid="lag-unapplied">{pt.unappliedMs === null ? 'no disponible: el último cambio ya se aplicó o no hay cambios' : fmtMs(pt.unappliedMs)}</dd></div>
            </dl>
            <p className="muted cdc-l4-note">Las posiciones y los milisegundos son unidades distintas: una posición no equivale a un tiempo fijo, porque depende del ritmo de escritura del origen.</p>
          </>
        )}
      </div>

      <div className="cdc-l4-card" aria-live="polite">
        <h3>Veredicto de la comprobación de retención</h3>
        {verdictHidden ? <p className="muted" data-testid="retention-verdict-hidden">Veredicto oculto en evaluación.</p> : (
          <>
            <p data-testid="retention-verdict" data-verdict={verdict}><strong>{VERDICT_LABEL[verdict]}</strong></p>
            <p className="muted">Conector: {STATUS_TEXT[pt.status] ?? pt.status}. Comprobación (A2): restartLsn {pt.restartLsn ?? '—'} {pt.windowOk === null ? 'sin comparar' : pt.windowOk ? '≥' : '<'} retainedFrom {pt.retainedFrom}.</p>
          </>
        )}
      </div>

      <div className="cdc-l4-card">
        <h3>Hitos de la desconexión y la recuperación</h3>
        {phasesHidden ? <p className="muted">Hitos ocultos en evaluación.</p> : phases.length === 0 ? <p className="muted" data-testid="retention-phases">Todavía no hay desconexión ni recuperación.</p> : (
          <ol className="cdc-l4-phases" data-testid="retention-phases">
            {phases.map((p) => (
              <li key={p.index} data-phase={p.id}>
                <span className="mono">{fmtInt(p.at)} ms</span> · <strong>{OP_LABEL[p.id] ?? p.id}</strong>: {p.effect}
              </li>
            ))}
          </ol>
        )}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </section>
  );
}

export const retentionView: StageViewDef = {
  id: 'l4-retention', label: 'Retención y recuperación', hint: 'Posiciones retenidas, retraso en ms y en posiciones, veredicto y hitos de la recuperación', Component: RetentionView,
};
