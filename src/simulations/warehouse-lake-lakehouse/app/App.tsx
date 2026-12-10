import { useEffect, useMemo, useRef, useState } from 'react';
import type { SimulationProps } from '../../../platform/contracts';
import { useDeepLink } from '../../../shared/links/deepLink';
import { linkBinding } from '../state/linkBinding';
import { QuestionCard } from '../../../shared/evaluation/QuestionCard';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { SimulationShell } from '../../../shared/simulation-shell/SimulationShell';
import type { ShellShortcuts } from '../../../shared/simulation-shell/useShortcuts';
import { COMPACT_QUERY } from '../../../shared/ui/hooks';
import { useReducedMotion } from '../../../shared/ui/motion';
import { ChapterClosing } from '../components/ChapterClosing';
import { Controls } from '../components/Controls';
import { Header } from '../components/Header';
import { MetricsPanel } from '../components/MetricsPanel';
import { NarrativeCard, NarrativeSlotContext } from '../components/NarrativeCard';
import { SidePanel } from '../components/SidePanel';
import { Stage } from '../components/Stage';
import { TeacherDrawer } from '../components/TeacherDrawer';
import { concealedKeys, questionsOf, QUESTIONS } from '../content/questions';
import { modes, MODULE_ID, playback, useWll } from '../state/store';
import { describe, useMode, useView } from '../state/view';
import '../styles/wll.css';
import '../styles/wll-d.css';
import '../styles/wll-d-a.css';
import '../styles/wll-d-b.css';
import '../styles/wll-e-tx.css';
import '../styles/wll-e-snap.css';
import '../styles/wll-e-compact.css';
import '../styles/wll-e-cost.css';
import '../styles/wll-e-gov.css';
import '../styles/wll-e-lab.css';

const isCompact = () => window.matchMedia(COMPACT_QUERY).matches;

/** Atajos propios del módulo. Los comunes (Espacio, flechas, R, F) los resuelve el armazón sobre la reproducción. */
const SHORTCUTS: ShellShortcuts = {
  scrollRegions: '.wll-narr, .explain, .code-body, .log, .metric-wrap, .drawer-body, .side-body, .wll-view-body, .wll-scroll',
  keys: {
    c: () => { const s = useWll.getState(); s.set({ showSide: !s.showSide }); },
    m: () => { const s = useWll.getState(); s.set({ showMetrics: !s.showMetrics }); },
    d: () => { const s = useWll.getState(); const m = modes.getState().mode; if (m === 'exploration' || m === 'lab') s.set({ teacher: !s.teacher }); },
    // P alterna presentación y exploración; una evaluación protegida solo se abandona desde el selector de modo.
    p: () => { const m = modes.getState().mode; if (m !== 'evaluation') modes.setMode(m === 'presentation' ? 'exploration' : 'presentation'); },
  },
  onEscape: () => {
    const s = useWll.getState();
    if (s.question) s.set({ question: null });
    else if (s.notice) s.set({ notice: null });
    else if (isCompact() && s.teacher) s.set({ teacher: false });
    else if (isCompact() && s.showSide) s.set({ showSide: false });
    else if (isCompact() && s.showMetrics) s.set({ showMetrics: false });
    else s.set({ teacher: false });
  },
};

const setPanels = (patch: { side?: boolean; metrics?: boolean; drawer?: boolean }) => useWll.getState().set({
  ...(patch.side !== undefined ? { showSide: patch.side } : {}),
  ...(patch.metrics !== undefined ? { showMetrics: patch.metrics } : {}),
  ...(patch.drawer !== undefined ? { teacher: patch.drawer } : {}),
});

export function App({ libraryHref, meta }: SimulationProps) {
  useDeepLink(linkBinding);
  const [narrativeSlot, setNarrativeSlot] = useState<HTMLElement | null>(null);
  const view = useView();
  const mode = useMode();
  const snapshot = usePlaybackSnapshot(playback);
  const showSide = useWll((s) => s.showSide);
  const showMetrics = useWll((s) => s.showMetrics);
  const teacher = useWll((s) => s.teacher);
  const fontScale = useWll((s) => s.fontScale);
  const motion = useWll((s) => s.motion);
  const notice = useWll((s) => s.notice);
  const reducedMotion = useReducedMotion(motion);
  const shown = useWll((s) => s.question);
  const set = useWll((s) => s.set);
  const question = shown ? QUESTIONS.find((q) => q.id === shown.id) ?? null : null;
  const hidden = useMemo(() => concealedKeys(view.chapter.id, mode.locked), [view.chapter.id, mode.locked]);
  // Con el candado el anuncio solo informa la posición: el resultado del paso forma parte de la respuesta.
  const spoken = mode.locked ? snapshot.positionLabel : `${snapshot.positionLabel}. ${describe(view, hidden)}`;

  // La Presentación abre sin panel lateral (sin carga extra); se puede volver a abrir con C.
  const previousMode = useRef<string | null>(null);
  useEffect(() => {
    if (mode.mode === 'presentation' && previousMode.current !== 'presentation') set({ showSide: false });
    previousMode.current = mode.mode;
  }, [mode.mode, set]);

  return (
    <SimulationShell
      identity={{ id: MODULE_ID, term: meta.term }} rootClass="wll"
      mode={mode.mode} display={{ fontScale, reducedMotion, motion }} playback={playback} shortcuts={SHORTCUTS}
      panels={{ side: showSide, metrics: showMetrics, drawer: teacher }} onPanels={setPanels}
      announcer={<div className="sr-only" role="status" aria-live="polite" data-testid="announcer">{snapshot.status === 'playing' ? '' : spoken}</div>}
      drawer={teacher && (mode.mode === 'exploration' || mode.mode === 'lab') ? <TeacherDrawer view={view} /> : null}
      header={<Header libraryHref={libraryHref} term={meta.term} locked={mode.locked} />}
      stage={(
        <NarrativeSlotContext.Provider value={narrativeSlot}>
          <div className="wll-stage">
            <div className="wll-scroll" tabIndex={0} role="region" aria-label={`Vista principal del capítulo ${view.chapter.id}`}>
              {notice && (
                <p className="wll-notice" role="status" data-testid="notice">
                  {notice}
                  <button type="button" className="wll-notice-close" onClick={() => set({ notice: null })} aria-label="Cerrar aviso">Cerrar</button>
                </p>
              )}
              <Stage view={view} hidden={hidden} locked={mode.locked} reducedMotion={reducedMotion} />
              <ChapterClosing view={view} hidden={hidden} locked={mode.locked} presentation={mode.mode === 'presentation'} instant={reducedMotion} />
            </div>
            <NarrativeCard view={view} hidden={hidden} locked={mode.locked} />
            <div className="wll-narr-slot" ref={setNarrativeSlot} />
            {question && shown && (
              <QuestionCard question={{ ...question, prompt: `${question.context} ${question.prompt}`, why: `${question.why} Cómo comprobarlo: ${question.demo}` }}
                revealed={shown.revealed} locked={mode.locked}
                onReveal={() => set({ question: { id: question.id, revealed: true } })} onClose={() => set({ question: null })} onContinue={() => set({ question: null })} />
            )}
          </div>
        </NarrativeSlotContext.Provider>
      )}
      metrics={showMetrics ? <MetricsPanel view={view} hidden={hidden} essential={mode.mode === 'presentation'} locked={mode.locked} /> : null}
      sideLabel="Panel lateral: explicación, código, inspector e historial"
      side={showSide ? <SidePanel view={view} locked={mode.locked} hidden={hidden} instant={reducedMotion} /> : null}
      controls={<Controls view={view} mode={mode} hidden={hidden} questions={questionsOf(view.chapter.id)} />}
    />
  );
}
