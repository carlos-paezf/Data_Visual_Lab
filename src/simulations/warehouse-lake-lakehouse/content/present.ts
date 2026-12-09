/**
 * Presentación de un paso (K3) y enmascarado bajo el candado de evaluación.
 *
 * Cada paso muestra entrada, ubicación, componente activo, operación, metadatos usados, resultado, métrica, código, explicación y limitación.
 * Toda superficie textual del módulo (narrativa, explicación, historial, inspector, código, anuncio) obtiene esos textos de `presentStep`:
 * con claves ocultas (`concealedKeys`) el resultado, la métrica, la explicación o el código que delatarían la respuesta se sustituyen por
 * `null` (la interfaz muestra «oculto en evaluación»). Ver las reglas en `maskFlags`.
 */
import type { Json, Step } from '../domain';
import { asNum, asObject, asText } from '../state/runs';
import { LOCATION_LABEL, NOT_AVAILABLE, OPERATOR_LABEL, STEP_KIND_LABEL, VERDICT_LABEL } from './format';
import { COMPONENT_LABEL, fmtCost, fmtPair, fmtValue, humanText, labelKey, metadataLabel } from './narrative';

export interface MaskFlags {
  readonly result: boolean;
  readonly metrics: boolean;
  readonly explanation: boolean;
  readonly code: boolean;
  readonly input: boolean;
}

export interface PresentedStep {
  readonly label: string;
  readonly location: string;
  readonly component: string;
  readonly operation: string;
  readonly metadataUsed: string;
  readonly input: string | null;
  readonly result: string | null;
  readonly metrics: string | null;
  readonly code: { readonly language: string; readonly text: string } | null;
  readonly explanation: string | null;
  readonly limitation: string | null;
  readonly flags: MaskFlags;
}

const baseName = (path: string): string => path.split('/').slice(-2).join('/');

/** Rótulo del paso, neutro y sin resultados (no nombra veredictos ni estados de variante). */
export function stepLabel(step: Step): string {
  if (step.kind === 'query-operator') return OPERATOR_LABEL[step.component] ?? step.component;
  if (step.component === 'variant') return 'Preparar los archivos de la tabla';
  if (step.kind === 'validate') return `Validar ${asText(step.input['record'])}`;
  if (step.kind === 'lake-put') return `Poner el objeto ${baseName(asText(step.output['path']))}`;
  if (step.kind === 'lake-remove') return `Quitar el objeto ${baseName(asText(step.output['path']))}`;
  return STEP_KIND_LABEL[step.kind] ?? step.kind;
}

/** Qué elementos de un paso delatan la respuesta con las claves ocultas dadas. */
export function maskFlags(step: Step, hidden: ReadonlySet<string>): MaskFlags {
  if (hidden.size === 0) return { result: false, metrics: false, explanation: false, code: false, input: false };
  const has = (...keys: string[]): boolean => keys.some((k) => hidden.has(k));
  const isOp = step.kind === 'query-operator';
  const isResultOp = isOp && step.component === 'Result';
  const isVerdict = step.kind === 'verdict';
  const isValidate = step.kind === 'validate';
  const isVariant = step.component === 'variant';
  const isFailure = step.kind === 'query-unavailable' || step.kind === 'query-error';
  return {
    result: has('narrative:result') || (isVerdict && has('query:verdict', 'cmp:verdict')) || (isResultOp && has('query:result', 'cmp:analytic')) || (isOp && has('plan:counters')) || (isValidate && has('cmp:raw-status')) || (isVariant && has('variant:note')) || (isFailure && has('cmp:analytic', 'query:result')),
    metrics: has('narrative:metrics') || (isOp && has('plan:counters')) || (isValidate && has('cmp:raw-status')),
    explanation: has('narrative:explanation') || (isVerdict && has('query:verdict', 'cmp:verdict')) || (isValidate && has('cmp:raw-status')) || (isVariant && has('variant:note')) || (isFailure && has('cmp:analytic', 'query:result')),
    code: has('code:active') || (isValidate && has('cmp:raw-status')) || (isVariant && has('variant:note')) || (isVerdict && has('query:verdict', 'cmp:verdict')),
    input: isVariant && has('variant:note'),
  };
}

const cell = (v: Json): string => fmtValue(v);

/** Pares «Rótulo: valor» de un conjunto de datos del paso, con rótulos del dominio y formato por tipo de dato. */
function pairs(o: Readonly<Record<string, Json>>, skip: readonly string[] = []): string {
  return Object.entries(o).filter(([k]) => !skip.includes(k)).map(([k, v]) => fmtPair(k, v)).join(' · ');
}

function inputSummary(step: Step): string {
  if (step.kind === 'query-operator') {
    const params = Object.entries(asObject(step.input['params'])).map(([k, v]) => fmtPair(k, v as Json).replace(/^./, (c) => c.toLowerCase())).join(' · ');
    return `${asText(step.input['operator'])}${params ? ` (${params})` : ''}`;
  }
  if (step.kind === 'validate') return `registro ${asText(step.input['record'])} · transacción ${asText(step.input['txn'])} · cliente ${asText(step.input['cliente'])} · importe ${cell(step.input['importe'])} · fecha ${asText(step.input['fecha'])}`;
  return pairs(step.input, ['query', 'planMatchesTrace']) || '—';
}

function resultSummary(step: Step): string {
  const o = step.output;
  if (step.kind === 'verdict') {
    const kind = asText(o['kind']);
    const reason = asText(o['reason']);
    return `${VERDICT_LABEL[kind] ?? kind}${reason ? ` · ${humanText(reason)}` : ''}`;
  }
  if (step.kind === 'query-operator') {
    const c = pairs(asObject(o['counters']));
    const rows = Array.isArray(o['rows']) ? (o['rows'] as Json[]).map((r) => Object.entries(asObject(r)).map(([k, v]) => `${k} = ${fmtValue(v, k)}`).join(', ')).join(' | ') : '';
    return `${c}${rows ? ` · filas: ${rows}` : ''}`;
  }
  if (step.kind === 'validate') {
    const st = asText(o['status']);
    const reason = asText(o['reason']);
    return st === 'valid' ? 'válido' : `${st.startsWith('duplicate') ? 'duplicado' : 'rechazado'} · ${asText(o['rule'])}${reason ? ` · ${humanText(reason)}` : ''}`;
  }
  return pairs(o) || '—';
}

function metricsSummary(step: Step): string {
  const entries = Object.entries(step.metrics);
  if (entries.length === 0) return 'sin métricas en este paso';
  return entries.map(([k, v]) => `${labelKey(k).replace(/\s*\(milli-uc\)/, '')}: ${v === null ? `${NOT_AVAILABLE} (${humanText(step.metricReasons[k] ?? 'sin motivo')})` : (/milli-uc/.test(k) ? fmtCost(v) : fmtValue(v, k))}`).join(' · ');
}
export function presentStep(step: Step, hidden: ReadonlySet<string> = new Set()): PresentedStep {
  const flags = maskFlags(step, hidden);
  return {
    label: stepLabel(step),
    location: LOCATION_LABEL[step.location] ?? step.location,
    component: step.component === 'variant' ? 'Preparación' : (COMPONENT_LABEL[step.component] ?? OPERATOR_LABEL[step.component] ?? step.component),
    operation: step.kind === 'query-operator' ? (OPERATOR_LABEL[step.component] ?? step.component) : (STEP_KIND_LABEL[step.kind] ?? step.kind),
    metadataUsed: step.metadataUsed.length > 0 ? step.metadataUsed.map(metadataLabel).join(', ') : 'ninguno',
    input: flags.input ? null : inputSummary(step),
    result: flags.result ? null : resultSummary(step),
    metrics: flags.metrics ? null : metricsSummary(step),
    code: flags.code ? null : step.codeRef,
    explanation: flags.explanation ? null : humanText(step.explanation),
    limitation: flags.explanation ? null : humanText(step.limitation),
    flags,
  };
}

/** Una línea del paso para el anuncio y la línea de progreso. */
export function stepLine(step: Step | null, position: number, total: number, hidden: ReadonlySet<string>): string {
  if (!step) return 'Ejecución sin iniciar: avance para aplicar el primer paso.';
  const p = presentStep(step, hidden);
  return `Paso ${position} de ${total}: ${p.label}.${p.explanation ? ` ${p.explanation}` : ''}`;
}

export const MASKED_TEXT = 'oculto en evaluación';
export { asNum };
