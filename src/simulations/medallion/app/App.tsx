import { useMemo } from 'react';
import type { SimulationProps } from '../../../platform/contracts';
import { QuestionCard } from '../../../shared/evaluation/QuestionCard';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { SimulationShell } from '../../../shared/simulation-shell/SimulationShell';
import type { ShellShortcuts } from '../../../shared/simulation-shell/useShortcuts';
import { COMPACT_QUERY } from '../../../shared/ui/hooks';
import { useReducedMotion } from '../../../shared/ui/motion';
import { Controls } from '../components/Controls';
import { Diagram } from '../components/Diagram';
import { Header } from '../components/Header';
import { MetricsPanel } from '../components/MetricsPanel';
import { NarrativeCard } from '../components/NarrativeCard';
import { SidePanel } from '../components/SidePanel';
import { TeacherDrawer } from '../components/TeacherDrawer';
import { concealedKeys, questionsOf, QUESTIONS } from '../content/questions';
import { modes, MODULE_ID, playback, useMed } from '../state/store';
import { describe, useMode, useView } from '../state/view';
import '../styles/med.css';

const isCompact = () => window.matchMedia(COMPACT_QUERY).matches;

/** Atajos propios del módulo. Los comunes (Espacio, flechas, R, F) los resuelve el armazón sobre la reproducción. */
const SHORTCUTS: ShellShortcuts = {
  scrollRegions: '.med-narr, .explain, .code-body, .log, .metric-wrap, .drawer-body, .side-body',
  keys: {
    c: () => { const s = useMed.getState(); s.set({ showSide: !s.showSide }); },
    m: () => { const s = useMed.getState(); s.set({ showMetrics: !s.showMetrics }); },
    d: () => { const s = useMed.getState(); const m = modes.getState().mode; if (m === 'exploration' || m === 'lab') s.set({ teacher: !s.teacher }); },
    // P alterna presentación y exploración; una evaluación protegida solo se abandona desde el selector de modo.
    p: () => { const m = modes.getState().mode; if (m !== 'evaluation') modes.setMode(m === 'presentation' ? 'exploration' : 'presentation'); },
  },
  onEscape: () => {
    const s = useMed.getState();
    if (s.question) s.set({ question: null });
    else if (s.notice) s.set({ notice: null });
    else if (isCompact() && s.teacher) s.set({ teacher: false });
    else if (isCompact() && s.showSide) s.set({ showSide: false });
    else if (isCompact() && s.showMetrics) s.set({ showMetrics: false });
    else s.set({ teacher: false });
  },
};

const setPanels = (patch: { side?: boolean; metrics?: boolean; drawer?: boolean }) => useMed.getState().set({
  ...(patch.side !== undefined ? { showSide: patch.side } : {}),
  ...(patch.metrics !== undefined ? { showMetrics: patch.metrics } : {}),
  ...(patch.drawer !== undefined ? { teacher: patch.drawer } : {}),
});

const LEGEND: readonly { glyph: string; text: string }[] = [
  { glyph: '◆', text: 'ficha en Bronze' }, { glyph: '✓', text: 'aceptada o publicada' }, { glyph: '✕', text: 'rechazada' }, { glyph: '⧉', text: 'duplicado' }, { glyph: '⛔', text: 'compuerta bloqueada' },
];

export function App({ libraryHref, meta }: SimulationProps) {
  const view = useView();
  const mode = useMode();
  const snapshot = usePlaybackSnapshot(playback);
  const showSide = useMed((s) => s.showSide);
  const showMetrics = useMed((s) => s.showMetrics);
  const teacher = useMed((s) => s.teacher);
  const fontScale = useMed((s) => s.fontScale);
  const motion = useMed((s) => s.motion);
  const layer = useMed((s) => s.layer);
  const record = useMed((s) => s.record);
  const notice = useMed((s) => s.notice);
  const reducedMotion = useReducedMotion(motion);
  const shown = useMed((s) => s.question);
  const set = useMed((s) => s.set);
  const question = shown ? QUESTIONS.find((q) => q.id === shown.id) ?? null : null;
  const hidden = useMemo(() => concealedKeys(view.chapter.id, mode.locked), [view.chapter.id, mode.locked]);
  // Con el candado el anuncio solo informa la posición: el resultado de la operación forma parte de la respuesta.
  const spoken = mode.locked ? snapshot.positionLabel : `${snapshot.positionLabel}. ${describe(view)}`;

  return (
    <SimulationShell
      identity={{ id: MODULE_ID, term: meta.term }} rootClass="med"
      mode={mode.mode} display={{ fontScale, reducedMotion, motion }} playback={playback} shortcuts={SHORTCUTS}
      panels={{ side: showSide, metrics: showMetrics, drawer: teacher }} onPanels={setPanels}
      announcer={<div className="sr-only" role="status" aria-live="polite" data-testid="announcer">{snapshot.status === 'playing' ? '' : spoken}</div>}
      drawer={teacher && (mode.mode === 'exploration' || mode.mode === 'lab') ? <TeacherDrawer view={view} /> : null}
      header={<Header libraryHref={libraryHref} term={meta.term} locked={mode.locked} />}
      stage={(
        <div className="med-stage">
          {notice && (
            <p className="med-notice" role="status" data-testid="notice">
              {notice}
              <button type="button" className="med-notice-close" onClick={() => set({ notice: null })} aria-label="Cerrar aviso">Cerrar</button>
            </p>
          )}
          <ul className="med-legend" aria-label="Leyenda del diagrama">
            {LEGEND.map((l) => <li key={l.glyph}><span className="glyph" aria-hidden="true">{l.glyph}</span>{l.text}</li>)}
          </ul>
          <Diagram view={view} hidden={hidden} layer={layer} record={record} reducedMotion={reducedMotion}
            onLayer={(node) => set({ layer: node })}
            onRecord={(id) => set({ record: id, ...(id ? { showSide: true, sideTab: 'record' as const } : {}) })} />
          <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={mode.locked} />
          {question && shown && (
            <QuestionCard question={{ ...question, prompt: `${question.context} ${question.prompt}`, why: `${question.why} Cómo comprobarlo: ${question.demo}` }}
              revealed={shown.revealed} locked={mode.locked}
              onReveal={() => set({ question: { id: question.id, revealed: true } })} onClose={() => set({ question: null })} onContinue={() => set({ question: null })} />
          )}
        </div>
      )}
      metrics={showMetrics ? <MetricsPanel view={view} hidden={hidden} /> : null}
      sideLabel="Panel lateral: explicación, código, registro e historial"
      side={showSide ? <SidePanel view={view} locked={mode.locked} hidden={hidden} instant={reducedMotion} /> : null}
      controls={<Controls view={view} mode={mode} questions={questionsOf(view.chapter.id)} />}
    />
  );
}
