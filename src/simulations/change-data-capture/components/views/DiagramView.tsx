import { Diagram } from '../Diagram';
import { NarrativeCard } from '../NarrativeCard';
import type { StageViewDef, StageViewProps } from './types';

const LEGEND: readonly { glyph: string; text: string }[] = [
  { glyph: '▶', text: 'nodo activo' }, { glyph: '▢', text: 'celda cambiada' }, { glyph: '┄', text: 'sin confirmar' }, { glyph: '✕', text: 'fila retirada' }, { glyph: '–', text: 'no interviene' },
];

/** Vista principal: diagrama del flujo con la narrativa de la operación activa. */
export function DiagramView({ view, hidden, locked, reducedMotion }: StageViewProps) {
  return (
    <>
      <ul className="cdc-legend" aria-label="Leyenda del diagrama">
        {LEGEND.map((l) => <li key={l.glyph}><span className="glyph" aria-hidden="true">{l.glyph}</span>{l.text}</li>)}
      </ul>
      <div className="cdc-diagram-wrap"><Diagram view={view} hidden={hidden} reducedMotion={reducedMotion} locked={locked} /></div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </>
  );
}

export const diagramView: StageViewDef = { id: 'diagram', label: 'Diagrama', hint: 'Diagrama del flujo con la narrativa de la operación activa', Component: DiagramView };
