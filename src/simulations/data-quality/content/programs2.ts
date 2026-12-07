import type { Variant } from './chapters';
import { esText, stateText, treatmentText } from './labels';
import { num, type BandField, type ProgramBand, type ProgramHistoryEntry } from './programs';
import { baseDataset } from '../domain/dataset';
import { show } from '../domain/evaluate';
import { CAPABILITY_LABEL } from './labels';
import { ROLES, roleInfo, lifecycle, type Lifecycle } from '../domain/governance';
import { DIMENSION_LABEL, dimensionScores } from '../domain/metrics';
import { propagate, traceIncident, type CauseNode, type Propagation, type Trace } from '../domain/propagation';
import { PLANS, runPlan, STRATEGY_LABEL, type Action, type LogEntry, type Snapshot } from '../domain/remediation';
import { BASE_RULE_IDS, rulesById } from '../domain/rules';
import type { Evaluation, Incident } from '../domain/types';

/**
 * Programas de causa raíz, remediación y gobernanza. Igual que en `programs.ts`: el texto sale de funciones del dominio
 * (`propagate`, `traceIncident`, `runPlan`, `lifecycle`) y los campos `secret` son la respuesta y se omiten con el candado.
 */

/* ── Causa raíz ──────────────────────────────────────────────────────── */

export interface CauseFacts {
  mode: 'chain' | 'incidents';
  propagation: Propagation;
  /** Eslabones ya investigados (modo cadena), en el orden de la investigación. */
  revealed: readonly CauseNode[];
  /** Eslabón en curso. */
  current: CauseNode | null;
  /** Incidencias rastreadas (modo incidencias). */
  traces: readonly Trace[];
}

let prop: Propagation | null = null;
const propagation = (): Propagation => (prop ??= propagate());

/** Detalle de un eslabón; con el candado se sustituye la lectura interpretativa por el dato observable. */
export function nodeDetail(node: CauseNode, locked: boolean): string {
  if (!locked) return node.detail;
  const p = propagation();
  const locks: Record<string, string> = {
    decision: 'Decisión de presupuesto por ciudad',
    table: `${p.joined.length} filas para ${p.sales.length} ventas`,
    join: 'JOIN ventas–clientes por customer_id',
    // Neutro y sin afirmar hechos: el dominio no demuestra cuándo se creó la segunda fila (hallazgo D-1 del gate F5).
    migration: 'Bitácora de cargas: sin consultar todavía',
  };
  return locks[node.id] ?? node.detail;
}

/** Rótulo de un eslabón; con el candado, los eslabones hipotéticos llevan un nombre neutro (QA-11). */
export function nodeLabel(node: CauseNode, locked: boolean): string {
  if (!locked) return node.label;
  const neutral: Record<string, string> = { migration: 'Bitácora de cargas del CRM', decision: 'Uso del indicador' };
  return neutral[node.id] ?? node.label;
}

export const causeSteps = (variant: Variant | undefined, ev: Evaluation): number => (variant?.trace === 'incidents' ? ev.incidents.length : propagation().steps.length);

const CAUSE_SQL: Record<string, string> = {
  kpi: 'SELECT city, SUM(amount) FROM ventas_enriquecidas GROUP BY city;',
  decision: '-- decisión: presupuesto por ciudad según el indicador',
  table: 'SELECT count(*) FROM ventas_enriquecidas;   -- ¿igual a count(*) de ventas?',
  join: 'SELECT v.*, c.name FROM ventas v JOIN clientes c ON c.customer_id = v.customer_id;',
  inner: 'SELECT v.record_id FROM ventas v LEFT JOIN clientes c USING (customer_id) WHERE c.customer_id IS NULL;',
  crm: 'SELECT customer_id, count(*) FROM clientes GROUP BY customer_id HAVING count(*) > 1;',
  migration: "SELECT * FROM bitacora_cargas WHERE tabla = 'clientes' ORDER BY fecha;   -- hipótesis: aún sin consultar",
};

export function causeBand(variant: Variant | undefined, ev: Evaluation, position: number): { band: ProgramBand | null; facts: CauseFacts; history: ProgramHistoryEntry[] } {
  const p = propagation();
  const mode = variant?.trace === 'incidents' ? 'incidents' : 'chain';
  const steps = causeSteps(variant, ev);
  const at = Math.max(0, Math.min(steps, Math.round(position)));
  if (mode === 'incidents') {
    const traces = ev.incidents.slice(0, at).map((i: Incident) => traceIncident(ev, i));
    const t = traces[at - 1];
    const facts: CauseFacts = { mode, propagation: p, revealed: [], current: null, traces };
    const history = traces.map((x) => ({ label: `${x.incident.recordId} · ${x.incident.ruleId}`, note: x.columns, source: x.incident.ruleId, bad: false }));
    if (!t) return { band: null, facts, history };
    const fields: BandField[] = [
      { id: 'entrada', label: 'Entrada', text: `Incidencia ${t.incident.recordId} · ${t.incident.ruleId}` },
      { id: 'regla', label: 'Pregunta', text: '¿De dónde viene el dato y a qué indicadores llega?' },
      { id: 'condicion', label: 'Columnas implicadas', text: t.columns },
      { id: 'observado', label: 'Valor observado', text: `${show(t.incident.observed)} · esperado: ${t.incident.expected}` },
      { id: 'resultado', label: 'Resultado', secret: true, text: `Fuente: ${t.source} · tabla ${t.table}` },
      { id: 'evidencia', label: 'Evidencia', secret: true, text: t.reference ? `Referencia consultada: ${t.reference}.` : 'La regla no usa una referencia externa.' },
      { id: 'impacto', label: 'Impacto en métricas', secret: true, text: `Indicadores afectados: ${t.indicators}.` },
      { id: 'codigo', label: 'Código (línea activa)', text: `SELECT * FROM ventas WHERE record_id = '${t.incident.recordId}';` },
      { id: 'explicacion', label: 'Explicación', secret: true, wide: true, text: `El responsable del dato es ${roleInfo(t.owner).label}; lo custodia ${roleInfo(t.steward).label}.` },
      { id: 'tratamiento', label: 'Posible tratamiento', secret: true, wide: true, text: t.mitigation },
    ];
    const short = `${t.incident.recordId} · ${t.incident.ruleId}: ${t.columns}`;
    return { band: { unit: 'Incidencia', fields, short, full: `${short} · ${t.source}`, tone: 'info', metrics: [['Incidencias rastreadas', `${at} de ${steps}`], ['Fuente', t.source], ['Responsable', roleInfo(t.owner).label], ['Columnas', t.columns]] }, facts, history };
  }
  const order = p.steps.map((id) => p.nodes.find((n) => n.id === id) as CauseNode);
  const revealed = order.slice(0, at);
  const node = revealed[at - 1] ?? null;
  const facts: CauseFacts = { mode, propagation: p, revealed, current: node, traces: [] };
  const history = revealed.map((n) => ({ label: n.label, lockedLabel: nodeLabel(n, true), note: n.layer, source: n.layer, bad: false }));
  if (!node) return { band: null, facts, history };
  const fields: BandField[] = [
    { id: 'entrada', label: 'Entrada', text: `${node.layer} · ${node.label}`, lockedText: `${node.layer} · ${nodeLabel(node, true)}` },
    { id: 'regla', label: 'Pregunta', text: at === 1 ? '¿El indicador coincide con las ventas?' : '¿Qué produce el eslabón anterior?' },
    { id: 'condicion', label: 'Criterio', text: 'Un eslabón es confirmado solo si los datos o los metadatos lo demuestran; si no, es una hipótesis.', lockedText: 'Cada eslabón se investiga con los datos disponibles.' },
    { id: 'observado', label: 'Valor observado', text: node.detail, lockedText: nodeDetail(node, true) },
    { id: 'resultado', label: 'Resultado', secret: true, text: `${node.role} · evidencia ${node.evidence}` },
    { id: 'evidencia', label: 'Evidencia', secret: true, text: node.evidenceText },
    { id: 'impacto', label: 'Impacto en métricas', text: `${p.city.name}: ${num(p.city.reported)} reportadas frente a ${num(p.city.expected)} · total ${num(p.total.reported)} frente a ${num(p.total.expected)}` },
    { id: 'codigo', label: 'Código (línea activa)', text: CAUSE_SQL[node.id] ?? '—' },
    { id: 'explicacion', label: 'Explicación', secret: true, wide: true, text: node.role === 'hipótesis' ? 'Es una posibilidad razonable pero nada en los datos la demuestra: hay que comprobarla antes de actuar.' : `Eslabón ${node.role}: ${node.evidenceText}` },
    { id: 'tratamiento', label: 'Posible tratamiento', secret: true, wide: true, text: `${node.mitigation} Responsable: ${roleInfo(node.owner).label}.` },
  ];
  const short = nodeLabel(node, true);
  return { band: { unit: 'Eslabón', fields, short, full: `${node.label} · ${node.role}`, tone: node.evidence === 'hipótesis' ? 'info' : 'ok', metrics: [['Eslabones', `${at} de ${steps}`], [`Ventas de ${p.city.name}`, `${num(p.city.reported)} / ${num(p.city.expected)}`], ['Total', `${num(p.total.reported)} / ${num(p.total.expected)}`], ['Filas tras el JOIN', `${p.joined.length} de ${p.sales.length} ventas`]] }, facts, history };
}

/* ── Remediación ─────────────────────────────────────────────────────── */

export interface RemediationFacts {
  label: string;
  actions: readonly Action[];
  states: readonly Snapshot[];
  state: Snapshot;
  before: Snapshot;
  entry: LogEntry | null;
}

const runs = new Map<string, readonly Snapshot[]>();
export function planRun(plan: keyof typeof PLANS): readonly Snapshot[] {
  let hit = runs.get(plan);
  if (!hit) { hit = runPlan(baseDataset(), rulesById(BASE_RULE_IDS), PLANS[plan].actions); runs.set(plan, hit); }
  return hit;
}
export const remediationSteps = (variant: Variant | undefined): number => PLANS[variant?.plan ?? 'responsible'].actions.length;

const REM_CODE: Record<string, string> = {
  'evidence-correction': 'ventas.loc[ventas.record_id == rid, col] = facturacion.set_index("order_id").loc[pedido, "amount_billed"]',
  normalize: 'ventas.loc[ventas.record_id == rid, "city"] = canonica(ventas.loc[ventas.record_id == rid, "city"])',
  impute: 'ventas.loc[ventas.record_id == rid, col] = ventas.loc[validos, col].median()',
  deduplicate: 'ventas = ventas[ventas.record_id != rid]   # duplicado excedente',
  exclude: 'ventas = ventas[ventas.record_id != rid]',
  quarantine: 'cuarentena = pd.concat([cuarentena, ventas[ventas.record_id == rid]]); ventas = ventas[ventas.record_id != rid]',
  'request-source': 'solicitudes.append({"registro": rid, "regla": regla, "dueño": responsable})   # el dato no cambia',
  'source-fix': 'ventas.loc[ventas.record_id == rid, col] = valor_de_la_fuente',
  exception: 'excepciones.append({"registro": rid, "regla": regla, "aprobó": aprobador})   # el FAIL técnico se mantiene',
};
export const REMEDIATION_STRATEGIES = Object.keys(REM_CODE);

/** Qué le pasó al valor o al registro, en lenguaje de negocio (no «valor → valor» cuando la acción retira el registro). */
export function resultText(e: LogEntry): string {
  if (e.rejected) return `Rechazada: ${e.rejected}`;
  if (e.strategy === 'quarantine') return 'Registro apartado en cuarentena';
  if (e.strategy === 'deduplicate' || e.strategy === 'exclude') return 'Registro retirado de la versión publicada';
  if (e.strategy === 'request-source') return 'Sin cambio: solicitud enviada a la fuente';
  if (e.strategy === 'exception') return 'Sin cambio: riesgo aceptado';
  return `${show(e.original)} → ${show(e.result)}`;
}

const pubText = (s: Snapshot) => `${s.published.records} ventas · ${num(s.published.amount)} COP`;

export function remediationBand(variant: Variant | undefined, position: number): { band: ProgramBand | null; facts: RemediationFacts; history: ProgramHistoryEntry[] } {
  const plan = variant?.plan ?? 'responsible';
  const states = planRun(plan);
  const at = Math.max(0, Math.min(states.length - 1, Math.round(position)));
  const state = states[at];
  const before = states[Math.max(0, at - 1)];
  const entry = at === 0 ? null : state.log[at - 1];
  const actions = PLANS[plan].actions;
  const facts: RemediationFacts = { label: PLANS[plan].label, actions, states, state, before, entry };
  const history = state.log.map((e) => ({ label: `${e.recordId} · ${STRATEGY_LABEL[e.strategy]}`, note: e.rejected ? '✕ rechazada' : `✓ ${treatmentText(e.treatment)}`, source: e.ruleId, bad: !!e.rejected, lockedLabel: `${e.recordId} · ${e.ruleId}` }));
  if (!entry) return { band: null, facts, history };
  const a = actions[at - 1];
  const rejected = entry.rejected !== null;
  const explanation = rejected ? `La acción no se permitió: ${entry.rejected}`
    : entry.strategy === 'exception' ? 'La excepción registra una decisión de negocio; el resultado técnico sigue en FAIL y el incumplimiento queda documentado.'
      : entry.strategy === 'impute' ? `Se completó el campo, pero el valor es ${entry.provenance}: imputar no demuestra que sea exacto.`
        : entry.strategy === 'request-source' || entry.strategy === 'quarantine' ? 'El dato no se inventa: se apartó o se pidió a la fuente, a costa de publicar menos ventas.'
          : entry.after === 'FAIL' ? 'Se actuó, pero la revalidación sigue dando «falla»: la incidencia no se cierra.' : 'La revalidación con el mismo motor confirma el resultado.';
  const fields: BandField[] = [
    { id: 'entrada', label: 'Entrada', text: `${a.recordId} · ${a.ruleId} · ${entry.column ?? '—'}` },
    { id: 'regla', label: 'Estrategia', text: STRATEGY_LABEL[a.strategy] },
    { id: 'condicion', label: 'Motivo', secret: true, text: a.reason },
    { id: 'observado', label: 'Valor observado', text: `Original: ${show(entry.original)}` },
    { id: 'resultado', label: 'Resultado', secret: true, text: rejected ? `RECHAZADA: ${entry.rejected}` : `APLICADA: ${resultText(entry)} (procedencia: ${entry.provenance})` },
    { id: 'evidencia', label: 'Evidencia', secret: true, text: esText(entry.evidence) },
    { id: 'actor', label: 'Actúa', text: roleInfo(a.actor).label },
    ...(a.approver ? [{ id: 'aprobador', label: 'Aprueba', concealKey: 'band:aprobador', text: roleInfo(a.approver).label }] : []),
    { id: 'impacto', label: 'Impacto en métricas', secret: true, text: `Resultado técnico ${stateText(entry.before)} → ${stateText(entry.after)} · publicadas: ${pubText(before)} → ${pubText(state)}` },
    { id: 'codigo', label: 'Código (línea activa)', text: REM_CODE[a.strategy] },
    { id: 'explicacion', label: 'Explicación', secret: true, wide: true, text: explanation },
    { id: 'tratamiento', label: 'Tratamiento', secret: true, wide: true, text: `Tratamiento de la incidencia: ${treatmentText(entry.treatment)}.` },
  ];
  const short = `${a.recordId} · ${a.ruleId}`;
  const open = Object.values(state.treatments).filter((t) => t === 'OPEN').length;
  return {
    band: {
      unit: 'Acción', fields, short, full: `${short} · ${rejected ? 'rechazada' : treatmentText(entry.treatment)}`, tone: rejected ? 'bad' : 'ok',
      metrics: [['Ventas publicadas', pubText(state)], ['Incidencias abiertas', String(open)], ['Acciones rechazadas', String(state.log.filter((e) => e.rejected).length)], ['Excluidas / en cuarentena', `${state.excluded.length} / ${state.quarantined.length}`]],
    },
    facts, history,
  };
}

/** Resultado por dimensión antes (original) y después de la acción en curso. */
export function dimensionsBeforeAfter(facts: RemediationFacts): { label: string; before: number | null; after: number | null; coverage: number | null }[] {
  const base = dimensionScores(facts.states[0].evaluation);
  const now = dimensionScores(facts.state.evaluation);
  return base.map((d, i) => ({ label: DIMENSION_LABEL[d.dimension], before: d.value, after: now[i].value, coverage: now[i].coverage }));
}

/* ── Gobernanza ──────────────────────────────────────────────────────── */

export interface GovernanceFacts {
  incident: string;
  lifecycle: Lifecycle | null;
  snapshot: Snapshot;
}

export const GOVERNANCE_STEPS = 10;

export function governanceBand(variant: Variant | undefined, position: number): { band: ProgramBand | null; facts: GovernanceFacts; history: ProgramHistoryEntry[] } {
  const snapshot = planRun('responsible')[PLANS.responsible.actions.length];
  const incident = variant?.incident ?? 'R06|ACC-01';
  const [recordId, ruleId] = incident.split('|');
  const life = lifecycle(snapshot, recordId, ruleId);
  const facts: GovernanceFacts = { incident, lifecycle: life, snapshot };
  const at = Math.max(0, Math.min(GOVERNANCE_STEPS, Math.round(position)));
  const history = (life?.stages ?? []).slice(0, at).map((s, i) => ({ label: `${i + 1}. ${s.stage}`, note: s.done ? '✓' : '○ pendiente', source: s.actor ?? '', bad: !s.done }));
  if (!life || at === 0) return { band: null, facts, history };
  const st = life.stages[at - 1];
  const actor = st.actor ? roleInfo(st.actor) : null;
  const ownerRole = ROLES.find((r) => r.id === (snapshot.log.find((e) => e.recordId === recordId)?.approver ?? 'owner'));
  const fields: BandField[] = [
    { id: 'entrada', label: 'Entrada', text: `Incidencia ${recordId} · ${ruleId}` },
    { id: 'regla', label: 'Etapa', text: `${at}. ${st.stage}` },
    { id: 'condicion', label: 'Estado de la incidencia', secret: true, text: `Tratamiento: ${treatmentText(life.treatment)}` },
    { id: 'observado', label: 'Valor observado', secret: true, text: st.done ? 'Etapa completada.' : 'Etapa pendiente: nadie ha actuado todavía.' },
    { id: 'resultado', label: 'Resultado', secret: true, text: actor ? `Actúa: ${actor.label}` : 'Sin responsable: la etapa no ocurrió.' },
    { id: 'evidencia', label: 'Evidencia', secret: true, text: esText(st.detail, STRATEGY_LABEL) },
    { id: 'impacto', label: 'Impacto en métricas', secret: true, text: actor ? `Puede: ${actor.can.map((c) => CAPABILITY_LABEL[c].toLowerCase()).join(', ')}.` : '—' },
    { id: 'codigo', label: 'Código (línea activa)', text: `SELECT * FROM bitacora WHERE registro = '${recordId}' AND regla = '${ruleId}' ORDER BY n;` },
    { id: 'explicacion', label: 'Explicación', secret: true, wide: true, text: actor ? `${actor.label}: ${actor.responsibility}` : 'Mientras no haya revalidación con la regla en «cumple» o una excepción aprobada, la incidencia no se cierra.' },
    { id: 'tratamiento', label: 'Posible tratamiento', secret: true, wide: true, text: ownerRole ? `Quien aprueba o responde por el dato: ${ownerRole.label}.` : '—' },
  ];
  const short = `${recordId} · ${ruleId}: ${st.stage}`;
  return { band: { unit: 'Etapa', fields, short, full: `${short} · ${actor ? actor.label : 'pendiente'}`, tone: st.done ? 'ok' : 'info', metrics: [['Etapa', `${at} de ${GOVERNANCE_STEPS}`], ['Tratamiento', treatmentText(life.treatment)], ['Etapa en curso', life.stages[life.current].stage], ['Completadas', String(life.stages.filter((s) => s.done).length)]] }, facts, history };
}

/* ── Listados ilustrativos ───────────────────────────────────────────── */

export interface ProgramCode { pandas: string[]; sql: string[]; pandasActive: number; sqlActive: number }

export function causeCode(f: CauseFacts): ProgramCode {
  if (f.mode === 'incidents') {
    const t = f.traces[f.traces.length - 1];
    return {
      sql: [t ? `SELECT * FROM ventas WHERE record_id = '${t.incident.recordId}';` : '-- sin incidencia'], sqlActive: t ? 0 : -1,
      pandas: ['inc = ventas[ventas["record_id"] == rid]', 'regla = reglas[reglas["id"] == regla_id]', 'regla[["tabla", "columnas", "dueño", "custodio"]]'], pandasActive: t ? 0 : -1,
    };
  }
  const ids = f.propagation.steps;
  const sqlLines = ids.map((id) => CAUSE_SQL[id]);
  const py: Record<string, number> = { join: 0, table: 1, crm: 2, kpi: 3 };
  return {
    sql: sqlLines, sqlActive: f.current ? ids.indexOf(f.current.id) : -1,
    pandas: ['enr = ventas.merge(clientes, on="customer_id", how="inner")', 'len(enr) == len(ventas)   # ¿se multiplicaron las filas?', 'clientes["customer_id"].duplicated().sum()', 'enr.groupby("city")["amount"].sum()'],
    pandasActive: f.current && f.current.id in py ? py[f.current.id] : -1,
  };
}

const REM_SQL: Record<string, string> = {
  'evidence-correction': 'UPDATE ventas v SET amount = f.amount_billed FROM facturacion f WHERE f.order_id = v.order_id AND v.record_id = :rid;',
  normalize: 'UPDATE ventas SET city = :canonica WHERE record_id = :rid;',
  impute: 'UPDATE ventas SET amount = (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY amount) FROM ventas_validas) WHERE record_id = :rid;',
  deduplicate: 'DELETE FROM ventas WHERE record_id = :rid;   -- duplicado excedente',
  exclude: 'DELETE FROM ventas WHERE record_id = :rid;',
  quarantine: 'WITH movida AS (DELETE FROM ventas WHERE record_id = :rid RETURNING *) INSERT INTO cuarentena SELECT * FROM movida;',
  'request-source': 'INSERT INTO solicitudes (registro, regla, responsable) VALUES (:rid, :regla, :dueno);',
  'source-fix': 'UPDATE ventas SET amount = :valor_de_la_fuente WHERE record_id = :rid;',
  exception: 'INSERT INTO excepciones (registro, regla, aprobo) VALUES (:rid, :regla, :aprobador);',
};

export function remediationCodeOf(f: RemediationFacts): ProgramCode {
  const strategy = f.entry?.strategy ?? null;
  const active = strategy ? REMEDIATION_STRATEGIES.indexOf(strategy) : -1;
  return { pandas: REMEDIATION_STRATEGIES.map((x) => REM_CODE[x]), sql: REMEDIATION_STRATEGIES.map((x) => REM_SQL[x]), pandasActive: active, sqlActive: active };
}

export function governanceCodeOf(f: GovernanceFacts, position: number): ProgramCode {
  const [rid, rule] = f.incident.split('|');
  return {
    sql: [`SELECT * FROM bitacora WHERE registro = '${rid}' AND regla = '${rule}' ORDER BY n;`], sqlActive: position > 0 ? 0 : -1,
    pandas: [`b = bitacora[(bitacora["registro"] == "${rid}") & (bitacora["regla"] == "${rule}")]`, 'b.sort_values("n")'], pandasActive: position > 0 ? 0 : -1,
  };
}
