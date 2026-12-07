import type { ReactNode } from 'react';
import { neutralLine } from '../content/code';
import { concealedKeys } from '../content/questions';
import { STATE_LABEL, shortText } from '../content/explain';
import type { DqView } from '../state/view';
import { STATE_CLASS } from './format';

/** Un campo de la banda: rótulo y valor. */
function Field({ id, label, children, wide }: { id: string; label: string; children: ReactNode; wide?: boolean }) {
  return <div className={wide ? 'wide' : undefined} data-field={id}><dt>{label}</dt><dd>{children}</dd></div>;
}

/**
 * Banda de operación: la regla inspeccionando el paso actual. Todo el texto sale de `stepFacts` (dominio); aquí
 * solo se presenta. Con el candado de evaluación se omiten la evidencia, el impacto en las métricas, la explicación
 * y el posible tratamiento (son respuestas); se conservan la entrada, la regla, la condición, el valor observado y el
 * resultado, que son lo que el estudiante necesita para razonar. En la maquetación compacta se resume en una línea.
 */
export function OperationBand({ view, locked, compact }: { view: DqView; locked: boolean; compact: boolean }) {
  if (view.program !== 'rules') return <ProgramBandView view={view} locked={locked} compact={compact} />;
  const f = view.step;
  const unit = view.granularity === 'rule' ? 'Regla' : 'Celda';
  if (!f) {
    return (
      <section className="band idle" aria-label="Operación en curso" data-testid="band">
        <p data-testid="band-idle"><b>Sin operación.</b> Avance un paso para que la primera regla inspeccione los registros.</p>
      </section>
    );
  }
  const state = f.state;
  // Con el candado, el resumen de una columna completa (9 cumplen · 1 falla) equivale al resultado del indicador: se omite.
  const hideTally = locked && !f.cell;
  const dataState = locked ? undefined : state;
  if (compact) {
    return (
      <section className="band compact-band" aria-label="Operación en curso" data-testid="band" data-state={dataState}>
        <p data-testid="band-compact" title={locked ? undefined : f.condition}>
          <b>{unit} {f.position} de {f.steps}</b> · {shortText(f, locked)}
          {!locked && <span className="band-impact"> · {f.impact.after}</span>}
        </p>
      </section>
    );
  }
  return (
    <section className="band" aria-label="Operación en curso" data-testid="band" data-state={dataState}>
      <dl key={f.position} className="band-grid">
        <Field id="entrada" label="Entrada">{f.input.table} · {f.input.columns} · {f.input.scope}</Field>
        <Field id="regla" label="Regla"><b className="rule-id">{f.rule.id}</b> {f.rule.name}</Field>
        <Field id="condicion" label="Condición">{f.condition}</Field>
        <Field id="observado" label="Valor observado">{f.observed}</Field>
        <Field id="resultado" label="Resultado">{hideTally
          ? <span className="result">Columna evaluada: consulte la matriz.</span>
          : <span className={`result ${STATE_CLASS[state]}`}><span className="sr-only">{STATE_LABEL[state]}: </span>{f.resultText}</span>}</Field>
        {!locked && <Field id="evidencia" label="Evidencia">{f.evidence}</Field>}
        {!locked && <Field id="impacto" label="Impacto en métricas">{f.rule.id}: {f.impact.before} → <b>{f.impact.after}</b> · incidencias: {f.impact.incidentsBefore} → {f.impact.incidentsAfter}</Field>}
        <Field id="codigo" label="Código (línea activa)">{f.code ? <code>L{f.code.n}: {codeText(f.code.text, locked)}</code> : '—'}</Field>
        {!locked && <Field id="explicacion" label="Explicación" wide>{f.explanation}</Field>}
        {!locked && <Field id="tratamiento" label="Posible tratamiento" wide>{f.treatment}</Field>}
      </dl>
    </section>
  );
}

/** Con el candado, la línea de código se muestra sin comentarios. */
const codeText = (text: string, locked: boolean): string => (locked ? neutralLine(neutralLine(text, '#'), '--') || text : text);

const IDLE: Record<string, string> = {
  profile: 'Avance un paso para perfilar la primera columna.',
  integrity: 'Avance un paso para ejecutar la primera escritura.',
  cause: 'Avance un paso para empezar la investigación.',
  remediation: 'Avance un paso para aplicar la primera acción del plan.',
  governance: 'Avance un paso para recorrer la primera etapa del ciclo de vida.',
  ml: 'Avance un paso para entrenar la primera tubería.',
  generator: 'Avance un paso para generar el dataset sintético.',
};

/**
 * Banda de los programas de perfilamiento e integridad: los mismos diez campos, redactados por `content/programs.ts`.
 * Con el candado se omiten los campos marcados como respuesta.
 */
function ProgramBandView({ view, locked, compact }: { view: DqView; locked: boolean; compact: boolean }) {
  const b = view.band;
  if (!b) {
    return (
      <section className="band idle" aria-label="Operación en curso" data-testid="band">
        <p data-testid="band-idle"><b>Sin operación.</b> {IDLE[view.program]}</p>
      </section>
    );
  }
  const tone = locked ? undefined : b.tone;
  const hide = concealedKeys(view.chapter.id, locked);
  if (compact) {
    return (
      <section className="band compact-band" aria-label="Operación en curso" data-testid="band" data-tone={tone}>
        <p data-testid="band-compact"><b>{view.unit} {view.position} de {view.steps}</b> · {locked ? b.short : b.full}</p>
      </section>
    );
  }
  return (
    <section className="band" aria-label="Operación en curso" data-testid="band" data-tone={tone}>
      <dl key={view.position} className="band-grid">
        {b.fields.filter((f) => !(locked && (f.secret || (f.concealKey && hide.has(f.concealKey) && f.lockedText === undefined)))).map((f) => {
          const text = locked && f.lockedText !== undefined && (!f.concealKey || hide.has(f.concealKey)) ? f.lockedText : f.text;
          return <Field key={f.id} id={f.id} label={f.label} wide={f.wide}>{f.id === 'codigo' ? <code>{codeText(text, locked)}</code> : text}</Field>;
        })}
      </dl>
    </section>
  );
}
