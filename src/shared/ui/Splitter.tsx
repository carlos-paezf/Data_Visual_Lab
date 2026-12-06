import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

/**
 * Divisor para redimensionar un panel contiguo (patrón WAI-ARIA Window Splitter).
 * Arrastre con el puntero, flechas del teclado (16 px; con Mayús, 64 px), Inicio/Fin para los límites
 * y doble clic o Intro para volver al tamaño por defecto.
 */
export function Splitter({ orientation, value, min, max, onChange, onReset, label, invert = false, testId }: {
  /** 'vertical': barra vertical que ajusta un ancho. 'horizontal': barra horizontal que ajusta un alto. */
  orientation: 'vertical' | 'horizontal';
  /** Tamaño actual del panel en px. */
  value: number;
  min: number;
  max: number;
  onChange: (px: number) => void;
  onReset: () => void;
  label: string;
  /** true si el panel crece al mover el divisor hacia la izquierda o hacia arriba. */
  invert?: boolean;
  testId?: string;
}) {
  const drag = useRef<{ origin: number; start: number } | null>(null);
  const clamp = (v: number) => Math.round(Math.min(max, Math.max(min, v)));
  const sign = invert ? -1 : 1;
  const axis = (e: PointerEvent) => (orientation === 'vertical' ? e.clientX : e.clientY);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { origin: axis(e), start: value };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    onChange(clamp(drag.current.start + sign * (axis(e) - drag.current.origin)));
  };
  const onPointerUp = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 64 : 16;
    const grow = orientation === 'vertical' ? 'ArrowRight' : 'ArrowDown';
    const shrink = orientation === 'vertical' ? 'ArrowLeft' : 'ArrowUp';
    let next: number | null = null;
    if (e.key === grow) next = value + sign * step;
    else if (e.key === shrink) next = value - sign * step;
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = max;
    else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); onReset(); return; }
    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(clamp(next));
  };

  return (
    <div className={`splitter ${orientation}`} role="separator" tabIndex={0} aria-label={label}
      aria-orientation={orientation} aria-valuenow={Math.round(value)} aria-valuemin={min} aria-valuemax={max}
      title={`${label}: arrastre o use las flechas. Doble clic para restablecer.`}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
      onDoubleClick={onReset} onKeyDown={onKeyDown} data-testid={testId} />
  );
}
