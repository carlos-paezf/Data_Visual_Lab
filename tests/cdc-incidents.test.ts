import { describe, expect, it } from 'vitest';
import { INCIDENTS, getIncident, metricsAt, stateAt } from '../src/simulations/change-data-capture/domain';
import type { IncidentDef, Run } from '../src/simulations/change-data-capture/domain';
import { endState, finalRecon, go, opsOf, targetSummary } from './cdc-helpers';

const exec = (sc: { scriptId: string; config: IncidentDef['activation']['config'] }) => go(sc.scriptId, sc.config);
const bad = (r: ReturnType<typeof go>) => finalRecon(r.script, r.run).rows.filter((x) => x.status !== 'match').map((x) => `${x.key}:${x.status}`);
const maxLag = (run: Run) => {
  let m = 0;
  for (let k = 0; k <= run.operations.length; k++) m = Math.max(m, metricsAt(run, k).find((x) => x.id === 'lag.unappliedMs')?.value ?? 0);
  return m;
};

describe('catálogo declarativo', () => {
  it('contiene 20 incidentes numerados con todos los campos y escenarios ejecutables y serializables', () => {
    expect(INCIDENTS.map((i) => i.id)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(new Set(INCIDENTS.map((i) => i.key)).size).toBe(20);
    for (const i of INCIDENTS) {
      for (const f of [i.title, i.preconditions, i.impact, i.recovery]) expect(f.length).toBeGreaterThan(10);
      expect(i.evidence.operations.length).toBeGreaterThan(0);
      expect(i.evidence.metrics.length).toBeGreaterThan(0);
      expect(JSON.parse(JSON.stringify(i))).toEqual(i);
      expect(getIncident(i.id)).toBe(i);
      expect(exec(i.activation).run.status).not.toBe('rejected');
    }
    expect(getIncident(99)).toBeUndefined();
  });
});

describe('incidentes 1–20: efecto real y recuperación', () => {
  const I = (n: number) => INCIDENTS[n - 1];

  it('1 snapshot interrumpido: divergencia con resume-without-cut; restart converge', () => {
    const a = exec(I(1).activation);
    expect(opsOf(a.run, 'snapshot.interrupt').length).toBeGreaterThan(0);
    expect(bad(a)).toEqual(['T002:different', 'T008:missing']);
    expect(bad(exec(I(1).recoveryScenario!))).toEqual([]);
  });

  it('2 cambio concurrente: fuzzy-from-end pierde T001 y T009; el modo seguro converge', () => {
    const a = exec(I(2).activation);
    expect(bad(a)).toEqual(['T001:different', 'T009:missing']);
    expect(bad(exec(I(2).recoveryScenario!))).toEqual([]);
  });

  it('3 timestamp idéntico: T010 nunca se extrae con strict; inclusive converge', () => {
    expect(bad(exec(I(3).activation))).toEqual(['T010:missing']);
    expect(bad(exec(I(3).recoveryScenario!))).toEqual([]);
  });

  it('4 updated_at no actualizado: la modificación se pierde; cursor por secuencia converge', () => {
    const a = exec(I(4).activation);
    expect(bad(a)).toEqual(['T002:different']);
    expect(endState(a.run).target.rows.T002[0].importe).toBe(50000);
    expect(bad(exec(I(4).recoveryScenario!))).toEqual([]);
  });

  it('5 eliminación no capturada: 6 filas, 365000, T003 extra; soft-delete converge', () => {
    const a = exec(I(5).activation);
    expect(targetSummary(a.run)).toMatchObject({ rows: 6, sum: 365000 });
    expect(finalRecon(a.script, a.run).aggregates?.diffCOP).toBe(75000);
    expect(bad(exec(I(5).recoveryScenario!))).toEqual([]);
  });

  it('6 evento duplicado: append duplica el efecto; versioned-upsert lo descarta', () => {
    const a = exec(I(6).activation);
    expect(opsOf(a.run, 'queue.duplicate')).toHaveLength(1);
    expect(bad(a)).toEqual(['T001:duplicate', 'T002:duplicate', 'T008:duplicate']);
    const r = exec(I(6).recoveryScenario!);
    expect(bad(r)).toEqual([]);
    expect(endState(r.run).counters.skippedDuplicate).toBe(1);
  });

  it('7 evento fuera de orden: blind-upsert retrocede el valor; versioned lo descarta como obsoleto', () => {
    const a = exec(I(7).activation);
    expect(bad(a)).toEqual(['T002:different']);
    const r = exec(I(7).recoveryScenario!);
    expect(bad(r)).toEqual([]);
    expect(endState(r.run).counters.skippedStale).toBe(1);
  });

  it('8 transacción abortada: as-read aplica 99000 en T007; commit-only la descarta', () => {
    const a = exec(I(8).activation);
    expect(endState(a.run).target.rows.T007[0].importe).toBe(99000);
    expect(endState(a.run).counters.uncommittedApplied).toBe(1);
    expect(bad(a)).toEqual(['T007:different']);
    const r = exec(I(8).recoveryScenario!);
    expect(bad(r)).toEqual([]);
    expect(endState(r.run).counters.discardedByRollback).toBe(1);
  });

  it('9 fallo antes de persistir: reentrega desde el checkpoint, sin pérdida ni duplicados', () => {
    const a = exec(I(9).activation);
    expect(endState(a.run).counters).toMatchObject({ crashes: 1, redeliveries: 1 });
    expect(bad(a)).toEqual([]);
    expect(I(9).recoveryScenario).toBeNull();
  });

  it('10 fallo tras persistir: la reentrega duplica con append; versioned-upsert la absorbe', () => {
    const a = exec(I(10).activation);
    expect(bad(a)).toEqual(['T001:duplicate', 'T002:duplicate']);
    expect(endState(a.run).counters.redeliveries).toBe(1);
    expect(bad(exec(I(10).recoveryScenario!))).toEqual([]);
  });

  it('11 checkpoint prematuro: el evento se pierde; after-commit reentrega', () => {
    const a = exec(I(11).activation);
    expect(endState(a.run).consumer.prematureCheckpoint).toBe(true);
    expect(bad(a)).toEqual(['T002:different']);
    const r = exec(I(11).recoveryScenario!);
    expect(bad(r)).toEqual([]);
    expect(endState(r.run).counters.redeliveries).toBe(1);
  });

  it('12 transacción multioperación: per-event deja estado parcial visible; atomic no', () => {
    const a = exec(I(12).activation);
    const r = exec(I(12).recoveryScenario!);
    const final = endState(a.run).target.rows.T001[0].importe;
    expect(final).not.toBe(50000);
    const mixed = (run: Run) => {
      for (let k = 0; k <= run.operations.length; k++) {
        const t = stateAt(run, k).target.rows;
        const t001 = t.T001?.[0]?.importe;
        if ((t001 === final) !== (t.T009 !== undefined) && k > 0 && run.operations[k - 1].refs.txId === 'C104') return true;
      }
      return false;
    };
    expect(mixed(a.run)).toBe(true);
    expect(mixed(r.run)).toBe(false);
    expect(bad(a)).toEqual([]);
    expect(bad(r)).toEqual([]);
  });

  it('13 esquema compatible: strict bloquea y la reconciliación no es evaluable; tolerant converge', () => {
    const a = exec(I(13).activation);
    expect(endState(a.run).consumer.status).toBe('blocked');
    expect(endState(a.run).counters.rejected).toBe(1);
    expect(finalRecon(a.script, a.run).verdict).toBe('not-evaluable');
    expect(bad(exec(I(13).recoveryScenario!))).toEqual([]);
  });

  it('14 esquema incompatible: naive-name deja valores diferentes; tolerant con regla converge', () => {
    expect(bad(exec(I(14).activation))).toEqual(['T001:different', 'T009:different']);
    expect(bad(exec(I(14).recoveryScenario!))).toEqual([]);
  });

  it('15 consumidor desconectado: el retraso crece y luego converge (recuperable)', () => {
    const a = exec(I(15).activation);
    expect(opsOf(a.run, 'connector.disconnect')).toHaveLength(1);
    expect(opsOf(a.run, 'connector.reconnect')).toHaveLength(1);
    expect(bad(a)).toEqual([]);
    expect(maxLag(a.run)).toBeGreaterThan(maxLag(go('base', { strategy: 'log-cdc' }).run));
    expect(I(15).recoveryScenario).toBeNull();
  });

  it('16 posición eliminada por retención: recovery-required y not-evaluable; el resnapshot converge', () => {
    const a = exec(I(16).activation);
    expect(opsOf(a.run, 'connector.recovery-required')).toHaveLength(1);
    expect(finalRecon(a.script, a.run).verdict).toBe('not-evaluable');
    const r = exec(I(16).recoveryScenario!);
    expect(opsOf(r.run, 'connector.recovery-required')).toHaveLength(1);
    expect(finalRecon(r.script, r.run).verdict).toBe('evaluated');
    expect(bad(r)).toEqual([]);
    expect(endState(r.run).connector.status).toBe('streaming');
  });

  it('17 conflicto entre versiones: blind-upsert resucita T003; versioned usa el marcador de borrado', () => {
    const a = exec(I(17).activation);
    expect(bad(a)).toEqual(['T003:extra']);
    expect(endState(a.run).target.rows.T003[0].importe).toBe(80000);
    const r = exec(I(17).recoveryScenario!);
    expect(bad(r)).toEqual([]);
    expect(endState(r.run).counters.skippedStale).toBe(1);
  });

  it('18 divergencia manual: CDC no la corrige; un nuevo snapshot sí', () => {
    const a = exec(I(18).activation);
    expect(bad(a)).toEqual(['T002:different']);
    expect(endState(a.run).counters.manualEdits).toBe(1);
    const r = exec(I(18).recoveryScenario!);
    expect(bad(r)).toEqual([]);
    expect(endState(r.run).counters.snapshots).toBe(2);
  });

  it('19 re-captura: event-id no reconoce los eventos reemitidos; posición + versioned-upsert converge', () => {
    const a = exec(I(19).activation);
    expect(opsOf(a.run, 'connector.restart')).toHaveLength(1);
    expect(bad(a)).toEqual(['T001:duplicate', 'T002:duplicate', 'T009:duplicate']);
    const r = exec(I(19).recoveryScenario!);
    expect(bad(r)).toEqual([]);
    expect(endState(r.run).counters.skippedDuplicate).toBeGreaterThan(0);
  });

  it('20 fallo a mitad de carga completa: destino parcial e inconsistente; reintento converge', () => {
    const a = exec(I(20).activation);
    expect(targetSummary(a.run).rows).toBe(2);
    expect(endState(a.run).counters.loadFailures).toBe(1);
    expect(bad(a)).toEqual(['T007:missing', 'T008:missing', 'T009:missing']);
    const r = exec(I(20).recoveryScenario!);
    expect(bad(r)).toEqual([]);
    expect(endState(r.run).counters.loads).toBe(2);
  });
});

describe('recuperación de los 20 incidentes', () => {
  it('cada recoveryScenario deja la reconciliación sin diferencias', () => {
    for (const i of INCIDENTS) {
      if (!i.recoveryScenario) continue;
      expect({ id: i.id, bad: bad(exec(i.recoveryScenario)) }).toEqual({ id: i.id, bad: [] });
    }
  });
});
