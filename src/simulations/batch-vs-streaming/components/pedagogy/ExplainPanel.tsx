import { useMemo } from 'react';
import { chapterById } from '../../chapters';
import { explain } from '../../explain';
import { narrate, type Narrative } from '../../narrative';
import { segmentOf, usePlayer } from '../../stores/player';

/** Cada fila declara desde qué nivel de profundidad se muestra: la explicación crece con el nivel elegido. */
const ROWS: [keyof ReturnType<typeof explain>, string, 1 | 2 | 3][] = [
  ['what', '¿Qué está ocurriendo?', 1],
  ['why', '¿Por qué?', 1],
  ['next', '¿Qué ocurrirá a continuación?', 1],
  ['component', '¿Qué componente interviene?', 2],
  ['contrast', '¿Y en la otra arquitectura?', 2],
  ['data', '¿Qué datos se afectan?', 3],
];
const LEVEL = ['', 'Conceptual', 'Arquitectónico', 'Operacional', 'Implementación'];

const NARRATIVE_TITLE: Record<Narrative['kind'], string> = {
  transform: 'Antes y después',
  decision: 'Condición evaluada',
  waiting: 'Condición pendiente',
  failure: 'Consecuencias',
};

/** Narrativa visual de la operación: qué cambió, qué se evaluó, qué falta o qué consecuencias tiene. */
function NarrativeCard({ n }: { n: Narrative }) {
  return (
    <div className={`narrative n-${n.kind}`} data-testid={`narrative-${n.kind}`}>
      <h3>{NARRATIVE_TITLE[n.kind]}</h3>
      {n.kind === 'transform' && (
        <table>
          <thead><tr><th scope="col">Campo</th><th scope="col">Antes</th><th scope="col">Después</th></tr></thead>
          <tbody>
            {n.rows.map((r) => (
              <tr key={r.field} className={r.changed ? 'changed' : ''}>
                <th scope="row">{r.field}</th><td>{r.before}</td><td>{r.changed ? '→ ' : '= '}{r.after}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {n.kind === 'decision' && (
        <>
          <ul>
            {n.checks.map((c) => (
              <li key={c.condition} className={c.ok ? 'ok' : 'ko'}>
                <span className="mark" aria-hidden="true">{c.ok ? '✓' : '✕'}</span>
                <span><code>{c.condition}</code><span className="sr-only">{c.ok ? ': se cumple' : ': no se cumple'}</span> <small>{c.values}</small></span>
              </li>
            ))}
          </ul>
          <p>{n.outcome}</p>
        </>
      )}
      {n.kind === 'waiting' && (<><p><span aria-hidden="true">⏳ </span>{n.condition}</p><p className="muted">{n.progress}</p></>)}
      {n.kind === 'failure' && <ul>{n.consequences.map((c) => <li key={c}><span className="mark" aria-hidden="true">⚠</span><span>{c}</span></li>)}</ul>}
    </div>
  );
}

/** Explicación de la operación en curso, derivada del motor. La comparten el panel lateral y la franja bajo el diagrama. */
function useExplanation() {
  const chapterId = usePlayer((s) => s.chapterId);
  const trace = usePlayer((s) => s.trace);
  const cursor = usePlayer((s) => s.cursor);
  const sim = usePlayer((s) => s.sim);
  const depth = usePlayer((s) => s.depth);
  const hidden = usePlayer((s) => s.mode === 'evaluation' && !s.answersUnlocked);
  const ch = chapterById(chapterId);
  // En modo guiado no se adelanta «qué ocurrirá» mientras quede una pregunta de predicción por plantear.
  const predictionPending = usePlayer((s) => s.guided
    && chapterById(s.chapterId).questions.some((q) => q.at !== undefined && q.at >= s.simTime && !s.asked.includes(q.id)));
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
  const story = useMemo(() => (op && started ? narrate(op, sim, trace) : null), [op, started, sim, trace]);
  return { ch, depth, hidden, predictionPending, ex, story };
}

/**
 * Franja de explicación bajo el diagrama: qué está ocurriendo, en una o dos líneas. Se muestra cuando el panel
 * lateral está cerrado, para que la explicación contextual acompañe siempre a la visualización.
 */
export function Caption() {
  const { ch, hidden, ex } = useExplanation();
  if (ch.view === 'cases') return null;
  const lane = ex ? `var(--${ex.lane === 'win' ? 'stream' : ex.lane})` : 'var(--text-2)';
  return (
    <aside className="caption" aria-label="Qué está ocurriendo" data-testid="caption" style={{ ['--lane' as string]: lane }}>
      {hidden ? <p><b>Modo evaluación</b>Las explicaciones están ocultas hasta que el docente las autorice.</p>
        : ex ? <p><b>{ex.title}</b>{ex.what}</p>
          : <p><b>Capítulo {ch.id}</b>{ch.title}. Pulse Reproducir (Espacio) o avance una operación (→).</p>}
    </aside>
  );
}

/** Región E: explicación derivada de la operación en curso; nunca texto independiente del motor. */
export function ExplainPanel() {
  const { ch, depth, hidden, predictionPending, ex, story } = useExplanation();

  if (hidden) {
    return (
      <section className="explain" tabIndex={0} aria-label="Explicación" data-testid="explain-hidden">
        <header><span className="eyebrow">Modo evaluación</span><h2>{ch.title}</h2></header>
        <p className="locked">🔒 Las explicaciones y las ideas clave están ocultas hasta que el docente las autorice.</p>
        <p className="muted">Observe el diagrama, el código y las métricas para responder.</p>
      </section>
    );
  }
  if (!ex) {
    return (
      <section className="explain" tabIndex={0} aria-label="Ideas clave del capítulo">
        <header><span className="eyebrow">Capítulo {ch.id} · ideas clave</span><h2>{ch.title}</h2></header>
        <ul className="notes">
          {(ch.notes.length ? ch.notes : [ch.objective]).map((n) => <li key={n}>{n}</li>)}
        </ul>
        {ch.view !== 'cases' && <p className="muted">Pulse Reproducir (Espacio) o avance una operación (→).</p>}
      </section>
    );
  }
  return (
    <section className="explain" tabIndex={0} aria-label="Explicación de la operación en curso" style={{ ['--lane' as string]: `var(--${ex.lane === 'win' ? 'stream' : ex.lane})` }}>
      <header><span className="eyebrow lane-tag">{ex.title}</span></header>
      {story && <NarrativeCard n={story} />}
      <dl>
        {ROWS.filter(([key, , from]) => (depth >= from || ch.view === 'windows') && !(key === 'next' && predictionPending)).map(([key, label]) => (
          <div key={key} className={`q q-${key}`}>
            <dt>{label}</dt>
            <dd>{ex[key]}</dd>
          </div>
        ))}
      </dl>
      {predictionPending && <p className="muted" data-testid="next-withheld">«¿Qué ocurrirá a continuación?» se muestra después de la pregunta pendiente de este capítulo.</p>}
      {depth < 3 && ch.view !== 'windows' && (
        <p className="muted explain-more">Nivel {depth} · {LEVEL[depth]}. Suba la profundidad (teclas 1–4) para ver {depth === 1 ? 'el componente, el contraste y los datos afectados' : 'los datos afectados'}.</p>
      )}
    </section>
  );
}
