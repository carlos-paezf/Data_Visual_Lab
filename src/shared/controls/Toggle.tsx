import { Icon } from '../ui/Icons';

export interface ToggleSpec {
  id: string;
  label: string;
  icon: string;
  on: boolean;
  onToggle: () => void;
  /** Atajo o aclaración que se añade a la descripción emergente. */
  keyHint?: string;
  testId?: string;
  /** Panel del armazón que controla: el foco vuelve a este conmutador cuando el panel se cierra. */
  panel?: 'side' | 'metrics' | 'drawer';
}

/** Conmutador de un panel o de una preferencia. */
export function Toggle({ on, onToggle, icon, label, keyHint, testId, panel }: Omit<ToggleSpec, 'id'>) {
  return (
    <button className={`btn toggle ${on ? 'on' : ''}`} aria-pressed={on} onClick={onToggle} data-testid={testId} data-panel-toggle={panel}
      title={`${label}${keyHint ? ` (${keyHint})` : ''}`}>
      <Icon name={icon} size={16} /><span>{label}</span>
    </button>
  );
}
