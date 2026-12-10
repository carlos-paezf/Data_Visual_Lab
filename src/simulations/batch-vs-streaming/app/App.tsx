import { SimulationShell } from '../../../shared/simulation-shell/SimulationShell';
import '../styles/diagram.css';
import '../styles/panels.css';
import { MetricsPanel } from '../components/charts/MetricsPanel';
import { CodePanel } from '../components/code-editor/CodePanel';
import { Controls } from '../components/controls/Controls';
import { bvsPlayback } from '../adapters/playback';
import { Header } from '../components/controls/Header';
import { CasesView } from '../components/diagrams/CasesView';
import { NodeDetail } from '../components/diagrams/NodeDetail';
import { Stage } from '../components/diagrams/Stage';
import { WindowsView } from '../components/diagrams/WindowsView';
import { Inspector } from '../components/event-inspector/Inspector';
import { Caption, ExplainPanel } from '../components/pedagogy/ExplainPanel';
import { QuestionCard } from '../components/teacher/QuestionCard';
import { TeacherDrawer } from '../components/teacher/TeacherDrawer';
import { chapterById } from '../chapters';
import type { SimulationProps } from '../../../platform/contracts';
import { useDeepLink } from '../../../shared/links/deepLink';
import { linkBinding } from '../stores/linkBinding';
import { usePlayer } from '../stores/player';
import { COMPACT_QUERY } from '../../../shared/ui/hooks';
import type { ShellShortcuts } from '../../../shared/simulation-shell/useShortcuts';
import { StatusAnnouncer } from '../components/pedagogy/StatusAnnouncer';
import { useReducedMotion } from '../../../shared/ui/motion';

const IDENTITY = { id: 'batch-vs-streaming', term: 'Batch vs. Stream Processing' };

const isCompact = () => window.matchMedia(COMPACT_QUERY).matches;
const setDepth = (depth: 1 | 2 | 3 | 4) => {
  const s = usePlayer.getState();
  if (chapterById(s.chapterId).view !== 'compare') return;
  s.set({ depth, ...(depth === 4 && !isCompact() ? { showCode: true, showMetrics: true } : {}) });
};

/** Atajos propios del módulo. Los comunes (Espacio, flechas, R, F) los resuelve el armazón sobre la reproducción. */
const SHORTCUTS: ShellShortcuts = {
  scrollRegions: '.metric-table-wrap, .explain',
  keys: {
    c: () => { const s = usePlayer.getState(); s.set({ showCode: !s.showCode }); },
    m: () => { const s = usePlayer.getState(); s.set({ showMetrics: !s.showMetrics }); },
    g: () => { const s = usePlayer.getState(); if (s.mode !== 'evaluation') s.set({ guided: !s.guided }); },
    d: () => { const s = usePlayer.getState(); if (s.mode === 'exploration' || s.mode === 'lab') s.set({ teacher: !s.teacher }); },
    // P alterna presentación y exploración; una evaluación protegida solo se abandona desde el selector de modo.
    p: () => { const s = usePlayer.getState(); if (s.mode !== 'evaluation') s.setMode(s.mode === 'presentation' ? 'exploration' : 'presentation'); },
    1: () => setDepth(1), 2: () => setDepth(2), 3: () => setDepth(3), 4: () => setDepth(4),
  },
  onEscape: () => {
    const s = usePlayer.getState();
    if (s.selected || s.node || s.question) s.set({ selected: null, node: null, question: null });
    // En la maquetación compacta los paneles se superponen al diagrama: Esc los cierra de uno en uno.
    else if (isCompact() && s.teacher) s.set({ teacher: false });
    else if (isCompact() && s.showCode) s.set({ showCode: false });
    else if (isCompact() && s.showMetrics) s.set({ showMetrics: false });
    else s.set({ teacher: false });
  },
};

const setPanels = (patch: { side?: boolean; metrics?: boolean; drawer?: boolean }) => usePlayer.getState().set({
  ...(patch.side !== undefined ? { showCode: patch.side } : {}),
  ...(patch.metrics !== undefined ? { showMetrics: patch.metrics } : {}),
  ...(patch.drawer !== undefined ? { teacher: patch.drawer } : {}),
});

export function App({ libraryHref }: SimulationProps) {
  useDeepLink(linkBinding);
  const chapterId = usePlayer((s) => s.chapterId);
  const showCode = usePlayer((s) => s.showCode);
  const showMetrics = usePlayer((s) => s.showMetrics);
  const teacher = usePlayer((s) => s.teacher);
  const motion = usePlayer((s) => s.motion);
  const reducedMotion = useReducedMotion(motion);
  const fontScale = usePlayer((s) => s.fontScale);
  const speed = usePlayer((s) => s.speed);
  const selected = usePlayer((s) => s.selected);
  const node = usePlayer((s) => Boolean(s.node));
  const depth = usePlayer((s) => s.depth);
  const mode = usePlayer((s) => s.mode);
  const sideW = usePlayer((s) => s.sideW);
  const metricsH = usePlayer((s) => s.metricsH);
  const set = usePlayer((s) => s.set);
  const ch = chapterById(chapterId);
  const metrics = showMetrics && ch.view === 'compare';
  const side = showCode || Boolean(selected);
  const moveMs = reducedMotion ? 0 : Math.round(Math.min(480, Math.max(70, 200 / speed)));

  return (
    <SimulationShell
      identity={IDENTITY} rootClass={`bvs depth-${depth}`} style={{ ['--move' as string]: `${moveMs}ms` }}
      mode={mode} display={{ fontScale, reducedMotion, motion }} playback={bvsPlayback} shortcuts={SHORTCUTS}
      panels={{ side: showCode, metrics: showMetrics, drawer: teacher, detail: node }} onPanels={setPanels}
      sizes={{ sideW, metricsH, onChange: set }}
      announcer={<StatusAnnouncer />}
      header={<Header libraryHref={libraryHref} />}
      drawer={teacher ? <TeacherDrawer /> : null}
      stageView={ch.view} stageColClass={ch.chart === 'gantt' && metrics ? 'tall-metrics' : ''}
      stage={(
        <>
          {ch.view === 'compare' && <Stage />}
          {ch.view === 'windows' && <WindowsView />}
          {ch.view === 'cases' && <CasesView />}
          <NodeDetail />
          <QuestionCard />
        </>
      )}
      caption={<Caption />}
      metrics={metrics ? <MetricsPanel /> : null}
      sideLabel="Panel lateral: código, historial y explicación"
      side={side ? (
        <>
          {selected ? <Inspector /> : ch.view !== 'cases' && <CodePanel />}
          {!selected && <ExplainPanel />}
        </>
      ) : null}
      controls={<Controls />}
    />
  );
}
