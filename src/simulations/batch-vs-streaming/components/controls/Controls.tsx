import { CHAPTERS, chapterById } from '../../chapters';
import { useState } from 'react';
import { MODES, segmentOf, usePlayer, type Mode } from '../../stores/player';
import { num } from '../format';
import { EvalDialog, type EvalRequest } from '../teacher/EvalDialog';
import { Icon } from '../../../../shared/ui/Icons';
import { DisplayControls } from '../../../../shared/controls/DisplayControls';
import { ModeSelect } from '../../../../shared/controls/ModeSelect';
import { SpeedSelect } from '../../../../shared/controls/SpeedSelect';
import { Timeline, type TimelineMark } from '../../../../shared/controls/Timeline';
import { Toggle } from '../../../../shared/controls/Toggle';
import { Transport } from '../../../../shared/controls/Transport';
import { usePlaybackSnapshot } from '../../../../shared/playback/usePlayback';
import { bvsPlayback } from '../../adapters/playback';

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
  const playback = usePlaybackSnapshot(bvsPlayback);
  const index = CHAPTERS.findIndex((c) => c.id === ch.id);
  const marks: TimelineMark[] = [
    ...CHAPTERS.filter((c) => c.scenario === ch.scenario && c.segment).map((c) => ({ key: `c${c.id}`, at: (c.segment as number[])[0], label: String(c.id), on: c.id === ch.id })),
    ...trace.config.incidents.map((inc, i) => ({ key: `i${i}`, at: inc.at, label: '!', kind: 'incident' as const, title: `Incidente: ${inc.type}` })),
  ];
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
      <Transport controller={bvsPlayback} snapshot={playback}
        chapters={{
          hasPrev: index > 0, hasNext: index < CHAPTERS.length - 1,
          onPrev: () => s.setChapter(CHAPTERS[Math.max(0, index - 1)].id),
          onNext: () => s.setChapter(CHAPTERS[Math.min(CHAPTERS.length - 1, index + 1)].id),
        }}
        labels={{ stepBack: 'Operación anterior', stepForward: 'Siguiente operación', restart: 'Reiniciar el capítulo y retirar incidentes' }} />

      <Timeline controller={bvsPlayback} snapshot={playback} segment={[from, to]} marks={marks}
        detail={`operación ${Math.max(0, s.cursor + 1)} de ${trace.ops.length}`}
        info={(
          <span className="pace" data-testid="pace"
            title={pedagogical
              ? 'Modalidad pedagógica: la reproducción se detiene brevemente entre operaciones que ocurren en el mismo instante. La velocidad elegida es nominal; la efectiva es menor.'
              : 'Modalidad temporal: el tiempo simulado avanza proporcional al tiempo real.'}>
            {pedagogical
              ? `${s.speed}x nominal${effective !== null ? ` · efectiva ≈ ${num(effective)}x` : ''} · con pausas pedagógicas`
              : `${s.speed}x · 1 s real = ${num(s.speed)} s simulados`}
          </span>
        )} />

      <SpeedSelect speeds={bvsPlayback.capabilities.speeds} value={s.speed} onChange={bvsPlayback.setSpeed} />

      <div className="pacing segmented" role="group" aria-label="Modalidad de reproducción">
        <button className={!pedagogical ? 'on' : ''} aria-pressed={!pedagogical} onClick={() => s.set({ pacing: 'temporal' })} data-testid="pacing-temporal"
          title="Temporal: el tiempo simulado avanza proporcional al tiempo real, sin pausas.">Temporal</button>
        <button className={pedagogical ? 'on' : ''} aria-pressed={pedagogical} onClick={() => s.set({ pacing: 'pedagogical' })} data-testid="pacing-pedagogical"
          disabled={Boolean(trace.config.gen)}
          title={trace.config.gen ? 'No disponible con carga generada: hay demasiadas operaciones para pausar en cada una.' : 'Pedagógica: pausa breve entre operaciones del mismo instante para poder leerlas.'}>Pedagógica</button>
      </div>

      <span className="controls-break" aria-hidden="true" />

      <ModeSelect modes={MODES} value={s.mode} onChoose={chooseMode} />

      <div className="modes" role="group" aria-label="Paneles y preferencias">
        <Toggle on={s.showCode} onToggle={() => s.set({ showCode: !s.showCode })} icon="code" label="Código" keyHint="C" testId="toggle-code" />
        <Toggle on={s.showMetrics} onToggle={() => s.set({ showMetrics: !s.showMetrics })} icon="chart" label="Métricas" keyHint="M" testId="toggle-metrics" />
        {s.mode !== 'evaluation' && (
          <Toggle on={s.guided} onToggle={() => s.set({ guided: !s.guided })} icon="guide" label="Guiado" keyHint="G: pausas y preguntas automáticas" />
        )}
        {(s.mode === 'exploration' || s.mode === 'lab') && (
          <Toggle on={s.teacher} onToggle={() => s.set({ teacher: !s.teacher })} icon="teacher" label="Docente" keyHint="D" testId="toggle-teacher" />
        )}
        {s.mode === 'evaluation' && <EvalQuestions />}
        {s.mode === 'evaluation' && (
          <button className={`btn toggle ${s.answersUnlocked ? 'on' : ''}`} onClick={() => !s.answersUnlocked && setDialog({ kind: 'unlock' })}
            aria-pressed={s.answersUnlocked} disabled={s.answersUnlocked} data-testid="unlock-answers"
            title="Solo el docente: permite mostrar respuestas y explicaciones durante la evaluación">
            <Icon name="teacher" size={16} /><span>{s.answersUnlocked ? '🔓 Respuestas autorizadas' : '🔒 Autorizar respuestas'}</span>
          </button>
        )}
        <DisplayControls prefs={{ fontScale: s.fontScale, reducedMotion: s.reducedMotion }} onChange={(patch) => s.set(patch)} />
      </div>
      {dialog && <EvalDialog request={dialog} onClose={() => setDialog(null)} />}
    </footer>
  );
}
