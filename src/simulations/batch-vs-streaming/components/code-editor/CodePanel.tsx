import { useMemo } from 'react';
import { consumerLagOf } from '../../engine/simulate';
import type { Lane, SimState } from '../../engine/types';
import { listingFor, NON_CODE_KEYS } from '../../code';
import { LANE_NAME, OP_LABEL } from '../../explain';
import { chapterById } from '../../chapters';
import { usePlayer } from '../../stores/player';
import { cop, secs } from '../format';
import { CodeListing } from '../../../../shared/code-viewer/CodeListing';
import { OperationLog } from '../../../../shared/inspectors/OperationLog';
import { Tabs } from '../../../../shared/ui/Tabs';
import { Reading } from '../pedagogy/Reading';
import { useReducedMotion } from '../../../../shared/ui/motion';

function variables(lane: Lane, sim: SimState, now: number): [string, string][] {
  if (lane === 'win') {
    const W = sim.win;
    return [['watermark', secs(W.watermark)], ['abiertas', String(W.wins.filter((w) => w.status === 'open').length)], ['emitidas', String(W.wins.filter((w) => w.status === 'closed').length)]];
  }
  if (lane === 'source') return [];
  const P = sim.pipes[lane];
  if (lane === 'stream') {
    return [
      ['leído', P.parts.map((x) => x.pos).join(',')], ['commit', P.parts.map((x) => x.committed).join(',')],
      ['lag', String(consumerLagOf(P))], ['state.count', String(P.agg.count)], ['state.total', cop(P.agg.total)],
    ];
  }
  return [
    ['now()', secs(now)], ['next_run', secs(P.sched.nextRun)], ['len(staging)', String(P.n.BUFFERED)],
    ['batch_id', P.sched.current ?? '—'], ['total', cop(P.agg.total)],
  ];
}

function Editor({ lane, now }: { lane: Lane; now: number }) {
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const listing = useMemo(() => listingFor(lane, trace.config), [lane, trace.config]);
  const reduced = useReducedMotion(usePlayer((s) => s.motion));
  const fast = usePlayer((s) => s.speed >= 2);
  if (!listing) return null;
  const op = sim.last[lane];
  const activeKey = op?.line;
  const external = activeKey && NON_CODE_KEYS.includes(activeKey);
  return (
    <CodeListing file={listing.file} kind={listing.kind} kindTitle={listing.disclaimer}
      status={op ? `▶ ${OP_LABEL[op.type]}` : '○ sin ejecutar'}
      variables={variables(lane, sim, now)}
      notice={external && op ? `Evento externo: ${op.note}` : undefined}
      lines={listing.lines} activeIndex={activeKey ? listing.lines.findIndex((l) => l.key === activeKey) : -1}
      annotation={op?.note} footer={listing.disclaimer} instant={reduced || fast}
      style={{ ['--lane' as string]: `var(--${lane === 'win' ? 'stream' : lane})` }} />
  );
}

function Log() {
  const trace = usePlayer((s) => s.trace);
  const cursor = usePlayer((s) => s.cursor);
  const seekTime = usePlayer((s) => s.seekTime);
  const from = Math.max(0, cursor - 59);
  const entries = trace.ops.slice(from, cursor + 1).reverse().map((op) => ({
    key: op.i, at: secs(op.t, 2), source: LANE_NAME[op.lane], sourceClass: `lane-${op.lane}`, label: OP_LABEL[op.type],
    note: `${op.batch ?? op.rec ?? ''} ${op.note ?? ''}`, onSelect: () => seekTime(op.t),
  }));
  return <OperationLog entries={entries} empty="Aún no se ha ejecutado ninguna operación." />;
}

/** Región D: código sincronizado con el estado del motor (misma fuente de verdad que el diagrama). */
export function CodePanel() {
  const trace = usePlayer((s) => s.trace);
  const now = usePlayer((s) => s.simTime);
  const tab = usePlayer((s) => s.sideTab);
  const set = usePlayer((s) => s.set);
  const view = chapterById(usePlayer((s) => s.chapterId)).view;
  // La lectura del resultado compara arquitecturas: no aplica a la vista de ventanas y se oculta durante la evaluación.
  const hidden = usePlayer((s) => s.mode === 'evaluation' && !s.answersUnlocked);
  const canRead = view === 'compare' && !hidden;
  const current = tab === 'reading' && !canRead ? 'code' : tab;
  const lanes: Lane[] = view === 'windows' ? ['win'] : trace.config.micro.enabled ? ['batch', 'micro', 'stream'] : ['batch', 'stream'];
  return (
    <div className="code-panel">
      <Tabs label="Panel lateral" value={current} onChange={(id) => set({ sideTab: id })} panelId="side-panel" items={[
        { id: 'code', label: 'Código', testId: 'side-code', title: 'Código sincronizado con la operación en curso' },
        { id: 'log', label: 'Historial', testId: 'side-log', title: 'Historial de operaciones' },
        ...(canRead ? [{ id: 'reading' as const, label: 'Lectura del resultado', testId: 'side-reading', title: 'Qué muestra el motor y bajo qué condiciones' }] : []),
      ]} />
      <div id="side-panel" role="tabpanel" className="side-panel">
        {current === 'log' && <Log />}
        {current === 'reading' && <Reading />}
        {current === 'code' && (
          <div className="editors">
            {lanes.map((lane) => <Editor key={lane} lane={lane} now={now} />)}
          </div>
        )}
      </div>
    </div>
  );
}
