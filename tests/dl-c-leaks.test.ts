import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { RecordInspector } from '../src/simulations/data-lineage/components/views/RecordInspector';
import { ContributionsView } from '../src/simulations/data-lineage/components/views/ContributionsView';
import { GraphView } from '../src/simulations/data-lineage/components/views/GraphView';
import { ColumnsView } from '../src/simulations/data-lineage/components/views/ColumnsView';
import { RunsView } from '../src/simulations/data-lineage/components/views/RunsView';
import { SidePanel } from '../src/simulations/data-lineage/components/SidePanel';
import { NarrativeCard } from '../src/simulations/data-lineage/components/NarrativeCard';
import { CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { ROLES } from '../src/simulations/data-lineage/domain';
import { useDl } from '../src/simulations/data-lineage/state/store';
import { buildView } from '../src/simulations/data-lineage/state/view';
import { recordChoices } from '../src/simulations/data-lineage/state/model';
import { traceRunFor } from '../src/simulations/data-lineage/state/runs';

/** Valores de `documento` (9 dígitos): son los valores restringidos que NO puede ver el analista. */
const DOC = /9\d{8}/;

function render(role: (typeof ROLES)[number], chapterId: number, position = Number.MAX_SAFE_INTEGER, record?: { dataset: 'ventas.transacciones' | 'silver.ventas'; ordinal: number }) {
  useDl.getState().setChapter(chapterId);
  if (record) useDl.getState().setRecord(record);
  const st = useDl.getState();
  const variant = CHAPTERS.find((c) => c.id === chapterId)!.variants[0];
  const sel = { role, graph: st.graph, record: st.record, cell: st.cell, edge: null, column: variant.column, run: variant.run };
  const view = buildView(chapterId, variant.id, sel, position);
  const props = { view, hidden: new Set<string>(), locked: false, reducedMotion: true };
  return {
    view,
    html: [RecordInspector, ContributionsView, GraphView, ColumnsView, RunsView].map((C) => renderToStaticMarkup(createElement(C, props))).join('\n')
      + renderToStaticMarkup(createElement(NarrativeCard, { view, hidden: new Set<string>(), locked: false }))
      + renderToStaticMarkup(createElement(SidePanel, { view, hidden: new Set<string>(), locked: false })),
  };
}

describe('dl-c: filtraciones por rol (redacción del dominio)', () => {
  beforeAll(() => {
    const st = useDl.getState();
    st.setChapter(2);
    const t = traceRunFor('S0');
    const silver = recordChoices(t).find((c) => c.dataset === 'silver.ventas')!;
    st.setRecord({ dataset: 'silver.ventas', ordinal: silver.rows[0].ordinal });
  });

  it('control positivo: el custodio ve los valores de `documento` en una fila de Silver', () => {
    expect(render('custodio', 2).html).toMatch(DOC);
  });

  it('el auditor ve los valores enmascarados y nunca completos', () => {
    const { html } = render('auditor', 2);
    expect(html).not.toMatch(DOC);
    expect(html).toContain('•');
  });

  it('el analista nunca recibe un valor restringido en el DOM serializado, en ningún paso de ningún capítulo', () => {
    for (const chapterId of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const total = buildView(chapterId, CHAPTERS.find((c) => c.id === chapterId)!.variants[0].id, { role: 'analista', graph: useDl.getState().graph, record: useDl.getState().record, cell: useDl.getState().cell, edge: null }, 0).total;
      for (const k of [0, 1, Math.floor(total / 2), total - 1, total]) {
        const { html } = render('analista', chapterId, k);
        expect(html, `capítulo ${chapterId}, paso ${k}`).not.toMatch(DOC);
      }
    }
    const { html } = render('analista', 2);
    expect(html).toContain('restringido');
  });

  it('las filas rechazada, duplicada y huérfana de raw.transacciones traen su disposición para el analista sin filtrar valores', () => {
    const st = useDl.getState();
    st.setChapter(2);
    const t = traceRunFor('S0');
    const raw = recordChoices(t).find((c) => c.dataset === 'ventas.transacciones')!;
    const seen = new Set<string>();
    for (const r of raw.rows) {
      const { view, html } = render('analista', 2, Number.MAX_SAFE_INTEGER, { dataset: 'ventas.transacciones', ordinal: r.ordinal });
      seen.add(view.records!.fate);
      expect(html).not.toMatch(DOC);
    }
    for (const f of ['rejected', 'duplicate', 'orphan']) expect(seen.has(f), f).toBe(true);
  });
});
