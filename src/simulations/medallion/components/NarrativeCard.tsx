import type { ReactNode } from 'react';
import { LISTINGS, type CodeKind } from '../domain/code';
import type { Chapter } from '../content/chapters';
import type { Narrative } from '../content/narrative';
import type { MedView } from '../state/view';

const CODE_ORDER: readonly CodeKind[] = ['sql', 'pandas', 'pyspark', 'yaml'];

/** Texto de las líneas de código asociadas a la operación (un formato por línea). */
export function codeSummary(n: Narrative, hidden: ReadonlySet<string>): string[] {
  if (hidden.has('code:active')) return [];
  return CODE_ORDER.flatMap((k) => {
    const c = n.code.find((x) => x.kind === k);
    return c && c.line !== null ? [`${LISTINGS[k].label} · línea ${c.line + 1}`] : [];
  });
}

function Field({ k, label, children, wide }: { k: string; label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={`n-f ${wide ? 'wide' : ''}`} data-k={k}>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/**
 * Narrativa de la operación activa: entrada, capa, operación, regla o contrato, código, valores, resultado, evidencia,
 * impacto en métricas y condición de avance. Todo procede de la `Operation` del dominio (véase `content/narrative.ts`).
 */
export function NarrativeCard({ view, chapter, hidden, locked }: { view: MedView; chapter: Chapter; hidden: ReadonlySet<string>; locked: boolean }) {
  const n = view.narrative;
  if (!n) {
    return (
      <section className="med-narr idle" aria-label="Narrativa de la operación" data-testid="narrative-idle">
        <p><b>Capítulo {chapter.id} · {chapter.title}.</b> {locked ? 'Pulse Siguiente o Espacio para aplicar la primera operación.' : chapter.guide}</p>
        <p className="muted">Sin operaciones aplicadas: pulse «Siguiente operación» o Espacio para avanzar un paso.</p>
      </section>
    );
  }
  const values = n.values.slice(0, 3);
  const code = codeSummary(n, hidden);
  return (
    <section className="med-narr" aria-label="Narrativa de la operación" data-testid="narrative" data-op={n.opId} data-layer={view.op?.layer}>
      <header>
        <span className="med-op-tag">{n.position}/{n.total}</span>
        <h2>{n.operation}</h2>
        <span className="med-op-layer">{n.layer}</span>
        {!hidden.has('narrative:result') && <span className="med-op-state" data-testid="narr-state">{n.stateText}</span>}
      </header>
      <dl className="n-grid">
        <Field k="input" label="Entrada">{n.input.slice(0, 4).map(([k, v]) => `${k}: ${v}`).join(' · ')}</Field>
        <Field k="rule" label="Regla o contrato">
          {!hidden.has('narrative:rule') && n.rule ? <span data-testid="narr-rule">{n.rule}</span> : null}
          <span className="muted">{!hidden.has('narrative:rule') && n.rule ? ' · ' : ''}{n.contract}</span>
        </Field>
        <Field k="code" label="Código asociado">{code.length ? code.join(' · ') : <span className="muted">{hidden.has('code:active') ? 'oculto en evaluación' : 'sin línea propia'}</span>}</Field>
        <Field k="values" label="Valores (original → transformado)">
          {values.length ? values.map((v) => <span key={`${v.label}-${v.from}`} className="n-val"><b>{v.label}</b> {v.from} → {v.concludes && hidden.has('narrative:result') ? '…' : v.to}</span>) : <span className="muted">no cambia valores</span>}
        </Field>
        <Field k="result" label="Resultado">{hidden.has('narrative:result') ? <span className="muted">oculto en evaluación</span> : n.result}</Field>
        <Field k="evidence" label="Evidencia">{hidden.has('narrative:evidence') ? <span className="muted">oculta en evaluación</span> : n.evidence}</Field>
        <Field k="impact" label="Impacto en métricas">{n.impact.join(' · ')}</Field>
        <Field k="advance" label="Condición de avance" wide>{hidden.has('narrative:advance') ? <span className="muted">oculta en evaluación</span> : n.advance}</Field>
      </dl>
    </section>
  );
}
