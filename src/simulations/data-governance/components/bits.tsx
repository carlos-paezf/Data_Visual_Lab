import type { ReactNode } from 'react';
import type { Outcome, RuleStatus } from '../domain';
import { MASKED_TEXT, OUTCOME_GLYPH, OUTCOME_LABEL, STATUS_GLYPH, STATUS_LABEL, TRUTH_GLYPH, TRUTH_LABEL } from '../content/format';
import type { Truth } from '../state/model';

/** Marca de un elemento oculto por el candado de evaluación. */
export const Masked = ({ what }: { what?: string }) => <span className="muted dg-masked" data-masked="true">{what ? `${what}: ` : ''}{MASKED_TEXT}</span>;

/** Estado de una política frente a la solicitud: glifo y texto (nunca solo color). */
export function StatusChip({ status, testId }: { status: RuleStatus; testId?: string }) {
  return <span className={`dg-chip s-${status}`} data-status={status} data-testid={testId}><b aria-hidden="true">{STATUS_GLYPH[status]}</b> {STATUS_LABEL[status]}</span>;
}

/** Valor de verdad de una condición (tres valores): glifo y texto. */
export function TruthChip({ truth }: { truth: Truth }) {
  return <span className={`dg-chip t-${truth}`} data-truth={truth}><b aria-hidden="true">{TRUTH_GLYPH[truth]}</b> {TRUTH_LABEL[truth]}</span>;
}

/** Decisión del motor: glifo y texto. Solo se dibuja con el resultado visible (el candado usa `Masked`). */
export function OutcomeChip({ outcome, testId }: { outcome: Outcome; testId?: string }) {
  return <span className={`dg-chip o-${outcome === 'PERMIT+O' ? 'permit-o' : outcome === 'PERMIT' ? 'permit' : 'deny'}`} data-outcome={outcome} data-testid={testId}><b aria-hidden="true">{OUTCOME_GLYPH[outcome]}</b> {OUTCOME_LABEL[outcome]}</span>;
}

export function Field({ k, label, children, wide }: { k: string; label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`n-f ${wide ? 'wide' : ''}`} data-k={k}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
