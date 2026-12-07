import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { answersLocked, changeMode, codeMark, createModeSession, evalStorage, initialModeState, unlockAnswers, type ModeState } from '../src/shared/modes/modes';
import { createStepPlayback } from '../src/shared/playback/stepPlayback';

/** Almacén de sesión mínimo: las pruebas se ejecutan sin navegador. */
function fakeSessionStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => { data.set(k, v); },
    removeItem: (k: string) => { data.delete(k); },
    keys: () => [...data.keys()],
  };
}

describe('contrato de reproducción: controlador por pasos (sin reloj simulado)', () => {
  it('QA3-05 · un paso es exactamente ±1: cualquier otro valor se ignora', () => {
    const p = createStepPlayback({ steps: 11 });
    p.step(1);
    for (const bad of [NaN, 5, 0, -3, 1.5]) p.step(bad as 1);
    expect(p.getSnapshot().position).toBe(1);
    expect(p.getSnapshot().positionLabel).toBe('Paso 1 de 11');
  });

  it('la posición lógica se mide en pasos y el progreso visual va de 0 a 1', () => {
    const p = createStepPlayback({ steps: 4 });
    expect(p.getSnapshot()).toMatchObject({ status: 'idle', position: 0, min: 0, max: 4, progress: 0, positionLabel: 'Paso 0 de 4', rangeLabel: '4 pasos' });
    expect(p.getSnapshot().simulatedMs).toBeUndefined();
    p.step(1); p.step(1);
    expect(p.getSnapshot()).toMatchObject({ status: 'paused', position: 2, progress: 0.5, canStepBack: true, canStepForward: true });
    p.step(-1);
    expect(p.getSnapshot().position).toBe(1);
    p.seek(99);
    expect(p.getSnapshot()).toMatchObject({ status: 'ended', position: 4, progress: 1, canStepForward: false });
    p.restart();
    expect(p.getSnapshot()).toMatchObject({ status: 'idle', position: 0, canStepBack: false, canRestart: false });
  });

  it('la instantánea es estable mientras nada cambia y nueva tras cada cambio', () => {
    const p = createStepPlayback({ steps: 3 });
    const a = p.getSnapshot();
    expect(p.getSnapshot()).toBe(a);
    p.step(-1); // sin efecto en el extremo
    expect(p.getSnapshot()).toBe(a);
    p.step(1);
    expect(p.getSnapshot()).not.toBe(a);
  });

  it('la reproducción automática avanza un paso por intervalo de tiempo real y se detiene al final', () => {
    const p = createStepPlayback({ steps: 2, intervalMs: 100, capabilities: { speeds: [1, 2] } });
    p.play();
    expect(p.getSnapshot().status).toBe('playing');
    p.tick(60, 0);
    expect(p.getSnapshot().position).toBe(0);
    p.tick(60, 60);
    expect(p.getSnapshot()).toMatchObject({ position: 1, status: 'playing' });
    p.setSpeed(2);
    p.tick(50, 120);
    expect(p.getSnapshot()).toMatchObject({ position: 2, status: 'ended' });
    expect(p.getSnapshot().elapsedMs).toBe(170);
    p.tick(500, 600); // ya no reproduce: no avanza ni cuenta tiempo
    expect(p.getSnapshot().elapsedMs).toBe(170);
  });

  it('las capacidades desactivadas no actúan y se reflejan en la disponibilidad', () => {
    const p = createStepPlayback({ steps: 3, capabilities: { autoplay: false, stepBack: false, seek: false } });
    p.play();
    expect(p.getSnapshot().status).toBe('idle');
    p.step(1);
    p.step(-1);
    p.seek(3);
    expect(p.getSnapshot()).toMatchObject({ position: 1, canPlay: false, canStepBack: false, canSeek: false });
    p.setSpeed(4);
    expect(p.getSnapshot().speed).toBe(1);
  });

  it('las suscripciones se cancelan y dos controladores no comparten estado', () => {
    const a = createStepPlayback({ steps: 3 });
    const b = createStepPlayback({ steps: 3, unit: { singular: 'etapa', plural: 'etapas' } });
    let calls = 0;
    const off = a.subscribe(() => { calls++; });
    a.step(1);
    expect(calls).toBe(1);
    off();
    a.step(1);
    expect(calls).toBe(1);
    expect(b.getSnapshot()).toMatchObject({ position: 0, positionLabel: 'Etapa 0 de 3', rangeLabel: '3 etapas' });
  });
});

describe('modos docentes compartidos', () => {
  const base: ModeState = { mode: 'exploration', evalCode: null, answersUnlocked: false };
  let storage: ReturnType<typeof fakeSessionStorage>;
  beforeEach(() => { storage = fakeSessionStorage(); (globalThis as { sessionStorage?: unknown }).sessionStorage = storage; });
  afterEach(() => { delete (globalThis as { sessionStorage?: unknown }).sessionStorage; });

  it('entrar en evaluación pone el candado; salir de una evaluación protegida exige el código', () => {
    const evalState = changeMode(base, 'evaluation', 'clave-7') as ModeState;
    expect(evalState).toEqual({ mode: 'evaluation', evalCode: codeMark('clave-7'), answersUnlocked: false });
    expect(evalState.evalCode).not.toContain('clave');
    expect(answersLocked(evalState)).toBe(true);
    expect(changeMode(evalState, 'lab', 'otra')).toBeNull();
    expect(changeMode(evalState, 'lab')).toBeNull();
    expect(unlockAnswers(evalState, 'otra')).toBeNull();
    expect(answersLocked(unlockAnswers(evalState, ' clave-7 ') as ModeState)).toBe(false);
    expect(changeMode(evalState, 'lab', 'clave-7')).toEqual({ mode: 'lab', evalCode: null, answersUnlocked: false });
  });

  it('sin código, salir no exige nada; un código en blanco equivale a no definirlo', () => {
    const open = changeMode(base, 'evaluation', '   ') as ModeState;
    expect(open.evalCode).toBeNull();
    expect(changeMode(open, 'presentation')?.mode).toBe('presentation');
    expect(changeMode(base, 'exploration')).toBe(base);
  });

  it('la evaluación queda aislada por módulo, también en el almacenamiento', () => {
    const a = createModeSession('modulo-a');
    const b = createModeSession('modulo-b');
    expect(a.setMode('evaluation', 'aula')).toBe(true);
    expect(a.getState().mode).toBe('evaluation');
    expect(b.getState().mode).toBe('exploration');
    expect(storage.keys()).toEqual(['dvl:modulo-a:eval']);
    // Recargar: cada módulo retoma solo su propia marca.
    expect(initialModeState('modulo-a')).toEqual({ mode: 'evaluation', evalCode: codeMark('aula'), answersUnlocked: false });
    expect(initialModeState('modulo-b').mode).toBe('exploration');
    expect(b.setMode('evaluation')).toBe(true);
    expect(a.setMode('exploration', 'mal')).toBe(false);
    expect(a.setMode('exploration', 'aula')).toBe(true);
    expect(evalStorage('modulo-a').read()).toBeNull();
    expect(evalStorage('modulo-b').read()).toBe('');
  });

  it('una sesión solo acepta los modos que el módulo ofrece y avisa de los cambios', () => {
    const s = createModeSession('modulo-c', { modes: ['exploration', 'evaluation'] });
    expect(s.modes.map((m) => m.id)).toEqual(['exploration', 'evaluation']);
    let calls = 0;
    const off = s.subscribe(() => { calls++; });
    expect(s.setMode('lab')).toBe(false);
    expect(s.setMode('evaluation')).toBe(true);
    expect(s.unlockAnswers()).toBe(true);
    expect(calls).toBe(2);
    off();
    s.setMode('exploration');
    expect(calls).toBe(2);
  });
});

describe('CodeListing (núcleo compartido)', () => {
  it('el bloque de variables vacío tiene rol de grupo: aria-label no queda en un div sin rol (axe aria-prohibited-attr)', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { CodeListing } = await import('../src/shared/code-viewer/CodeListing');
    const html = renderToStaticMarkup(createElement(CodeListing, { file: 'a.py', lines: [{ text: 'x = 1' }], activeIndex: 0 } as never));
    expect(html).toContain('class="vars" role="group" aria-label="Variables"');
  });
});
