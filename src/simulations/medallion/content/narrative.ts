import { activeLines, CODE_KINDS, LISTINGS, opKey, type CodeKind } from '../domain/code';
import { CONTRACT_SETS, CONTRACTS_V1, contractFor, contractVersions } from '../domain/contracts';
import type { CheckResult, CounterKey, GateId, LakeState, Operation, PipelineRun } from '../domain/types';
import { recordOf } from '../state/scenario';
import { fmtCop, fmtInt, LAYER_LABEL, OP_LABEL, STATE_GLYPH, STATE_LABEL, valueText } from './format';

/**
 * Narrativa de una operación: todo se deriva de la `Operation` del dominio (entrada, capa, operación, regla o contrato,
 * valores, resultado, evidencia, impacto) y de datos del propio motor (comprobaciones de Silver, filas de Bronze). Los únicos
 * textos propios de la vista son las plantillas de «condición de avance», que dependen del tipo y del estado de la operación.
 */

export interface NarrativeValue {
  readonly label: string;
  readonly from: string;
  readonly to: string;
  /** `to` ya interpreta el dato (conclusión): se oculta con el candado de evaluación. */
  readonly concludes?: boolean;
}
export interface NarrativeCode { readonly kind: CodeKind; readonly line: number | null; readonly text: string | null }

export interface Narrative {
  readonly opId: string;
  readonly position: number;
  readonly total: number;
  readonly layer: string;
  readonly operation: string;
  readonly stateText: string;
  readonly input: readonly (readonly [string, string])[];
  /** Regla (id y versión) con su criterio esperado, si la operación la tiene. */
  readonly rule: string | null;
  /** Contrato (id y versión) que gobierna la operación. */
  readonly contract: string;
  readonly code: readonly NarrativeCode[];
  readonly values: readonly NarrativeValue[];
  readonly result: string;
  readonly evidence: string;
  readonly impact: readonly string[];
  readonly advance: string;
}

const COUNTER_LABEL: Readonly<Record<CounterKey, string>> = {
  received: 'Recibidos', persisted: 'Persistidos', accepted: 'Aceptados', rejected: 'Rechazados', duplicates: 'Duplicados', goldRows: 'Filas de Gold', published: 'Versiones publicadas',
};

/**
 * Versiones de contrato con las que se ejecutó la corrida (R1-02): el manifiesto de la versión de Gold que produjo (`manifest.contractVersions`)
 * y, si la corrida no llegó a producir ninguna (bloqueada o fallida), el conjunto que pidió la petición. Sin ninguno de los dos, rige 1.0.
 */
export function contractVersionsOf(state: LakeState, run: PipelineRun): Readonly<Record<string, string>> {
  const produced = state.goldVersions.find((g) => g.manifest.runId === run.runId);
  if (produced) return produced.manifest.contractVersions;
  if (run.request.contracts !== undefined && Array.isArray(run.request.contracts)) return contractVersions(run.request.contracts);
  const set = run.request.contractVersion !== undefined && Object.hasOwn(CONTRACT_SETS, run.request.contractVersion) ? CONTRACT_SETS[run.request.contractVersion] : CONTRACTS_V1;
  return contractVersions(set);
}

/** Contrato que gobierna la operación según su capa y, en los gates, según el gate; la versión es la de la ejecución, no una constante. */
function contractOf(op: Operation, versions: Readonly<Record<string, string>>): { id: string; version: string } {
  const gate: GateId = op.kind === 'gate-decision' ? (String(op.input.gate) as GateId)
    : op.layer === 'ingest' ? 'ingest→bronze' : op.layer === 'bronze' || op.layer === 'silver' ? 'bronze→silver' : op.layer === 'gold' ? 'silver→gold' : 'gold→consumo';
  const c = contractFor(CONTRACTS_V1, gate);
  return { id: c.id, version: Object.hasOwn(versions, c.id) ? versions[c.id] : c.version };
}

function checksOf(state: LakeState, run: PipelineRun, recordId: string): readonly CheckResult[] {
  const sv = state.silverVersions.find((s) => s.version === run.silverVersion);
  return sv ? sv.checks.filter((c) => c.recordId === recordId) : [];
}

const payloadText = (p: Readonly<Record<string, string>>): string => Object.values(p).join(' · ');

function valuesOf(op: Operation, state: LakeState, run: PipelineRun): NarrativeValue[] {
  const id = String(op.input.recordId ?? '');
  switch (op.kind) {
    case 'ingest-event': {
      const rows = op.lineage.to.map((rowId) => state.bronze.find((b) => b.rowId === rowId)).filter((b): b is NonNullable<typeof b> => b !== undefined);
      return rows.map((b) => ({ label: b.recordId, from: payloadText(b.payload), to: `${b.rowId} en ${b.dataset}` }));
    }
    case 'apply-correction':
      return [{ label: `${id} · ${String(op.input.field)}`, from: String(op.input.bronzeValue ?? '—'), to: String(op.output.effectiveValue) }];
    case 'dedupe':
      return [{ label: `${id} (clave ${String(op.input.txn)})`, from: `fuente ${String(op.input.source)}`, to: `excedente de ${String(op.output.keptRecordId)}`, concludes: true }];
    case 'validate': {
      const cs = checksOf(state, run, id);
      const bad = cs.filter((c) => c.status !== 'pass' && c.status !== 'not-applicable');
      return (bad.length ? bad : cs.slice(0, 3)).map((c) => ({ label: c.field ?? 'registro', from: c.observed ?? '—', to: c.status === 'pass' ? 'cumple' : c.status === 'fail' ? 'incumple' : c.status, concludes: true }));
    }
    case 'promote-silver': {
      if (op.state !== 'applied') return [{ label: id, from: 'válido', to: 'retenido por el gate', concludes: true }];
      const src = recordOf(id);
      return [
        { label: 'importe', from: String(op.input.amountText ?? src?.payload.importe ?? '—'), to: fmtCop(Number(op.output.amountCop)) },
        { label: 'fecha', from: src?.payload.fecha ?? '—', to: String(op.output.saleDate ?? '—') },
        { label: 'ciudad', from: `«${String(op.input.cityRaw ?? '—')}»`, to: String(op.output.city ?? '—') },
      ];
    }
    case 'quarantine':
      return [{ label: `${id} · ${String(op.input.field ?? '')}`, from: String(op.input.observed ?? '—'), to: `cuarentena (${String(op.output.category)})`, concludes: true }];
    case 'aggregate':
      return [{ label: String(op.input.city), from: `${String(op.input.silverRows)} fila(s) de Silver`, to: `${String(op.output.transactions)} transacción(es) · ${fmtCop(Number(op.output.total))}` }];
    case 'compute-indicator': {
      const v = op.output.value;
      return [{ label: String(op.input.indicator), from: 'registros contribuyentes', to: v === null ? 'no disponible' : String(op.input.indicator) === 'transacciones' ? fmtInt(Number(v)) : fmtCop(Number(v)) }];
    }
    case 'publish':
      return [{ label: String(op.input.product), from: op.output.previous === null ? 'sin versión vigente' : `@${String(op.output.previous)}`, to: `@${String(op.output.published)} vigente` }];
    default:
      return [];
  }
}

function advanceOf(op: Operation): string {
  const gateDecision = String(op.output.decision ?? op.result);
  switch (op.kind) {
    case 'ingest-event':
      return op.state === 'applied' ? 'Avanza a Bronze si la carga trae los campos del esquema (contrato ingest→bronze). El contenido no se evalúa aquí.'
        : op.state === 'skipped' ? 'No avanza: el evento ya estaba persistido (idempotencia por identificador de evento).' : 'No avanza: la entrega falló y solo queda en el registro de recepciones.';
    case 'apply-correction': return 'La corrección se vincula como información complementaria; la fila de Bronze no se modifica.';
    case 'dedupe': return 'Se conserva una fila por clave de negocio; el excedente pasa a cuarentena.';
    case 'validate': return op.state === 'applied' ? 'Avanza a Silver: no incumple ninguna regla de severidad error o bloqueante.' : 'No avanza: incumple al menos una regla; el gate decide su destino.';
    case 'promote-silver': return op.state === 'applied' ? 'Entra a Silver con valores tipados y estandarizados.' : 'Queda retenido: el gate no autorizó la promoción del conjunto.';
    case 'quarantine': return 'No avanza: permanece en cuarentena hasta resolver el incumplimiento.';
    case 'gate-decision': return `Decisión: ${gateDecision}. Solo authorized o partial dejan avanzar; blocked y review-required detienen el paso.`;
    case 'aggregate': return 'Se agrega solo si el gate silver→gold autorizó; cada fila lista los registros que contribuyen.';
    case 'compute-indicator': return 'Se calcula sobre los registros contribuyentes; sin transacciones el valor es no disponible, nunca cero.';
    case 'build-detail': return 'Producto restringido: solo lo lee un consumidor autorizado.';
    case 'publish': return 'Se publica de forma atómica solo si el gate gold→consumo autorizó.';
    case 'publish-failed': return 'No se publica: la versión vigente permanece intacta.';
    case 'resume-checkpoint': return 'Reanuda desde el último checkpoint válido sin recalcular Silver.';
    case 'noop': return 'No cambia la publicación vigente.';
  }
}

export function narrate(op: Operation, position: number, total: number, state: LakeState, run: PipelineRun): Narrative {
  const contract = contractOf(op, contractVersionsOf(state, run));
  const check = op.ruleId ? state.silverVersions.find((s) => s.version === run.silverVersion)?.checks.find((c) => c.ruleId === op.ruleId) : undefined;
  const rule = op.ruleId && !op.ruleId.startsWith('C-') ? `${op.ruleId}@${op.ruleVersion ?? '1'}${check ? ` · esperado: ${check.expected}` : ''}` : null;
  const key = opKey(op);
  const code = CODE_KINDS.map((kind): NarrativeCode => {
    const line = activeLines(kind, op)[0];
    return { kind, line: line ?? null, text: line === undefined ? null : LISTINGS[kind].lines[line].text.trim() };
  });
  const impact = Object.entries(op.effect.counters).filter(([, d]) => d).map(([k, d]) => `${COUNTER_LABEL[k as CounterKey]} ${(d ?? 0) > 0 ? '+' : ''}${d}`);
  if (key.startsWith('indicator:') && op.output.value !== null) impact.push(`Indicador ${String(op.input.indicator)} calculado`);
  if (key.startsWith('indicator:') && op.output.value === null) impact.push(`Indicador ${String(op.input.indicator)}: no disponible (${String(op.output.reason ?? 'sin motivo')})`);
  return {
    opId: op.opId, position, total, layer: LAYER_LABEL[op.layer], operation: OP_LABEL[op.kind],
    stateText: `${STATE_GLYPH[op.state]} ${STATE_LABEL[op.state]}`,
    input: Object.entries(op.input).map(([k, v]) => [k, valueText(k, v)] as const),
    rule, contract: `${contract.id}@${contract.version}`, code, values: valuesOf(op, state, run),
    result: op.result, evidence: op.evidence, impact: impact.length ? impact : ['Sin cambio en los contadores'], advance: advanceOf(op),
  };
}

/** Texto de una línea para anuncios y progreso (solo datos de la operación). */
export const describeOp = (op: Operation, position: number, total: number): string =>
  `Operación ${position} de ${total}: ${OP_LABEL[op.kind]} en ${LAYER_LABEL[op.layer]}. ${STATE_LABEL[op.state]}.`;

