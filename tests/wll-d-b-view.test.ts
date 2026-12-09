/** Incremento D · fork B · vistas FileFormatExplorer, ParquetInspector y MetadataExplorer: las cifras de la vista son las del dominio. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FileFormatExplorer } from '../src/simulations/warehouse-lake-lakehouse/components/views/FileFormatExplorer';
import { MetadataExplorer } from '../src/simulations/warehouse-lake-lakehouse/components/views/MetadataExplorer';
import { ParquetInspector, PARQUET_SIM_LABEL } from '../src/simulations/warehouse-lake-lakehouse/components/views/ParquetInspector';
import { fmtInt } from '../src/simulations/warehouse-lake-lakehouse/content/format';
import { storageObjects, metadataModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-d';
import { queriesOf, totalsOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const NONE = new Set<string>();
const render = (C: typeof FileFormatExplorer, view: ReturnType<typeof buildView>, hidden: ReadonlySet<string> = NONE): string =>
  renderToStaticMarkup(createElement(C, { view, hidden, locked: hidden.size > 0, reducedMotion: true }));
const text = (m: string): string => m.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const attr = (m: string, testId: string, name: string): string | null => new RegExp(`data-testid="${testId}"[^>]*?${name}="([^"]*)"`).exec(m)?.[1] ?? null;
const end = (ch: number, v: string, focus: 'lake' | 'lakehouse') => buildView(ch, v, focus, SEL, 10_000);

describe('FileFormatExplorer', () => {
  const view = end(6, 'same', 'lake');
  const html = render(FileFormatExplorer, view);
  const objs = storageObjects(view.focus.state);
  const reads = queriesOf(view.focus.run).map((q) => totalsOf(q.operators).bytesSimulated);
  it('muestra los cuatro formatos con tamaño y bytes leídos iguales a los del dominio', () => {
    ['csv', 'json', 'avro', 'parquet'].forEach((f, i) => {
      expect(html).toContain(`data-testid="format-row-${f}"`);
      expect(attr(html, `format-size-${f}`, 'data-value')).toBe(String(objs.find((o) => o.format === f)!.bytes));
      expect(attr(html, `format-read-${f}`, 'data-value')).toBe(String(reads[i]));
    });
  });
  it('propiedades: orientación, tipos, identificador, estadísticas y pie fijo', () => {
    const t = text(html);
    expect(html).toContain('data-testid="format-orientation-parquet"');
    expect(t).toContain('por columnas');
    expect(t).toContain('por filas');
    expect(t).toContain('todo texto');
    expect(t).toContain('Identificador de campo');
    expect(t).toContain('Bytes SIMULADOS');
    expect(t).toContain('no hay codificación binaria ni compresión real');
  });
  it('las tablas son regiones accesibles desplazables y los veredictos no dependen del color', () => {
    expect((html.match(/class="wll-table-wrap"/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect((html.match(/role="region"/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(html).toContain('tabindex="0"');
    expect(text(html)).toContain('equivalente al oráculo');
  });
  it('al inicio los formatos aún no puestos se rotulan y nada es 0 inventado', () => {
    const start = render(FileFormatExplorer, buildView(6, 'same', 'lake', SEL, 0));
    expect(text(start)).toContain('aún no puesto');
    expect(text(start)).toContain('aún no consultado');
  });
  it('bajo el candado oculta tamaños, bytes y resultados con <Masked />', () => {
    const locked = render(FileFormatExplorer, view, new Set(['formats:sizes', 'formats:read', 'formats:result']));
    expect((locked.match(/data-masked="true"/g) ?? []).length).toBeGreaterThanOrEqual(8);
    for (const o of objs.filter((x) => x.format === 'json')) expect(text(locked)).not.toContain(fmtInt(o.bytes));
    expect(text(locked)).not.toContain('equivalente al oráculo');
  });
  it('variante con divergencia: muestra la lectura intermedia DIVERGENTE', () => {
    const t = text(render(FileFormatExplorer, end(6, 'parquet-lake', 'lake')));
    expect(t).toContain('lectura intermedia');
    expect(t).toContain('DIVERGENTE del oráculo');
  });
});

describe('ParquetInspector', () => {
  const view = end(6, 'same', 'lake');
  it('rótulo de bytes SIMULADOS siempre visible, selectores accesibles y pie con las cifras del archivo', () => {
    const html = render(ParquetInspector, view);
    const parquet = storageObjects(view.focus.state).find((f) => f.format === 'parquet')!;
    expect(text(html)).toContain(PARQUET_SIM_LABEL);
    expect(html).toContain('data-testid="parquet-file-select"');
    expect(html).toContain('aria-label="Archivo Parquet"');
    expect(html).toContain('aria-label="Grupo de filas"');
    expect(text(html)).toContain(parquet.detail!.groups[0].id);
    expect(html).toMatch(/data-testid="parquet-footer-bytes">32</);
    expect(html).toMatch(new RegExp(`data-testid="parquet-group-count">${parquet.detail!.groups.length}<`));
    const g = parquet.detail!.groups[0];
    for (const [c, s] of Object.entries(g.stats!)) expect(html).toContain(`data-testid="parquet-stat-${c}"`), expect(text(html)).toContain(String(s.nulls));
    for (const c of g.chunks) expect(html).toContain(`data-testid="parquet-chunk-${c.column}"`);
  });
  it('mensaje claro si no hay Parquet y el rótulo sigue visible', () => {
    const none = render(ParquetInspector, buildView(8, 'rename-name', 'lake', SEL, 10_000));
    expect(none).toContain('data-testid="parquet-empty"');
    expect(text(none)).toContain('No hay archivos Parquet');
    expect(text(none)).toContain(PARQUET_SIM_LABEL);
  });
  it('bajo el candado enmascara pie, grupos, estadísticas y fragmentos', () => {
    const locked = render(ParquetInspector, view, new Set(['parquet:footer', 'parquet:groups', 'parquet:stats', 'parquet:chunks']));
    expect((locked.match(/data-masked="true"/g) ?? []).length).toBe(4);
    expect(text(locked)).toContain(PARQUET_SIM_LABEL);
  });
});

describe('MetadataExplorer', () => {
  it('Lakehouse con catálogo: esquema por fieldId, manifiesto con estadísticas, versiones y entrada de catálogo', () => {
    const view = end(8, 'catalog', 'lakehouse');
    const m = metadataModel(view.focus.state);
    const html = render(MetadataExplorer, view);
    const t = text(html);
    for (const sc of m.schemas) expect(html).toContain(`data-testid="meta-schema-${sc.id}"`);
    expect(m.schemas.at(-1)!.fields.map((f) => f.id)).toEqual([1, 2, 3, 4]);
    expect((html.match(/data-testid="meta-manifest-row"/g) ?? []).length).toBe(m.manifest.length);
    expect((html.match(/data-testid="meta-version-row"/g) ?? []).length).toBe(m.versions.length);
    expect(html).toMatch(/data-testid="meta-registered-version">2</);
    expect(t).toContain(m.catalog!.owner!);
    expect(t).toContain(m.catalog!.steward!);
    expect(t).toContain('catálogo desactualizado'.slice(0, 0) || 'catalogado y consistente');
    expect(html).not.toContain('data-testid="meta-no-table"');
  });
  it('catálogo desactualizado tras un commit no registrado', () => {
    const run = buildView(8, 'catalog', 'lakehouse', SEL, 0).focus.run;
    const pos = run.steps.findIndex((s) => s.kind === 'inspect' && s.metrics['stale'] === 1) + 1;
    const t = text(render(MetadataExplorer, buildView(8, 'catalog', 'lakehouse', SEL, pos)));
    expect(t).toContain('catálogo desactualizado');
    expect(t).toContain('conoce la versión 1 y la vigente es 2');
  });
  it('evolución por fieldId: dos esquemas, mismo identificador, 0 archivos reescritos', () => {
    const view = end(8, 'rename-fieldid', 'lakehouse');
    const html = render(MetadataExplorer, view);
    const m = metadataModel(view.focus.state);
    const named = m.schemas.filter((s) => s.fields.length > 0);
    expect(named.length).toBe(2);
    for (const sc of named) expect(html).toContain(`data-testid="meta-schema-${sc.id}"`);
    expect(named[0].fields.find((f) => f.id === 3)!.name).toBe('importe');
    expect(named[1].fields.find((f) => f.id === 3)!.name).toBe('monto');
    expect(html).toMatch(/data-testid="meta-files-rewritten" data-value="0">0</);
    expect(text(html)).toContain('«monto»');
  });
  it('Lake sin metadatos de tabla: mensaje con motivo y esquema de lectura del consumidor', () => {
    const view = end(8, 'rename-name', 'lake');
    const html = render(MetadataExplorer, view);
    expect(html).toContain('data-testid="meta-no-table"');
    expect(text(html)).toContain('El perfil no tiene metadatos de tabla');
    expect(html).toContain('data-testid="meta-no-table-reason"');
    expect(html).not.toContain('data-testid="meta-manifest"');
    expect(text(html)).toContain('Esquema de lectura');
    expect(html).toMatch(/data-testid="meta-files-rewritten" data-value="0">0</);
    expect(text(html)).toContain('DIVERGENTE del oráculo');
  });
  it('funciona con ejecuciones de otros capítulos (contrato de d-common) sin lanzar', () => {
    for (const [ch, v, f] of [[1, 's0', 'lakehouse'], [1, 's0', 'lake'], [9, 'complete', 'lake']] as const) {
      expect(() => render(MetadataExplorer, buildView(ch, v, f, SEL, 10_000))).not.toThrow();
    }
  });
  it('bajo el candado enmascara catálogo, inspección y evolución', () => {
    const view = end(8, 'catalog', 'lakehouse');
    const locked = render(MetadataExplorer, view, new Set(['meta:catalog', 'meta:findings', 'meta:evolution', 'meta:reads']));
    expect((locked.match(/data-masked="true"/g) ?? []).length).toBe(4);
    expect(text(locked)).not.toContain(metadataModel(view.focus.state).catalog!.steward!);
  });
});
