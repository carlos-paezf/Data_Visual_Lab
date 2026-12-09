import type { ReactNode } from 'react';
import { VERDICT_GLYPH, VERDICT_LABEL } from '../content/format';
import { MASKED_TEXT } from '../content/present';

/** Marca de un elemento oculto por el candado de evaluación. */
export const Masked = ({ what }: { what?: string }) => <span className="muted wll-masked" data-masked="true">{what ? `${what}: ` : ''}{MASKED_TEXT}</span>;

/** Veredicto del oráculo: glifo y texto (nunca solo color). */
export function VerdictBadge({ kind, reason, testId }: { kind: string; reason?: string | null; testId?: string }) {
  return (
    <span className={`wll-verdict v-${kind}`} data-verdict={kind} data-testid={testId} role="status">
      <b aria-hidden="true">{VERDICT_GLYPH[kind] ?? '?'}</b> {VERDICT_LABEL[kind] ?? kind}{reason ? <small> · {reason}</small> : null}
    </span>
  );
}

export function Field({ k, label, children, wide }: { k: string; label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`n-f ${wide ? 'wide' : ''}`} data-k={k}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
