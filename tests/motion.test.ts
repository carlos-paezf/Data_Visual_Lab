import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DisplayControls } from '../src/shared/controls/DisplayControls';
import { MOTION_PREFS, nextMotion, resolveMotion, sanitizeMotion } from '../src/shared/ui/motion';
import { usePlayer } from '../src/simulations/batch-vs-streaming/stores/player';
import { useEtl } from '../src/simulations/etl-vs-elt/state/store';
import { useDq } from '../src/simulations/data-quality/state/store';

describe('política de movimiento reducido (núcleo compartido)', () => {
  it('auto respeta el sistema; la preferencia explícita del docente lo anula en ambos sentidos', () => {
    expect(resolveMotion('auto', true)).toBe(true);
    expect(resolveMotion('auto', false)).toBe(false);
    expect(resolveMotion('reduced', false)).toBe(true);
    expect(resolveMotion('full', true)).toBe(false);
  });

  it('valores desconocidos vuelven a auto; el booleano heredado se migra', () => {
    for (const bad of [undefined, null, 'x', 1, {}, 'constructor', false]) expect(sanitizeMotion(bad)).toBe('auto');
    expect(sanitizeMotion(true)).toBe('reduced');
    for (const p of MOTION_PREFS) expect(sanitizeMotion(p)).toBe(p);
  });

  it('el conmutador recorre los tres valores y vuelve al inicio', () => {
    expect(nextMotion('auto')).toBe('reduced');
    expect(nextMotion('reduced')).toBe('full');
    expect(nextMotion('full')).toBe('auto');
  });

  it('el control muestra la preferencia y anuncia el estado efectivo', () => {
    const html = renderToStaticMarkup(createElement(DisplayControls, { prefs: { fontScale: 1, reducedMotion: false, motion: 'full' }, onChange: () => {} }));
    expect(html).toContain('data-motion="full"');
    expect(html).toContain('Con animación');
    const legacy = renderToStaticMarkup(createElement(DisplayControls, { prefs: { fontScale: 1, reducedMotion: true }, onChange: () => {} }));
    expect(legacy).toContain('aria-pressed="true"');
  });
});

describe('los tres simuladores usan la preferencia compartida', () => {
  const stores = [
    ['batch-vs-streaming', usePlayer],
    ['etl-vs-elt', useEtl],
    ['data-quality', useDq],
  ] as const;

  for (const [id, store] of stores) {
    it(`${id}: por defecto «auto», saneado y sin efecto en el estado lógico`, () => {
      const s0 = store.getState() as unknown as Record<string, unknown>;
      expect(s0.motion).toBe('auto');
      expect('reducedMotion' in s0).toBe(false);
      const logical = (s: Record<string, unknown>) => JSON.stringify(Object.fromEntries(Object.entries(s).filter(([k, v]) => k !== 'motion' && typeof v !== 'function')));
      const before = logical(s0);
      const set = (store.getState() as unknown as { set: (p: Record<string, unknown>) => void }).set;
      set({ motion: 'reduced' });
      expect((store.getState() as unknown as Record<string, unknown>).motion).toBe('reduced');
      expect(logical(store.getState() as unknown as Record<string, unknown>)).toBe(before);
      set({ motion: 'hostil' });
      expect((store.getState() as unknown as Record<string, unknown>).motion).toBe('auto');
      set({ motion: 'full' });
      expect(logical(store.getState() as unknown as Record<string, unknown>)).toBe(before);
      set({ motion: 'auto' });
    });
  }
});
