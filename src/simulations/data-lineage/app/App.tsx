import { useEffect, useMemo, useRef, useState } from 'react';
import type { SimulationProps } from '../../../platform/contracts';
import { QuestionCard } from '../../../shared/evaluation/QuestionCard';
import { useDeepLink } from '../../../shared/links/deepLink';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { SimulationShell } from '../../../shared/simulation-shell/SimulationShell';
import type { ShellShortcuts } from '../../../shared/simulation-shell/useShortcuts';
import { COMPACT_QUERY } from '../../../shared/ui/hooks';
import { useReducedMotion } from '../../../shared/ui/motion';
import { ChapterClosing } from '../components/ChapterClosing';
import { Controls } from '../components/Controls';
import { Header } from '../components/Header';
import { NarrativeCard, NarrativeSlotContext } from '../components/NarrativeCard';
import { SidePanel } from '../components/SidePanel';
import { Stage } from '../components/Stage';
import { TeacherDrawer } from '../components/TeacherDrawer';
import { concealedKeys, questionsOf, QUESTIONS, resolveQuestion } from '../content/questions';
import { linkBinding } from '../state/linkBinding';
import { modes, MODULE_ID, playback, useDl } from '../state/store';
import { describe, useMode, useView } from '../state/view';
import '../styles/dl.css';

const isCompact = () => window.matchMedia(COMPACT_QUERY).matches;

/** Atajos propios del módulo. Los comunes (Espacio, flechas, R, F) los resuelve el armazón sobre la reproducción. */
const SHORTCUTS: ShellShortcuts = {
  scrollRegions: '.dl-narr, .explain, .drawer-body, .side-body, .dl-view-body, .dl-scroll, .log',
  keys: {
    c: () => { const s = useDl.getState(); s.set({ showSide: !s.showSide }); },
    d: () => { const s = useDl.getState(); if (modes.getState().mode === 'exploration') s.set({ teacher: !s.teacher }); },
    p: () => { const m = modes.getState().mode; if (m !== 'evaluation') modes.setMode(m === 'presentation' ? 'exploration' : 'presentation'); },
  },
  onEscape: () => {
    const s = useDl.getState();
    if (s.question) s.set({ question: null });
    else if (s.notice) s.set({ notice: null });
    else if (isCompact() && s.teacher) s.set({ teacher: false });
    else if (isCompact() && s.showSide) s.set({ showSide: false });
    else s.set({ teacher: false });
  },
};

const setPanels = (patch: { side?: boolean; metrics?: boolean; drawer?: boolean }) => useDl.getState().set({
  ...(patch.side !== undefined ? { showSide: patch.side } : {}),
  ...(patch.drawer !== undefined ? { teacher: patch.drawer } : {}),
});

export function App({ libraryHref, meta }: SimulationProps) {
  useDeepLink(linkBinding);
  const [narrativeSlot, setNarrativeSlot] = useState<HTMLElement | null>(null);
  const view = useView();
  const mode = useMode();
  const snapshot = usePlaybackSnapshot(playback);
  const showSide = useDl((s) => s.showSide);
  const teacher = useDl((s) => s.teacher);
  const fontScale = useDl((s) => s.fontScale);
  const motion = useDl((s) => s.motion);
  const notice = useDl((s) => s.notice);
  const reducedMotion = useReducedMotion(motion);
  const shown = useDl((s) => s.question);
  const set = useDl((s) => s.set);
  const found = shown ? QUESTIONS.find((q) => q.id === shown.id) ?? null : null;
  // Las referencias a variantes se resuelven con el rótulo que el estudiante ve en el selector EN ESTE MODO (hallazgo C1).
  const question = found ? resolveQuestion(found, mode.locked) : null;
  const listed = useMemo(() => questionsOf(view.chapter.id).map((x) => resolveQuestion(x, mode.locked)), [view.chapter.id, mode.locked]);
  const hidden = useMemo(() => concealedKeys(view.chapter.id, mode.locked), [view.chapter.id, mode.locked]);
  const spoken = mode.locked ? snapshot.positionLabel : `${snapshot.positionLabel}. ${describe(view, hidden)}`;

  const previousMode = useRef<string | null>(null);
  useEffect(() => {
    if (mode.mode === 'presentation' && previousMode.current !== 'presentation') set({ showSide: false });
    previousMode.current = mode.mode;
  }, [mode.mode, set]);

  return (
    <SimulationShell
      identity={{ id: MODULE_ID, term: meta.term }} rootClass="dl"
      mode={mode.mode} display={{ fontScale, reducedMotion, motion }} playback={playback} shortcuts={SHORTCUTS}
      panels={{ side: showSide, metrics: false, drawer: teacher }} onPanels={setPanels}
      announcer={<div className="sr-only" role="status" aria-live="polite" data-testid="announcer">{snapshot.status === 'playing' ? '' : spoken}</div>}
      drawer={teacher && mode.mode === 'exploration' ? <TeacherDrawer view={view} /> : null}
      header={<Header libraryHref={libraryHref} term={meta.term} locked={mode.locked} />}
      stage={(
        <NarrativeSlotContext.Provider value={narrativeSlot}>
          <div className="dl-stage">
            <div className="dl-scroll" tabIndex={0} role="region" aria-label={`Vista principal del capítulo ${view.chapter.id}`}>
              {notice && (
                <p className="dl-notice" role="status" data-testid="notice">
                  {notice}
                  <button type="button" className="dl-notice-close" onClick={() => set({ notice: null })} aria-label="Cerrar aviso">Cerrar</button>
                </p>
              )}
              <Stage view={view} hidden={hidden} locked={mode.locked} reducedMotion={reducedMotion} />
              <ChapterClosing view={view} hidden={hidden} locked={mode.locked} presentation={mode.mode === 'presentation'} instant={reducedMotion} />
            </div>
            <NarrativeCard view={view} hidden={hidden} locked={mode.locked} />
            <div className="dl-narr-slot" ref={setNarrativeSlot} />
            {question && shown && (
              <QuestionCard question={{ ...question, prompt: `${question.context} ${question.prompt}`, why: `${question.why} Cómo comprobarlo: ${question.demo}` }}
                revealed={shown.revealed} locked={mode.locked}
                onReveal={() => set({ question: { id: question.id, revealed: true } })} onClose={() => set({ question: null })} onContinue={() => set({ question: null })} />
            )}
          </div>
        </NarrativeSlotContext.Provider>
      )}
      sideLabel="Panel lateral: explicación e historial"
      side={showSide ? <SidePanel view={view} locked={mode.locked} hidden={hidden} /> : null}
      controls={<Controls view={view} mode={mode} hidden={hidden} questions={listed} />}
    />
  );
}
