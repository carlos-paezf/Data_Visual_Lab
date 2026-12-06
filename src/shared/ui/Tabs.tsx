import type { KeyboardEvent, ReactNode } from 'react';

export interface TabItem<T extends string> {
  id: T;
  label: ReactNode;
  testId?: string;
  disabled?: boolean;
  title?: string;
}

/**
 * Lista de pestañas accesible (patrón WAI-ARIA Tabs con activación automática):
 * solo la pestaña activa está en el orden de tabulación; ← → Inicio Fin mueven la selección.
 */
export function Tabs<T extends string>({ items, value, onChange, label, className = 'tabs', panelId }: {
  items: TabItem<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
  /** id del panel que controlan las pestañas (aria-controls). */
  panelId?: string;
}) {
  const enabled = items.filter((t) => !t.disabled);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = enabled.findIndex((t) => t.id === value);
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % enabled.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + enabled.length) % enabled.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = enabled.length - 1;
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(enabled[next].id);
    const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)');
    buttons[next]?.focus();
  };
  return (
    <div className={className} role="tablist" aria-label={label} onKeyDown={onKeyDown}>
      {items.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} aria-controls={panelId}
          tabIndex={value === t.id ? 0 : -1} className={value === t.id ? 'on' : ''} disabled={t.disabled} title={t.title}
          onClick={() => onChange(t.id)} data-testid={t.testId}>
          {t.label}
        </button>
      ))}
    </div>
  );
}
