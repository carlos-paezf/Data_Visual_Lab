import { useMemo } from 'react';
import { chapterById } from '../../simulations/batch-vs-streaming/chapters';
import { explain } from '../../simulations/batch-vs-streaming/explain';
import { segmentOf, usePlayer } from '../../stores/player';

const ROWS: [keyof ReturnType<typeof explain>, string][] = [
  ['what', '¿Qué está ocurriendo?'],
  ['why', '¿Por qué?'],
  ['component', '¿Qué componente interviene?'],
  ['data', '¿Qué datos se afectan?'],
  ['next', '¿Qué ocurrirá a continuación?'],
  ['contrast', '¿Y en la otra arquitectura?'],
];

/** Región E: explicación derivada de la operación en curso; nunca texto independiente del motor. */
export function ExplainPanel() {
  const chapterId = usePlayer((s) => s.chapterId);
  const trace = usePlayer((s) => s.trace);
  const cursor = usePlayer((s) => s.cursor);
  const sim = usePlayer((s) => s.sim);
  const ch = chapterById(chapterId);
  const op = useMemo(() => {
    if (cursor < 0) return null;
    if (ch.view !== 'windows') return trace.ops[cursor];
    // En la vista de ventanas la explicación sigue al carril de ventanas, no a los pipelines ocultos.
    for (let i = cursor; i >= 0; i--) {
      const lane = trace.ops[i].lane;
      if (lane === 'win' || lane === 'source') return trace.ops[i];
    }
    return null;
  }, [cursor, trace, ch.view]);
  const started = op !== null && op.t > segmentOf(ch, trace)[0] - (ch.segment ? 0 : 1) && ch.view !== 'cases';
  const ex = useMemo(() => (op && started ? explain(op, sim, trace) : null), [op, started, sim, trace]);

  if (!ex) {
    return (
      <section className="explain" aria-live="polite">
        <header><span className="eyebrow">Capítulo {ch.id} · ideas clave</span><h2>{ch.title}</h2></header>
        <ul className="notes">
          {(ch.notes.length ? ch.notes : [ch.objective]).map((n) => <li key={n}>{n}</li>)}
        </ul>
        {ch.view !== 'cases' && <p className="muted">Pulse Reproducir (Espacio) o avance una operación (→).</p>}
      </section>
    );
  }
  return (
    <section className="explain" aria-live="polite" style={{ ['--lane' as string]: `var(--${ex.lane === 'win' ? 'stream' : ex.lane})` }}>
      <header><span className="eyebrow lane-tag">{ex.title}</span></header>
      <dl>
        {ROWS.map(([key, label]) => (
          <div key={key} className={`q q-${key}`}>
            <dt>{label}</dt>
            <dd>{ex[key]}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
