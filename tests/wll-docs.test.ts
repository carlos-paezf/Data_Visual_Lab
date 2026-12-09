import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { ELEMENT_KEYS, QUESTIONS, questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { STAGE_REGISTRY } from '../src/simulations/warehouse-lake-lakehouse/content/stages';
import { TEACHER_GUIDE } from '../src/simulations/warehouse-lake-lakehouse/content/teacherGuide';
import { INCIDENTS, METRIC_CATALOG, renderIncidentsMarkdown, renderMetricsMarkdown, runIncident } from '../src/simulations/warehouse-lake-lakehouse/domain';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

/**
 * Documentación del simulador Warehouse/Lake/Lakehouse generada desde el código (fuente única):
 *  - `incidentes.md` y `metricas.md`: la narrativa es manual; la zona entre marcadores se genera con `renderIncidentsMarkdown` /
 *    `renderMetricsMarkdown` (más la ejecución real de cada incidente);
 *  - `guia-docente.md` y `banco-preguntas.md`: completos, generados de `content/chapters/*.ts` y `content/teacherGuide.ts`.
 * Regenerar: `UPDATE_WLL_DOCS=1 npx vitest run tests/wll-docs.test.ts`. Sin la variable, la prueba falla si un documento quedó viejo.
 * En CI no se regenera.
 */
const DIR = 'docs/warehouse-lake-lakehouse';
const REGEN = 'regénerelo con `UPDATE_WLL_DOCS=1 npx vitest run tests/wll-docs.test.ts`';
const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const list = (xs: readonly string[]): string => xs.map((x) => `- ${x}`).join('\n');
const code = (xs: readonly string[]): string => xs.map((k) => `\`${k}\``).join(', ') || '—';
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
  const exec = INCIDENTS.map((i) => {
    const r = runIncident(i.id);
    if (r.status !== 'ok') return `| ${i.id} | \`${i.key}\` | error: ${r.reason} | — | — |`;
    const yes = (c: readonly { holds: boolean }[]): string => `${c.filter((x) => x.holds).length}/${c.length}`;
    return `| ${i.id} | \`${i.key}\` | ${yes(r.activationChecks)} | ${yes(r.recoveryChecks)} | \`${r.observedOutcome}\` (declarado \`${r.declaredOutcome}\`)${r.consistent ? '' : ' · INCONSISTENTE'} |`;
  });
  return [
    `Zona generada desde \`domain/incidents.ts\` (\`renderIncidentsMarkdown\`) y de la ejecución real de cada incidente (\`runIncident\`); no la edite a mano: ${REGEN}.`,
    '', renderIncidentsMarkdown(), '',
    '**Ejecución contra el motor** (semilla 1): afirmaciones de evidencia cumplidas en la activación y en la recuperación, y resultado de la recuperación observado frente al declarado.', '',
    '| id | clave | evidencia en la activación | evidencia tras recuperar | resultado de la recuperación |', '|---:|---|---|---|---|', ...exec,
  ].join('\n');
}

function metricsZone(): string {
  return [`Zona generada desde \`domain/metrics.ts\` (\`renderMetricsMarkdown\`); no la edite a mano: ${REGEN}.`, '', renderMetricsMarkdown(),
    '', `Total: ${METRIC_CATALOG.length} métricas.`].join('\n');
}

const viewLabel = (id: string): string => (STAGE_REGISTRY as Record<string, { label: string }>)[id]?.label ?? id;

function guide(): string {
  const p = ['# Guía docente · Data Warehouse vs. Data Lake vs. Lakehouse', '',
    `Generada desde \`src/simulations/warehouse-lake-lakehouse/content/chapters/*.ts\` y \`content/teacherGuide.ts\`. No la edite a mano: ${REGEN}. Las cifras de la conclusión salen del motor (variante inicial de cada capítulo).`, '',
    `Capítulos: ${CHAPTERS.length}. Preguntas: ${QUESTIONS.length}.`, '', '## Guía por capítulo'];
  for (const c of CHAPTERS) {
    const v0 = c.variants[0];
    const facts = buildView(c.id, v0.id, v0.focus, SEL, 0).facts;
    p.push('', `### Capítulo ${c.id} · ${c.title}`, '', `**Objetivo:** ${c.objective}`, '', `**Pregunta guía:** ${c.guide}`, '');
    if (c.prerequisite) p.push(`**Prerrequisito:** ${c.prerequisite}`, '');
    p.push(`**Vistas:** ${c.stages.map(viewLabel).join(' · ')}${c.experience === 'lab' ? ' (con el espacio de trabajo del laboratorio)' : ''}`, '',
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
  const p = ['# Banco de preguntas · Data Warehouse vs. Data Lake vs. Lakehouse', '',
    `Generado desde \`content/chapters/*.ts\`. No lo edite a mano: ${REGEN}. Las cifras de las respuestas las calcula el motor con la configuración por defecto de cada capítulo.`, '',
    'Política del candado: `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que contienen su respuesta y se ocultan en Evaluación mientras no se autoricen las respuestas. Si una clave es evidencia de otra pregunta del capítulo, la evidencia gana.', '',
    `Total: ${QUESTIONS.length} preguntas (${Object.keys(ELEMENT_KEYS).length} claves de elemento).`];
  for (const c of CHAPTERS) {
    const qs = questionsOf(c.id);
    if (!qs.length) continue;
    p.push('', `## Capítulo ${c.id} · ${c.title}`);
    for (const q of qs) {
      p.push('', `### ${q.id}`, '', `**Objetivo:** ${q.objective}`, '', `**Contexto:** ${q.context}`, '', `**Pregunta:** ${q.prompt}`, '', `**Respuesta:** ${q.answer}`, '', `**Por qué:** ${q.why}`, '',
        `**Cómo comprobarlo:** ${q.demo}`, '', '**Errores frecuentes:**', '', list(q.misconceptions), '', `**Evidencia:** ${code(q.evidence)}`, '', `**Oculta bajo el candado:** ${code(q.reveals)}`);
    }
  }
  return `${p.join('\n')}\n`;
}

function sync(path: string, make: (current: string) => string): void {
  const current = existsSync(path) ? lf(readFileSync(path, 'utf8')) : '';
  const next = make(current);
  if (process.env.UPDATE_WLL_DOCS === '1') {
    if (process.env.CI) throw new Error('No se regenera documentación en CI: quite UPDATE_WLL_DOCS=1 o regenérela localmente.');
    mkdirSync(DIR, { recursive: true });
    writeFileSync(path, next, 'utf8');
  }
  expect(existsSync(path), `${path} no existe: ${REGEN}`).toBe(true);
  expect(lf(readFileSync(path, 'utf8'))).toBe(next);
}

describe('documentación generada del simulador Warehouse/Lake/Lakehouse', () => {
  it('incidentes.md: la zona generada está al día con el motor y cubre los 18 incidentes', () => {
    sync(`${DIR}/incidentes.md`, (cur) => splice(cur, 'incidentes', incidentsZone()));
    const z = incidentsZone();
    expect(z.split('\n').filter((l) => /^\| \d+ \| `/.test(l))).toHaveLength(INCIDENTS.length * 2);
    expect(z).not.toContain('INCONSISTENTE');
    expect(INCIDENTS).toHaveLength(18);
  });
  it('metricas.md: la zona generada está al día con el catálogo', () => {
    sync(`${DIR}/metricas.md`, (cur) => splice(cur, 'metricas', metricsZone()));
    expect(metricsZone().split('\n').filter((l) => /^\| .* \| (storage|query|transactions|governance|cost) \|/.test(l))).toHaveLength(METRIC_CATALOG.length);
  });
  it('guia-docente.md está al día con el código', () => { sync(`${DIR}/guia-docente.md`, () => guide()); });
  it('banco-preguntas.md está al día con el código', () => { sync(`${DIR}/banco-preguntas.md`, () => bank()); });
  it('la generación es determinista y cubre los 16 capítulos', () => {
    expect(guide()).toBe(guide());
    expect(bank()).toBe(bank());
    expect(CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const id of [10, 11, 12, 13, 14, 15, 16]) expect(TEACHER_GUIDE[id], `guía docente del capítulo ${id}`).toBeDefined();
    for (const id of [10, 11, 12, 13, 14, 15, 16]) expect(guide()).toContain(`### Capítulo ${id} ·`);
  });
});
