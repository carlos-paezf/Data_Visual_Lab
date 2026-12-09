/** Incremento E · capítulo 12 · Versionado y time travel: escenario contra oráculo, contenido y vista. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SnapshotExplorer } from '../src/simulations/warehouse-lake-lakehouse/components/views/SnapshotExplorer';
import { ch12, CH12_VARIANTS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters/ch12';
import { buildE12, E12_VARIANTS } from '../src/simulations/warehouse-lake-lakehouse/integration/scenarios-e12';
import { profileFacts } from '../src/simulations/warehouse-lake-lakehouse/state/facts';
import { readsAt, snapshotModel } from '../src/simulations/warehouse-lake-lakehouse/state/models-e-snap';
import { stateOf } from '../src/simulations/warehouse-lake-lakehouse/state/runs';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';
import { WLL_E12_TERMS } from '../src/shared/glossary/wll-e/ch12';

const SEL = { profile: 'lakehouse', format: 'parquet', optimization: 'all' } as const;
const build = (variantId: keyof typeof E12_VARIANTS) => {
  const r = buildE12({ profile: E12_VARIANTS[variantId], variantId });
  if (r.status !== 'ok') throw new Error(r.reason);
  return r.run;
};
const html = (id: string, focus: 'lake' | 'lakehouse', hidden: ReadonlySet<string> = new Set()) =>
  renderToStaticMarkup(createElement(SnapshotExplorer, { view: buildView(12, id, focus, SEL, 10_000), hidden, locked: hidden.size > 0, reducedMotion: true }));
const text = (m: string) => m.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('capítulo 12 · escenario E12-versioning', () => {
  it('lectura por versión: cada versión devuelve su total y todas equivalen al oráculo', () => {
    const f = profileFacts(build('lectura-por-version'));
    const totals = readsAt(f.run, f.run.steps.length).map((r) => r.total);
    expect(totals).toEqual([280000, 300000, 315000, 240000, 290000, 290000]);
    expect(f.final.every((x) => x.verdict.kind === 'equivalent')).toBe(true);
  });
  it('rollback: versión nueva con padre V5; V5 sigue legible', () => {
    const run = build('rollback');
    const m = snapshotModel(stateOf(run, run.steps.length));
    expect(m.versions.at(-1)).toMatchObject({ id: 6, parent: 5, restoredFrom: 4, state: 'current' });
    const r = readsAt(run, run.steps.length);
    expect(r.map((x) => x.total)).toEqual([290000, 240000, 290000]);
  });
  it('retención: versión expirada es no disponible (no 0) y el almacén perdido también', () => {
    const run = build('retencion-expiracion');
    const r = readsAt(run, run.steps.length);
    expect(r[1]).toMatchObject({ outcome: 'unavailable', reason: 'expired', total: null });
    expect(r[3].total).toBe(240000);
    expect(r[5]).toMatchObject({ outcome: 'unavailable', reason: 'store-lost' });
    const m = snapshotModel(stateOf(run, run.steps.length));
    expect(m.storeLost).toBe(true);
  });
  it('esquema histórico: el nombre viejo funciona en V1 y el nuevo falla', () => {
    const r = readsAt(build('esquema-historico'), 10_000);
    expect(r[0].total).toBe(280000);
    expect(r[1].outcome).toBe('error');
    expect(r[2].total).toBe(300000);
  });
  it('lake: la versión 1 no está disponible', () => {
    const r = readsAt(build('lake-sin-versiones'), 10_000);
    expect(r[1]).toMatchObject({ outcome: 'unavailable', reason: 'versioning-not-supported' });
  });
  it('parámetro inválido se rechaza sin lanzar', () => {
    expect(buildE12({ profile: 'lakehouse', variantId: 'x' }).status).toBe('rejected');
  });
});

describe('capítulo 12 · contenido', () => {
  it('estructura: variantes justificadas, ≤2 núcleo, preguntas con candado, guía y notas', () => {
    expect(ch12.chapter.stages).toEqual(['snapshots']);
    expect(CH12_VARIANTS.length).toBe(5);
    CH12_VARIANTS.forEach((v) => expect(v.note?.length ?? 0).toBeGreaterThan(40));
    expect(ch12.chapter.terms.core.length).toBeLessThanOrEqual(2);
    expect(ch12.questions.length).toBe(7);
    expect(ch12.chapter.notes.length).toBeGreaterThanOrEqual(5);
    expect(ch12.guide?.steps.length ?? 0).toBeGreaterThan(0);
    ch12.questions.forEach((q) => { expect(q.evidence.length).toBeGreaterThan(0); expect(q.answer.length).toBeGreaterThan(0); });
  });
  it('las conclusiones salen de las cifras del motor, sin «NaN» ni «undefined»', () => {
    for (const v of CH12_VARIANTS) {
      const f = profileFacts(build((v.options as { variantId: keyof typeof E12_VARIANTS }).variantId));
      const c = ch12.chapter.conclusion({ ...f, variant: v } as never);
      expect(c).not.toMatch(/NaN|undefined/);
    }
  });
  it('glosario: términos de apoyo definidos una sola vez', () => {
    expect(WLL_E12_TERMS.map((t) => t.id)).toEqual(['table-rollback', 'version-expiration']);
  });
});

describe('capítulo 12 · vista Snapshot Explorer', () => {
  it('muestra la línea de versiones del motor con data-testid estables', () => {
    const h = html('reads', 'lakehouse');
    expect((h.match(/data-testid="snap-version-row"/g) ?? []).length).toBe(6);
    expect(h).toMatch(/data-testid="snap-current"[^>]*data-value="5"/);
    expect(text(h)).toContain('Bytes SIMULADOS');
    expect(text(h)).toContain('● vigente');
  });
  it('expiradas y perdidas llevan glifo y palabra', () => {
    const t = text(html('retention', 'lakehouse'));
    expect(t).toContain('✕ perdida con el almacén');
    expect(t).toContain('no disponible (store-lost)');
  });
  it('Lake: explica que no hay versiones', () => {
    const h = html('lake', 'lake');
    expect(h).toContain('data-testid="snap-no-versions"');
    expect(text(h)).toContain('no disponible (versioning-not-supported)');
  });
  it('con candado oculta lecturas, línea y archivos con <Masked />', () => {
    const h = html('reads', 'lakehouse', new Set(['snap:timeline', 'snap:reads', 'snap:files', 'snap:manifest']));
    expect((h.match(/data-masked="true"/g) ?? []).length).toBeGreaterThanOrEqual(4);
    expect(h).not.toContain('data-testid="snap-version-row"');
    expect(h).not.toContain('data-testid="snap-read-row"');
  });
});
