import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STAGE_VIEWS } from '../src/simulations/change-data-capture/components/views';
import { CHAPTERS, stageOf, stagesOf, variantsOf, type Chapter } from '../src/simulations/change-data-capture/content/chapters';
import { ELEMENT_KEYS, QUESTIONS, questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';

/**
 * La guía docente, el banco de preguntas y el documento de capítulos de docs/change-data-capture/ se generan desde el código.
 * Regenerar: `UPDATE_CDC_DOCS=1 npx vitest run cdc-docs`. Sin la variable, la prueba falla si un documento quedó viejo. En CI no se regenera.
 */
const DIR = 'docs/change-data-capture';
const REGEN = 'regénerelo con `UPDATE_CDC_DOCS=1 npx vitest run cdc-docs`';
const list = (xs: readonly string[]) => xs.map((x) => `- ${x}`).join('\n');
const code = (xs: readonly string[]) => xs.map((k) => `\`${k}\``).join(', ') || '—';
const viewLabel = (id: string) => STAGE_VIEWS.find((v) => v.id === id)?.label ?? id;
const conclusionOf = (c: Chapter): string => (c.status === 'available' ? c.conclusion(runVariant(variantsOf(c)[0]).facts) : 'Sin conclusión: capítulo en preparación.');

function guide(): string {
  const p = ['# Guía docente · Carga completa, carga incremental y CDC', '',
    `Generada desde \`src/simulations/change-data-capture/content/chapters/*.ts\`. No la edite a mano: ${REGEN}. Las cifras de la conclusión salen del motor.`, '',
    `Capítulos: ${CHAPTERS.length} (disponibles: ${CHAPTERS.filter((c) => c.status === 'available').length}). Preguntas: ${QUESTIONS.length}.`, '', '## Guía por capítulo'];
  for (const c of CHAPTERS) {
    p.push('', `### Capítulo ${c.id} · ${c.title}`, '');
    if (c.status === 'pending') { p.push('**Estado:** en preparación.', '', `**Objetivo:** ${c.objective}`); if (c.prerequisite) p.push('', `**Prerrequisito:** ${c.prerequisite}`); continue; }
    p.push(`**Objetivo:** ${c.objective}`, '');
    if (c.guide) p.push(`**Pregunta guía:** ${c.guide}`, '');
    if (c.prerequisite) p.push(`**Prerrequisito:** ${c.prerequisite}`, '');
    p.push(`**Vistas:** ${stagesOf(c).map(viewLabel).join(' · ')} (abre en «${viewLabel(stageOf(c))}»)`, '', '**Variantes:**', '', list(variantsOf(c).map((v) => `\`${v.id}\` · ${v.label}: ${v.note}`)), '');
    if (c.notes?.length) p.push('**Guion sugerido**', '', list(c.notes), '');
    p.push(`**Conclusión del capítulo:** ${conclusionOf(c)}`, '', '**Limitaciones**', '', list(c.limitations), '', `**Preguntas:** ${code(questionsOf(c.id).map((x) => x.id))}`);
  }
  return `${p.join('\n')}\n`;
}

function bank(): string {
  const p = ['# Banco de preguntas · Carga completa, carga incremental y CDC', '',
    `Generado desde \`content/chapters/*.ts\`. No lo edite a mano: ${REGEN}.`, '',
    'Política del candado: `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que contienen su respuesta y se ocultan en Evaluación mientras no se autoricen las respuestas.', '',
    `Total: ${QUESTIONS.length} preguntas (${Object.keys(ELEMENT_KEYS).length} claves de elemento).`];
  for (const q of QUESTIONS) {
    p.push('', `## ${q.id} · capítulo ${q.chapter}`, '', `**Objetivo:** ${q.objective}`, '', `**Contexto:** ${q.context}`, '', `**Pregunta:** ${q.prompt}`, '', `**Respuesta:** ${q.answer}`, '', `**Por qué:** ${q.why}`, '',
      `**Cómo comprobarlo:** ${q.demo}`, '', `**Evidencia:** ${code(q.evidence)}`, '', `**Oculta bajo el candado:** ${code(q.reveals)}`);
  }
  return `${p.join('\n')}\n`;
}

function chaptersDoc(): string {
  const p = ['# Capítulos · Carga completa, carga incremental y CDC', '', `Generado desde el código. No lo edite a mano: ${REGEN}.`, '',
    '| Cap. | Título | Estado | Vistas | Variantes | Preguntas |', '|---|---|---|---|---|---|'];
  for (const c of CHAPTERS) {
    p.push(`| ${c.id} | ${c.title} | ${c.status === 'available' ? 'disponible' : 'en preparación'} | ${c.status === 'available' ? stagesOf(c).map(viewLabel).join(', ') : '—'} | ${c.status === 'available' ? variantsOf(c).map((v) => `\`${v.id}\` (${v.scriptId})`).join(', ') : '—'} | ${questionsOf(c.id).length} |`);
  }
  return `${p.join('\n')}\n`;
}

describe('documentación generada de CDC', () => {
  for (const [path, make] of [[`${DIR}/guia-docente.md`, guide], [`${DIR}/preguntas.md`, bank], [`${DIR}/capitulos.md`, chaptersDoc]] as const) {
    it(`${path} está al día con el código`, () => {
      const md = make();
      if (process.env.UPDATE_CDC_DOCS === '1') {
        if (process.env.CI) throw new Error('No se regenera documentación en CI: quite UPDATE_CDC_DOCS=1 o regenérela localmente.');
        mkdirSync(DIR, { recursive: true });
        writeFileSync(path, md, 'utf8');
      }
      expect(existsSync(path)).toBe(true);
      expect(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')).toBe(md);
    });
  }
  it('la generación es determinista', () => { expect(guide()).toBe(guide()); expect(bank()).toBe(bank()); expect(chaptersDoc()).toBe(chaptersDoc()); });
});
