import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyLink, canonicalHash, type DeepLinkBinding } from '../src/shared/links/deepLink';
import { parseRoute } from '../src/platform/router';
import { LINK_MODES, LINK_VALUE, toLinkMode, type LinkManifest } from '../src/shared/links/links';
import { MODES, type Mode } from '../src/shared/modes/modes';
import type { SimulationModule } from '../src/platform/contracts';

import { batchVsStreaming } from '../src/simulations/batch-vs-streaming';
import { CHAPTERS as BATCH_CHAPTERS } from '../src/simulations/batch-vs-streaming/chapters';
import { linkBinding as batchBinding } from '../src/simulations/batch-vs-streaming/stores/linkBinding';
import { usePlayer } from '../src/simulations/batch-vs-streaming/stores/player';

import { changeDataCapture } from '../src/simulations/change-data-capture';
import { AVAILABLE_CHAPTERS as CDC_CHAPTERS, variantsOf as cdcVariants } from '../src/simulations/change-data-capture/content/chapters';
import { QUESTIONS as CDC_QUESTIONS } from '../src/simulations/change-data-capture/content/questions';
import { linkBinding as cdcBinding } from '../src/simulations/change-data-capture/state/linkBinding';
import { modes as cdcModes, useCdc } from '../src/simulations/change-data-capture/state/store';

import { dataQuality } from '../src/simulations/data-quality';
import { CHAPTERS as DQ_CHAPTERS } from '../src/simulations/data-quality/content/chapters';
import { QUESTIONS as DQ_QUESTIONS } from '../src/simulations/data-quality/content/questions';
import { linkBinding as dqBinding } from '../src/simulations/data-quality/state/linkBinding';
import { modes as dqModes, useDq } from '../src/simulations/data-quality/state/store';

import { etlVsElt } from '../src/simulations/etl-vs-elt';
import { CHAPTERS as ETL_CHAPTERS } from '../src/simulations/etl-vs-elt/content/chapters';
import { QUESTIONS as ETL_QUESTIONS } from '../src/simulations/etl-vs-elt/content/questions';
import { linkBinding as etlBinding } from '../src/simulations/etl-vs-elt/state/linkBinding';
import { modes as etlModes, useEtl } from '../src/simulations/etl-vs-elt/state/store';

import { integrationVsFederation } from '../src/simulations/integration-vs-federation';
import { AVAILABLE_CHAPTERS as IVF_CHAPTERS, variantsOf as ivfVariants } from '../src/simulations/integration-vs-federation/content/chapters';
import { QUESTIONS as IVF_QUESTIONS } from '../src/simulations/integration-vs-federation/content/questions';
import { linkBinding as ivfBinding } from '../src/simulations/integration-vs-federation/state/linkBinding';
import { modes as ivfModes, useIvf } from '../src/simulations/integration-vs-federation/state/store';

import { medallion } from '../src/simulations/medallion';
import { AVAILABLE_CHAPTERS as MED_CHAPTERS, variantsOf as medVariants } from '../src/simulations/medallion/content/chapters';
import { QUESTIONS as MED_QUESTIONS } from '../src/simulations/medallion/content/questions';
import { linkBinding as medBinding } from '../src/simulations/medallion/state/linkBinding';
import { modes as medModes, useMed } from '../src/simulations/medallion/state/store';

import { warehouseLakeLakehouse } from '../src/simulations/warehouse-lake-lakehouse';
import { CHAPTERS as WLL_CHAPTERS, variantsOf as wllVariants } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { QUESTIONS as WLL_QUESTIONS } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { linkBinding as wllBinding } from '../src/simulations/warehouse-lake-lakehouse/state/linkBinding';
import { modes as wllModes, useWll } from '../src/simulations/warehouse-lake-lakehouse/state/store';

import { dataLineage } from '../src/simulations/data-lineage';
import { CHAPTERS as DL_CHAPTERS, variantsOf as dlVariants } from '../src/simulations/data-lineage/content/chapters';
import { QUESTIONS as DL_QUESTIONS } from '../src/simulations/data-lineage/content/questions';
import { linkBinding as dlBinding } from '../src/simulations/data-lineage/state/linkBinding';
import { modes as dlModes, useDl } from '../src/simulations/data-lineage/state/store';

import { dataGovernance } from '../src/simulations/data-governance';
import { CHAPTERS as DG_CHAPTERS, variantsOf as dgVariants } from '../src/simulations/data-governance/content/chapters';
import { QUESTIONS as DG_QUESTIONS } from '../src/simulations/data-governance/content/questions';
import { linkBinding as dgBinding } from '../src/simulations/data-governance/state/linkBinding';
import { modes as dgModes, useDg } from '../src/simulations/data-governance/state/store';

interface CanonChapter { id: number; title: string; objective: string; variants: readonly { id: string; label: string }[] }

interface Case {
  name: string;
  module: SimulationModule;
  binding: DeepLinkBinding;
  /** Contenido canónico tal como lo ve el selector de la cabecera (capítulos disponibles y variantes seleccionables). */
  canon: readonly CanonChapter[];
  answers: readonly string[];
  /** Modos que ofrece la sesión del módulo. */
  offered: readonly Mode[];
  /** Estado real del modo, leído sin pasar por el enlace. */
  raw: () => { mode: Mode; answersUnlocked: boolean };
  /** Acción pública de modo CON código (para montar una evaluación protegida y para restaurar). */
  setMode: (mode: Mode, code?: string) => boolean;
  reset: () => void;
}

const all = <T extends { id: string; label: string }>(vs: readonly T[] | undefined) => vs ?? [];
/** Los selectores de IvF, Medallion, CDC y WLL solo se dibujan con más de una variante. */
const selectable = <T extends { id: string; label: string }>(vs: readonly T[]) => (vs.length > 1 ? vs : []);

const CASES: Case[] = [
  {
    name: 'batch-vs-streaming', module: batchVsStreaming, binding: batchBinding,
    canon: BATCH_CHAPTERS.map((c) => ({ id: c.id, title: c.title, objective: c.objective, variants: all(c.variants) })),
    answers: BATCH_CHAPTERS.flatMap((c) => c.questions.map((q) => q.answer)),
    offered: MODES.map((m) => m.id),
    raw: () => ({ mode: usePlayer.getState().mode, answersUnlocked: usePlayer.getState().answersUnlocked }),
    setMode: (mode, code) => usePlayer.getState().setMode(mode, code),
    reset: () => { usePlayer.getState().setMode('exploration', 'abc'); usePlayer.getState().setChapter(1); },
  },
  {
    name: 'change-data-capture', module: changeDataCapture, binding: cdcBinding,
    canon: CDC_CHAPTERS.map((c) => ({ id: c.id, title: c.title, objective: c.objective, variants: selectable(cdcVariants(c)) })),
    answers: CDC_QUESTIONS.map((q) => q.answer),
    offered: cdcModes.modes.map((m) => m.id),
    raw: () => cdcModes.getState(), setMode: (m, c) => cdcModes.setMode(m, c),
    reset: () => { cdcModes.setMode('exploration', 'abc'); useCdc.getState().setChapter(1); },
  },
  {
    name: 'data-quality', module: dataQuality, binding: dqBinding,
    canon: DQ_CHAPTERS.map((c) => ({ id: c.id, title: c.title, objective: c.objective, variants: all(c.variants) })),
    answers: DQ_QUESTIONS.map((q) => q.answer),
    offered: dqModes.modes.map((m) => m.id),
    raw: () => dqModes.getState(), setMode: (m, c) => dqModes.setMode(m, c),
    reset: () => { dqModes.setMode('exploration', 'abc'); useDq.getState().setChapter(1); },
  },
  {
    name: 'etl-vs-elt', module: etlVsElt, binding: etlBinding,
    canon: ETL_CHAPTERS.map((c) => ({ id: c.id, title: c.title, objective: c.objective, variants: all(c.variants) })),
    answers: ETL_QUESTIONS.map((q) => q.answer),
    offered: etlModes.modes.map((m) => m.id),
    raw: () => etlModes.getState(), setMode: (m, c) => etlModes.setMode(m, c),
    reset: () => { etlModes.setMode('exploration', 'abc'); useEtl.getState().setChapter(1); },
  },
  {
    name: 'integration-vs-federation', module: integrationVsFederation, binding: ivfBinding,
    canon: IVF_CHAPTERS.map((c) => ({ id: c.id, title: c.title, objective: c.objective, variants: selectable(ivfVariants(c)) })),
    answers: IVF_QUESTIONS.map((q) => q.answer),
    offered: ivfModes.modes.map((m) => m.id),
    raw: () => ivfModes.getState(), setMode: (m, c) => ivfModes.setMode(m, c),
    reset: () => { ivfModes.setMode('exploration', 'abc'); useIvf.getState().setChapter(1); },
  },
  {
    name: 'medallion', module: medallion, binding: medBinding,
    canon: MED_CHAPTERS.map((c) => ({ id: c.id, title: c.title, objective: c.objective, variants: selectable(medVariants(c)) })),
    answers: MED_QUESTIONS.map((q) => q.answer),
    offered: medModes.modes.map((m) => m.id),
    raw: () => medModes.getState(), setMode: (m, c) => medModes.setMode(m, c),
    reset: () => { medModes.setMode('exploration', 'abc'); useMed.getState().setChapter(1); },
  },
  {
    name: 'warehouse-lake-lakehouse', module: warehouseLakeLakehouse, binding: wllBinding,
    canon: WLL_CHAPTERS.map((c) => ({ id: c.id, title: c.title, objective: c.objective, variants: selectable(wllVariants(c)) })),
    answers: WLL_QUESTIONS.map((q) => q.answer),
    offered: wllModes.modes.map((m) => m.id),
    raw: () => wllModes.getState(), setMode: (m, c) => wllModes.setMode(m, c),
    reset: () => { wllModes.setMode('exploration', 'abc'); useWll.getState().setChapter(1); },
  },
  {
    // Primer módulo con un subconjunto de modos (sin «laboratorio»: el laboratorio es el capítulo 16).
    name: 'data-lineage', module: dataLineage, binding: dlBinding,
    canon: DL_CHAPTERS.map((c) => ({ id: c.id, title: c.title, objective: c.objective, variants: selectable(dlVariants(c)) })),
    answers: DL_QUESTIONS.map((q) => q.answer),
    offered: dlModes.modes.map((m) => m.id),
    raw: () => dlModes.getState(), setMode: (m, c) => dlModes.setMode(m, c),
    reset: () => { dlModes.setMode('exploration', 'abc'); useDl.getState().setChapter(1); },
  },
  {
    // Un solo capítulo con contenido (Incremento C); los pendientes no son destinos de enlace.
    name: 'data-governance', module: dataGovernance, binding: dgBinding,
    canon: DG_CHAPTERS.map((c) => ({ id: c.id, title: c.title, objective: c.objective, variants: selectable(dgVariants(c)) })),
    answers: DG_QUESTIONS.map((q) => q.answer),
    offered: dgModes.modes.map((m) => m.id),
    raw: () => dgModes.getState(), setMode: (m, c) => dgModes.setMode(m, c),
    reset: () => { dgModes.setMode('exploration', 'abc'); useDg.getState().setChapter(1); },
  },
];

/** Importaciones estáticas (no de solo tipos) de un archivo TypeScript, resueltas a archivos del repositorio. */
function runtimeImports(file: string): { local: string[]; external: string[]; assets: string[] } {
  const text = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const local: string[] = []; const external: string[] = []; const assets: string[] = [];
  const re = /^\s*(?:import|export)\s+(type\s+)?(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/gm;
  for (const m of text.matchAll(re)) {
    if (m[1]) continue;
    const spec = m[2];
    if (!spec.startsWith('.')) { external.push(spec); continue; }
    if (/\.(css|svg|png)$/.test(spec)) { assets.push(spec); continue; }
    const base = resolve(dirname(file), spec);
    const found = [`${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')].find((p) => existsSync(p) && statSync(p).isFile());
    if (found) local.push(found); else external.push(`NO-RESUELTO:${spec}`);
  }
  return { local, external, assets };
}

function closure(entry: string): { files: string[]; external: string[]; assets: string[] } {
  const seen = new Set<string>(); const external = new Set<string>(); const assets = new Set<string>();
  const walk = (f: string) => {
    if (seen.has(f)) return;
    seen.add(f);
    const r = runtimeImports(f);
    r.external.forEach((e) => external.add(e)); r.assets.forEach((a) => assets.add(a));
    r.local.forEach(walk);
  };
  walk(entry);
  return { files: [...seen], external: [...external], assets: [...assets] };
}

describe.each(CASES)('Enlaces profundos: $name', (c) => {
  const manifest = (): Promise<LinkManifest> => c.module.manifest!();
  afterEach(() => c.reset());

  it('el módulo expone el manifiesto y es el mismo que usa el enlace', async () => {
    expect(typeof c.module.manifest).toBe('function');
    expect(await manifest()).toBe(c.binding.manifest);
  });

  it('el manifiesto coincide con el contenido canónico', async () => {
    const m = await manifest();
    expect(m.chapters.map((x) => x.id)).toEqual(c.canon.map((x) => String(x.id)));
    m.chapters.forEach((ch, i) => {
      const canon = c.canon[i];
      expect(ch.title).toBe(canon.title);
      expect(ch.objectives).toEqual([canon.objective]);
      expect(ch.variants).toEqual(canon.variants.map((v) => ({ id: v.id, title: v.label })));
    });
    expect(m.modes).toEqual(c.offered.map(toLinkMode));
    // Cada módulo ofrece un subconjunto de LINK_MODES con «exploración» y «evaluación»; Data Lineage no ofrece «laboratorio».
    expect(m.modes.every((x) => LINK_MODES.includes(x))).toBe(true);
    expect(m.modes).toEqual(expect.arrayContaining(['exploration', 'evaluation']));
  });

  it('identificadores únicos y con el formato admitido', async () => {
    const m = await manifest();
    expect(new Set(m.chapters.map((x) => x.id)).size).toBe(m.chapters.length);
    for (const ch of m.chapters) {
      expect(ch.id).toMatch(LINK_VALUE);
      expect(new Set(ch.variants.map((v) => v.id)).size).toBe(ch.variants.length);
      for (const v of ch.variants) { expect(v.id).toMatch(LINK_VALUE); expect(v.title.length).toBeGreaterThan(0); }
    }
  });

  it('el manifiesto no contiene respuestas de las preguntas', async () => {
    const text = JSON.stringify(await manifest());
    const answers = c.answers.filter((a) => a.trim().length > 0);
    expect(answers.length).toBeGreaterThan(0);
    for (const a of answers) expect(text.includes(a)).toBe(false);
  });

  it('links.ts no arrastra React, CSS, almacenes ni componentes', () => {
    const { files, external, assets } = closure(join(__dirname, '..', 'src', 'simulations', c.module.meta.id, 'links.ts'));
    expect(assets).toEqual([]);
    expect(files.filter((f) => f.endsWith('.tsx'))).toEqual([]);
    expect(external.filter((e) => /^(react|react-dom|zustand)(\/|$)/.test(e) || e.startsWith('NO-RESUELTO'))).toEqual([]);
    expect(files.filter((f) => /[\\/](components|app)[\\/]|[\\/]state[\\/]store\.ts$|[\\/]stores[\\/]/.test(f))).toEqual([]);
  });

  it('aplicar un enlace deja el almacén en cada capítulo y variante', async () => {
    const m = await manifest();
    for (const ch of m.chapters) {
      expect(applyLink(c.binding, { chapter: ch.id })).toEqual([]);
      expect(c.binding.read().chapter).toBe(ch.id);
      for (const v of ch.variants) {
        expect(applyLink(c.binding, { chapter: ch.id, variant: v.id })).toEqual([]);
        const s = c.binding.read();
        expect(s.chapter).toBe(ch.id);
        expect(s.variant).toBe(v.id);
      }
    }
  });

  it('ida y vuelta: la URL canónica de cada estado se aplica sin rechazos y restaura ese estado (atrás, recarga)', async () => {
    const m = await manifest();
    const states: string[] = [];
    for (const ch of m.chapters) {
      for (const variant of [undefined, ...ch.variants.map((v) => v.id)]) {
        for (const mode of (['presentation', 'laboratory', 'exploration'] as const).filter((x) => m.modes.includes(x))) {
          expect(applyLink(c.binding, { chapter: ch.id, variant, mode })).toEqual([]);
          states.push(canonicalHash(c.module.meta.id, m, c.binding.read()));
        }
      }
    }
    // Se recorren en orden inverso, como «atrás»: cada URL describe un estado completo.
    for (const hash of states.reverse()) {
      const route = parseRoute(hash);
      if (route.name !== 'simulation') throw new Error(`ruta canónica inválida: ${hash}`);
      expect(route.rejected).toEqual([]);
      expect(applyLink(c.binding, route.params), hash).toEqual([]);
      expect(canonicalHash(c.module.meta.id, m, c.binding.read())).toBe(hash);
    }
  });

  it('al entrar a un capítulo la variante predeterminada es la primera del manifiesto', async () => {
    const m = await manifest();
    for (const ch of m.chapters) {
      applyLink(c.binding, { chapter: ch.id });
      if (ch.variants.length > 0) {
        expect(c.binding.read().variant).toBe(ch.variants[0].id);
        expect(applyLink(c.binding, { chapter: ch.id, variant: ch.variants[0].id })).toEqual([]);
      }
    }
  });

  it('rechaza un capítulo inexistente sin cambiar el capítulo', async () => {
    const m = await manifest();
    const target = m.chapters[m.chapters.length - 1].id;
    applyLink(c.binding, { chapter: target });
    for (const bad of ['0', '9999', 'x', '01']) {
      expect(applyLink(c.binding, { chapter: bad }).length).toBe(1);
      expect(c.binding.read().chapter).toBe(target);
    }
  });

  it('rechaza la variante de otro capítulo', async () => {
    const m = await manifest();
    let tried = 0;
    for (const a of m.chapters) {
      for (const b of m.chapters) {
        if (a === b) continue;
        const foreign = b.variants.find((v) => !a.variants.some((w) => w.id === v.id));
        if (!foreign) continue;
        applyLink(c.binding, { chapter: a.id });
        const before = c.binding.read().variant;
        expect(applyLink(c.binding, { variant: foreign.id }).length).toBe(1);
        expect(c.binding.read().chapter).toBe(a.id);
        expect(c.binding.read().variant).toBe(before);
        tried++;
      }
    }
    // TODO(Incremento D): eliminar esta relajación (y el `return` siguiente) cuando data-governance tenga varios capítulos.
    if (m.chapters.length < 2) {
      // Con un solo capítulo no hay variante ajena: se comprueba que una variante desconocida se rechaza sin mover el estado.
      const only = m.chapters[0];
      applyLink(c.binding, { chapter: only.id });
      const before = c.binding.read();
      expect(applyLink(c.binding, { variant: 'no-existe' }).length).toBe(1);
      expect(c.binding.read()).toEqual(before);
      return;
    }
    expect(tried).toBeGreaterThan(0);
  });

  it('con la evaluación protegida el enlace no cambia el modo y el candado sigue puesto', () => {
    expect(c.setMode('evaluation', 'abc')).toBe(true);
    expect(c.binding.read()).toMatchObject({ mode: 'evaluation', locked: true });
    for (const mode of ['exploration', 'presentation', 'laboratory'] as const) {
      expect(applyLink(c.binding, { mode }).length).toBe(1);
      expect(c.binding.read()).toMatchObject({ mode: 'evaluation', locked: true });
      expect(c.raw()).toMatchObject({ mode: 'evaluation', answersUnlocked: false });
    }
    // Pedir la evaluación estando en ella no cambia nada.
    expect(applyLink(c.binding, { mode: 'evaluation' })).toEqual([]);
    expect(c.binding.read().locked).toBe(true);
  });

  it('el almacén rechaza el cambio de modo sin código (el enlace nunca lo aporta)', () => {
    c.setMode('evaluation', 'abc');
    expect(c.binding.setMode('exploration')).toBe(false);
    expect(c.binding.read()).toMatchObject({ mode: 'evaluation', locked: true });
  });

  it('entrar en evaluación por enlace deja el candado puesto y nunca desbloquea respuestas', () => {
    expect(c.binding.read().mode).toBe('exploration');
    expect(applyLink(c.binding, { mode: 'evaluation' })).toEqual([]);
    expect(c.binding.read()).toMatchObject({ mode: 'evaluation', locked: true });
    expect(c.raw().answersUnlocked).toBe(false);
  });

  it('cada modo no evaluativo se aplica por enlace; uno no ofrecido se rechaza sin cambiar el modo', () => {
    const offered = c.offered.map(toLinkMode);
    for (const mode of LINK_MODES.filter((m) => m !== 'evaluation' && !offered.includes(m))) {
      const before = c.binding.read().mode;
      expect(applyLink(c.binding, { mode }).length).toBeGreaterThan(0);
      expect(c.binding.read().mode).toBe(before);
    }
    for (const mode of offered.filter((m) => m !== 'evaluation')) {
      expect(applyLink(c.binding, { mode })).toEqual([]);
      expect(c.binding.read().mode).toBe(mode === 'laboratory' ? 'lab' : mode);
      expect(c.binding.read().locked).toBe(false);
    }
  });

  it('subscribe notifica cambios de capítulo y de modo, y se puede cancelar', async () => {
    const m = await manifest();
    let calls = 0;
    const off = c.binding.subscribe(() => { calls++; });
    const last = m.chapters[m.chapters.length - 1];
    applyLink(c.binding, { chapter: last.id });
    // TODO(Incremento D): eliminar esta relajación (basta `applyLink(chapter: last.id)`) cuando data-governance tenga varios capítulos.
    // Con un solo capítulo, abrirlo de nuevo no cambia nada: el cambio de estado lo da una variante distinta de la inicial.
    if (calls === 0 && last.variants.length > 1) applyLink(c.binding, { variant: last.variants[1].id });
    const afterChapter = calls;
    expect(afterChapter).toBeGreaterThan(0);
    applyLink(c.binding, { mode: 'presentation' });
    expect(calls).toBeGreaterThan(afterChapter);
    off();
    const frozen = calls;
    applyLink(c.binding, { mode: 'exploration' });
    expect(calls).toBe(frozen);
  });
});
