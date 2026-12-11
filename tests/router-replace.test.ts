import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * `replaceHash` ante el límite de frecuencia de `history.replaceState` (WebKit lanza `SecurityError` a partir de
 * 100 llamadas cada 10 s): no debe propagar la excepción y debe reintentar más tarde solo el último fragmento.
 */
function fakeWindow(failures: number) {
  const location = { hash: '#/sim/a?chapter=1', pathname: '/Data_Visual_Lab/', search: '' };
  const calls: string[] = [];
  let left = failures;
  const history = {
    state: null,
    replaceState: (_s: unknown, _t: string, url: string) => {
      if (left > 0) { left--; throw new DOMException('too many calls', 'SecurityError'); }
      calls.push(url);
      location.hash = url.slice(url.indexOf('#'));
    },
  };
  vi.stubGlobal('window', { location, history });
  return { location, calls };
}

describe('replaceHash con el límite de frecuencia del navegador', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetModules(); });

  it('no lanza, conserva la URL y reintenta solo el último fragmento', async () => {
    vi.useFakeTimers();
    const w = fakeWindow(2);
    const { replaceHash } = await import('../src/platform/router');
    expect(() => replaceHash('#/sim/a?chapter=2')).not.toThrow();
    expect(() => replaceHash('#/sim/a?chapter=3')).not.toThrow();
    expect(w.location.hash).toBe('#/sim/a?chapter=1');
    vi.advanceTimersByTime(1000);
    expect(w.calls).toEqual(['/Data_Visual_Lab/#/sim/a?chapter=3']);
    expect(w.location.hash).toBe('#/sim/a?chapter=3');
    vi.advanceTimersByTime(5000);
    expect(w.calls).toHaveLength(1);
  });

  it('una sustitución posterior que sí se aplica cancela el reintento pendiente', async () => {
    vi.useFakeTimers();
    const w = fakeWindow(1);
    const { replaceHash } = await import('../src/platform/router');
    replaceHash('#/sim/a?chapter=2');
    replaceHash('#/sim/a?chapter=4');
    expect(w.location.hash).toBe('#/sim/a?chapter=4');
    vi.advanceTimersByTime(1000);
    expect(w.calls).toEqual(['/Data_Visual_Lab/#/sim/a?chapter=4']);
  });
});
