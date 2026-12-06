import { useMemo } from 'react';
import { chapterById } from '../../chapters';
import { backlogOf } from '../../engine/simulate';
import type { Arch } from '../../engine/types';
import { LANE_NAME, OP_LABEL } from '../../explain';
import { usePlayer } from '../../stores/player';
import { ARCH_TITLE, cop, secs } from '../format';

/** Resumen textual del estado del motor: alternativa al diagrama para lectores de pantalla. */
export function describeState(): string {
  const s = usePlayer.getState();
  const ch = chapterById(s.chapterId);
  if (ch.view === 'cases') return `Capítulo ${ch.id}: ${ch.title}. Casos para discusión.`;
  const op = s.cursor >= 0 ? s.trace.ops[s.cursor] : null;
  const head = `Tiempo simulado ${secs(s.simTime, 2)}. Operación ${Math.max(0, s.cursor + 1)} de ${s.trace.ops.length}`
    + (op ? `: ${LANE_NAME[op.lane]}, ${OP_LABEL[op.type]}${op.rec ? ` de ${op.rec}` : ''}.` : '.');
  if (ch.view === 'windows') {
    const W = s.sim.win;
    const open = W.wins.filter((w) => w.status === 'open').length;
    return `${head} Ventanas: ${W.wins.length}, abiertas ${open}, emitidas ${W.wins.length - open}. Watermark ${secs(W.watermark)}.`
      + (W.dropped.length ? ` Tardíos descartados: ${W.dropped.join(', ')}.` : '');
  }
  const archs: Arch[] = s.trace.config.micro.enabled ? ['batch', 'micro', 'stream'] : ['batch', 'stream'];
  const lines = archs.map((a) => {
    const P = s.sim.pipes[a];
    return `${ARCH_TITLE[a]}: ${P.n.PUBLISHED} publicados, valor ${cop(P.dash.total)}, ${backlogOf(P)} en espera`
      + (P.held.length ? `, ${P.held.length} retenidos aguas arriba` : '')
      + (P.n.REJECTED ? `, ${P.n.REJECTED} rechazados` : '')
      + (P.n.FAILED ? `, ${P.n.FAILED} no completados` : '') + '.';
  });
  return `${head} ${lines.join(' ')}`;
}

/**
 * Región de estado para lectores de pantalla. Durante la reproducción el texto no cambia
 * (no se anuncia cada operación); al pausar o avanzar paso a paso se anuncia el resumen.
 * El mismo texto describe el diagrama (aria-describedby="stage-desc").
 */
export function StatusAnnouncer() {
  const playing = usePlayer((s) => s.playing);
  const cursor = usePlayer((s) => s.cursor);
  const chapterId = usePlayer((s) => s.chapterId);
  const trace = usePlayer((s) => s.trace);
  // El resumen se recalcula solo en pausa (con el cursor, el capítulo o la traza); reproduciendo, la dependencia del cursor se anula.
  const text = useMemo(() => (playing ? 'Reproduciendo.' : describeState()), [playing, playing ? 0 : cursor, chapterId, trace]);
  return <p id="stage-desc" className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-testid="status-text">{text}</p>;
}
