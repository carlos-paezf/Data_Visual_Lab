import type { ToggleSpec } from '../../../shared/controls/Toggle';
import type { ModeState } from '../../../shared/modes/modes';
import { ShellControls } from '../../../shared/simulation-shell/ShellControls';
import { CHAPTERS } from '../content/chapters';
import { modes, playback, segmentOf, useEtl } from '../state/store';
import type { View } from '../state/view';
import { useReducedMotion } from '../../../shared/ui/motion';

/** Región F: transporte por operaciones, línea de progreso, modos y conmutadores de paneles. */
export function Controls({ view, mode, questions }: { view: View; mode: ModeState; questions: readonly { id: string; prompt: string }[] }) {
  const showSide = useEtl((s) => s.showSide);
  const showMetrics = useEtl((s) => s.showMetrics);
  const teacher = useEtl((s) => s.teacher);
  const fontScale = useEtl((s) => s.fontScale);
  const motion = useEtl((s) => s.motion);
  const reducedMotion = useReducedMotion(motion);
  const set = useEtl((s) => s.set);
  const setChapter = useEtl((s) => s.setChapter);
  const index = CHAPTERS.findIndex((c) => c.id === view.chapter.id);
  const { etl, elt } = view;
  const toggles: ToggleSpec[] = [
    ...(view.chapter.script ? [] : [{ id: 'code', on: showSide, onToggle: () => set({ showSide: !showSide }), icon: 'code', label: 'Código', keyHint: 'C', testId: 'toggle-code', panel: 'side' } as ToggleSpec]),
    ...(view.chapter.script ? [] : [{ id: 'metrics', on: showMetrics, onToggle: () => set({ showMetrics: !showMetrics }), icon: 'chart', label: 'Métricas', keyHint: 'M', testId: 'toggle-metrics', panel: 'metrics' } as ToggleSpec]),
    ...(mode.mode === 'exploration' || mode.mode === 'lab'
      ? [{ id: 'teacher', on: teacher, onToggle: () => set({ teacher: !teacher }), icon: 'teacher', label: 'Docente', keyHint: 'D', testId: 'toggle-teacher', panel: 'drawer' } as ToggleSpec] : []),
  ];
  return (
    <ShellControls playback={playback}
      chapters={{
        hasPrev: index > 0, hasNext: index < CHAPTERS.length - 1,
        onPrev: () => setChapter(CHAPTERS[Math.max(0, index - 1)].id),
        onNext: () => setChapter(CHAPTERS[Math.min(CHAPTERS.length - 1, index + 1)].id),
      }}
      transportLabels={{ stepBack: 'Operación anterior', stepForward: 'Siguiente operación', restart: 'Volver al inicio de la ejecución' }}
      timeline={{
        segment: segmentOf(view.chapter, view.comparison), ariaLabel: 'Progreso de la ejecución de las dos tuberías',
        detail: view.chapter.script ? undefined : etl.op && elt.op ? (etl.op.title === elt.op.title ? etl.op.title : `ETL: ${etl.op.title} · ELT: ${elt.op.title}`) : 'sin operaciones aplicadas',
      }}
      modes={{
        available: modes.modes, state: mode, unlockAnswers: modes.unlockAnswers,
        // Al cambiar de modo se retira la pregunta proyectada: una respuesta revelada no sobrevive al cambio.
        questions, onShowQuestion: (id) => set({ question: { id, revealed: false } }),
        setMode: (m, code) => { const ok = modes.setMode(m, code); if (ok) set({ question: null, ...(m === 'presentation' || m === 'evaluation' ? { teacher: false } : {}) }); return ok; },
      }}
      toggles={toggles}
      
      display={{ fontScale, reducedMotion, motion }} onDisplay={(patch) => set(patch)} />
  );
}
