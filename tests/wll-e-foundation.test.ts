import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MetricsPanel } from '../src/simulations/warehouse-lake-lakehouse/components/MetricsPanel';
import { METRIC_CATALOG } from '../src/simulations/warehouse-lake-lakehouse/domain';
import { metricInfo, metricsAt, WAREHOUSE_METRIC_TEXT } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';
import { PENDING_CHAPTERS, CHAPTERS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { STAGE_IDS } from '../src/simulations/warehouse-lake-lakehouse/content/stages';

const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;

describe('Incremento E · base: hallazgos de Opus del Incremento D', () => {
  it('(a) en el Warehouse las métricas de archivos se rotulan como segmentos internos del motor, con los mismos valores', () => {
    const view = buildView(3, 'estrella', 'warehouse', SEL, 30);
    const html = renderToStaticMarkup(createElement(MetricsPanel, { view, hidden: new Set<string>() }));
    expect(html).toContain('Segmentos físicos simulados (internos del motor)');
    expect(html).toContain('Segmentos activos (internos del motor)');
    expect(html).not.toMatch(/Archivos (físicos|activos|obsoletos|huérfanos)/);
    // los valores y el catálogo del dominio no cambian
    const ids = view.focus.metrics.map((m) => m.id);
    expect(ids).toContain('physicalFiles');
    expect(METRIC_CATALOG.find((m) => m.id === 'physicalFiles')?.label).toBe('Archivos físicos simulados');
    expect(view.focus.metrics).toEqual(metricsAt(view.focus.run, view.focus.position));
  });
  it('(a) Lake y Lakehouse conservan los rótulos de archivos', () => {
    for (const [ch, v, p] of [[4, 'sin-catalogo', 'lake'], [5, 'commit', 'lakehouse']] as const) {
      const view = buildView(ch, CHAPTERS.find((c) => c.id === ch)!.variants[0].id ?? v, p, SEL, 20);
      const html = renderToStaticMarkup(createElement(MetricsPanel, { view, hidden: new Set<string>() }));
      expect(html, `capítulo ${ch}`).toContain('Archivos físicos simulados');
      expect(html).not.toContain('internos del motor');
    }
    expect(metricInfo('physicalFiles', 'lakehouse').label).toBe('Archivos físicos simulados');
    expect(Object.keys(WAREHOUSE_METRIC_TEXT).sort()).toEqual(['activeFiles', 'obsoleteFiles', 'orphanFiles', 'physicalFiles']);
  });
  it('los 16 capítulos están disponibles y hay 12 vistas de inspección', () => {
    expect(PENDING_CHAPTERS).toEqual([]);
    expect(CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(STAGE_IDS.length).toBe(12);
  });
});
