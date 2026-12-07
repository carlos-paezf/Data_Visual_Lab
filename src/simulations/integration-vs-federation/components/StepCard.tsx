import { sourceOf, tableOf } from '../domain/catalog';
import { pedagogyOf } from '../content/explain';
import { LOCATION_LABEL, OP_STATE, dims, fmt, fmtMs } from '../content/format';
import { CATALOG } from '../state/scenario';
import type { IvfView, OpView } from '../state/view';
import { RelationTable } from './RelationTable';

/** Descripción de lo que entra al operador: relaciones de sus entradas o, en un Scan en origen, la tabla que lee. */
function inputText(op: OpView): string {
  const s = op.step;
  if (s.input.length) return s.input.map((r) => dims(r.rows.length, r.columns.length)).join(' y ');
  if (s.node.op === 'scan' && s.node.location === 'source') {
    const t = tableOf(sourceOf(CATALOG, String(s.node.params.source)), String(s.node.params.table));
    return `Tabla ${t.name}: ${dims(t.rows.length, t.columns.length)}`;
  }
  return s.status === 'ok' ? 'Sin entradas' : 'Sin entradas: el operador no se ejecutó';
}

function placeText(op: OpView): string {
  const n = op.step.node;
  if (n.location === 'source') { const src = sourceOf(CATALOG, n.system); return `En la fuente: ${src.name} (${src.engine})`; }
  if (n.location === 'network') { const p = n.params as { from: string; to: string }; return `Red: ${sourceOf(CATALOG, p.from).name} → ${p.to === 'dwh' ? 'el DWH' : 'el motor federado'}`; }
  return `${LOCATION_LABEL[n.location]}${n.location === 'warehouse' ? ' (columnar, simulado)' : ' (simulado)'}`;
}

function delegatedText(op: OpView): string {
  const n = op.step.node;
  if (n.pushed) return 'Sí: lo ejecuta la fuente';
  if (n.location === 'source') return 'No: lectura completa de la tabla';
  if (n.location === 'network') return 'No aplica: el operador cruza la red';
  return `No: corre en ${n.location === 'warehouse' ? 'el DWH' : 'el motor federado'}`;
}

/**
 * Detalle del operador activo: entrada, operador, ubicación, delegación, resultado intermedio, bytes, tiempos y
 * explicación. Todo sale de la traza; el texto pedagógico es contenido del módulo y se oculta con el candado.
 */
export function StepCard({ view, locked, hidden }: { view: IvfView; locked: boolean; hidden: ReadonlySet<string> }) {
  const a = view.active;
  if (!a) {
    return (
      <section className="step idle" aria-label="Operador activo" data-testid="step-idle">
        <p><b>Plan sin ejecutar.</b> Avance con «Siguiente operador» (→) para completar el primero.</p>
        {!locked && view.chapter.guide && <p className="muted">{view.chapter.guide}</p>}
      </section>
    );
  }
  const s = a.step;
  const st = OP_STATE[a.state];
  const evidence = !hidden.has('step:output');
  return (
    <section className="step" aria-label="Operador activo" data-testid="step" data-state={a.state} data-op={s.node.id}>
      <header className="step-head">
        <span className="eyebrow">Operador {a.index + 1} de {view.steps}</span>
        <h3 data-field="operador">{s.node.label}</h3>
        <span className="badge" data-state={a.state} data-testid="step-state"><i className="glyph" aria-hidden="true">{st.glyph}</i> {st.label}</span>
      </header>
      <div className="step-grid">
        <dl className="facts-list">
          <div data-field="ubicacion"><dt>Ubicación</dt><dd>{placeText(a)}</dd></div>
          <div data-field="delegado"><dt>Delegado</dt><dd data-delegated={s.node.pushed ? 'true' : 'false'}>{delegatedText(a)}</dd></div>
          <div data-field="entrada"><dt>Entrada</dt><dd>{inputText(a)}</dd></div>
          {evidence && (
            <>
              <div data-field="salida"><dt>Salida</dt><dd>{dims(s.output.rows.length, s.output.columns.length)}</dd></div>
              <div data-field="bytes"><dt>Bytes</dt><dd data-bytes={s.bytes}>{s.node.op === 'transfer' ? `${fmt(s.bytes)} B por la red` : 'No cruza la red'}</dd></div>
              <div data-field="tiempos"><dt>Tiempos</dt><dd>inicio {fmtMs(s.start)} ms · fin {fmtMs(s.end)} ms · duración {fmtMs(s.end - s.start)} ms <small>(estimado por el modelo)</small></dd></div>
            </>
          )}
          <div data-field="explicacion" className="why"><dt>Explicación</dt>
            <dd data-testid="step-note">
              {s.note}
              {locked ? <span className="locked"> La explicación del operador se oculta durante la evaluación.</span> : <span data-testid="step-pedagogy"> {pedagogyOf(s, view.strategy)}</span>}
            </dd>
          </div>
        </dl>
        {evidence && <RelationTable rel={s.output} caption="Resultado intermedio" testId="step-output" />}
      </div>
    </section>
  );
}
