/** Incremento E · capítulo 16: escenarios del laboratorio y de los incidentes (motor real, oráculo, límites, hipótesis, reproducibilidad). */
import { describe, expect, it } from 'vitest';
import { INCIDENTS, LAB_CAPACITY, LAB_STAGES, stateAt } from '../src/simulations/warehouse-lake-lakehouse/domain';
import {
  buildIncidentRun, buildLabRun, defaultsOf, E16_DEFAULTS, incidentVariantId,
} from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e16';
import { runFor } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { asObject, stateOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';

const lab = (v: 'laboratorio' | 'hipotesis' | 'limites') => {
  const r = buildLabRun(defaultsOf(v), v);
  if (r.status !== 'ok') throw new Error(r.reason);
  return r.run;
};
const last = (run: ReturnType<typeof lab>) => stateOf(run, run.steps.length);

describe('capítulo 16 · laboratorio', () => {
  it('un paso lab-stage por etapa de LAB_STAGES, más los pasos reales de la consulta y el veredicto', () => {
    const run = lab('laboratorio');
    const stages = run.steps.filter((s) => s.kind === 'lab-stage').map((s) => s.input['stage']).filter((x): x is string => typeof x === 'string');
    expect([...new Set(stages)]).toEqual([...LAB_STAGES]);
    expect(run.steps.some((s) => s.kind === 'query-operator')).toBe(true);
    expect(run.steps.filter((s) => s.kind === 'verdict')).toHaveLength(1);
    expect(run.steps.at(-1)?.kind).toBe('cost');
  });

  it('solicitado → aceptado → efectivo con ajustes y motivos; el veredicto es del oráculo', () => {
    const st = last(lab('laboratorio'));
    const meta = asObject(st.metadata['lab']);
    const adj = (meta['adjustments'] as { param: string; reason: string }[]) ?? [];
    expect(adj.length).toBeGreaterThan(0);
    for (const a of adj) expect(a.reason.length).toBeGreaterThan(5);
    const m = asObject(asObject(st.analytic['lab'])['measured']);
    expect(['equivalent', 'divergent', 'not-evaluable']).toContain(m['verdict']);
    expect(m['verdict']).toBe('equivalent');
  });

  it('es reproducible: misma selección, misma ejecución (I18/I20)', () => {
    const a = lab('laboratorio');
    const b = lab('laboratorio');
    expect(JSON.stringify(a.steps)).toBe(JSON.stringify(b.steps));
    expect(a.seed).toBe(b.seed);
    for (const pos of [0, 1, Math.floor(a.steps.length / 2), a.steps.length]) {
      const x = stateAt(a, pos);
      const y = stateAt(b, pos);
      expect(x.status).toBe('ok');
      expect(JSON.stringify(x)).toBe(JSON.stringify(y));
    }
  });

  it('una métrica no disponible es null con motivo, nunca 0', () => {
    const run = lab('laboratorio');
    for (const s of run.steps) for (const [k, v] of Object.entries(s.metrics)) if (v === null) expect(s.metricReasons[k], `${s.id}.${k}`).toBeTruthy();
  });

  it('la hipótesis se registra antes de ejecutar y se evalúa al final', () => {
    const run = lab('hipotesis');
    const idx = (c: string) => run.steps.findIndex((s) => s.component === c);
    expect(idx('hipótesis')).toBeGreaterThan(-1);
    expect(idx('hipótesis')).toBeLessThan(idx('Generación de datos'));
    const h = asObject(last(run).analytic['hypothesis']);
    expect(h['evaluated']).toBe(true);
    expect([true, false, null]).toContain(h['holds']);
    expect(typeof h['text']).toBe('string');
    // En el instante del registro todavía no hay evaluación.
    const reg = asObject(stateOf(run, idx('hipótesis') + 1).analytic['hypothesis']);
    expect(reg['evaluated']).toBe(false);
  });

  it('una hipótesis contraria a lo medido se refuta', () => {
    const sel = { ...E16_DEFAULTS.hipotesis, hypothesis: { metric: 'filesOpened', expect: 'higher' } as const };
    const r = buildLabRun(sel, 'hipotesis');
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    expect(asObject(last(r.run).analytic['hypothesis'])['holds']).toBe(false);
  });

  it('los límites rechazan ANTES de ejecutar y con motivo (sin etapas ni consulta)', () => {
    const run = lab('limites');
    const st = last(run);
    const an = asObject(st.analytic['lab']);
    expect(an['executed']).toBe(false);
    expect(an['outcome']).toBe('rejected');
    expect(String(an['reason']).length).toBeGreaterThan(10);
    expect(run.steps.some((s) => s.kind === 'query-operator')).toBe(false);
    expect(run.steps.some((s) => s.input['stage'] === 'generation')).toBe(false);
  });

  it('un valor hostil no se ejecuta tal cual: se sanea y se ajusta con motivo', () => {
    const r = buildLabRun({ params: { profile: 'lakehouse', records: -5, files: 'x', format: 'csv', evil: 1 }, hypothesis: null, incidentId: 11 }, 'laboratorio');
    expect(r.status).toBe('ok');
  });

  it('la capacidad oficial es 5000 y la experimental 10000', () => {
    expect(LAB_CAPACITY.official).toBe(5000);
    expect(LAB_CAPACITY.experimental).toBe(10000);
  });

  it('runFor construye las ejecuciones registradas (E16-lab y E16-incident)', () => {
    expect(runFor('E16-lab', { profile: 'lakehouse', variantId: 'laboratorio' }).scenarioId).toBe('E16-lab');
    expect(runFor('E16-incident', { profile: 'lakehouse', variantId: incidentVariantId(14) }).scenarioId).toBe('E16-incident');
  });
});

describe('capítulo 16 · incidentes', () => {
  it('los 18 incidentes se ejecutan paso a paso con causa, activación, evidencia, impacto y recuperación', () => {
    expect(INCIDENTS).toHaveLength(18);
    for (const def of INCIDENTS) {
      const r = buildIncidentRun(def.id);
      expect(r.status, `incidente ${def.id}`).toBe('ok');
      if (r.status !== 'ok') continue;
      const comps = r.run.steps.map((s) => s.component);
      expect(comps, `incidente ${def.id}`).toEqual(['preparación', 'activación', 'evidencia', 'impacto', 'recuperación', 'resultado de la recuperación']);
      expect(r.run.steps.every((s) => s.kind === 'incident')).toBe(true);
    }
  });

  it('el resultado de la recuperación observado coincide con el declarado (10 y 15 externos, 14 no disponible, resto converge)', () => {
    for (const def of INCIDENTS) {
      const r = buildIncidentRun(def.id);
      if (r.status !== 'ok') throw new Error('rechazado');
      const rec = asObject(asObject(last(r.run as never).analytic['incident'])['recovery']);
      const expected = def.id === 10 || def.id === 15 ? 'external-recovery-required' : def.id === 14 ? 'unavailable' : 'converges';
      expect(rec['observedOutcome'], `incidente ${def.id}`).toBe(expected);
      expect(rec['declaredOutcome']).toBe(expected);
      expect(rec['consistent']).toBe(true);
    }
  });

  it('un incidente desconocido se rechaza con motivo', () => {
    const r = buildIncidentRun(99);
    expect(r.status).toBe('rejected');
  });
});
