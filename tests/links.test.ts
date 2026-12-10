import { describe, expect, it } from 'vitest';
import { absoluteHref, parseRoute, simulationHref } from '../src/platform/router';
import { applyLink, canonicalHash, linkParams, type DeepLinkBinding, type LinkState } from '../src/shared/links/deepLink';
import type { LinkManifest } from '../src/shared/links/links';
import { changeMode, unlockAnswers, type Mode, type ModeState } from '../src/shared/modes/modes';

/** Contrato de enlaces profundos (docs/github-pages.md): parser, aplicación al almacén y URL canónica. */

describe('router: parser de fragmentos', () => {
  it('biblioteca, simulador y compatibilidad con los enlaces existentes', () => {
    for (const h of ['', '#', '#/']) expect(parseRoute(h)).toEqual({ name: 'library' });
    expect(parseRoute('#/sim/etl-vs-elt')).toEqual({ name: 'simulation', id: 'etl-vs-elt', params: {}, rejected: [] });
    expect(parseRoute('#/sim/etl-vs-elt/')).toEqual({ name: 'simulation', id: 'etl-vs-elt', params: {}, rejected: [] });
  });

  it('capítulo, variante y modo dentro del fragmento', () => {
    expect(parseRoute('#/sim/etl-vs-elt?chapter=8')).toMatchObject({ params: { chapter: '8' }, rejected: [] });
    expect(parseRoute('#/sim/etl-vs-elt?chapter=8&variant=inner&mode=presentation')).toMatchObject({
      params: { chapter: '8', variant: 'inner', mode: 'presentation' }, rejected: [],
    });
    // El orden de la query no importa; `lab` es alias de `laboratory`.
    expect(parseRoute('#/sim/x?mode=lab&chapter=2')).toMatchObject({ params: { chapter: '2', mode: 'laboratory' } });
    // Identificadores reales con `|` (Data Quality, cap. 15) viajan codificados.
    const href = simulationHref('data-quality', { chapter: '15', variant: 'R05|INT-01' });
    expect(href).toBe('#/sim/data-quality?chapter=15&variant=R05%7CINT-01');
    expect(parseRoute(href)).toMatchObject({ params: { chapter: '15', variant: 'R05|INT-01' }, rejected: [] });
  });

  it('parámetros inválidos se rechazan uno a uno sin invalidar la ruta', () => {
    const r = parseRoute('#/sim/x?chapter=1&foo=2&mode=admin&variant=%3Cscript%3E');
    expect(r).toMatchObject({ name: 'simulation', id: 'x', params: { chapter: '1' } });
    if (r.name !== 'simulation') throw new Error('ruta');
    expect(r.rejected.map((x) => x.key).sort()).toEqual(['foo', 'mode', 'variant']);
    // Repetido: se descartan todos sus valores.
    const d = parseRoute('#/sim/x?chapter=1&chapter=2');
    expect(d).toMatchObject({ params: {}, rejected: [{ key: 'chapter' }] });
    // Parámetros que pretenden desbloquear o inyectar estado se ignoran.
    expect(parseRoute('#/sim/x?unlock=1&answersUnlocked=true&code=1234')).toMatchObject({ params: {}, rejected: [{ key: 'unlock' }, { key: 'answersUnlocked' }, { key: 'code' }] });
  });

  it('rutas que no existen o están mal formadas son inválidas', () => {
    for (const h of ['#/otra', '#/sim/', '#/sim/Mayus', '#/sim/../../etc', '#/sim/a/b', '#/sim/<script>', `#/sim/x?chapter=${'9'.repeat(600)}`]) {
      expect(parseRoute(h).name).toBe('invalid');
    }
  });

  it('la URL absoluta usa el origen y la ruta reales (sin dominio fijo)', () => {
    const loc = { origin: 'https://example.test', pathname: '/Data_Visual_Lab/', search: '' };
    expect(absoluteHref('#/sim/x?chapter=2', loc)).toBe('https://example.test/Data_Visual_Lab/#/sim/x?chapter=2');
    expect(absoluteHref('#/', { origin: 'http://127.0.0.1:4180', pathname: '/Data_Visual_Lab/index.html', search: '' }))
      .toBe('http://127.0.0.1:4180/Data_Visual_Lab/index.html#/');
  });
});

/** Almacén de prueba con las mismas reglas de modos que los simuladores (shared/modes). */
function fakeModule() {
  const manifest: LinkManifest = {
    chapters: [
      { id: '1', title: 'Uno', objectives: ['o1'], variants: [] },
      { id: '2', title: 'Dos', objectives: ['o2'], variants: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }] },
    ],
    modes: ['presentation', 'exploration', 'laboratory', 'evaluation'],
  };
  let chapter = '1';
  let variant: string | null = null;
  let modes: ModeState = { mode: 'exploration', evalCode: null, answersUnlocked: false };
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const binding: DeepLinkBinding = {
    manifest,
    read: (): LinkState => ({ chapter, variant, mode: modes.mode, locked: modes.mode === 'evaluation' && !modes.answersUnlocked }),
    subscribe: (l) => { listeners.add(l); return () => listeners.delete(l); },
    setChapter: (id) => { chapter = id; variant = manifest.chapters.find((c) => c.id === id)?.variants[0]?.id ?? null; emit(); return true; },
    setVariant: (id) => { variant = id; emit(); return true; },
    setMode: (m: Mode) => { const next = changeMode(modes, m); if (!next) return false; modes = next; emit(); return true; },
  };
  return {
    binding,
    enterProtectedEvaluation: () => { modes = changeMode(modes, 'evaluation', 'clave')!; },
    unlock: () => { modes = unlockAnswers(modes, 'clave')!; },
    modes: () => modes,
  };
}

describe('aplicación de un enlace al almacén', () => {
  it('capítulo, después variante y después modo', () => {
    const m = fakeModule();
    expect(applyLink(m.binding, { chapter: '2', variant: 'b', mode: 'laboratory' })).toEqual([]);
    expect(m.binding.read()).toEqual({ chapter: '2', variant: 'b', mode: 'lab', locked: false });
  });

  it('capítulo inexistente y variante de otro capítulo se rechazan sin cambiar el estado', () => {
    const m = fakeModule();
    expect(applyLink(m.binding, { chapter: '99' })).toHaveLength(1);
    expect(m.binding.read().chapter).toBe('1');
    expect(applyLink(m.binding, { chapter: '1', variant: 'a' })).toHaveLength(1);
    expect(m.binding.read().variant).toBeNull();
  });

  it('una evaluación en curso no se abandona por un enlace y nunca se desbloquean respuestas', () => {
    const m = fakeModule();
    m.enterProtectedEvaluation();
    for (const mode of ['exploration', 'presentation', 'laboratory'] as const) {
      expect(applyLink(m.binding, { mode })).toHaveLength(1);
      expect(m.modes()).toMatchObject({ mode: 'evaluation', answersUnlocked: false });
    }
    // Entrar en evaluación desde un enlace la deja con el candado puesto.
    const n = fakeModule();
    expect(applyLink(n.binding, { chapter: '2', variant: 'b', mode: 'evaluation' })).toEqual([]);
    expect(n.binding.read()).toMatchObject({ mode: 'evaluation', locked: true });
    expect(n.modes().answersUnlocked).toBe(false);
  });

  it('el mensaje de rechazo de una variante no repite su identificador', () => {
    const m = fakeModule();
    const [msg] = applyLink(m.binding, { chapter: '2', variant: 'respuesta-correcta' });
    expect(msg).not.toContain('respuesta-correcta');
  });
});

describe('URL canónica y enlaces copiados', () => {
  it('la URL es explícita (capítulo, variante si el capítulo tiene y modo): atrás restaura el estado completo', () => {
    const m = fakeModule();
    expect(canonicalHash('x', m.binding.manifest, m.binding.read())).toBe('#/sim/x?chapter=1&mode=exploration');
    applyLink(m.binding, { chapter: '2' });
    const first = canonicalHash('x', m.binding.manifest, m.binding.read());
    expect(first).toBe('#/sim/x?chapter=2&variant=a&mode=exploration');
    applyLink(m.binding, { variant: 'b', mode: 'presentation' });
    expect(canonicalHash('x', m.binding.manifest, m.binding.read())).toBe('#/sim/x?chapter=2&variant=b&mode=presentation');
    // «Atrás» a la primera entrada: vuelven la variante y el modo, no se conservan los de la pestaña.
    const back = parseRoute(first);
    if (back.name !== 'simulation') throw new Error('ruta');
    expect(applyLink(m.binding, back.params)).toEqual([]);
    expect(m.binding.read()).toEqual({ chapter: '2', variant: 'a', mode: 'exploration', locked: false });
  });

  it('una variante única que el selector no muestra no se escribe en la URL', () => {
    const m = fakeModule();
    m.binding.setVariant('base'); // el almacén tiene variante, pero el capítulo 1 no ofrece selector
    expect(canonicalHash('x', m.binding.manifest, m.binding.read())).toBe('#/sim/x?chapter=1&mode=exploration');
  });

  it('con el candado puesto ni la URL ni el enlace copiado incluyen la variante', () => {
    const m = fakeModule();
    applyLink(m.binding, { chapter: '2', variant: 'b' });
    m.enterProtectedEvaluation();
    const s = m.binding.read();
    expect(s.locked).toBe(true);
    expect(canonicalHash('x', m.binding.manifest, s)).toBe('#/sim/x?chapter=2&mode=evaluation');
    expect(linkParams(m.binding.manifest, s, 'full')).toEqual({ chapter: '2', variant: undefined, mode: 'evaluation' });
    // Con las respuestas autorizadas por el docente, la variante vuelve a poder compartirse.
    m.unlock();
    expect(linkParams(m.binding.manifest, m.binding.read(), 'full')).toEqual({ chapter: '2', variant: 'b', mode: 'evaluation' });
  });

  it('alcances del enlace copiado', () => {
    const m = fakeModule();
    applyLink(m.binding, { chapter: '2', variant: 'a', mode: 'laboratory' });
    const s = m.binding.read();
    expect(linkParams(m.binding.manifest, s, 'simulation')).toEqual({});
    expect(linkParams(m.binding.manifest, s, 'chapter')).toEqual({ chapter: '2' });
    expect(simulationHref('x', linkParams(m.binding.manifest, s, 'full'))).toBe('#/sim/x?chapter=2&variant=a&mode=laboratory');
  });
});
