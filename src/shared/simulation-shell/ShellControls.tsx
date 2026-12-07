import { useState, type ReactNode } from 'react';
import { DisplayControls, type DisplayPatch, type DisplayPrefs } from '../controls/DisplayControls';
import { ModeSelect } from '../controls/ModeSelect';
import { SpeedSelect } from '../controls/SpeedSelect';
import { Timeline, type TimelineMark } from '../controls/Timeline';
import { Toggle, type ToggleSpec } from '../controls/Toggle';
import { Transport, type ChapterNav, type TransportLabels } from '../controls/Transport';
import { EvalDialog, type EvalRequest } from '../evaluation/EvalDialog';
import { QuestionMenu, UnlockAnswersButton } from '../evaluation/EvaluationTools';
import type { Mode, ModeInfo, ModeState } from '../modes/modes';
import type { PlaybackController } from '../playback/contracts';
import { usePlaybackSnapshot } from '../playback/usePlayback';

export interface ShellModes {
  /** Modos que ofrece el módulo, en el orden del selector. */
  available: readonly ModeInfo[];
  state: ModeState;
  /** Aplica el cambio; false si se rechaza. */
  setMode: (mode: Mode, code?: string) => boolean;
  unlockAnswers: (code?: string) => boolean;
  /** Preguntas que el docente puede proyectar durante la evaluación (solo el enunciado). */
  questions?: readonly { id: string; prompt: string }[];
  onShowQuestion?: (id: string) => void;
}

export interface ShellTimeline {
  segment?: readonly [number, number];
  marks?: readonly TimelineMark[];
  info?: ReactNode;
  detail?: ReactNode;
  ariaLabel?: string;
}

/**
 * Región F del armazón: transporte, línea de progreso, velocidad, modos, conmutadores de paneles y
 * preferencias. Solo dibuja lo que el módulo soporta: sin controlador no hay transporte ni línea de
 * progreso; sin velocidades no hay selector; sin modos no hay selector ni herramientas de evaluación.
 */
export function ShellControls({ playback, chapters, transportLabels, timeline, extra, modes, toggles = [], display, onDisplay }: {
  playback: PlaybackController | null;
  chapters?: ChapterNav;
  transportLabels?: Partial<TransportLabels>;
  timeline?: ShellTimeline;
  /** Controles propios del módulo junto a la velocidad (por ejemplo, modalidad de reproducción). */
  extra?: ReactNode;
  modes?: ShellModes;
  /** Conmutadores de paneles y opciones del módulo, ya filtrados por modo. */
  toggles?: readonly ToggleSpec[];
  display: DisplayPrefs;
  onDisplay: (patch: DisplayPatch) => void;
}) {
  const [dialog, setDialog] = useState<EvalRequest | null>(null);
  const evaluating = modes?.state.mode === 'evaluation';
  const chooseMode = (mode: Mode) => {
    if (!modes || mode === modes.state.mode) return;
    if (mode === 'evaluation') setDialog({ kind: 'start' });
    else if (evaluating) setDialog({ kind: 'leave', to: mode });
    else modes.setMode(mode);
  };
  return (
    <footer className="controls">
      {playback
        ? <PlaybackControls playback={playback} chapters={chapters} transportLabels={transportLabels} timeline={timeline} />
        : <Transport controller={null} snapshot={null} chapters={chapters} />}
      {extra}

      <span className="controls-break" aria-hidden="true" />

      {modes && <ModeSelect modes={modes.available} value={modes.state.mode} onChoose={chooseMode} />}

      <div className="modes" role="group" aria-label="Paneles y preferencias">
        {toggles.map(({ id, ...t }) => <Toggle key={id} {...t} />)}
        {modes && evaluating && modes.questions && modes.onShowQuestion && <QuestionMenu questions={modes.questions} onPick={modes.onShowQuestion} />}
        {modes && evaluating && <UnlockAnswersButton unlocked={modes.state.answersUnlocked} onRequest={() => setDialog({ kind: 'unlock' })} />}
        <DisplayControls prefs={display} onChange={onDisplay} />
      </div>
      {modes && dialog && (
        <EvalDialog request={dialog} hasCode={Boolean(modes.state.evalCode)} onClose={() => setDialog(null)}
          onSubmit={(request, code) => (request.kind === 'start' ? modes.setMode('evaluation', code) : request.kind === 'unlock' ? modes.unlockAnswers(code) : modes.setMode(request.to, code))} />
      )}
    </footer>
  );
}

/** Parte de la barra que depende del estado de la reproducción (se actualiza en cada fotograma). */
function PlaybackControls({ playback, chapters, transportLabels, timeline }: {
  playback: PlaybackController; chapters?: ChapterNav; transportLabels?: Partial<TransportLabels>; timeline?: ShellTimeline;
}) {
  const snapshot = usePlaybackSnapshot(playback);
  return (
    <>
      <Transport controller={playback} snapshot={snapshot} chapters={chapters} labels={transportLabels} />
      <Timeline controller={playback} snapshot={snapshot} {...timeline} />
      <SpeedSelect speeds={playback.capabilities.speeds} value={snapshot.speed} onChange={(v) => playback.setSpeed(v)} />
    </>
  );
}
