import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DG_TERMS } from '../src/shared/glossary/dg';
import { CHAPTERS, CHAPTER_MODULES } from '../src/simulations/data-governance/content/chapters';
import { ELEMENT_KEYS, QUESTIONS, questionsOf, resolveQuestion } from '../src/simulations/data-governance/content/questions';
import { STAGE_REGISTRY } from '../src/simulations/data-governance/content/stages';
import { GENERAL_NOTES, SHORTCUTS, TEACHER_GUIDE } from '../src/simulations/data-governance/content/teacherGuide';
import { INCIDENTS, INCIDENT_CACHE_TTL, INCIDENT_CATALOG, INCIDENT_IDS, MATRIX, detectAll } from '../src/simulations/data-governance/domain';
import { LAB_DEFAULTS, LAB_UI_CAPACITY } from '../src/simulations/data-governance/state/lab';
import { runCommittee } from '../src/simulations/data-governance/state/labActivities';
import { buildView } from '../src/simulations/data-governance/state/view';
import { AUDIT_FILES } from '../src/simulations/data-governance/state/labActivities';
import { INC7_SCRIPT, INC8_SCRIPT } from '../src/simulations/data-governance/state/models/lifecycle';
import { runScript, type ChapterScript } from '../src/simulations/data-governance/state/script';

/**
 * Documentación del simulador Data Governance generada desde el código (fuente única), con el mismo patrón que `dl-docs.test.ts`:
 *  - `guia-docente.md` y `banco-preguntas.md`: completos, generados de `content/chapters/*.ts`, `content/questions.ts`, `content/teacherGuide.ts`
 *    y del glosario `shared/glossary/dg/`;
 *  - `incidentes.md`, `limitaciones.md` y `pruebas.md`: la narrativa es manual; la zona entre marcadores se genera de `INCIDENT_CATALOG` y los
 *    detectores reales, de `bench-results/dg-engine.txt` y de `MATRIX`.
 * Regenerar: `UPDATE_DG_DOCS=1 npx vitest run tests/dg-docs.test.ts`. Sin la variable, la prueba falla si un documento quedó viejo.
 * En CI no se regenera.
 *
 * Además guarda dos reglas editoriales de la fase (especificación §0 y §21): ninguna afirmación de cumplimiento legal o de privacidad
 * garantizada, y las referencias a la Ley 1581 solo dicen lo verificado en §21.
 */
const DIR = 'docs/data-governance';
const REGEN = 'regénerelo con `UPDATE_DG_DOCS=1 npx vitest run tests/dg-docs.test.ts`';
const list = (xs: readonly string[]): string => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- —');
const code = (xs: readonly string[]): string => xs.map((k) => `\`${k}\``).join(', ') || '—';
const cell = (s: string): string => s.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const lf = (s: string): string => s.replace(/\r\n/g, '\n');
const read = (path: string): string => lf(readFileSync(path, 'utf8'));

const mark = (name: string) => ({ start: `<!-- generado:${name}:inicio -->`, end: `<!-- generado:${name}:fin -->` });

function splice(doc: string, name: string, zone: string): string {
  const { start, end } = mark(name);
  const a = doc.indexOf(start);
  const b = doc.indexOf(end);
  if (a < 0 || b < a) throw new Error(`Faltan los marcadores ${start} … ${end}`);
  return `${doc.slice(0, a + start.length)}\n${zone}\n${doc.slice(b)}`;
}

// ── Incidentes ─────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Dónde se ve cada incidente en la interfaz. Un capítulo tiene un guion principal (`script`); el capítulo 10 usa además dos guiones propios
 * para los incidentes 7 y 8 (`state/models/lifecycle.ts`) y la actividad 5 del laboratorio ejecuta expedientes con un incidente oculto.
 */
interface Surface { readonly label: string; readonly chapter: number | null; readonly script: ChapterScript }
const SURFACES: readonly Surface[] = [
  ...CHAPTER_MODULES.map((m) => ({ label: `${m.chapter.id}`, chapter: m.chapter.id, script: m.script })),
  { label: '10 (detector 7)', chapter: null, script: INC7_SCRIPT },
  { label: '10 (detector 8)', chapter: null, script: INC8_SCRIPT },
];
const activates = (s: ChapterScript, id: string): boolean => (s.incidents ?? []).includes(id as never) || (s.extraEvents ?? []).some((e) => e.kind === 'incident' && e.incident === id && e.active);
const activatedIn = (id: string): string[] => SURFACES.filter((s) => activates(s.script, id)).map((s) => s.label);
const detectedIn = (id: string): string[] => SURFACES.filter((s) => detectAll(runScript(s.script)).includes(id as never)).map((s) => s.label);
const labFilesOf = (id: string): string[] => AUDIT_FILES.filter((f) => f.hidden === id).map((f) => `${f.id.replace('expediente-', '')}`);
/** Incidentes que ninguna vista de la interfaz activa. */
const withoutSurface = (): string[] => INCIDENT_IDS.filter((id) => activatedIn(id).length === 0 && labFilesOf(id).length === 0);
const listText = (xs: readonly string[]): string => (xs.length ? xs.join(', ') : '—');

function incidentsZone(): string {
  const byId = new Map(INCIDENTS.map((i) => [i.id, i]));
  const rows = INCIDENT_CATALOG.map((c) => {
    const full = byId.get(c.id)!;
    const n = INCIDENT_IDS.indexOf(c.id) + 1;
    return `| ${n} | \`${c.id}\` | ${cell(c.title)} | ${cell(c.activation)} | ${cell(c.effect)} | ${cell(c.recovery)} | ${cell(full.evidenceOnActivation)} | ${cell(full.evidenceOnRecovery)} | ${listText(activatedIn(c.id))} | ${listText(detectedIn(c.id))} | ${listText(labFilesOf(c.id))} |`;
  });
  return [
    `Zona generada desde \`domain/incidents.ts\` (\`INCIDENT_CATALOG\` e \`INCIDENTS\`), de los guiones de los capítulos y de la ejecución real de cada uno (\`runScript\` y \`detectAll\`); no la edite a mano: ${REGEN}.`,
    '', `Total: ${INCIDENT_CATALOG.length} incidentes. Sin ninguna vista que los active: ${listText(withoutSurface().map((id) => `\`${id}\``))}.`,
    '', '| n.º | clave | incidente | activación | efecto | recuperación | evidencia al activarse | evidencia tras recuperar | capítulos cuyo guion lo activa | capítulos donde un detector lo informa en ese guion | expedientes de la actividad 5 del laboratorio |',
    '|---:|---|---|---|---|---|---|---|---|---|---|', ...rows,
  ].join('\n');
}
// ── Rendimiento (limitaciones.md) ──────────────────────────────────────────────────────────────────────────────────────

const ENGINE_BENCH = 'bench-results/dg-engine.txt';
function engineRows(): { label: string; line: string }[] {
  return read(ENGINE_BENCH).split('\n').filter((l) => l.trim()).map((l) => ({ label: l.split(' | ')[0], line: l }));
}

function performanceZone(): string {
  const rows = engineRows();
  const official = rows.find((r) => r.label.startsWith('OFICIAL §18'));
  if (!official) throw new Error(`${ENGINE_BENCH} no tiene la fila OFICIAL §18`);
  const ms = /motor mediana (\d+) ms/.exec(official.line)![1];
  const verdict = /NO CUMPLE/.test(official.line) ? 'NO CUMPLE' : 'CUMPLE';
  const table = rows.map((r) => {
    const f = r.line.split(' | ');
    const pick = (re: RegExp): string => f.map((x) => re.exec(x)?.[1]).find((x) => x !== undefined) ?? '—';
    const oracle = /oráculo mediana (\d+) ms/.exec(r.line)?.[1];
    return `| ${cell(f[0])} | ${pick(/^titulares (\d+)/)} | ${pick(/^solicitudes (\d+)/)} | ${pick(/^reglas (\d+)/)} | ${pick(/^motor mediana (\d+) ms/)} ms | ${pick(/^por solicitud ([\d.]+) ms/)} ms | ${oracle ? `${oracle} ms` : 'no medido'} |`;
  });
  return [
    `Zona generada desde \`${ENGINE_BENCH}\` (\`bench/dg-engine.bench.ts\`, sin aciertos de caché y con semilla nueva por repetición); no la edite a mano: ${REGEN}.`,
    '', `Objetivo oficial de §18 (1 000 titulares, 50 reglas y 5 000 solicitudes en menos de 1 000 ms): el motor tarda una mediana de **${ms} ms**. Veredicto del benchmark: **${verdict}**.`,
    '', '| escalón | titulares | solicitudes | reglas | motor (mediana) | por solicitud | oráculo (mediana) |', '|---|---:|---:|---:|---:|---:|---:|', ...table,
  ].join('\n');
}

// ── Matriz (pruebas.md) ────────────────────────────────────────────────────────────────────────────────────────────────

function matrixZone(): string {
  const rows = MATRIX.map((m) => {
    const kinds = new Map<string, number>();
    for (const e of m.expect) kinds.set(e.kind, (kinds.get(e.kind) ?? 0) + 1);
    return `| ${m.id} | ${m.scenario} | ${cell(m.title)} | ${m.policy} | ${m.events.length} | ${[...kinds.entries()].map(([k, n]) => `${k}×${n}`).join(', ')} |`;
  });
  return [
    `Zona generada desde \`domain/data/matrix.ts\` (\`MATRIX\`); no la edite a mano: ${REGEN}.`,
    '', `Total: ${MATRIX.length} casos.`,
    '', '| caso | escenario | título | política | eventos | expectativas |', '|---|---:|---|---|---:|---|', ...rows,
  ].join('\n');
}

// ── Guía docente y banco de preguntas ──────────────────────────────────────────────────────────────────────────────────

const viewLabel = (id: string): string => (STAGE_REGISTRY as Record<string, { label: string }>)[id]?.label ?? id;

function glossary(): string {
  const used = new Map<string, { core: number[]; support: number[] }>();
  for (const c of CHAPTERS) {
    for (const [kind, ids] of [['core', c.terms.core], ['support', c.terms.support]] as const) {
      for (const id of ids) {
        const u = used.get(id) ?? { core: [], support: [] };
        u[kind].push(c.id);
        used.set(id, u);
      }
    }
  }
  const rows = DG_TERMS.map((t) => {
    const u = used.get(t.id);
    const where = u ? [u.core.length ? `núcleo en ${u.core.join(', ')}` : '', u.support.length ? `apoyo en ${u.support.join(', ')}` : ''].filter(Boolean).join('; ') : 'sin capítulo';
    return `| \`${t.id}\` | ${cell(t.es)} | ${cell(t.en)} | ${cell(t.definition)} | ${cell(t.note ?? '')} | ${where} |`;
  });
  return ['| id | término | inglés | definición | nota | capítulos |', '|---|---|---|---|---|---|', ...rows].join('\n');
}

function guide(): string {
  const p = ['# Guía docente · Data Governance', '',
    `Generada desde \`src/simulations/data-governance/content/chapters/*.ts\`, \`content/teacherGuide.ts\`, \`content/stages.ts\` y \`src/shared/glossary/dg/\`. No la edite a mano: ${REGEN}. Las cifras de la conclusión salen del motor (variante inicial de cada capítulo, paso 0, como las calcula la aplicación). Las políticas, los usuarios y los datos son ficticios y sintéticos: el simulador no certifica nada ni afirma cumplimiento legal.`, '',
    `Capítulos: ${CHAPTERS.length}. Preguntas: ${QUESTIONS.length}. Términos de glosario propios: ${DG_TERMS.length}.`, '', '## Notas generales', '', list(GENERAL_NOTES), '', '## Atajos de teclado', '',
    '| tecla | acción |', '|---|---|', ...SHORTCUTS.map(([k, a]) => `| ${cell(k)} | ${cell(a)} |`), '', '## Guía por capítulo'];
  for (const m of CHAPTER_MODULES) {
    const c = m.chapter;
    const v0 = c.variants[0];
    const facts = buildView(c.id, v0.id, 0).facts;
    p.push('', `### Capítulo ${c.id} · ${c.title}`, '', `**Objetivo:** ${c.objective}`, '', `**Pregunta guía:** ${c.guide}`, '', `**Introducción:** ${c.intro}`, '');
    if (c.prerequisite) p.push(`**Prerrequisito:** ${c.prerequisite}`, '');
    p.push(`**Vistas:** ${c.stages.map(viewLabel).join(' · ')}`, '',
      `**Guion del motor:** casos ${code(m.script.cases)}${m.script.incidents?.length ? `; incidentes activos desde el inicio ${code(m.script.incidents)}` : ''}`, '',
      '**Variantes:**', '', list(c.variants.map((v) => `\`${v.id}\` · ${v.label} (solicitud \`${v.request}\`): ${v.note}`)), '',
      '**Conceptos núcleo:** ' + code(c.terms.core) + ' · **de apoyo:** ' + code(c.terms.support), '',
      '**Guion sugerido**', '', list(c.notes), '');
    const g = TEACHER_GUIDE[c.id];
    if (g) p.push(`**Duración sugerida:** ${g.minutes} min`, '', '**Preparación**', '', list(g.prepare), '', '**Secuencia en el simulador**', '', list(g.steps), '',
      '**Para discutir**', '', list(g.discuss), '', '**Errores frecuentes**', '', list(g.pitfalls), '', '**Cómo evaluar**', '', list(g.assess), '');
    p.push(`**Conclusión del capítulo:** ${c.conclusion(facts)}`, '', '**Limitaciones**', '', list(c.limitations), '', `**Preguntas:** ${code(questionsOf(c.id).map((x) => x.id))}`);
  }
  p.push('', '## Glosario del simulador', '', 'Términos nuevos de `src/shared/glossary/dg/` (todos con `modules: [\'data-governance\']`). Ninguno afirma cumplimiento legal ni anonimización garantizada.', '', glossary());
  return `${p.join('\n')}\n`;
}

function bank(): string {
  const p = ['# Banco de preguntas · Data Governance', '',
    `Generado desde \`content/chapters/*.ts\` y \`content/questions.ts\`. No lo edite a mano: ${REGEN}. Las referencias a variantes que lleva el texto en el código se muestran resueltas con la etiqueta del selector SIN el candado, que es lo que ve el docente.`, '',
    'Política del candado: `evidence` son los elementos que la pregunta necesita visibles; `reveals`, los que contienen su respuesta y se ocultan en Evaluación mientras no se autoricen las respuestas. Si una clave es evidencia de otra pregunta del capítulo, la evidencia gana. Los `leaks` son fragmentos cortos que no pueden aparecer en ninguna superficie bajo el candado.', '',
    `Total: ${QUESTIONS.length} preguntas (${Object.keys(ELEMENT_KEYS).length} claves de elemento).`];
  for (const c of CHAPTERS) {
    const qs = questionsOf(c.id);
    if (!qs.length) continue;
    p.push('', `## Capítulo ${c.id} · ${c.title}`);
    for (const raw of qs) {
      const q = resolveQuestion(raw, false);
      p.push('', `### ${q.id}`, '', `**Objetivo:** ${q.objective}`, '', `**Contexto:** ${q.context}`, '', `**Pregunta:** ${q.prompt}`, '', `**Respuesta:** ${q.answer}`, '', `**Por qué:** ${q.why}`, '',
        `**Cómo comprobarlo:** ${q.demo}`, '', '**Errores frecuentes:**', '', list(q.misconceptions), '', `**Evidencia:** ${code(q.evidence)}`, '', `**Oculta bajo el candado:** ${code(q.reveals)}`, '', `**Fragmentos que no pueden filtrarse:** ${code(q.leaks)}`);
    }
  }
  return `${p.join('\n')}\n`;
}

// ── Sincronización ─────────────────────────────────────────────────────────────────────────────────────────────────────

function sync(path: string, make: (current: string) => string): void {
  const current = existsSync(path) ? read(path) : '';
  const next = make(current);
  if (process.env.UPDATE_DG_DOCS === '1') {
    if (process.env.CI) throw new Error('No se regenera documentación en CI: quite UPDATE_DG_DOCS=1 o regenérela localmente.');
    mkdirSync(DIR, { recursive: true });
    writeFileSync(path, next, 'utf8');
  }
  expect(existsSync(path), `${path} no existe: ${REGEN}`).toBe(true);
  expect(read(path)).toBe(next);
}

// ── Reglas editoriales ─────────────────────────────────────────────────────────────────────────────────────────────────

const fold = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const FORBIDDEN: readonly { readonly name: string; readonly re: RegExp }[] = [
  { name: 'cumple la ley', re: /\bcumpl(?:e|en)\s+(?:con\s+)?la\s+ley\b/g },
  { name: 'certifica', re: /\bcertifica(?:n)?\b/g },
  { name: 'garantiza la privacidad', re: /\bgarantiza(?:n)?\s+la\s+privacidad\b/g },
  { name: 'anonimiza', re: /\banonimiza(?:n)?\b/g },
];
/** Antes de la frase prohibida, dentro de su cláusula: una negación o el enunciado de una creencia errónea que el texto corrige. */
const NEGATED = /\b(?:no|ni|nunca|jamas|tampoco|sin|ningun[oa]?|creer|pensar|suponer|confundir|creencia)\b/;
const CLAUSE_BREAK = /[.;:?!\n()]/;

/** Frases prohibidas usadas en forma afirmativa: se ignoran las negadas («no certifica»), las creencias erróneas y las menciones entre comillas o código. */
export function affirmativeClaims(text: string): string[] {
  const plain = fold(text);
  const found: string[] = [];
  for (const { name, re } of FORBIDDEN) {
    for (const m of plain.matchAll(new RegExp(re.source, 'g'))) {
      const at = m.index ?? 0;
      let start = at;
      while (start > 0 && !CLAUSE_BREAK.test(plain[start - 1])) start -= 1;
      const before = plain.slice(start, at);
      const quotes = (s: string, q: string): number => s.split(q).length - 1;
      const quoted = quotes(before, '«') > quotes(before, '»') || quotes(before, '`') % 2 === 1 || quotes(before, '"') % 2 === 1;
      if (NEGATED.test(before) || quoted) continue;
      found.push(`${name}: …${plain.slice(Math.max(0, at - 40), at + m[0].length + 20).replace(/\s+/g, ' ')}…`);
    }
  }
  return found;
}

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const docsOf = (): string[] => readdirSync(DIR).filter((n) => n.endsWith('.md')).map((n) => `${DIR}/${n}`);
/** Textos del simulador que ve el estudiante: código del módulo y glosario propio. */
const sourcesOf = (): string[] => [...walk('src/simulations/data-governance'), ...walk('src/shared/glossary/dg')].filter((p) => /\.(ts|tsx)$/.test(p));

interface Law {
  readonly url: string;
  readonly consulted: string;
  readonly range: readonly [number, number];
  readonly titles: ReadonlyMap<number, string>;
}
function section21(): Law {
  const spec = read(`${DIR}/especificacion.md`);
  const body = spec.slice(spec.indexOf('## 21.'), spec.indexOf('## Limitaciones conocidas'));
  const range = /Títulos de los artículos (\d+) a (\d+)/.exec(body)!;
  const titles = new Map<number, string>();
  for (const m of body.matchAll(/(\d+)(?: y (\d+))? «([^»]+)»/g)) { titles.set(Number(m[1]), m[3]); if (m[2]) titles.set(Number(m[2]), m[3]); }
  return { url: /(https?:\/\/\S+?\.html)/.exec(body)![1], consulted: /Consultada el (\d{4}-\d{2}-\d{2})/.exec(body)![1], range: [Number(range[1]), Number(range[2])], titles };
}

/** Problemas de un texto en sus referencias a la Ley 1581 y al Decreto 1377, frente a lo verificado en §21. */
export function lawProblems(text: string, law: Law): string[] {
  const problems: string[] = [];
  const sentences = text.split(/(?<=[.!?])\s+|\n/);
  for (const s of sentences) {
    if (/\b1581\b/.test(s)) {
      if (/\b1581\b(?! de 2012)/.test(s)) problems.push(`la Ley 1581 se cita sin «de 2012»: ${s.trim().slice(0, 120)}`);
      for (const m of s.matchAll(/art(?:ículo|\.)s?\s+(\d+(?:\s*(?:,|y)\s*\d+)*)/gi)) {
        for (const n of m[1].split(/\s*(?:,|y)\s*/).map(Number)) if (n < law.range[0] || n > law.range[1]) problems.push(`artículo ${n} fuera de lo verificado (${law.range.join(' a ')}): ${s.trim().slice(0, 120)}`);
      }
      for (const m of s.matchAll(/art(?:ículo|\.)\s+(\d+)\s+«([^»]+)»/gi)) {
        const expected = law.titles.get(Number(m[1]));
        if (expected && expected !== m[2]) problems.push(`el artículo ${m[1]} se titula «${expected}» en §21, no «${m[2]}»`);
      }
    }
    for (const u of s.matchAll(/https?:\/\/\S*ley_1581\S*?\.html/g)) if (u[0] !== law.url) problems.push(`la URL de la Ley 1581 difiere de §21: ${u[0]}`);
  }
  // El decreto se juzga por párrafo: «Decreto 1377 de 2013 … No se pudo consultar …; no se cita» ocupa dos frases.
  for (const line of text.split('\n')) {
    if (/\b(?:1377|1074)\b/.test(line) && /decreto/i.test(line) && !/\bno se (?:cita|pudo)\b|\bno verificado\b/i.test(line)) problems.push(`el Decreto 1377 de 2013 no se cita (§21): ${line.trim().slice(0, 120)}`);
  }
  for (const m of text.matchAll(/Consultada el (\d{4}-\d{2}-\d{2})/g)) if (m[1] !== law.consulted) problems.push(`fecha de consulta ${m[1]} distinta de la de §21 (${law.consulted})`);
  return problems;
}

// ── Pruebas ────────────────────────────────────────────────────────────────────────────────────────────────────────────

describe('documentación generada del simulador Data Governance', () => {
  it('guia-docente.md está al día con el código (capítulos, variantes, preguntas y glosario)', () => { sync(`${DIR}/guia-docente.md`, () => guide()); });
  it('banco-preguntas.md está al día con QUESTIONS', () => { sync(`${DIR}/banco-preguntas.md`, () => bank()); });
  it('incidentes.md: la zona generada está al día con INCIDENT_CATALOG y los detectores reales', () => {
    sync(`${DIR}/incidentes.md`, (cur) => splice(cur, 'incidentes', incidentsZone()));
    expect(INCIDENT_CATALOG).toHaveLength(10);
    expect(incidentsZone().split('\n').filter((l) => /^\| \d+ \| `/.test(l))).toHaveLength(10);
    // Qué incidentes no activa ninguna vista lo declara incidentes.md; si una vista nueva lo activa, hay que actualizar ese texto.
    expect(withoutSurface()).toEqual(['indirect-exposure']);
    expect(read(`${DIR}/incidentes.md`)).toContain('El incidente 9 (`indirect-exposure`) no lo activa ninguna vista');
  });
  it('limitaciones.md: la zona de rendimiento coincide con bench-results/dg-engine.txt', () => {
    sync(`${DIR}/limitaciones.md`, (cur) => splice(cur, 'rendimiento', performanceZone()));
    expect(performanceZone()).toContain('OFICIAL §18');
  });
  it('pruebas.md: la matriz generada coincide con MATRIX', () => {
    sync(`${DIR}/pruebas.md`, (cur) => splice(cur, 'matriz', matrixZone()));
    expect(matrixZone().split('\n').filter((l) => /^\| M\d/.test(l))).toHaveLength(MATRIX.length);
  });
  it('ningún documento deja marcas de variante sin resolver', () => {
    for (const t of [guide(), bank()]) {
      expect(t).not.toContain('{{');
      expect(t).not.toContain('«?»');
    }
  });
  it('la generación es determinista y cubre los 16 capítulos', () => {
    expect(guide()).toBe(guide());
    expect(bank()).toBe(bank());
    expect(incidentsZone()).toBe(incidentsZone());
    expect(CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const c of CHAPTERS) {
      expect(TEACHER_GUIDE[c.id], `guía docente del capítulo ${c.id}`).toBeDefined();
      expect(guide()).toContain(`### Capítulo ${c.id} ·`);
    }
    for (const t of DG_TERMS) expect(guide(), `término ${t.id}`).toContain(`| \`${t.id}\` |`);
    for (const q of QUESTIONS) expect(bank(), `pregunta ${q.id}`).toContain(`### ${q.id}`);
  });
});

describe('afirmaciones prohibidas (§0)', () => {
  it('el detector distingue la forma afirmativa de la negada, de la creencia errónea y de la mención', () => {
    for (const bad of ['El simulador certifica el cumplimiento.', 'La máscara anonimiza el dato.', 'Esta política cumple la ley.', 'El motor garantiza la privacidad de los titulares.', 'Los auditores certifican la política.']) {
      expect(affirmativeClaims(bad), bad).not.toEqual([]);
    }
    for (const ok of ['El simulador no certifica nada.', 'Enmascarar no anonimiza.', 'Ni garantiza la privacidad ni cumple la ley.', 'Creer que el seudónimo anonimiza.', 'Nunca se dice «cumple la ley» de una política ficticia.', 'Sin cumplir la ley.', 'Se registra el certificado y la anonimización como conceptos.']) {
      expect(affirmativeClaims(ok), ok).toEqual([]);
    }
  });
  it('ni los documentos ni los textos del simulador afirman cumplimiento legal, certificación, privacidad garantizada o anonimización', () => {
    const problems: string[] = [];
    for (const f of [...docsOf(), ...sourcesOf()]) for (const c of affirmativeClaims(read(f))) problems.push(`${f}: ${c}`);
    expect(problems).toEqual([]);
  });
  it('los documentos generados tampoco', () => {
    for (const t of [guide(), bank(), incidentsZone(), performanceZone(), matrixZone()]) expect(affirmativeClaims(t)).toEqual([]);
  });
});

describe('referencias normativas (§21)', () => {
  const law = section21();
  it('§21 conserva lo verificado: fuente, fecha de consulta, rango de artículos y títulos', () => {
    expect(law.url).toBe('http://www.secretariasenado.gov.co/senado/basedoc/ley_1581_2012.html');
    expect(law.consulted).toBe('2026-12-10');
    expect(law.range).toEqual([1, 30]);
    expect([...law.titles.keys()].sort((a, b) => a - b)).toEqual([3, 4, 5, 8, 9, 10, 17, 18, 19, 23, 25]);
    expect(law.titles.get(3)).toBe('Definiciones');
  });
  it('el detector de referencias detecta citas fuera de lo verificado', () => {
    expect(lawProblems('La Ley 1581 define la finalidad.', law)).not.toEqual([]);
    expect(lawProblems('La Ley Estatutaria 1581 de 2012 (artículo 40) obliga.', law)).not.toEqual([]);
    expect(lawProblems('La Ley 1581 de 2012, artículo 3 «Principios», define.', law)).not.toEqual([]);
    expect(lawProblems('El Decreto 1377 de 2013 reglamenta la autorización.', law)).not.toEqual([]);
    expect(lawProblems('La Ley Estatutaria 1581 de 2012, artículo 4 «Principios para el tratamiento de datos personales».', law)).toEqual([]);
    expect(lawProblems('El Decreto 1377 de 2013 no se cita: no se pudo verificar.', law)).toEqual([]);
  });
  it('las referencias a la Ley 1581 y al Decreto 1377 en documentos y textos del simulador coinciden con §21', () => {
    const problems: string[] = [];
    const files = [...docsOf(), ...sourcesOf(), 'README.md', ...['arquitectura', 'guia-docente', 'pruebas', 'github-pages', 'limitaciones-y-evolucion'].map((n) => `docs/${n}.md`)];
    for (const f of files) for (const p of lawProblems(read(f), law)) problems.push(`${f}: ${p}`);
    expect(problems).toEqual([]);
  });
  it('limitaciones.md cita la ley solo como analogía pedagógica, con la fuente de §21', () => {
    const text = read(`${DIR}/limitaciones.md`);
    expect(text).toContain('Ley Estatutaria 1581 de 2012');
    expect(text).toContain(law.url);
    expect(text).toMatch(/analogía pedagógica/);
    expect(text).toMatch(/no es una implementación de la ley/);
  });
});

describe('limitaciones.md: lo que afirma sobre el motor es verdad', () => {
  const doc = read(`${DIR}/limitaciones.md`);
  it('el TTL de la caché del PEP es fijo y el laboratorio no lo ofrece como campo editable', () => {
    expect(INCIDENT_CACHE_TTL).toBe(3);
    expect(doc).toContain('INCIDENT_CACHE_TTL = 3');
    expect(LAB_DEFAULTS.pepCacheTtl).toBe(INCIDENT_CACHE_TTL);
  });
  it('exceptionsToReview queda vacío con los datos canónicos: en todos los guiones de capítulo y en el comité del laboratorio', () => {
    const impacts = CHAPTER_MODULES.flatMap((m) => runScript(m.script).impact);
    expect(impacts.length, 'hay análisis de impacto que mirar').toBeGreaterThan(0);
    for (const i of impacts) expect(i.exceptionsToReview).toEqual([]);
    expect(runCommittee().exceptionsToReview).toEqual([]);
    expect(doc).toContain('exceptionsToReview');
  });
  it('el objetivo de §18 sigue sin alcanzarse mientras el benchmark del motor diga NO CUMPLE (y el documento lo reconoce)', () => {
    const official = engineRows().find((r) => r.label.startsWith('OFICIAL §18'))!;
    expect(doc).toContain('El objetivo oficial de §18 no se alcanza');
    expect(/NO CUMPLE/.test(official.line), 'si el benchmark ya cumple, reescriba la sección «Del rendimiento» de limitaciones.md').toBe(true);
  });
  it('la capacidad de la interfaz que cita coincide con LAB_UI_CAPACITY', () => {
    expect(doc).toContain(`**${LAB_UI_CAPACITY.dataSubjects} titulares, ${LAB_UI_CAPACITY.requests} solicitudes y ${LAB_UI_CAPACITY.rules} reglas**`);
  });
  it('el mutante sortOriginal lo cubre solo I19: la matriz tripartita no lo detecta y el documento lo dice', () => {
    expect(doc).toContain('`sortOriginal` solo lo cubre I19');
    expect(read(`${DIR}/pruebas.md`)).toContain('`sortOriginal` sobrevive a la matriz tripartita');
  });
});

describe('pruebas.md', () => {
  const doc = read(`${DIR}/pruebas.md`);
  it('cada invariante I1 a I19 figura con al menos una prueba que existe', () => {
    for (let i = 1; i <= 19; i++) {
      const row = doc.split('\n').find((l) => new RegExp(`^\\| I${i} \\|`).test(l));
      expect(row, `fila de I${i}`).toBeDefined();
      const files = [...row!.matchAll(/`(tests\/dg-[\w.-]+\.ts)`/g)].map((m) => m[1]);
      expect(files.length, `pruebas de I${i}`).toBeGreaterThan(0);
      for (const f of files) expect(existsSync(f), `${f} (I${i})`).toBe(true);
    }
  });
  it('todo archivo de pruebas, de benchmark y de scripts que cita existe', () => {
    for (const m of read(`${DIR}/pruebas.md`).matchAll(/`((?:tests|e2e|bench|scripts)\/[\w./-]+\.(?:ts|mjs))`/g)) expect(existsSync(m[1]), m[1]).toBe(true);
  });
});
