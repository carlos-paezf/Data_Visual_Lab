import type { SimulationProps } from '../../../platform/contracts';
import { usePlaybackSnapshot } from '../../../shared/playback/usePlayback';
import { SimulationShell } from '../../../shared/simulation-shell/SimulationShell';
import type { ShellShortcuts } from '../../../shared/simulation-shell/useShortcuts';
import { COMPACT_QUERY } from '../../../shared/ui/hooks';
import { Controls } from '../components/Controls';
import { Header } from '../components/Header';
import { Lanes } from '../components/Lanes';
import { LensArea } from '../components/LensArea';
import { RecordInspector, SidePanel } from '../components/SidePanel';
import { captionOf } from '../content/explain';
import { modes, MODULE_ID, playback, useEtl } from '../state/store';
import { useMode, useView } from '../state/view';
import '../styles/etl.css';

const isCompact = () => window.matchMedia(COMPACT_QUERY).matches;

/** Atajos propios del módulo. Los comunes (Espacio, flechas, R, F) los resuelve el armazón sobre la reproducción. */
const SHORTCUTS: ShellShortcuts = {
  scrollRegions: '.lens-body, .explain, .code-body, .log, .insp-scroll',
  keys: {
    c: () => { const s = useEtl.getState(); s.set({ showSide: !s.showSide }); },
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
  const view = useView();
  const mode = useMode();
  const snapshot = usePlaybackSnapshot(playback);
  const showSide = useEtl((s) => s.showSide);
  const showMetrics = useEtl((s) => s.showMetrics);
  const teacher = useEtl((s) => s.teacher);
  const selected = useEtl((s) => s.selected);
  const fontScale = useEtl((s) => s.fontScale);
  const reducedMotion = useEtl((s) => s.reducedMotion);
  const text = mode.locked ? 'Explicación oculta durante la evaluación.' : captionOf(view.etl.op, view.elt.op);

  return (
    <SimulationShell
      identity={{ id: MODULE_ID, term: meta.term }} rootClass="etl"
      mode={mode.mode} display={{ fontScale, reducedMotion }} playback={playback} shortcuts={SHORTCUTS}
      panels={{ side: showSide, metrics: showMetrics, drawer: teacher }} onPanels={setPanels}
      // Se anuncia la operación al detenerse, no en cada paso de la reproducción automática.
      announcer={<div className="sr-only" role="status" aria-live="polite" data-testid="announcer">{snapshot.status === 'playing' ? '' : `${snapshot.positionLabel}. ${text}`}</div>}
      header={<Header libraryHref={libraryHref} term={meta.term} locked={mode.locked} />}
      stageView={view.chapter.lens}
      stage={(
        <div className="etl-stage">
          <Lanes view={view} />
          <LensArea view={view} locked={mode.locked} />
        </div>
      )}
      caption={<div className="caption" data-testid="caption"><p>{text}</p></div>}
      sideLabel="Panel lateral: código, explicación, historial e inspector"
      side={selected ? <RecordInspector view={view} /> : showSide ? <SidePanel view={view} locked={mode.locked} /> : null}
      controls={<Controls view={view} mode={mode} />}
    />
  );
}
