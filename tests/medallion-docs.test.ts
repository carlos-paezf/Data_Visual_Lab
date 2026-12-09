import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHAPTER_MODULES, CHAPTERS, stageOf, stagesOf, variantsOf, type Chapter } from '../src/simulations/medallion/content/chapters';
import { fmtInt } from '../src/simulations/medallion/content/format';
import { ELEMENT_KEYS, QUESTIONS, questionsOf } from '../src/simulations/medallion/content/questions';
import { stageViewById } from '../src/simulations/medallion/components/views';
import { CORE_SCENARIOS, scenarioIds, scenarioSpec } from '../src/simulations/medallion/state/scenarios';
import { runScenario } from '../src/simulations/medallion/state/scenario';

/**
 * La guía por capítulo, el banco de preguntas, el documento de capítulos y el inventario de escenarios de docs/medallion/ se
 * generan desde el código (fuente única: `content/chapters/*.ts`, `content/questions.ts` y `state/scenarios.ts`), igual que en IvF.
 * Regenerar: `UPDATE_MED_DOCS=1 npx vitest run medallion-docs`. Sin la variable, la prueba falla si el documento quedó viejo.
 * El material que no está en el código (modos, candado, ruta de clase, errores frecuentes) vive en `guia-general.md`, que no se genera.
 */
const DIR = 'docs/medallion';
const GUIDE = `${DIR}/guia-docente.md`;
const BANK = `${DIR}/preguntas.md`;
const CHAPTERS_DOC = `${DIR}/capitulos.md`;
const SCENARIOS_DOC = `${DIR}/escenarios.md`;

const list = (xs: readonly string[]) => xs.map((x) => `- ${x}`).join('\n');
const code = (xs: readonly string[]) => xs.map((k) => `\`${k}\``).join(', ') || '—';
const viewLabel = (id: string): string => stageViewById(id)?.label ?? id;
const header = (title: string, intro: readonly string[]): string[] => [`# ${title}`, '', ...intro, ''];
const REGEN = 'regénerelo con `UPDATE_MED_DOCS=1 npx vitest run medallion-docs`';

function viewsText(c: Chapter): string {
  const ids = stagesOf(c);
  return `${ids.map(viewLabel).join(' · ')}${ids.length === 1 && stageOf(c) === 'diagram' ? '' : ` (abre en «${viewLabel(stageOf(c))}»)`}`;
}

function guideMarkdown(): string {
  const parts = header('Guía docente · Arquitectura Medallion', [
    'Generada desde `src/simulations/medallion/content/chapters/*.ts` (objetivo, pregunta guía, prerrequisito, vistas, variantes, notas, conclusión, limitaciones y preguntas). No la edite a mano:',
    `${REGEN}. Las cifras de la prosa salen del motor (las comprueba \`tests/medallion-content.test.ts\`); este archivo no añade ninguna.`,
    '',
    'El material que no está en el código (modos de uso, candado de Evaluación, atajos, ruta de dos horas, errores frecuentes y solución de problemas) está en la [guía docente general](guia-general.md), que se edita a mano. Complementan esta guía el [banco de preguntas](preguntas.md), los [capítulos y sus escenarios](capitulos.md) y el [inventario de escenarios](escenarios.md).',
    '', `Capítulos: ${CHAPTERS.length}. Preguntas: ${QUESTIONS.length}.`, '', '## Guía por capítulo']);
  for (const c of CHAPTERS) {
    parts.push('', `### Capítulo ${c.id} · ${c.title}`, '');
    if (c.status === 'pending') parts.push('**Estado:** en preparación.', '');
    parts.push(`**Objetivo:** ${c.objective}`, '');
    if (c.guide) parts.push(`**Pregunta guía:** ${c.guide}`, '');
    if (c.prerequisite) parts.push(`**Prerrequisito:** ${c.prerequisite}`, '');
    parts.push(`**Vistas:** ${viewsText(c)}`, '', '**Variantes:**', '', list(variantsOf(c).map((v) => `\`${v.id}\` · ${v.label}`)), '');
    if (c.notes?.length) parts.push('**Guion sugerido**', '', list(c.notes), '');
    parts.push(`**Conclusión del capítulo:** ${c.conclusion}`, '', '**Limitaciones y decisiones del escenario**', '', list(c.limitations), '',
      `**Preguntas:** ${code(questionsOf(c.id).map((x) => x.id))}`);
  }
  return `${parts.join('\n')}\n`;
}

function bankMarkdown(): string {
  const parts = header('Banco de preguntas · Arquitectura Medallion', [
    'Generado desde `src/simulations/medallion/content/chapters/*.ts` (agregadas por `content/questions.ts`). No lo edite a mano:',
    `${REGEN}. Las respuestas se escriben en cada capítulo y sus cifras las verifica \`tests/medallion-content.test.ts\` contra el motor.`,
    '',
    'Política del candado (estándar §16): `evidence` son los elementos de la interfaz que la pregunta necesita visibles; `reveals`, los que contienen su conclusión y se ocultan en Evaluación mientras no se autoricen las respuestas. Si una clave es evidencia de otra pregunta del mismo capítulo, la evidencia gana (`concealedKeys`). El constructor `q()` añade siempre `chapter:conclusion` y `chapter:limitations` a `reveals`. Las claves comunes y las de cada capítulo se describen en `ELEMENT_KEYS`.',
    '', `Total: ${QUESTIONS.length} preguntas en ${CHAPTERS.length} capítulos (${Object.keys(ELEMENT_KEYS).length} claves de elemento). Cada pregunta declara \`objective\`, \`context\`, \`demo\`, \`evidence\` y \`reveals\`.`]);
  for (const c of CHAPTERS) {
    const qs = questionsOf(c.id);
    parts.push(`## Capítulo ${c.id} · ${c.title}`, '');
    if (!qs.length) { parts.push('Sin preguntas (capítulo en preparación).', ''); continue; }
    for (const x of qs) {
      parts.push(`### ${x.prompt}`, '', `- **Id:** \`${x.id}\``, `- **Objetivo:** ${x.objective}`, `- **Contexto:** ${x.context}`, `- **Respuesta:** ${x.answer}`, `- **Por qué:** ${x.why}`,
        `- **Concepciones erróneas:** ${x.misconceptions.join(' · ') || '—'}`, `- **Comprobación en el simulador:** ${x.demo}`,
        `- **Evidencia visible:** ${code(x.evidence)} · **Oculta con candado:** ${code(x.reveals)}`, '');
    }
  }
  return `${parts.join('\n').trimEnd()}\n`;
}

/** Opciones de una variante en forma estable (claves ordenadas). */
const optionsText = (o: object | undefined): string => {
  const e = Object.entries(o ?? {}).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b));
  return e.length ? e.map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`).join(', ') : '—';
};
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');

function chaptersMarkdown(): string {
  const parts = header('Capítulos y escenarios · Arquitectura Medallion', [
    'Generado desde `src/simulations/medallion/content/chapters/*.ts` y `state/scenarios.ts`. No lo edite a mano:',
    `${REGEN}. Cada variante nombra un escenario del registro (\`scenarioId\`) y las opciones que ese escenario acepta; el [inventario de escenarios](escenarios.md) muestra el resultado de cada uno al ejecutar el motor.`,
    '', `Capítulos: ${CHAPTERS.length} (${CHAPTERS.filter((c) => c.status === 'available').length} disponibles).`]);
  for (const m of CHAPTER_MODULES) {
    const c = m.chapter;
    parts.push('', `## Capítulo ${c.id} · ${c.title}`, '', `- **Estado:** ${c.status === 'available' ? 'disponible' : 'en preparación'}`, `- **Objetivo:** ${c.objective}`,
      `- **Prerrequisito:** ${c.prerequisite ?? '—'}`, `- **Nodo:** ${c.node ? `\`${c.node}\`` : '—'} · **Tramo:** ${code(c.segment ?? [])}`, `- **Vistas:** ${code(stagesOf(c))} (abre en \`${stageOf(c)}\`)`);
    if (c.intro) parts.push(`- **Introducción:** ${c.intro}`);
    parts.push('', '**Variantes**', '', '| Id | Rótulo | Escenario | Opciones | Nota |', '|---|---|---|---|---|',
      ...variantsOf(c).map((v) => `| \`${v.id}\` | ${cell(v.label)} | \`${v.scenarioId}\` | ${cell(optionsText(v.options))} | ${cell(v.note)} |`), '');
    const own = Object.keys(m.scenarios ?? {});
    parts.push(`**Escenarios propios del capítulo:** ${code(own)}`, '');
    if (own.length) parts.push(...own.map((id) => `- \`${id}\` · ${m.scenarios![id as keyof typeof m.scenarios]!.label}`), '');
    parts.push(`**Conclusión:** ${c.conclusion}`, '', '**Limitaciones y decisiones del escenario**', '', list(c.limitations), '', `**Preguntas:** ${code(m.questions.map((x) => x.id))}`);
  }
  return `${parts.join('\n')}\n`;
}

/** Fila del inventario: se ejecuta el escenario con sus opciones por defecto (el motor es determinista). */
function scenarioRow(id: string): string {
  const spec = scenarioSpec(id)!;
  const { state, run } = runScenario(id);
  const sv = run.silverVersion === null ? undefined : state.silverVersions.find((s) => s.version === run.silverVersion);
  const silver = sv ? `${sv.rows.length}/${sv.originals}/${sv.quarantine.filter((e) => e.category === 'rejected').length}/${sv.quarantine.filter((e) => e.category === 'duplicate-excess').length}/${sv.heldValid}` : '—';
  const pub = state.published.ventas_por_ciudad;
  const gv = pub === null || pub === undefined ? undefined : state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === pub);
  const published = gv ? `@${gv.version}${gv.summary?.total != null ? ` · ${fmtInt(gv.summary.total)}` : ''}` : '—';
  return `| \`${id}\` | ${run.kind} | ${run.outcome} | ${silver} | ${published} | ${gv?.qualityStatus ?? '—'} | ${cell(spec.label)} |`;
}

function scenariosMarkdown(): string {
  const ids = scenarioIds();
  const parts = header('Escenarios · Arquitectura Medallion', [
    'Generado desde `state/scenarios.ts` (registro), `domain/scenarios.ts` (escenarios de dominio) y `content/chapters/*.ts` (escenarios propios de cada capítulo). No lo edite a mano:',
    `${REGEN}. Un escenario es una función **pura y determinista** que devuelve \`{ state, run }\`: el estado del lago y la ejecución que se reproduce paso a paso. No hay datos aleatorios ni reloj real (el laboratorio usa \`shared/random\` con semilla; ver [dominio.md](dominio.md)).`,
    '', `Total: **${ids.length} escenarios** registrados. La tabla se obtiene ejecutando el motor con las opciones por defecto de cada escenario; las columnas «Silver» muestran aceptadas/originales/rechazadas/duplicados/retenidas de la versión de Silver de la ejecución.`,
    '«Publicado» es la versión vigente de `ventas_por_ciudad` y su total en COP tras la ejecución (— si no hay publicación); «Calidad» es el `qualityStatus` de esa versión.',
    '', 'La relación entre capítulos, variantes y escenarios está en [capitulos.md](capitulos.md).', '',
    '## Escenarios base', '', `Son los del dominio (\`domain/scenarios.ts\`), los que recorren el hilo del caso (ver [dominio.md](dominio.md)): ${code(Object.keys(CORE_SCENARIOS))}. Los demás son escenarios propios de un capítulo (\`chNN-…\`).`, '',
    '## Inventario completo', '',
    '| Id | Tipo | Resultado | Silver | Publicado | Calidad | Descripción |', '|---|---|---|---|---|---|---|', ...ids.map(scenarioRow), '',
    'Notas de lectura:', '',
    '- **Resultado** es el `RunOutcome`: `published`, `unchanged`, `blocked`, `review-required` o `failed`. Un `failed` conserva la publicación anterior (la columna «Publicado» muestra la versión que sigue vigente).',
    '- **Calidad** es el `qualityStatus` del producto: `ok`, `warnings`, `with-exceptions`, `blocked` o `failed`. Una versión incompleta (fuentes ausentes) se rotula en la cobertura declarada (`Completeness`), no se oculta.',
    '- Los escenarios `ch15-iNN` inyectan el incidente `INN` y `ch15-iNN-recup` aplica su recuperación; ver [incidentes.md](incidentes.md).',
    '- Las variantes del laboratorio (capítulo 16) no figuran aquí: se generan a partir de los parámetros y de los presets (ver [dominio.md](dominio.md) y la sección del capítulo 16 en [guia-docente.md](guia-docente.md)).',
    '- El registro (`state/scenarios.ts`, `scenarioSpec`) devuelve `undefined` para un identificador desconocido y no ejecuta código de usuario.']);
  return `${parts.join('\n')}\n`;
}

describe('documentación generada de Medallion', () => {
  for (const [path, make] of [[GUIDE, guideMarkdown], [BANK, bankMarkdown], [CHAPTERS_DOC, chaptersMarkdown], [SCENARIOS_DOC, scenariosMarkdown]] as const) {
    it(`${path} está al día con el código`, () => {
      const md = make();
      if (process.env.UPDATE_MED_DOCS === '1') {
        if (process.env.CI) throw new Error('No se regenera documentación en CI: quite UPDATE_MED_DOCS=1 o regenérela localmente.');
        writeFileSync(path, md, 'utf8');
      }
      expect(existsSync(path)).toBe(true);
      expect(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')).toBe(md);
    });
  }

  it('la generación es determinista', () => {
    expect(guideMarkdown()).toBe(guideMarkdown());
    expect(bankMarkdown()).toBe(bankMarkdown());
    expect(chaptersMarkdown()).toBe(chaptersMarkdown());
    expect(scenariosMarkdown()).toBe(scenariosMarkdown());
  });

  it('cada capítulo disponible tiene guía docente (pregunta guía y guion) y al menos dos preguntas', () => {
    for (const c of CHAPTERS.filter((x) => x.status === 'available')) {
      expect(c.guide?.trim(), `pregunta guía del capítulo ${c.id}`).toBeTruthy();
      expect(c.notes?.length, `guion del capítulo ${c.id}`).toBeGreaterThan(0);
      expect(c.conclusion.trim(), `conclusión del capítulo ${c.id}`).toBeTruthy();
      expect(c.limitations.length, `limitaciones del capítulo ${c.id}`).toBeGreaterThan(0);
      expect(questionsOf(c.id).length, `preguntas del capítulo ${c.id}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('los ids de pregunta son únicos y cada pregunta pertenece al capítulo de su módulo', () => {
    const ids = QUESTIONS.map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of CHAPTER_MODULES) for (const x of m.questions) expect(x.chapter, x.id).toBe(m.chapter.id);
  });

  it('las claves de evidence y reveals existen en el registro de claves', () => {
    for (const x of QUESTIONS) for (const k of [...x.evidence, ...x.reveals]) expect(Object.hasOwn(ELEMENT_KEYS, k), `${x.id}: ${k}`).toBe(true);
  });

  it('los ids de variante son únicos por capítulo y sus escenarios existen y aceptan las opciones declaradas', () => {
    const known = new Set(scenarioIds());
    for (const c of CHAPTERS) {
      const vs = variantsOf(c);
      expect(new Set(vs.map((v) => v.id)).size, `variantes del capítulo ${c.id}`).toBe(vs.length);
      for (const v of vs) {
        expect(known.has(v.scenarioId), `${c.id}/${v.id}: escenario ${v.scenarioId}`).toBe(true);
        const accepts = scenarioSpec(v.scenarioId)!.accepts as readonly string[];
        for (const k of Object.keys(v.options ?? {})) expect(accepts, `${c.id}/${v.id}: opción ${k}`).toContain(k);
      }
    }
  });

  it('los escenarios propios de los capítulos están registrados y no se repiten entre módulos', () => {
    const own = CHAPTER_MODULES.flatMap((m) => Object.keys(m.scenarios ?? {}));
    expect(new Set(own).size).toBe(own.length);
    for (const id of own) expect(scenarioSpec(id), id).toBeDefined();
  });

  it('las cifras escritas en los rótulos de escenario coinciden con el total que calcula el motor', () => {
    const FIGURE = /\b\d{1,3}(?:\.\d{3})+\b/g;
    let checked = 0;
    for (const id of scenarioIds()) {
      const label = scenarioSpec(id)!.label;
      const figures = label.match(FIGURE) ?? [];
      if (figures.length === 0) continue;
      const total = runScenario(id).metrics.goldTotal.value;
      for (const f of figures) { expect(Number(f.replaceAll('.', '')), `${id}: «${label}» (total del motor ${total})`).toBe(total); checked += 1; }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
