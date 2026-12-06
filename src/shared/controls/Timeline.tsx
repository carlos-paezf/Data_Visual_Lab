import type { ReactNode } from 'react';
import type { PlaybackController, PlaybackSnapshot } from '../playback/contracts';

export interface TimelineMark {
  key: string;
  /** Posición lógica de la marca. */
  at: number;
  label: string;
  on?: boolean;
  /** `incident` la destaca como suceso anómalo. */
  kind?: 'incident';
  title?: string;
}

/**
 * Línea de progreso. Con la capacidad de salto es además un deslizador; sin ella solo informa.
 * Trabaja con la posición lógica del módulo (tiempo, pasos, estados…): no supone segundos.
 */
export function Timeline({ controller, snapshot, segment, marks = [], info, detail, ariaLabel = 'Línea de tiempo de la simulación' }: {
  controller: PlaybackController;
  snapshot: PlaybackSnapshot;
  /** Tramo destacado del rango (por ejemplo, el del capítulo actual). */
  segment?: readonly [number, number];
  marks?: readonly TimelineMark[];
  /** Texto central (ritmo de reproducción u otra aclaración del módulo). */
  info?: ReactNode;
  /** Texto derecho (por ejemplo, «operación 12 de 92»). */
  detail?: ReactNode;
  ariaLabel?: string;
}) {
  const { min, max } = snapshot;
  const span = max - min || 1;
  const pct = (at: number) => `${((at - min) / span) * 100}%`;
  return (
    <div className="timeline">
      <div className="timeline-track">
        {segment && <div className="segment" style={{ left: pct(segment[0]), width: `${((segment[1] - segment[0]) / span) * 100}%` }} />}
        <div className="fill" style={{ width: pct(snapshot.position) }} />
        {marks.map((m) => (
          <span key={m.key} className={`mark ${m.on ? 'on' : ''} ${m.kind ?? ''}`} style={{ left: pct(m.at) }} title={m.title}>{m.label}</span>
        ))}
        {controller.capabilities.seek && (
          <input type="range" min={min} max={max} step={snapshot.seekStep} value={Math.round(snapshot.position)} disabled={!snapshot.canSeek}
            onChange={(e) => { controller.pause(); controller.seek(Number(e.target.value)); }}
            aria-label={ariaLabel} aria-valuetext={snapshot.positionLabel} data-testid="timeline" />
        )}
      </div>
      <div className="timeline-info">
        <span>{snapshot.positionLabel} / {snapshot.rangeLabel}</span>
        {info}
        {detail && <span>{detail}</span>}
      </div>
    </div>
  );
}
