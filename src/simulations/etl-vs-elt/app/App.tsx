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
import { Lanes } from '../components/Lanes';
import { LensArea } from '../components/LensArea';
import { MetricsPanel } from '../components/MetricsPanel';
import { RecordInspector, SidePanel } from '../components/SidePanel';
import { questionsOf, TeacherDrawer } from '../components/TeacherDrawer';
import { QUESTIONS } from '../content/questions';
import { captionOf } from '../content/explain';
import { modes, MODULE_ID, playback, useEtl } from '../state/store';
import { useMode, useView } from '../state/view';
import '../styles/etl.css';
import { useReducedMotion } from '../../../shared/ui/motion';

const isCompact = () => window.matchMedia(COMPACT_QUERY).matches;

/** Atajos propios del módulo. Los comunes (Espacio, flechas, R, F) los resuelve el armazón sobre la reproducción. */
const SHORTCUTS: ShellShortcuts = {
  scrollRegions: '.lens-body, .explain, .code-body, .log, .insp-scroll, .metric-table-wrap, .drawer-body',
  keys: {
    c: () => { const s = useEtl.getState(); s.set({ showSide: !s.showSide }); },
    m: () => { const s = useEtl.getState(); s.set({ showMetrics: !s.showMetrics }); },
    d: () => { const s = useEtl.getState(); const m = modes.getState().mode; if (m === 'exploration' || m === 'lab') s.set({ teacher: !s.teacher }); },
    // P alterna presentación y exploración; una evaluación protegida solo se abandona desde el selector de modo.
    p: () => { const m = modes.getState().mode; if (m !== 'evaluation') modes.setMode(m === 'presentation' ? 'exploration' : 'presentation'); },
  },
  onEscape: () => {
    const s = useEtl.getState();
    if (s.selected || s.question) s.set({ selected: null, question: null });
    // En la maquetación compacta los paneles se superponen al diagrama: Esc los cierra de uno en uno.
    else if (isCompact() && s.teacher) s.set({ teacher: false });
    else if (isCompact() && s.showSide) s.set({ showSide: false });
    else if (isCompact() && s.showMetrics) s.set({ showMetrics: false });
    else s.set({ teacher: false });
  },
};

const setPanels = (patch: { side?: boolean; metrics?: boolean; drawer?: boolean }) => useEtl.getState().set({
  ...(patch.side !== undefined ? { showSide: patch.side } : {}),
  ...(patch.metrics !== undefined ? { showMetrics: patch.metrics } : {}),
  ...(patch.drawer !== undefined ? { teacher: patch.drawer } : {}),
});

export function App({ libraryHref, meta }: SimulationProps) {
  useDeepLink(linkBinding);
  const view = useView();
  const mode = useMode();
  const snapshot = usePlaybackSnapshot(playback);
  const lens = useEtl((s) => s.lens);
  const compact = useMedia(COMPACT_QUERY);
  const showSide = useEtl((s) => s.showSide);
  const showMetrics = useEtl((s) => s.showMetrics);
  const teacher = useEtl((s) => s.teacher);
  const selected = useEtl((s) => s.selected);
  const fontScale = useEtl((s) => s.fontScale);
  const motion = useEtl((s) => s.motion);
  const reducedMotion = useReducedMotion(motion);
  const shown = useEtl((s) => s.question);
  const set = useEtl((s) => s.set);
  const question = shown ? QUESTIONS.find((q) => q.id === shown.id) ?? null : null;
  const script = Boolean(view.chapter.script);
  const text = mode.locked ? 'Explicación oculta durante la evaluación.'
    : view.chapter.script ? 'Compare qué lee de la fuente cada estrategia de extracción y qué deja de ver.' : captionOf(view.etl.op, view.elt.op);

  return (
    <SimulationShell
      identity={{ id: MODULE_ID, term: meta.term }} rootClass="etl"
      mode={mode.mode} display={{ fontScale, reducedMotion, motion }} playback={playback} shortcuts={SHORTCUTS}
      panels={{ side: showSide, metrics: showMetrics, drawer: teacher }} onPanels={setPanels}
      // Se anuncia la operación al detenerse, no en cada paso de la reproducción automática.
      announcer={<div className="sr-only" role="status" aria-live="polite" data-testid="announcer">{snapshot.status === 'playing' ? '' : `${snapshot.positionLabel}. ${text}`}</div>}
      drawer={teacher && (mode.mode === 'exploration' || mode.mode === 'lab') ? <TeacherDrawer view={view} lab={mode.mode === 'lab'} /> : null}
      header={<Header libraryHref={libraryHref} term={meta.term} locked={mode.locked} />}
      stageView={view.chapter.lens}
      stage={(
        <div className={`etl-stage ${view.chapter.script ? 'script' : ''}`}>
          {!view.chapter.script && <Lanes view={view} mini={compact && lens !== 'flow'} locked={mode.locked} />}
          <LensArea view={view} locked={mode.locked} lab={mode.mode === 'lab'} />
          {question && shown && (
            // El contexto abre el enunciado y la demostración cierra la justificación: la tarjeta compartida no cambia.
            <QuestionCard question={{ ...question, prompt: `${question.context} ${question.prompt}`, why: `${question.why} Cómo comprobarlo: ${question.demo}` }}
              revealed={shown.revealed} locked={mode.locked}
              onReveal={() => set({ question: { id: question.id, revealed: true } })} onClose={() => set({ question: null })} onContinue={() => set({ question: null })} />
          )}
        </div>
      )}
      caption={<div className="caption" data-testid="caption"><p>{text}</p></div>}
      metrics={showMetrics && !script ? <MetricsPanel view={view} /> : null}
      sideLabel="Panel lateral: código, explicación, historial e inspector"
      side={script ? null : selected ? <RecordInspector view={view} locked={mode.locked} /> : showSide ? <SidePanel view={view} locked={mode.locked} /> : null}
      controls={<Controls view={view} mode={mode} questions={questionsOf(view.chapter.id)} />}
    />
  );
}
