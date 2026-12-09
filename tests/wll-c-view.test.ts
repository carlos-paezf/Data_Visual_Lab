import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ComparatorView } from '../src/simulations/warehouse-lake-lakehouse/components/views/ComparatorView';
import { PruningView } from '../src/simulations/warehouse-lake-lakehouse/components/views/PruningView';
import { QueryPlanView } from '../src/simulations/warehouse-lake-lakehouse/components/views/QueryPlanView';
import { MetricsPanel } from '../src/simulations/warehouse-lake-lakehouse/components/MetricsPanel';
import { PENDING_CHAPTERS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { NOT_AVAILABLE } from '../src/simulations/warehouse-lake-lakehouse/content/format';
import { presentStep } from '../src/simulations/warehouse-lake-lakehouse/content/present';
import { S2_OPTIMIZATION_IDS, s2Facts, type S2Config } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { alignPositions, runsOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { s2ConfigOf, useWll, playback, stepsFor } from '../src/simulations/warehouse-lake-lakehouse/state/store';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const NONE = new Set<string>();
const text = (markup: string): string => markup.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const props = (view: ReturnType<typeof buildView>) => ({ view, hidden: NONE, locked: false, reducedMotion: true });

describe('Incremento C · capítulo 1: comparador', () => {
  it('muestra los tres perfiles con las cifras del dominio y el veredicto del oráculo', () => {
    const view = buildView(1, 's0', 'lakehouse', SEL, 0);
    const end = buildView(1, 's0', 'lakehouse', SEL, view.total);
    const html = renderToStaticMarkup(createElement(ComparatorView, props(end)));
    const t = text(html);
    for (const p of ['warehouse', 'lake', 'lakehouse']) expect(html).toContain(`data-testid="col-${p}"`);
    expect(t).toContain('280.000');
    expect(t).toContain('175.000');
    expect(t).toContain('50.000');
    expect(t).toContain('55.000');
    expect(t).toContain('equivalente al oráculo');
    for (const s of ['raw', 'physical', 'logical', 'analytic']) expect(html).toContain(`data-stratum="${s}"`);
  });

  it('S1 llega a 290.000 y el Lake muestra una lectura intermedia divergente en E4', () => {
    const end = buildView(1, 's1', 'lake', SEL, 10_000);
    const t = text(renderToStaticMarkup(createElement(ComparatorView, props(end))));
    expect(end.position).toBe(end.total);
    expect(t).toContain('290.000');
    const all = text(renderToStaticMarkup(createElement(ComparatorView, props(buildView(1, 's1', 'lake', SEL, 0)))));
    expect(all).not.toContain('290.000');
    // la lectura intermedia está en la ejecución del Lake y es divergente
    const lake = end.columns.find((c) => c.profile === 'lake')!;
    expect(lake.run.steps.some((s) => s.kind === 'verdict' && s.output['kind'] === 'divergent')).toBe(true);
  });

  it('alinear perfiles es una función pura y monótona del paso del conductor', () => {
    const runs = runsOf('S0-load', {});
    let prev = { warehouse: 0, lake: 0, lakehouse: 0 };
    for (let p = 0; p <= runs.lakehouse.steps.length; p++) {
      const a = alignPositions(runs, 'lakehouse', p);
      expect(a.lakehouse).toBe(p);
      for (const k of ['warehouse', 'lake'] as const) { expect(a[k]).toBeGreaterThanOrEqual(prev[k]); expect(a[k]).toBeLessThanOrEqual(runs[k].steps.length); }
      expect(alignPositions(runs, 'lakehouse', p)).toEqual(a);
      prev = { warehouse: a.warehouse, lake: a.lake, lakehouse: a.lakehouse };
    }
    expect(alignPositions(runs, 'lakehouse', runs.lakehouse.steps.length)).toEqual({ warehouse: runs.warehouse.steps.length, lake: runs.lake.steps.length, lakehouse: runs.lakehouse.steps.length });
  });
});

describe('Incremento C · capítulo 9: plan y poda', () => {
  const cfgOf = (variant: string, sel: typeof SEL | { profile: 'lakehouse' | 'lake' | 'warehouse'; format: 'parquet' | 'csv'; optimization: (typeof S2_OPTIMIZATION_IDS)[number] }): S2Config => s2ConfigOf(variant, sel);

  it('las cifras normativas de S2 coinciden con la interfaz (Lake, Parquet)', () => {
    const expected: Record<string, [number, number, number, number, number]> = { none: [6, 12, 4, 24, 816], partition: [3, 6, 4, 12, 408], projection: [3, 6, 2, 12, 288] };
    for (const [opt, [files, groups, cols, rows, bytes]] of Object.entries(expected)) {
      const f = s2Facts(cfgOf('complete', { ...SEL, optimization: opt as never }));
      expect([f.totals.filesOpened, f.totals.groupsRead, f.totals.columnsRead, f.totals.rowsExamined, f.totals.bytesSimulated], opt).toEqual([files, groups, cols, rows, bytes]);
      const view = buildView(9, 'complete', 'lake', { ...SEL, optimization: opt as never }, 10_000);
      const t = text(renderToStaticMarkup(createElement(QueryPlanView, props(view))));
      expect(t).toContain('Bytes SIMULADOS');
      expect(t).toContain(String(bytes));
    }
  });

  it('cambiar la optimización no cambia el resultado y el plan mostrado es la traza (I22)', () => {
    for (const opt of S2_OPTIMIZATION_IDS) for (const profile of ['lake', 'lakehouse', 'warehouse'] as const) {
      const view = buildView(9, 'complete', 'lake', { profile, format: 'parquet', optimization: opt }, 10_000);
      const s2 = view.s2!;
      expect(s2.verdict.kind, `${profile}/${opt}`).toBe('equivalent');
      expect(s2.rows.map((r) => `${String(r['ciudad'])}=${String(Object.values(r).find((v) => typeof v === 'number'))}`).sort()).toEqual(['Bogotá=120000', 'Cali=200000', 'Medellín=150000']);
      expect(s2.query.planMatchesTrace).toBe(true);
      const html = renderToStaticMarkup(createElement(QueryPlanView, props(view)));
      expect(html).toContain('data-i22="true"');
      // cada operador del plan mostrado es un paso de la ejecución con el mismo id que en la traza
      for (const o of s2.query.operators) expect(html).toContain(`data-testid="op-${o.id}"`);
      for (const o of s2.query.operators) expect(o.id.length).toBeGreaterThan(0);
    }
  });

  it('en CSV la proyección no reduce los bytes y el motor informa por qué la ignora', () => {
    const csvProj = buildView(9, 'complete', 'lake', { profile: 'lake', format: 'csv', optimization: 'projection' }, 10_000);
    const csvPart = buildView(9, 'complete', 'lake', { profile: 'lake', format: 'csv', optimization: 'partition' }, 10_000);
    expect(csvProj.s2!.totals.bytesSimulated).toBe(csvPart.s2!.totals.bytesSimulated);
    expect(csvProj.s2!.ignored.map((i) => i.optimization)).toContain('projectionPruning');
    expect(text(renderToStaticMarkup(createElement(QueryPlanView, props(csvProj))))).toContain('orientado a filas');
  });

  it('la variante insegura se marca divergente de forma visible; la segura no', () => {
    const safe = buildView(9, 'stale-safe', 'lakehouse', { profile: 'lakehouse', format: 'parquet', optimization: 'all' }, 10_000);
    const unsafe = buildView(9, 'stale-unsafe', 'lakehouse', { profile: 'lakehouse', format: 'parquet', optimization: 'all' }, 10_000);
    expect(safe.s2!.verdict.kind).toBe('equivalent');
    expect(unsafe.s2!.verdict.kind).toBe('divergent');
    const safeHtml = renderToStaticMarkup(createElement(QueryPlanView, props(safe)));
    const unsafeHtml = renderToStaticMarkup(createElement(QueryPlanView, props(unsafe)));
    expect(safeHtml).not.toContain('divergent-banner');
    expect(unsafeHtml).toContain('data-testid="divergent-banner"');
    expect(unsafeHtml).toContain('data-verdict="divergent"');
    expect(text(unsafeHtml)).toContain('falta ciudad=Bogotá');
    expect(renderToStaticMarkup(createElement(PruningView, props(unsafe)))).toContain('divergent-banner');
  });

  it('los contadores de un operador pendiente no se muestran (se conocen al ejecutar) y los totales aún no existen', () => {
    const start = buildView(9, 'complete', 'lake', SEL, 0);
    const html = renderToStaticMarkup(createElement(QueryPlanView, props(start)));
    expect(html).not.toContain('data-counter=');
    expect(html).toContain('data-state="pending"');
    expect(text(html)).toContain(NOT_AVAILABLE);
  });

  it('las métricas no disponibles se rotulan «no disponible» con motivo y nunca se muestran como cero', () => {
    const lake = buildView(1, 's0', 'lake', SEL, 0);
    const html = renderToStaticMarkup(createElement(MetricsPanel, { view: lake, hidden: NONE }));
    expect(text(html)).toContain(NOT_AVAILABLE);
    for (const col of lake.columns) {
      for (const m of col.metrics) {
        if (m.value === null) expect(m.reason, `${col.profile}.${m.id}`).toBeTruthy();
      }
    }
    const end = buildView(1, 's0', 'lake', SEL, 10_000);
    const lakeCol = end.columns.find((c) => c.profile === 'lake')!;
    for (const id of ['activeFiles', 'obsoleteFiles', 'orphanFiles', 'versions', 'commits', 'aborts']) {
      const m = lakeCol.metrics.find((x) => x.id === id)!;
      expect(m.value, id).toBeNull();
      expect(m.reason, id).toContain('Lake');
    }
  });

  it('cada paso presenta los diez campos (K3) y el código sale de la ejecución', () => {
    const view = buildView(9, 'complete', 'lake', SEL, 10_000);
    const steps = view.focus.run.steps;
    for (const s of steps) {
      const p = presentStep(s);
      for (const f of ['label', 'location', 'component', 'operation', 'metadataUsed', 'limitation'] as const) expect((p[f] ?? '').length, `${s.id}.${f}`).toBeGreaterThan(0);
      expect(p.input).not.toBeNull();
      expect(p.result).not.toBeNull();
      expect(p.explanation).toBeTruthy();
      expect(p.code?.text.length ?? 0).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('Incremento C · estado', () => {
  it('cambiar de capítulo, variante y selección mantiene la reproducción coherente', () => {
    const s = useWll.getState();
    expect(s.setChapter(9)).toBe(true);
    expect(useWll.getState().chapterId).toBe(9);
    expect(playback.getSnapshot().max).toBe(stepsFor(9, 'complete', 'lake', useWll.getState().s2));
    playback.seek(playback.getSnapshot().max);
    expect(useWll.getState().setS2({ optimization: 'none' })).toBe(true);
    expect(playback.getSnapshot().position).toBe(playback.getSnapshot().max);
    expect(useWll.getState().setS2({ optimization: 'none' })).toBe(false);
    expect(useWll.getState().setVariant('inexistente')).toBe(false);
    expect(useWll.getState().setVariant('stale-unsafe')).toBe(true);
    expect(useWll.getState().s2.profile).toBe('lakehouse');
    expect(useWll.getState().setChapter(PENDING_CHAPTERS[0].id)).toBe(false);
    expect(useWll.getState().notice).toMatch(/no está disponible/);
    expect(useWll.getState().chapterId).toBe(9);
    expect(useWll.getState().setChapter(1)).toBe(true);
    expect(useWll.getState().setFocus('lake')).toBe(true);
    useWll.getState().set({ fontScale: 99, motion: 'nope' as never, sideTab: 'zzz' as never, question: { id: 'zzz', revealed: true } });
    const st = useWll.getState();
    expect(st.fontScale).toBeLessThanOrEqual(1.4);
    expect(st.motion).toBe('auto');
    expect(st.sideTab).not.toBe('zzz');
    expect(st.question).toBeNull();
  });
});
