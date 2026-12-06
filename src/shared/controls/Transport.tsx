import type { PlaybackController, PlaybackSnapshot } from '../playback/contracts';
import { Icon } from '../ui/Icons';

export interface ChapterNav {
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
}

export interface TransportLabels {
  stepBack: string;
  stepForward: string;
  restart: string;
}

const DEFAULT_LABELS: TransportLabels = { stepBack: 'Paso anterior', stepForward: 'Paso siguiente', restart: 'Reiniciar' };

/**
 * Transporte: navegación entre capítulos y reproducción. Solo dibuja los botones de las operaciones
 * que el módulo declara en sus capacidades; un módulo sin reproducción no entrega controlador.
 */
export function Transport({ controller, snapshot, chapters, labels }: {
  controller: PlaybackController | null;
  snapshot: PlaybackSnapshot | null;
  chapters?: ChapterNav;
  labels?: Partial<TransportLabels>;
}) {
  const caps = controller?.capabilities;
  const text = { ...DEFAULT_LABELS, ...labels };
  const playing = snapshot?.status === 'playing';
  if (!chapters && !controller) return null;
  return (
    <div className="transport" role="group" aria-label={controller ? 'Reproducción' : 'Navegación'}>
      {chapters && (
        <button className="icon-btn" onClick={chapters.onPrev} disabled={!chapters.hasPrev}
          title="Capítulo anterior" aria-label="Capítulo anterior" data-testid="prev-chapter"><Icon name="prev" /></button>
      )}
      {controller && snapshot && caps?.stepBack && (
        <button className="icon-btn" onClick={() => controller.step(-1)} disabled={!snapshot.canStepBack}
          title={`${text.stepBack} (←)`} aria-label={text.stepBack} data-testid="step-back"><Icon name="stepBack" /></button>
      )}
      {controller && snapshot && caps?.autoplay && (
        <button className="icon-btn primary" onClick={() => controller.toggle()} disabled={!snapshot.canPlay}
          title={playing ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'} aria-label={playing ? 'Pausar' : 'Reproducir'} data-testid="play">
          <Icon name={playing ? 'pause' : 'play'} size={20} />
        </button>
      )}
      {controller && snapshot && caps?.step && (
        <button className="icon-btn" onClick={() => controller.step(1)} disabled={!snapshot.canStepForward}
          title={`${text.stepForward} (→)`} aria-label={text.stepForward} data-testid="step-fwd"><Icon name="stepFwd" /></button>
      )}
      {chapters && (
        <button className="icon-btn" onClick={chapters.onNext} disabled={!chapters.hasNext}
          title="Capítulo siguiente" aria-label="Capítulo siguiente" data-testid="next-chapter"><Icon name="next" /></button>
      )}
      {controller && snapshot && caps?.restart && (
        <button className="icon-btn" onClick={() => controller.restart()} disabled={!snapshot.canRestart}
          title={`${text.restart} (R)`} aria-label="Reiniciar" data-testid="restart"><Icon name="restart" /></button>
      )}
    </div>
  );
}
