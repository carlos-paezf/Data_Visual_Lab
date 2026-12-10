import type { SimulationProps } from '../../../platform/contracts';
import { useDeepLink } from '../../../shared/links/deepLink';
import { linkBinding } from '../state/linkBinding';
import { QuestionCard } from '../../../shared/evaluation/QuestionCard';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { SimulationShell } from '../../../shared/simulation-shell/SimulationShell';
import type { ShellShortcuts } from '../../../shared/simulation-shell/useShortcuts';
import { COMPACT_QUERY, useMedia } from '../../../shared/ui/hooks';
import { Controls } from '../components/Controls';
import { Header } from '../components/Header';
import { Inspector } from '../components/Inspector';
import { MetricsPanel } from '../components/MetricsPanel';
import { OperationBand } from '../components/OperationBand';
import { SidePanel } from '../components/SidePanel';
import { questionsOf, TeacherDrawer } from '../components/TeacherDrawer';
import { ViewArea } from '../components/ViewArea';
import { QUESTIONS } from '../content/questions';
import { modes, MODULE_ID, playback, useDq } from '../state/store';
import { describe, useMode, useView } from '../state/view';
import '../styles/dq.css';
import { useReducedMotion } from '../../../shared/ui/motion';

const isCompact = () => window.matchMedia(COMPACT_QUERY).matches;

/** Atajos propios del módulo. Los comunes (Espacio, flechas, R, F) los resuelve el armazón sobre la reproducción. */
const SHORTCUTS: ShellShortcuts = {
  scrollRegions: '.lens-body, .explain, .code-body, .log, .insp-scroll, .metric-table-wrap, .drawer-body, .table-wrap, .matrix-wrap',
  keys: {
    c: () => { const s = useDq.getState(); s.set({ showSide: !s.showSide }); },
    m: () => { const s = useDq.getState(); s.set({ showMetrics: !s.showMetrics }); },
    d: () => { const s = useDq.getState(); const m = modes.getState().mode; if (m === 'exploration' || m === 'lab') s.set({ teacher: !s.teacher }); },
    // P alterna presentación y exploración; una evaluación protegida solo se abandona desde el selector de modo.
    p: () => { const m = modes.getState().mode; if (m !== 'evaluation') modes.setMode(m === 'presentation' ? 'exploration' : 'presentation'); },
  },
  onEscape: () => {
    const s = useDq.getState();
    if (s.selected || s.question) { s.select(null); s.set({ question: null }); }
    // En la maquetación compacta los paneles se superponen: Esc los cierra de uno en uno.
    else if (isCompact() && s.teacher) s.set({ teacher: false });
    else if (isCompact() && s.showSide) s.set({ showSide: false });
    else if (isCompact() && s.showMetrics) s.set({ showMetrics: false });
    else s.set({ teacher: false });
  },
};

const setPanels = (patch: { side?: boolean; metrics?: boolean; drawer?: boolean }) => useDq.getState().set({
  ...(patch.side !== undefined ? { showSide: patch.side } : {}),
  ...(patch.metrics !== undefined ? { showMetrics: patch.metrics } : {}),
  ...(patch.drawer !== undefined ? { teacher: patch.drawer } : {}),
});

export function App({ libraryHref, meta }: SimulationProps) {
  useDeepLink(linkBinding);
  const view = useView();
  const mode = useMode();
  const snapshot = usePlaybackSnapshot(playback);
  const compact = useMedia(COMPACT_QUERY);
  const showSide = useDq((s) => s.showSide);
  const showMetrics = useDq((s) => s.showMetrics);
  const teacher = useDq((s) => s.teacher);
  const selected = useDq((s) => s.selected);
  const fontScale = useDq((s) => s.fontScale);
  const motion = useDq((s) => s.motion);
  const reducedMotion = useReducedMotion(motion);
  const shown = useDq((s) => s.question);
  const set = useDq((s) => s.set);
  const question = shown ? QUESTIONS.find((q) => q.id === shown.id) ?? null : null;

  return (
    <SimulationShell
      identity={{ id: MODULE_ID, term: meta.term }} rootClass="dq"
      mode={mode.mode} display={{ fontScale, reducedMotion, motion }} playback={playback} shortcuts={SHORTCUTS}
      panels={{ side: showSide, metrics: showMetrics, drawer: teacher }} onPanels={setPanels}
      // Se anuncia el paso al detenerse, no en cada paso de la reproducción automática.
      announcer={<div className="sr-only" role="status" aria-live="polite" data-testid="announcer">{snapshot.status === 'playing' ? '' : `${snapshot.positionLabel}. ${describe(view, mode.locked)}`}</div>}
      drawer={teacher && (mode.mode === 'exploration' || mode.mode === 'lab') ? <TeacherDrawer view={view} /> : null}
      header={<Header libraryHref={libraryHref} term={meta.term} locked={mode.locked} view={view} />}
      stageView={view.chapter.view}
      stage={(
        <div className="dq-stage">
          <OperationBand view={view} locked={mode.locked} compact={compact} />
          <ViewArea view={view} locked={mode.locked} />
          {question && shown && (
            // El contexto abre el enunciado y la demostración cierra la justificación: la tarjeta compartida no cambia.
            <QuestionCard question={{ ...question, prompt: `${question.context} ${question.prompt}`, why: `${question.why} Cómo comprobarlo: ${question.demo}` }}
              revealed={shown.revealed} locked={mode.locked}
              onReveal={() => set({ question: { id: question.id, revealed: true } })} onClose={() => set({ question: null })} onContinue={() => set({ question: null })} />
          )}
        </div>
      )}
      metrics={showMetrics ? <MetricsPanel view={view} locked={mode.locked} /> : null}
      sideLabel="Panel lateral: código, explicación, historial e inspector"
      side={selected ? <Inspector view={view} locked={mode.locked} /> : showSide ? <SidePanel view={view} locked={mode.locked} /> : null}
      controls={<Controls view={view} mode={mode} questions={questionsOf(view.chapter.id)} />}
    />
  );
}
