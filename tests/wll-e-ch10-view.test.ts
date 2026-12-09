import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TransactionViewer } from '../src/simulations/warehouse-lake-lakehouse/components/views/TransactionViewer';
import { ch10 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch10';
import { ch11 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch11';
import type { ChapterModule } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/common';
import { profileFacts } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { txModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-tx';
import { metricsAt, queryAt, runFor, stateOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import type { WllView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

function viewOf(mod: ChapterModule, scenario: string, variantId: string, position: number | 'end'): WllView {
  const variant = mod.chapter.variants.find((v) => v.id === variantId)!;
  const run = runFor(scenario as never, { profile: 'lakehouse', variantId });
  const p = position === 'end' ? run.steps.length : position;
  const col = { profile: 'lakehouse' as const, run, position: p, total: run.steps.length, state: stateOf(run, p), step: p > 0 ? run.steps[p - 1] : null, query: queryAt(run, p), metrics: metricsAt(run, p) };
  return { chapter: mod.chapter, variant, position: p, total: run.steps.length, focus: col, columns: [col], s2: null, selection: { profile: 'lake', format: 'parquet', optimization: 'all' }, queryStart: null, facts: { variant, scenario: null, s2: null, run: profileFacts(run) } };
}
const html = (view: WllView, hidden: ReadonlySet<string> = new Set()): string => renderToStaticMarkup(createElement(TransactionViewer, { view, hidden, locked: hidden.size > 0, reducedMotion: true }));
const attr = (markup: string, testid: string, name: string): string[] => [...markup.matchAll(new RegExp(`data-testid="${testid}"[^>]*?${name}="([^"]*)"`, 'g'))].map((m) => m[1]);

describe('Incremento E · capítulos 10 y 11 · Transaction Viewer', () => {
  it('muestra las cuatro fases y marca la fase 4 como la que publica', () => {
    const m = html(viewOf(ch10, 'E10-transactions', 'commit-atomico', 'end'));
    for (const n of [1, 2, 3, 4]) expect(m).toContain(`data-testid="tx-phase-${n}"`);
    expect(attr(m, 'tx-phase-4', 'data-state')).toEqual(['hecho']);
    expect(m).toContain('Bytes SIMULADOS');
  });
  it('las cifras de la interfaz son las del modelo y del motor', () => {
    for (const [mod, sc, v] of [[ch10, 'E10-transactions', 'fallo-antes-del-cas'], [ch11, 'E11-concurrency', 'retry-disjuntas'], [ch11, 'E11-concurrency', 'retry-misma-clave']] as const) {
      const view = viewOf(mod, sc, v, 'end');
      const m = html(view);
      const t = txModel(view.focus.state);
      expect(attr(m, 'tx-current', 'data-value'), v).toEqual([String(t.current)]);
      expect(attr(m, 'tx-aborts', 'data-value')).toEqual([String(view.focus.state.counters['aborts'])]);
      expect(attr(m, 'tx-conflicts', 'data-value')).toEqual([String(t.conflicts)]);
      for (const a of t.actors) expect(m).toContain(`data-testid="tx-actor-${a.id}"`);
    }
  });
  it('los estados llevan glifo y palabra, y el fallo marca la fase 4 como «falló»', () => {
    const m = html(viewOf(ch10, 'E10-transactions', 'fallo-antes-del-cas', 'end'));
    expect(m).toMatch(/✕ abortó \(failure-before-cas\)/);
    expect(m).toMatch(/✓ publicó la versión V2/);
  });
  it('candado: oculta resultados, versión y archivos pero conserva la evidencia', () => {
    const hidden = new Set(['tx:outcomes', 'tx:current', 'tx:files', 'tx:reads']);
    const m = html(viewOf(ch11, 'E11-concurrency', 'retry-misma-clave', 'end'), hidden);
    expect(m).toContain('data-testid="tx-actors"');
    expect(m).not.toContain('data-testid="tx-current"');
    expect(m).not.toContain('data-testid="tx-file-row"');
    expect(m).not.toContain('data-result=');
    expect(m).not.toMatch(/conflicto:/);
  });
  it('antes de empezar no hay escritura y lo dice', () => {
    const m = html(viewOf(ch11, 'E11-concurrency', 'abort-disjuntas', 0));
    expect(m).toContain('data-testid="transaction-viewer"');
    expect(m).toContain('Todavía no hay una escritura');
  });
});
