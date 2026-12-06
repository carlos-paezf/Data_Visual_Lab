import { CHAPTERS, chapterById } from '../../simulations/batch-vs-streaming/chapters';
import { segmentOf, SPEEDS, usePlayer } from '../../stores/player';
import { secs } from '../format';
import { Icon } from './Icons';

export function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => undefined);
}

function Toggle({ on, onClick, icon, label, keyHint, testId }: { on: boolean; onClick: () => void; icon: string; label: string; keyHint?: string; testId?: string }) {
  return (
    <button className={`btn toggle ${on ? 'on' : ''}`} aria-pressed={on} onClick={onClick} data-testid={testId}
      title={`${label}${keyHint ? ` (${keyHint})` : ''}`}>
      <Icon name={icon} size={16} /><span>{label}</span>
    </button>
  );
}

/** Región F: reproducción, navegación, línea de tiempo y modos. */
export function Controls() {
  const s = usePlayer();
  const ch = chapterById(s.chapterId);
  const { trace } = s;
  const [from, to] = segmentOf(ch, trace);
  const idle = ch.view === 'cases';
  const index = CHAPTERS.findIndex((c) => c.id === ch.id);
  const marks = CHAPTERS.filter((c) => c.scenario === ch.scenario && c.segment);
  const pct = (t: number) => `${(t / trace.endTime) * 100}%`;
  const incidents = trace.config.incidents;

  return (
    <footer className="controls">
      <div className="transport" role="group" aria-label="Reproducción">
        <button className="icon-btn" onClick={() => s.setChapter(CHAPTERS[Math.max(0, index - 1)].id)} disabled={index === 0}
          title="Capítulo anterior" aria-label="Capítulo anterior" data-testid="prev-chapter"><Icon name="prev" /></button>
        <button className="icon-btn" onClick={() => s.step(-1)} disabled={idle || s.cursor < 0}
          title="Operación anterior (←)" aria-label="Operación anterior" data-testid="step-back"><Icon name="stepBack" /></button>
        <button className="icon-btn primary" onClick={s.toggle} disabled={idle}
          title={s.playing ? 'Pausar (Espacio)' : 'Reproducir (Espacio)'} aria-label={s.playing ? 'Pausar' : 'Reproducir'} data-testid="play">
          <Icon name={s.playing ? 'pause' : 'play'} size={20} />
        </button>
        <button className="icon-btn" onClick={() => s.step(1)} disabled={idle || s.cursor >= trace.ops.length - 1}
          title="Siguiente operación (→)" aria-label="Siguiente operación" data-testid="step-fwd"><Icon name="stepFwd" /></button>
        <button className="icon-btn" onClick={() => s.setChapter(CHAPTERS[Math.min(CHAPTERS.length - 1, index + 1)].id)} disabled={index === CHAPTERS.length - 1}
          title="Capítulo siguiente" aria-label="Capítulo siguiente" data-testid="next-chapter"><Icon name="next" /></button>
        <button className="icon-btn" onClick={s.restart} disabled={idle}
          title="Reiniciar el capítulo y retirar incidentes (R)" aria-label="Reiniciar" data-testid="restart"><Icon name="restart" /></button>
      </div>

      <div className="timeline">
        <div className="timeline-track">
          <div className="segment" style={{ left: pct(from), width: pct(to - from) }} />
          <div className="fill" style={{ width: pct(s.simTime) }} />
          {marks.map((c) => (
            <span key={c.id} className={`mark ${c.id === ch.id ? 'on' : ''}`} style={{ left: pct((c.segment as number[])[0]) }}>{c.id}</span>
          ))}
          {incidents.map((inc, i) => <span key={i} className="mark incident" style={{ left: pct(inc.at) }} title={`Incidente: ${inc.type}`}>!</span>)}
          <input type="range" min={0} max={trace.endTime} step={10} value={Math.round(s.simTime)} disabled={idle}
            onChange={(e) => { s.pause(); s.seekTime(Number(e.target.value)); }}
            aria-label="Línea de tiempo de la simulación" aria-valuetext={secs(s.simTime, 2)} data-testid="timeline" />
        </div>
        <div className="timeline-info">
          <span>{secs(s.simTime, 2)} / {secs(trace.endTime, 0)}</span>
          <span>operación {Math.max(0, s.cursor + 1)} de {trace.ops.length}</span>
        </div>
      </div>

      <div className="speeds" role="group" aria-label="Velocidad de reproducción">
        {SPEEDS.map((v) => (
          <button key={v} className={s.speed === v ? 'on' : ''} aria-pressed={s.speed === v} onClick={() => s.set({ speed: v })}
            title="La velocidad no altera la lógica ni las métricas simuladas">{v}x</button>
        ))}
      </div>

      <div className="modes" role="group" aria-label="Modos y paneles">
        <Toggle on={s.showCode} onClick={() => s.set({ showCode: !s.showCode })} icon="code" label="Código" keyHint="C" testId="toggle-code" />
        <Toggle on={s.showMetrics} onClick={() => s.set({ showMetrics: !s.showMetrics })} icon="chart" label="Métricas" keyHint="M" testId="toggle-metrics" />
        <Toggle on={s.guided} onClick={() => s.set({ guided: !s.guided })} icon="guide" label="Guiado" keyHint="G: pausas y preguntas automáticas" />
        {!s.presentation && (
          <Toggle on={s.teacher} onClick={() => s.set({ teacher: !s.teacher })} icon="teacher" label="Docente" keyHint="D" testId="toggle-teacher" />
        )}
        <Toggle on={s.presentation} onClick={() => s.set({ presentation: !s.presentation, teacher: false })} icon="screen" label="Presentación" keyHint="P: oculta los controles del docente" />
        <Toggle on={s.reducedMotion} onClick={() => s.set({ reducedMotion: !s.reducedMotion })} icon="motion" label="Sin animación" keyHint="movimiento reducido" />
        <div className="font-scale" role="group" aria-label="Tamaño de la tipografía">
          <button onClick={() => s.set({ fontScale: Math.max(0.85, +(s.fontScale - 0.05).toFixed(2)) })} title="Reducir tipografía (−)" aria-label="Reducir tipografía">A−</button>
          <button onClick={() => s.set({ fontScale: Math.min(1.4, +(s.fontScale + 0.05).toFixed(2)) })} title="Aumentar tipografía (+)" aria-label="Aumentar tipografía">A+</button>
        </div>
        <button className="icon-btn" onClick={toggleFullscreen} title="Pantalla completa (F)" aria-label="Pantalla completa" data-testid="fullscreen"><Icon name="full" /></button>
      </div>
    </footer>
  );
}
