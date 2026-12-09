import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MetricsPanel } from '../src/simulations/warehouse-lake-lakehouse/components/MetricsPanel';
import { CHAPTERS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { concealedKeys } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

/**
 * R3-03: el panel de métricas de los capítulos 14, 15 y 16 muestra las métricas propias del capítulo (costo, cola y latencia, decisiones
 * de acceso, lo medido en el laboratorio) y no queda casi vacío; el motivo «todavía no se almacenó» no puede afirmarse cuando ya hubo commits.
 */
const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const panel = (ch: number, v: string, pos: number | 'end', hidden: ReadonlySet<string> = new Set()): string => {
  const c = CHAPTERS.find((x) => x.id === ch)!;
  const variant = c.variants.find((x) => x.id === v)!;
  const total = buildView(ch, v, variant.focus, SEL, 0).total;
  return renderToStaticMarkup(createElement(MetricsPanel, { view: buildView(ch, v, variant.focus, SEL, pos === 'end' ? total : pos), hidden }));
};
const available = (html: string): number => (html.match(/data-available="true"/g) ?? []).length;

describe('R3-03 · métricas propias de los capítulos 14, 15 y 16', () => {
  for (const ch of [14, 15, 16]) {
    for (const v of CHAPTERS.find((c) => c.id === ch)!.variants) {
      it(`capítulo ${ch} · ${v.id}: al final hay métricas con valor (o el motivo) y un bloque «Métricas del capítulo»`, () => {
        const html = panel(ch, v.id, 'end');
        expect(html).toContain('data-testid="metrics-chapter"');
        // «decision» solo tiene una métrica aplicable; «limites» es un experimento rechazado: sus motivos deben verse.
        const min = v.id === 'decision' ? 1 : v.id === 'limites' ? 0 : 3;
        expect(available(html), 'métricas disponibles').toBeGreaterThanOrEqual(min);
        if (v.id === 'limites') expect(html).toContain('no se ejecutó');
      });
    }
  }

  it('capítulo 14 · cargas de trabajo: costo total y por concepto en «unidades de costo ilustrativas»', () => {
    const html = panel(14, 'cargas-de-trabajo', 'end');
    expect(html).toContain('Costo total de la opción ganadora');
    expect(html).toContain('Costo de almacenamiento');
    expect(html).toContain('unidades de costo ilustrativas');
    expect(html).not.toMatch(/milli/);
  });

  it('capítulo 14 · separación de cómputo: cola y latencia', () => {
    const html = panel(14, 'separacion-computo', 'end');
    expect(html).toContain('Respuesta máxima (latencia)');
    expect(html).toContain('Consultas completadas');
  });

  it('capítulo 15 · decisiones de acceso permitidas y rechazadas', () => {
    const html = panel(15, 'audit', 'end');
    expect(html).toContain('Decisiones de acceso permitidas');
    expect(html).toContain('Decisiones de acceso rechazadas');
  });

  it('bajo el candado las métricas del capítulo se ocultan (no delatan costos ni decisiones)', () => {
    const html = panel(14, 'cargas-de-trabajo', 'end', new Set(['narrative:result']));
    expect(html).not.toContain('Costo de almacenamiento');
    expect(html).toContain('oculto en evaluación');
  });

  it('capítulo 12 · retención: tras los commits el motivo no dice «todavía no se almacenó»', () => {
    const html = panel(12, 'retention', 'end');
    expect(html).not.toContain('todavía no se almacenó');
    expect(html).toContain('se perdió');
    // Antes de escribir nada el motivo original sigue siendo el correcto.
    expect(panel(12, 'retention', 0)).toContain('todavía no se almacenó');
  });
});

describe('R3-09 · bajo el candado, los motivos de transacciones no delatan las preguntas 1-3, 1-4 y 12-7', () => {
  it('el grupo «metrics:tx» está oculto en los capítulos 1 y 12', () => {
    for (const ch of [1, 12]) expect([...concealedKeys(ch, true)], `capítulo ${ch}`).toContain('metrics:tx');
  });
  it('capítulo 12 · lectura en un Lake: el panel bloqueado no contiene motivos de transacciones', () => {
    const view = buildView(12, 'lake', 'lake', SEL, 9999);
    const html = renderToStaticMarkup(createElement(MetricsPanel, { view, hidden: concealedKeys(12, true) }));
    expect(html).not.toContain('Transacciones');
    expect(renderToStaticMarkup(createElement(MetricsPanel, { view, hidden: new Set<string>() })), 'sin candado sí aparece').toContain('Transacciones');
  });
});
