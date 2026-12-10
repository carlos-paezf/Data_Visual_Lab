/**
 * Presentación de un paso (estándar §13) y enmascarado bajo el candado de evaluación. Cada paso de la reproducción es un evento del motor
 * (A10); sus textos salen de la ejecución (`buildSteps` del dominio) y nunca llevan valores de celda (I13).
 *
 * Toda superficie textual del módulo (narrativa, explicación, historial, anuncio) obtiene sus textos de aquí. Con claves ocultas
 * (`concealedKeys`) el detalle, el proceso y los cambios que delatarían la respuesta se sustituyen por `null` y la interfaz muestra
 * «Oculto en evaluación». El rótulo del paso es neutro: nombra el tipo de operación, nunca el proceso ni el resultado.
 */
import type { Step } from '../domain';
import type { DlView } from '../state/view';
import { EDGE_KIND_LABEL, EDGE_ROLE_LABEL, fmtInt, plural, STATUS_LABEL } from './format';

export const MASKED_TEXT = 'Oculto en evaluación';

const WHY_OP: Readonly<Record<string, string>> = {
  ingest: 'La ingesta copia la fuente al pipeline sin transformarla y deja constancia de dónde viene: es la primera arista del linaje.',
  validate: 'La validación aplica la regla de calidad: decide qué filas pasan, pero la regla no aporta valor alguno a las que pasan.',
  dedupe: 'La deduplicación conserva la primera aparición de cada clave y deja constancia del resto como duplicado, no como contribuyente.',
  join: 'La integración une cada transacción con su cliente por la clave de cliente; una transacción sin cliente no continúa.',
  project: 'La proyección elige y calcula las columnas de Silver: renombra una, calcula el mes y copia la ciudad y el documento del cliente.',
  aggregate: 'La agregación suma los importes por ciudad y cuenta las ventas: cada celda de Gold sale de varias filas de Silver.',
  compute: 'El cálculo de indicador toma de Gold la cifra que lee el negocio.',
  consume: 'Un consumidor lee indicadores. No produce otra tabla, pero queda registrado como dependiente de ellos.',
};
const WHY_KIND: Readonly<Record<string, string>> = {
  'run-start': 'Cada proceso se ejecuta como una ejecución con su propio identificador, sus versiones de entrada y sus versiones de salida.',
  version: 'Una versión nueva solo existe si la ejecución escribió contenido distinto o si su fuente cambió.',
  'run-end': 'Al terminar, la ejecución queda registrada con su estado, sus entradas y sus salidas: es la evidencia del linaje.',
};

export interface MaskFlags { readonly result: boolean; readonly explanation: boolean }
export interface PresentedStep {
  readonly label: string;
  /** Proceso o ejecución: delata qué se ejecutó. */
  readonly component: string | null;
  readonly what: string | null;
  readonly why: string | null;
  readonly changed: string | null;
  readonly next: string;
  readonly flags: MaskFlags;
}

/** Rótulo neutro del paso: el tipo de operación, sin proceso ni ejecución. */
export function stepLabel(step: Step): string {
  switch (step.kind) {
    case 'run-start': return 'Inicio de una ejecución';
    case 'run-end': return 'Fin de una ejecución';
    case 'version': return 'Nueva versión de un dataset';
    case 'op': return step.title;
  }
}

/** Texto de las aristas que aparecen en el paso (sin valores). */
function changedText(view: DlView): string {
  const p = view.progress;
  const parts: string[] = [];
  if (p.emitted.length > 0) {
    parts.push(`${plural(p.emitted.length, 'arista nueva', 'aristas nuevas')}: ${p.emitted.map((e) => `${e.from} → ${e.to} (${EDGE_KIND_LABEL[e.kind].toLowerCase()}, ${EDGE_ROLE_LABEL[e.role]}, ${STATUS_LABEL[e.status].toLowerCase()})`).join('; ')}`);
  } else parts.push('Este paso no añade aristas de tabla');
  parts.push(`visibles hasta aquí: ${fmtInt(p.visible)} de ${fmtInt(p.total)}`);
  return `${parts.join('. ')}.`;
}

export function presentStep(view: DlView, hidden: ReadonlySet<string>): PresentedStep {
  const step = view.step as Step;
  const result = hidden.has('narrative:result');
  const explanation = hidden.has('narrative:explanation');
  const op = step.kind === 'op' ? view.trace.run.runs.flatMap((r) => r.ops).find((o) => step.detail.startsWith(`${o.opId}.`))?.op : undefined;
  const run = step.runId === null ? null : view.trace.run.runs.find((r) => r.runId === step.runId);
  return {
    label: stepLabel(step),
    component: result ? null : (run ? `${run.processId} · ${run.runId}` : 'versión de dataset'),
    what: result ? null : step.detail,
    why: explanation ? null : (op ? WHY_OP[op] : WHY_KIND[step.kind]) ?? null,
    changed: result ? null : changedText(view),
    next: view.nextStep ? stepLabel(view.nextStep) : 'Fin de la ejecución',
    flags: { result, explanation },
  };
}

/** Línea de progreso y anuncio: posición y, sin candado, el detalle del paso. */
export function stepLine(step: Step | null, position: number, total: number, hidden: ReadonlySet<string>): string {
  if (!step) return `Sin pasos aplicados (0 de ${total}).`;
  const base = `Paso ${position} de ${total}: ${stepLabel(step)}`;
  return hidden.has('narrative:result') ? `${base}.` : `${base}. ${step.detail}`;
}
