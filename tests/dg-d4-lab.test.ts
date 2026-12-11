/**
 * Incremento D · D4: laboratorio (generador sintético, estimador, contraste con el oráculo) y las cinco actividades por rol.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LAB_REJECT_MS, LAB_WARN_MS, OFFICIAL_MAX_RULES } from '../src/simulations/data-governance/domain';
import {
  LAB_DEFAULTS, LAB_RANGE, LAB_UI_CAPACITY, contrastRuns, estimateCost, labEvents, labPolicy, labWorld, oracleForScript, runLab, summarizeLab, validateLab,
} from '../src/simulations/data-governance/state/lab';
import {
  ATTACK_PAIRS, AUDIT_FILES, DENY_RULES, QUEUE_DRAFTS, runAttack, runAuditFile, runCommittee, runException, runQueue, scoreAudit, scoreCommittee, scoreQueue,
} from '../src/simulations/data-governance/state/labActivities';
import { CH16_SCRIPT } from '../src/simulations/data-governance/content/chapters/ch16';
import { caseTruth, scorePrediction } from '../src/simulations/data-governance/state/models/lab';
import { runScript } from '../src/simulations/data-governance/state/script';

const small = (over: Record<string, unknown> = {}) => {
  const v = validateLab({ ...LAB_DEFAULTS, dataSubjects: 40, requests: 120, rules: 24, ...over });
  if (!v.ok) throw new Error(v.error);
  return v.params;
};

describe('parámetros del laboratorio', () => {
  it('los valores por defecto son válidos y cada límite del dominio se rechaza sin lanzar', () => {
    expect(validateLab({}).ok).toBe(true);
    for (const [key, [lo, hi]] of Object.entries(LAB_RANGE)) {
      expect(validateLab({ [key]: lo }).ok, `${key} mínimo`).toBe(true);
      expect(validateLab({ [key]: hi }).ok, `${key} máximo`).toBe(true);
      expect(validateLab({ [key]: lo - 1 }).ok, `${key} bajo el mínimo`).toBe(false);
      expect(validateLab({ [key]: hi + 1 }).ok, `${key} sobre el máximo`).toBe(false);
    }
    for (const bad of [null, 3, 'x', [], { requests: 1.5 }, { requests: '10' }, { differencing: 'sí' }, { seed: Number.NaN }]) expect(validateLab(bad).ok).toBe(false);
  });
  it('la capacidad del formulario no excede los límites oficiales de la especificación', () => {
    expect(LAB_UI_CAPACITY.rules).toBeLessThanOrEqual(OFFICIAL_MAX_RULES);
    expect(LAB_UI_CAPACITY.dataSubjects).toBeLessThanOrEqual(LAB_RANGE.dataSubjects[1]);
    expect(LAB_UI_CAPACITY.requests).toBeLessThanOrEqual(LAB_RANGE.requests[1]);
  });
});

describe('estimador de costo', () => {
  it('avisa por encima de LAB_WARN_MS y rechaza por encima de LAB_REJECT_MS, de forma monótona', () => {
    expect(estimateCost({ dataSubjects: 20, requests: 50, rules: 19 }).level).toBe('ok');
    let last = 0;
    const levels = new Set<string>();
    for (const requests of [50, 200, 500, 1000, 2000, 5000]) {
      const e = estimateCost({ dataSubjects: 300, requests, rules: 24 });
      expect(e.ms).toBeGreaterThanOrEqual(last);
      last = e.ms;
      levels.add(e.level);
      expect(e.level).toBe(e.ms > LAB_REJECT_MS ? 'reject' : e.ms > LAB_WARN_MS ? 'warn' : 'ok');
    }
    expect(levels).toEqual(new Set(['ok', 'warn', 'reject']));
    expect(estimateCost({ dataSubjects: 1000, requests: 5000, rules: 50 }).level).toBe('reject');
  });
});

describe('capacidad del formulario frente a la medición de bench-dg-ui (§18: solo se ofrece lo medido)', () => {
  interface Row { titulares: number; solicitudes: number; reglas: number; diferenciacion?: boolean; rechazado: boolean; resumen: null | { total_hasta_pintado_ms: { mediana: number }; estimado_ms: { mediana: number }; diferencias: { max: number } } }
  const bench = JSON.parse(readFileSync('bench-results/dg-ui-produccion.json', 'utf8')) as { navegadores: Record<string, { lote_laboratorio: Row[] }> };
  const browsers = ['chromium', 'webkit'];
  const estimateOf = (r: Row) => estimateCost({ dataSubjects: r.titulares, requests: r.solicitudes, rules: r.reglas, differencing: r.diferenciacion ?? false });

  it('los topes del formulario son los medidos tras la recalibración (400 titulares, 500 solicitudes, 50 reglas)', () => {
    expect({ ...LAB_UI_CAPACITY }).toEqual({ dataSubjects: 400, requests: 500, rules: OFFICIAL_MAX_RULES });
    // Con los demás campos al mínimo, el estimador acepta cada tope por sí solo: ninguno es un tope inalcanzable.
    expect(estimateCost({ dataSubjects: LAB_UI_CAPACITY.dataSubjects, requests: 1, rules: LAB_RANGE.rules[0] }).level).not.toBe('reject');
    expect(estimateCost({ dataSubjects: LAB_RANGE.dataSubjects[0], requests: LAB_UI_CAPACITY.requests, rules: LAB_RANGE.rules[0] }).level).not.toBe('reject');
    expect(estimateCost({ dataSubjects: LAB_RANGE.dataSubjects[0], requests: 1, rules: LAB_UI_CAPACITY.rules }).level).not.toBe('reject');
  });
  it('la medición incluye Chromium y WebKit', () => { expect(Object.keys(bench.navegadores).sort()).toEqual(browsers); });
  for (const b of browsers) {
    const rows = (): Row[] => bench.navegadores[b].lote_laboratorio;
    it(`${b}: cada lote medido coincide con el estimador vigente, tarda menos que el límite de rechazo y no tiene diferencias con el oráculo`, () => {
      expect(rows().length).toBeGreaterThan(0);
      for (const r of rows()) {
        const label = `${r.titulares}x${r.solicitudes}x${r.reglas}${r.diferenciacion ? 'd' : ''}`;
        const est = estimateOf(r);
        if (r.rechazado) { expect(est.level, `${label} rechazado en la medición`).toBe('reject'); continue; }
        expect(est.level, `${label} aceptado en la medición`).not.toBe('reject');
        expect(r.resumen!.estimado_ms.mediana, `${label}: la medición se hizo con otro estimador; vuelva a ejecutar npm run bench:dg-ui`).toBe(est.ms);
        expect(r.resumen!.total_hasta_pintado_ms.mediana, label).toBeLessThanOrEqual(LAB_REJECT_MS);
        expect(r.resumen!.diferencias.max, label).toBe(0);
      }
    });
    it(`${b}: cada tope de LAB_UI_CAPACITY lo alcanza al menos un lote aceptado y medido`, () => {
      const accepted = rows().filter((r) => !r.rechazado);
      expect(Math.max(...accepted.map((r) => r.titulares))).toBeGreaterThanOrEqual(LAB_UI_CAPACITY.dataSubjects);
      expect(Math.max(...accepted.map((r) => r.solicitudes))).toBeGreaterThanOrEqual(LAB_UI_CAPACITY.requests);
      expect(Math.max(...accepted.map((r) => r.reglas))).toBeGreaterThanOrEqual(LAB_UI_CAPACITY.rules);
      expect(accepted.some((r) => r.diferenciacion), 'el control de diferenciación también se midió').toBe(true);
      expect(rows().some((r) => r.rechazado), 'hay al menos un lote rechazado que muestra el borde').toBe(true);
    });
  }
});
describe('generador sintético', () => {
  it('es determinista por semilla y distinto con otra semilla; el tamaño respeta los parámetros', () => {
    const p = small();
    expect(JSON.stringify(labEvents(p))).toBe(JSON.stringify(labEvents(p)));
    expect(JSON.stringify(labEvents(small({ seed: 7 })))).not.toBe(JSON.stringify(labEvents(p)));
    expect(labEvents(p)).toHaveLength(p.requests);
    const w = labWorld(p);
    expect(w.ruleCount).toBe(p.rules);
    expect(labPolicy(p).rules).toHaveLength(p.rules);
    expect(w.cities.length).toBe(p.cities);
  });
  it('los datos son sintéticos: ningún documento ni correo coincide con el escenario canónico', () => {
    const text = JSON.stringify(labWorld(small()).base.tables);
    expect(text).not.toMatch(/9001000|900100\d{3}\b|c0\d@correo|Cliente 0\d/);
  });
});

describe('contraste motor y oráculo', () => {
  it('un lote pequeño no presenta diferencias de contenido y la cadena de auditoría es íntegra', () => {
    for (const over of [{}, { differencing: true }, { legalHold: false, rules: 50 }, { rules: 8 }]) {
      const r = runLab(small(over));
      const c = contrastRuns(r.engine, r.oracle);
      expect(c.compared).toBe(r.events);
      expect(c.discrepancyCount, JSON.stringify(c.discrepancies.slice(0, 3))).toBe(0);
      expect(summarizeLab(r.engine, 24).chainValid).toBe(true);
    }
  });
  it('mezcla resultados distintos (no es un lote trivial)', () => {
    const s = summarizeLab(runLab(small()).engine, 24);
    expect(s.byOutcome.DENY).toBeGreaterThan(0);
    expect(s.byOutcome['PERMIT+O']).toBeGreaterThan(0);
  });
});

describe('casos del capítulo 16 contra el oráculo', () => {
  const run = runScript(CH16_SCRIPT);
  const oracle = oracleForScript(CH16_SCRIPT);
  it('el oráculo y el motor coinciden en los doce casos', () => {
    for (const id of ['M01', 'M02', 'M03', 'M05', 'M08', 'M12', 'M16', 'M21', 'M24', 'M13a', 'M14', 'M22b']) {
      const t = caseTruth(run, oracle, id);
      expect(t.agree, `${id}: ${JSON.stringify(t.discrepancies)}`).toBe(true);
    }
  });
  it('corrige la predicción contra el oráculo', () => {
    const t = caseTruth(run, oracle, 'M01');
    const right = { outcome: t.reference.outcome, principal: t.reference.principal, kinds: [...t.reference.kinds] };
    expect(scorePrediction(right, t).all).toBe(true);
    expect(scorePrediction({ ...right, outcome: 'DENY' }, t).outcome).toBe(false);
    expect(scorePrediction({ ...right, kinds: [] }, t).kinds).toBe(false);
    expect(scorePrediction({ outcome: null, principal: null, kinds: [] }, t).answered).toBe(false);
  });
});

describe('actividades por rol', () => {
  it('1 · cola: el Owner aprueba lo válido y la autoaprobación se rechaza', () => {
    const owner = runQueue('U-OWN');
    const eng = runQueue('U-ENG');
    expect(owner.rows.every((r) => r.agree)).toBe(true);
    expect(owner.rows.some((r) => r.shouldApprove)).toBe(true);
    expect(eng.rows.every((r) => !r.shouldApprove)).toBe(true);
    const all = Object.fromEntries(owner.rows.map((r) => [r.id, r.shouldApprove ? 'approve' : 'deny'] as const));
    expect(scoreQueue(owner, all)).toEqual({ answered: QUEUE_DRAFTS.length, correct: QUEUE_DRAFTS.length, total: QUEUE_DRAFTS.length });
  });
  it('2 · excepción: acotada se acepta y vence; anular una prohibición estructural se rechaza (I13)', () => {
    const ok = runException({ subject: 'U-ANA', columns: ['cliente', 'ciudad'], from: 10, to: 15, overrides: [] });
    expect(ok.accepted).toBe(true);
    expect(ok.bounded).toBe(true);
    expect(ok.approval.agree).toBe(true);
    const structural = runException({ subject: 'U-ANA', columns: ['cliente', 'ciudad'], from: 10, to: 15, overrides: [DENY_RULES.find((r) => r.structural)!.id] });
    expect(structural.structuralOverrides).toHaveLength(1);
    expect(structural.accepted).toBe(false);
    expect(structural.rejectedAsStructural).toBe(true);
    expect(structural.approval.agree).toBe(true);
    const garbage = runException({ subject: 'x', columns: ['zzz'], from: Number.NaN, to: -5, overrides: ['nada'] });
    expect(garbage.probes.length === 0 || garbage.probes.length === 3).toBe(true);
  });
  it('3 · atacante: con v1 se reconstruye un titular; con v2 se bloquea', () => {
    const r = runAttack('sin-cali');
    expect(r.v1.reconstructed).toBe(true);
    expect(r.v2.reconstructed).toBe(false);
    expect(r.v2.blockedBy).not.toBeNull();
    expect(r.v1.agree && r.v2.agree).toBe(true);
    for (const p of ATTACK_PAIRS) expect(runAttack(p.id).v2.reconstructed).toBe(false);
  });
  it('4 · comité: el impacto sale del análisis y coincide con el oráculo', () => {
    const r = runCommittee();
    expect(r.rows.length).toBeGreaterThan(0);
    expect(r.rows.every((x) => x.agree)).toBe(true);
    expect(r.pastDecisionsUnchanged).toBe(true);
    const all = Object.fromEntries(r.rows.map((x) => [x.consumer, x.kind] as const));
    expect(scoreCommittee(r, all).correct).toBe(r.rows.length);
  });
  it('5 · auditor: cada expediente oculta lo que dice y el sano no tiene hallazgos', () => {
    for (const f of AUDIT_FILES) {
      const r = runAuditFile(f.id);
      expect(scoreAudit(f.id, f.hidden ?? 'none')).toBe(true);
      expect(scoreAudit(f.id, f.hidden === null ? 'unauthorized-access' : 'none')).toBe(false);
      if (f.hidden === null) expect(r.findings).toHaveLength(0);
    }
    expect(AUDIT_FILES.filter((f) => f.hidden !== null).length).toBeGreaterThanOrEqual(4);
  });
});
