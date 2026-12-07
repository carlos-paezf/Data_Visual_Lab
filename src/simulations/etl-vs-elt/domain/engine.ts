import { isBlank, maskEmail, normalizeCity, parseAmountCOP, parseDateStrict, ruleById, typeOf } from './rules';
import {
  CANONICAL, type Aggregates, type CatalogState, type CellChange, type ChangeCategory, type Comparison, type DataType,
  type Issue, type IssueKind, type NodeId, type OpKind, type OpResult, type OpStatus, type Options, type Phase,
  type PipelineState, type Rec, type Scenario, type Strategy, type TargetRow, type Trace, type Value,
} from './types';

/**
 * Motor de ejecución de ETL vs. ELT. Determinístico y sin efectos: a partir de un escenario calcula, para cada
 * estrategia, la secuencia de operaciones y el estado tras cada una. La interfaz solo recorre esa secuencia.
 *
 * ETL y ELT aplican las MISMAS reglas a los MISMOS datos, en el mismo orden lógico. Lo que cambia es dónde se
 * ejecuta cada operación y cuándo cruzan los datos la frontera del destino analítico:
 *  - ETL transforma en un motor externo y carga en el destino solo el resultado.
 *  - ELT carga primero los datos originales en la zona Raw del destino y transforma allí.
 */

interface PlanItem { kind: OpKind; of?: OpKind; run: 1 | 2; failing?: boolean }

const BASE: readonly OpKind[] = [
  'extract', 'land', 'standardize', 'check-required', 'cast-amount', 'check-amount', 'cast-date', 'dedupe',
  'clean-catalog', 'check-customer', 'enrich', 'check-output', 'load', 'aggregate',
];
const FAIL_AT = { extract: 'extract', transform: 'cast-date', load: 'load' } as const;

/** Plan de operaciones. Depende solo de las opciones, así que ETL y ELT tienen siempre el mismo número de pasos. */
export function planOf(options: Options): PlanItem[] {
  const failAt = options.failure ? FAIL_AT[options.failure.stage] : null;
  const plan: PlanItem[] = [];
  for (const kind of BASE) {
    plan.push({ kind, run: 1, failing: kind === failAt });
    if (kind === failAt && options.failure?.retry) plan.push({ kind: 'retry', of: kind, run: 1 });
  }
  if (options.runs === 2) plan.push({ kind: 'rerun', run: 2 }, { kind: 'load', run: 2 }, { kind: 'aggregate', run: 2 });
  return plan;
}

const TITLES: Record<OpKind, string> = {
  extract: 'Extraer de las fuentes', land: '', standardize: 'Estandarizar la estructura',
  'check-required': 'Validar campos obligatorios', 'cast-amount': 'Convertir el importe', 'check-amount': 'Validar el importe',
  'cast-date': 'Convertir y validar la fecha', dedupe: 'Resolver duplicados', 'clean-catalog': 'Normalizar el catálogo de clientes',
  'check-customer': 'Validar la integridad referencial', enrich: 'Enriquecer con la ciudad (JOIN)', 'check-output': 'Validar la salida',
  load: '', aggregate: 'Calcular los indicadores', retry: 'Reintentar', rerun: 'Segunda ejecución',
};
const RULE_OF: Partial<Record<OpKind, string>> = {
  extract: 'CTRL_COUNT', standardize: 'SCHEMA_FIELDS', 'check-required': 'REQUIRED', 'cast-amount': 'AMOUNT_FORMAT',
  'check-amount': 'AMOUNT_NON_NEGATIVE', 'cast-date': 'DATE_VALID', dedupe: 'DEDUP_EXACT', 'clean-catalog': 'CITY_NORMALIZE',
  'check-customer': 'FK_CUSTOMER', enrich: 'ENRICH_CITY', 'check-output': 'OUT_CONSERVATION',
};
const TRANSFORMS: readonly OpKind[] = ['standardize', 'check-required', 'cast-amount', 'check-amount', 'cast-date', 'dedupe', 'clean-catalog', 'check-customer', 'enrich'];

export function titleOf(kind: OpKind, strategy: Strategy): string {
  if (kind === 'land') return strategy === 'etl' ? 'Dejar en staging' : 'Cargar en la zona Raw';
  if (kind === 'load') return strategy === 'etl' ? 'Cargar en el destino analítico' : 'Publicar la tabla analítica';
  return TITLES[kind];
}

function placeOf(kind: OpKind, strategy: Strategy): { phase: Phase; node: NodeId; inDestination: boolean; where: string } {
  const etl = strategy === 'etl';
  if (kind === 'extract' || kind === 'rerun') return { phase: 'E', node: 'extract', inDestination: false, where: 'Conectores de extracción, fuera del destino' };
  if (kind === 'land') return etl
    ? { phase: 'E', node: 'landing', inDestination: false, where: 'Área de staging, fuera del destino' }
    : { phase: 'L', node: 'landing', inDestination: true, where: 'Destino analítico: zona Raw' };
  if (TRANSFORMS.includes(kind)) return etl
    ? { phase: 'T', node: 'transform', inDestination: false, where: 'Motor de transformación externo' }
    : { phase: 'T', node: 'transform', inDestination: true, where: 'Dentro del destino analítico (SQL)' };
  if (kind === 'check-output') return { phase: 'V', node: 'validate', inDestination: !etl, where: etl ? 'Motor de transformación externo' : 'Dentro del destino analítico (SQL)' };
  if (kind === 'load') return { phase: 'L', node: 'target', inDestination: true, where: etl ? 'Destino analítico: tabla de ventas' : 'Destino analítico: publicación de la tabla de ventas' };
  return { phase: 'C', node: 'consume', inDestination: true, where: 'Destino analítico: consulta de los indicadores' };
}

const REMEDY_DECISION = 'Excluido de la publicación por la política de nulos.';

/** Borrador mutable de un paso. Solo vive dentro de `apply`; el estado publicado es inmutable. */
interface Draft {
  index: number;
  strategy: Strategy;
  scenario: Scenario;
  records: Rec[];
  catalog: CatalogState[];
  changes: CellChange[];
  issues: { rid: string; issue: Issue }[];
  affected: Set<string>;
  facts: Record<string, string | number>;
  kind: OpKind;
}

const live = (r: Rec): boolean => r.status === 'active';

function change(d: Draft, i: number, field: string, after: Value, ruleId: string, category: ChangeCategory, afterType?: DataType): void {
  const r = d.records[i];
  const before = r.values[field];
  const entry: CellChange = {
    rid: r.rid, field, before: before ?? null, after, beforeType: r.types[field] ?? typeOf(before), afterType: afterType ?? typeOf(after),
    ruleId, ruleVersion: ruleId === 'CITY_NORMALIZE' || ruleId === 'ENRICH_CITY' ? d.scenario.options.ruleVersion : 1, category, opIndex: d.index,
  };
  d.records[i] = { ...r, values: { ...r.values, [field]: after }, types: { ...r.types, [field]: entry.afterType }, changes: [...r.changes, entry] };
  d.changes.push(entry);
  d.affected.add(r.rid);
}

function reject(d: Draft, i: number, ruleId: string, field: string, found: Value | undefined, expected: string, extra: { kind?: IssueKind; related?: readonly string[]; decision?: Issue['decision']; remedy?: string } = {}): void {
  const rule = ruleById(ruleId);
  const r = d.records[i];
  const kind = extra.kind ?? rule.issue;
  const decided = d.scenario.decisions.find((x) => x.rid === r.rid && x.action !== 'exception');
  const issue: Issue = {
    kind, ruleId, ruleVersion: 1, field, found, expected, opIndex: d.index, opKind: d.kind,
    remedy: extra.remedy ?? rule.remedy, related: extra.related ?? [], decision: extra.decision ?? decided?.action,
  };
  d.records[i] = { ...r, status: kind === 'duplicate' ? 'duplicate' : 'quarantined', issue };
  d.issues.push({ rid: r.rid, issue });
  d.affected.add(r.rid);
}

const nextTargetId = (target: readonly TargetRow[]): number => target.reduce((max, row) => Math.max(max, Number(row.targetId.slice(2))), 0) + 1;
const tid = (n: number): string => `V-${String(n).padStart(4, '0')}`;

/** Filas que saldrían hacia el destino a partir de los registros vigentes (incluye la multiplicación de un join). */
function outgoing(records: readonly Rec[], runId: string, at: number): Omit<TargetRow, 'targetId'>[] {
  return records.filter(live).flatMap((r) => {
    const row = {
      transaction_id: String(r.values.transaction_id), customer_id: String(r.values.customer_id), amount: Number(r.values.amount),
      date: String(r.values.date), segment: (r.values.segment as string | null) ?? null, rid: r.rid, runId, loadedAt: at,
    };
    return [{ ...row, city: (r.values.city as string | null) ?? null, catalogKey: r.catalogKey }, ...r.fanout.map((f) => ({ ...row, city: f.city, catalogKey: f.catalogKey }))];
  });
}

/** Aplica una estrategia de carga a la tabla de destino. `error` indica que la base de datos rechazó la carga. */
export function applyLoad(target: readonly TargetRow[], incoming: readonly Omit<TargetRow, 'targetId'>[], strategy: Options['loadStrategy']): { target: TargetRow[]; inserted: number; updated: number; error: string | null } {
  let seq = nextTargetId(target);
  const withId = (row: Omit<TargetRow, 'targetId'>): TargetRow => ({ ...row, targetId: tid(seq++) });
  if (strategy === 'append') return { target: [...target, ...incoming.map(withId)], inserted: incoming.length, updated: 0, error: null };
  if (strategy === 'overwrite') { seq = 1; return { target: incoming.map(withId), inserted: incoming.length, updated: 0, error: null }; }
  if (strategy === 'insert') {
    const keys = new Set(target.map((t) => t.transaction_id));
    const clash = incoming.find((row) => (keys.has(row.transaction_id) ? true : (keys.add(row.transaction_id), false)));
    if (clash) return { target: [...target], inserted: 0, updated: 0, error: `Clave primaria duplicada: ${clash.transaction_id}. La transacción se revierte.` };
    return { target: [...target, ...incoming.map(withId)], inserted: incoming.length, updated: 0, error: null };
  }
  // MERGE: una fila del destino no puede ser modificada dos veces por la misma sentencia. Si la entrada trae la clave
  // repetida, el motor no puede decidir qué versión prevalece y rechaza la sentencia completa.
  const seen = new Set<string>();
  const twice = incoming.find((row) => (seen.has(row.transaction_id) ? true : (seen.add(row.transaction_id), false)));
  if (twice) return { target: [...target], inserted: 0, updated: 0, error: `MERGE rechazado: la clave ${twice.transaction_id} aparece más de una vez en el lote de entrada. El destino no cambia.` };
  const out = [...target];
  const position = new Map<string, number>();
  out.forEach((t, i) => { if (!position.has(t.transaction_id)) position.set(t.transaction_id, i); });
  let inserted = 0, updated = 0;
  for (const row of incoming) {
    const at = position.get(row.transaction_id);
    if (at !== undefined) { out[at] = { ...row, targetId: out[at].targetId }; updated++; } else { position.set(row.transaction_id, out.length); out.push(withId(row)); inserted++; }
  }
  return { target: out, inserted, updated, error: null };
}

export function aggregate(target: readonly TargetRow[]): Aggregates {
  const total = target.reduce((sum, r) => sum + r.amount, 0);
  const cities = new Map<string, { count: number; total: number; targetIds: string[] }>();
  for (const row of target) {
    const key = row.city ?? '(sin ciudad)';
    const c = cities.get(key) ?? { count: 0, total: 0, targetIds: [] };
    c.count++; c.total += row.amount; c.targetIds.push(row.targetId);
    cities.set(key, c);
  }
  const byCity = [...cities].map(([city, c]) => ({ city, ...c })).sort((a, b) => b.total - a.total || a.city.localeCompare(b.city, 'es'));
  return { count: target.length, total, average: target.length ? Math.round(total / target.length) : 0, byCity };
}

const initialState = (scenario: Scenario): PipelineState => ({
  records: [],
  catalog: scenario.catalog.map((c) => ({ ...c, original: c.city, ambiguous: false })),
  landing: { zone: 'none', rows: 0, persistent: false, pii: 'absent' },
  target: [], aggregates: null, halted: null, runs: 1, retries: 0, transferred: { toEngine: 0, toDestination: 0 },
});

function acquire(scenario: Scenario, batchIndexes: readonly number[], existing: readonly Rec[]): Rec[] {
  const known = new Set(existing.map((r) => r.rid));
  const fresh: Rec[] = batchIndexes.flatMap((bi) => scenario.batches[bi].records.filter((r) => !known.has(r.rid)).map((r): Rec => ({
    rid: r.rid, sourceId: scenario.batches[bi].sourceId, batchId: scenario.batches[bi].batchId, runId: 'RUN-1', native: r.native,
    values: {}, types: {}, status: 'active', node: 'extract', issue: null, changes: [], fanout: [], catalogKey: null, targetIds: [],
  })));
  // Orden de adquisición = orden del identificador de origen: es el que decide la precedencia entre duplicados.
  return [...existing, ...fresh].sort((a, b) => a.rid.localeCompare(b.rid));
}

/** Ejecuta una operación sobre un estado y devuelve el estado siguiente y el resultado de la operación. */
function apply(scenario: Scenario, strategy: Strategy, prev: PipelineState, item: PlanItem, index: number): { state: PipelineState; result: OpResult } {
  const o = scenario.options;
  const etl = strategy === 'etl';
  const kind = item.kind === 'retry' ? (item.of as OpKind) : item.kind;
  const place = placeOf(kind, strategy);
  const d: Draft = { index, strategy, scenario, records: [...prev.records], catalog: [...prev.catalog], changes: [], issues: [], affected: new Set(), facts: {}, kind };
  let state: PipelineState = prev;
  let status: OpStatus = 'ok';
  let note = '';
  const patch = (p: Partial<PipelineState>) => { state = { ...state, ...p }; };
  const inputCount = prev.records.filter(live).length;
  const moveLive = (node: NodeId) => { d.records = d.records.map((r) => (live(r) ? { ...r, node } : r)); };
  const failing = Boolean(item.failing);
  const title = item.kind === 'retry' ? `Reintentar: ${titleOf(kind, strategy).toLowerCase()}` : titleOf(kind, strategy);

  // Un reintento solo tiene sentido si su operación llegó a ejecutarse y falló: con la ejecución detenida también se omite.
  const skipped = prev.halted && item.kind !== 'aggregate' && item.kind !== 'rerun';
  if (skipped) {
    status = 'skipped';
    note = `No se ejecuta: ${prev.halted?.reason}`;
  } else if (item.kind === 'rerun' && prev.halted?.kind === 'failure' && prev.halted.stage !== 'load') {
    // La primera ejecución no llegó a producir un lote transformado: no hay nada que volver a cargar.
    status = 'skipped';
    note = `La segunda ejecución no parte de un resultado válido: ${prev.halted.reason} Hay que resolver el fallo antes de reejecutar.`;
  } else if (item.kind === 'rerun') {
    d.records = d.records.map((r) => ({ ...r, runId: 'RUN-2', status: r.status === 'published' ? 'active' : r.status, node: r.status === 'published' ? 'validate' : r.node }));
    patch({ runs: 2, halted: prev.halted?.kind === 'gate' ? prev.halted : null });
    d.facts.run = 'RUN-2';
    note = 'El pipeline se lanza otra vez con los mismos lotes. Como las reglas son determinísticas, la transformación da el mismo lote de salida y el simulador lo reutiliza: lo que se observa es el efecto de volver a cargarlo.';
  } else if (kind === 'extract') {
    const partial = failing && scenario.batches.length > 1;
    const indexes = partial ? [0] : scenario.batches.map((_, i) => i);
    d.records = acquire(scenario, indexes, item.kind === 'retry' ? prev.records : []);
    d.facts.fuentes = indexes.length;
    d.facts.disponibles = scenario.batches.reduce((n, b) => n + b.declared, 0);
    for (const bi of indexes) {
      const b = scenario.batches[bi];
      if (b.records.length === b.declared) continue;
      // Validación técnica de ingestión: un lote que no cuadra con su total de control no se procesa a medias.
      d.records.forEach((r, i) => {
        if (r.batchId === b.batchId && live(r)) reject(d, i, 'CTRL_COUNT', '(lote)', b.records.length, `${b.declared} registros declarados por la fuente`);
      });
      status = 'warning';
      note = `El lote ${b.batchId} trae ${b.records.length} registros y declara ${b.declared}: se aparta completo.`;
    }
    d.records.forEach((r) => d.affected.add(r.rid));
    d.facts.extraidos = d.records.length;
    if (failing) {
      status = 'failed';
      note = partial ? 'Se perdió la conexión tras leer la primera fuente: la extracción queda incompleta.' : 'Se perdió la conexión con la fuente antes de terminar la lectura.';
      if (!partial) d.records = [];
      if (!o.failure?.retry) patch({ halted: { kind: 'failure', stage: 'extract', reason: 'la extracción falló y no hay reintento.' } });
    } else if (item.kind === 'retry') {
      patch({ retries: prev.retries + 1 });
      note = 'El reintento vuelve a leer las fuentes. El identificador de origen evita adquirir dos veces el mismo registro.';
    }
    if (etl) patch({ transferred: { ...state.transferred, toEngine: d.records.length } });
  } else if (kind === 'land') {
    const pii = o.piiControl === 'none' ? 'clear' : o.piiControl === 'mask' ? 'masked' : 'absent';
    if (etl && o.staging === 'none') {
      status = 'skipped';
      note = 'Sin área de staging: los datos extraídos pasan directamente a la memoria del motor.';
      // El control del dato personal no depende de que exista staging: se aplica igualmente en la memoria del motor.
      d.catalog = d.catalog.map((c) => ({ ...c, email: o.piiControl === 'mask' ? maskEmail(c.email) : o.piiControl === 'drop' ? '' : c.email }));
    } else {
      d.records = d.records.map((r) => ({ ...r, node: 'landing' as NodeId }));
      d.records.forEach((r) => d.affected.add(r.rid));
      patch({
        landing: { zone: etl ? 'staging' : 'raw', rows: d.records.length, persistent: etl ? o.staging === 'persistent' : o.keepRaw, pii },
        transferred: etl ? state.transferred : { ...state.transferred, toDestination: d.records.length },
      });
      d.catalog = d.catalog.map((c) => ({ ...c, email: o.piiControl === 'mask' ? maskEmail(c.email) : o.piiControl === 'drop' ? '' : c.email }));
      d.facts.copias = d.records.length;
      d.facts.correo = pii === 'clear' ? 'en claro' : pii === 'masked' ? 'enmascarado' : 'no se almacena';
      note = etl
        ? `Las ${d.records.length} copias originales quedan en staging${o.staging === 'persistent' ? ', que se conserva para auditoría' : ' hasta que termine la carga'}.`
        : `Los ${d.records.length} registros originales se cargan sin transformar en la zona Raw del destino.`;
    }
  } else if (kind === 'standardize') {
    let adapted = 0, typed = 0;
    // Un cambio de esquema afecta al lote entero (la columna ya no existe); un registro suelto sin un campo es un dato incompleto.
    const gone = new Map(scenario.batches.map((b) => [b.batchId, new Set(CANONICAL.filter((f) => b.records.length > 0 && b.records.every((x) => !(b.fieldMap[f] in x.native))))]));
    d.records.forEach((r, i) => {
      if (!live(r)) return;
      const batch = scenario.batches.find((b) => b.batchId === r.batchId);
      if (!batch) return;
      const values: Record<string, Value> = {};
      let missing: string | null = null;
      let wrongType = false;
      for (const field of CANONICAL) {
        const native = batch.fieldMap[field];
        if (native in r.native) { values[field] = r.native[native]; continue; }
        const alias = Object.keys(batch.aliases ?? {}).find((k) => batch.aliases?.[k] === field && k in r.native);
        if (alias && o.schemaPolicy === 'adapt') { values[field] = r.native[alias]; adapted++; } else if (gone.get(batch.batchId)?.has(field)) missing ??= native;
      }
      if (typeof values.amount === 'number') { wrongType = true; typed++; }
      const types = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeOf(v)]));
      d.records[i] = { ...r, values, types, node: 'transform' };
      d.affected.add(r.rid);
      if (missing && o.schemaPolicy === 'reject') reject(d, i, 'SCHEMA_FIELDS', missing, undefined, `columna «${missing}» presente`);
      else if (wrongType && o.schemaPolicy === 'reject') reject(d, i, 'SCHEMA_FIELDS', 'amount', values.amount, 'importe como texto con separador de miles');
      for (const fix of scenario.corrections.filter((c) => c.rid === r.rid)) {
        if (d.records[i].status === 'active') change(d, i, fix.field, fix.value, 'MANUAL_FIX', 'contenido');
      }
    });
    d.facts.politica = o.schemaPolicy === 'reject' ? 'rechazar' : o.schemaPolicy === 'adapt' ? 'adaptar' : 'aceptar';
    d.facts.adaptados = adapted;
    d.facts.tipoCambiado = typed;
    note = 'Cada fuente nombra los campos a su manera; se llevan a un esquema común sin alterar los valores.';
  } else if (kind === 'check-required') {
    d.records.forEach((r, i) => {
      if (!live(r)) return;
      for (const field of CANONICAL) {
        if (d.records[i].status !== 'active') break;
        const value = r.values[field];
        if (!(field in r.values)) reject(d, i, 'REQUIRED', field, undefined, 'campo presente');
        else if (!isBlank(value)) continue;
        else if (o.nullPolicy === 'impute-zero' && field === 'amount') change(d, i, 'amount', '0', 'IMPUTE_ZERO', 'contenido');
        else if (o.nullPolicy === 'exclude') reject(d, i, 'REQUIRED', field, value, 'valor no nulo', { decision: 'exclude', remedy: REMEDY_DECISION });
        else reject(d, i, 'REQUIRED', field, value, 'valor no nulo');
      }
    });
    d.facts.politica = o.nullPolicy === 'quarantine' ? 'cuarentena' : o.nullPolicy === 'impute-zero' ? 'imputar 0' : 'excluir';
    note = 'Un valor nulo o un campo ausente no es un importe inválido: es información que falta.';
  } else if (kind === 'cast-amount') {
    d.records.forEach((r, i) => {
      if (!live(r)) return;
      const n = parseAmountCOP(r.values.amount);
      if (n === null) reject(d, i, 'AMOUNT_FORMAT', 'amount', r.values.amount, 'entero con punto de miles, p. ej. «100.000»');
      else change(d, i, 'amount', n, 'AMOUNT_FORMAT', 'tipo', 'entero');
    });
    note = 'El texto «100.000» pasa a ser el número 100000. Cambia el tipo; la cantidad es la misma.';
  } else if (kind === 'check-amount') {
    d.records.forEach((r, i) => {
      if (live(r) && Number(r.values.amount) < 0) reject(d, i, 'AMOUNT_NON_NEGATIVE', 'amount', r.values.amount, 'importe ≥ 0');
      else if (live(r)) d.affected.add(r.rid);
    });
    note = 'Regla de negocio: en este escenario una venta no puede tener importe negativo.';
  } else if (kind === 'cast-date') {
    if (failing) {
      status = 'failed';
      const from = etl ? (o.staging === 'none' ? 'las fuentes (hay que volver a extraer)' : 'el área de staging') : 'la zona Raw del destino';
      d.facts.reinicio = from;
      note = `La transformación se interrumpió. El trabajo en curso se pierde; el punto de reinicio es ${from}.`;
      if (!o.failure?.retry) patch({ halted: { kind: 'failure', stage: 'transform', reason: 'la transformación falló y no hay reintento.' } });
    } else {
      if (item.kind === 'retry') {
        patch({ retries: prev.retries + 1 });
        if (etl && o.staging === 'none') patch({ transferred: { ...state.transferred, toEngine: state.transferred.toEngine + d.records.length } });
      }
      d.records.forEach((r, i) => {
        if (!live(r)) return;
        const iso = parseDateStrict(r.values.date);
        if (iso === null) reject(d, i, 'DATE_VALID', 'date', r.values.date, 'fecha dd/mm/aaaa que exista en el calendario');
        else change(d, i, 'date', iso, 'DATE_VALID', 'formato', 'fecha');
      });
      note = 'La fecha se valida contra el calendario y se escribe en ISO 8601. El 31 de noviembre no existe.';
    }
  } else if (kind === 'dedupe') {
    if (!o.dedupe) { status = 'skipped'; note = 'Deduplicación desactivada: los duplicados siguen adelante.'; } else {
      const groups = new Map<string, number[]>();
      d.records.forEach((r, i) => { if (live(r)) groups.set(String(r.values.transaction_id), [...(groups.get(String(r.values.transaction_id)) ?? []), i]); });
      const sig = (r: Rec) => `${r.values.customer_id}|${r.values.amount}|${r.values.date}`;
      let exact = 0, conflicts = 0;
      for (const [, members] of groups) {
        if (members.length < 2) { d.affected.add(d.records[members[0]].rid); continue; }
        const firstOf = new Map<string, number>();
        for (const i of members) {
          const s = sig(d.records[i]);
          const winner = firstOf.get(s);
          if (winner === undefined) firstOf.set(s, i);
          else { reject(d, i, 'DEDUP_EXACT', 'transaction_id', d.records[i].values.transaction_id, `un solo registro por transacción; prevalece ${d.records[winner].rid}`, { related: [d.records[winner].rid] }); exact++; }
        }
        const distinct = [...firstOf.values()];
        if (distinct.length < 2) { d.affected.add(d.records[distinct[0]].rid); continue; }
        conflicts++;
        const rids = distinct.map((i) => d.records[i].rid);
        const keep = o.conflictPolicy === 'latest' ? distinct[distinct.length - 1] : -1;
        for (const i of distinct) {
          if (i === keep) { d.affected.add(d.records[i].rid); continue; }
          const others = rids.filter((x) => x !== d.records[i].rid);
          if (keep >= 0) reject(d, i, 'DEDUP_CONFLICT', 'transaction_id', d.records[i].values.transaction_id, `política: prevalece el último adquirido (${d.records[keep].rid})`, { kind: 'duplicate', related: others });
          else reject(d, i, 'DEDUP_CONFLICT', 'transaction_id', d.records[i].values.transaction_id, 'una sola versión de la transacción', { related: others });
        }
      }
      d.facts.exactos = exact;
      d.facts.contradictorios = conflicts;
      note = 'Dos registros idénticos con la misma clave de negocio son un duplicado exacto: prevalece el primero adquirido.';
    }
  } else if (kind === 'clean-catalog') {
    const counts = new Map<string, number>();
    d.catalog.forEach((c) => counts.set(c.customer_id, (counts.get(c.customer_id) ?? 0) + 1));
    d.catalog = d.catalog.map((c) => {
      const city = normalizeCity(c.city, o.ruleVersion);
      if (city !== c.city) {
        d.changes.push({ rid: c.key, field: 'city', before: c.city, after: city, beforeType: 'texto', afterType: 'texto', ruleId: 'CITY_NORMALIZE', ruleVersion: o.ruleVersion, category: 'formato', opIndex: index });
        d.affected.add(c.key);
      }
      return { ...c, city, ambiguous: (counts.get(c.customer_id) ?? 0) > 1 };
    });
    d.facts.version = `v${o.ruleVersion}`;
    d.facts.clavesRepetidas = [...counts.values()].filter((n) => n > 1).length;
    if (d.facts.clavesRepetidas) status = 'warning';
    note = 'Las ciudades del catálogo se escriben de forma uniforme. El valor original se conserva.';
  } else if (kind === 'check-customer') {
    if (o.joinMode !== 'validated') { status = 'skipped'; note = 'Sin validación previa: el resultado depende solo del tipo de JOIN.'; } else {
      d.records.forEach((r, i) => {
        if (!live(r)) return;
        const rows = d.catalog.filter((c) => c.customer_id === r.values.customer_id);
        const exception = scenario.decisions.some((x) => x.rid === r.rid && x.action === 'exception');
        if (!rows.length && !exception) reject(d, i, 'FK_CUSTOMER', 'customer_id', r.values.customer_id, 'cliente existente en el catálogo maestro');
        else if (rows.length > 1) reject(d, i, 'CATALOG_UNIQUE', 'customer_id', r.values.customer_id, 'una sola fila de catálogo por cliente', { related: rows.map((c) => c.key) });
        else d.affected.add(r.rid);
      });
      note = 'Antes del JOIN se comprueba que cada cliente exista una sola vez en el catálogo: nada se pierde ni se multiplica en silencio.';
    }
  } else if (kind === 'enrich') {
    let matched = 0, unmatched = 0, multiplied = 0;
    d.records.forEach((r, i) => {
      if (!live(r)) return;
      const rows = d.catalog.filter((c) => c.customer_id === r.values.customer_id);
      const segment = scenario.segments.find((s) => s.customer_id === r.values.customer_id)?.segment ?? null;
      if (!rows.length) {
        unmatched++;
        if (o.joinMode === 'inner') { d.records[i] = { ...r, status: 'dropped' }; d.affected.add(r.rid); return; }
        change(d, i, 'city', null, 'ENRICH_CITY', 'contenido');
      } else {
        matched++;
        if (rows.length > 1) multiplied += rows.length - 1;
        change(d, i, 'city', rows[0].city, 'ENRICH_CITY', 'contenido');
        d.records[i] = { ...d.records[i], catalogKey: rows[0].key, fanout: rows.slice(1).map((c) => ({ city: c.city, catalogKey: c.key })) };
      }
      d.records[i] = { ...d.records[i], values: { ...d.records[i].values, segment }, types: { ...d.records[i].types, segment: typeOf(segment) } };
    });
    d.facts.tipo = o.joinMode === 'left' ? 'LEFT JOIN' : 'INNER JOIN';
    d.facts.coincidencias = matched;
    d.facts.sinCorrespondencia = unmatched;
    d.facts.filasMultiplicadas = multiplied;
    if ((unmatched && o.joinMode === 'inner') || multiplied) status = 'warning';
    note = unmatched && o.joinMode === 'inner'
      ? `El INNER JOIN descarta ${unmatched} registro(s) sin cliente en el catálogo y no deja constancia.`
      : multiplied ? `Una clave repetida en el catálogo multiplica ${multiplied} fila(s): el indicador se inflará.`
        : 'Cada transacción recibe la ciudad de su cliente. El segmento puede ser nulo sin que sea un error.';
  } else if (kind === 'check-output') {
    moveLive('validate');
    const rows = outgoing(d.records, 'RUN-1', index);
    const seen = new Map<string, number>();
    rows.forEach((row) => seen.set(row.transaction_id, (seen.get(row.transaction_id) ?? 0) + 1));
    const repeated = [...seen].filter(([, n]) => n > 1).map(([k]) => k);
    const lost = d.records.filter((r) => r.status === 'dropped').length;
    const acquired = d.records.length;
    const accounted = d.records.filter((r) => r.status !== 'dropped').length;
    d.facts.adquiridos = acquired;
    d.facts.conDestino = accounted;
    d.facts.repetidas = repeated.length;
    d.facts.filas = rows.length;
    d.records.forEach((r) => { if (live(r)) d.affected.add(r.rid); });
    if (repeated.length || lost) {
      status = o.outputGate ? 'failed' : 'warning';
      note = [
        repeated.length ? `Unicidad incumplida: ${repeated.slice(0, 3).join(', ')} aparece más de una vez.` : '',
        lost ? `Conciliación incumplida: ${acquired} adquiridos, ${accounted} con destino conocido.` : '',
        o.outputGate ? 'La publicación se bloquea.' : 'La validación no bloquea: se publicará igualmente.',
      ].filter(Boolean).join(' ');
      if (o.outputGate) patch({ halted: { kind: 'gate', reason: 'la validación de salida bloqueó la publicación.' } });
    } else note = `Salida conforme: ${rows.length} filas, sin claves repetidas, y los ${acquired} registros adquiridos tienen destino conocido.`;
  } else if (kind === 'load') {
    const runId = `RUN-${item.run}`;
    // Un reintento no sabe qué filas llegó a escribir el intento fallido: vuelve a enviar el lote completo.
    if (item.kind === 'retry') d.records = d.records.map((r) => (r.status === 'published' ? { ...r, status: 'active' as const } : r));
    const rows = outgoing(d.records, runId, index);
    const atomic = o.failure?.atomic ?? true;
    const partial = failing ? (atomic ? [] : rows.slice(0, Math.ceil(rows.length / 2))) : rows;
    const done = failing && atomic ? { target: [...prev.target], inserted: 0, updated: 0, error: null } : applyLoad(prev.target, partial, o.loadStrategy);
    const idsOf = new Map<string, string[]>();
    for (const t of done.target) { const list = idsOf.get(t.rid); if (list) list.push(t.targetId); else idsOf.set(t.rid, [t.targetId]); }
    d.records = d.records.map((r) => {
      if (r.status !== 'active') return r;
      const targetIds = idsOf.get(r.rid);
      d.affected.add(r.rid);
      return targetIds ? { ...r, status: 'published', node: 'target', targetIds } : r;
    });
    d.facts.estrategia = o.loadStrategy.toUpperCase();
    d.facts.insertadas = done.inserted;
    d.facts.actualizadas = done.updated;
    d.facts.filasEnDestino = done.target.length;
    patch({ target: done.target, retries: item.kind === 'retry' ? prev.retries + 1 : prev.retries });
    if (etl) patch({ transferred: { ...state.transferred, toDestination: state.transferred.toDestination + done.inserted + done.updated } });
    if (failing) {
      status = 'failed';
      note = atomic
        ? 'La carga falló dentro de una transacción: se revierte y el destino queda como estaba.'
        : done.error ? `La carga falló y, además, el destino la rechazó. ${done.error}`
        : `La carga falló a mitad y sin transacción: quedaron escritas ${done.inserted + done.updated} de ${rows.length} filas (publicación parcial).`;
      if (!o.failure?.retry) patch({ halted: { kind: 'failure', stage: 'load', reason: 'la carga falló y no hay reintento.' } });
    } else if (done.error) {
      status = 'failed';
      note = done.error;
      patch({ halted: { kind: 'failure', stage: 'load', reason: 'el destino rechazó la carga por clave duplicada.' } });
    } else {
      const purge = etl ? o.staging === 'transient' : !o.keepRaw;
      if (purge && state.landing.rows) patch({ landing: { ...state.landing, rows: 0 } });
      note = `${done.inserted} fila(s) insertadas y ${done.updated} actualizadas con ${o.loadStrategy.toUpperCase()}. El destino tiene ${done.target.length} fila(s).`;
    }
  } else if (kind === 'aggregate') {
    const agg = aggregate(prev.target);
    patch({ aggregates: agg });
    d.facts.transacciones = agg.count;
    d.facts.total = agg.total;
    d.facts.promedio = agg.average;
    note = `Los indicadores se calculan sobre las ${agg.count} fila(s) de la tabla publicada.`;
  }

  state = { ...state, records: d.records, catalog: d.catalog };
  const result: OpResult = {
    index, kind: item.kind, of: item.of, ...place, title, ruleId: RULE_OF[kind] ?? null, status,
    inputCount, outputCount: state.records.filter(live).length + (kind === 'load' ? state.records.filter((r) => r.status === 'published').length : 0),
    affected: [...d.affected], changes: d.changes, issues: d.issues, facts: d.facts, note,
  };
  return { state, result };
}

export function runPipeline(scenario: Scenario, strategy: Strategy): Trace {
  const plan = planOf(scenario.options);
  const states: PipelineState[] = [initialState(scenario)];
  const ops: OpResult[] = [];
  plan.forEach((item, index) => {
    const { state, result } = apply(scenario, strategy, states[index], item, index);
    states.push(state);
    ops.push(result);
  });
  return { strategy, ops, states };
}

/**
 * Comparación completa. Una secuencia global coordina las dos tuberías: el paso `k` aplica las primeras
 * `positions[k].etl` operaciones de ETL y `positions[k].elt` de ELT. La reproducción recorre esa secuencia;
 * las dos posiciones lógicas viven aquí, en el dominio.
 */
export function compare(scenario: Scenario): Comparison {
  const etl = runPipeline(scenario, 'etl');
  const elt = runPipeline(scenario, 'elt');
  const steps = Math.max(etl.ops.length, elt.ops.length);
  const positions = Array.from({ length: steps + 1 }, (_, k) => ({ etl: Math.min(k, etl.ops.length), elt: Math.min(k, elt.ops.length) }));
  return { scenario, etl, elt, positions };
}

export const clampStep = (c: Comparison, step: number): number => Math.max(0, Math.min(c.positions.length - 1, Math.floor(Number.isFinite(step) ? step : 0)));
/** Estado de una tubería en un paso global. */
export const stateAt = (c: Comparison, strategy: Strategy, step: number): PipelineState => c[strategy].states[c.positions[clampStep(c, step)][strategy]];
/** Última operación aplicada en una tubería en un paso global (null antes de empezar). */
export const opAt = (c: Comparison, strategy: Strategy, step: number): OpResult | null => {
  const p = c.positions[clampStep(c, step)][strategy];
  return p > 0 ? c[strategy].ops[p - 1] : null;
};

/** Recuento de registros por destino. La suma coincide siempre con los adquiridos. */
export function tally(state: PipelineState): { acquired: number; active: number; published: number; quarantined: number; duplicate: number; dropped: number } {
  const n = (status: Rec['status']) => state.records.filter((r) => r.status === status).length;
  return { acquired: state.records.length, active: n('active'), published: n('published'), quarantined: n('quarantined'), duplicate: n('duplicate'), dropped: n('dropped') };
}
