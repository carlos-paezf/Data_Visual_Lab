import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/simulations/data-governance/content/chapters';
import { concealedKeys, questionsOf } from '../src/simulations/data-governance/content/questions';
import { STAGE_IDS, type StageId } from '../src/simulations/data-governance/content/stages';
import { GROUP_KEY } from '../src/simulations/data-governance/state/models/indicators';

/**
 * R2-C1 (A.18): todo capítulo que ofrece una vista oculta, con el candado, TODAS las claves que esa vista sabe ocultar.
 *
 * `VIEW_KEYS` es el registro escrito a mano de lo que cada vista oculta. Una segunda prueba lo compara con el código de las vistas
 * (`hidden.has('…')`): una clave nueva en una vista sin su entrada aquí, o una entrada que la vista ya no usa, hace fallar la prueba.
 * Así el registro no puede quedar desfasado en silencio.
 */
const VIEW_KEYS: Readonly<Record<StageId, readonly string[]>> = {
  engine: ['engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', 'card:decision', 'card:reasons', 'card:obligations'],
  raci: ['raci:verdict'],
  catalog: ['catalog:stats', 'catalog:reveals', 'catalog:drift', 'catalog:predict', 'catalog:observed'],
  permissions: ['perm:conditions', 'perm:outcome'],
  comparator: ['comparator:view'],
  lifecycle: ['lifecycle:hold', 'lifecycle:units', 'lifecycle:timeline', 'lifecycle:quarantine', 'lifecycle:retention', 'lifecycle:detector'],
  grants: ['grants:scope', 'grants:states', 'grants:evaluations'],
  audit: ['audit:outcome', 'audit:reevaluation'],
  impact: ['impact:entries', 'impact:review', 'impact:past'],
  contract: ['contract:verdict', 'contract:terms', 'contract:delivery'],
  indicators: [...Object.values(GROUP_KEY), 'indicators:privilege', 'indicators:maturity', 'quality:fitness', 'quality:gate'],
  lab: ['lab:batch', 'lab:oracle', 'lab:verdict', 'lab:engine', 'lab:activity-queue', 'lab:activity-exception', 'lab:activity-attacker', 'lab:activity-committee', 'lab:activity-auditor'],
};

/** Claves que el código de las vistas compone en tiempo de ejecución y que la lectura estática de `hidden.has('…')` no ve. */
const DYNAMIC = new Set<string>([...Object.values(GROUP_KEY), 'lab:engine', 'lab:oracle', 'lab:activity-queue', 'lab:activity-exception', 'lab:activity-attacker', 'lab:activity-committee', 'lab:activity-auditor']);

const VIEWS_DIR = join(__dirname, '..', 'src', 'simulations', 'data-governance', 'components', 'views');
const sources = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
  const p = join(dir, f);
  return statSync(p).isDirectory() ? sources(p) : /\.tsx$/.test(f) ? [p] : [];
});

describe('R2-C1: el candado cubre todo lo que cada vista sabe ocultar', () => {
  it('el registro de claves por vista cubre las 12 vistas', () => {
    expect(Object.keys(VIEW_KEYS).sort()).toEqual([...STAGE_IDS].sort());
  });

  it('el registro coincide con el código de las vistas (no hay claves sin registrar ni registradas de más)', () => {
    const found = new Set<string>();
    for (const file of sources(VIEWS_DIR)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(/hidden\.has\('([a-z]+:[a-z-]+)'\)/g)) found.add(m[1]);
      for (const m of text.matchAll(/key: '(lab:[a-z-]+)'/g)) found.add(m[1]);
    }
    const registered = new Set(Object.values(VIEW_KEYS).flat());
    expect([...found].filter((k) => !registered.has(k)).sort(), 'claves que una vista oculta y el registro no conoce').toEqual([]);
    expect([...registered].filter((k) => !found.has(k) && !DYNAMIC.has(k)).sort(), 'claves del registro que ninguna vista usa').toEqual([]);
  });

  // Regla del director: ocultas ⊇ (claves que la vista sabe ocultar) − (claves de evidencia de las preguntas del capítulo).
  const evidenceOf = (id: number): Set<string> => new Set(questionsOf(id).flatMap((q) => q.evidence));

  it.each(CHAPTERS.map((c) => [c.id, c.stages] as const))('capítulo %i: con el candado oculta las claves de cada vista que ofrece (%j), salvo la evidencia', (id, stages) => {
    const hidden = concealedKeys(id, true);
    const evidence = evidenceOf(id);
    const missing = stages.flatMap((stage) => VIEW_KEYS[stage].filter((k) => !hidden.has(k) && !evidence.has(k)).map((k) => `${stage} → ${k}`));
    expect(missing, `el capítulo ${id} ofrece vistas cuyas claves el candado no oculta`).toEqual([]);
  });

  it.each(CHAPTERS.map((c) => [c.id] as const))('capítulo %i: ninguna clave de evidencia queda oculta', (id) => {
    const hidden = concealedKeys(id, true);
    expect([...evidenceOf(id)].filter((k) => hidden.has(k))).toEqual([]);
  });
  it('EngineView oculta engine:combine, engine:obligations y engine:delivery en todo capítulo que la ofrece (salvo evidencia)', () => {
    for (const c of CHAPTERS.filter((x) => x.stages.includes('engine'))) {
      const hidden = concealedKeys(c.id, true);
      for (const k of ['engine:combine', 'engine:obligations', 'engine:delivery'].filter((x) => !evidenceOf(c.id).has(x))) expect(hidden.has(k), `${c.id}: ${k}`).toBe(true);
    }
  });

  it('sin candado no se oculta nada', () => {
    for (const c of CHAPTERS) expect(concealedKeys(c.id, false).size).toBe(0);
  });
});
