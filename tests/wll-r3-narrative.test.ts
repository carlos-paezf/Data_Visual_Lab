import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/simulations/warehouse-lake-lakehouse/content/chapters';
import { questionsOf } from '../src/simulations/warehouse-lake-lakehouse/content/questions';
import { presentStep } from '../src/simulations/warehouse-lake-lakehouse/content/present';
import { COMPONENT_LABEL, VALUE_LABEL } from '../src/simulations/warehouse-lake-lakehouse/content/narrative';
import { buildView } from '../src/simulations/warehouse-lake-lakehouse/state/view';

/**
 * R3-02: la narrativa del estudiante (entrada, resultado, métrica, ubicación, metadatos…) no puede mostrar JSON crudo,
 * claves camelCase internas, booleanos crudos ni valores indefinidos. Recorre TODOS los pasos de TODAS las variantes de los 16
 * capítulos con el mismo presentador que usa la interfaz (`presentStep`).
 */
const SEL = { profile: 'lake', format: 'parquet', optimization: 'all' } as const;
const SELECTIONS = [SEL, { profile: 'lakehouse', format: 'parquet', optimization: 'stats' }, { profile: 'warehouse', format: 'csv', optimization: 'projection' }] as const;

/** Vocabulario de excepción justificado: nombres propios y términos técnicos de la industria que se escriben en camelCase. */
const CAMEL_ALLOWED: ReadonlySet<string> = new Set([
  'pushdown', 'iceberg', 'DuckDB', 'PostgreSQL', 'JavaScript', 'TypeScript', 'MinIO', 'BigQuery', 'ClickHouse', 'SQLite', 'LinkedIn', 'GitHub',
  'MapReduce', 'OpenLineage', 'DataFrame', 'PySpark', 'DeltaLake',
]);
const CAMEL = /\b[a-z]+[A-Z][A-Za-z]*\b/g;
/** Términos del módulo (glosario) que sí se escriben con guiones. */
const TERMS: ReadonlySet<string> = new Set(['schema-on-write', 'schema-on-read']);
/** Identificadores internos con guion (valores de enumeración y componentes) que nunca deben verse en la narrativa. */
const INTERNAL_IDS = new RegExp(`(?<![\\w-])(?:${[...Object.keys(VALUE_LABEL), ...Object.keys(COMPONENT_LABEL)].filter((k) => k.includes('-') && !/^[A-Z]/.test(k) && !TERMS.has(k)).join('|')})(?![\\w-])`);

function problems(text: string): string[] {
  const out: string[] = [];
  if (text.includes('{"') || text.includes('[{') || text.includes('{}') || /\[\s*"/.test(text)) out.push('JSON crudo');
  if (/\b(true|false)\b/.test(text)) out.push('booleano crudo');
  if (/\b(undefined|NaN|null|\[object Object\])\b/.test(text)) out.push('valor indefinido');
  if (/\bI\d{1,2}\b/.test(text)) out.push('id de invariante (R3-08)');
  if (/\bOracle\b|renderSql|renderPlanJson/.test(text)) out.push('nombre interno u «Oracle» (R3-08)');
  if (/milli/.test(text)) out.push('milli sin traducir');
  const internal = INTERNAL_IDS.exec(text);
  if (internal) out.push(`identificador interno «${internal[0]}»`);
  for (const m of text.matchAll(CAMEL)) if (!CAMEL_ALLOWED.has(m[0])) out.push(`clave camelCase «${m[0]}»`);
  return out;
}

describe('R3-02 · la narrativa no muestra datos crudos', () => {
  for (const chapter of CHAPTERS) {
    const sels = chapter.experience === 'query' ? SELECTIONS : [SEL];
    for (const variant of chapter.variants) {
      it(`capítulo ${chapter.id} · ${variant.id}: todos los pasos se presentan en lenguaje del dominio`, () => {
        const bad: string[] = [];
        let steps = 0;
        for (const sel of sels) {
          const total = buildView(chapter.id, variant.id, variant.focus, sel, 0).total;
          const view = buildView(chapter.id, variant.id, variant.focus, sel, total);
          view.focus.run.steps.forEach((step, i) => {
            steps += 1;
            const p = presentStep(step);
            const fields: [string, string | null][] = [
              ['etiqueta', p.label], ['ubicación', p.location], ['componente', p.component], ['operación', p.operation], ['metadatos', p.metadataUsed],
              ['entrada', p.input], ['resultado', p.result], ['métrica', p.metrics], ['explicación', p.explanation], ['limitación', p.limitation],
            ];
            for (const [name, text] of fields) {
              if (text === null) continue;
              for (const pr of problems(text)) bad.push(`paso ${i + 1} (${step.kind}) ${name}: ${pr} → ${text.slice(0, 160)}`);
            }
          });
        }
        expect(steps).toBeGreaterThan(0);
        expect([...new Set(bad)].slice(0, 12), `${bad.length} hallazgos`).toEqual([]);
      });
    }
  }

  it('distingue «no aplica» de «no disponible» y nunca imprime null', () => {
    const view = buildView(1, 's0', 'lakehouse', SEL, 10_000);
    const text = view.focus.run.steps.map((s) => Object.values(presentStep(s)).filter((v) => typeof v === 'string').join(' ')).join(' ');
    expect(text).not.toMatch(/\bnull\b/);
  });
});

describe('R3-08 · textos de estudiante sin ids de invariantes ni nombres de funciones internas', () => {
  const INVARIANT = /\bI\d{1,2}\b/;
  const INTERNAL = /renderSql|renderPlanJson|\bOracle\b/;
  for (const chapter of CHAPTERS) {
    it(`capítulo ${chapter.id}: capítulo, variantes, conclusiones y preguntas no muestran «I21», «renderSql»…`, () => {
      const texts: [string, string][] = [
        ['objetivo', chapter.objective], ['guía', chapter.guide], ['introducción', chapter.intro], ['requisito', chapter.prerequisite],
        ...chapter.notes.map((n, i): [string, string] => [`nota ${i}`, n]), ...chapter.limitations.map((n, i): [string, string] => [`limitación ${i}`, n]),
        ...chapter.variants.map((v): [string, string] => [`variante ${v.id}`, v.note]),
        ...chapter.variants.map((v): [string, string] => [`conclusión ${v.id}`, chapter.conclusion(buildView(chapter.id, v.id, v.focus, SEL, 0).facts)]),
        ...questionsOf(chapter.id).flatMap((q): [string, string][] => [[`${q.id} enunciado`, q.prompt], [`${q.id} objetivo`, q.objective], [`${q.id} contexto`, q.context], [`${q.id} demo`, q.demo], [`${q.id} respuesta`, q.answer], [`${q.id} por qué`, q.why]]),
      ];
      const bad = texts.filter(([, t]) => INVARIANT.test(t) || INTERNAL.test(t)).map(([n, t]) => `${n}: ${(INVARIANT.exec(t) ?? INTERNAL.exec(t))?.[0]}`);
      expect(bad).toEqual([]);
    });
  }
});