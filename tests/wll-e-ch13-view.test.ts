import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CompactionViewer } from '../src/simulations/warehouse-lake-lakehouse/components/views/CompactionViewer';
import { ch13 } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch13';
import { concealedKeys } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { profileFacts } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { compactionModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-compact';
import { metricsAt, queryAt, runFor, stateOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import type { WllView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

function viewOf(variantId: string, position: number | 'end'): WllView {
  const variant = ch13.chapter.variants.find((v) => v.id === variantId)!;
  const run = runFor('E13-writes', { profile: 'lakehouse', variantId });
  const p = position === 'end' ? run.steps.length : position;
  const col = { profile: 'lakehouse' as const, run, position: p, total: run.steps.length, state: stateOf(run, p), step: p > 0 ? run.steps[p - 1] : null, query: queryAt(run, p), metrics: metricsAt(run, p) };
  return { chapter: ch13.chapter, variant, position: p, total: run.steps.length, focus: col, columns: [col], s2: null, selection: { profile: 'lake', format: 'parquet', optimization: 'all' }, queryStart: null, facts: { variant, scenario: null, s2: null, run: profileFacts(run) } };
}
const html = (view: WllView, hidden: ReadonlySet<string> = new Set()): string => renderToStaticMarkup(createElement(CompactionViewer, { view, hidden, locked: hidden.size > 0, reducedMotion: true }));
const attr = (markup: string, testid: string, name: string): string[] => [...markup.matchAll(new RegExp(`data-testid="${testid}"[^>]*?${name}="([^"]*)"`, 'g'))].map((m) => m[1]);

describe('Incremento E · capítulo 13 · Compaction Viewer', () => {
  it('antes de empezar no hay archivos y lo dice', () => {
    const m = html(viewOf('estrategias', 0));
    expect(m).toContain('data-testid="compaction-viewer"');
    expect(m).toContain('data-testid="compaction-empty"');
    expect(m).toContain('Bytes SIMULADOS');
  });

  it('las cifras de la interfaz son las del dominio (resumen por tabla, operaciones y lecturas)', () => {
    for (const v of ['estrategias', 'cow-vs-mor', 'archivos-pequenos', 'fallo-y-limpieza']) {
      const view = viewOf(v, 'end');
      const m = html(view);
      const model = compactionModel(view.focus.state);
      for (const t of model.tables) {
        expect(attr(m, `ct-${t.id}-active-data`, 'data-value'), v).toEqual([String(t.count.activeData)]);
        expect(attr(m, `ct-${t.id}-active-delete`, 'data-value')).toEqual([String(t.count.activeDelete)]);
        expect(attr(m, `ct-${t.id}-orphan`, 'data-value')).toEqual([String(t.count.orphan)]);
        expect(attr(m, `ct-${t.id}-active-bytes`, 'data-value')).toEqual([String(t.count.activeBytes)]);
      }
      const ops = model.tables.flatMap((t) => t.ops);
      expect([...m.matchAll(/data-testid="op-row"/g)].length).toBe(ops.length);
      expect([...m.matchAll(/data-testid="read-row"/g)].length).toBeGreaterThan(0);
    }
  });

  it('la comparación entre estrategias solo aparece con tablas gemelas y refleja los archivos de borrado leídos', () => {
    expect(html(viewOf('estrategias', 'end'))).not.toContain('data-testid="compaction-compare"');
    const m = html(viewOf('cow-vs-mor', 'end'));
    expect(m).toContain('data-testid="cmp-fact_cow"');
    expect(attr(m, 'cmp-fact_cow', 'data-delete-read')).toEqual(['0']);
    expect(Number(attr(m, 'cmp-fact_mor_pos', 'data-delete-read')[0])).toBeGreaterThan(0);
  });

  it('muestra huérfanos y candidatos con glifo y palabra (no solo color)', () => {
    const view = viewOf('fallo-y-limpieza', 'end');
    expect(html(view)).toContain('Archivos de borrado activos');
    const mid = viewOf('fallo-y-limpieza', 'end');
    const run = mid.focus.run;
    const idx = run.steps.findIndex((s) => s.kind === 'maintenance');
    const m = html(viewOf('fallo-y-limpieza', idx + 1));
    expect(m).toContain('✕ huérfano');
    // durante la escritura en curso hay candidatos con su glifo
    const stagedAt = run.steps.findIndex((s, i) => s.input['write'] === 'append en curso · preparar (aún sin publicar)' && i > 0);
    expect(html(viewOf('fallo-y-limpieza', stagedAt + 1))).toContain('◌ candidato');
  });

  it('bajo el candado oculta operaciones, lecturas y comparación, pero deja visible la evidencia (archivos)', () => {
    const hidden = concealedKeys(13, true);
    for (const k of ['compaction:ops', 'compaction:reads', 'compaction:compare']) expect(hidden.has(k), k).toBe(true);
    expect(hidden.has('compaction:files')).toBe(false);
    const m = html(viewOf('cow-vs-mor', 'end'), hidden);
    expect(m).not.toContain('data-testid="op-row"');
    expect(m).not.toContain('data-testid="read-row"');
    expect(m).not.toContain('data-testid="cmp-fact_cow"');
    expect(m).toContain('data-masked="true"');
    expect(m).toContain('data-testid="cf-');
  });
});
