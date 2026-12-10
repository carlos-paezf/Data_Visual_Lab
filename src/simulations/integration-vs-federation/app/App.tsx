import { useMemo } from 'react';
import type { SimulationProps } from '../../../platform/contracts';
import { useDeepLink } from '../../../shared/links/deepLink';
import { linkBinding } from '../state/linkBinding';
import { QuestionCard } from '../../../shared/evaluation/QuestionCard';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { SimulationShell } from '../../../shared/simulation-shell/SimulationShell';
import type { ShellShortcuts } from '../../../shared/simulation-shell/useShortcuts';
import { COMPACT_QUERY } from '../../../shared/ui/hooks';
import { useReducedMotion } from '../../../shared/ui/motion';
import { Controls } from '../components/Controls';
import { Header } from '../components/Header';
import { MetricsPanel } from '../components/MetricsPanel';
import { SidePanel } from '../components/SidePanel';
import { Stage } from '../components/Stage';
import { TeacherDrawer } from '../components/TeacherDrawer';
import { concealedKeys, QUESTIONS, questionsOf } from '../content/questions';
import { modes, MODULE_ID, playback, useIvf } from '../state/store';
import { describe, useMode, useView } from '../state/view';
import '../styles/ivf.css';

const isCompact = () => window.matchMedia(COMPACT_QUERY).matches;

/** Atajos propios del módulo. Los comunes (Espacio, flechas, R, F) los resuelve el armazón sobre la reproducción. */
const SHORTCUTS: ShellShortcuts = {
  scrollRegions: '.lens-body, .explain, .code-body, .log, .metric-wrap, .drawer-body',
  keys: {
    c: () => { const s = useIvf.getState(); s.set({ showSide: !s.showSide }); },
    m: () => { const s = useIvf.getState(); s.set({ showMetrics: !s.showMetrics }); },
    d: () => { const s = useIvf.getState(); const m = modes.getState().mode; if (m === 'exploration' || m === 'lab') s.set({ teacher: !s.teacher }); },
    // P alterna presentación y exploración; una evaluación protegida solo se abandona desde el selector de modo.
    p: () => { const m = modes.getState().mode; if (m !== 'evaluation') modes.setMode(m === 'presentation' ? 'exploration' : 'presentation'); },
  },
  onEscape: () => {
    const s = useIvf.getState();
    if (s.question) s.set({ question: null });
    // En la maquetación compacta los paneles se superponen: Esc los cierra de uno en uno.
    else if (isCompact() && s.teacher) s.set({ teacher: false });
    else if (isCompact() && s.showSide) s.set({ showSide: false });
    else if (isCompact() && s.showMetrics) s.set({ showMetrics: false });
    else s.set({ teacher: false });
  },
};

const setPanels = (patch: { side?: boolean; metrics?: boolean; drawer?: boolean }) => useIvf.getState().set({
  ...(patch.side !== undefined ? { showSide: patch.side } : {}),
  ...(patch.metrics !== undefined ? { showMetrics: patch.metrics } : {}),
  ...(patch.drawer !== undefined ? { teacher: patch.drawer } : {}),
});

export function App({ libraryHref, meta }: SimulationProps) {
  useDeepLink(linkBinding);
  const view = useView();
  const mode = useMode();
  const snapshot = usePlaybackSnapshot(playback);
  const showSide = useIvf((s) => s.showSide);
  const showMetrics = useIvf((s) => s.showMetrics);
  const teacher = useIvf((s) => s.teacher);
  const fontScale = useIvf((s) => s.fontScale);
  const motion = useIvf((s) => s.motion);
  const reducedMotion = useReducedMotion(motion);
  const shown = useIvf((s) => s.question);
  const set = useIvf((s) => s.set);
  const question = shown ? QUESTIONS.find((q) => q.id === shown.id) ?? null : null;
  const hidden = useMemo(() => concealedKeys(view.chapter.id, mode.locked), [view.chapter.id, mode.locked]);

  return (
    <SimulationShell
      identity={{ id: MODULE_ID, term: meta.term }} rootClass="ivf"
      mode={mode.mode} display={{ fontScale, reducedMotion, motion }} playback={playback} shortcuts={SHORTCUTS}
      panels={{ side: showSide, metrics: showMetrics, drawer: teacher }} onPanels={setPanels}
      // Se anuncia el estado al detenerse, no en cada paso de la reproducción automática.
      announcer={<div className="sr-only" role="status" aria-live="polite" data-testid="announcer">{snapshot.status === 'playing' ? '' : `${snapshot.positionLabel}. ${describe(view)}`}</div>}
      drawer={teacher && (mode.mode === 'exploration' || mode.mode === 'lab') ? <TeacherDrawer view={view} /> : null}
      header={<Header libraryHref={libraryHref} term={meta.term} locked={mode.locked} />}
      stageView={view.chapter.stage}
      stage={(
        <div className="ivf-stage">
          <Stage view={view} locked={mode.locked} hidden={hidden} />
          {question && shown && (
            // El contexto abre el enunciado y la demostración cierra la justificación: la tarjeta compartida no cambia.
            <QuestionCard question={{ ...question, prompt: `${question.context} ${question.prompt}`, why: `${question.why} Cómo comprobarlo: ${question.demo}` }}
              revealed={shown.revealed} locked={mode.locked}
              onReveal={() => set({ question: { id: question.id, revealed: true } })} onClose={() => set({ question: null })} onContinue={() => set({ question: null })} />
          )}
        </div>
      )}
      metrics={showMetrics ? <MetricsPanel view={view} hidden={hidden} /> : null}
      sideLabel="Panel lateral: código, explicación e historial"
      side={showSide ? <SidePanel view={view} locked={mode.locked} hidden={hidden} /> : null}
      controls={<Controls view={view} mode={mode} questions={questionsOf(view.chapter.id)} />}
    />
  );
}
