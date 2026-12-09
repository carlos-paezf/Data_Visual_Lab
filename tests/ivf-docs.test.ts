import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/simulations/integration-vs-federation/content/chapters';
import { QUESTIONS } from '../src/simulations/integration-vs-federation/content/questions';
import { TEACHER_GUIDE } from '../src/simulations/integration-vs-federation/content/teacherGuide';

/**
 * La guía docente y el banco de preguntas de docs/ se generan desde el código (fuente única), igual que el glosario.
 * Regenerar: `UPDATE_IVF_DOCS=1 npx vitest run ivf-docs`. Sin la variable, la prueba falla si los documentos quedaron viejos.
 */
const GUIDE = 'docs/integration-vs-federation/guia-docente.md';
const BANK = 'docs/integration-vs-federation/preguntas.md';
const list = (xs: readonly string[]) => xs.map((x) => `- ${x}`).join('\n');

function guideMarkdown(): string {
  const parts = ['# Guía docente · Integración vs. Federación', '',
    'Generada desde `src/simulations/integration-vs-federation/content/teacherGuide.ts` y `chapters.ts`. No la edite a mano:',
    'regenérela con `UPDATE_IVF_DOCS=1 npx vitest run ivf-docs`. Las notas no repiten cifras: las cifras salen del simulador.', ''];
  for (const c of CHAPTERS) {
    const g = TEACHER_GUIDE[c.id];
    parts.push(`## Capítulo ${c.id} · ${c.title}`, '', `**Objetivo:** ${c.objective}`, '');
    if (c.guide) parts.push(`**Pregunta guía:** ${c.guide}`, '');
    if (!g) { parts.push('Sin notas extensas.', ''); continue; }
    parts.push(`**Duración sugerida:** ${g.minutes} min`, '', '**Preparación**', '', list(g.prepare), '', '**Secuencia en el simulador**', '', list(g.steps), '',
      '**Para discutir**', '', list(g.discuss), '', '**Errores frecuentes**', '', list(g.pitfalls), '', '**Cómo evaluar**', '', list(g.assess), '');
  }
  return parts.join('\n');
}

function bankMarkdown(): string {
  const parts = ['# Banco de preguntas · Integración vs. Federación', '',
    'Generado desde `src/simulations/integration-vs-federation/content/*Questions.ts` y `questions.ts`. No lo edite a mano:',
    'regenérelo con `UPDATE_IVF_DOCS=1 npx vitest run ivf-docs`. Las cifras de las respuestas las calcula el dominio en el',
    'escenario por defecto; si el escenario cambia, cambian aquí.', '',
    'Política del candado (estándar §16): `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que',
    'contienen su conclusión y se ocultan en evaluación. Si una clave es evidencia de otra pregunta del capítulo, la evidencia gana.', '',
    `Total: ${QUESTIONS.length} preguntas.`, ''];
  for (const c of CHAPTERS) {
    const qs = QUESTIONS.filter((q) => q.chapter === c.id);
    if (!qs.length) continue;
    parts.push(`## Capítulo ${c.id} · ${c.title}`, '');
    for (const q of qs) {
      parts.push(`### ${q.prompt}`, '', `- **Id:** \`${q.id}\``, `- **Objetivo:** ${q.objective}`, `- **Contexto:** ${q.context}`, `- **Respuesta:** ${q.answer}`,
        `- **Por qué:** ${q.why}`, `- **Concepciones erróneas:** ${q.misconceptions.join(' · ') || '—'}`, `- **Comprobación en el simulador:** ${q.demo}`,
        `- **Evidencia visible:** ${q.evidence.map((k) => `\`${k}\``).join(', ') || '—'} · **Oculta con candado:** ${q.reveals.map((k) => `\`${k}\``).join(', ') || '—'}`, '');
    }
  }
  return parts.join('\n');
}

describe('documentación generada de IvF', () => {
  for (const [path, make] of [[GUIDE, guideMarkdown], [BANK, bankMarkdown]] as const) {
    it(`${path} está al día con el código`, () => {
      const md = make();
      if (process.env.UPDATE_IVF_DOCS === '1') {
        if (process.env.CI) throw new Error('No se regenera documentación en CI: quite UPDATE_IVF_DOCS=1 o regenérela localmente.');
        writeFileSync(path, md, 'utf8');
      }
      expect(existsSync(path)).toBe(true);
      expect(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')).toBe(md);
    });
  }

  it('cada capítulo tiene guía docente y al menos una pregunta', () => {
    for (const c of CHAPTERS) {
      expect(TEACHER_GUIDE[c.id], `guía del capítulo ${c.id}`).toBeTruthy();
      expect(QUESTIONS.some((q) => q.chapter === c.id), `preguntas del capítulo ${c.id}`).toBe(true);
    }
  });
});
