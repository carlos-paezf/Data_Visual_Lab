import { useEffect, useState } from 'react';
import '../../../shared/ui/sim-shell.css';
import '../styles/diagram.css';
import '../styles/panels.css';
import { MetricsPanel } from '../components/charts/MetricsPanel';
import { CodePanel } from '../components/code-editor/CodePanel';
import { Controls, toggleFullscreen } from '../components/controls/Controls';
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
import { usePlayer } from '../stores/player';
import { Splitter } from '../../../shared/ui/Splitter';
import { COMPACT_QUERY, useMedia, useViewportScale } from '../../../shared/ui/hooks';
import { StatusAnnouncer } from '../components/pedagogy/StatusAnnouncer';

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
  // Al salir de la simulación (volver a la biblioteca) la reproducción se detiene: no sigue «reproduciendo» sin pantalla.
  useEffect(() => () => usePlayer.getState().pause(), []);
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
      // Pestañas, grupos de opciones y divisores usan las flechas para su propia navegación.
      const role = el?.getAttribute('role');
      if ((role === 'tab' || role === 'radio' || role === 'separator') && (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End')) return;
      if (el?.closest('[role="dialog"]') && e.key !== 'Escape') return;
      // En un deslizador las flechas conservan su función nativa; el resto de atajos sigue activo.
      if (slider && e.key.startsWith('Arrow')) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const s = usePlayer.getState();
      // Espacio activa el control enfocado (botón, enlace o elemento con rol de botón); sin control enfocado, reproduce o pausa.
      const svgButton = role === 'button' && el?.tagName !== 'BUTTON';
      const onButton = el?.tagName === 'BUTTON' || el?.tagName === 'A' || role === 'button' || role === 'tab' || role === 'radio';
      const compare = chapterById(s.chapterId).view === 'compare';
      // Mantener pulsada una tecla no repite los atajos de alternancia; solo las flechas se repiten.
      if (e.repeat && !e.key.startsWith('Arrow')) { if (e.key === ' ') e.preventDefault(); return; }
      switch (e.key) {
        case ' ':
          if (svgButton) { e.preventDefault(); el?.dispatchEvent(new MouseEvent('click', { bubbles: true })); return; }
          if (onButton) return;
          e.preventDefault(); s.toggle(); break;
        case 'ArrowRight': e.preventDefault(); s.step(1); break;
        case 'ArrowLeft': e.preventDefault(); s.step(-1); break;
        case 'r': case 'R': s.restart(); break;
        case 'f': case 'F': toggleFullscreen(); break;
        case 'c': case 'C': s.set({ showCode: !s.showCode }); break;
        case 'm': case 'M': s.set({ showMetrics: !s.showMetrics }); break;
        case 'g': case 'G': if (s.mode !== 'evaluation') s.set({ guided: !s.guided }); break;
        case 'd': case 'D': if (s.mode === 'exploration' || s.mode === 'lab') s.set({ teacher: !s.teacher }); break;
        // P alterna presentación y exploración; una evaluación protegida solo se abandona desde el selector de modo.
        case 'p': case 'P': if (s.mode !== 'evaluation') s.setMode(s.mode === 'presentation' ? 'exploration' : 'presentation'); break;
        case '1': case '2': case '3': case '4':
          if (compare) s.set({ depth: Number(e.key) as 1 | 2 | 3 | 4, ...(e.key === '4' ? { showCode: true, showMetrics: true } : {}) });
          break;
        case 'Escape':
          if (s.selected || s.node || s.question) s.set({ selected: null, node: null, question: null });
          // En la maquetación compacta los paneles se superponen al diagrama: Esc los cierra de uno en uno.
          else if (window.matchMedia(COMPACT_QUERY).matches && s.teacher) s.set({ teacher: false });
          else if (window.matchMedia(COMPACT_QUERY).matches && s.showCode) s.set({ showCode: false });
          else if (window.matchMedia(COMPACT_QUERY).matches && s.showMetrics) s.set({ showMetrics: false });
          else s.set({ teacher: false });
          break;
        default: break;
      }
    };
    // Tras elegir en un selector con el ratón se libera el foco para que los atajos vuelvan a responder.
    // Con teclado el foco se conserva: las flechas siguen recorriendo las opciones.
    let pointer = false;
    const onPointer = () => { pointer = true; };
    const onAnyKey = () => { pointer = false; };
    const onChange = (e: Event) => { if (pointer && (e.target as HTMLElement | null)?.tagName === 'SELECT') (e.target as HTMLElement).blur(); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keydown', onAnyKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    window.addEventListener('change', onChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keydown', onAnyKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
      window.removeEventListener('change', onChange);
    };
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
  const mode = usePlayer((s) => s.mode);
  const sideW = usePlayer((s) => s.sideW);
  const metricsH = usePlayer((s) => s.metricsH);
  const set = usePlayer((s) => s.set);
  const ch = chapterById(chapterId);
  const metrics = showMetrics && ch.view === 'compare';
  // Montaje completo (efectos incluidos): lo usan las pruebas para no actuar a mitad del arranque.
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const compact = useMedia(COMPACT_QUERY);
  const vp = useViewportScale();
  const side = showCode || Boolean(selected);
  const moveMs = reducedMotion ? 0 : Math.round(Math.min(480, Math.max(70, 200 / speed)));

  return (
    <div className={`app bvs depth-${depth} mode-${mode} ${compact ? 'compact' : 'roomy'} ${presentation ? 'presentation' : ''} ${reducedMotion ? 'reduced' : ''} ${teacher && !presentation ? 'with-drawer' : ''}`}
      data-mode={mode} data-ready={ready}
      style={{
        ['--scale' as string]: (presentation ? fontScale * 1.08 : fontScale) * vp, ['--move' as string]: `${moveMs}ms`,
        ...(sideW ? { ['--side-w' as string]: `${sideW}px` } : {}), ...(metricsH ? { ['--metrics-h' as string]: `${metricsH}px` } : {}),
      }}>
      <h1 className="sr-only">Simulación: Batch vs. Stream Processing</h1>
      <StatusAnnouncer />
      <Header libraryHref={libraryHref} />
      <main className={`main ${side ? '' : 'no-side'}`}>
        {teacher && !presentation && <TeacherDrawer />}
        <div className={`stage-col ${metrics ? 'with-metrics' : ''} ${ch.chart === 'gantt' && metrics ? 'tall-metrics' : ''}`}>
          <div className="stage" data-view={ch.view}>
            {ch.view === 'compare' && <Stage />}
            {ch.view === 'windows' && <WindowsView />}
            {ch.view === 'cases' && <CasesView />}
            <NodeDetail />
            <QuestionCard />
          </div>
          {(!side || compact) && <Caption />}
          {metrics && !compact && (
            <Splitter orientation="horizontal" invert label="Alto del panel de métricas" testId="split-metrics"
              value={metricsH ?? Math.round(352 * fontScale * vp)} min={200} max={Math.round(window.innerHeight * 0.6)}
              onChange={(px) => set({ metricsH: px })} onReset={() => set({ metricsH: null })} />
          )}
          {metrics && <MetricsPanel />}
        </div>
        {side && !compact && (
          <Splitter orientation="vertical" invert label="Ancho del panel lateral" testId="split-side"
            value={sideW ?? Math.round(Math.min(640, Math.max(440, window.innerWidth * 0.32)))} min={340} max={Math.round(window.innerWidth * 0.55)}
            onChange={(px) => set({ sideW: px })} onReset={() => set({ sideW: null })} />
        )}
        {side && (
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
