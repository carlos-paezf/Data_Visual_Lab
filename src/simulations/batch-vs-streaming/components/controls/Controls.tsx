import { CHAPTERS, chapterById } from '../../chapters';
import { useState } from 'react';
import { MODES, segmentOf, SPEEDS, usePlayer, type Mode } from '../../stores/player';
import { num, secs } from '../format';
import { EvalDialog, type EvalRequest } from '../teacher/EvalDialog';
import { Icon } from '../../../../shared/ui/Icons';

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

/** En evaluación el panel docente está cerrado: este menú proyecta cualquier pregunta del capítulo (solo el enunciado). */
function EvalQuestions() {
  const chapterId = usePlayer((s) => s.chapterId);
  const showQuestion = usePlayer((s) => s.showQuestion);
  const [open, setOpen] = useState(false);
  const questions = chapterById(chapterId).questions;
  return (
    <div className="eval-questions" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <button className={`btn toggle ${open ? 'on' : ''}`} aria-expanded={open} aria-controls="eval-question-list" disabled={!questions.length}
        onClick={() => setOpen(!open)} data-testid="eval-questions"
        title={questions.length ? 'Proyectar una pregunta de este capítulo (sin la respuesta)' : 'Este capítulo no tiene preguntas'}>
        <Icon name="question" size={16} /><span>Preguntas ({questions.length})</span>
      </button>
      {open && (
        <ul id="eval-question-list" className="eval-question-list" aria-label="Preguntas del capítulo">
          {questions.map((q, i) => (
            <li key={q.id}>
              <button onClick={() => { setOpen(false); showQuestion(q.id); }} data-testid={`eval-question-${q.id}`}>
                <b>{i + 1}.</b> {q.prompt}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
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
  const [dialog, setDialog] = useState<EvalRequest | null>(null);
  // La modalidad pedagógica solo existe en escenarios con eventos explícitos; la carga generada siempre es temporal.
  const pedagogical = s.pacing === 'pedagogical' && !trace.config.gen;
  const effective = s.playWall > 400 ? s.playSim / s.playWall : null;
  const chooseMode = (mode: Mode) => {
    if (mode === s.mode) return;
    if (mode === 'evaluation') setDialog({ kind: 'start' });
    else if (s.mode === 'evaluation') setDialog({ kind: 'leave', to: mode });
    else s.setMode(mode);
  };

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
          <span className="pace" data-testid="pace"
            title={pedagogical
              ? 'Modalidad pedagógica: la reproducción se detiene brevemente entre operaciones que ocurren en el mismo instante. La velocidad elegida es nominal; la efectiva es menor.'
              : 'Modalidad temporal: el tiempo simulado avanza proporcional al tiempo real.'}>
            {pedagogical
              ? `${s.speed}x nominal${effective !== null ? ` · efectiva ≈ ${num(effective)}x` : ''} · con pausas pedagógicas`
              : `${s.speed}x · 1 s real = ${num(s.speed)} s simulados`}
          </span>
          <span>operación {Math.max(0, s.cursor + 1)} de {trace.ops.length}</span>
        </div>
      </div>

      <div className="speeds segmented" role="group" aria-label="Velocidad de reproducción">
        {SPEEDS.map((v) => (
          <button key={v} className={s.speed === v ? 'on' : ''} aria-pressed={s.speed === v} onClick={() => s.set({ speed: v })}
            title="La velocidad no altera la lógica ni las métricas simuladas">{v}x</button>
        ))}
      </div>

      <div className="pacing segmented" role="group" aria-label="Modalidad de reproducción">
        <button className={!pedagogical ? 'on' : ''} aria-pressed={!pedagogical} onClick={() => s.set({ pacing: 'temporal' })} data-testid="pacing-temporal"
          title="Temporal: el tiempo simulado avanza proporcional al tiempo real, sin pausas.">Temporal</button>
        <button className={pedagogical ? 'on' : ''} aria-pressed={pedagogical} onClick={() => s.set({ pacing: 'pedagogical' })} data-testid="pacing-pedagogical"
          disabled={Boolean(trace.config.gen)}
          title={trace.config.gen ? 'No disponible con carga generada: hay demasiadas operaciones para pausar en cada una.' : 'Pedagógica: pausa breve entre operaciones del mismo instante para poder leerlas.'}>Pedagógica</button>
      </div>

      <span className="controls-break" aria-hidden="true" />

      <div className="mode-select segmented" role="radiogroup" aria-label="Modo de uso"
        onKeyDown={(e) => {
          // Las flechas mueven el foco entre modos; Espacio o Enter eligen (cambiar a evaluación pide confirmación).
          const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
          if (!dir) return;
          e.preventDefault();
          const radios = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
          const i = radios.indexOf(document.activeElement as HTMLButtonElement);
          radios[(i + dir + radios.length) % radios.length]?.focus();
        }}>
        {MODES.map((m) => (
          <button key={m.id} role="radio" aria-checked={s.mode === m.id} tabIndex={s.mode === m.id ? 0 : -1} className={s.mode === m.id ? 'on' : ''} title={m.tip}
            onClick={() => chooseMode(m.id)} data-testid={`mode-${m.id}`}>{m.label}</button>
        ))}
      </div>

      <div className="modes" role="group" aria-label="Paneles y preferencias">
        <Toggle on={s.showCode} onClick={() => s.set({ showCode: !s.showCode })} icon="code" label="Código" keyHint="C" testId="toggle-code" />
        <Toggle on={s.showMetrics} onClick={() => s.set({ showMetrics: !s.showMetrics })} icon="chart" label="Métricas" keyHint="M" testId="toggle-metrics" />
        {s.mode !== 'evaluation' && (
          <Toggle on={s.guided} onClick={() => s.set({ guided: !s.guided })} icon="guide" label="Guiado" keyHint="G: pausas y preguntas automáticas" />
        )}
        {(s.mode === 'exploration' || s.mode === 'lab') && (
          <Toggle on={s.teacher} onClick={() => s.set({ teacher: !s.teacher })} icon="teacher" label="Docente" keyHint="D" testId="toggle-teacher" />
        )}
        {s.mode === 'evaluation' && <EvalQuestions />}
        {s.mode === 'evaluation' && (
          <button className={`btn toggle ${s.answersUnlocked ? 'on' : ''}`} onClick={() => !s.answersUnlocked && setDialog({ kind: 'unlock' })}
            aria-pressed={s.answersUnlocked} disabled={s.answersUnlocked} data-testid="unlock-answers"
            title="Solo el docente: permite mostrar respuestas y explicaciones durante la evaluación">
            <Icon name="teacher" size={16} /><span>{s.answersUnlocked ? '🔓 Respuestas autorizadas' : '🔒 Autorizar respuestas'}</span>
          </button>
        )}
        <Toggle on={s.reducedMotion} onClick={() => s.set({ reducedMotion: !s.reducedMotion })} icon="motion" label="Sin animación" keyHint="movimiento reducido" />
        <div className="font-scale segmented" role="group" aria-label="Tamaño de la tipografía">
          <button onClick={() => s.set({ fontScale: Math.max(0.85, +(s.fontScale - 0.05).toFixed(2)) })} title="Reducir tipografía (−)" aria-label="Reducir tipografía">A−</button>
          <button onClick={() => s.set({ fontScale: Math.min(1.4, +(s.fontScale + 0.05).toFixed(2)) })} title="Aumentar tipografía (+)" aria-label="Aumentar tipografía">A+</button>
        </div>
        <button className="icon-btn" onClick={toggleFullscreen} title="Pantalla completa (F)" aria-label="Pantalla completa" data-testid="fullscreen"><Icon name="full" /></button>
      </div>
      {dialog && <EvalDialog request={dialog} onClose={() => setDialog(null)} />}
    </footer>
  );
}
