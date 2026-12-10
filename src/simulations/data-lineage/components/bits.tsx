import type { ReactNode } from 'react';
import type { LinkStatus, ValueView } from '../domain';
import { MASKED_TEXT, NOT_AVAILABLE, RESTRICTED_TEXT, STATUS_GLYPH, STATUS_LABEL } from '../content/format';

/** Marca de un elemento oculto por el candado de evaluación. */
export const Masked = ({ what }: { what?: string }) => <span className="muted dl-masked" data-masked="true">{what ? `${what}: ` : ''}{MASKED_TEXT}</span>;

/** Estado de confirmación: glifo y texto (nunca solo color). */
export function StatusBadge({ status, testId }: { status: LinkStatus; testId?: string }) {
  return <span className={`dl-status s-${status}`} data-status={status} data-testid={testId}><b aria-hidden="true">{STATUS_GLYPH[status]}</b> {STATUS_LABEL[status]}</span>;
}

export function Field({ k, label, children, wide }: { k: string; label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`n-f ${wide ? 'wide' : ''}`} data-k={k}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * Valor de una celda ya redactado por el dominio (`resolveValue`): la interfaz nunca recibe un valor restringido para el analista,
 * solo el texto de su visibilidad. No se serializa ninguna otra cosa al DOM.
 */
export function ValueText({ view }: { view: ValueView | null }) {
  if (view === null) return <span className="muted">{NOT_AVAILABLE}</span>;
  if (view.visibility === 'hidden') return <span className="muted dl-restricted" data-visibility="hidden">{RESTRICTED_TEXT}</span>;
  if (view.visibility === 'masked') return <span className="dl-masked-value" data-visibility="masked">{view.text}</span>;
  return <span data-visibility="visible">{String(view.value)}</span>;
}
