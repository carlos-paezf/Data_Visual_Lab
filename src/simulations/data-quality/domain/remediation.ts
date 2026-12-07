import { evaluate, normalizeText, show } from './evaluate';
import { CITY_DOMAIN } from './dataset';
import type { Row, Table, Value } from './table';
import type { Dataset, Evaluation, Role, RuleDef, TreatmentState } from './types';

/**
 * Remediación trazable. Cada acción produce una versión NUEVA del dataset; el original no cambia nunca. Tras cada
 * acción se revalida con el mismo motor. El resultado técnico (FAIL) y la decisión organizacional (tratamiento) se
 * guardan por separado: aceptar una excepción no convierte un incumplimiento en cumplimiento.
 */

export type Strategy = 'evidence-correction' | 'normalize' | 'impute' | 'deduplicate' | 'exclude' | 'quarantine'
  | 'request-source' | 'source-fix' | 'exception';

/** Procedencia del valor resultante. */
export type Provenance = 'confirmado' | 'estimado' | 'supuesto' | 'no recuperable' | 'sin cambio';

export const STRATEGY_LABEL: Record<Strategy, string> = {
  'evidence-correction': 'Corrección basada en evidencia', normalize: 'Normalización', impute: 'Imputación', deduplicate: 'Deduplicación',
  exclude: 'Exclusión', quarantine: 'Cuarentena', 'request-source': 'Solicitud de corrección a la fuente', 'source-fix': 'Reprocesamiento con la corrección de la fuente',
  exception: 'Excepción autorizada',
};

export interface Action {
  strategy: Strategy;
  recordId: string;
  /** Regla cuya incidencia motiva la acción. */
  ruleId: string;
  column?: string;
  /** Imputación: estadístico o constante. */
  method?: 'median' | 'mean' | 'constant';
  /** Valor para constante o para la corrección que llega de la fuente. */
  value?: Value;
  reason: string;
  actor: Role;
  /** Quien aprueba (excepciones). */
  approver?: Role;
}

export interface LogEntry {
  n: number;
  strategy: Strategy;
  recordId: string;
  ruleId: string;
  ruleVersion: number;
  column: string | null;
  original: Value;
  result: Value;
  provenance: Provenance;
  reason: string;
  actor: Role;
  approver: Role | null;
  evidence: string;
  /** Resultado técnico de la regla para ese registro antes y después de revalidar. */
  before: string;
  after: string;
  treatment: TreatmentState;
  rejected: string | null;
}

export interface Snapshot {
  dataset: Dataset;
  evaluation: Evaluation;
  excluded: readonly string[];
  quarantined: readonly string[];
  /** Tratamiento por incidencia (clave registro|regla de la evaluación ORIGINAL). */
  treatments: Readonly<Record<string, TreatmentState>>;
  log: readonly LogEntry[];
  /** Impacto de negocio: ventas que siguen publicadas y su importe. */
  published: { records: number; amount: number };
}

/** Roles que pueden aprobar una excepción: la responsabilidad es de negocio, no técnica. */
export const EXCEPTION_APPROVERS: readonly Role[] = ['owner', 'business'];

const key = (rid: string, rule: string) => `${rid}|${rule}`;

const withRows = (dataset: Dataset, rows: readonly Row[]): Dataset => {
  const main = dataset.tables[dataset.main] as Table;
  return { ...dataset, tables: { ...dataset.tables, [dataset.main]: { ...main, rows } } };
};

const published = (dataset: Dataset): Snapshot['published'] => {
  const rows = dataset.tables[dataset.main]?.rows ?? [];
  return { records: rows.length, amount: rows.reduce((s, r) => s + (typeof r.amount === 'number' && r.amount > 0 ? r.amount : 0), 0) };
};

/** Estado inicial: la evaluación original y todas sus incidencias abiertas. */
export function initialSnapshot(dataset: Dataset, rules: readonly RuleDef[]): Snapshot {
  const evaluation = evaluate(dataset, rules);
  const treatments: Record<string, TreatmentState> = {};
  for (const i of evaluation.incidents) treatments[key(i.recordId, i.ruleId)] = 'OPEN';
  return { dataset, evaluation, excluded: [], quarantined: [], treatments, log: [], published: published(dataset) };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Aplica una acción sobre el último estado. Una acción no permitida se registra como rechazada y no cambia nada. */
export function apply(prev: Snapshot, action: Action, rules: readonly RuleDef[]): Snapshot {
  const ds = prev.dataset;
  const main = ds.tables[ds.main] as Table;
  const idCol = main.idColumn ?? 'record_id';
  const rule = rules.find((r) => r.id === action.ruleId);
  const rows = main.rows;
  const idx = rows.findIndex((r) => r[idCol] === action.recordId);
  const row = idx >= 0 ? rows[idx] : undefined;
  const column = action.column ?? rule?.columns[0] ?? null;
  const original: Value = row && column ? row[column] ?? null : null;
  const beforeState = prev.evaluation.cells.find((c) => c.recordId === action.recordId && c.ruleId === action.ruleId)?.state ?? 'sin evaluar';

  const reject = (why: string): Snapshot => ({
    ...prev,
    log: [...prev.log, {
      n: prev.log.length + 1, strategy: action.strategy, recordId: action.recordId, ruleId: action.ruleId, ruleVersion: rule?.version ?? 0, column, original, result: original,
      provenance: 'sin cambio', reason: action.reason, actor: action.actor, approver: action.approver ?? null, evidence: '—', before: beforeState, after: beforeState,
      treatment: prev.treatments[key(action.recordId, action.ruleId)] ?? 'OPEN', rejected: why,
    }],
  });
  if (!rule) return reject(`Regla ${action.ruleId} desconocida.`);
  if (!row) return reject(prev.excluded.includes(action.recordId) || prev.quarantined.includes(action.recordId) ? `${action.recordId} ya no está en la versión publicada.` : `Registro ${action.recordId} inexistente.`);

  let nextRows: readonly Row[] = rows;
  let result: Value = original;
  let provenance: Provenance = 'sin cambio';
  let evidence = '';
  let excluded = prev.excluded;
  let quarantined = prev.quarantined;
  let treatment: TreatmentState;
  const setCell = (v: Value) => { nextRows = rows.map((r, i) => (i === idx && column ? { ...r, [column]: v } : r)); result = v; };

  switch (action.strategy) {
    case 'evidence-correction': {
      const c = rule.check;
      if (c.op !== 'matchesReference' && c.op !== 'consistentWith') return reject('Solo hay evidencia para corregir cuando la regla consulta una referencia.');
      const ref = ds.tables[c.ref.table]?.rows.filter((r) => r[c.ref.key] === row[c.key]) ?? [];
      if (ref.length !== 1) return reject(`No hay una única fila de referencia para ${show(row[c.key])}: corregir sería suponer.`);
      setCell(ref[0][c.ref.column] ?? null);
      provenance = 'confirmado';
      evidence = `${c.ref.table}: ${c.ref.key} = ${show(row[c.key])} → ${show(ref[0][c.ref.column])}`;
      treatment = 'REMEDIATED';
      break;
    }
    case 'normalize': {
      if (!column || typeof original !== 'string') return reject('Solo se normalizan textos.');
      const match = CITY_DOMAIN.filter((c) => normalizeText(c) === normalizeText(original));
      if (match.length !== 1) return reject(`«${original}» no corresponde a un único valor canónico.`);
      setCell(match[0]);
      provenance = 'confirmado';
      evidence = `Valor canónico del dominio: ${match[0]}`;
      treatment = 'REMEDIATED';
      break;
    }
    case 'impute': {
      if (!column) return reject('Falta la columna a imputar.');
      if (action.method === 'constant') {
        if (action.value === undefined) return reject('La imputación constante necesita un valor.');
        setCell(action.value);
        provenance = 'supuesto';
        evidence = `Constante elegida por el analista: ${show(action.value)}`;
      } else {
        // El estadístico se calcula con los valores que cumplen la regla en la versión vigente (sin el propio registro).
        const ok = new Set(prev.evaluation.cells.filter((c) => c.ruleId === rule.id && c.state === 'PASS').map((c) => c.recordId));
        const values = rows.filter((r) => ok.has(String(r[idCol])) && r[idCol] !== action.recordId).map((r) => r[column]).filter((v): v is number => typeof v === 'number');
        const stat = action.method === 'mean' ? (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null) : median(values);
        if (stat === null) return reject('No hay valores válidos con los que estimar.');
        setCell(Math.round(stat));
        provenance = 'estimado';
        evidence = `${action.method === 'mean' ? 'Media' : 'Mediana'} de ${values.length} valores válidos = ${show(Math.round(stat))}`;
      }
      treatment = 'REMEDIATED';
      break;
    }
    case 'deduplicate': {
      const group = (prev.evaluation.groups[rule.id] ?? []).find((g) => g.excess.includes(action.recordId));
      if (rule.check.op !== 'unique' || !group) return reject(`${action.recordId} no es un duplicado excedente según ${rule.id}.`);
      nextRows = rows.filter((_, i) => i !== idx);
      excluded = [...excluded, action.recordId];
      // Acción sobre el registro, no sobre la celda: el valor no cambia (se conserva en el original).
      evidence = `Grupo ${group.id}: sobrevive ${group.survivor}`;
      treatment = 'REMEDIATED';
      break;
    }
    case 'exclude': {
      nextRows = rows.filter((_, i) => i !== idx);
      excluded = [...excluded, action.recordId];
      evidence = 'Retirado de la versión publicada; se conserva en el original.';
      treatment = 'REMEDIATED';
      break;
    }
    case 'quarantine': {
      nextRows = rows.filter((_, i) => i !== idx);
      quarantined = [...quarantined, action.recordId];
      evidence = 'Apartado hasta resolver la causa; se conserva con su motivo.';
      treatment = 'QUARANTINED';
      break;
    }
    case 'request-source': {
      evidence = `Solicitud enviada al responsable de ${rule.reference ?? 'la fuente'}; el dato no cambia hasta que la fuente lo corrija.`;
      provenance = original === null ? 'no recuperable' : 'sin cambio';
      treatment = 'UNDER_REVIEW';
      break;
    }
    case 'source-fix': {
      if (action.value === undefined || !column) return reject('El reprocesamiento necesita el valor corregido por la fuente.');
      setCell(action.value);
      provenance = 'confirmado';
      evidence = `Corrección recibida de la fuente y reprocesada: ${show(action.value)}`;
      treatment = 'REMEDIATED';
      break;
    }
    case 'exception': {
      if (!action.approver || !EXCEPTION_APPROVERS.includes(action.approver)) return reject('Una excepción solo la aprueba el Data Owner o el responsable de negocio.');
      if (rule.blocking) return reject(`${rule.id} es bloqueante: no admite excepción.`);
      evidence = `Aprobada por ${action.approver}; el incumplimiento técnico se mantiene y queda documentado.`;
      treatment = 'ACCEPTED_EXCEPTION';
      break;
    }
  }

  const dataset = withRows(ds, nextRows);
  const evaluation = evaluate(dataset, rules);
  const after = evaluation.cells.find((c) => c.recordId === action.recordId && c.ruleId === action.ruleId)?.state ?? 'fuera de la versión publicada';
  // Revalidación: si la corrección no resolvió el incumplimiento, la incidencia sigue abierta, aunque se haya actuado.
  if (treatment === 'REMEDIATED' && after === 'FAIL') treatment = 'OPEN';
  const treatments = { ...prev.treatments, [key(action.recordId, action.ruleId)]: treatment };
  // Un registro excluido o en cuarentena arrastra el resto de sus incidencias abiertas.
  if (action.strategy === 'exclude' || action.strategy === 'quarantine' || action.strategy === 'deduplicate') {
    for (const k of Object.keys(treatments)) if (k.startsWith(`${action.recordId}|`) && treatments[k] === 'OPEN') treatments[k] = treatment;
  }
  return {
    dataset, evaluation, excluded, quarantined, treatments, published: published(dataset),
    log: [...prev.log, {
      n: prev.log.length + 1, strategy: action.strategy, recordId: action.recordId, ruleId: rule.id, ruleVersion: rule.version, column, original, result, provenance,
      reason: action.reason, actor: action.actor, approver: action.approver ?? null, evidence, before: beforeState, after, treatment, rejected: null,
    }],
  };
}

/** Aplica un plan completo y devuelve todos los estados intermedios (posición 0 = inicial). */
export function runPlan(dataset: Dataset, rules: readonly RuleDef[], plan: readonly Action[]): Snapshot[] {
  const states = [initialSnapshot(dataset, rules)];
  for (const a of plan) states.push(apply(states[states.length - 1], a, rules));
  return states;
}

/* ── Planes del capítulo 13 ── */

export const PLANS: Readonly<Record<'responsible' | 'impute' | 'exclude-all', { label: string; actions: readonly Action[] }>> = {
  responsible: {
    label: 'Plan con evidencia y responsables',
    actions: [
      { strategy: 'evidence-correction', recordId: 'R06', ruleId: 'ACC-01', reason: 'La factura F-505 es la referencia autorizada del importe.', actor: 'analyst' },
      { strategy: 'deduplicate', recordId: 'R04', ruleId: 'UNQ-01', reason: 'Reintento de la plataforma: misma venta que R02.', actor: 'engineer' },
      { strategy: 'quarantine', recordId: 'R05', ruleId: 'INT-01', reason: 'Cliente C99 desconocido: se espera al alta en el CRM.', actor: 'steward' },
      { strategy: 'request-source', recordId: 'R08', ruleId: 'CON-01', reason: 'No se sabe si la venta o el CRM tienen la ciudad correcta.', actor: 'steward' },
      { strategy: 'exception', recordId: 'R07', ruleId: 'TIM-01', reason: 'El reporte mensual tolera datos de hasta 30 días.', actor: 'steward', approver: 'business' },
      { strategy: 'request-source', recordId: 'R03', ruleId: 'CMP-01', reason: 'El correo solo lo conoce la tienda.', actor: 'steward' },
      { strategy: 'quarantine', recordId: 'R03', ruleId: 'VAL-01', reason: 'Importe negativo: posible devolución mal registrada.', actor: 'steward' },
    ],
  },
  impute: {
    label: 'Imputar para completar',
    actions: [
      { strategy: 'impute', recordId: 'R03', ruleId: 'CMP-01', column: 'email', method: 'constant', value: 'sin-correo@example.invalid', reason: 'Rellenar el obligatorio.', actor: 'engineer' },
      { strategy: 'impute', recordId: 'R03', ruleId: 'VAL-01', column: 'amount', method: 'median', reason: 'Sustituir el negativo por la mediana.', actor: 'engineer' },
      { strategy: 'evidence-correction', recordId: 'R06', ruleId: 'ACC-01', reason: 'Factura F-505.', actor: 'analyst' },
    ],
  },
  'exclude-all': {
    label: 'Excluir todo lo afectado',
    actions: ['R03', 'R04', 'R05', 'R06', 'R07', 'R08'].map((rid): Action => ({
      strategy: 'exclude', recordId: rid, ruleId: { R03: 'CMP-01', R04: 'UNQ-01', R05: 'INT-01', R06: 'ACC-01', R07: 'TIM-01', R08: 'CON-01' }[rid] as string,
      reason: 'Publicar solo lo que pasa todas las reglas.', actor: 'engineer',
    })),
  },
};
