/** B3b: los 18 incidentes (D.12, A11) se ejecutan contra el motor: activación → evidencia; recuperación → resultado declarado. */
import { describe, expect, it } from 'vitest';
import { INCIDENTS, renderIncidentsMarkdown, runAllIncidents, runIncident } from '../src/simulations/warehouse-lake-lakehouse/domain/incidents';

describe('catálogo de incidentes', () => {
  it('hay 18 con los campos de D.12, identificadores 1–18 y claves únicas', () => {
    expect(INCIDENTS.map((i) => i.id)).toEqual(Array.from({ length: 18 }, (_, i) => i + 1));
    expect(new Set(INCIDENTS.map((i) => i.key)).size).toBe(18);
    for (const i of INCIDENTS) {
      for (const f of ['key', 'title', 'preconditions', 'cause', 'impact', 'outcome', 'limits'] as const) expect(i[f].length, `${i.id}.${f}`).toBeGreaterThan(f === 'key' ? 3 : 8);
      expect(i.activation.summary.length).toBeGreaterThan(8);
      expect(Object.keys(i.activation.config).length).toBeGreaterThan(0);
      expect(i.recovery.summary.length).toBeGreaterThan(8);
      expect(i.evidence.length).toBeGreaterThan(0);
      expect(i.recoveryEvidence.length).toBeGreaterThan(0);
      expect(['converges', 'unavailable', 'external-recovery-required']).toContain(i.recoveryOutcome);
    }
  });

  it('A11: 10 y 15 requieren recuperación externa; 14 queda no disponible', () => {
    const out = (id: number) => INCIDENTS.find((i) => i.id === id)?.recoveryOutcome;
    expect(out(10)).toBe('external-recovery-required');
    expect(out(15)).toBe('external-recovery-required');
    expect(out(14)).toBe('unavailable');
    expect(INCIDENTS.filter((i) => i.recoveryOutcome === 'converges')).toHaveLength(15);
  });

  it('tabla Markdown generada: una fila por incidente', () => {
    const md = renderIncidentsMarkdown().split('\n');
    expect(md).toHaveLength(2 + 18);
    expect(md[2]).toContain('schema-incompatible-file');
  });
});

describe('ejecución real de cada incidente', () => {
  const all = runAllIncidents(1);
  for (const inc of INCIDENTS) {
    it(`${inc.id} ${inc.key}: la activación produce la evidencia declarada y la recuperación el resultado declarado`, () => {
      const r = all.find((x) => x.id === inc.id)!;
      expect(r.status).toBe('ok');
      if (r.status !== 'ok') return;
      for (const c of r.activationChecks) expect(c.holds, `activación ${c.key}: ${c.expectation} (valor ${String(c.value)})`).toBe(true);
      for (const c of r.recoveryChecks) expect(c.holds, `recuperación ${c.key}: ${c.expectation} (valor ${String(c.value)})`).toBe(true);
      expect(r.observedOutcome).toBe(inc.recoveryOutcome);
      expect(r.consistent).toBe(true);
    });
  }

  it('evidencias clave del motor (cifras)', () => {
    const get = (id: number) => { const r = all[id - 1]!; if (r.status !== 'ok') throw new Error('x'); return r; };
    expect(get(3).activation).toMatchObject({ total: 380000, verdict: 'divergent', lakehouseAbortReason: 'invariant' });
    expect(get(7).activation).toMatchObject({ bytesSimulated: 288, groupsRead: 6 });
    expect(get(7).recovery).toMatchObject({ bytesSimulated: 128 });
    expect(get(9).activation).toMatchObject({ tableTotal: 280000, listingTotal: 380000 });
    expect(get(14).activation).toMatchObject({ status: 'unavailable', reason: 'expired', rowsReturned: null });
    expect(get(15).activation).toMatchObject({ safeCleanupDeletedReferenced: 0 });
  });

  it('determinista por semilla y nunca lanza ante entradas inválidas', () => {
    expect(JSON.stringify(runIncident(5, 7))).toBe(JSON.stringify(runIncident(5, 7)));
    expect(JSON.stringify(runIncident(4, 7))).toBe(JSON.stringify(runIncident(4, 7)));
    for (const bad of [0, 19, -1, Number.NaN, 'no-existe', '__proto__'] as const) {
      const r = runIncident(bad as never);
      expect(r.status).toBe('error');
    }
    expect(runIncident(5, Number.NaN).status).toBe('ok');
    expect(runIncident('skew', 3).status).toBe('ok');
  });
});
