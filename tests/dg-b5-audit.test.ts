/** B5 · Auditoría (I6, I8, I11, I17, I18): cadena de hashes, manipulación, pepSeq, ausencia de literales y determinismo. */
import { describe, expect, it } from 'vitest';
import { GENESIS_HASH, LEAK_PATTERNS, MATRIX, SCENARIO_EVENTS, createAuditLog, hashRecord, pepSeqGaps, pepSeqMonotone, verifyChain, type AuditDraft, type AuditRecord } from '../src/simulations/data-governance/domain';
import { runEngine } from './dg-bint-support';

const full = () => runEngine({ events: SCENARIO_EVENTS });
const clone = (rs: readonly AuditRecord[]): AuditRecord[] => JSON.parse(JSON.stringify(rs)) as AuditRecord[];

describe('cadena de hashes', () => {
  const r = full();
  const recs = r.audit.records;
  it('el primer registro enlaza con la génesis y cada uno con el hash del anterior', () => {
    expect(recs.length).toBeGreaterThan(40);
    expect(recs[0].prevHash).toBe(GENESIS_HASH);
    for (let i = 1; i < recs.length; i++) expect(recs[i].prevHash).toBe(recs[i - 1].hash);
    expect(r.audit.head).toBe(recs[recs.length - 1].hash);
  });
  it('cada hash es hash(prev + canónico(registro))', () => {
    for (const x of recs) {
      const { hash, ...rest } = x;
      expect(hashRecord(x.prevHash, rest)).toBe(hash);
    }
  });
  it('la verificación acepta la cadena íntegra', () => {
    expect(verifyChain(recs)).toEqual({ ok: true, length: recs.length });
    expect(r.audit.verification.ok).toBe(true);
  });
  it('detecta la alteración de un campo (resultado)', () => {
    const t = clone(recs);
    t[10] = { ...t[10], outcome: t[10].outcome === 'DENY' ? 'PERMIT' : 'DENY' };
    expect(verifyChain(t)).toMatchObject({ ok: false, brokenAt: 10, reason: 'hash' });
  });
  it('detecta la alteración de un campo anidado (razones)', () => {
    const t = clone(recs);
    t[3] = { ...t[3], reasons: [] };
    expect(verifyChain(t).ok).toBe(false);
  });
  it('detecta un registro eliminado, uno insertado y un orden alterado', () => {
    const removed = clone(recs);
    removed.splice(5, 1);
    expect(verifyChain(removed)).toMatchObject({ ok: false, brokenAt: 5 });
    const swapped = clone(recs);
    [swapped[7], swapped[8]] = [swapped[8], swapped[7]];
    expect(verifyChain(swapped).ok).toBe(false);
    const inserted = clone(recs);
    inserted.splice(4, 0, { ...inserted[4] });
    expect(verifyChain(inserted).ok).toBe(false);
  });
  it('detecta que se recalcule solo el hash de un registro alterado (el siguiente ya no enlaza)', () => {
    const t = clone(recs);
    const k = t.findIndex((x, i) => i > 0 && i < t.length - 1 && x.outcome !== 'DENY');
    const { hash: _h, ...rest } = { ...t[k], outcome: 'DENY' as const };
    t[k] = { ...rest, hash: hashRecord(rest.prevHash, rest) };
    expect(verifyChain(t)).toMatchObject({ ok: false, brokenAt: k + 1, reason: 'prevHash' });
  });
  it('la cadena vacía es válida', () => {
    expect(verifyChain([])).toEqual({ ok: true, length: 0 });
  });
});

describe('pepSeq', () => {
  const r = full();
  it('es monótono y sin huecos en una ejecución sana', () => {
    expect(pepSeqMonotone(r.audit.records)).toBe(true);
    expect(pepSeqGaps(r.audit.records)).toEqual([]);
    for (const pep of new Set(r.audit.records.map((x) => x.pep))) {
      const seqs = r.audit.records.filter((x) => x.pep === pep).map((x) => x.pepSeq);
      expect(seqs).toEqual(seqs.map((_, i) => i + 1));
    }
  });
  it('un registro retirado deja un hueco que se informa por PEP', () => {
    const recs = r.audit.records.filter((x) => !(x.pep === 'pep-app' && x.pepSeq === 3));
    expect(pepSeqGaps(recs)).toEqual([{ pep: 'pep-app', missing: [3] }]);
    expect(pepSeqMonotone(recs)).toBe(true); // un hueco no es un retroceso: se informa aparte
  });
  it('un pepSeq que retrocede no es monótono', () => {
    const t = clone(r.audit.records);
    const i = t.findIndex((x) => x.pep === 'pep-app' && x.pepSeq === 4);
    t[i] = { ...t[i], pepSeq: 1 };
    expect(pepSeqMonotone(t)).toBe(false);
  });
});

describe('registro (createAuditLog)', () => {
  const draft: AuditDraft = { pep: 'pep-app', kind: 'decision', t: 1, requestId: 'X', requestShape: 'read(silver.clientes)', policyVersion: 'v1', policyHash: 'h', rules: [], outcome: 'DENY', reasons: [], effects: [], contextDigest: 'd' };
  it('numera seq y pepSeq y encadena', () => {
    const log = createAuditLog();
    const a = log.write(draft);
    const b = log.write({ ...draft, requestId: 'Y' });
    expect([a.seq, b.seq, a.pepSeq, b.pepSeq]).toEqual([0, 1, 1, 2]);
    expect(b.prevHash).toBe(a.hash);
    expect(verifyChain(log.records).ok).toBe(true);
  });
  it('drop consume un pepSeq sin escribir y reprocess lo escribe después sin romper la cadena', () => {
    const log = createAuditLog();
    log.write(draft);
    const lost = log.drop({ ...draft, requestId: 'L' }, 'L');
    log.write({ ...draft, requestId: 'Z' });
    expect(lost).toBe(2);
    expect(pepSeqGaps(log.records)).toEqual([{ pep: 'pep-app', missing: [2] }]);
    expect(log.pending).toBe(1);
    const map = log.reprocess();
    expect(map.get('L')).toBe(2);
    expect(log.records[2].pepSeq).toBe(2);
    expect(log.pending).toBe(0);
    expect(pepSeqGaps(log.records)).toEqual([]);
    expect(pepSeqMonotone(log.records, log.reprocessed)).toBe(true);
    expect(verifyChain(log.records).ok).toBe(true);
  });
});

describe('I6 · el registro refleja lo que realmente ocurrió', () => {
  it('el resultado auditado es el final (también cuando el PEP degrada a DENY)', () => {
    const r = full();
    for (const rec of r.audit.records.filter((x) => x.kind === 'decision')) {
      expect(rec.outcome, rec.requestId).toBe(r.requests[rec.requestId].decision.outcome);
      expect(rec.reasons.map((x) => x.code), rec.requestId).toEqual(r.requests[rec.requestId].decision.reasons.map((x) => x.code));
    }
    expect(r.audit.records.some((x) => x.reasons.some((y) => y.code === 'differencing-blocked' || y.code === 'obligation-unfulfillable' || y.code === 'obligation-incompatible'))).toBe(true);
  });
  it('toda solicitud decidida tiene su registro y su acceso; no hay hallazgos de conciliación', () => {
    const r = full();
    expect(r.reconciliation).toEqual([]);
    for (const id of r.order) {
      expect(r.audit.records.some((x) => x.requestId === id && x.kind === 'decision'), id).toBe(true);
      expect(r.accessLog.some((a) => a.requestId === id), id).toBe(true);
    }
    expect(r.metrics.find((m) => m.id === 'audit-coverage')!.value).toBe(1);
  });
  it('un acceso entregado tras un DENY o sin registro se detecta (I17)', () => {
    const r = full();
    const denied = r.audit.records.find((x) => x.outcome === 'DENY' && x.kind === 'decision')!;
    const log = r.accessLog.map((a) => (a.requestId === denied.requestId ? { ...a, delivered: true } : a));
    const truth = Object.fromEntries(r.order.map((id) => [id, r.requests[id].decision.outcome]));
    expect(reconcileAny(r.audit.records, log, truth).some((f) => f.kind === 'delivered-after-deny')).toBe(true);
  });
});

import { reconcile as reconcileAny } from '../src/simulations/data-governance/domain';

describe('I8 · el registro y la traza no contienen literales', () => {
  it('ningún patrón de fuga aparece en el registro, el acceso, la traza ni las razones (toda la matriz)', () => {
    const r = full();
    const text = JSON.stringify([r.audit.records, r.accessLog, r.trace, Object.values(r.requests).map((x) => x.decision.reasons)]);
    for (const p of LEAK_PATTERNS) expect(text, String(p)).not.toMatch(p);
  });
  it('tampoco en cada caso por separado', () => {
    for (const m of MATRIX) {
      const r = runEngine(m);
      const text = JSON.stringify([r.audit.records, r.trace]);
      for (const p of LEAK_PATTERNS) expect(text, `${m.id} ${String(p)}`).not.toMatch(p);
    }
  });
  it('la forma de la solicitud sustituye los literales por su clase', () => {
    const shapes = full().audit.records.filter((x) => x.kind === 'decision').map((x) => x.requestShape);
    expect(shapes.length).toBeGreaterThan(10);
    expect(shapes.some((s) => /900100006|Bogotá|C0\d/.test(s))).toBe(false);
  });
});

describe('I11 / I18 · determinismo', () => {
  it('dos ejecuciones iguales dan el mismo hash, la misma cabeza y el mismo resultado', () => {
    const a = full();
    const b = full();
    expect(a.hash).toBe(b.hash);
    expect(a.audit.head).toBe(b.audit.head);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
  it('el resultado es profundamente inmutable', () => {
    const r = full();
    expect(Object.isFrozen(r)).toBe(true);
    expect(Object.isFrozen(r.audit.records)).toBe(true);
    expect(() => {
      (r.audit.records as AuditRecord[]).push(r.audit.records[0]);
    }).toThrow();
  });
  it('el orden de entrada no importa: se pliega por (t, seq)', () => {
    const shuffled = [...SCENARIO_EVENTS].sort((a, b) => b.t - a.t || b.seq - a.seq); // estable: los empates conservan su orden
    expect(runEngine({ events: shuffled }).hash).toBe(full().hash);
  });
  it('el hash de política es estable por versión y cambia entre versiones', () => {
    const r = full();
    expect(Object.keys(r.policyHashes.byVersion).length).toBeGreaterThanOrEqual(2);
    expect(new Set(Object.values(r.policyHashes.byVersion)).size).toBe(Object.keys(r.policyHashes.byVersion).length);
  });
});
