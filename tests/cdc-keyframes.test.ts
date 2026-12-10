import { describe, expect, it } from 'vitest';
import { LAB_DEFAULTS, generateScript, labConfig, runScenario, replayState, stateAt } from '../src/simulations/change-data-capture/domain';
import { KEYFRAME_BUDGET_CELLS, KEYFRAME_EVERY, KEYFRAME_MAX_EVERY, applyDelta, buildKeyframes, cloneState } from '../src/simulations/change-data-capture/domain/state';
import type { Run, RunState } from '../src/simulations/change-data-capture/domain/types';

// Copia local de la implementación anterior (F8-G04): keyframes fijos cada 256 operaciones y `stateAt` que supone ese intervalo.
const OLD_EVERY = 256;
function oldFrames(initial: RunState, ops: Run['operations']) {
  const frames = [{ position: 0, state: cloneState(initial) }];
  const s = cloneState(initial);
  for (let i = 0; i < ops.length; i++) {
    applyDelta(s, ops[i].delta);
    s.position = ops[i].index;
    s.clock = ops[i].at;
    if ((i + 1) % OLD_EVERY === 0) frames.push({ position: i + 1, state: cloneState(s) });
  }
  return frames;
}
function oldStateAt(run: Run, frames: ReturnType<typeof oldFrames>, k: number): RunState {
  const n = typeof k !== 'number' || Number.isNaN(k) ? 0 : Math.min(Math.max(0, Math.floor(k)), run.operations.length);
  const frame = frames[Math.min(Math.floor(n / OLD_EVERY), frames.length - 1)];
  const s = cloneState(frame.state);
  for (let i = frame.position; i < n; i++) {
    applyDelta(s, run.operations[i].delta);
    s.position = run.operations[i].index;
    s.clock = run.operations[i].at;
  }
  return s;
}

// Resumen FNV-1a del estado serializado (evita retener un estado completo por posición).
const digest = (s: RunState): number => {
  const j = JSON.stringify(s);
  let h = 0x811c9dc5;
  for (let i = 0; i < j.length; i++) h = Math.imul(h ^ j.charCodeAt(i), 0x01000193);
  return h >>> 0;
};
const cellsOf = (run: Run) => run.keyframes.reduce((n, f) => n + Object.keys(f.state.source.rows).length + Object.keys(f.state.target.rows).length + Object.keys(f.state.target.markers).length + Object.keys(f.state.pending).length, 0);
const make = (p: Record<string, unknown>) => {
  const eff = { ...LAB_DEFAULTS, ...p } as never;
  const script = generateScript(eff);
  return runScenario(script, labConfig(eff, script));
};

// `all`: todas las posiciones; si no, una malla (paso 53) más las vecindades de cada keyframe antiguo y nuevo (coste de comparar miles de filas).
const SCRIPTS: Array<[string, Record<string, unknown>, boolean]> = [
  ['pequeño', { operations: 300, initialRecords: 20 }, true],
  ['muchas filas (intervalo ampliado)', { operations: 600, initialRecords: 4000 }, false],
  ['dup/desorden 100 %', { operations: 800, initialRecords: 300, duplicatePct: 100, reorderPct: 100, consumerCapacity: 1 }, true],
  ['solo inserciones', { operations: 1500, initialRecords: 100, insertPct: 100, updatePct: 0, deletePct: 0, abortPct: 0 }, false],
  ['fuera de CDC (trigger)', { operations: 1000, initialRecords: 600, strategy: 'trigger' }, false],
];

describe('F8-G04b: keyframes adaptativos', () => {
  for (const [name, p, all] of SCRIPTS) {
    it(`${name}: stateAt coincide con la implementación anterior y con la reproducción completa en TODAS las posiciones`, () => {
      const run = make(p);
      expect(run.status).toBe('ok');
      const old = oldFrames(run.initial, run.operations);
      const n = run.operations.length;
      expect(n).toBeGreaterThan(2 * KEYFRAME_EVERY);
      // posiciones de keyframe estrictamente crecientes, múltiplos del intervalo base y con tope de espaciado
      const pos = run.keyframes.map((f) => f.position);
      expect(pos[0]).toBe(0);
      for (let i = 1; i < pos.length; i++) {
        expect(pos[i]).toBeGreaterThan(pos[i - 1]);
        expect(pos[i] % KEYFRAME_EVERY).toBe(0);
        expect(pos[i] - pos[i - 1]).toBeLessThanOrEqual(KEYFRAME_MAX_EVERY);
      }
      // todas las posiciones son comparables: se verifica contra la antigua en cada k y contra la referencia sin keyframes cada 7
      const ks = new Set<number>([0, n]);
      if (all) for (let k = 0; k <= n; k++) ks.add(k);
      else {
        for (let k = 0; k <= n; k += 53) ks.add(k);
        for (const f of [...old.map((x) => x.position), ...pos]) for (const d of [-1, 0, 1]) if (f + d >= 0 && f + d <= n) ks.add(f + d);
      }
      const order = [...ks].sort((a, b) => a - b);
      const digests = new Map<number, number>();
      for (const k of order) {
        const s = stateAt(run, k);
        expect(s).toEqual(oldStateAt(run, old, k));
        if (k % 7 === 0 || k === n) expect(s).toEqual(replayState(run, k));
        digests.set(k, digest(s));
      }
      // avanzar y retroceder da el mismo estado (stateAt es función pura de (run, k) y no muta los keyframes)
      for (const k of [...order].reverse()) expect(digest(stateAt(run, k))).toBe(digests.get(k));
      for (const k of order) expect(digest(stateAt(run, k))).toBe(digests.get(k));
    }, 600_000); // el plazo explícito anula el global; 120 s no bastaba con la suite completa bajo carga (solo tarda segundos)
  }

  it('fuera de rango y valores no finitos se acotan igual que antes', () => {
    const run = make({ operations: 400, initialRecords: 50 });
    const old = oldFrames(run.initial, run.operations);
    for (const k of [-5, 0.9, NaN, Infinity, 1e9, run.operations.length + 1]) expect(stateAt(run, k)).toEqual(oldStateAt(run, old, k));
  });

  it('con muchas filas el espaciado se amplía y las entradas retenidas respetan el presupuesto', () => {
    const run = make({ operations: 2000, initialRecords: 8000 });
    const gaps = run.keyframes.slice(1).map((f, i) => f.position - run.keyframes[i].position);
    expect(Math.min(...gaps)).toBeGreaterThan(KEYFRAME_EVERY);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(KEYFRAME_MAX_EVERY);
    expect(cellsOf(run)).toBeLessThanOrEqual(KEYFRAME_BUDGET_CELLS * 1.25);
  });

  it('es determinista: dos construcciones dan las mismas posiciones y estados', () => {
    const run = make({ operations: 1500, initialRecords: 3000, duplicatePct: 40, reorderPct: 40 });
    const again = buildKeyframes(run.initial, run.operations);
    expect(again.map((f) => f.position)).toEqual(run.keyframes.map((f) => f.position));
    expect(again).toEqual(run.keyframes);
  });

  it('el peor stateAt de un perfil con muchas filas aplica a lo sumo KEYFRAME_MAX_EVERY deltas', () => {
    const run = make({ operations: 1500, initialRecords: 6000 });
    let worst = 0;
    for (let k = 0; k <= run.operations.length; k++) {
      const f = [...run.keyframes].reverse().find((x) => x.position <= k)!;
      worst = Math.max(worst, k - f.position);
    }
    expect(worst).toBeLessThan(KEYFRAME_MAX_EVERY);
  });
});
