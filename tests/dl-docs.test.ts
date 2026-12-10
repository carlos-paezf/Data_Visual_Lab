import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { ELEMENT_KEYS, QUESTIONS, questionsOf, resolveQuestion } from '../src/simulations/data-lineage/content/questions';
import { STAGE_REGISTRY } from '../src/simulations/data-lineage/content/stages';
import { GENERAL_NOTES, SHORTCUTS, TEACHER_GUIDE } from '../src/simulations/data-lineage/content/teacherGuide';
import { INCIDENTS, INCOMPATIBLE_PAIRS, METRIC_CATALOG, runIncident } from '../src/simulations/data-lineage/domain';
import { SCENARIOS } from '../src/simulations/data-lineage/domain/data/scenario';
import { buildView, type ViewSelection } from '../src/simulations/data-lineage/state/view';
import { REAL_DEPS } from './dl-bint-deps';

/**
 * Documentación del simulador Data Lineage generada desde el código (fuente única):
 *  - `incidentes.md` y `metricas.md`: la narrativa es manual; la zona entre marcadores se genera de `domain/incidents.ts` (con la ejecución
 *    real de cada incidente sobre el motor y las consultas reales) y de `domain/metrics.ts`;
 *  - `guia-docente.md` y `banco-preguntas.md`: completos, generados de `content/chapters/*.ts`, `content/questions.ts` y `content/teacherGuide.ts`.
 * Regenerar: `UPDATE_DL_DOCS=1 npx vitest run tests/dl-docs.test.ts`. Sin la variable, la prueba falla si un documento quedó viejo.
 * En CI no se regenera.
 */
const DIR = 'docs/data-lineage';
const REGEN = 'regénerelo con `UPDATE_DL_DOCS=1 npx vitest run tests/dl-docs.test.ts`';
const BASE = SCENARIOS.S0;
const list = (xs: readonly string[]): string => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- —');
const code = (xs: readonly string[]): string => xs.map((k) => `\`${k}\``).join(', ') || '—';
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const lf = (s: string): string => s.replace(/\r\n/g, '\n');

const mark = (name: string) => ({ start: `<!-- generado:${name}:inicio -->`, end: `<!-- generado:${name}:fin -->` });

function splice(doc: string, name: string, zone: string): string {
  const { start, end } = mark(name);
  const a = doc.indexOf(start);
  const b = doc.indexOf(end);
  if (a < 0 || b < a) throw new Error(`Faltan los marcadores ${start} … ${end}`);
  return `${doc.slice(0, a + start.length)}\n${zone}\n${doc.slice(b)}`;
}

function incidentsZone(): string {
  const yes = (c: readonly { holds: boolean }[]): string => `${c.filter((x) => x.holds).length}/${c.length}`;
  const defs = INCIDENTS.map((i) => `| ${i.id} | \`${i.key}\` | ${cell(i.title)} | ${cell(i.cause)} | ${cell(i.impact)} | ${cell(i.evidence.map((e) => e.expectation).join('; '))} | ${cell(i.recovery.summary)} | ${cell(i.limits)} |`);
  const exec = INCIDENTS.map((i) => {
    const r = runIncident(i, REAL_DEPS, BASE);
    if (r.status !== 'ok') return `| ${i.id} | \`${i.key}\` | ${r.status}: ${cell(r.reason)} | — | — |`;
    return `| ${i.id} | \`${i.key}\` | ${yes(r.activationChecks)} | ${yes(r.recoveryChecks)} | ${r.consistent ? 'consistente' : 'INCONSISTENTE'} |`;
  });
  const pairs = INCOMPATIBLE_PAIRS.map((p) => `| ${p.ids[0]} y ${p.ids[1]} | ${cell(p.reason)} |`);
  return [
    `Zona generada desde \`domain/incidents.ts\` (\`INCIDENTS\`, \`INCOMPATIBLE_PAIRS\`) y de la ejecución real de cada incidente (\`runIncident\` con el motor y las consultas reales sobre el escenario S0); no la edite a mano: ${REGEN}.`,
    '', `Total: ${INCIDENTS.length} incidentes y ${INCOMPATIBLE_PAIRS.length} pares incompatibles.`,
    '', '### Catálogo', '',
    '| id | clave | incidente | causa | impacto | evidencia declarada | recuperación | límites |', '|---:|---|---|---|---|---|---|---|', ...defs,
    '', '### Pares incompatibles', '',
    '| incidentes | motivo |', '|---|---|', ...pairs,
    '', '### Ejecución contra el motor', '',
    'Afirmaciones de evidencia cumplidas en la activación y tras la recuperación; «consistente» significa que la firma no existe en la base, aparece al activar, desaparece al recuperar y toda la evidencia declarada se observó.', '',
    '| id | clave | evidencia en la activación | evidencia tras recuperar | consistencia |', '|---:|---|---|---|---|', ...exec,
  ].join('\n');
}

function metricsZone(): string {
  const rows = METRIC_CATALOG.map((m) => `| ${cell(m.label)} | ${m.group} | ${cell(m.definition)} | ${m.unit} | ${cell(m.scope)} | ${cell(m.source)} | ${cell(m.limitation)} |`);
  return [
    `Zona generada desde \`domain/metrics.ts\` (\`METRIC_CATALOG\`); no la edite a mano: ${REGEN}.`, '',
    '| métrica | grupo | definición | unidad | alcance | fuente | limitación |', '|---|---|---|---|---|---|---|', ...rows,
    '', `Total: ${METRIC_CATALOG.length} métricas.`,
  ].join('\n');
}

const viewLabel = (id: string): string => (STAGE_REGISTRY as Record<string, { label: string }>)[id]?.label ?? id;
const selOf = (v: (typeof CHAPTERS)[number]['variants'][number]): ViewSelection => ({ role: 'analista', graph: v.graph, record: v.record, cell: v.cell, edge: null, column: v.column, run: v.run });

function guide(): string {
  const p = ['# Guía docente · Data Lineage', '',
    `Generada desde \`src/simulations/data-lineage/content/chapters/*.ts\`, \`content/teacherGuide.ts\` y \`content/stages.ts\`. No la edite a mano: ${REGEN}. Las cifras de la conclusión salen del motor (variante inicial de cada capítulo, rol analista, paso 0, como las calcula la aplicación).`, '',
    `Capítulos: ${CHAPTERS.length}. Preguntas: ${QUESTIONS.length}.`, '', '## Notas generales', '', list(GENERAL_NOTES), '', '## Atajos de teclado', '',
    '| tecla | acción |', '|---|---|', ...SHORTCUTS.map(([k, a]) => `| ${cell(k)} | ${cell(a)} |`), '', '## Guía por capítulo'];
  for (const c of CHAPTERS) {
    const v0 = c.variants[0];
    const facts = buildView(c.id, v0.id, selOf(v0), 0).facts;
    p.push('', `### Capítulo ${c.id} · ${c.title}`, '', `**Objetivo:** ${c.objective}`, '', `**Pregunta guía:** ${c.guide}`, '', `**Introducción:** ${c.intro}`, '');
    if (c.prerequisite) p.push(`**Prerrequisito:** ${c.prerequisite}`, '');
    p.push(`**Vistas:** ${c.stages.map(viewLabel).join(' · ')}`, '',
      '**Variantes:**', '', list(c.variants.map((v) => `\`${v.id}\` · ${v.label}: ${v.note}`)), '',
      '**Conceptos núcleo:** ' + code(c.terms.core) + ' · **de apoyo:** ' + code(c.terms.support), '',
      '**Guion sugerido**', '', list(c.notes), '');
    const g = TEACHER_GUIDE[c.id];
    if (g) p.push(`**Duración sugerida:** ${g.minutes} min`, '', '**Preparación**', '', list(g.prepare), '', '**Secuencia en el simulador**', '', list(g.steps), '',
      '**Para discutir**', '', list(g.discuss), '', '**Errores frecuentes**', '', list(g.pitfalls), '', '**Cómo evaluar**', '', list(g.assess), '');
    p.push(`**Conclusión del capítulo:** ${c.conclusion(facts)}`, '', '**Limitaciones**', '', list(c.limitations), '', `**Preguntas:** ${code(questionsOf(c.id).map((x) => x.id))}`);
  }
  return `${p.join('\n')}\n`;
}

function bank(): string {
  const p = ['# Banco de preguntas · Data Lineage', '',
    `Generado desde \`content/chapters/*.ts\` y \`content/questions.ts\`. No lo edite a mano: ${REGEN}. Las referencias a variantes que lleva el texto en el código se muestran resueltas con la etiqueta del selector SIN el candado, que es lo que ve el docente.`, '',
    'Política del candado: `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que contienen su respuesta y se ocultan en Evaluación mientras no se autoricen las respuestas. Si una clave es evidencia de otra pregunta del capítulo, la evidencia gana.', '',
    `Total: ${QUESTIONS.length} preguntas (${Object.keys(ELEMENT_KEYS).length} claves de elemento).`];
  for (const c of CHAPTERS) {
    const qs = questionsOf(c.id);
    if (!qs.length) continue;
    p.push('', `## Capítulo ${c.id} · ${c.title}`);
    for (const raw of qs) {
      const q = resolveQuestion(raw, false);
      p.push('', `### ${q.id}`, '', `**Objetivo:** ${q.objective}`, '', `**Contexto:** ${q.context}`, '', `**Pregunta:** ${q.prompt}`, '', `**Respuesta:** ${q.answer}`, '', `**Por qué:** ${q.why}`, '',
        `**Cómo comprobarlo:** ${q.demo}`, '', '**Errores frecuentes:**', '', list(q.misconceptions), '', `**Evidencia:** ${code(q.evidence)}`, '', `**Oculta bajo el candado:** ${code(q.reveals)}`);
    }
  }
  return `${p.join('\n')}\n`;
}

function sync(path: string, make: (current: string) => string): void {
  const current = existsSync(path) ? lf(readFileSync(path, 'utf8')) : '';
  const next = make(current);
  if (process.env.UPDATE_DL_DOCS === '1') {
    if (process.env.CI) throw new Error('No se regenera documentación en CI: quite UPDATE_DL_DOCS=1 o regenérela localmente.');
    mkdirSync(DIR, { recursive: true });
    writeFileSync(path, next, 'utf8');
  }
  expect(existsSync(path), `${path} no existe: ${REGEN}`).toBe(true);
  expect(lf(readFileSync(path, 'utf8'))).toBe(next);
}

describe('documentación generada del simulador Data Lineage', () => {
  it('incidentes.md: la zona generada está al día con el motor y cubre los 12 incidentes sin inconsistencias', () => {
    sync(`${DIR}/incidentes.md`, (cur) => splice(cur, 'incidentes', incidentsZone()));
    const z = incidentsZone();
    expect(INCIDENTS).toHaveLength(12);
    expect(z.split('\n').filter((l) => /^\| \d+ \| `/.test(l))).toHaveLength(INCIDENTS.length * 2);
    expect(z).not.toContain('INCONSISTENTE');
    expect(z).not.toMatch(/\| (error|inapplicable):/);
    for (const i of INCIDENTS) expect(runIncident(i, REAL_DEPS, BASE).status, `incidente ${i.id}`).toBe('ok');
  });
  it('metricas.md: la zona generada está al día con el catálogo', () => {
    sync(`${DIR}/metricas.md`, (cur) => splice(cur, 'metricas', metricsZone()));
    expect(metricsZone().split('\n').filter((l) => /^\| .* \| (rows|graph|runs) \|/.test(l))).toHaveLength(METRIC_CATALOG.length);
  });
  it('guia-docente.md está al día con el código', () => { sync(`${DIR}/guia-docente.md`, () => guide()); });
  it('banco-preguntas.md está al día con el código', () => { sync(`${DIR}/banco-preguntas.md`, () => bank()); });
  it('ningún documento deja marcas de variante sin resolver', () => {
    expect(guide()).not.toContain('{{');
    expect(bank()).not.toContain('{{');
    expect(bank()).not.toContain('«?»'); // marca de una variante inexistente (véase `resolveVariantRefs`)
  });
  it('la generación es determinista y cubre los 16 capítulos', () => {
    expect(guide()).toBe(guide());
    expect(bank()).toBe(bank());
    expect(incidentsZone()).toBe(incidentsZone());
    expect(metricsZone()).toBe(metricsZone());
    expect(CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const c of CHAPTERS) {
      expect(TEACHER_GUIDE[c.id], `guía docente del capítulo ${c.id}`).toBeDefined();
      expect(guide()).toContain(`### Capítulo ${c.id} ·`);
    }
  });
});
