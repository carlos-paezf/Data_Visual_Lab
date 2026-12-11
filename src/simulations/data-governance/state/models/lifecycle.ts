/**
 * Modelo puro de la vista `lifecycle` (agente D2, Incremento D): sin React, derivado de la ejecución congelada (I16).
 *
 * Muestra las unidades de supresión (`contacto`, `resto` y `fila`, A.13), lo diferido por una conservación justificada, la cuarentena
 * del titular (A.3), la retención y el detector de I9. Todo sale de `run.lifecycle`, `run.state.lifecycle`, `run.contradictions` y
 * `run.findings`: el modelo no ejecuta el ciclo de vida.
 *
 * Los incidentes 7 y 8 se leen de dos guiones propios del capítulo 10 (`INC7_SCRIPT`, `INC8_SCRIPT`): cada incidente deja su detector
 * activo al final de su ejecución, cosa que no ocurriría en la ejecución sana de M14 (donde el ciclo se completa en t = 30). Cada
 * guion se ejecuta una sola vez (`runScript` memoiza por referencia).
 */
import type { RunResult } from '../../domain';
import type { Contradiction, OverdueEntry } from '../../domain/lifecycle';
import { defineScript, runScript } from '../script';

/** Incidente 7 (retención excedida): C08 se da de baja en t = −1820 (el plazo vence en t = 5) y el ciclo de vida no se ejecuta en t = 6. */
export const INC7_SCRIPT = defineScript({
  cases: [],
  incidents: ['retention-exceeded'],
  extraEvents: [{ kind: 'subject-exit', t: -1820, seq: 0, dataSubject: 'C08' }, { kind: 'lifecycle-run', t: 6, seq: 0 }],
});

/** Incidente 8 (eliminación indebida): M14 con la supresión ignorando H-01. */
export const INC8_SCRIPT = defineScript({ cases: ['M14'], incidents: ['improper-deletion'] });

export type LifecycleSource = 'principal' | 'incidente-7' | 'incidente-8';

/** Ejecución que lee la vista para una variante: la del capítulo o la de un incidente. */
export function lifecycleSourceOf(variantId: string): LifecycleSource {
  return variantId === 'inc7' ? 'incidente-7' : variantId === 'inc8' ? 'incidente-8' : 'principal';
}

export function lifecycleRunOf(source: LifecycleSource, main: RunResult): RunResult {
  return source === 'incidente-7' ? runScript(INC7_SCRIPT) : source === 'incidente-8' ? runScript(INC8_SCRIPT) : main;
}

export type UnitState = 'ejecutada' | 'diferida' | 'programada' | 'sin-unidad';
export const UNIT_LABEL: Readonly<Record<UnitState, string>> = { ejecutada: 'Ejecutada', diferida: 'Diferida', programada: 'Programada', 'sin-unidad': 'Sin unidad' };
export const UNIT_GLYPH: Readonly<Record<UnitState, string>> = { ejecutada: '✓', diferida: '⏸', programada: '◔', 'sin-unidad': '–' };

export interface UnitView {
  readonly key: string;
  readonly asset: string;
  readonly dataSubject: string;
  readonly kind: 'contacto' | 'resto' | 'fila';
  readonly status: UnitState;
  readonly holdId?: string;
  /** Estado de la unidad en cada tick de `ticks`. */
  readonly at: Readonly<Record<number, UnitState>>;
}

export interface TimelineEntry {
  readonly t: number;
  readonly action: string;
  readonly cause: string;
  readonly unit?: string;
  readonly dataSubject?: string;
  readonly holdId?: string;
  readonly ignoredHold: boolean;
  /** Registros que agrupa (una baja afecta a varios activos). */
  readonly count: number;
}

export interface HoldView {
  readonly id: string;
  readonly assets: readonly string[];
  readonly dataSubjects: readonly string[];
  readonly from: number;
  readonly liftedAt?: number;
  readonly reason: string;
}

export interface QuarantinePoint {
  readonly t: number;
  readonly source: string;
  readonly subjects: readonly string[];
}

export interface ExitView {
  readonly dataSubject: string;
  readonly t: number;
  readonly dueAt: number;
  readonly ruleId: string;
}

export interface LateExecution {
  readonly unit: string;
  readonly dueAt: number;
  readonly executedAt: number;
}

export interface LifecycleModel {
  readonly source: LifecycleSource;
  readonly units: readonly UnitView[];
  readonly ticks: readonly number[];
  readonly timeline: readonly TimelineEntry[];
  readonly holds: readonly HoldView[];
  readonly quarantine: readonly QuarantinePoint[];
  readonly retention: { readonly ruleId: string; readonly ticksAfterExit: number; readonly assets: readonly string[]; readonly exits: readonly ExitView[]; readonly late: readonly LateExecution[] };
  readonly overdue: readonly OverdueEntry[];
  readonly contradictions: readonly Contradiction[];
  readonly outOfRetention: number | null;
  readonly counts: { readonly executed: number; readonly deferred: number; readonly scheduled: number };
  readonly incidents: readonly { readonly t: number; readonly incident: string; readonly active: boolean }[];
  /** Solicitudes de supresión de la ejecución (la tarjeta de decisión de cada una la dibuja el motor). */
  readonly deletions: readonly string[];
}

const STATE_OF: Readonly<Record<string, UnitState>> = { executed: 'ejecutada', deferred: 'diferida', scheduled: 'programada' };

const cache = new WeakMap<RunResult, LifecycleModel>();

export function lifecycleModel(run: RunResult, source: LifecycleSource = 'principal'): LifecycleModel {
  const hit = cache.get(run);
  if (hit) return hit;
  const m = build(run, source);
  cache.set(run, m);
  return m;
}

function build(run: RunResult, source: LifecycleSource): LifecycleModel {
  const lc = run.state.lifecycle;
  const events = run.lifecycle.events;
  const unitEvents = events.filter((e) => e.unit !== undefined && STATE_OF[e.action] !== undefined);
  const ticks = [...new Set(unitEvents.map((e) => e.t))].sort((a, b) => a - b);
  const stateAt = (key: string, t: number): UnitState => {
    let s: UnitState = 'sin-unidad';
    for (const e of unitEvents) if (e.unit === key && e.t <= t) s = STATE_OF[e.action];
    return s;
  };
  const units: UnitView[] = run.lifecycle.units.map((u) => {
    // La conservación que difirió la unidad se recuerda aunque después se ejecute: es la razón de la espera.
    const holdId = [...unitEvents].reverse().find((e) => e.unit === u.key && e.holdId !== undefined)?.holdId ?? u.holdId;
    return {
      key: u.key, asset: u.asset, dataSubject: u.dataSubject, kind: u.kind,
      status: u.status === 'ejecutada' ? 'ejecutada' : u.status === 'diferida' ? 'diferida' : 'programada',
      ...(holdId !== undefined ? { holdId } : {}),
      at: Object.fromEntries(ticks.map((t) => [t, stateAt(u.key, t)])),
    };
  });

  // La línea de tiempo agrupa las bajas (un evento por activo) en una sola entrada.
  const timeline: TimelineEntry[] = [];
  for (const e of events) {
    const prev = timeline[timeline.length - 1];
    if (e.action === 'subject-exit' && prev && prev.action === 'subject-exit' && prev.t === e.t && prev.dataSubject === e.dataSubject) { timeline[timeline.length - 1] = { ...prev, count: prev.count + 1 }; continue; }
    timeline.push({ t: e.t, action: e.action, cause: e.cause, ...(e.unit !== undefined ? { unit: e.unit } : {}), ...(e.dataSubject !== undefined ? { dataSubject: e.dataSubject } : {}), ...(e.holdId !== undefined ? { holdId: e.holdId } : {}), ignoredHold: e.ignoredHold === true, count: 1 });
  }

  const quarantine: QuarantinePoint[] = [];
  for (const id of run.order) {
    const req = run.evidence[id].request;
    if (req.operation === 'delete') quarantine.push({ t: req.t, source: `solicitud ${id}`, subjects: run.evidence[id].quarantinedAfter });
  }
  for (const r of run.lifecycle.runs) quarantine.push({ t: r.at, source: 'ciclo de vida', subjects: r.quarantined });
  quarantine.sort((a, b) => a.t - b.t);

  const rule = lc.retention[0];
  const exits: ExitView[] = lc.exits.map((x) => ({ dataSubject: x.dataSubject, t: x.t, dueAt: x.t + (rule?.ticksAfterExit ?? 0), ruleId: rule?.id ?? '' }));
  const late: LateExecution[] = events
    .filter((e) => e.action === 'executed' && e.cause === 'retention' && e.unit !== undefined && e.dataSubject !== undefined)
    .map((e) => ({ unit: e.unit as string, dueAt: (exits.find((x) => x.dataSubject === e.dataSubject)?.dueAt ?? e.t), executedAt: e.t }));

  return {
    source, units, ticks, timeline,
    holds: lc.holds.map((h) => ({ id: h.id, assets: h.assets, dataSubjects: h.dataSubjects, from: h.from, ...(h.liftedAt !== undefined ? { liftedAt: h.liftedAt } : {}), reason: h.reason })),
    quarantine,
    retention: { ruleId: rule?.id ?? '', ticksAfterExit: rule?.ticksAfterExit ?? 0, assets: rule?.assets ?? [], exits, late },
    overdue: run.findings.overdue,
    contradictions: run.contradictions,
    outOfRetention: run.metrics.find((x) => x.id === 'out-of-retention')?.value ?? null,
    counts: { executed: units.filter((u) => u.status === 'ejecutada').length, deferred: units.filter((u) => u.status === 'diferida').length, scheduled: units.filter((u) => u.status === 'programada').length },
    incidents: run.incidentLog,
    deletions: run.order.filter((id) => run.evidence[id].request.operation === 'delete'),
  };
}
