import { useLayoutEffect, useRef } from 'react';
import type { ToggleSpec } from '../../../shared/controls/Toggle';
import type { ModeState } from '../../../shared/modes/modes';
import { ShellControls } from '../../../shared/simulation-shell/ShellControls';
import { useReducedMotion } from '../../../shared/ui/motion';
import { CHAPTERS } from '../content/chapters';
import { modes, playback, useDl } from '../state/store';
import { describe, type DlView } from '../state/view';

/** Detalle del paso junto a la línea de progreso: alto máximo y desplazamiento propio; enfocable solo cuando desborda. */
function ProgressDetail({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const check = () => { if (el.scrollHeight > el.clientHeight + 1) el.tabIndex = 0; else el.removeAttribute('tabindex'); };
    check();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text]);
  return <span ref={ref} className="dl-progress-detail" role="group" aria-label="Detalle del paso activo" data-testid="progress-detail">{text}</span>;
}

/** Región F: transporte por pasos, línea de progreso, modos y conmutadores de paneles. */
export function Controls({ view, mode, hidden, questions }: { view: DlView; mode: ModeState; hidden: ReadonlySet<string>; questions: readonly { id: string; prompt: string }[] }) {
  const showSide = useDl((s) => s.showSide);
  const teacher = useDl((s) => s.teacher);
  const fontScale = useDl((s) => s.fontScale);
  const motion = useDl((s) => s.motion);
  const reducedMotion = useReducedMotion(motion);
  const set = useDl((s) => s.set);
  const setChapter = useDl((s) => s.setChapter);
  const index = CHAPTERS.findIndex((c) => c.id === view.chapter.id);
  const toggles: ToggleSpec[] = [
    { id: 'side', on: showSide, onToggle: () => set({ showSide: !showSide }), icon: 'guide', label: 'Explicación', keyHint: 'C', testId: 'toggle-side', panel: 'side' },
    ...(mode.mode === 'exploration'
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
      timeline={{ ariaLabel: 'Progreso de la ejecución por paso', detail: <ProgressDetail text={describe(view, hidden)} /> }}
      modes={{
        available: modes.modes, state: mode, unlockAnswers: modes.unlockAnswers,
        questions, onShowQuestion: (id) => set({ question: { id, revealed: false } }),
        setMode: (m, code) => { const ok = modes.setMode(m, code); if (ok) set({ question: null, ...(m === 'presentation' || m === 'evaluation' ? { teacher: false } : {}) }); return ok; },
      }}
      toggles={toggles}
      display={{ fontScale, reducedMotion, motion }} onDisplay={(patch) => set(patch)} />
  );
}
