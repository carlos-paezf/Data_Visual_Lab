import { Fragment, useMemo, useState, type KeyboardEvent } from 'react';
import { FitSvg } from '../../../../shared/ui/FitSvg';
import { EDGE_KIND_LABEL, NODE_TONE_GLYPH, NODE_TONE_LABEL, qual, STATUS_LABEL } from '../../content/format';
import { layerLabel, type GraphModel, type ViewEdge, type ViewNode } from '../../state/model';

/** Ancho de la caja: crece con el espacio disponible entre MIN_W y MAX_W; la columna mínima (COL) fija el ancho mínimo del lienzo. */
const MIN_W = 92;
const MAX_W = 124;
const GAP = 12;
const COL = MIN_W + GAP;
const NODE_H = 58;
const ROW = 64;
const TOP = 34;
const PAD = 10;
/** Ancho de un carácter monoespaciado a 12 px (la mayor fuente que usa el nombre). */
const CHAR_W = 7.2;
const nodeW = (slot: number): number => Math.min(MAX_W, Math.max(MIN_W, Math.floor(slot) - GAP));
const charsFor = (w: number): number => Math.max(8, Math.floor((w - 10) / CHAR_W));
const DASH: Readonly<Record<ViewEdge['status'], string | undefined>> = { confirmed: undefined, declared: '10 6', inferred: '2 5', unknown: undefined };
/** «Pendiente en este paso»: trazo fino de raya y punto, distinto del largo de «Declarado» y del punteado de «Inferido». */
export const GHOST_DASH = '7 3 1 3';

/**
 * Nombre en dos líneas como máximo, cortando tras `_`, `-` o `.`. Una pieza más larga que la línea se parte en dos con un guion
 * (`transac-` / `ciones`). El nombre completo no se trunca nunca: va también en `title` y `aria-label`.
 */
export function nameLines(name: string, maxChars: number): string[] {
  const pieces = name.split(/(?<=[_\-. ])/).flatMap((p) => {
    if (p.length <= maxChars) return [p];
    const parts = Math.ceil(p.length / (maxChars - 1));
    const size = Math.ceil(p.length / parts);
    return Array.from({ length: parts }, (_, i) => { const s = p.slice(i * size, (i + 1) * size); return i < parts - 1 ? `${s}-` : s; });
  });
  const lines: string[] = [];
  let cur = '';
  for (const p of pieces) {
    if (cur !== '' && (cur + p).trimEnd().length > maxChars) { lines.push(cur.trimEnd()); cur = p; } else cur += p;
  }
  if (cur !== '') lines.push(cur.trimEnd());
  return lines;
}

const nodeX = (n: ViewNode, vw: number, layers: number): number => {
  const slot = Math.max(COL, (vw - PAD * 2) / Math.max(1, layers));
  return PAD + n.layer * slot + (slot - nodeW(slot)) / 2;
};
/** Mueve el foco entre nodos: izquierda/derecha cambia de capa (al nodo de fila más cercana); arriba/abajo recorre la capa. */
function neighbour(nodes: readonly ViewNode[], from: ViewNode, key: string): ViewNode | null {
  const sameLayer = nodes.filter((n) => n.layer === from.layer).sort((a, b) => a.row - b.row);
  if (key === 'ArrowUp' || key === 'ArrowDown') {
    const i = sameLayer.findIndex((n) => n.id === from.id);
    return sameLayer[i + (key === 'ArrowDown' ? 1 : -1)] ?? null;
  }
  const step = key === 'ArrowRight' ? 1 : -1;
  const last = Math.max(...nodes.map((n) => n.layer));
  for (let l = from.layer + step; l >= 0 && l <= last; l += step) {
    const there = nodes.filter((n) => n.layer === l);
    if (there.length > 0) return there.reduce((best, n) => (Math.abs(n.row - from.row) < Math.abs(best.row - from.row) ? n : best));
  }
  return null;
}

/**
 * Líneas del nombre con el guion de corte APARTE: el guion que se inserta al partir una palabra se dibuja como una marca (no como texto) para
 * que el texto visible del nodo siga siendo el nombre exacto y coincida con su nombre accesible (axe: label-content-name-mismatch).
 */
export function nameLineParts(name: string, maxChars: number): { text: string; hyphen: boolean }[] {
  let pos = 0;
  return nameLines(name, maxChars).map((l) => {
    const inserted = l.endsWith('-') && name.slice(pos, pos + l.length) !== l;
    let text = inserted ? l.slice(0, -1) : l;
    pos += text.length;
    if (name[pos] === ' ') { text += ' '; pos += 1; }
    return { text, hyphen: inserted };
  });
}

function NodeText({ n, w }: { n: ViewNode; w: number }) {
  const lines = nameLineParts(n.name, charsFor(w));
  return (
    <text aria-hidden="true">
      <tspan className="tag" x={9} y={16}>{NODE_TONE_GLYPH[n.tone]} {NODE_TONE_LABEL[n.tone]}{' '}</tspan>
      {lines.map((l, i) => <tspan key={i}><tspan className="name" x={9} y={32 + i * 13}>{l.text}</tspan></tspan>)}
    </text>
  );
}
/** Marcas de guion de las palabras partidas (fuera del `<text>`: no son texto). */
function NodeHyphens({ n, w }: { n: ViewNode; w: number }) {
  return <>{nameLineParts(n.name, charsFor(w)).map((l, i) => l.hyphen ? <rect key={i} className="hy" x={9 + l.text.length * 7} y={32 + i * 13 - 4} width={4} height={1.4} aria-hidden="true" /> : null)}</>;
}
export function LineageCanvas({ model, edgeId, onNode, onEdge, reducedMotion }: {
  model: GraphModel; edgeId: string | null; onNode: (id: string) => void; onEdge: (id: string | null) => void; reducedMotion: boolean;
}) {
  const { nodes, edges, ghostNodes, ghostEdges } = model;
  const selected = nodes.find((n) => n.selected)?.id ?? nodes[0]?.id ?? null;
  const [focus, setFocus] = useState<string | null>(null);
  const roving = focus !== null && nodes.some((n) => n.id === focus) ? focus : selected;
  const byId = useMemo(() => new Map([...ghostNodes, ...nodes].map((n) => [n.id, n])), [nodes, ghostNodes]);
  const minW = PAD * 2 + model.layers * COL;
  const minH = TOP + model.rows * ROW + 8;

  const onKey = (e: KeyboardEvent, n: ViewNode) => {
    if (e.key === 'Enter') { e.preventDefault(); onNode(n.id); return; } // Espacio lo activa el atajo del armazón
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const next = neighbour(nodes, n, e.key);
    e.preventDefault();
    if (next) {
      setFocus(next.id);
      const el = (e.currentTarget as SVGGElement).ownerSVGElement?.querySelector<SVGGElement>(`[data-node="${CSS.escape(next.id)}"]`);
      el?.focus();
    }
  };

  const label = `Grafo de linaje: ${nodes.length} nodos y ${edges.length} aristas visibles${ghostEdges.length > 0 ? `; ${ghostEdges.length} aristas pendientes en este paso` : ''}`;
  return (
    <FitSvg minW={minW} minH={minH} className="dl-canvas" label={label}>
      {(vw, vh) => {
        const slot = Math.max(COL, (vw - PAD * 2) / Math.max(1, model.layers));
        const rowH = Math.max(ROW, (vh - TOP - 8) / Math.max(1, model.rows));
        const W = nodeW(slot);
        const pos = (n: ViewNode) => ({ x: nodeX(n, vw, model.layers), y: TOP + n.row * rowH + (rowH - NODE_H) / 2 });
        const pathOf = (e: ViewEdge): string | null => {
          const a = byId.get(e.from);
          const b = byId.get(e.to);
          if (!a || !b) return null;
          const pa = pos(a);
          const pb = pos(b);
          const x1 = pa.x + W;
          const y1 = pa.y + NODE_H / 2;
          const x2 = pb.x;
          const y2 = pb.y + NODE_H / 2;
          const dx = Math.max(24, (x2 - x1) / 2);
          return `M${x1} ${y1} C${x1 + dx} ${y1} ${x2 - dx} ${y2} ${x2} ${y2}`;
        };
        return (
          <g data-testid="lineage-canvas">
            <defs>
              <marker id="dl-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 z" fill="currentColor" /></marker>
            </defs>
            {model.kindsOfLayer.map((kinds, l) => (
              <text key={l} className="dl-layer-label" x={PAD + l * slot + slot / 2} y={20} textAnchor="middle">{layerLabel(kinds)}</text>
            ))}
            <g className="dl-ghosts" aria-hidden="true" data-testid="ghosts">
              {ghostEdges.map((e) => {
                const d = pathOf(e);
                return d && <g key={e.id} className="dl-edge ghost" data-ghost-edge={e.id}><path className="line" d={d} strokeDasharray={GHOST_DASH} markerEnd="url(#dl-arrow)" /></g>;
              })}
              {ghostNodes.map((n) => {
                const p = pos(n);
                return (
                  <g key={n.id} className={`dl-node ghost t-${n.tone}`} data-ghost-node={n.id} transform={`translate(${p.x} ${p.y})`}>
                    <rect width={W} height={NODE_H} rx={7} />
                    <NodeText n={n} w={W} /><NodeHyphens n={n} w={W} />
                  </g>
                );
              })}
            </g>
            <g className="dl-edges">
              {edges.map((e) => {
                const d = pathOf(e);
                if (!d) return null;
                const a = byId.get(e.from)!;
                const b = byId.get(e.to)!;
                const on = e.id === edgeId;
                const x1 = pos(a).x + W;
                const x2 = pos(b).x;
                const my = (pos(a).y + pos(b).y) / 2 + NODE_H / 2;
                return (
                  <g key={e.id} className={`dl-edge s-${e.status} k-${e.kind} ${e.active ? 'active' : ''} ${on ? 'on' : ''} ${reducedMotion ? '' : 'anim'}`}
                    data-edge={e.id} data-status={e.status} data-active={e.active ? 'true' : 'false'}>
                    <path className="hit" d={d} role="button" tabIndex={0} aria-pressed={on} aria-label={`Arista ${qual(e.from)} a ${qual(e.to)}: ${EDGE_KIND_LABEL[e.kind]}, ${STATUS_LABEL[e.status]}`}
                      onClick={() => onEdge(on ? null : e.id)} onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); onEdge(on ? null : e.id); } /* Espacio lo activa el atajo del armazón (un clic): atenderlo aquí alternaría dos veces. */ }} />
                    <path className="line" d={d} strokeDasharray={DASH[e.status]} markerEnd="url(#dl-arrow)" />
                    {e.status === 'unknown' && <text className="q" x={(x1 + x2) / 2} y={my - 4} textAnchor="middle">?</text>}
                    <title>{`${qual(e.from)} → ${qual(e.to)}: ${EDGE_KIND_LABEL[e.kind]}, ${STATUS_LABEL[e.status]}`}</title>
                  </g>
                );
              })}
            </g>
            <g className="dl-nodes" role="group" aria-label="Nodos del grafo (flechas para moverse, Intro para seleccionar)">
              {nodes.map((n) => {
                const p = pos(n);
                return (
                  <Fragment key={n.id}><g className={`dl-node t-${n.tone} ${n.selected ? 'selected' : ''}`} data-node={n.id} transform={`translate(${p.x} ${p.y})`}
                    role="button" tabIndex={n.id === roving ? 0 : -1} aria-pressed={n.selected}
                    aria-label={`${NODE_TONE_GLYPH[n.tone]} ${NODE_TONE_LABEL[n.tone]} ${n.name}: ${qual(n.id)}${n.selected ? ', nodo de partida' : ''}${n.hiddenBeyond > 0 ? `, +${n.hiddenBeyond} ocultos más allá` : ''}`}
                    onClick={() => onNode(n.id)} onKeyDown={(e) => onKey(e, n)} onFocus={() => setFocus(n.id)}>
                    <rect width={W} height={NODE_H} rx={7} />
                    <title>{qual(n.id)}</title>
                  </g>
                  <g className="dl-node-text" aria-hidden="true" pointerEvents="none" transform={`translate(${p.x} ${p.y})`}><NodeText n={n} w={W} /><NodeHyphens n={n} w={W} /></g>
                  {n.hiddenBeyond > 0 && (
                    <g className="dl-more" aria-hidden="true" pointerEvents="none" transform={`translate(${p.x + W - 4} ${p.y})`}><rect x={-26} y={-9} width={30} height={16} rx={8} /><text x={-11} y={3} textAnchor="middle">+{n.hiddenBeyond}</text></g>
)}
                  </Fragment>
                );
              })}
            </g>
          </g>
        );
      }}
    </FitSvg>
  );
}
