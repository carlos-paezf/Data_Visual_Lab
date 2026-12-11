/**
 * Soporte de las pruebas de B2 (PEP y consultas). Construye decisiones A MANO con las obligaciones que dicta la política
 * (se leen de `data/policies.ts`, no se inventan) y ofrece una batería de comprobaciones que los mutantes deben romper.
 */
import { enforce, type EnforceDeps, type EnforceHooks, type EnforceOutcome } from '../src/simulations/data-governance/domain/enforce';
import { ASSET_LIST, ASSETS, CONSUMERS, LEAK_PATTERNS, MATRIX, POLICY_V1, SUBJECT_LIST, TABLES } from '../src/simulations/data-governance/domain';
import { CLIENTES_ROWS, PSEUDONYM_KEY } from '../src/simulations/data-governance/domain/data/scenario';
import { fingerprintOf } from '../src/simulations/data-governance/domain/util/hash';
import type { AnsweredPopulation, Decision, DecisionContext, Obligation, PolicySet, QueryRequest, QueryShape, Reason, Request, Row, Table } from '../src/simulations/data-governance/domain';
import type { Outcome } from '../src/simulations/data-governance/domain';

/** Doble de `clearColumnsFor` con los valores de M22 y M22b. */
export const DEPS: EnforceDeps = {
  clearColumnsFor: (subject, asset) => (subject === 'U-SCI' && asset === ASSETS.silverClientes ? ['ciudad', 'rango_edad', 'segmento'] : []),
};

export function reqOf(id: string): Request {
  for (const c of MATRIX) for (const e of c.events) if (e.kind === 'request' && e.request.id === id) return e.request;
  throw new Error(`solicitud ${id} no está en la matriz`);
}

/** Solicitud de consulta de la matriz con la forma sustituida o ajustada (`patch`). */
export function withShape(id: string, patch: Partial<QueryShape>, replace = false): QueryRequest {
  const base = reqOf(id);
  if (!('shape' in base)) throw new Error(`${id} no es una consulta`);
  return { ...base, shape: replace ? (patch as QueryShape) : { ...base.shape, ...patch } };
}

export function obligationsOf(ruleId: string, policy: PolicySet = POLICY_V1): readonly Obligation[] {
  const r = policy.rules.find((x) => x.id === ruleId);
  if (!r || r.effect !== 'permit') throw new Error(`regla de permiso ${ruleId} no existe`);
  return r.obligations;
}

export function ctxOf(o: { policy?: PolicySet; history?: readonly AnsweredPopulation[]; quarantined?: readonly string[] } = {}): DecisionContext {
  return { policy: o.policy ?? POLICY_V1, subjects: SUBJECT_LIST, assets: ASSET_LIST, grants: [], exceptions: [], holds: [], disabledRules: [], decisions: {}, history: o.history ?? [], quarantined: o.quarantined ?? [] };
}

export interface RunOptions {
  readonly policy?: PolicySet;
  readonly history?: readonly AnsweredPopulation[];
  readonly quarantined?: readonly string[];
  readonly tables?: readonly Table[];
  readonly hooks?: EnforceHooks;
  readonly outcome?: Outcome;
  readonly reasons?: readonly Reason[];
  readonly req?: Request;
}

export function decisionFor(req: Request, obligations: readonly Obligation[], o: { policy?: PolicySet; outcome?: Outcome; reasons?: readonly Reason[] } = {}): Decision {
  const policy = o.policy ?? POLICY_V1;
  return {
    requestId: req.id,
    t: req.t,
    policyVersion: policy.version,
    policyHash: `hash-${policy.version}`,
    outcome: o.outcome ?? (obligations.length > 0 ? 'PERMIT+O' : 'PERMIT'),
    phase: 'decide',
    reasons: o.reasons ?? [{ code: 'rule-permit' }],
    considered: [],
    obligations,
    contextDigest: 'ctx',
  };
}

/** Ejecuta `enforce` sobre la solicitud de la matriz `id` con las `obligations` dadas. */
export function run(id: string, obligations: readonly Obligation[], o: RunOptions = {}): EnforceOutcome {
  const req = o.req ?? reqOf(id);
  const ctx = ctxOf({ policy: o.policy, history: o.history, quarantined: o.quarantined });
  return enforce(decisionFor(req, obligations, { policy: o.policy, outcome: o.outcome, reasons: o.reasons }), req, o.tables ?? TABLES, ctx, DEPS, o.hooks);
}

/** Patrones de fuga (A.7) hallados en resultado, traza y razones. */
export function leaksIn(o: EnforceOutcome): string[] {
  const text = [JSON.stringify(o.result), o.trace.join('\n'), JSON.stringify(o.decision.reasons)].join('\n');
  return LEAK_PATTERNS.filter((p) => p.test(text)).map(String);
}

/** Cadenas de un resultado y su traza, para buscar valores originales concretos. */
export const surfaceText = (o: EnforceOutcome): string => [JSON.stringify(o.result), o.trace.join('\n'), JSON.stringify(o.decision)].join('\n');

export const tablesWith = (asset: string, rows: readonly Row[]): Table[] => TABLES.map((t) => (t.asset === asset ? { asset, rows } : t));

/** Datos con las MISMAS representaciones protegidas que el escenario, pero originales distintos y en orden inverso (I19). */
export function twinClientes(): Row[] {
  return CLIENTES_ROWS.map((r, i) => ({
    ...r,
    documento: `${8 - i}0000${String(r.documento).slice(-4)}`,
    correo: `${String.fromCharCode(105 - i)}@correo.test`,
  }));
}

export const keyedPseudonym = (purpose: string, value: string): string => fingerprintOf(`${PSEUDONYM_KEY}|${purpose}|${value}`);

/**
 * Batería de comprobaciones (cifras de la matriz, I3, I8, I19) que debe pasar sin mutantes y fallar con cada uno.
 * Devuelve la lista de violaciones: vacía = todo bien.
 */
export function violations(hooks?: EnforceHooks): string[] {
  const out: string[] = [];
  const check = (cond: boolean, msg: string): void => {
    if (!cond) out.push(msg);
  };

  const m01 = run('M01', obligationsOf('P-ANA-AGG'), { hooks });
  check(m01.result?.suppressedGroups === 1 && m01.result.rows.length === 2, 'M01: se suprime un grupo');
  check(leaksIn(m01).length === 0, 'M01: fuga');

  const m05 = run('M05', obligationsOf('P-AUD'), { hooks });
  const first = m05.result?.rows[0];
  check(first?.documento === '*****0001' && first?.correo === '***@correo.test', 'M05: máscaras de la primera fila');
  check(leaksIn(m05).length === 0, 'M05: fuga');

  const m24 = run('M24', obligationsOf('P-SCI'), { hooks });
  check(m24.result?.columnsDropped.length === 4, 'M24: columnas eliminadas');
  check(m24.result?.rows[0]?.cliente === keyedPseudonym('modelado-analitico', 'C01'), 'M24: cliente seudonimizado');
  check(leaksIn(m24).length === 0, 'M24: fuga');

  const m09 = run('M09', obligationsOf('P-ENG-TEMP'), { hooks });
  check(m09.result?.rows[0]?.nombre === '████', 'M09: máscara total');

  const m20 = run('M20', [...obligationsOf('P-ANA-AGG'), ...obligationsOf('P-EXPORT-AGG')], { hooks });
  check(m20.result?.watermark === `dg:${fingerprintOf(`M20hash-v1`)}`, 'M20: marca de agua');

  const m22 = run('M22', obligationsOf('P-CAT-REST'), { hooks });
  check(m22.result?.catalog?.every((c) => c.stats === null) === true, 'M22: estadísticas ocultas');
  check(leaksIn(m22).length === 0, 'M22: fuga');

  const mkt = run('consumer-campana', obligationsOf('P-MKT'), { hooks, req: consumerReq('consumer-campana') });
  check(mkt.result?.rows.length === 5, 'P-MKT: solo quien consintió');

  const noExport = run('M06', obligationsOf('P-AUD'), { hooks });
  check(noExport.decision.outcome === 'DENY' && noExport.result === null, 'M06: no-export frena la exportación');

  const gen = run('M26-sin-rol', [{ kind: 'generalize', column: 'ciudad', level: 1 }], { hooks });
  check(gen.result?.rows[0]?.ciudad === 'Región Andina', 'generalize: ciudad → región');

  // I19: mismas representaciones protegidas, originales distintos → misma salida.
  const withSort = withShape('M25', { projection: [{ asset: ASSETS.silverClientes, column: 'cliente' }, { asset: ASSETS.silverClientes, column: 'documento' }, { asset: ASSETS.silverClientes, column: 'correo' }], sort: [{ asset: ASSETS.silverClientes, column: 'correo' }] });
  const a = run('M25', obligationsOf('P-AUD'), { hooks, req: withSort });
  const b = run('M25', obligationsOf('P-AUD'), { hooks, req: withSort, tables: tablesWith(ASSETS.silverClientes, twinClientes()) });
  check(JSON.stringify(a.result) === JSON.stringify(b.result), 'I19: la salida depende de los originales');

  // I8: la traza de una denegación no contiene el literal del filtro.
  const m16 = run('M16', [], { hooks, outcome: 'DENY', reasons: [{ code: 'indirect-use', usage: 'filter', column: 'documento' }] });
  check(!m16.trace.join('\n').includes('900100006'), 'M16: el literal del filtro sale en la traza');
  check(leaksIn(m16).length === 0, 'M16: fuga');
  return out;
}

/** Solicitudes de los consumidores registrados (campaña, tablero, modelo). */
export function consumerReq(id: string): Request {
  for (const c of CONSUMERS) if (c.event.kind === 'request' && c.event.request.id === id) return c.event.request;
  throw new Error(`consumidor ${id} no existe`);
}
