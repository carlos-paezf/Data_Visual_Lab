import type { ToggleSpec } from '../../../shared/controls/Toggle';
import type { ModeState } from '../../../shared/modes/modes';
import { ShellControls } from '../../../shared/simulation-shell/ShellControls';
import { useReducedMotion } from '../../../shared/ui/motion';
import { CHAPTERS } from '../content/chapters';
import { modes, playback, useWll } from '../state/store';
import { describe, type WllView } from '../state/view';

/** Región F: transporte por pasos, línea de progreso, modos y conmutadores de paneles. */
export function Controls({ view, mode, hidden, questions }: { view: WllView; mode: ModeState; hidden: ReadonlySet<string>; questions: readonly { id: string; prompt: string }[] }) {
  const showSide = useWll((s) => s.showSide);
  const showMetrics = useWll((s) => s.showMetrics);
  const teacher = useWll((s) => s.teacher);
  const fontScale = useWll((s) => s.fontScale);
  const motion = useWll((s) => s.motion);
  const reducedMotion = useReducedMotion(motion);
  const set = useWll((s) => s.set);
  const setChapter = useWll((s) => s.setChapter);
  const index = CHAPTERS.findIndex((c) => c.id === view.chapter.id);
  const toggles: ToggleSpec[] = [
    { id: 'code', on: showSide, onToggle: () => set({ showSide: !showSide }), icon: 'code', label: 'Código', keyHint: 'C', testId: 'toggle-code', panel: 'side' },
    { id: 'metrics', on: showMetrics, onToggle: () => set({ showMetrics: !showMetrics }), icon: 'chart', label: 'Métricas', keyHint: 'M', testId: 'toggle-metrics', panel: 'metrics' },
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
      transportLabels={{ stepBack: 'Paso anterior', stepForward: 'Siguiente paso', restart: 'Volver al inicio de la ejecución' }}
      timeline={{ ariaLabel: 'Progreso de la ejecución por paso', detail: describe(view, hidden) }}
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
