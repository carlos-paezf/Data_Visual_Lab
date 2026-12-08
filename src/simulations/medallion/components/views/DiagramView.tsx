import { closeRecord, rememberOrigin } from '../../state/focus';
import { useMed } from '../../state/store';
import { Diagram } from '../Diagram';
import { NarrativeCard } from '../NarrativeCard';
import type { StageViewDef, StageViewProps } from './types';

const LEGEND: readonly { glyph: string; text: string }[] = [
  { glyph: '◆', text: 'ficha en Bronze' }, { glyph: '✓', text: 'aceptada o publicada' }, { glyph: '✕', text: 'rechazada' }, { glyph: '⧉', text: 'duplicado' }, { glyph: '⛔', text: 'compuerta bloqueada' },
];

/** Vista por defecto: diagrama de capas con la narrativa de la operación activa (la de los capítulos 1 a 5). */
export function DiagramView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  const layer = useMed((s) => s.layer);
  const record = useMed((s) => s.record);
  const set = useMed((s) => s.set);
  return (
    <>
      <ul className="med-legend" aria-label="Leyenda del diagrama">
        {LEGEND.map((l) => <li key={l.glyph}><span className="glyph" aria-hidden="true">{l.glyph}</span>{l.text}</li>)}
      </ul>
      <Diagram view={view} hidden={hidden} layer={layer} record={record} reducedMotion={reducedMotion}
        onLayer={(node) => set({ layer: node })}
        onRecord={(id, origin) => {
          if (id === null) { closeRecord(); return; }
          rememberOrigin(origin);
          set({ record: id, showSide: true, sideTab: 'record' as const });
        }} />
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const diagramView: StageViewDef = { id: 'diagram', label: 'Diagrama', hint: 'Diagrama de capas con la narrativa de la operación activa', Component: DiagramView };
