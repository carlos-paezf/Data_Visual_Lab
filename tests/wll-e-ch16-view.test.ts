/** Incremento E · capítulo 16: espacio de trabajo del laboratorio (vista con y sin candado) y ejecución desde la interfaz sin bloquear. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { LabWorkspace } from '../src/simulations/warehouse-lake-lakehouse/components/lab/LabWorkspace';
import { STAGE_IDS } from '../src/simulations/warehouse-lake-lakehouse/content/stages';
import { concealedKeys } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { playback, useWll } from '../src/simulations/warehouse-lake-lakehouse/state/store';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

const SEL = { profile: 'lakehouse', format: 'parquet', optimization: 'all' } as const;
const render = (variant: string, pos: number | 'end', hidden: ReadonlySet<string> = new Set(), lab?: Parameters<typeof buildView>[5]): string => {
  const probe = buildView(16, variant, 'lakehouse', SEL, 0, lab);
  const view = buildView(16, variant, 'lakehouse', SEL, pos === 'end' ? probe.total : pos, lab);
  return renderToStaticMarkup(createElement(LabWorkspace, { view, hidden, locked: hidden.size > 0, reducedMotion: true }));
};
const text = (m: string): string => m.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('capítulo 16 · espacio de trabajo', () => {
  it('no es una 13.ª vista: el registro de vistas conserva exactamente 12', () => {
    expect(STAGE_IDS).toHaveLength(12);
  });

  it('rotula las capacidades oficial y experimental desde LAB_CAPACITY y declara los umbrales', () => {
    const h = render('laboratorio', 0);
    expect(h).toMatch(/data-testid="lab-capacity-official" data-value="5000"/);
    expect(h).toMatch(/data-testid="lab-capacity-experimental" data-value="10000"/);
    expect(text(h)).toContain('SIMULADOS');
    expect(h).toContain('data-testid="lab-run"');
  });

  it('antes de avanzar no hay ejecución; al final muestra flujo, etapas, resultado y métricas', () => {
    expect(render('laboratorio', 0)).toContain('Todavía no hay una ejecución');
    const h = render('laboratorio', 'end');
    expect(h).toContain('data-testid="lab-flow"');
    expect(h).toMatch(/data-testid="lab-reason-/);
    expect(h).toMatch(/data-testid="lab-verdict"[^>]*data-verdict="equivalent"|data-verdict="equivalent"[^>]*data-testid="lab-verdict"/);
    for (const s of ['generation', 'oracle', 'versioning']) expect(h).toMatch(new RegExp(`data-testid="lab-stage-${s}" data-done="true"`));
    expect(h).toContain('data-testid="lab-m-filesOpened"');
  });

  it('una métrica no disponible dice «no disponible» y nunca 0', () => {
    const h = render('laboratorio', 'end');
    const rows = [...h.matchAll(/<tr data-testid="lab-m-([A-Za-z]+)"([^>]*)>(.*?)<\/tr>/g)];
    expect(rows.length).toBeGreaterThan(8);
    for (const [, , attrs, body] of rows) if (/data-available="false"/.test(attrs)) expect(text(body)).toMatch(/no disponible/i);
  });

  it('hipótesis: registrada y evaluada (confirmada, refutada o no evaluable)', () => {
    const h = render('hipotesis', 'end');
    expect(h).toContain('data-testid="lab-hyp-registered"');
    expect(h).toMatch(/data-testid="lab-hyp-outcome" data-state="(confirmed|refuted|unknown)"/);
  });

  it('límites: rechazo con motivo y sin resultados', () => {
    const h = render('limites', 'end');
    expect(h).toContain('data-testid="lab-not-executed"');
    expect(h).toMatch(/data-testid="lab-estimate-state" data-state="rejected"/);
    expect(h).not.toContain('data-testid="lab-m-filesOpened"');
  });

  it('incidentes: selector de 18, evidencia observada y resultado de la recuperación', () => {
    const h = render('incidentes', 'end');
    expect(h).toContain('data-testid="incident-select"');
    expect((h.match(/<option /g) ?? []).length).toBe(18);
    expect(h).toMatch(/data-testid="inc-outcome" data-outcome="(converges|unavailable|external-recovery-required)"/);
    expect(h).toContain('data-testid="inc-limits"');
  });

  it('bajo el candado oculta resultados con <Masked /> y no filtra el veredicto ni las métricas', () => {
    const hidden = concealedKeys(16, true);
    const h = render('laboratorio', 'end', hidden);
    expect((h.match(/data-masked="true"/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(h).not.toContain('data-testid="lab-m-filesOpened"');
    expect(h).not.toContain('data-verdict=');
    expect(h).toContain('data-testid="lab-form"'); // el formulario es la evidencia: nunca se oculta
    const inc = render('incidentes', 'end', hidden);
    expect(inc).not.toContain('data-testid="inc-outcome"');
  });
});

describe('capítulo 16 · laboratorio desde la interfaz', () => {
  beforeEach(() => {
    useWll.getState().setChapter(16);
    useWll.getState().setVariant('laboratorio');
  });

  it('editar el formulario NO ejecuta: la ejecución vigente no cambia hasta pulsar «Ejecutar»', () => {
    const before = playback.getSnapshot();
    const stepsBefore = useWll.getState().lab;
    useWll.getState().setLabDraft({ params: { records: 600, files: 8 } });
    expect(useWll.getState().lab).toBe(stepsBefore);
    expect(useWll.getState().labDraft.params['records']).toBe(600);
    expect(playback.getSnapshot().max).toBe(before.max);
    expect(useWll.getState().labRunning).toBe(false);
  });

  it('«Ejecutar» muestra «Ejecutando…» al instante, cede el hilo, calcula y salta al final', async () => {
    useWll.getState().setLabDraft({ params: { records: 600, files: 8 } });
    const t0 = performance.now();
    const p = useWll.getState().runLab();
    const sync = performance.now() - t0;
    expect(useWll.getState().labRunning).toBe(true);
    expect(sync).toBeLessThan(50); // no bloquea al pulsar: el cálculo ocurre después de ceder el hilo
    await p;
    const s = useWll.getState();
    expect(s.labRunning).toBe(false);
    expect(s.lab.params['records']).toBe(600);
    const snap = playback.getSnapshot();
    expect(snap.max).toBeGreaterThan(0);
    expect(snap.position).toBe(snap.max);
  });

  it('un experimento por encima del límite se rechaza con motivo y sin colgar la interfaz', async () => {
    useWll.getState().setLabDraft({ params: { records: 10000, versions: 20, concurrentWriters: 3 } });
    const t0 = performance.now();
    await useWll.getState().runLab();
    expect(performance.now() - t0).toBeLessThan(3000);
    const view = buildView(16, 'laboratorio', 'lakehouse', SEL, playback.getSnapshot().max, useWll.getState().lab);
    expect(view.focus.state.analytic['lab']).toMatchObject({ executed: false, outcome: 'rejected' });
  });

  it('una segunda pulsación durante la ejecución se ignora (sin ejecuciones superpuestas)', async () => {
    const a = useWll.getState().runLab();
    const b = useWll.getState().runLab();
    await Promise.all([a, b]);
    expect(useWll.getState().labRunning).toBe(false);
  });

  it('«Restablecer» vuelve al borrador y a la ejecución por defecto de la variante', () => {
    useWll.getState().setLabDraft({ params: { records: 999 } });
    useWll.getState().resetLab();
    expect(useWll.getState().labDraft.params['records']).not.toBe(999);
  });

  it('elegir incidente cambia la ejecución mostrada (1–18) y rechaza ids inválidos', () => {
    useWll.getState().setVariant('incidentes');
    expect(useWll.getState().setIncident(14)).toBe(true);
    expect(useWll.getState().setIncident(99)).toBe(false);
    expect(useWll.getState().setIncident(14)).toBe(false);
    expect(useWll.getState().lab.incidentId).toBe(14);
  });
});
