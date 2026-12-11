/**
 * B4 · Ciclo de vida (§5.6, A.3, A.13): M14 completo, incidentes 7 y 8 con el detector de I9 y pruebas unitarias.
 * Sin B1: la `Decision` de M14 se construye a mano con las cifras de `facts` de la matriz.
 */
import { describe, expect, it } from 'vitest';
import { ASSET_LIST, ASSETS, CONTACT_COLUMNS, MATRIX, TABLES, type DeletionUnit, type Decision, type Outcome } from '../src/simulations/data-governance/domain';
import {
  applyDeletion,
  detectContradictions,
  initialLifecycle,
  isQuarantined,
  liftHold,
  overdueRetention,
  referenceDeletionPlan,
  runLifecycle,
  subjectExit,
  unitKey,
  unitKeys,
  type LifecycleState,
} from '../src/simulations/data-governance/domain/lifecycle';
import { isDeepFrozen } from '../src/simulations/data-governance/domain/util/freeze';

const m14 = MATRIX.find((c) => c.id === 'M14')!;
const at20 = m14.expect[0] as Extract<(typeof m14.expect)[number], { kind: 'decision' }>;
const at30 = m14.expect[1] as Extract<(typeof m14.expect)[number], { kind: 'lifecycle' }>;
const EXECUTED_20 = at20.facts!.executedUnits!;
const DEFERRED_20 = at20.facts!.deferredUnits!;

const KIND_ORDER = ['contacto', 'resto', 'fila'];

/** Unidades de M14 desde las claves de la matriz, con el orden del catálogo de activos. */
function m14Units(): DeletionUnit[] {
  const parse = (k: string, status: DeletionUnit['status']): DeletionUnit & { kind: string } => {
    const [asset, dataSubject, kind] = k.split(':');
    const spec = ASSET_LIST.find((a) => a.id === asset)!.columns.map((c) => c.id);
    const columns = kind === 'fila' ? ('row' as const) : kind === 'contacto' ? spec.filter((c) => CONTACT_COLUMNS.includes(c)) : spec.filter((c) => !CONTACT_COLUMNS.includes(c));
    return { asset, dataSubject, columns, status, kind, ...(status === 'deferred' ? { holdId: 'H-01' } : {}) };
  };
  const all = [...EXECUTED_20.map((k) => parse(k, 'executed')), ...DEFERRED_20.map((k) => parse(k, 'deferred'))];
  const order = ASSET_LIST.map((a) => a.id);
  all.sort((a, b) => order.indexOf(a.asset) - order.indexOf(b.asset) || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind));
  return all.map(({ kind: _kind, ...u }) => u);
}

const decision = (requestId: string, outcome: Outcome, units?: readonly DeletionUnit[]): Decision => ({
  requestId,
  t: 20,
  policyVersion: 'v1',
  policyHash: 'h',
  outcome,
  phase: 'decide',
  reasons: [],
  considered: [],
  obligations: [],
  contextDigest: 'd',
  ...(units ? { units } : {}),
});

const fresh = (): LifecycleState => initialLifecycle(TABLES, ASSET_LIST);
const rowsOf = (s: LifecycleState, asset: string) => s.tables.find((t) => t.asset === asset)!.rows;

describe('helpers locales', () => {
  it('unitKey usa la notación asset:titular:contacto|resto|fila', () => {
    expect(unitKey({ asset: 'silver.ventas', dataSubject: 'C05', columns: 'row' })).toBe('silver.ventas:C05:fila');
    expect(unitKey({ asset: 'silver.clientes', dataSubject: 'C05', columns: ['nombre', 'documento', 'correo'] })).toBe('silver.clientes:C05:contacto');
    expect(unitKey({ asset: 'silver.clientes', dataSubject: 'C05', columns: ['cliente', 'ciudad'] })).toBe('silver.clientes:C05:resto');
  });
});

describe('initialLifecycle', () => {
  it('un registro `activo` por titular de cada activo con dataSubjectColumn, sin Gold', () => {
    const s = fresh();
    expect(s.records).toHaveLength(8 * 6);
    expect(s.records.every((r) => r.state === 'activo' && !r.quarantined)).toBe(true);
    expect(s.records.some((r) => r.asset.startsWith('gold.'))).toBe(false);
    expect(s.records.slice(0, 8).map((r) => `${r.asset}:${r.dataSubject}`)).toEqual(['C01', 'C02', 'C03', 'C04', 'C05', 'C06', 'C07', 'C08'].map((c) => `crm.clientes:${c}`));
    expect(s.quarantined).toEqual([]);
    expect(s.holds.map((h) => h.id)).toEqual(['H-01']);
    expect(s.retention.map((r) => r.id)).toEqual(['RET-CLIENTES']);
    expect(isDeepFrozen(s)).toBe(true);
    expect(detectContradictions(s)).toEqual([]);
  });

  it('no muta las tablas de entrada', () => {
    const before = JSON.stringify(TABLES);
    const s = applyDeletion(fresh(), decision('M14', 'PERMIT+O', m14Units()), 20).state;
    runLifecycle(liftHold(s, 'H-01', 30).state, 30);
    expect(JSON.stringify(TABLES)).toBe(before);
  });
});

describe('M14 · supresión frenada por una conservación justificada', () => {
  it('el plan de referencia (A.13) coincide con las unidades de la matriz', () => {
    expect(referenceDeletionPlan(fresh(), 'C05', ['crm.*', 'ventas.*', 'bronze.*', 'silver.*'], 20)).toEqual(m14Units());
  });

  it('t = 20: 3 unidades `contacto` ejecutadas, 6 diferidas y C05 en cuarentena', () => {
    const r = applyDeletion(fresh(), decision('M14', 'PERMIT+O', m14Units()), 20);
    expect(r.rejected).toBeUndefined();
    expect(r.events).toHaveLength(9);
    expect(r.events.filter((e) => e.action === 'executed').map((e) => e.unit)).toEqual(EXECUTED_20);
    expect(r.events.filter((e) => e.action === 'deferred').map((e) => e.unit)).toEqual(DEFERRED_20);
    expect(r.events.every((e) => e.cause === 'delete-request' && e.requestId === 'M14' && e.t === 20)).toBe(true);
    expect(r.events.filter((e) => e.action === 'deferred').every((e) => e.holdId === 'H-01')).toBe(true);
    expect(unitKeys(r.state, 'ejecutada')).toEqual(EXECUTED_20);
    expect(unitKeys(r.state, 'diferida')).toEqual(DEFERRED_20);
    expect(r.state.quarantined).toEqual(at20.facts!.quarantined);
    expect(isQuarantined(r.state, 'C05')).toBe(true);
    expect(isQuarantined(r.state, 'C01')).toBe(false);
    expect(detectContradictions(r.state)).toEqual([]);
    expect(isDeepFrozen(r)).toBe(true);
  });

  it('t = 20: los datos de contacto de C05 quedan en null en todas las copias y lo demás se conserva', () => {
    const { state } = applyDeletion(fresh(), decision('M14', 'PERMIT+O', m14Units()), 20);
    for (const a of [ASSETS.crmClientes, ASSETS.bronzeClientes, ASSETS.silverClientes]) {
      const row = rowsOf(state, a).find((r) => r.cliente === 'C05')!;
      expect([row.nombre, row.documento, row.correo]).toEqual([null, null, null]);
      expect(row.ciudad).toBe('Medellín');
      expect(rowsOf(state, a)).toHaveLength(8);
      expect(rowsOf(state, a).find((r) => r.cliente === 'C04')!.correo).toBe('c04@correo.test');
    }
    for (const a of [ASSETS.ventas, ASSETS.bronzeVentas, ASSETS.silverVentas]) expect(rowsOf(state, a)).toHaveLength(12);
  });

  it('t = 20: los registros de C05 pasan a `conservado` con H-01 y cuarentena; los demás titulares no cambian', () => {
    const { state } = applyDeletion(fresh(), decision('M14', 'PERMIT+O', m14Units()), 20);
    const c05 = state.records.filter((r) => r.dataSubject === 'C05');
    expect(c05).toHaveLength(6);
    expect(c05.every((r) => r.state === 'conservado' && r.holdId === 'H-01' && r.quarantined && r.since === 20)).toBe(true);
    expect(state.records.filter((r) => r.dataSubject !== 'C05').every((r) => r.state === 'activo' && !r.quarantined)).toBe(true);
  });

  it('con la conservación en vigor, el ciclo de vida no ejecuta nada', () => {
    const s = applyDeletion(fresh(), decision('M14', 'PERMIT+O', m14Units()), 20).state;
    const r = runLifecycle(s, 25);
    expect(r.events).toEqual([]);
    expect(unitKeys(r.state, 'diferida')).toEqual(DEFERRED_20);
    expect(r.state.quarantined).toEqual(['C05']);
  });

  it('t = 30: lift-hold no ejecuta; lifecycle-run ejecuta las 6 unidades y vacía la cuarentena', () => {
    const s20 = applyDeletion(fresh(), decision('M14', 'PERMIT+O', m14Units()), 20).state;
    const lifted = liftHold(s20, 'H-01', 30);
    expect(lifted.rejected).toBeUndefined();
    expect(lifted.events).toEqual([{ t: 30, action: 'hold-lifted', cause: 'hold-lifted', holdId: 'H-01' }]);
    expect(lifted.state.holds[0].liftedAt).toBe(30);
    expect(unitKeys(lifted.state, 'diferida')).toEqual(DEFERRED_20);
    expect(lifted.state.quarantined).toEqual(['C05']);

    const run = runLifecycle(lifted.state, 30);
    expect(run.events.filter((e) => e.action === 'executed').map((e) => e.unit)).toEqual(at30.facts.executedUnits);
    expect(run.events).toHaveLength(6);
    expect(run.events.every((e) => e.cause === 'hold-lifted' && e.t === 30)).toBe(true);
    expect(unitKeys(run.state, 'diferida')).toEqual(at30.facts.deferredUnits);
    expect(run.state.quarantined).toEqual(at30.facts.quarantined);
    expect(detectContradictions(run.state)).toEqual([]);
    expect(isDeepFrozen(run)).toBe(true);

    for (const a of [ASSETS.crmClientes, ASSETS.bronzeClientes, ASSETS.silverClientes]) expect(rowsOf(run.state, a).some((r) => r.cliente === 'C05')).toBe(false);
    for (const a of [ASSETS.ventas, ASSETS.bronzeVentas, ASSETS.silverVentas]) {
      expect(rowsOf(run.state, a)).toHaveLength(11);
      expect(rowsOf(run.state, a).some((r) => r.cliente === 'C05')).toBe(false);
    }
    const c05 = run.state.records.filter((r) => r.dataSubject === 'C05');
    expect(c05.every((r) => r.state === 'suprimido' && !r.quarantined && r.holdId === undefined && r.since === 30)).toBe(true);
  });

  it('un segundo lifecycle-run no repite nada', () => {
    const s20 = applyDeletion(fresh(), decision('M14', 'PERMIT+O', m14Units()), 20).state;
    const done = runLifecycle(liftHold(s20, 'H-01', 30).state, 30).state;
    const again = runLifecycle(done, 31);
    expect(again.events).toEqual([]);
    expect(again.state).toEqual(done);
  });

  it('una decisión DENY o sin unidades no cambia el estado', () => {
    const s = fresh();
    expect(applyDeletion(s, decision('X', 'DENY', m14Units()), 20)).toEqual({ state: s, events: [] });
    expect(applyDeletion(s, decision('X', 'PERMIT'), 20)).toEqual({ state: s, events: [] });
  });

  it('una unidad ya ejecutada no se repite', () => {
    const s = applyDeletion(fresh(), decision('M14', 'PERMIT+O', m14Units()), 20).state;
    const again = applyDeletion(s, decision('M14b', 'PERMIT+O', m14Units().filter((u) => u.status === 'executed')), 21);
    expect(again.events).toEqual([]);
  });
});

describe('liftHold y subjectExit: rechazos con motivo', () => {
  it('conservación desconocida, repetida o levantada antes de empezar', () => {
    const s = fresh();
    expect(liftHold(s, 'H-99', 30).rejected).toContain('H-99');
    expect(liftHold(s, 'H-01', 10).rejected).toContain('t=18');
    const lifted = liftHold(s, 'H-01', 30).state;
    expect(liftHold(lifted, 'H-01', 31).rejected).toContain('ya se levantó');
    expect(liftHold(s, 'H-99', 30).state).toBe(s);
  });

  it('titular desconocido o baja repetida', () => {
    const s = fresh();
    expect(subjectExit(s, 'C99', 1).rejected).toContain('C99');
    const once = subjectExit(s, 'C08', 1).state;
    expect(subjectExit(once, 'C08', 2).rejected).toContain('ya está registrada');
    expect(once.exits).toEqual([{ dataSubject: 'C08', t: 1 }]);
  });

  it('la baja pasa los registros del titular a `baja` con un evento por activo', () => {
    const r = subjectExit(fresh(), 'C08', 3);
    expect(r.events).toHaveLength(6);
    expect(r.events.every((e) => e.action === 'subject-exit' && e.t === 3)).toBe(true);
    expect(r.state.records.filter((x) => x.dataSubject === 'C08').every((x) => x.state === 'baja' && x.since === 3)).toBe(true);
  });
});

describe('Incidente 7 · retención excedida (baja de C08 en t = −1 820, vence en 5)', () => {
  const exited = (): LifecycleState => subjectExit(fresh(), 'C08', -1820).state;
  const CLIENTES: readonly string[] = [ASSETS.crmClientes, ASSETS.bronzeClientes, ASSETS.silverClientes];

  it('antes del vencimiento no hay nada fuera de retención', () => {
    expect(overdueRetention(exited(), 4)).toEqual([]);
  });

  it('con el ciclo omitido, en t = 5 quedan 3 registros fuera de retención', () => {
    const skipped = runLifecycle(exited(), 5, { skip: true });
    expect(skipped.events).toEqual([]);
    expect(skipped.state).toEqual(exited());
    const over = overdueRetention(skipped.state, 5);
    expect(over.map((o) => o.asset)).toEqual(CLIENTES);
    expect(over.every((o) => o.dataSubject === 'C08' && o.dueAt === 5 && o.overdueBy === 0 && o.ruleId === 'RET-CLIENTES' && o.exitAt === -1820)).toBe(true);
    expect(overdueRetention(skipped.state, 9).every((o) => o.overdueBy === 4)).toBe(true);
    expect(detectContradictions(skipped.state)).toEqual([]);
  });

  it('antes del vencimiento, un ciclo real solo avanza `baja → retenido`', () => {
    const r = runLifecycle(exited(), 4);
    expect(r.events).toEqual([]);
    expect(r.state.records.filter((x) => x.dataSubject === 'C08' && CLIENTES.includes(x.asset)).every((x) => x.state === 'retenido')).toBe(true);
    expect(r.state.records.filter((x) => x.dataSubject === 'C08' && !CLIENTES.includes(x.asset)).every((x) => x.state === 'baja')).toBe(true);
  });

  it('recuperación: ejecutar el ciclo programa y suprime; las ventas de C08 no tienen regla y se conservan', () => {
    const r = runLifecycle(exited(), 5);
    expect(r.events.filter((e) => e.action === 'scheduled')).toHaveLength(6);
    expect(r.events.filter((e) => e.action === 'executed').map((e) => e.unit)).toEqual(CLIENTES.flatMap((a) => [`${a}:C08:contacto`, `${a}:C08:resto`]));
    expect(r.events.every((e) => e.cause === 'retention')).toBe(true);
    expect(overdueRetention(r.state, 5)).toEqual([]);
    for (const a of CLIENTES) expect(rowsOf(r.state, a).some((x) => x.cliente === 'C08')).toBe(false);
    expect(rowsOf(r.state, ASSETS.ventas).some((x) => x.cliente === 'C08')).toBe(true);
    expect(r.state.records.filter((x) => x.dataSubject === 'C08' && CLIENTES.includes(x.asset)).every((x) => x.state === 'suprimido')).toBe(true);
    expect(r.state.quarantined).toEqual([]);
    expect(detectContradictions(r.state)).toEqual([]);
  });

  it('una conservación sobre el titular frena la retención vencida y lo deja en cuarentena (A.13)', () => {
    // C05 se da de baja hace 1 820 ticks; H-01 (desde 18) cubre sus ventas: el `resto` de clientes se difiere, el contacto no.
    const s = subjectExit(fresh(), 'C05', -1820).state;
    const r = runLifecycle(s, 20);
    expect(r.events.filter((e) => e.action === 'executed').map((e) => e.unit)).toEqual(CLIENTES.map((a) => `${a}:C05:contacto`));
    expect(r.events.filter((e) => e.action === 'deferred').map((e) => e.unit)).toEqual(CLIENTES.map((a) => `${a}:C05:resto`));
    expect(r.state.quarantined).toEqual(['C05']);
    expect(overdueRetention(r.state, 20)).toEqual([]);
    const after = runLifecycle(liftHold(r.state, 'H-01', 30).state, 30);
    expect(after.events.filter((e) => e.action === 'executed')).toHaveLength(3);
    expect(after.state.quarantined).toEqual([]);
    expect(detectContradictions(after.state)).toEqual([]);
  });
});

describe('Incidente 8 · eliminación indebida (se suprimen las ventas de C05 ignorando H-01)', () => {
  const VENTAS = [ASSETS.ventas, ASSETS.bronzeVentas, ASSETS.silverVentas];

  it('con ignoreHolds el detector informa `suprimido ∧ conservado` en las ventas y el resto de C05', () => {
    const r = applyDeletion(fresh(), decision('M14-incidente', 'PERMIT+O', m14Units()), 20, { ignoreHolds: true });
    expect(r.events.every((e) => e.action === 'executed')).toBe(true);
    expect(r.events.filter((e) => e.ignoredHold).map((e) => e.unit)).toEqual(DEFERRED_20);
    const found = detectContradictions(r.state);
    expect(found.every((c) => c.kind === 'suppressed-and-held')).toBe(true);
    expect(found.map((c) => c.unit)).toEqual(DEFERRED_20);
    for (const a of VENTAS) expect(found.some((c) => c.unit === `${a}:C05:fila`)).toBe(true);
    expect(found.every((c) => c.kind === 'suppressed-and-held' && c.holdId === 'H-01' && c.executedAt === 20)).toBe(true);
    expect(r.state.quarantined).toEqual([]);
    for (const a of VENTAS) expect(rowsOf(r.state, a).some((x) => x.cliente === 'C05')).toBe(false);
  });

  it('la contradicción persiste aunque la conservación se levante después (se juzga en el tick de ejecución)', () => {
    const bad = applyDeletion(fresh(), decision('M14-incidente', 'PERMIT+O', m14Units()), 20, { ignoreHolds: true }).state;
    expect(detectContradictions(liftHold(bad, 'H-01', 30).state)).toHaveLength(6);
  });

  it('sin el incidente, la misma decisión no produce contradicciones', () => {
    expect(detectContradictions(applyDeletion(fresh(), decision('M14', 'PERMIT+O', m14Units()), 20).state)).toEqual([]);
  });

  it('ejecutar antes de que empiece la conservación es legítimo', () => {
    const early = applyDeletion(fresh(), decision('M14-t10', 'PERMIT+O', referenceDeletionPlan(fresh(), 'C05', ['ventas.*'], 10)), 10).state;
    expect(unitKeys(early, 'ejecutada')).toEqual(['ventas.transacciones:C05:fila']);
    expect(detectContradictions(early)).toEqual([]);
  });
});

describe('I9 · supresiones no ejecutadas sin estado `diferida`', () => {
  it('una unidad programada o una diferida sin razón se informan', () => {
    const s = fresh();
    const planned: LifecycleState = { ...s, units: [{ key: 'silver.ventas:C05:fila', asset: 'silver.ventas', dataSubject: 'C05', kind: 'fila', columns: 'row', status: 'programada', origin: 'retencion', since: 1 }] };
    expect(detectContradictions(planned)).toEqual([{ kind: 'unexecuted-not-deferred', unit: 'silver.ventas:C05:fila', status: 'programada' }]);
    const noReason: LifecycleState = { ...s, units: [{ ...planned.units[0], status: 'diferida' }] };
    expect(detectContradictions(noReason)).toEqual([{ kind: 'deferred-without-reason', unit: 'silver.ventas:C05:fila' }]);
    const badReason: LifecycleState = { ...s, units: [{ ...planned.units[0], status: 'diferida', holdId: 'H-99' }] };
    expect(detectContradictions(badReason)).toEqual([{ kind: 'deferred-without-reason', unit: 'silver.ventas:C05:fila' }]);
  });
});
