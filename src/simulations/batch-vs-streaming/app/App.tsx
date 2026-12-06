import { useEffect } from 'react';
import { MetricsPanel } from '../components/charts/MetricsPanel';
import { CodePanel } from '../components/code-editor/CodePanel';
import { Controls, toggleFullscreen } from '../components/controls/Controls';
import { Header } from '../components/controls/Header';
import { CasesView } from '../components/diagrams/CasesView';
import { NodeDetail } from '../components/diagrams/NodeDetail';
import { Stage } from '../components/diagrams/Stage';
import { WindowsView } from '../components/diagrams/WindowsView';
import { Inspector } from '../components/event-inspector/Inspector';
import { ExplainPanel } from '../components/pedagogy/ExplainPanel';
import { QuestionCard } from '../components/teacher/QuestionCard';
import { TeacherDrawer } from '../components/teacher/TeacherDrawer';
import { chapterById } from '../chapters';
import type { SimulationProps } from '../../../platform/contracts';
import { usePlayer } from '../stores/player';

/** Bucle de reproducción: solo avanza el cursor sobre la traza; nunca calcula lógica. */
function usePlayback(): void {
  const playing = usePlayer((s) => s.playing);
  useEffect(() => {
    if (!playing) return undefined;
    let raf = 0;
    let prev = performance.now();
    const frame = (t: number) => {
      const dt = Math.min(100, t - prev);
      prev = t;
      usePlayer.getState().tick(dt, t);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [playing]);
}

function useShortcuts(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      // No interferir con la escritura ni con controles que usan las mismas teclas.
      const kind = el?.tagName === 'INPUT' ? (el as HTMLInputElement).type : '';
      const slider = kind === 'range';
      const typing = el && ((el.tagName === 'INPUT' && !slider && kind !== 'checkbox') || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if (typing) return;
      // En un deslizador las flechas conservan su función nativa; el resto de atajos sigue activo.
      if (slider && e.key.startsWith('Arrow')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const s = usePlayer.getState();
      // Espacio activa el control enfocado solo dentro de paneles y diálogos; en el resto reproduce o pausa.
      const onButton = (el?.tagName === 'BUTTON' || el?.getAttribute('role') === 'button')
        && Boolean(el?.closest('.drawer, .question, .cases, .inspector, .node-detail, [data-testid="play"]'));
      const compare = chapterById(s.chapterId).view === 'compare';
      switch (e.key) {
        case ' ': if (onButton) return; e.preventDefault(); s.toggle(); break;
        case 'ArrowRight': e.preventDefault(); s.step(1); break;
        case 'ArrowLeft': e.preventDefault(); s.step(-1); break;
        case 'r': case 'R': s.restart(); break;
        case 'f': case 'F': toggleFullscreen(); break;
        case 'c': case 'C': s.set({ showCode: !s.showCode }); break;
        case 'm': case 'M': s.set({ showMetrics: !s.showMetrics }); break;
        case 'g': case 'G': s.set({ guided: !s.guided }); break;
        case 'd': case 'D': if (!s.presentation) s.set({ teacher: !s.teacher }); break;
        case 'p': case 'P': s.set({ presentation: !s.presentation, teacher: false }); break;
        case '1': case '2': case '3': case '4':
          if (compare) s.set({ depth: Number(e.key) as 1 | 2 | 3 | 4, ...(e.key === '4' ? { showCode: true, showMetrics: true } : {}) });
          break;
        case 'Escape':
          if (s.selected || s.node || s.question) s.set({ selected: null, node: null, question: null });
          else s.set({ teacher: false });
          break;
        default: break;
      }
    };
    // Tras elegir en un selector se libera el foco para que los atajos vuelvan a responder.
    const onChange = (e: Event) => { if ((e.target as HTMLElement | null)?.tagName === 'SELECT') (e.target as HTMLElement).blur(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('change', onChange);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('change', onChange); };
  }, []);
}

export function App({ libraryHref }: SimulationProps) {
  usePlayback();
  useShortcuts();
  const chapterId = usePlayer((s) => s.chapterId);
  const showCode = usePlayer((s) => s.showCode);
  const showMetrics = usePlayer((s) => s.showMetrics);
  const teacher = usePlayer((s) => s.teacher);
  const presentation = usePlayer((s) => s.presentation);
  const reducedMotion = usePlayer((s) => s.reducedMotion);
  const fontScale = usePlayer((s) => s.fontScale);
  const speed = usePlayer((s) => s.speed);
  const selected = usePlayer((s) => s.selected);
  const depth = usePlayer((s) => s.depth);
  const ch = chapterById(chapterId);
  const metrics = showMetrics && ch.view === 'compare';
  const moveMs = reducedMotion ? 0 : Math.round(Math.min(480, Math.max(70, 200 / speed)));

  return (
    <div className={`app depth-${depth} ${presentation ? 'presentation' : ''} ${reducedMotion ? 'reduced' : ''} ${teacher && !presentation ? 'with-drawer' : ''}`}
      style={{ ['--scale' as string]: presentation ? fontScale * 1.08 : fontScale, ['--move' as string]: `${moveMs}ms` }}>
      <Header libraryHref={libraryHref} />
      <main className={`main ${showCode || selected ? '' : 'no-side'}`}>
        {teacher && !presentation && <TeacherDrawer />}
        <div className={`stage-col ${metrics ? 'with-metrics' : ''} ${ch.chart === 'gantt' && metrics ? 'tall-metrics' : ''}`}>
          <div className="stage" data-view={ch.view}>
            {ch.view === 'compare' && <Stage />}
            {ch.view === 'windows' && <WindowsView />}
            {ch.view === 'cases' && <CasesView />}
            <NodeDetail />
            <QuestionCard />
          </div>
          {metrics && <MetricsPanel />}
        </div>
        {(showCode || selected) && (
          <div className="side-col">
            {selected ? <Inspector /> : ch.view !== 'cases' && <CodePanel />}
            {!selected && <ExplainPanel />}
          </div>
        )}
      </main>
      <Controls />
    </div>
  );
}
