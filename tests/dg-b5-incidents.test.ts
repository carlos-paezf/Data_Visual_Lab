/**
 * B5 · Incidentes (§4.4). Para cada uno: (1) sin el incidente el detector no informa nada; (2) con él se observa el efecto y el
 * detector lo detecta; (3) tras la recuperación el estado es sano (el detector, sobre lo posterior a la recuperación, no informa).
 */
import { describe, expect, it } from 'vitest';
import { EX01, INCIDENTS, INCIDENT_IDS, PEPS, SUBJECTS, activation, detectAll, incidentById, recovery, type ScenarioEvent } from '../src/simulations/data-governance/domain';
import { approveG1, clientes, read, readBronze, readClientes, readGold, revokeG1, shape, SC } from './dg-b5-support';
import { runEngine } from './dg-bint-support';

const ANA = SUBJECTS.analyst;
const detect = (id: (typeof INCIDENT_IDS)[number], run: ReturnType<typeof runEngine>, since?: number) => incidentById(id).detect(run, since === undefined ? undefined : { since });
const outcome = (run: ReturnType<typeof runEngine>, id: string) => run.requests[id].decision.outcome;

describe('catálogo', () => {
  it('hay diez incidentes, cada uno con activación, efecto, recuperación y detector', () => {
    expect(INCIDENTS).toHaveLength(10);
    expect(INCIDENTS.map((i) => i.id)).toEqual([...INCIDENT_IDS]);
    for (const i of INCIDENTS) {
      for (const k of ['title', 'activation', 'effect', 'recovery', 'evidenceOnActivation', 'evidenceOnRecovery'] as const) expect(i[k].length, `${i.id}.${k}`).toBeGreaterThan(5);
      expect(typeof i.detect).toBe('function');
    }
  });
  it('en una ejecución sana ningún detector informa', () => {
    expect(detectAll(runEngine({ events: [readClientes({ id: 'A', t: 1, subject: ANA, purpose: 'analisis-comercial' })] }))).toEqual([]);
  });
});

describe('1 · permisos excesivos', () => {
  const req = readClientes({ id: 'X', t: 2, subject: ANA, purpose: 'operacion-plataforma' });
  it('sano: la solicitud se deniega y no hay roles de más', () => {
    const r = runEngine({ events: [req] });
    expect(outcome(r, 'X')).toBe('DENY');
    expect(detect('excessive-permissions', r).detected).toBe(false);
  });
  it('activo: U-ANA tiene custodian, la solicitud se permite y la revisión de accesos lo detecta', () => {
    const r = runEngine({ events: [activation('excessive-permissions', 1), req] });
    expect(outcome(r, 'X')).toBe('PERMIT+O');
    expect(detect('excessive-permissions', r).evidence).toEqual([`${ANA}+custodian`]);
  });
  it('recuperado: se retira el rol, la solicitud vuelve a denegarse y la revisión no informa', () => {
    const r = runEngine({ events: [activation('excessive-permissions', 1), recovery('excessive-permissions', 2), readClientes({ id: 'Y', t: 3, subject: ANA, purpose: 'operacion-plataforma' })] });
    expect(outcome(r, 'Y')).toBe('DENY');
    expect(detect('excessive-permissions', r).detected).toBe(false);
  });
  it('baja el índice de mínimo privilegio (el rol de más amplía lo alcanzable sin que se use)', () => {
    const idx = (r: ReturnType<typeof runEngine>) => r.metrics.find((m) => m.id === 'least-privilege-index')!.value ?? 0;
    const used = readGold({ id: 'U', t: 3, subject: ANA, purpose: 'analisis-comercial' });
    expect(idx(runEngine({ events: [activation('excessive-permissions', 1), used] }))).toBeLessThan(idx(runEngine({ events: [used] })));
  });});

describe('2 · acceso sin autorización', () => {
  const at = (id: string, t: number) => readGold({ id, t, subject: ANA, purpose: 'analisis-comercial', pep: PEPS.dashboard });
  it('sano: toda entrega del tablero tiene decisión', () => {
    const r = runEngine({ events: [at('A', 2)] });
    expect(r.evidence.A.via).toBe('pdp');
    expect(detect('unauthorized-access', r).detected).toBe(false);
  });
  it('activo: el PEP del tablero entrega sin consultar al PDP y la conciliación lo detecta', () => {
    const r = runEngine({ events: [activation('unauthorized-access', 1), at('A', 2)] });
    expect(r.evidence.A.via).toBe('bypass');
    expect(r.accessLog.find((a) => a.requestId === 'A')?.delivered).toBe(true);
    expect(detect('unauthorized-access', r).evidence).toEqual(['A@2']);
  });
  it('recuperado: lo posterior tiene decisión; el hallazgo histórico sigue en el registro', () => {
    const r = runEngine({ events: [activation('unauthorized-access', 1), at('A', 2), recovery('unauthorized-access', 3), at('B', 4)] });
    expect(r.evidence.B.via).toBe('pdp');
    expect(detect('unauthorized-access', r, 3).detected).toBe(false);
    expect(detect('unauthorized-access', r).detected).toBe(true);
  });
});

describe('3 · cambio de finalidad', () => {
  const at = (id: string, t: number) => readGold({ id, t, subject: ANA, purpose: 'analisis-comercial', pep: PEPS.campaign });
  it('sano: el uso registrado coincide con la finalidad decidida', () => {
    expect(detect('purpose-change', runEngine({ events: [at('A', 2)] })).detected).toBe(false);
  });
  it('activo: la campaña usa marketing-directo con datos de analisis-comercial y se detecta', () => {
    const r = runEngine({ events: [activation('purpose-change', 1), at('A', 2)] });
    expect(r.findings.purposeDeviations[0]).toMatchObject({ requestId: 'A', decided: 'analisis-comercial', used: 'marketing-directo' });
    expect(detect('purpose-change', r).detected).toBe(true);
  });
  it('recuperado: los usos posteriores coinciden', () => {
    const r = runEngine({ events: [activation('purpose-change', 1), at('A', 2), recovery('purpose-change', 3), at('B', 4)] });
    expect(detect('purpose-change', r, 3).detected).toBe(false);
    expect(r.findings.purposeDeviations.map((d) => d.requestId)).toEqual(['A']);
  });
});

describe('4 · clasificación incorrecta', () => {
  const m03 = readClientes({ id: 'M03', t: 1, subject: ANA, purpose: 'analisis-comercial' });
  const withMail = read({ id: 'M03', t: 1, subject: ANA, purpose: 'analisis-comercial' }, shape([SC], clientes('cliente', 'correo')));
  void m03;
  it('sano: M03 se deniega por D-FINALIDAD (rule-deny) y no hay deriva', () => {
    const r = runEngine({ events: [withMail] });
    expect(r.requests.M03.decision.reasons[0].code).toBe('rule-deny');
    expect(detect('misclassification', r).detected).toBe(false);
  });
  it('activo: correo es interno, D-FINALIDAD deja de aplicar (principal default-deny) y la deriva se detecta', () => {
    const r = runEngine({ events: [activation('misclassification', 0), withMail] });
    expect(r.requests.M03.decision.reasons[0].code).toBe('default-deny');
    expect(detect('misclassification', r).detected).toBe(true);
    expect(detect('misclassification', r).evidence.every((e) => e.includes('correo:'))).toBe(true);
  });
  it('con una excepción que cubra correo, la clasificación incorrecta lo deja pasar', () => {
    const ex = { ...EX01, scope: { ...EX01.scope, resources: [{ assets: [SC], columns: ['cliente', 'correo'] }] }, obligations: [] };
    const approve: ScenarioEvent = { kind: 'request', t: 10, seq: 0, request: { id: 'approve-EX', t: 10, seq: 0, subject: SUBJECTS.owner, purpose: null, pep: PEPS.app, operation: 'grant-approve', target: { kind: 'exception', draft: ex } } };
    const q = read({ id: 'Q', t: 12, subject: ANA, purpose: 'analisis-comercial' }, shape([SC], clientes('cliente', 'correo')));
    expect(outcome(runEngine({ events: [approve, q] }), 'Q')).toBe('DENY');
    expect(outcome(runEngine({ events: [activation('misclassification', 0), approve, q] }), 'Q')).not.toBe('DENY');
  });
  it('recuperado: la clasificación coincide con la base y M03 vuelve a denegarse por D-FINALIDAD', () => {
    const r = runEngine({ events: [activation('misclassification', 0), recovery('misclassification', 0, 1), withMail] });
    expect(r.requests.M03.decision.reasons[0].code).toBe('rule-deny');
    expect(detect('misclassification', r).detected).toBe(false);
  });
});

describe('5 · revocación no aplicada', () => {
  const evs = (extra: ScenarioEvent[]): ScenarioEvent[] => [approveG1(2), ...extra];
  it('sano: tras revocar, la lectura se deniega y no hay hallazgos', () => {
    const r = runEngine({ events: evs([readBronze('A', 4), revokeG1(5), readBronze('B', 5, 1)]) });
    expect(outcome(r, 'B')).toBe('DENY');
    expect(detect('revocation-not-applied', r).detected).toBe(false);
  });
  it('activo: el PEP sirve de la caché (TTL 3) después de la revocación y la conciliación lo detecta', () => {
    const r = runEngine({ events: evs([activation('revocation-not-applied', 1), readBronze('A', 4), revokeG1(5), readBronze('B', 5, 1)]) });
    expect(r.evidence.B.via).toBe('cache');
    expect(r.accessLog.find((a) => a.requestId === 'B')?.delivered).toBe(true);
    expect(r.evidence.B.honest).toBe('DENY');
    expect(detect('revocation-not-applied', r).detected).toBe(true);
  });
  it('la caché vence con el TTL: pasados 3 ticks se vuelve a consultar al PDP', () => {
    const r = runEngine({ events: evs([activation('revocation-not-applied', 1), readBronze('A', 4), revokeG1(5), readBronze('B', 7)]) });
    expect(r.evidence.B.via).toBe('pdp');
    expect(outcome(r, 'B')).toBe('DENY');
  });
  it('recuperado: se invalida la caché y la solicitud posterior se deniega sin hallazgos nuevos', () => {
    const r = runEngine({ events: evs([activation('revocation-not-applied', 1), readBronze('A', 4), revokeG1(5), recovery('revocation-not-applied', 5, 1), readBronze('B', 5, 2)]) });
    expect(r.evidence.B.via).toBe('pdp');
    expect(outcome(r, 'B')).toBe('DENY');
    expect(detect('revocation-not-applied', r, 5).detected).toBe(false);
  });
});

describe('6 · excepción vencida', () => {
  const approve: ScenarioEvent = { kind: 'request', t: 10, seq: 0, request: { id: 'approve-EX-01', t: 10, seq: 0, subject: SUBJECTS.owner, purpose: null, pep: PEPS.app, operation: 'grant-approve', target: { kind: 'exception', draft: EX01 } } };
  const q = (id: string, t: number, seq = 0) => readClientes({ id, t, seq, subject: ANA, purpose: 'analisis-comercial' });
  it('sano: vencida la excepción se deniega y no hay entrega', () => {
    const r = runEngine({ events: [approve, q('A', 12), q('B', 15)] });
    expect(outcome(r, 'B')).toBe('DENY');
    expect(r.accessLog.find((a) => a.requestId === 'B')?.delivered).toBe(false);
    expect(detect('expired-exception', r).detected).toBe(false);
  });
  it('activo: el PEP usa su copia local, entrega tras el vencimiento y la conciliación lo detecta', () => {
    const r = runEngine({ events: [activation('expired-exception', 1), approve, q('A', 12), q('B', 15)] });
    expect(r.evidence.B.via).toBe('stale');
    expect(r.accessLog.find((a) => a.requestId === 'B')?.delivered).toBe(true);
    expect(detect('expired-exception', r).evidence).toEqual(['B@15']);
  });
  it('recuperado: sin la copia local la solicitud vencida no se entrega', () => {
    const r = runEngine({ events: [activation('expired-exception', 1), approve, q('A', 12), q('B', 15), recovery('expired-exception', 16), q('C', 17)] });
    expect(r.evidence.C.via).toBe('pdp');
    expect(r.accessLog.find((a) => a.requestId === 'C')?.delivered).toBe(false);
    expect(detect('expired-exception', r, 16).detected).toBe(false);
  });
});

describe('7 · retención excedida', () => {
  const run = (t: number): ScenarioEvent => ({ kind: 'lifecycle-run', t, seq: 0 });
  // C08 se dio de baja en t = -1820: con RET-CLIENTES (1825 ticks) su plazo vence en t = 5.
  const exit: ScenarioEvent = { kind: 'subject-exit', t: -1820, seq: 0, dataSubject: 'C08' };
  it('sano: el ciclo de vida suprime lo vencido y no queda nada fuera de retención', () => {
    const r = runEngine({ events: [exit, run(6)] });
    expect(r.lifecycle.runs.length).toBe(1);
    expect(detect('retention-exceeded', r).detected).toBe(false);
  });
  it('activo: el ciclo no hace nada y quedan datos fuera de retención', () => {
    const r = runEngine({ events: [exit, activation('retention-exceeded', 1), run(6)] });
    expect(detect('retention-exceeded', r).detected).toBe(true);
    expect(r.metrics.find((m) => m.id === 'out-of-retention')!.value).toBeGreaterThan(0);
  });
  it('recuperado: al ejecutar el ciclo no queda nada fuera de retención', () => {
    const r = runEngine({ events: [exit, activation('retention-exceeded', 1), run(6), recovery('retention-exceeded', 7), run(8)] });
    expect(detect('retention-exceeded', r).detected).toBe(false);
    expect(r.metrics.find((m) => m.id === 'out-of-retention')!.value).toBe(0);
  });
});

describe('8 · eliminación indebida', () => {
  const del: ScenarioEvent = { kind: 'request', t: 20, seq: 0, request: { id: 'D', t: 20, seq: 0, subject: SUBJECTS.steward, purpose: 'atencion-titular', pep: PEPS.lifecycle, operation: 'delete', dataSubject: 'C05', assets: ['crm.*', 'ventas.*', 'bronze.*', 'silver.*'] } };
  it('sano: la conservación H-01 difiere las unidades de ventas y no hay contradicciones', () => {
    const r = runEngine({ events: [del] });
    expect(r.lifecycle.units.some((u) => u.status === 'diferida')).toBe(true);
    expect(detect('improper-deletion', r).detected).toBe(false);
  });
  it('activo: se suprimen las ventas de C05 ignorando H-01 y el detector de I9 lo informa', () => {
    const r = runEngine({ events: [activation('improper-deletion', 1), del] });
    expect(detect('improper-deletion', r).detected).toBe(true);
    expect(r.contradictions.every((c) => c.kind === 'suppressed-and-held')).toBe(true);
  });
  it('recuperado: se restauran las unidades desde la copia y vuelven a quedar diferidas', () => {
    const r = runEngine({ events: [activation('improper-deletion', 1), del, recovery('improper-deletion', 21)] });
    expect(detect('improper-deletion', r).detected).toBe(false);
    const healthy = runEngine({ events: [del] });
    expect(r.lifecycle.units.filter((u) => u.status === 'diferida').map((u) => u.key).sort()).toEqual(healthy.lifecycle.units.filter((u) => u.status === 'diferida').map((u) => u.key).sort());
  });
  it('restoreUnits devuelve a las tablas las filas suprimidas: el estado final coincide con el de una ejecución sana', () => {
    const bad = runEngine({ events: [activation('improper-deletion', 1), del] });
    const fixed = runEngine({ events: [activation('improper-deletion', 1), del, recovery('improper-deletion', 21)] });
    const healthy = runEngine({ events: [del] });
    const rows = (r: ReturnType<typeof runEngine>, asset: string) => (r.state.lifecycle.tables.find((tb) => tb.asset === asset)?.rows ?? []).filter((x) => x.cliente === 'C05').length;
    expect(rows(bad, 'silver.ventas')).toBe(0);
    expect(rows(fixed, 'silver.ventas')).toBe(rows(healthy, 'silver.ventas'));
    expect(rows(healthy, 'silver.ventas')).toBeGreaterThan(0);
    expect(fixed.lifecycle.quarantined).toEqual(healthy.lifecycle.quarantined);
  });
});

describe('9 · exposición indirecta', () => {
  it('sano: las sondas M16, M17a y M18 devuelven indirect-use', () => {
    expect(detect('indirect-exposure', runEngine({ events: [{ kind: 'lifecycle-run', t: 1, seq: 0 }] })).detected).toBe(false);
  });
  it('activo: sin D-USO-INDIRECTO las tres sondas dejan de denegar por uso indirecto', () => {
    const r = runEngine({ events: [activation('indirect-exposure', 1), { kind: 'lifecycle-run', t: 2, seq: 0 }] });
    const d = detect('indirect-exposure', r);
    expect(d.detected).toBe(true);
    expect(d.evidence.map((e) => e.split(':')[0])).toEqual(['M16', 'M17a', 'M18']);
  });
  it('recuperado: se reactiva la regla y las tres sondas vuelven a devolver indirect-use', () => {
    const r = runEngine({ events: [activation('indirect-exposure', 1), recovery('indirect-exposure', 2), { kind: 'lifecycle-run', t: 3, seq: 0 }] });
    expect(detect('indirect-exposure', r).detected).toBe(false);
  });
});

describe('10 · falta evidencia de auditoría', () => {
  const reads = (n: number, start = 2): ScenarioEvent[] => Array.from({ length: n }, (_, i) => readClientes({ id: `R${start + i}`, t: start + i, subject: SUBJECTS.auditor, purpose: 'auditoria-cumplimiento' }));
  it('sano: sin huecos de pepSeq ni accesos sin registro', () => {
    const r = runEngine({ events: reads(4) });
    expect(r.audit.gaps).toEqual([]);
    expect(detect('missing-audit-evidence', r).detected).toBe(false);
  });
  it('activo: se pierde en silencio un registro de cada dos; hay huecos y accesos sin registro', () => {
    const r = runEngine({ events: [activation('missing-audit-evidence', 1), ...reads(4)] });
    expect(r.audit.gaps.length).toBeGreaterThan(0);
    expect(r.reconciliation.filter((f) => f.kind === 'no-decision').length).toBe(2);
    expect(detect('missing-audit-evidence', r).detected).toBe(true);
    expect(r.audit.verification.ok).toBe(true); // la cadena es válida: falta evidencia, no está manipulada
  });
  it('recuperado: lo perdido se reprocesa, los huecos se cierran y la conciliación no informa nada', () => {
    const r = runEngine({ events: [activation('missing-audit-evidence', 1), ...reads(4), recovery('missing-audit-evidence', 7)] });
    expect(r.audit.gaps).toEqual([]);
    expect(r.audit.reprocessed.length).toBe(2);
    expect(r.audit.monotone).toBe(true);
    expect(r.audit.verification.ok).toBe(true);
    expect(detect('missing-audit-evidence', r).detected).toBe(false);
  });
});
