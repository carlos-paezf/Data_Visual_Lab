import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChapterClosing } from '../src/simulations/warehouse-lake-lakehouse/components/ChapterClosing';
import { MetricsPanel } from '../src/simulations/warehouse-lake-lakehouse/components/MetricsPanel';
import { NarrativeCard } from '../src/simulations/warehouse-lake-lakehouse/components/NarrativeCard';
import { CodePane, Explain, History, Inspector } from '../src/simulations/warehouse-lake-lakehouse/components/SidePanel';
import { LabWorkspace } from '../src/simulations/warehouse-lake-lakehouse/components/lab/LabWorkspace';
import { STAGE_VIEWS } from '../src/simulations/warehouse-lake-lakehouse/components/Stage';
import { CHAPTERS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { presentStep } from '../src/simulations/warehouse-lake-lakehouse/content/present';
import { concealedKeys, questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { useWll, type CodeChoice } from '../src/simulations/warehouse-lake-lakehouse/state/store';
import { buildView, describe as describeStep, variantTag, type WllView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

/**
 * Candado: para cada capítulo, variante, selección y posición muestreada, ninguna superficie textual con el candado puesto puede
 * mostrar un fragmento de respuesta (`leaks` de las preguntas del capítulo) ni el texto que el enmascarado sustituye.
 */
const html = (el: Parameters<typeof renderToStaticMarkup>[0]): string => renderToStaticMarkup(el);
function domText(markup: string): string {
  const attrs = [...markup.matchAll(/\s(?:aria-label|title|aria-valuetext|alt|data-verdict|data-value|data-state|data-intermediate)="([^"]*)"/g)].map((m) => m[1]);
  const body = markup.replace(/<[^>]+>/g, ' ');
  return `${body} ${attrs.join(' ')}`.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');
}

const SELECTIONS = [
  { profile: 'lake', format: 'parquet', optimization: 'all' },
  { profile: 'lakehouse', format: 'parquet', optimization: 'stats' },
  { profile: 'lake', format: 'csv', optimization: 'projection' },
] as const;

function surfaces(view: WllView, hidden: ReadonlySet<string>): Record<string, string> {
  const out: Record<string, string> = {};
  // Capítulo 16 (experiencia `lab`): el espacio de trabajo sustituye a la vista del escenario (no es una 13.ª vista).
  if (view.chapter.experience === 'lab') out['vista:lab'] = domText(html(createElement(LabWorkspace, { view, hidden, locked: true, reducedMotion: true })));
  else for (const id of view.chapter.stages) out[`vista:${id}`] = domText(html(createElement(STAGE_VIEWS.find((v) => v.id === id)!.Component, { view, hidden, locked: true, reducedMotion: true })));
  out.metricas = domText(html(createElement(MetricsPanel, { view, hidden })));
  out.metricasEsenciales = domText(html(createElement(MetricsPanel, { view, hidden, essential: true })));
  for (const choice of ['step', 'sql', 'plan'] as CodeChoice[]) {
    useWll.setState({ codeChoice: choice });
    out[`codigo:${choice}`] = domText(html(createElement(CodePane, { view, hidden, instant: true })));
  }
  out.explicacion = domText(html(createElement(Explain, { view, hidden, locked: true })));
  out.inspector = domText(html(createElement(Inspector, { view, hidden })));
  out.historial = domText(html(createElement(History, { view, hidden })));
  out.cierre = domText(html(createElement(ChapterClosing, { view, hidden, locked: true, instant: true })));
  out.narrativa = domText(html(createElement(NarrativeCard, { view, hidden, locked: true })));
  out.linea = describeStep(view, hidden);
  return out;
}

function positions(view: WllView): number[] {
  const set = new Set<number>([0, 1, Math.floor(view.total / 2), view.total - 1, view.total]);
  view.focus.run.steps.forEach((s, i) => { if (s.kind === 'verdict' || (s.kind === 'query-operator' && s.component === 'Result')) { set.add(i); set.add(i + 1); set.add(i + 2); } });
  if (view.queryStart !== null) { set.add(view.queryStart); set.add(view.queryStart + 3); }
  return [...set].filter((p) => p >= 0 && p <= view.total).sort((a, b) => a - b);
}

describe('Incremento C · candado de evaluación', () => {
  for (const chapter of CHAPTERS) {
    const hidden = concealedKeys(chapter.id, true);
    const leaks = questionsOf(chapter.id).flatMap((q) => q.leaks.map((l) => ({ q: q.id, l })));
    const sels = chapter.experience === 'query' ? SELECTIONS : [SELECTIONS[0]];
    for (const variant of chapter.variants) {
      for (const sel of sels) {
        it(`capítulo ${chapter.id} · ${variant.id} · ${sel.profile}/${sel.format}/${sel.optimization}: ninguna superficie delata la respuesta`, () => {
          const probe = buildView(chapter.id, variant.id, variant.focus, sel, 0);
          let checked = 0;
          for (const pos of positions(probe)) {
            const view = buildView(chapter.id, variant.id, variant.focus, sel, pos);
            // Contenido fijo del capítulo: el nombre y la nota de la variante solo existen en superficies ocultas.
            const surf = surfaces(view, hidden);
            for (const [name, t] of Object.entries(surf)) {
              const low = t.toLowerCase();
              for (const { q, l } of leaks) expect(low.includes(l.toLowerCase()), `${q} «${l}» en ${name} @${pos}\n${t.slice(0, 600)}`).toBe(false);
              // el rótulo de la variante (nombre revelador) no aparece fuera de la cabecera, que ya lo enmascara como «Variante X»
              if (chapter.variants.length > 1) {
                expect(low.includes(variant.label.toLowerCase()), `rótulo de variante en ${name} @${pos}`).toBe(false);
                expect(low.includes('insegura'), `INSEGURA en ${name} @${pos}`).toBe(false);
              }
              checked++;
            }
            // El resultado, el veredicto, los contadores y la explicación de cada paso se sustituyen.
            if (view.focus.step) {
              const p = presentStep(view.focus.step, hidden);
              expect(p.result, `resultado @${pos}`).toBeNull();
              expect(p.metrics, `métrica @${pos}`).toBeNull();
              expect(p.explanation, `explicación @${pos}`).toBeNull();
              expect(p.code, `código @${pos}`).toBeNull();
            }
          }
          expect(checked).toBeGreaterThan(20);
        });
      }
    }
    it(`capítulo ${chapter.id}: las etiquetas neutras de variante no nombran la respuesta`, () => {
      for (const v of chapter.variants) expect(variantTag(chapter, v.id)).toMatch(/^Variante [A-Z]$/);
    });
  }

  it('sin candado las superficies sí muestran los resultados (la prueba de fuga no es vacía)', () => {
    const view = buildView(9, 'stale-unsafe', 'lakehouse', SELECTIONS[1], 10_000);
    const surf = surfaces(view, new Set());
    expect(JSON.stringify(surf).toLowerCase()).toContain('divergente');
    const c1 = buildView(1, 's0', 'lakehouse', SELECTIONS[0], 10_000);
    expect(JSON.stringify(surfaces(c1, new Set()))).toContain('280.000');
  });
});

describe('R3-09 · cada pregunta declara su fuga y no se delata a sí misma', () => {
  for (const chapter of CHAPTERS) {
    for (const question of questionsOf(chapter.id)) {
      it(`${question.id}: tiene fragmentos de fuga (leaks) y ninguno aparece en lo que se muestra antes de responder`, () => {
        expect(question.leaks.length, `${question.id} sin leaks`).toBeGreaterThan(0);
        const shown = `${question.prompt} ${question.objective} ${question.context} ${question.demo}`.toLowerCase();
        for (const l of question.leaks) {
          expect(l.trim().length, `${question.id} leak vacío`).toBeGreaterThan(2);
          expect(shown.includes(l.toLowerCase()), `${question.id}: «${l}» aparece en el enunciado, el contexto o la demostración`).toBe(false);
        }
      });
    }
  }
});
