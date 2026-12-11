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
import { NarrativeSlotContext } from '../components/NarrativeCard';
import { MetricsPanel } from '../components/MetricsPanel';
import { SidePanel } from '../components/SidePanel';
import { Stage } from '../components/Stage';
import { TeacherDrawer } from '../components/TeacherDrawer';
import { concealedKeys, questionsOf, QUESTIONS } from '../content/questions';
import { modes, MODULE_ID, playback, useCdc } from '../state/store';
import { describe, useMode, useView } from '../state/view';
import '../styles/cdc.css';
import '../styles/l1.css';
import '../styles/l2.css';
import '../styles/l3.css';
import '../styles/l4.css';
import '../styles/l5.css';

const isCompact = () => window.matchMedia(COMPACT_QUERY).matches;

/** Atajos propios del módulo. Los comunes (Espacio, flechas, R, F) los resuelve el armazón sobre la reproducción. */
const SHORTCUTS: ShellShortcuts = {
  scrollRegions: '.cdc-narr, .explain, .code-body, .log, .metric-wrap, .drawer-body, .side-body, .cdc-recon-scroll, .cdc-compare, .cdc-json',
  keys: {
    c: () => { const s = useCdc.getState(); s.set({ showSide: !s.showSide }); },
    m: () => { const s = useCdc.getState(); s.set({ showMetrics: !s.showMetrics }); },
    d: () => { const s = useCdc.getState(); const m = modes.getState().mode; if (m === 'exploration' || m === 'lab') s.set({ teacher: !s.teacher }); },
    // P alterna presentación y exploración; una evaluación protegida solo se abandona desde el selector de modo.
    p: () => { const m = modes.getState().mode; if (m !== 'evaluation') modes.setMode(m === 'presentation' ? 'exploration' : 'presentation'); },
  },
  onEscape: () => {
    const s = useCdc.getState();
    if (s.question) s.set({ question: null });
    else if (s.notice) s.set({ notice: null });
    else if (isCompact() && s.teacher) s.set({ teacher: false });
    else if (isCompact() && s.showSide) s.set({ showSide: false });
    else if (isCompact() && s.showMetrics) s.set({ showMetrics: false });
    else s.set({ teacher: false });
  },
};

const setPanels = (patch: { side?: boolean; metrics?: boolean; drawer?: boolean }) => useCdc.getState().set({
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
  const showSide = useCdc((s) => s.showSide);
  const showMetrics = useCdc((s) => s.showMetrics);
  const teacher = useCdc((s) => s.teacher);
  const fontScale = useCdc((s) => s.fontScale);
  const motion = useCdc((s) => s.motion);
  const notice = useCdc((s) => s.notice);
  const reducedMotion = useReducedMotion(motion);
  const shown = useCdc((s) => s.question);
  const set = useCdc((s) => s.set);
  const question = shown ? QUESTIONS.find((q) => q.id === shown.id) ?? null : null;
  const hidden = useMemo(() => concealedKeys(view.chapter.id, mode.locked), [view.chapter.id, mode.locked]);
  // Con el candado el anuncio solo informa la posición: el resultado de la operación forma parte de la respuesta.
  const spoken = mode.locked ? snapshot.positionLabel : `${snapshot.positionLabel}. ${describe(view, hidden)}`;

  // La Presentación abre sin panel lateral (sin carga extra); se puede volver a abrir con C.
  const previousMode = useRef<string | null>(null);
  useEffect(() => {
    if (mode.mode === 'presentation' && previousMode.current !== 'presentation') set({ showSide: false });
    previousMode.current = mode.mode;
  }, [mode.mode, set]);

  return (
    <SimulationShell
      identity={{ id: MODULE_ID, term: meta.term }} rootClass="cdc"
      mode={mode.mode} display={{ fontScale, reducedMotion, motion }} playback={playback} shortcuts={SHORTCUTS}
      panels={{ side: showSide, metrics: showMetrics, drawer: teacher }} onPanels={setPanels}
      announcer={<div className="sr-only" role="status" aria-live="polite" data-testid="announcer">{snapshot.status === 'playing' ? '' : spoken}</div>}
      drawer={teacher && (mode.mode === 'exploration' || mode.mode === 'lab') ? <TeacherDrawer view={view} /> : null}
      header={<Header libraryHref={libraryHref} term={meta.term} locked={mode.locked} />}
      stage={(
        <NarrativeSlotContext.Provider value={narrativeSlot}>
        <div className="cdc-stage">
          <div className="cdc-scroll">
          {notice && (
            <p className="cdc-notice" role="status" data-testid="notice">
              {notice}
              <button type="button" className="cdc-notice-close" onClick={() => set({ notice: null })} aria-label="Cerrar aviso">Cerrar</button>
            </p>
          )}
          <Stage view={view} hidden={hidden} locked={mode.locked} reducedMotion={reducedMotion} />
          <ChapterClosing view={view} hidden={hidden} locked={mode.locked} presentation={mode.mode === 'presentation'} instant={reducedMotion} />
          </div>
          <div className="cdc-narr-slot" ref={setNarrativeSlot} />
          {question && shown && (
            <QuestionCard question={{ ...question, prompt: `${question.context} ${question.prompt}`, why: `${question.why} Cómo comprobarlo: ${question.demo}` }}
              revealed={shown.revealed} locked={mode.locked}
              onReveal={() => set({ question: { id: question.id, revealed: true } })} onClose={() => set({ question: null })} onContinue={() => set({ question: null })} />
          )}
        </div>
        </NarrativeSlotContext.Provider>
      )}
      metrics={showMetrics ? <MetricsPanel view={view} hidden={hidden} essential={mode.mode === 'presentation'} locked={mode.locked} /> : null}
      sideLabel="Panel lateral: explicación, código, evento e historial"
      side={showSide ? <SidePanel view={view} locked={mode.locked} hidden={hidden} instant={reducedMotion} /> : null}
      controls={<Controls view={view} mode={mode} hidden={hidden} questions={questionsOf(view.chapter.id)} />}
    />
  );
}
