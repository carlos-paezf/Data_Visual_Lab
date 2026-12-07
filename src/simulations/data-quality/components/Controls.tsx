import type { ToggleSpec } from '../../../shared/controls/Toggle';
import type { ModeState } from '../../../shared/modes/modes';
import { ShellControls } from '../../../shared/simulation-shell/ShellControls';
import { CHAPTERS } from '../content/chapters';
import { modes, playback, useDq } from '../state/store';
import { describe, type DqView } from '../state/view';
import { useReducedMotion } from '../../../shared/ui/motion';

/** Región F: transporte por reglas o celdas, línea de progreso, modos y conmutadores de paneles. */
export function Controls({ view, mode, questions }: { view: DqView; mode: ModeState; questions: readonly { id: string; prompt: string }[] }) {
  const showSide = useDq((s) => s.showSide);
  const showMetrics = useDq((s) => s.showMetrics);
  const teacher = useDq((s) => s.teacher);
  const fontScale = useDq((s) => s.fontScale);
  const motion = useDq((s) => s.motion);
  const reducedMotion = useReducedMotion(motion);
  const set = useDq((s) => s.set);
  const setChapter = useDq((s) => s.setChapter);
  const index = CHAPTERS.findIndex((c) => c.id === view.chapter.id);
  const locked = mode.mode === 'evaluation' && !mode.answersUnlocked;
  const unit = view.unit.toLowerCase();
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
      transportLabels={{ stepBack: `${view.unit} anterior`, stepForward: `Siguiente ${unit}`, restart: 'Volver al inicio de la evaluación' }}
      timeline={{ ariaLabel: `Progreso de la evaluación por ${unit}`, detail: describe(view, locked) }}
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
