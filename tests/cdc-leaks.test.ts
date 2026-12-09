import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { STAGE_VIEWS } from '../src/simulations/change-data-capture/components/views';
import { MetricsPanel } from '../src/simulations/change-data-capture/components/MetricsPanel';
import { ChapterClosing } from '../src/simulations/change-data-capture/components/ChapterClosing';
import { CodePane, EventPane, Explain, History } from '../src/simulations/change-data-capture/components/SidePanel';
import { AVAILABLE_CHAPTERS, stagesOf, variantsOf, type Chapter } from '../src/simulations/change-data-capture/content/chapters';
import { MASK_RULES, maskRuleFor } from '../src/simulations/change-data-capture/content/mask';
import { opLabel } from '../src/simulations/change-data-capture/content/narrative';
import { concealedKeys, questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import type { Operation } from '../src/simulations/change-data-capture/domain';
import { describe as describeOp, viewAt, type CdcView } from '../src/simulations/change-data-capture/state/view';

/**
 * Candado: para cada capítulo disponible, cada variante y cada posición muestreada (inicio, mitad, fin, cada operación de tipo
 * veredicto y la anterior), las superficies textuales del módulo con el candado puesto no pueden mostrar (a) ningún `leaks` de las
 * preguntas del capítulo ni (b) el rótulo o el efecto originales de una operación que el enmascarado sustituye.
 * Se renderizan las superficies a partir de `viewAt` (el motor se ejecuta una vez por variante gracias a la caché de `runVariant`);
 * el listado de código es texto fijo, así que de él solo se comprueban la anotación, el aviso y que no haya línea activa.
 */

const html = (el: Parameters<typeof renderToStaticMarkup>[0]): string => renderToStaticMarkup(el);

/** Texto visible del DOM más los atributos que lee un lector de pantalla (aria-label, title…). */
function domText(markup: string): string {
  const attrs = [...markup.matchAll(/\s(?:aria-label|title|aria-valuetext|alt)="([^"]*)"/g)].map((m) => m[1]);
  const text = markup.replace(/<[^>]+>/g, ' ');
  return `${text} ${attrs.join(' ')}`.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ');
}

/** Código: el listado completo es fijo y siempre visible; solo cuentan la anotación, el aviso, las variables y la línea activa. */
function codeText(markup: string): string {
  const annot = [...markup.matchAll(/<span class="annot">([^<]*)<\/span>/g)].map((m) => m[1]).join(' ');
  return domText(`${markup.replace(/<div class="code-line[^"]*">.*?<\/div>/gs, '')} ${annot}`);
}

function surfaces(view: CdcView, hidden: ReadonlySet<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of stagesOf(view.chapter)) out[`vista:${id}`] = domText(html(createElement(STAGE_VIEWS.find((v) => v.id === id)!.Component, { view, hidden, locked: true, reducedMotion: true })));
  out.metricas = domText(html(createElement(MetricsPanel, { view, hidden, locked: true })));
  out.metricasEsenciales = domText(html(createElement(MetricsPanel, { view, hidden, locked: true, essential: true })));
  const code = html(createElement(CodePane, { view, hidden, instant: true }));
  out.codigo = codeText(code);
  if (view.op && expectedRule(view.op, hidden)) out.codigo += code.includes('code-line active') ? ' [LÍNEA ACTIVA VISIBLE]' : '';
  out.explicacion = domText(html(createElement(Explain, { view, hidden, locked: true })));
  out.evento = domText(html(createElement(EventPane, { view, hidden })));
  out.historial = domText(html(createElement(History, { view, hidden })));
  out.cierre = domText(html(createElement(ChapterClosing, { view, hidden, locked: true, instant: true })));
  out.linea = describeOp(view, hidden);
  return out;
}

/** Regla que debe actuar sobre una operación, calculada aquí a partir de la tabla (independiente de `maskRuleFor`, que es lo que se comprueba). */
const expectedRule = (o: Operation, hidden: ReadonlySet<string>) => MASK_RULES.find((r) => r.keys.some((k) => hidden.has(k)) && r.test(o)) ?? null;

/** Posiciones muestreadas de una variante: inicio, mitad, fin y cada operación de tipo veredicto (con la anterior, que anuncia la siguiente). */
function sample(chapter: Chapter, variantId: string, hidden: ReadonlySet<string>): number[] {
  const run = runVariant(variantsOf(chapter).find((v) => v.id === variantId)!).primary.run;
  const total = run.operations.length;
  const pos = new Set([0, Math.floor(total / 2), total]);
  run.operations.forEach((o, i) => { if (expectedRule(o, hidden)) { pos.add(i + 1); pos.add(i); } });
  return [...pos].sort((a, b) => a - b);
}

/** Textos originales que el enmascarado debe retirar de toda superficie. */
function forbiddenOf(chapter: Chapter, hidden: ReadonlySet<string>): string[] {
  const out = new Set<string>();
  for (const v of variantsOf(chapter)) {
    for (const o of runVariant(v).primary.run.operations) {
      const rule = expectedRule(o, hidden);
      if (!rule) continue;
      if (rule.effect(o) !== o.effect) out.add(o.effect);
      if (rule.label && rule.label !== opLabel(o)) out.add(opLabel(o));
      if (o.note) out.add(o.note);
    }
  }
  // Un rótulo original que coincide con un rótulo neutro de otra regla no es una fuga.
  for (const r of MASK_RULES) if (r.label) out.delete(r.label);
  return [...out];
}

describe('CDC: fugas bajo el candado (capítulo × variante × posición)', () => {
  for (const c of AVAILABLE_CHAPTERS) {
    it(`capítulo ${c.id}: ninguna superficie deja ver la respuesta ni el rótulo original de un veredicto`, () => {
      const hidden = concealedKeys(c.id, true);
      const leaks = questionsOf(c.id).flatMap((q) => q.leaks.map((l) => ({ who: q.id, text: l })));
      const originals = forbiddenOf(c, hidden).map((text) => ({ who: 'texto original', text }));
      const found: string[] = [];
      for (const v of variantsOf(c)) {
        for (const p of sample(c, v.id, hidden)) {
          const view = viewAt(c, v.id, p);
          for (const [name, text] of Object.entries(surfaces(view, hidden))) {
            if (text.includes('[LÍNEA ACTIVA VISIBLE]')) found.push(`${c.id}/${v.id}@${p}/${name}: línea de código activa de una operación enmascarada`);
            for (const { who, text: t } of [...leaks, ...originals]) if (text.includes(t)) found.push(`${c.id}/${v.id}@${p}/${name}: ${who} «${t}»`);
          }
        }
      }
      expect([...new Set(found)].slice(0, 12), 'fugas (primeras 12)').toEqual([]);
    });
  }

  it('las reglas de enmascarado se activan solo con su clave oculta y sin candado no cambian nada', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      for (const v of variantsOf(c)) {
        for (const o of runVariant(v).primary.run.operations) expect(maskRuleFor(o, new Set()), `${c.id}/${v.id}/${o.index}`).toBeNull();
      }
    }
    const hidden = concealedKeys(2, true);
    const run = runVariant(variantsOf(AVAILABLE_CHAPTERS.find((c) => c.id === 2)!)[1]).primary.run;
    expect(maskRuleFor(run.operations.find((o) => o.kind === 'rollback')!, hidden)?.id).toBe('outcome');
  });
});
