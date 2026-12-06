import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CATALOG } from '../src/platform/catalog';
import { metaOf } from '../src/platform/contracts';
import { tokenize } from '../src/shared/code-viewer/tokenize';
import type { PlaybackController, PlaybackSnapshot } from '../src/shared/playback/contracts';
import { createStepPlayback } from '../src/shared/playback/stepPlayback';
import { ShellControls } from '../src/shared/simulation-shell/ShellControls';
import { ShellHeader } from '../src/shared/simulation-shell/ShellHeader';
import { bvsPlayback } from '../src/simulations/batch-vs-streaming/adapters/playback';
import { usePlayer } from '../src/simulations/batch-vs-streaming/stores/player';
import { tabularModule } from './fixtures/tabular';
import { buildSteps, CODE, LINE_OF, ROWS, stateAt } from './fixtures/tabular/model';

const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) ? [path] : [];
});
/** Importaciones de valor (las de solo tipos no existen en tiempo de ejecución). */
const importsOf = (path: string): string[] => [...readFileSync(path, 'utf8')
  .matchAll(/(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\s+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)]
  .map((m) => m[1] ?? m[2]);
const resolveImport = (from: string, spec: string): string | null => {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    try { if (statSync(c).isFile()) return normalize(c); } catch { /* siguiente candidato */ }
  }
  return null;
};

const display = { fontScale: 1, reducedMotion: false };
const controls = (playback: PlaybackController | null, extra: Record<string, unknown> = {}) =>
  renderToStaticMarkup(createElement(ShellControls, { playback, display, onDisplay: () => undefined, ...extra }));

/** Invariantes del contrato de reproducción, válidos para cualquier motor y cualquier unidad. */
function expectContract(s: PlaybackSnapshot) {
  expect(s.min).toBeLessThanOrEqual(s.position);
  expect(s.position).toBeLessThanOrEqual(s.max);
  expect(s.progress).toBeGreaterThanOrEqual(0);
  expect(s.progress).toBeLessThanOrEqual(1);
  expect(s.progress).toBeCloseTo(s.max === s.min ? 0 : (s.position - s.min) / (s.max - s.min), 6);
  expect(s.positionLabel.length).toBeGreaterThan(0);
  expect(s.rangeLabel.length).toBeGreaterThan(0);
}

describe('segundo dominio: transformación tabular por pasos', () => {
  const steps = buildSteps(ROWS);

  it('1. el fixture no importa Batch vs. Stream ni el núcleo de eventos discretos', () => {
    const own = files('tests/fixtures/tabular');
    expect(own.length).toBeGreaterThanOrEqual(4);
    for (const f of own) {
      for (const i of importsOf(f)) {
        expect(i, f).not.toMatch(/simulations\//);
        expect(i, f).not.toMatch(/shared\/simulation\//);
      }
    }
  });

  it('no está en el catálogo público', () => {
    expect(CATALOG.some((e) => metaOf(e).id === tabularModule.meta.id)).toBe(false);
    expect(readFileSync('index.html', 'utf8')).not.toMatch(/fixtures|harness/);
    for (const f of files('src')) expect(readFileSync(f, 'utf8'), f).not.toMatch(/tests\/fixtures/);
  });

  it('el plan es determinístico: recibir, validar y luego normalizar y publicar o rechazar', () => {
    expect(steps.map((s) => `${s.rowId}:${s.kind}`)).toEqual([
      'f1:receive', 'f1:validate', 'f1:normalize', 'f1:publish',
      'f2:receive', 'f2:validate', 'f2:reject',
      'f3:receive', 'f3:validate', 'f3:normalize', 'f3:publish',
    ]);
    expect(buildSteps(ROWS)).toEqual(steps);
    const end = stateAt(ROWS, steps, steps.length);
    expect(end.published).toEqual(['f1', 'f3']);
    expect(end.rejected).toEqual(['f2']);
    expect(end.rows.map((r) => r.pais)).toEqual(['CO', 'MX', 'PE']);
  });

  it('retroceder restaura exactamente el estado anterior', () => {
    for (let p = 0; p <= steps.length; p++) {
      const before = stateAt(ROWS, steps, p);
      stateAt(ROWS, steps, steps.length); // avanzar hasta el final no deja residuos
      expect(stateAt(ROWS, steps, p)).toEqual(before);
    }
    expect(stateAt(ROWS, steps, 3).rows[0]).toMatchObject({ stage: 'normalizada', pais: 'CO' });
    expect(stateAt(ROWS, steps, 2).rows[0]).toMatchObject({ stage: 'válida', pais: ' co ' });
    expect(ROWS[0].pais).toBe(' co '); // la entrada no se modifica
  });

  it('cada paso tiene una instrucción del listado y el listado se resalta con el tokenizador compartido', () => {
    for (const s of steps) expect(CODE[LINE_OF[s.kind]]).toBeDefined();
    expect(tokenize(CODE[0].text).map((t) => t.t)).toContain('kw');
    expect(tokenize('SELECT x', new Set(['SELECT']))[0]).toEqual({ t: 'kw', v: 'SELECT' });
    // Marca de comentario por lenguaje: «#» por defecto (Batch vs. Streaming) y «--» para SQL (ETL vs. ELT).
    expect(tokenize('x = 1  # nota').at(-1)).toEqual({ t: 'com', v: '# nota' });
    expect(tokenize('SELECT 1;  -- nota', new Set(['SELECT']), '--').at(-1)).toEqual({ t: 'com', v: '-- nota' });
    expect(tokenize('a -- b').some((t) => t.t === 'com')).toBe(false);
    expect(tokenize('a # b', undefined, '--').some((t) => t.t === 'com')).toBe(false);
  });
});

describe('contrato de reproducción con motores y unidades distintos', () => {
  it('3. un controlador por pasos y el adaptador de Batch vs. Stream cumplen los mismos invariantes', () => {
    const stepper = createStepPlayback({ steps: 11 });
    usePlayer.getState().setChapter(1);
    for (const controller of [stepper, bvsPlayback]) {
      expectContract(controller.getSnapshot());
      controller.step(1); controller.step(1);
      expectContract(controller.getSnapshot());
      controller.seek(controller.getSnapshot().max);
      const end = controller.getSnapshot();
      expectContract(end);
      expect(end.progress).toBe(1);
      controller.restart();
      // Qué significa «reiniciar» lo decide el dominio (inicio del rango o del capítulo): solo se exige que deje de estar al final.
      expect(controller.getSnapshot().position).toBeLessThan(controller.getSnapshot().max);
      expect(controller.getSnapshot().status).not.toBe('ended');
    }
    expect(stepper.getSnapshot().position).toBe(0);
    // Unidades distintas: pasos sin reloj simulado frente a milisegundos de tiempo simulado.
    expect(stepper.getSnapshot().simulatedMs).toBeUndefined();
    expect(stepper.getSnapshot().rangeLabel).toBe('11 pasos');
    expect(bvsPlayback.getSnapshot().simulatedMs).toBe(usePlayer.getState().simTime);
    expect(bvsPlayback.getSnapshot().rangeLabel).toMatch(/ s$/);
  });

  it('5. la reproducción de un módulo no altera la de otro', () => {
    const a = createStepPlayback({ steps: 4 });
    const b = createStepPlayback({ steps: 4 });
    usePlayer.getState().setChapter(1);
    usePlayer.getState().seekTime(1500);
    const bvs = usePlayer.getState();
    a.step(1); a.step(1); a.play();
    expect(b.getSnapshot()).toMatchObject({ position: 0, status: 'idle' });
    expect(usePlayer.getState().simTime).toBe(bvs.simTime);
    expect(usePlayer.getState().playing).toBe(false);
    bvsPlayback.step(1);
    expect(a.getSnapshot().position).toBe(2);
  });

  it('10. Batch vs. Stream conserva sus resultados a través del adaptador', () => {
    usePlayer.getState().setChapter(1);
    bvsPlayback.restart();
    bvsPlayback.seek(bvsPlayback.getSnapshot().max);
    const end = usePlayer.getState().sim;
    expect(end.pipes.batch.dash).toMatchObject({ count: 6, total: 400000 });
    expect(end.pipes.stream.dash).toMatchObject({ count: 6, total: 400000 });
    // Paso atrás y adelante por el contrato: mismo estado que por el almacén.
    bvsPlayback.seek(3000);
    const at = JSON.stringify(usePlayer.getState().sim);
    bvsPlayback.step(1); bvsPlayback.step(-1);
    expect(JSON.stringify(usePlayer.getState().sim)).toBe(at);
    expect(bvsPlayback.getSnapshot().position).toBe(usePlayer.getState().simTime);
    // La instantánea es estable mientras nada cambia.
    expect(bvsPlayback.getSnapshot()).toBe(bvsPlayback.getSnapshot());
  });
});

describe('2. el armazón solo dibuja los controles que el módulo soporta', () => {
  const has = (html: string, id: string) => html.includes(id === 'speed' ? 'aria-label="Velocidad de reproducción"' : `data-testid="${id}"`);

  it('todas las capacidades: transporte completo, línea de tiempo y velocidad', () => {
    const html = controls(createStepPlayback({ steps: 3, capabilities: { speeds: [1, 2] } }));
    for (const id of ['step-back', 'play', 'step-fwd', 'restart', 'timeline', 'speed']) expect(has(html, id), id).toBe(true);
    expect(has(html, 'prev-chapter')).toBe(false); // sin capítulos no hay navegación entre capítulos
  });

  it('solo avance: sin reproducir, retroceder, saltar, reiniciar ni velocidad', () => {
    const html = controls(createStepPlayback({ steps: 3, capabilities: { autoplay: false, stepBack: false, seek: false, restart: false } }));
    expect(has(html, 'step-fwd')).toBe(true);
    for (const id of ['step-back', 'play', 'restart', 'timeline', 'speed']) expect(has(html, id), id).toBe(false);
    expect(html).toContain('Paso 0 de 3'); // la línea de progreso sigue informando
  });

  it('sin reproducción ni modos: solo preferencias; con capítulos, solo su navegación', () => {
    const none = controls(null);
    for (const id of ['step-back', 'play', 'step-fwd', 'restart', 'timeline', 'speed', 'mode-evaluation']) expect(has(none, id), id).toBe(false);
    const nav = controls(null, { chapters: { hasPrev: false, hasNext: true, onPrev: () => undefined, onNext: () => undefined } });
    expect(has(nav, 'prev-chapter') && has(nav, 'next-chapter')).toBe(true);
    expect(has(nav, 'play')).toBe(false);
  });

  it('los modos ofrecidos son los del módulo', () => {
    const state = { mode: 'exploration' as const, evalCode: null, answersUnlocked: false };
    const modes = { state, setMode: () => true, unlockAnswers: () => true };
    const two = controls(null, { modes: { ...modes, available: [{ id: 'exploration', label: 'Exploración', tip: '' }, { id: 'evaluation', label: 'Evaluación', tip: '' }] } });
    expect(has(two, 'mode-evaluation')).toBe(true);
    expect(has(two, 'mode-lab') || has(two, 'mode-presentation')).toBe(false);
  });

  it('la cabecera omite capítulos, variantes, glosario y reloj cuando el módulo no los tiene', () => {
    const bare = renderToStaticMarkup(createElement(ShellHeader, { libraryHref: '#/', term: 'X', playback: null }));
    for (const id of ['chapter-select', 'variant-select', 'class="clock"', 'glossary']) expect(bare.includes(id), id).toBe(false);
    const full = renderToStaticMarkup(createElement(ShellHeader, {
      libraryHref: '#/', term: 'X', playback: createStepPlayback({ steps: 2 }).getSnapshot(),
      chapters: [{ id: 'a', label: 'Uno' }], chapterId: 'a', variants: [{ id: 'v', label: 'Secreta' }], variantId: 'v', locked: true, objective: 'No debe verse',
    }));
    expect(full).toContain('chapter-select');
    expect(full).toContain('Paso 0 de 2');
    // Con el candado, ni el objetivo ni el nombre de la variante adelantan respuestas.
    expect(full).not.toContain('No debe verse');
    expect(full).not.toContain('Secreta');
    expect(full).toContain('Variante A');
  });
});

describe('9. grafo de dependencias', () => {
  const all = files('src');
  const graph = new Map(all.map((f) => [normalize(resolve(f)), importsOf(f).map((i) => resolveImport(f, i)).filter((x): x is string => Boolean(x))]));

  it('no hay dependencias circulares entre los módulos de src/', () => {
    // El grafo se construyó de verdad: hay muchas aristas y el armazón aparece como dependencia del módulo.
    expect([...graph.values()].flat().length).toBeGreaterThan(100);
    expect([...graph.values()].flat().some((d) => /simulation-shell[\\/]SimulationShell\.tsx$/.test(d))).toBe(true);
    const state = new Map<string, 1 | 2>();
    const cycles: string[] = [];
    const visit = (node: string, path: string[]) => {
      if (state.get(node) === 2) return;
      if (state.get(node) === 1) { cycles.push([...path.slice(path.indexOf(node)), node].map((p) => p.split(/src[\\/]/)[1]).join(' → ')); return; }
      state.set(node, 1);
      for (const next of graph.get(node) ?? []) visit(next, [...path, node]);
      state.set(node, 2);
    };
    for (const node of graph.keys()) visit(node, []);
    expect(cycles).toEqual([]);
  });

  it('las importaciones de solo tipos tampoco cruzan de un simulador a otro ni salen de shared/', () => {
    const typeImports = (path: string) => [...readFileSync(path, 'utf8').matchAll(/(?:import|export)\s+type\s+[^'";]*?from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
    for (const f of all) {
      const rel = normalize(resolve(f)).split(/src[\\/]/)[1].replace(/\\/g, '/');
      for (const spec of typeImports(f)) {
        const target = resolveImport(f, spec);
        if (!target) continue;
        const to = target.split(/src[\\/]/)[1].replace(/\\/g, '/');
        if (rel.startsWith('shared/')) expect(to, rel).toMatch(/^shared\//);
        if (rel.startsWith('simulations/')) {
          const own = rel.split('/').slice(0, 2).join('/');
          expect(to.startsWith('shared/') || to.startsWith('platform/contracts') || to.startsWith(`${own}/`), `${rel} → ${to}`).toBe(true);
        }
      }
    }
  });

  it('shared/ no depende de platform/ ni de simulations/, y platform/ solo alcanza los módulos por el catálogo', () => {
    for (const [file, deps] of graph) {
      const rel = file.split(/src[\\/]/)[1].replace(/\\/g, '/');
      for (const d of deps) {
        const to = d.split(/src[\\/]/)[1].replace(/\\/g, '/');
        if (rel.startsWith('shared/')) expect(to, rel).toMatch(/^shared\//);
        if (rel.startsWith('platform/') && rel !== 'platform/catalog.ts') expect(to, rel).not.toMatch(/^simulations\//);
        if (rel.startsWith('simulations/')) {
          // Un simulador solo importa de shared, de los contratos de la plataforma y de sí mismo: nunca de otro simulador.
          const own = rel.split('/').slice(0, 2).join('/');
          expect(to.startsWith('shared/') || to.startsWith('platform/contracts') || to.startsWith(`${own}/`), `${rel} → ${to}`).toBe(true);
        }
      }
    }
  });
});
