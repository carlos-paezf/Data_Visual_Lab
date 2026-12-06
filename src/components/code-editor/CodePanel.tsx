import { useEffect, useMemo, useRef } from 'react';
import { backlogOf } from '../../engine/simulate';
import type { Lane, SimState, Trace } from '../../engine/types';
import { listingFor, NON_CODE_KEYS, tokenize } from '../../simulations/batch-vs-streaming/code';
import { LANE_NAME, OP_LABEL } from '../../simulations/batch-vs-streaming/explain';
import { chapterById } from '../../simulations/batch-vs-streaming/chapters';
import { usePlayer } from '../../stores/player';
import { cop, secs } from '../format';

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
      ['lag', String(backlogOf(P))], ['state.count', String(P.agg.count)], ['state.total', cop(P.agg.total)],
    ];
  }
  return [
    ['now()', secs(now)], ['next_run', secs(P.sched.nextRun)], ['len(staging)', String(P.n.BUFFERED)],
    ['batch_id', P.sched.current ?? '—'], ['total', cop(P.agg.total)],
  ];
}

function Editor({ lane, sim, trace, now }: { lane: Lane; sim: SimState; trace: Trace; now: number }) {
  const listing = useMemo(() => listingFor(lane, trace.config), [lane, trace.config]);
  const body = useRef<HTMLDivElement>(null);
  const reduced = usePlayer((s) => s.reducedMotion);
  const op = sim.last[lane];
  const activeKey = op?.line;
  const external = activeKey && NON_CODE_KEYS.includes(activeKey);
  const activeIndex = listing && activeKey ? listing.lines.findIndex((l) => l.key === activeKey) : -1;

  useEffect(() => {
    const el = body.current?.querySelector<HTMLElement>('.code-line.active');
    if (el && body.current) {
      const top = el.offsetTop - body.current.clientHeight / 2 + el.clientHeight / 2;
      body.current.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
    }
  }, [activeIndex, op?.i, reduced]);

  if (!listing) return null;
  return (
    <section className="editor" style={{ ['--lane' as string]: `var(--${lane === 'win' ? 'stream' : lane})` }} aria-label={`Código ${listing.file}`}>
      <header className="editor-head">
        <span className="dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="file">{listing.file}</span>
        <span className="kind" title={listing.disclaimer}>{listing.kind}</span>
        <span className="exec">{op ? `▶ ${OP_LABEL[op.type]}` : '○ sin ejecutar'}</span>
      </header>
      <div className="vars" aria-label="Variables">
        {variables(lane, sim, now).map(([k, v]) => (<span key={k}><i>{k}</i> = <b>{v}</b></span>))}
      </div>
      {external && op && <div className="external">Evento externo: {op.note}</div>}
      <div className="code-body" ref={body}>
        {listing.lines.map((line, i) => (
          <div key={i} className={`code-line ${i === activeIndex ? 'active' : ''}`}>
            <span className="ln">{i === activeIndex ? '▶' : i + 1}</span>
            <code>{tokenize(line.text).map((tk, j) => (<span key={j} className={`tk-${tk.t}`}>{tk.v}</span>))}</code>
            {i === activeIndex && op?.note && <span className="annot">{op.note}</span>}
          </div>
        ))}
      </div>
      <footer className="editor-foot">{listing.disclaimer}</footer>
    </section>
  );
}

function Log() {
  const trace = usePlayer((s) => s.trace);
  const cursor = usePlayer((s) => s.cursor);
  const seekTime = usePlayer((s) => s.seekTime);
  const from = Math.max(0, cursor - 59);
  const ops = trace.ops.slice(from, cursor + 1).reverse();
  return (
    <section className="log" aria-label="Historial de operaciones">
      {ops.length === 0 && <p className="muted">Aún no se ha ejecutado ninguna operación.</p>}
      {ops.map((op) => (
        <button key={op.i} className={`log-row lane-${op.lane}`} onClick={() => seekTime(op.t)} title="Ir a este instante">
          <span className="log-t">{secs(op.t, 2)}</span>
          <span className="log-lane">{LANE_NAME[op.lane]}</span>
          <span className="log-op">{OP_LABEL[op.type]}</span>
          <span className="log-note">{op.batch ?? op.rec ?? ''} {op.note ?? ''}</span>
        </button>
      ))}
    </section>
  );
}

/** Región D: código sincronizado con el estado del motor (misma fuente de verdad que el diagrama). */
export function CodePanel() {
  const sim = usePlayer((s) => s.sim);
  const trace = usePlayer((s) => s.trace);
  const now = usePlayer((s) => s.simTime);
  const tab = usePlayer((s) => s.sideTab);
  const set = usePlayer((s) => s.set);
  const view = chapterById(usePlayer((s) => s.chapterId)).view;
  const lanes: Lane[] = view === 'windows' ? ['win'] : trace.config.micro.enabled ? ['batch', 'micro', 'stream'] : ['batch', 'stream'];
  return (
    <div className="code-panel">
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'code'} className={tab === 'code' ? 'on' : ''} onClick={() => set({ sideTab: 'code' })}>Código sincronizado</button>
        <button role="tab" aria-selected={tab === 'log'} className={tab === 'log' ? 'on' : ''} onClick={() => set({ sideTab: 'log' })}>Historial de operaciones</button>
      </div>
      {tab === 'log' ? <Log /> : (
        <div className="editors">
          {lanes.map((lane) => <Editor key={lane} lane={lane} sim={sim} trace={trace} now={now} />)}
        </div>
      )}
    </div>
  );
}
