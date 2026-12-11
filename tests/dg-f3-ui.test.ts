/**
 * Incremento E · F3 (interfaz): hallazgos R2 (candado y fugas) y R4 (accesibilidad y experiencia) de A.18.
 * Pruebas de la interfaz renderizada (marcado estático) y del enlace profundo. El resto de R2-C1 está en `dg-f3-concealment.test.ts`.
 */
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { applyLink } from '../src/shared/links/deepLink';
import { Controls } from '../src/simulations/data-governance/components/Controls';
import { ChapterClosing } from '../src/simulations/data-governance/components/ChapterClosing';
import { NarrativeCard } from '../src/simulations/data-governance/components/NarrativeCard';
import { Stage } from '../src/simulations/data-governance/components/Stage';
import { CatalogBody } from '../src/simulations/data-governance/components/views/CatalogView';
import { ComparatorView } from '../src/simulations/data-governance/components/views/ComparatorView';
import { ContractView } from '../src/simulations/data-governance/components/views/ContractView';
import { EngineView } from '../src/simulations/data-governance/components/views/EngineView';
import { GrantsView } from '../src/simulations/data-governance/components/views/GrantsView';
import { IndicatorsView } from '../src/simulations/data-governance/components/views/IndicatorsView';
import { LifecycleView } from '../src/simulations/data-governance/components/views/LifecycleView';
import { PermissionsBody } from '../src/simulations/data-governance/components/views/PermissionsView';
import { RaciBody } from '../src/simulations/data-governance/components/views/RaciView';
import { BatchPanel } from '../src/simulations/data-governance/components/views/lab/BatchPanel';
import { CasePanel } from '../src/simulations/data-governance/components/views/lab/CasePanel';
import { CHAPTERS } from '../src/simulations/data-governance/content/chapters';
import { variantTag } from '../src/simulations/data-governance/content/variants';
import { LAB_DEFAULTS, contrastRequest, oracleForScript } from '../src/simulations/data-governance/state/lab';
import { resetLab, useLab } from '../src/simulations/data-governance/state/labStore';
import { PHASE_COUNT } from '../src/simulations/data-governance/state/model';
import { latticeModel, requestAsset, requestInstant } from '../src/simulations/data-governance/state/models/catalog';
import { raciModel } from '../src/simulations/data-governance/state/models/raci';
import { linkBinding } from '../src/simulations/data-governance/state/linkBinding';
import { runFor } from '../src/simulations/data-governance/state/run';
import { runScript } from '../src/simulations/data-governance/state/script';
import { modes, useDg } from '../src/simulations/data-governance/state/store';
import { buildView, describe as describeView } from '../src/simulations/data-governance/state/view';
import { CH16_SCRIPT } from '../src/simulations/data-governance/content/chapters/ch16';
import { renderLive, textOf } from './dg-c-render';

const NONE: ReadonlySet<string> = new Set();

function renderWithLab(el: ReactElement): string {
  const initial = useLab.getInitialState() as unknown as Record<string, unknown>;
  const saved = { ...initial };
  Object.assign(initial, useLab.getState());
  try { return renderLive(el); } finally { for (const k of Object.keys(initial)) delete initial[k]; Object.assign(initial, saved); }
}

afterEach(() => {
  modes.setMode('exploration', 'abc');
  useDg.getState().setChapter(1);
  resetLab();
});

describe('R2-A1: con el candado la tarjeta de solicitud muestra el rótulo neutro y no el código del caso', () => {
  it('EngineView: título y aria-label usan variantTag', () => {
    const view = buildView(11, 'sla-incumplido', PHASE_COUNT);
    const code = view.model.request.id;
    const open = renderLive(createElement(EngineView, { view, hidden: NONE, locked: false, reducedMotion: true }));
    expect(open).toContain(`Tarjeta de solicitud ${code}`);
    const locked = renderLive(createElement(EngineView, { view, hidden: NONE, locked: true, reducedMotion: true }));
    const tag = variantTag(view.chapter, view.variant.id);
    expect(locked).toContain(`aria-label="Tarjeta de solicitud ${tag}"`);
    expect(locked).not.toContain(`Tarjeta de solicitud ${code}`);
    expect(textOf(locked)).not.toContain(code);
  });

  it('ninguna variante de ningún capítulo deja su código en la tarjeta con el candado', () => {
    for (const c of CHAPTERS.filter((x) => x.stages.includes('engine'))) {
      for (const v of c.variants) {
        const view = buildView(c.id, v.id, PHASE_COUNT);
        const html = renderLive(createElement(EngineView, { view, hidden: NONE, locked: true, reducedMotion: true }));
        const card = html.match(/<article class="dg-card"[\s\S]*?<\/header>/)?.[0] ?? '';
        expect(card, `${c.id}/${v.id}`).toContain(variantTag(c, v.id));
        expect(card, `${c.id}/${v.id}`).not.toContain(`>${view.model.request.id}<`);
      }
    }
  });

  it('el laboratorio también usa el rótulo neutro en su tarjeta', () => {
    const view = buildView(16, 'a', PHASE_COUNT);
    const html = renderWithLab(createElement(CasePanel, { view, hidden: NONE, locked: true }));
    expect(html).toContain(`Tarjeta de solicitud ${variantTag(view.chapter, 'a')}`);
    expect(html).not.toContain(`Tarjeta de solicitud ${view.model.request.id}`);
  });
});

describe('R2-M1: un enlace profundo no fija la variante con el candado', () => {
  const link = { chapter: '11', variant: 'sla-incumplido', mode: 'evaluation' as const };

  it('entrar en evaluación con ?variant= rechaza la variante con un motivo neutro y no la fija', () => {
    const before = (applyLink(linkBinding, { chapter: '11' }), linkBinding.read().variant);
    const rejected = applyLink(linkBinding, link);
    expect(linkBinding.read()).toMatchObject({ chapter: '11', variant: before, mode: 'evaluation', locked: true });
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).not.toContain('sla-incumplido');
    expect(rejected[0]).not.toMatch(/sla/i);
  });

  it('con el candado ya puesto también se rechaza, exista o no la variante, con el mismo motivo', () => {
    modes.setMode('evaluation', 'abc');
    applyLink(linkBinding, { chapter: '11' });
    const before = linkBinding.read().variant;
    const real = applyLink(linkBinding, { variant: 'sla-incumplido' });
    const fake = applyLink(linkBinding, { variant: 'no-existe' });
    expect(real).toHaveLength(1);
    expect(real).toEqual(fake);
    expect(linkBinding.read().variant).toBe(before);
  });

  it('sin candado la variante se aplica como siempre (también con otro modo)', () => {
    expect(applyLink(linkBinding, { chapter: '11', variant: 'sla-incumplido', mode: 'presentation' })).toEqual([]);
    expect(linkBinding.read()).toMatchObject({ chapter: '11', variant: 'sla-incumplido', mode: 'presentation' });
  });
});

describe('R2-B2: el contraste del laboratorio nunca imprime valores de población', () => {
  it('contrastRequest informa el campo, no los titulares', () => {
    const engine = runScript(CH16_SCRIPT);
    const oracle = oracleForScript(CH16_SCRIPT);
    const id = engine.order[0];
    const tampered = { ...engine, evidence: { ...engine.evidence, [id]: { ...engine.evidence[id], population: ['C-SECRETO-1', 'C-SECRETO-2'] } } };
    const d = contrastRequest(tampered, oracle, id).find((x) => x.field === 'población');
    expect(d).toBeDefined();
    expect(JSON.stringify(d)).not.toContain('C-SECRETO');
  });

  it('CasePanel solo muestra el nombre del campo de cada diferencia', () => {
    const view = buildView(16, 'a', PHASE_COUNT);
    useLab.getState().predict(view.model.requestId, { outcome: 'DENY', principal: 'default-deny' });
    useLab.getState().contrast(view.model.requestId);
    const html = renderWithLab(createElement(CasePanel, { view, hidden: NONE, locked: false }));
    expect(html).toContain('lab-contrast');
    expect(html).not.toMatch(/motor «|oráculo «/);
  });
});

describe('R4-M1/M2: cierre del capítulo', () => {
  it('capítulo 16: la conclusión espera a que el caso se contraste', () => {
    const view = buildView(16, 'a', PHASE_COUNT);
    const closing = () => renderWithLab(createElement(ChapterClosing, { view, hidden: NONE, locked: false }));
    const before = closing();
    expect(before).not.toContain('data-testid="chapter-conclusion"');
    expect(before).toContain('data-testid="chapter-conclusion-pending"');
    expect(textOf(before)).not.toContain('Permitir con obligaciones');
    useLab.getState().predict(view.model.requestId, { outcome: 'PERMIT+O', principal: 'rule-permit' });
    useLab.getState().contrast(view.model.requestId);
    const after = closing();
    expect(after).toContain('data-testid="chapter-conclusion"');
    expect(after).not.toContain('chapter-conclusion-pending');
    // Cambiar la predicción invalida el contraste: la conclusión vuelve a ocultarse.
    useLab.getState().predict(view.model.requestId, { outcome: 'DENY' });
    expect(closing()).not.toContain('data-testid="chapter-conclusion"');
  });

  it('los demás capítulos conservan la conclusión al final', () => {
    for (const c of CHAPTERS.filter((x) => !x.stages.includes('lab'))) {
      const view = buildView(c.id, c.variants[0].id, PHASE_COUNT);
      expect(renderLive(createElement(ChapterClosing, { view, hidden: NONE, locked: false })), `capítulo ${c.id}`).toContain('data-testid="chapter-conclusion"');
    }
  });
});

describe('R4-M3: fases y vistas que no se derivan de ellas', () => {
  it('el anuncio y la línea de progreso no dicen «sin fases aplicadas» ante una vista que ya muestra el estado', () => {
    const view = buildView(13, 'a' in {} ? 'a' : CHAPTERS.find((c) => c.id === 13)!.variants[0].id, 0);
    for (const stage of ['audit', 'impact'] as const) {
      const text = describeView(view, NONE, stage);
      expect(text).not.toMatch(/sin fases aplicadas/i);
      expect(text).toMatch(/instante de la variante/);
    }
    expect(describeView(view, NONE)).not.toMatch(/sin fases aplicadas/i);
  });

  it('la narrativa en la fase 0 no contradice la vista (vista de estado) y conserva su texto con el motor', () => {
    const view = buildView(13, CHAPTERS.find((c) => c.id === 13)!.variants[0].id, 0);
    useDg.getState().setChapter(13);
    useDg.getState().set({ stage: 'audit' });
    const state = textOf(renderLive(createElement(NarrativeCard, { view, hidden: NONE, locked: false })));
    expect(state).not.toContain('Sin fases aplicadas');
    expect(state).toContain('instante de la variante');
    useDg.getState().set({ stage: 'impact' });
    expect(textOf(renderLive(createElement(NarrativeCard, { view, hidden: NONE, locked: false })))).not.toContain('Sin fases aplicadas');
    const engineChapter = buildView(1, 'm01', 0);
    useDg.getState().setChapter(1);
    expect(textOf(renderLive(createElement(NarrativeCard, { view: engineChapter, hidden: NONE, locked: false })))).toContain('Sin fases aplicadas');
  });

  it('el progreso de los controles tampoco lo dice en una vista de estado', () => {
    const view = buildView(13, CHAPTERS.find((c) => c.id === 13)!.variants[0].id, 0);
    useDg.getState().setChapter(13);
    const html = textOf(renderLive(createElement(Controls, { view, mode: modes.getState() as never, hidden: NONE, questions: [] })));
    expect(html).not.toMatch(/sin fases aplicadas/i);
  });

  it('toda vista que no es del motor ni del comparador lleva el aviso visible; el motor y el comparador no', () => {
    const noted: string[] = [];
    for (const c of CHAPTERS) {
      for (const stage of c.stages) {
        useDg.getState().setChapter(c.id);
        useDg.getState().set({ stage });
        const view = buildView(c.id, c.variants[0].id, 0);
        const html = renderLive(createElement(Stage, { view, hidden: NONE, locked: false, reducedMotion: true }));
        const has = html.includes('data-testid="instant-note"');
        if (stage === 'engine' || stage === 'comparator' || stage === 'lab') expect(has, `${c.id}/${stage}`).toBe(false);
        else { expect(has, `${c.id}/${stage}`).toBe(true); noted.push(stage); expect(html).toContain('role="note"'); }
      }
    }
    expect([...new Set(noted)].sort()).toEqual(['audit', 'catalog', 'contract', 'grants', 'impact', 'indicators', 'lifecycle', 'permissions', 'raci']);
  });
});

describe('R4-M4: las variantes cambian lo que se ve', () => {
  const run4 = runFor('ch4');
  const ch4 = CHAPTERS.find((c) => c.id === 4)!;

  it('capítulo 4: la retícula muestra la clasificación en el instante de la variante, no la final', () => {
    const asset = requestAsset(run4, 'M03');
    const before = latticeModel(run4, asset, requestInstant(run4, 'M03'));
    const after = latticeModel(run4, asset, requestInstant(run4, 'M03-reclasificado'));
    const final = latticeModel(run4, asset);
    const col = (m: typeof before) => m.rows.find((r) => r.column === 'correo')!;
    expect(col(before).now).toBe(col(before).base);
    expect(col(after).now).not.toBe(col(after).base);
    expect(col(after).now).toBe(col(final).now);
    expect(col(before).drifted).toBe(false);
    expect(col(after).drifted).toBe(true);
    // Sin instante se conserva el estado final de la ejecución.
    expect(final.at).toBeNull();
    expect(before.at).toBe(requestInstant(run4, 'M03'));
  });

  it('capítulo 4: «antes de la deriva» y «tras reclasificar» dibujan retículas distintas', () => {
    const html = (id: string) => {
      const req = ch4.variants.find((v) => v.id === id)!.request;
      const at = requestInstant(run4, req);
      return renderLive(createElement(CatalogBody, { ficha: null, lattice: latticeModel(run4, requestAsset(run4, req), at), hidden: NONE, reducedMotion: true, initialTab: 'clasificacion', current: req }));
    };
    const a = html('m03');
    const b = html('m03-reclasificado');
    expect(a).not.toBe(b);
    expect(a).toContain('data-testid="lattice-instant"');
    expect(a).toContain('solicitud de la variante');
  });

  it('capítulo 6: la matriz de permisos resalta la solicitud de la variante', () => {
    const run6 = runFor('ch6');
    const a = renderLive(createElement(PermissionsBody, { run: run6, requestId: 'M01', hidden: NONE, reducedMotion: true }));
    const b = renderLive(createElement(PermissionsBody, { run: run6, requestId: 'M21', hidden: NONE, reducedMotion: true }));
    expect(a).toContain('data-current="true"');
    expect(a).toContain('is-current');
    expect(a).not.toBe(b);
    expect(a).toContain('solicitud de la variante');
  });

  it('capítulo 15: el panel de indicadores nombra la solicitud de la variante (y con el candado solo su rótulo neutro)', () => {
    const ch15 = CHAPTERS.find((c) => c.id === 15)!;
    const texts = ch15.variants.map((v) => {
      const view = buildView(15, v.id, PHASE_COUNT);
      const text = (locked: boolean) => textOf(renderLive(createElement(IndicatorsView, { view, hidden: NONE, locked, reducedMotion: true }))).replace(/\s+([:·,.])/g, '$1');
      return { v, open: text(false), locked: text(true) };
    });
    expect(new Set(texts.map((t) => t.open.match(/Solicitud de la variante: [^·]*· t = \d+· \d+ de/)?.[0])).size).toBe(ch15.variants.length);
    for (const t of texts) {
      expect(t.open).toContain(`Solicitud de la variante: ${t.v.request}`);
      expect(t.locked).not.toContain(`Solicitud de la variante: ${t.v.request}`);
      expect(t.locked).toContain(`Solicitud de la variante: ${variantTag(ch15, t.v.id)}`);
    }
  });
});

describe('R4-M5: las matrices con foco móvil son cuadrículas', () => {
  it('RACI: role=grid, filas, celdas y nombres completos', () => {
    const model = raciModel(runFor('ch2'), CHAPTERS.find((c) => c.id === 2)!.variants[0].request);
    const html = renderLive(createElement(RaciBody, { model, hidden: NONE, reducedMotion: true }));
    expect(html).toMatch(/<table[^>]*role="grid"[^>]*data-testid="raci-matrix"|<table[^>]*data-testid="raci-matrix"[^>]*role="grid"/);
    expect(html).toContain('role="row"');
    expect(html).toContain('role="gridcell"');
    expect(html).toMatch(/<span class="sr-only">[^<,]+, [^<]+: <\/span>[^]*?<span class="dg-raci-l">Aprobador y responsable<\/span>/);
    expect(html).not.toMatch(/aria-label="[^"]*[◆●◐○]/);
  });

  it('retícula y permisos: role=grid, filas y celdas', () => {
    const run4 = runFor('ch4');
    const lattice = renderLive(createElement(CatalogBody, { ficha: null, lattice: latticeModel(run4, 'silver.clientes'), hidden: NONE, reducedMotion: true, initialTab: 'clasificacion' }));
    expect(lattice).toMatch(/<table[^>]*role="grid"[^>]*>/);
    expect(lattice).toContain('role="gridcell"');
    expect(lattice).toMatch(/<span class="sr-only">correo, [^<]+: <\/span>/);
    const perm = renderLive(createElement(PermissionsBody, { run: runFor('ch6'), requestId: 'M01', hidden: NONE, reducedMotion: true }));
    expect(perm).toMatch(/<table[^>]*role="grid"[^>]*>/);
    expect(perm).toContain('role="gridcell"');
    expect(perm).toContain('role="row"');
  });
});

describe('R4-B4: una sola parada de tabulación por cuadrícula', () => {
  const stops = (html: string): string[] => [...html.matchAll(/<div[^>]*role="region"[^>]*tabindex="0"[^>]*><table[^>]*role="grid"/g)].map((m) => m[0]);

  it('ninguna cuadrícula con foco móvil va dentro de una región enfocable', () => {
    for (const [id, stage] of [[9, 'comparator'], [10, 'lifecycle'], [11, 'contract'], [7, 'grants'], [8, 'comparator']] as const) {
      const c = CHAPTERS.find((x) => x.id === id)!;
      for (const v of c.variants) {
        useDg.getState().setChapter(id);
        const view = buildView(id, v.id, PHASE_COUNT);
        const props = { view, hidden: NONE, locked: false, reducedMotion: true };
        const Comp = { comparator: ComparatorView, lifecycle: LifecycleView, contract: ContractView, grants: GrantsView }[stage];
        expect(stops(renderLive(createElement(Comp, props))), `${id}/${v.id}/${stage}`).toEqual([]);
      }
    }
  });

  it('el comparador y el ciclo de vida sí dibujan su cuadrícula (la prueba no es vacía)', () => {
    const grid = (id: number, Comp: typeof ComparatorView | typeof LifecycleView) => CHAPTERS.find((c) => c.id === id)!.variants.some((v) => renderLive(createElement(Comp, { view: buildView(id, v.id, PHASE_COUNT), hidden: NONE, locked: false, reducedMotion: true })).includes('role="grid"'));
    expect(grid(9, ComparatorView) || grid(8, ComparatorView)).toBe(true);
    expect(grid(10, LifecycleView)).toBe(true);
  });
});

describe('R4-B1: el estimador del lote', () => {
  const html = (patch: Partial<typeof LAB_DEFAULTS>) => {
    useLab.getState().setParams({ ...LAB_DEFAULTS, ...patch });
    return renderWithLab(createElement(BatchPanel, { hidden: NONE }));
  };

  it('con el campo vacío no muestra NaN: sin estimación y el campo marcado', () => {
    const out = html({ dataSubjects: Number.NaN });
    expect(out).not.toContain('NaN');
    expect(out).toContain('data-level="invalid"');
    expect(out).toMatch(/aria-invalid="true"[^>]*data-testid="lab-dataSubjects"/);
    expect(out).toContain('id="lab-err-dataSubjects"');
    expect(out).toMatch(/data-testid="lab-batch-run"[^>]*disabled|disabled[^>]*data-testid="lab-batch-run"/);
  });

  it('con 0 no muestra «✓ 0 ms»: el campo se marca y no hay estimación', () => {
    const out = html({ requests: 0 });
    expect(out).not.toMatch(/Costo estimado de 0 ms/);
    expect(out).toContain('data-level="invalid"');
    expect(out).toMatch(/aria-invalid="true"[^>]*data-testid="lab-requests"/);
  });

  it('con 401 titulares marca el campo concreto y explica la capacidad medida', () => {
    const out = html({ dataSubjects: 401 });
    expect(out).toMatch(/aria-invalid="true"[^>]*data-testid="lab-dataSubjects"/);
    expect(out).toMatch(/id="lab-err-dataSubjects"[^>]*>[^<]*capacidad medida/);
    expect(out).not.toMatch(/aria-invalid="true"[^>]*data-testid="lab-requests"/);
    expect(out).toContain('data-level="invalid"');
  });

  it('con los valores por defecto hay estimación y ningún campo marcado', () => {
    const out = html({});
    expect(out).not.toContain('aria-invalid');
    expect(out).toMatch(/data-level="(ok|warn)"/);
    expect(out).toMatch(/Costo estimado de \d+ ms/);
  });
});
