import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { GovernanceView } from '../src/simulations/change-data-capture/components/views/l5/GovernanceView';
import { LabView } from '../src/simulations/change-data-capture/components/views/l5/LabView';
import { ReconMatrixView } from '../src/simulations/change-data-capture/components/views/l5/ReconMatrixView';
import { CH15_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch15';
import { chapterById, stagesOf, variantsOf } from '../src/simulations/change-data-capture/content/chapters';
import { STAGE_VIEWS } from '../src/simulations/change-data-capture/components/views';
import { MetricsPanel } from '../src/simulations/change-data-capture/components/MetricsPanel';
import { concealedKeys, questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { LISTINGS } from '../src/simulations/change-data-capture/domain/code';
import { LAB_DEFAULTS, metricsAt } from '../src/simulations/change-data-capture/domain';
import {
  categoriesPresent, METRIC_DOCS, RESPONSIBILITIES, ROLE_LABEL, type L5Category,
} from '../src/simulations/change-data-capture/domain/l5-governance';
import {
  checkHypothesis, LAB_FIELDS, LAB_PRESETS, LAB_VOLUME_EXPERIMENTAL, LAB_VOLUME_OFFERED, labTable, resolveOffered, runLab, validateHypothesis, type LabHypothesis, type LabOutcome,
} from '../src/simulations/change-data-capture/domain/l5-lab';
import { afterPaint, useLab } from '../src/simulations/change-data-capture/state/lab';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { viewAt } from '../src/simulations/change-data-capture/state/view';

const NONE = new Set<string>();
const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const run = (p: Record<string, unknown>, experimental = false): LabOutcome => runLab(resolveOffered(p, experimental)) as LabOutcome;
const H: LabHypothesis = { statement: 'Espero que el destino coincida con el oráculo.', notEvaluable: false, divergences: 0, diffCOP: 0 };
const wait = async (cond: () => boolean, ms = 8000): Promise<void> => {
  const t0 = Date.now();
  while (!cond()) { if (Date.now() - t0 > ms) throw new Error('tiempo agotado'); await new Promise((r) => setTimeout(r, 5)); }
};

describe('L5 · laboratorio: solicitado → aceptado → efectivo con motivos', () => {
  it('sin entrada no hay ajustes y los tres valores coinciden con los defectos', () => {
    const r = resolveOffered(undefined, false);
    expect(r.status).toBe('ok');
    expect(r.accepted).toEqual(LAB_DEFAULTS);
    expect(r.effective).toEqual(LAB_DEFAULTS);
    expect(r.adjustments).toEqual([]);
    expect(r.experimentalVolume).toBe(false);
  });

  it('cada campo del formulario corresponde a un parámetro de D.14 y viceversa', () => {
    const keys = LAB_FIELDS.map((f) => f.key).sort();
    expect(keys).toEqual(Object.keys(LAB_DEFAULTS).sort());
  });

  it('valida tipos, redondeo y límites con motivo en la etapa «aceptado»', () => {
    const r = resolveOffered({ txSize: 2.6, abortPct: -4, resolutionMs: 999_999, seed: Number.NaN, applyPolicy: 'otra' }, false);
    expect(r.status).toBe('normalized');
    expect(r.accepted).toMatchObject({ txSize: 3, abortPct: 0, resolutionMs: 60_000, seed: LAB_DEFAULTS.seed, applyPolicy: 'versioned-upsert' });
    const by = Object.fromEntries(r.adjustments.map((a) => [a.param, a]));
    expect(by.txSize.reason).toMatch(/redondea/);
    expect(by.abortPct.reason).toMatch(/rango/);
    expect(by.resolutionMs.reason).toMatch(/rango/);
    expect(by.seed.reason).toMatch(/no numérico/);
    expect(by.applyPolicy.reason).toMatch(/no admitido/);
  });

  it('porcentajes que no suman 100 se aceptan y se reescalan al hacerlos efectivos', () => {
    const r = resolveOffered({ insertPct: 50, updatePct: 30, deletePct: 10 }, false);
    expect(r.accepted).toMatchObject({ insertPct: 50, updatePct: 30, deletePct: 10 });
    expect(r.effective).toMatchObject({ insertPct: 56, updatePct: 33, deletePct: 11 });
    const eff = r.adjustments.find((a) => a.stage === 'effective');
    expect(eff?.reason).toMatch(/reescalan/);
    const row = labTable(r).find((x) => x.key === 'insertPct')!;
    expect(row.requested).toBe('50');
    expect(row.accepted).toContain('50');
    expect(row.effective).toContain('56');
    expect(row.adjusted).toBe(true);
  });

  it('rechaza combinaciones incompatibles con motivo y no ejecuta', () => {
    const none = resolveOffered({ insertPct: 0, updatePct: 0, deletePct: 0 }, false);
    expect(none.status).toBe('rejected');
    expect(none.reasons.join(' ')).toMatch(/sumar más de 0/);
    const del = resolveOffered({ initialRecords: 0, deletePct: 50 }, false);
    expect(del.status).toBe('rejected');
    expect(del.reasons.join(' ')).toMatch(/sin filas iniciales/);
    expect(runLab(del)).toBeNull();
    expect(labTable(del).every((r) => r.accepted === '—' && r.effective === '—')).toBe(true);
  });

  it('acota provisionalmente el volumen a 5.000 y lo admite como experimental hasta 10.000', () => {
    expect(LAB_VOLUME_OFFERED).toBe(5000);
    expect(LAB_VOLUME_EXPERIMENTAL).toBe(10_000);
    const r = resolveOffered({ operations: 8000, initialRecords: 6000 }, false);
    expect(r.accepted).toMatchObject({ operations: 5000, initialRecords: 5000 });
    expect(r.requested).toMatchObject({ operations: 8000, initialRecords: 6000 });
    expect(r.experimentalVolume).toBe(false);
    expect(r.adjustments.filter((a) => a.param === 'operations')[0].reason).toMatch(/acotado provisionalmente/);
    const e = resolveOffered({ operations: 8000 }, true);
    expect(e.accepted?.operations).toBe(8000);
    expect(e.experimentalVolume).toBe(true);
    expect(e.warnings.join(' ')).toMatch(/experimental/);
    // el máximo del motor sigue vigente
    expect(resolveOffered({ operations: 99_999 }, true).accepted?.operations).toBe(10_000);
  });

  it('avisa de combinaciones triviales y de parámetros que la estrategia ignora', () => {
    expect(resolveOffered({ abortPct: 100 }, false).warnings.join(' ')).toMatch(/ROLLBACK/);
    const r = resolveOffered({ strategy: 'incremental', duplicatePct: 20 }, false);
    expect(r.adjustments.some((a) => a.stage === 'effective' && /solo el CDC basado en log/.test(a.reason))).toBe(true);
  });
});

describe('L5 · laboratorio: ejecución, oráculo y semilla', () => {
  it('es determinista por semilla y mide el guion generado', () => {
    const a = run({ operations: 60, initialRecords: 15, seed: 7 });
    const b = run({ operations: 60, initialRecords: 15, seed: 7 });
    const c = run({ operations: 60, initialRecords: 15, seed: 8 });
    expect(JSON.stringify(a.metrics)).toBe(JSON.stringify(b.metrics));
    expect(JSON.stringify(a.profile)).toBe(JSON.stringify(b.profile));
    expect(JSON.stringify(a.profile)).not.toBe(JSON.stringify(c.profile));
    expect(a.profile.statements).toBe(60);
    const row = labTable(a.resolution, a.profile).find((x) => x.key === 'operations')!;
    expect(row.measured).toBe('60 sentencias');
  });

  it('CDC correcto converge al oráculo y la comparación independiente coincide con el motor', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const o = run({ operations: 80, initialRecords: 12, seed, abortPct: 20, txSize: 4 });
      expect(o.recon.verdict, `semilla ${seed}`).toBe('evaluated');
      expect(o.recon.counts).toMatchObject({ missing: 0, extra: 0, different: 0, duplicate: 0 });
      expect(o.recon.aggregates?.diffCOP).toBe(0);
      expect(o.agree).toBe(true);
      expect(o.oracle?.converged).toBe(true);
    }
  });

  it('las divergencias del motor coinciden con las del oráculo en configuraciones con fallos', () => {
    const cases: Record<string, unknown>[] = [
      { operations: 80, initialRecords: 15, duplicatePct: 30, applyPolicy: 'append', seed: 3 },
      { operations: 80, initialRecords: 15, duplicatePct: 30, reorderPct: 30, applyPolicy: 'blind-upsert', seed: 4 },
      { operations: 80, initialRecords: 15, strategy: 'incremental', deletePct: 40, insertPct: 30, updatePct: 30, seed: 5 },
      { operations: 80, initialRecords: 15, strategy: 'full-load', seed: 6 },
      { operations: 80, initialRecords: 15, schemaCompat: 'incompatible-naive', seed: 7 },
    ];
    for (const c of cases) {
      const o = run(c);
      expect(o.recon.verdict, JSON.stringify(c)).toBe('evaluated');
      expect(o.agree, `${JSON.stringify(c)}: ${o.disagreements.join('; ')}`).toBe(true);
    }
    const dup = run(cases[0]);
    expect(dup.recon.counts!.duplicate).toBeGreaterThan(0);
  });

  it('un consumidor estricto ante un esquema incompatible deja la reconciliación no evaluable y las métricas en null con motivo', () => {
    const o = run({ operations: 100, initialRecords: 20, schemaCompat: 'incompatible-strict', seed: 1 });
    expect(o.recon.verdict).toBe('not-evaluable');
    expect(o.recon.counts).toBeNull();
    expect(o.agree).toBeNull();
    for (const id of ['reconcile.divergences', 'reconcile.diffCOP', 'reconcile.missing']) {
      const m = o.metrics.find((x) => x.id === id)!;
      expect(m.value, id).toBeNull();
      expect(m.reason, id).toBeTruthy();
    }
  });

  it('ejecuta 100 y 5.000 operaciones sin error', () => {
    const small = run({ operations: 100, initialRecords: 20 });
    expect(small.operationsApplied).toBeGreaterThan(0);
    const big = run({ operations: 5000, initialRecords: 200 });
    expect(big.profile.statements).toBe(5000);
    expect(big.recon.verdict).toBe('evaluated');
    expect(big.agree).toBe(true);
  }, 30_000);
});

describe('L5 · hipótesis registrada y comparada', () => {
  it('valida el enunciado y las cifras', () => {
    expect(validateHypothesis(H).valid).toBe(true);
    expect(validateHypothesis({ ...H, statement: 'corto' }).valid).toBe(false);
    expect(validateHypothesis({ ...H, statement: 'x'.repeat(301) }).valid).toBe(false);
    expect(validateHypothesis({ ...H, divergences: -1 }).valid).toBe(false);
    expect(validateHypothesis({ ...H, divergences: 1.5 }).valid).toBe(false);
    expect(validateHypothesis({ ...H, diffCOP: Number.NaN }).valid).toBe(false);
    expect(validateHypothesis({ ...H, notEvaluable: 'sí' }).valid).toBe(false);
    expect(validateHypothesis(null).valid).toBe(false);
  });

  it('compara con las métricas y la reconciliación: acierto, error y no evaluable', () => {
    const ok = run({ operations: 60, initialRecords: 10 });
    expect(checkHypothesis(H, ok).allOk).toBe(true);
    const wrong = checkHypothesis({ ...H, divergences: 2, diffCOP: 500 }, ok);
    expect(wrong.allOk).toBe(false);
    expect(wrong.rows.find((r) => r.id === 'divergences')?.ok).toBe(false);

    const strict = run({ operations: 60, initialRecords: 10, schemaCompat: 'incompatible-strict' });
    const zero = checkHypothesis(H, strict);
    expect(zero.rows.find((r) => r.id === 'verdict')?.ok).toBe(false);
    expect(zero.rows.find((r) => r.id === 'divergences')?.ok).toBe(false);
    expect(zero.rows.find((r) => r.id === 'divergences')?.observed?.value).toBeNull();
    expect(checkHypothesis({ ...H, notEvaluable: true }, strict).allOk).toBe(true);

    const dup = run({ ...(LAB_PRESETS.find((p) => p.id === 'append-duplicados')!.params) });
    const predicted = dup.metrics.find((m) => m.id === 'reconcile.divergences')!.value as number;
    const cop = dup.metrics.find((m) => m.id === 'reconcile.diffCOP')!.value as number;
    expect(predicted).toBeGreaterThan(0);
    expect(checkHypothesis({ ...H, divergences: predicted, diffCOP: cop }, dup).allOk).toBe(true);
  });

  it('todos los presets se ejecutan y los de fallo producen la categoría que anuncian', () => {
    const by = Object.fromEntries(LAB_PRESETS.filter((p) => p.id !== 'volumen-5000').map((p) => [p.id, run(p.params as Record<string, unknown>)]));
    expect(by['cdc-correcto'].recon.counts?.missing).toBe(0);
    expect(by['append-duplicados'].recon.counts?.duplicate).toBeGreaterThan(0);
    expect(by['incremental-por-cursor'].recon.aggregates?.diffCOP).not.toBe(0);
    expect(by['esquema-estricto'].recon.verdict).toBe('not-evaluable');
  });
});

describe('L5 · estado del laboratorio', () => {
  beforeEach(() => useLab.getState().reset());

  it('no ejecuta sin hipótesis y congela parámetros e hipótesis al registrarla', () => {
    const s = useLab.getState();
    s.setParam('operations', 40);
    s.execute();
    expect(useLab.getState().running).toBe(false);
    expect(useLab.getState().outcome).toBeNull();
    expect(useLab.getState().registerHypothesis({ ...H, statement: 'corta' })).toBe(false);
    expect(useLab.getState().hypothesisErrors.length).toBeGreaterThan(0);
    expect(useLab.getState().registerHypothesis(H)).toBe(true);
    useLab.getState().setParam('operations', 99);
    expect(useLab.getState().draft.operations).toBe(40);
    expect(useLab.getState().registerHypothesis({ ...H, statement: 'otra hipótesis distinta' })).toBe(false);
    expect(useLab.getState().hypothesis?.statement).toBe(H.statement);
  });

  it('rechaza registrar con parámetros rechazados', () => {
    const s = useLab.getState();
    s.setParam('initialRecords', 0);
    s.setParam('deletePct', 50);
    expect(useLab.getState().registerHypothesis(H)).toBe(false);
    expect(useLab.getState().hypothesisErrors.join(' ')).toMatch(/sin filas iniciales/);
  });

  it('ejecuta de forma diferida (running) y deja el estado limpio en try/finally', async () => {
    const s = useLab.getState();
    s.applyPreset('cdc-correcto');
    expect(useLab.getState().registerHypothesis(H)).toBe(true);
    useLab.getState().execute();
    expect(useLab.getState().running).toBe(true);
    expect(useLab.getState().outcome).toBeNull();
    await wait(() => !useLab.getState().running);
    const st = useLab.getState();
    expect(st.error).toBeNull();
    expect(st.outcome?.recon.verdict).toBe('evaluated');
    expect(st.check?.allOk).toBe(true);
    // un segundo execute no recalcula
    const first = st.outcome;
    useLab.getState().execute();
    expect(useLab.getState().outcome).toBe(first);
  });

  it('«Nuevo experimento» durante el cálculo descarta su resultado', async () => {
    useLab.getState().applyPreset('cdc-correcto');
    useLab.getState().registerHypothesis(H);
    useLab.getState().execute();
    useLab.getState().reset();
    await new Promise((r) => setTimeout(r, 200));
    const st = useLab.getState();
    expect(st.outcome).toBeNull();
    expect(st.running).toBe(false);
    expect(st.hypothesis).toBeNull();
  });

  it('afterPaint ejecuta una vez aunque no haya requestAnimationFrame', async () => {
    let n = 0;
    afterPaint(() => { n++; });
    await new Promise((r) => setTimeout(r, 150));
    expect(n).toBe(1);
  });
});

describe('L5 · gobernanza y métricas', () => {
  it('cada categoría tiene responsable, acción y evidencia, y los roles son los tres declarados', () => {
    const cats: L5Category[] = ['match', 'missing', 'extra', 'different', 'duplicate', 'pending', 'not-evaluable'];
    for (const c of cats) {
      const r = RESPONSIBILITIES[c];
      expect(r.action.length, c).toBeGreaterThan(20);
      expect(r.evidence.length, c).toBeGreaterThan(0);
      if (r.decides) expect(Object.keys(ROLE_LABEL)).toContain(r.decides);
    }
    expect(new Set(Object.values(RESPONSIBILITIES).map((r) => r.decides).filter(Boolean))).toEqual(new Set(['platform', 'steward', 'source-owner']));
    expect(RESPONSIBILITIES.pending.decides).toBeNull();
    expect(categoriesPresent(null)).toEqual(['not-evaluable']);
  });

  it('toda métrica que emite el motor tiene definición, y la unidad y el alcance salen del motor', () => {
    const r = runVariant(CH15_VARIANTS[0]);
    const ids = metricsAt(r.primary.run, r.primary.run.operations.length).map((m) => m.id);
    const documented = new Set(METRIC_DOCS.map((d) => d.id));
    for (const id of ids) expect(documented.has(id), id).toBe(true);
  });
});

describe('L5 · capítulo 15: categorías por variante, derivadas del motor', () => {
  const f = (i: number, id: string) => runVariant(CH15_VARIANTS[i]).facts.strategies.find((s) => s.id === id)!;

  it('incremental sin borrados: una clave sobra y la diferencia es su importe; CDC coincide', () => {
    const inc = f(0, 'incremental');
    expect(inc.counts).toMatchObject({ extra: 1, missing: 0, different: 0, duplicate: 0 });
    expect(inc.keysByStatus.extra).toEqual(['T003']);
    expect(inc.diffCOP).toBe(75000);
    expect(f(0, 'cdc').counts).toMatchObject({ extra: 0, different: 0 });
  });
  it('edición manual: una clave distinta con diferencia negativa', () => {
    const m = f(1, 'cdc');
    expect(m.keysByStatus.different).toEqual(['T002']);
    expect(m.diffCOP!).toBeLessThan(0);
  });
  it('append duplicado: claves duplicadas con append y ninguna con escritura versionada', () => {
    expect(f(2, 'append').counts!.duplicate).toBeGreaterThan(0);
    expect(f(2, 'append').diffCOP!).toBeGreaterThan(0);
    expect(f(2, 'versioned').counts).toMatchObject({ duplicate: 0, different: 0, missing: 0, extra: 0 });
    expect(f(2, 'versioned').diffCOP).toBe(0);
  });
  it('bloqueo por esquema: el estricto no es evaluable (sin conteo ni diferencia) y el tolerante sí', () => {
    const s = f(3, 'strict');
    expect(s.counts).toBeNull();
    expect(s.diffCOP).toBeNull();
    expect(f(3, 'tolerant').counts).not.toBeNull();
  });
  it('la conclusión del capítulo menciona las cifras del motor y nunca informa «no evaluable» como 0', () => {
    const ch = chapterById(15);
    const texts = CH15_VARIANTS.map((v) => ch.conclusion(runVariant(v).facts));
    expect(texts[0]).toContain('+75.000');
    expect(texts[3]).toMatch(/no es evaluable/);
    expect(texts[3]).toMatch(/no equivale a 0/);
  });
});

describe('L5 · vistas y candado', () => {
  const ch15 = chapterById(15);
  const lock = (id: string) => ({ locked: true, hidden: concealedKeys(15, true), id });

  it('la matriz y la gobernanza muestran categoría, diferencia y responsables sin candado', () => {
    const view = viewAt(ch15, 'inc-sin-borrados', runVariant(CH15_VARIANTS[0]).primary.run.operations.length);
    const m = html(createElement(ReconMatrixView, { view, hidden: NONE, locked: false, reducedMotion: true }));
    expect(m).toContain('data-testid="recon-details"');
    expect(m).toContain('T003');
    expect(m).toContain('+75.000');
    const g = html(createElement(GovernanceView, { view, hidden: NONE, locked: false, reducedMotion: true }));
    expect(g).toContain(ROLE_LABEL.steward);
    expect(g).toContain('data-testid="gov-incremental-extra"');
    expect(g).toContain('Definición');
  });

  it('bajo el candado no se muestra ninguna categoría ni diferencia derivada del veredicto', () => {
    const view = viewAt(ch15, 'inc-sin-borrados', runVariant(CH15_VARIANTS[0]).primary.run.operations.length);
    const { hidden } = lock('x');
    const m = html(createElement(ReconMatrixView, { view, hidden, locked: true, reducedMotion: true }));
    const g = html(createElement(GovernanceView, { view, hidden, locked: true, reducedMotion: true }));
    for (const s of [m, g]) { expect(s).not.toContain('+75.000'); expect(s).not.toContain('sobra en destino'); }
    expect(g).toContain('data-testid="gov-hidden"');
    expect(m).toContain('data-testid="recon-details-hidden"');
  });

  it('el laboratorio muestra sus resultados con el candado y lo declara', () => {
    const view = viewAt(chapterById(16), 'referencia', 0);
    const out = html(createElement(LabView, { view, hidden: concealedKeys(16, true), locked: true, reducedMotion: true }));
    expect(out).toContain('data-testid="lab-active-note"');
    expect(out).toContain('data-testid="lab-params"');
    expect(out).toContain('data-testid="lab-run"');
  });
});

describe('L5 · candado: ninguna vista de L5 deja ver la respuesta de sus preguntas', () => {
  for (const id of [15, 16]) {
    it(`capítulo ${id}: cada pregunta tiene evidencia, revela y leaks, y los leaks no aparecen bajo el candado`, () => {
      const c = chapterById(id);
      const qs = questionsOf(id);
      expect(qs.length).toBeGreaterThanOrEqual(2);
      const hidden = concealedKeys(id, true);
      for (const q of qs) {
        expect(q.evidence.length, q.id).toBeGreaterThan(0);
        expect(q.reveals.length, q.id).toBeGreaterThan(0);
        for (const v of variantsOf(c)) {
          const total = runVariant(v).primary.run.operations.length;
          for (const pos of [0, Math.floor(total / 2), total]) {
            const view = viewAt(c, v.id, pos);
            const shut = stagesOf(c).map((sid) => html(createElement(STAGE_VIEWS.find((x) => x.id === sid)!.Component, { view, hidden, locked: true, reducedMotion: true }))).join('|')
              + html(createElement(MetricsPanel, { view, hidden }));
            for (const leak of q.leaks) expect(shut, `${q.id}/${v.id}/${pos}: «${leak}»`).not.toContain(leak);
          }
        }
      }
    });
  }
});

describe('L5 · código ilustrativo', () => {
  it('los listados de L5 abren con el aviso, usan FULL OUTER JOIN y tienen ids de línea únicos', () => {
    for (const kind of ['recon-key', 'lab']) {
      const l = LISTINGS[kind];
      expect(l, kind).toBeDefined();
      expect(l.lines[0].text).toContain('Ilustrativo; no es una configuración ejecutable de PostgreSQL ni de Debezium');
      expect(new Set(l.lines.map((x) => x.id)).size).toBe(l.lines.length);
    }
    expect(LISTINGS['recon-key'].lines.some((x) => /FULL OUTER JOIN/.test(x.text))).toBe(true);
    expect(LISTINGS['recon-key'].dialect).toMatch(/PostgreSQL/);
    expect(LISTINGS.lab.lines.some((x) => /tras_pintar_un_fotograma/.test(x.text))).toBe(true);
  });
});
