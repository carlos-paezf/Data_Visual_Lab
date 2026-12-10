import { renderToStaticMarkup } from 'react-dom/server';
import { renderLive } from './dl-c-render';
import { createElement } from 'react';
import { beforeAll, describe, expect, it } from 'vitest';
import { RecordInspector } from '../src/simulations/data-lineage/components/views/RecordInspector';
import { ContributionsView } from '../src/simulations/data-lineage/components/views/ContributionsView';
import { GraphView } from '../src/simulations/data-lineage/components/views/GraphView';
import { ColumnsView } from '../src/simulations/data-lineage/components/views/ColumnsView';
import { RunsView } from '../src/simulations/data-lineage/components/views/RunsView';
import { VersionComparator } from '../src/simulations/data-lineage/components/views/VersionComparator';
import { ImpactView } from '../src/simulations/data-lineage/components/views/ImpactView';
import { RootCauseView } from '../src/simulations/data-lineage/components/views/RootCauseView';
import { CatalogDiscrepancyView } from '../src/simulations/data-lineage/components/views/CatalogDiscrepancyView';
import { GovernanceView } from '../src/simulations/data-lineage/components/views/GovernanceView';
import { ExportView } from '../src/simulations/data-lineage/components/views/ExportView';
import { LabPanel, LabWorkspace } from '../src/simulations/data-lineage/components/views/LabWorkspace';
import { SidePanel } from '../src/simulations/data-lineage/components/SidePanel';
import { NarrativeCard } from '../src/simulations/data-lineage/components/NarrativeCard';
import { CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { concealedKeys } from '../src/simulations/data-lineage/content/questions';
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
    html: [RecordInspector, ContributionsView, GraphView, ColumnsView, RunsView, VersionComparator, ImpactView, RootCauseView, CatalogDiscrepancyView, GovernanceView, ExportView, LabWorkspace].map((C) => renderToStaticMarkup(createElement(C, props))).join('\n')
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
    for (const chapterId of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]) {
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
  it('capítulos 10 a 13: ninguna variante filtra un valor restringido a ningún rol y bajo el candado cada elemento declarado se oculta', () => {
    const views = [VersionComparator, ImpactView, RootCauseView, CatalogDiscrepancyView];
    for (const c of CHAPTERS.filter((x) => x.id >= 10)) {
      const hidden = concealedKeys(c.id, true);
      for (const v of c.variants) for (const role of ROLES) {
        const sel = { role, graph: v.graph, record: v.record, cell: v.cell, edge: null, column: v.column, run: v.run };
        const view = buildView(c.id, v.id, sel, Number.MAX_SAFE_INTEGER);
        const open = views.map((C) => renderToStaticMarkup(createElement(C, { view, hidden: new Set<string>(), locked: false, reducedMotion: true }))).join('\n');
        if (role !== 'custodio') expect(open, `${c.id}/${v.id}/${role}`).not.toMatch(DOC);
        if (role === 'analista') {
          const locked = views.map((C) => renderToStaticMarkup(createElement(C, { view, hidden, locked: true, reducedMotion: true }))).join('\n');
          for (const k of hidden) if (k.includes(':') && /^(versions|impact|rootcause|catalog):/.test(k)) expect(locked, `${c.id}/${v.id}: ${k}`).toContain('Oculto en evaluación');
        }
      }
    }
  });
});


describe('dl-c: capítulos 14 a 16 (gobierno, exportación y laboratorio)', () => {
  const NEW_VIEWS = [GovernanceView, ExportView, LabWorkspace];
  const dataAttrs = (html: string): string => [...html.matchAll(/ (?:data|aria)-[\w-]+="([^"]*)"/g)].map((m) => m[1]).join('\n');
  const draw = (chapterId: number, variantId: string, role: (typeof ROLES)[number], run?: string, hidden: ReadonlySet<string> = new Set()) => {
    useDl.getState().setChapter(chapterId);
    useDl.getState().setVariant(variantId);
    const c = CHAPTERS.find((x) => x.id === chapterId)!;
    const v = c.variants.find((x) => x.id === variantId)!;
    const view = buildView(chapterId, variantId, { role, graph: v.graph, record: v.record, cell: v.cell, edge: null, column: v.column, run: run ?? v.run }, Number.MAX_SAFE_INTEGER);
    return { view, html: NEW_VIEWS.map((C) => renderToStaticMarkup(createElement(C, { view, hidden, locked: hidden.size > 0, reducedMotion: true }))).join('\n') };
  };

  it('capítulo 14: sin permiso no hay valor protegido en el DOM ni en ningún data-*; con permiso, solo en el texto', () => {
    let positive = 0;
    for (const v of CHAPTERS.find((c) => c.id === 14)!.variants) for (const role of ROLES) {
      const { html } = draw(14, v.id, role);
      expect(dataAttrs(html), `${v.id}/${role}: atributos`).not.toMatch(DOC);
      if (role === 'custodio') { if (DOC.test(html)) positive += 1; } else expect(html, `${v.id}/${role}`).not.toMatch(DOC);
    }
    expect(positive, 'control positivo: el custodio sí lo recibe').toBeGreaterThan(0);
  });

  it('capítulo 14: la vista cambia con el rol (la columna restringida es valor, máscara u oculto) y el analista no ve ni el final del valor', () => {
    const v = CHAPTERS.find((c) => c.id === 14)!.variants[0];
    const html = (role: (typeof ROLES)[number]) => draw(14, v.id, role).html;
    expect(html('analista')).toContain('data-visibility="hidden"');
    expect(html('auditor')).toContain('data-visibility="masked"');
    expect(html('auditor')).toContain('•');
    expect(html('custodio')).toContain('data-visibility="visible"');
    expect(html('analista')).not.toBe(html('custodio'));
    expect(html('analista')).not.toMatch(/0001/);
  });

  it('capítulo 15: el JSON exportado no lleva valores protegidos a un rol sin permiso, en ninguna ejecución ni variante', () => {
    for (const v of CHAPTERS.find((c) => c.id === 15)!.variants) {
      const runs = traceRunFor(v.scenario).run.runs.map((r) => r.runId);
      for (const role of ['analista', 'auditor'] as const) for (const run of runs) {
        const { html } = draw(15, v.id, role, run);
        expect(html, `${v.id}/${role}/${run}`).not.toMatch(DOC);
      }
      for (const run of runs) expect(dataAttrs(draw(15, v.id, 'custodio', run).html), `${v.id}/custodio/${run}: atributos`).not.toMatch(DOC);
    }
  });

  it('capítulo 15: el texto aclara que el formato es «inspirado en» OpenLineage y no una validación', () => {
    const { html } = draw(15, 's0', 'analista');
    expect(html).toContain('inspirado en OpenLineage');
    expect(html).toContain('no una implementación ni una validación');
  });

  it('capítulo 16: antes del envío el DOM y los atributos son idénticos en todos los casos (salvo la letra) y no nombran la respuesta', () => {
    const c = CHAPTERS.find((x) => x.id === 16)!;
    const norm = (html: string, letter: string) => html.split(`Caso ${letter}`).join('Caso #');
    const base = (() => { const v = c.variants[0]; const r = draw(16, v.id, 'analista'); return norm(r.html, 'A'); })();
    c.variants.forEach((v, i) => {
      const letter = String.fromCharCode(65 + i);
      const { html } = draw(16, v.id, 'analista');
      expect(html, v.id).toContain(`Caso ${letter}`);
      expect(norm(html, letter), `${v.id}: el DOM del laboratorio no depende del caso`).toBe(base);
      expect(html).not.toMatch(/data-correct|lab-result|INC\d/);
      expect(dataAttrs(html)).not.toMatch(new RegExp(v.scenario.replace('+', '\\+')));
      // El formulario nace vacío: ningún incidente marcado.
      expect(html).not.toMatch(/type="checkbox"[^>]*checked/);
    });
  });

  it('capítulo 16: tras enviar, la corrección sale de la evaluación determinista y el candado la oculta', () => {
    const c = CHAPTERS.find((x) => x.id === 16)!;
    const v = c.variants[0]; // caso A
    draw(16, v.id, 'analista');
    const st = useDl.getState();
    expect(st.labSubmit()).toBe(false); // sin selección no se envía
    expect(st.labToggle(9)).toBe(true);
    expect(useDl.getState().labToggle(12)).toBe(false); // 9 + 12 es un par incompatible
    expect(useDl.getState().lab.draft).toEqual([9]);
    expect(useDl.getState().labSubmit()).toBe(true);
    const done = useDl.getState().lab.submitted!;
    expect(done.correct).toBe(true);
    expect(useDl.getState().labToggle(1)).toBe(false); // ya enviado
    const open = { view: buildView(16, v.id, { role: 'analista', graph: v.graph, record: v.record, cell: v.cell, edge: null, column: v.column, run: v.run }, Number.MAX_SAFE_INTEGER) };
    expect(useDl.getState().lab.submitted).not.toBeNull();
    const noop = () => undefined;
    const panel = (hidden: ReadonlySet<string>) => renderToStaticMarkup(createElement(LabPanel, { view: open.view, hidden, locked: hidden.size > 0, reducedMotion: true, lab: useDl.getState().lab, actions: { toggle: noop, submit: noop, reset: noop, experiment: noop, open: noop } }));
    const shown = panel(new Set<string>());
    expect(shown).toContain('data-correct="true"');
    // R4-A2: el candado real del capítulo (no un conjunto escrito a mano): lab:result debe estar entre los elementos ocultos.
    const concealed = concealedKeys(16, true);
    expect(concealed.has('lab:result')).toBe(true);
    const locked = panel(concealed);
    expect(locked).not.toContain('data-correct');
    expect(locked).toContain('Oculto en evaluación');
    // R4-A1: la vista CONECTADA (que lee el almacén) también oculta la corrección con el candado y la muestra sin él.
    const live = (hidden: ReadonlySet<string>) => renderLive(createElement(LabWorkspace, { view: open.view, hidden, locked: hidden.size > 0, reducedMotion: true }));
    expect(live(new Set()), 'sin candado, la vista conectada muestra la corrección').toContain('data-correct="true"');
    expect(live(concealed), 'con el candado, la vista conectada no la muestra').not.toContain('data-correct');
    useDl.getState().labReset();
    expect(useDl.getState().lab.draft).toEqual([]);
    expect(useDl.getState().lab.submitted).toBeNull();
  });

  it('bajo el candado cada elemento declarado de los capítulos 14 a 16 se oculta', () => {
    for (const c of CHAPTERS.filter((x) => x.id >= 14)) {
      const hidden = concealedKeys(c.id, true);
      const v = c.variants[0];
      draw(c.id, v.id, 'analista');
      // `lab:result` solo se pinta tras el envío: se envía un diagnóstico válido para que el elemento exista y el candado deba ocultarlo (R4-A2).
      if (c.id === 16) { expect(useDl.getState().labToggle(9)).toBe(true); expect(useDl.getState().labSubmit()).toBe(true); }
      const view = buildView(c.id, v.id, { role: 'analista', graph: v.graph, record: v.record, cell: v.cell, edge: null, column: v.column, run: v.run }, Number.MAX_SAFE_INTEGER);
      const html = NEW_VIEWS.map((C) => renderLive(createElement(C, { view, hidden, locked: true, reducedMotion: true }))).join('\n');
      for (const k of hidden) if (/^(governance|export|lab):/.test(k)) expect(html, `${c.id}: ${k}`).toContain('Oculto en evaluación');
    }
  });
});
