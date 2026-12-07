import { CHAPTERS, chapterById } from '../../chapters';
import { MODES, segmentOf, usePlayer } from '../../stores/player';
import { num } from '../format';
import type { TimelineMark } from '../../../../shared/controls/Timeline';
import type { ToggleSpec } from '../../../../shared/controls/Toggle';
import { ShellControls } from '../../../../shared/simulation-shell/ShellControls';
import { bvsPlayback } from '../../adapters/playback';
import { useReducedMotion } from '../../../../shared/ui/motion';

/** Región F: la barra del armazón con la línea de tiempo, la modalidad de reproducción y los paneles del módulo. */
export function Controls() {
  const s = usePlayer();
  const reducedMotion = useReducedMotion(s.motion);
  const ch = chapterById(s.chapterId);
  const { trace } = s;
  const [from, to] = segmentOf(ch, trace);
  const index = CHAPTERS.findIndex((c) => c.id === ch.id);
  const marks: TimelineMark[] = [
    ...CHAPTERS.filter((c) => c.scenario === ch.scenario && c.segment).map((c) => ({ key: `c${c.id}`, at: (c.segment as number[])[0], label: String(c.id), on: c.id === ch.id })),
    ...trace.config.incidents.map((inc, i) => ({ key: `i${i}`, at: inc.at, label: '!', kind: 'incident' as const, title: `Incidente: ${inc.type}` })),
  ];
  // La modalidad pedagógica solo existe en escenarios con eventos explícitos; la carga generada siempre es temporal.
  const pedagogical = s.pacing === 'pedagogical' && !trace.config.gen;
  const effective = s.playWall > 400 ? s.playSim / s.playWall : null;
  const toggles: ToggleSpec[] = [
    { id: 'code', on: s.showCode, onToggle: () => s.set({ showCode: !s.showCode }), icon: 'code', label: 'Código', keyHint: 'C', testId: 'toggle-code', panel: 'side' },
    { id: 'metrics', on: s.showMetrics, onToggle: () => s.set({ showMetrics: !s.showMetrics }), icon: 'chart', label: 'Métricas', keyHint: 'M', testId: 'toggle-metrics', panel: 'metrics' },
    ...(s.mode !== 'evaluation'
      ? [{ id: 'guided', on: s.guided, onToggle: () => s.set({ guided: !s.guided }), icon: 'guide', label: 'Guiado', keyHint: 'G: pausas y preguntas automáticas' } as ToggleSpec] : []),
    ...(s.mode === 'exploration' || s.mode === 'lab'
      ? [{ id: 'teacher', on: s.teacher, onToggle: () => s.set({ teacher: !s.teacher }), icon: 'teacher', label: 'Docente', keyHint: 'D', testId: 'toggle-teacher', panel: 'drawer' } as ToggleSpec] : []),
  ];

  return (
    <ShellControls playback={bvsPlayback}
      chapters={{
        hasPrev: index > 0, hasNext: index < CHAPTERS.length - 1,
        onPrev: () => s.setChapter(CHAPTERS[Math.max(0, index - 1)].id),
        onNext: () => s.setChapter(CHAPTERS[Math.min(CHAPTERS.length - 1, index + 1)].id),
      }}
      transportLabels={{ stepBack: 'Operación anterior', stepForward: 'Siguiente operación', restart: 'Reiniciar el capítulo y retirar incidentes' }}
      timeline={{
        segment: [from, to], marks,
        detail: `operación ${Math.max(0, s.cursor + 1)} de ${trace.ops.length}`,
        info: (
          <span className="pace" data-testid="pace"
            title={pedagogical
              ? 'Modalidad pedagógica: la reproducción se detiene brevemente entre operaciones que ocurren en el mismo instante. La velocidad elegida es nominal; la efectiva es menor.'
              : 'Modalidad temporal: el tiempo simulado avanza proporcional al tiempo real.'}>
            {pedagogical
              ? `${s.speed}x nominal${effective !== null ? ` · efectiva ≈ ${num(effective)}x` : ''} · con pausas pedagógicas`
              : `${s.speed}x · 1 s real = ${num(s.speed)} s simulados`}
          </span>
        ),
      }}
      extra={(
        <div className="pacing segmented" role="group" aria-label="Modalidad de reproducción">
          <button className={!pedagogical ? 'on' : ''} aria-pressed={!pedagogical} onClick={() => s.set({ pacing: 'temporal' })} data-testid="pacing-temporal"
            title="Temporal: el tiempo simulado avanza proporcional al tiempo real, sin pausas.">Temporal</button>
          <button className={pedagogical ? 'on' : ''} aria-pressed={pedagogical} onClick={() => s.set({ pacing: 'pedagogical' })} data-testid="pacing-pedagogical"
            disabled={Boolean(trace.config.gen)}
            title={trace.config.gen ? 'No disponible con carga generada: hay demasiadas operaciones para pausar en cada una.' : 'Pedagógica: pausa breve entre operaciones del mismo instante para poder leerlas.'}>Pedagógica</button>
        </div>
      )}
      modes={{
        available: MODES, state: { mode: s.mode, evalCode: s.evalCode, answersUnlocked: s.answersUnlocked },
        setMode: s.setMode, unlockAnswers: s.unlockAnswers, questions: ch.questions, onShowQuestion: s.showQuestion,
      }}
      toggles={toggles}
      display={{ fontScale: s.fontScale, reducedMotion, motion: s.motion }} onDisplay={(patch) => s.set(patch)} />
  );
}
