/** Incremento E · capítulo 15: GovernanceInspector lee el estado del motor y respeta el candado. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GovernanceInspector } from '../src/simulations/warehouse-lake-lakehouse/components/views/GovernanceInspector';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

const SEL = { profile: 'lakehouse', format: 'parquet', optimization: 'all' } as const;
const render = (variant: string, pos: number, hidden: ReadonlySet<string> = new Set()): string =>
  renderToStaticMarkup(createElement(GovernanceInspector, { view: buildView(15, variant, 'lakehouse', SEL, pos), hidden, locked: hidden.size > 0, reducedMotion: true }));
const text = (m: string): string => m.replace(/<[^>]+>/g, ' ').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('GovernanceInspector', () => {
  it('al inicio no inventa decisiones y declara que los controles son simulados', () => {
    const t = render('roles', 0);
    expect(t).toContain('data-testid="gov-empty"');
    expect(text(t)).toContain('SIMULADOS');
  });
  it('roles: matriz con glifo y palabra, y lecturas con motivo', () => {
    const h = render('roles', 10_000);
    expect(h).toContain('data-testid="gov-cell-analyst-raw"');
    expect(h).toMatch(/data-testid="gov-cell-analyst-raw"[^>]*data-allowed="false"/);
    expect(text(h)).toContain('rechazado');
    expect(text(h)).toContain('permitido');
    expect(h).toContain('data-testid="gov-read-analyst-client-none"');
    expect(h).toContain('class="wll-table-wrap"');
  });
  it('clasificación: tabla sin y con enmascaramiento', () => {
    const h = render('classification', 10_000);
    expect(h).toContain('data-testid="gov-read-scientist-detail-clear"');
    expect(h).toContain('data-testid="gov-read-scientist-detail-shown"');
    expect(text(h)).toContain('C01');
  });
  it('auditoría y decisión: bitácora, retención, ganadores', () => {
    const a = render('audit', 10_000);
    expect(a).toContain('data-testid="gov-audit-denied"');
    expect(a).toContain('data-testid="gov-retention-30000"');
    const d = render('decision', 10_000);
    for (const [id, w] of [['W-BI', 'warehouse'], ['W-ARCH', 'lake'], ['W-MIX', 'lakehouse'], ['W-HYB', 'hybrid'], ['W-NONE', 'none']]) expect(d).toMatch(new RegExp(`data-testid="gov-winner-${id}" data-value="${w}"`));
    expect(text(d)).toContain('ILUSTRATIVAS');
  });
  it('bajo el candado oculta con <Masked /> y no filtra cifras', () => {
    const h = render('roles', 10_000, new Set(['gov:matrix', 'gov:reads', 'gov:audit']));
    expect((h.match(/data-masked="true"/g) ?? []).length).toBeGreaterThanOrEqual(3);
    expect(text(h)).not.toContain('175.000');
    const d = render('decision', 10_000, new Set(['gov:decision']));
    expect(d).not.toContain('data-testid="gov-winner-W-BI"');
  });
});
