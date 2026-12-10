import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ChapterClosing } from '../src/simulations/medallion/components/ChapterClosing';
import { Diagram } from '../src/simulations/medallion/components/Diagram';
import { MetricsPanel } from '../src/simulations/medallion/components/MetricsPanel';
import { NarrativeCard } from '../src/simulations/medallion/components/NarrativeCard';
import { RecordInspector } from '../src/simulations/medallion/components/RecordInspector';
import { CHAPTER_TERMS, History, SidePanel } from '../src/simulations/medallion/components/SidePanel';
import { AVAILABLE_CHAPTERS, CHAPTERS, CHAPTER_MODULES, CHAPTER_SCENARIOS, chapterById, chapterOptionLabel, isAvailableChapter, stageOf, stagesOf, variantOf, variantsOf, V1_BASE, V1_STRICT } from '../src/simulations/medallion/content/chapters';
import { fmtAvg, fmtCop, fmtInt } from '../src/simulations/medallion/content/format';
import { COMMON_ELEMENT_KEYS, concealedKeys, ELEMENT_KEYS, QUESTIONS, questionsOf } from '../src/simulations/medallion/content/questions';
import { activeLines, CODE_KINDS, coveredKeys, LISTINGS, opKey } from '../src/simulations/medallion/domain/code';
import * as D from '../src/simulations/medallion/domain';
import { runKey, runScenario, runVariant } from '../src/simulations/medallion/state/scenario';
import { CORE_SCENARIOS, scenarioIds, scenarioSpec } from '../src/simulations/medallion/state/scenarios';
import { resolveStages, Stage } from '../src/simulations/medallion/components/Stage';
import { STAGE_VIEWS, stageViewById, type StageViewDef } from '../src/simulations/medallion/components/views';
import { modes, playback, useMed } from '../src/simulations/medallion/state/store';
import { neutralNodesOf, nodesOf, variantTag, viewAt } from '../src/simulations/medallion/state/view';
import { medallion } from '../src/simulations/medallion';
import { termById } from '../src/shared/glossary/glossary';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const NONE = new Set<string>();
/** Ejecución de una variante del capítulo 1 por su identificador (`base` o `strict`). */
const runFor = (variantId: string) => runVariant(variantOf(chapterById(1), variantId));
/** Búsqueda de palabra completa (con letras Unicode): «aceptado» no coincide con «aceptados». */
const hasWord = (text: string, word: string) => {
  const literal = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}_-])${literal}(?![\\p{L}\\p{N}_-])`, 'u').test(text);
};

beforeEach(() => { useMed.getState().setChapter(1); });

/** Capítulos con las comprobaciones específicas del escenario v1 base (fijadas a propósito, no derivadas de AVAILABLE_CHAPTERS). */
const LEGACY = [1, 2, 3, 4, 5] as const;
const legacyChapters = LEGACY.map((id) => chapterById(id));

/** VC-01: bajo el candado todo conector se dibuja neutro y no hay rótulo de decisión de ningún gate ni marca de bloqueo. */
function expectNeutralDiagram(markup: string, where: string): void {
  const connectors = [...markup.matchAll(/<g class="med-conn" data-state="([a-z]+)"/g)].map((m) => m[1]);
  if (connectors.length > 0) expect(connectors, `${where}: conectores`).toEqual(connectors.map(() => 'idle'));
  expect(markup, `${where}: marca de bloqueo`).not.toContain('med-conn-block');
  expect(markup, `${where}: decisión de gate`).not.toContain('med-gate');
  expect(markup, `${where}: flecha no neutra`).not.toMatch(/marker-end="url[(]#med-arrow-(?!idle)/);
}

describe('Medallion: módulo y capítulos', () => {
  it('el módulo declara su identidad y se carga de forma diferida', async () => {
    expect(medallion.meta.id).toBe('medallion');
    expect(medallion.meta.term).toBe('Medallion Architecture');
    const { default: App } = await medallion.load();
    expect(typeof App).toBe('function');
  });

  it('hay 16 capítulos y los 16 están disponibles, cada uno con interfaz propia más allá del diagrama de capas o con él declarado', () => {
    expect(CHAPTERS).toHaveLength(16);
    expect(AVAILABLE_CHAPTERS).toHaveLength(16);
    expect(AVAILABLE_CHAPTERS.map((c) => c.id)).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    for (const c of CHAPTERS) {
      expect(c.status).toBe('available');
      expect(chapterOptionLabel(c)).not.toContain('en preparación');
      expect(isAvailableChapter(c.id)).toBe(true);
    }
  });

  it('un capítulo en preparación no se abre, deja un aviso y el selector lo rotula (comprobado con un capítulo temporalmente pendiente)', () => {
    const target = CHAPTERS.find((c) => c.id === 9)!;
    const original = target.status;
    try {
      (target as { status: string }).status = 'pending';
      expect(chapterOptionLabel(target)).toContain('en preparación');
      expect(isAvailableChapter(9)).toBe(false);
      const before = useMed.getState().chapterId;
      expect(useMed.getState().setChapter(9)).toBe(false);
      expect(useMed.getState().chapterId).toBe(before);
      expect(useMed.getState().notice).toContain('en preparación');
    } finally { (target as { status: string }).status = original; }
    expect(isAvailableChapter(9)).toBe(true);
    // Un identificador inexistente tampoco se abre.
    expect(useMed.getState().setChapter(99)).toBe(false);
  });

  it('cambiar de capítulo o de variante reinicia la reproducción con la longitud de la ejecución', () => {
    useMed.getState().setChapter(4);
    playback.seek(5);
    expect(playback.getSnapshot().position).toBe(5);
    expect(useMed.getState().setVariant('strict')).toBe(false); // el capítulo 4 no ofrece la variante estricta
    useMed.getState().setChapter(1);
    expect(useMed.getState().setVariant('strict')).toBe(true);
    expect(playback.getSnapshot().position).toBe(0);
    expect(playback.getSnapshot().max).toBe(runFor('strict').run.operations.length);
  });
});

describe('Medallion: la narrativa corresponde a la operación del dominio', () => {
  for (const variantId of ['base', 'strict']) {
    it(`cada posición de la variante ${variantId} narra exactamente su operación`, () => {
      const chapter = chapterById(1);
      const ops = runFor(variantId).run.operations;
      for (let p = 1; p <= ops.length; p++) {
        const v = viewAt(chapter, variantId, p);
        const op = ops[p - 1];
        expect(v.op?.opId).toBe(op.opId);
        const n = v.narrative!;
        expect(n.opId).toBe(op.opId);
        expect(n.position).toBe(p);
        expect(n.total).toBe(ops.length);
        expect(n.result).toBe(op.result);
        expect(n.evidence).toBe(op.evidence);
        if (op.ruleId && !op.ruleId.startsWith('C-')) expect(n.rule).toContain(op.ruleId);
        else expect(n.rule).toBeNull();
        for (const [k, d] of Object.entries(op.effect.counters)) if (d) expect(n.impact.join(' '), k).toMatch(new RegExp(`${d > 0 ? '\\+' : ''}${d}`));
      }
    });
  }

  it('la posición 0 no tiene narrativa y ir y volver produce la misma vista', () => {
    const chapter = chapterById(4);
    expect(viewAt(chapter, 'base', 0).narrative).toBeNull();
    const a = viewAt(chapter, 'base', 20);
    viewAt(chapter, 'base', 35); viewAt(chapter, 'base', 3);
    const b = viewAt(chapter, 'base', 20);
    expect(b.fichas).toEqual(a.fichas);
    expect(b.metrics).toEqual(a.metrics);
    expect(b.narrative).toEqual(a.narrative);
  });

  it('el final de la ejecución base reproduce las cifras del escenario (4 aceptados, 3 rechazados, 1 duplicado, Gold 280.000)', () => {
    const v = viewAt(chapterById(5), 'base', runFor('base').run.operations.length);
    const m = v.metrics;
    expect([m.accepted.value, m.rejected.value, m.duplicates.value]).toEqual([4, 3, 1]);
    expect(m.goldTotal.value).toBe(280000);
    expect(m.goldAverage.value).toBe(70000);
    expect(fmtCop(280000)).toBe('$280.000');
    expect(fmtInt(1234567)).toBe('1.234.567');
    expect(fmtAvg(70000)).toContain('70.000');
  });

  it('la variante estricta bloquea y sus métricas no disponibles dicen por qué (nunca 0)', () => {
    const ops = runFor('strict').run.operations;
    const v = viewAt(chapterById(1), 'strict', ops.length);
    expect(runFor('strict').run.outcome).toBe('blocked');
    for (const metric of [v.metrics.goldTotal, v.metrics.goldAverage]) {
      expect(metric.value).toBeNull();
      expect(metric.reason).toBeTruthy();
    }
    const out = html(createElement(MetricsPanel, { view: v, hidden: NONE }));
    expect(out).toContain('no disponible');
    expect(out).not.toContain('>$0<');
  });
});

describe('Medallion: código ilustrativo', () => {
  const scenarios = {
    v1: D.scenarioV1(), strict: D.scenarioStrict(), v2: D.scenarioV2(), v3: D.scenarioV3(), retry: D.scenarioV3Retry(),
    nonIdempotent: D.scenarioNonIdempotent(), publishFailure: D.scenarioPublishFailure(),
  };

  it('cuatro formatos con dialecto, archivo y aviso de que la aplicación solo simula', () => {
    expect(CODE_KINDS).toEqual(['sql', 'pandas', 'pyspark', 'yaml']);
    for (const k of CODE_KINDS) {
      const l = LISTINGS[k];
      expect(l.dialect.length).toBeGreaterThan(3);
      expect(l.disclaimer).toContain('solo simula');
      expect(l.lines.length).toBeGreaterThan(8);
    }
  });

  it('toda operación de todos los escenarios tiene línea asociada en los cuatro listados', () => {
    for (const [name, r] of Object.entries(scenarios)) {
      for (const op of r.run.operations) {
        for (const k of CODE_KINDS) {
          expect(activeLines(k, op).length, `${name}/${op.opId}/${opKey(op)} en ${k}`).toBeGreaterThan(0);
          for (const line of activeLines(k, op)) expect(LISTINGS[k].lines[line]).toBeDefined();
        }
      }
    }
    for (const k of CODE_KINDS) expect(coveredKeys(k).size).toBeGreaterThan(8);
  });
});

describe('Medallion: preguntas y candado de evaluación', () => {
  it('al menos dos preguntas por capítulo completo, con evidencia y respuesta obligatorias y claves válidas', () => {
    for (const c of AVAILABLE_CHAPTERS) expect(questionsOf(c.id).length, `capítulo ${c.id}`).toBeGreaterThanOrEqual(2);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    for (const q of QUESTIONS) {
      expect(q.prompt.length).toBeGreaterThan(10);
      expect(q.answer.length).toBeGreaterThan(10);
      expect(q.why.length).toBeGreaterThan(10);
      expect(q.objective.length).toBeGreaterThan(5);
      expect(q.evidence.length, q.id).toBeGreaterThan(0);
      expect(q.reveals.length, q.id).toBeGreaterThan(0);
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: clave ${k}`).toBeDefined();
      for (const k of q.reveals) expect(q.evidence, `${q.id} declara ${k} como evidencia y conclusión`).not.toContain(k);
    }
  });

  it('el candado oculta las conclusiones de cada capítulo, salvo las que otra pregunta necesita como evidencia', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      expect(concealedKeys(c.id, false).size).toBe(0);
      const hidden = concealedKeys(c.id, true);
      expect(hidden.size, `capítulo ${c.id}`).toBeGreaterThan(0);
      const evidence = new Set(questionsOf(c.id).flatMap((q) => q.evidence));
      for (const k of hidden) expect(evidence.has(k), `${c.id}: ${k}`).toBe(false);
    }
  });

  // Un caso por capítulo y variante (todas las posiciones y todas las vistas de cada uno): el coste de renderizar el panel
  // lateral (listado de código de 27 a 61 líneas) se paga en cada posición, y un `it` por capítulo se acercaba al límite de 5 s.
  const LOCK_CASES = AVAILABLE_CHAPTERS.flatMap((c) => variantsOf(c).map((v) => [c.id, v.id] as const));
  function checkLock(chapterId: number, variantId: string): void {
      const c = chapterById(chapterId);
      const variant = variantOf(c, variantId);
      expect(variant.id).toBe(variantId);
      const hidden = concealedKeys(c.id, true);
      useMed.getState().setChapter(c.id);
      const total = runVariant(variant).run.operations.length;
      const leaks = ['R-IMPORTE-NO-NEGATIVO', 'R-REFERENCIAL-CLIENTE', 'R-FECHA-ESTRICTA', 'R-IMPORTE-FORMATO', 'R-DEDUP-TXN'];
      // El listado de código es texto estático (idéntico en todas las posiciones, con las reglas documentadas en
      // comentarios y literales como 'persisted'): no es una conclusión de la operación, así que se excluye;
      // lo que sí se comprueba es que la línea activa no se marque. Los data-testid son identificadores
      // de prueba fijos (p. ej. m-persisted) y tampoco dependen del resultado de la operación.
      const staticListing = /<div class="code-body".*?<\/section>/g;
      const testIds = / data-testid="[^"]*"/g;
      // renderToStaticMarkup usa el estado inicial del store: las pestañas Registro e Historial se renderizan directamente.
      const rejected = 'R03';
      for (let p = 1; p <= total; p++) {
        const v = viewAt(chapterById(c.id), variant.id, p);
        const code = html(createElement(SidePanel, { view: v, locked: true, hidden, instant: true }));
        const parts = [
          html(createElement(Diagram, { view: v, hidden, layer: chapterById(c.id).node ?? null, record: null, onLayer: () => {}, onRecord: () => {}, reducedMotion: true })),
          html(createElement(NarrativeCard, { view: v, chapter: v.chapter, hidden, locked: true })),
          html(createElement(MetricsPanel, { view: v, hidden })),
          code.replace(staticListing, ''),
          html(createElement(RecordInspector, { view: v, recordId: rejected, hidden, onClose: () => {} })),
          html(createElement(History, { view: v, hidden })),
          // Las vistas propias del capítulo (todo capítulo nuevo queda cubierto al declararlas en `stages`).
          ...stagesOf(c).filter((id) => id !== 'diagram').map((id) => html(createElement(stageViewById(id)!.Component, { view: v, hidden, locked: true, reducedMotion: true }))),
        ].join(' | ').replace(testIds, '');
        // El resultado es una palabra corta («pass», «persisted») que coincide con clases, estados neutrales del
        // conector y marcadores SVG, y data-status es el estado observable de la ficha; se busca como palabra completa en el texto visible y en los atributos
        // informativos (title, aria-label), y las clases y data-* se verifican por separado más abajo.
        const neutral = parts.replace(/ (class|data-state|data-status|id|marker-end)="[^"]*"/g, '').replace(/[a-z]+-(?:persisted|passed)/g, '');
        // «Impacto en métricas» describe el efecto sobre los contadores y no está oculto por el contrato (su texto puede
        // coincidir por azar con la palabra del resultado, p. ej. «transacciones calculado»).
        const withoutImpact = neutral.replace(/<div data-k="impact">.*?<\/div>/g, '');
        if (hidden.has('diagram:reasons')) {
          for (const f of v.fichas) if (f.status === 'rejected' || f.status === 'duplicate' || f.status === 'held') expect(parts, `${c.id}@${p}: data-kind de ${f.recordId}`).not.toContain(`data-kind="${f.status}"`);
        }
        if (hidden.has('history:results')) expect(html(createElement(History, { view: v, hidden })), `${c.id}@${p}: clase del historial`).not.toContain('failed');
        if (hidden.has('code:active')) expect(code, `${c.id}@${p}: línea activa`).not.toContain('code-line active');
        if (hidden.has('narrative:rule') && hidden.has('diagram:reasons')) {
          for (const r of leaks) expect(parts, `${c.id}@${p}: ${r}`).not.toContain(r);
        }
        if (hidden.has('diagram:reasons')) {
          for (const f of v.fichas) if (f.reason) expect(parts, `${c.id}@${p}: motivo de ${f.recordId}`).not.toContain(esc(f.reason));
        }
        if (hidden.has('narrative:result') && v.op) expect(hasWord(withoutImpact, esc(v.op.result)), `${c.id}@${p}: resultado «${v.op.result}»`).toBe(false);
        if (hidden.has('narrative:evidence') && v.op) expect(hasWord(neutral, esc(v.op.evidence)), `${c.id}@${p}: evidencia`).toBe(false);
        if (hidden.has('diagram:gates')) expectNeutralDiagram(parts, `${c.id}/${variant.id}@${p}`);
      }
  }

  // Calentamiento fuera del tiempo de los casos: el primero pagaba la compilación y el JIT de React, del panel lateral y de las
  // vistas (0,8 s con la máquina libre; más de 3,5 s con toda la suite en paralelo).
  beforeAll(() => { checkLock(1, 'strict'); }, 120_000);

  it.each(LOCK_CASES)('capítulo %i, variante %s: bajo el candado no se filtran reglas, motivos ni respuestas en la interfaz (todas las posiciones y vistas)', checkLock);

  it('el inspector oculta el valor transformado y las reglas cuando el candado lo exige', () => {
    const v = viewAt(chapterById(3), 'base', runFor('base').run.operations.length);
    const open = html(createElement(RecordInspector, { view: v, recordId: 'R03', hidden: NONE, onClose: () => {} }));
    const shut = html(createElement(RecordInspector, { view: v, recordId: 'R03', hidden: new Set(['record:rules', 'record:transformed']), onClose: () => {} }));
    expect(open).toContain('data-testid="inspector"');
    expect(shut).toContain('ocult');
    expect(shut.length).toBeLessThan(open.length);
  });

  it('los cuatro modos existen y la evaluación bloquea las respuestas hasta ser desbloqueada', () => {
    expect(modes.modes.map((m) => m.id)).toEqual(expect.arrayContaining(['presentation', 'exploration', 'lab', 'evaluation']));
  });
});

describe('Medallion: glosario y terminología', () => {
  it('registra los términos de la especificación para el módulo, con la forma «español (inglés)»', () => {
    for (const id of ['medallion', 'bronze-layer', 'silver-layer', 'gold-layer', 'lakehouse', 'data-product', 'ingestion-event', 'idempotence', 'receipt-log', 'checkpoint',
      'raw-zone', 'append-only', 'quality-gate', 'promotion', 'quarantine', 'data-contract', 'publication-manifest', 'atomic-publication', 'data-lineage']) {
      const t = termById(id);
      expect(t, id).toBeDefined();
      expect(t!.modules).toContain('medallion');
    }
  });
});

describe('Medallion: términos de glosario de los capítulos 6 a 16', () => {
  it('cada capítulo lista términos que existen en el glosario, sin repetirse, y todos son del módulo', () => {
    for (const c of CHAPTERS) {
      const ids = CHAPTER_TERMS[c.id] ?? [];
      expect(ids.length, `capítulo ${c.id}`).toBeGreaterThan(0);
      expect(new Set(ids).size, `capítulo ${c.id}: términos repetidos`).toBe(ids.length);
      for (const id of ids) {
        const t = termById(id);
        expect(t, `capítulo ${c.id}: ${id}`).toBeDefined();
        expect(t!.modules, `${id}`).toContain('medallion');
      }
    }
  });

  it('el glosario cubre los conceptos que introducen los capítulos 6 a 16', () => {
    const required = ['sla', 'severity', 'acceptance-condition', 'business-rule', 'quality-expectation', 'counterfactual', 'quarantine-ledger', 'excess-duplicate', 'authorized-exception', 'revalidation',
      'versioned-correction', 'product-states', 'prior-hypothesis', 'requested-accepted-effective', 'independent-reference', 'delivery-vs-business-duplicate', 'incomplete-publication', 'seed', 'time-travel',
      'backfill', 'reprocessing', 'snapshot', 'rollback', 'restore', 'retention', 'schema-evolution', 'compatibility-modes', 'strict-schema-consumer', 'column-alias', 'column-lineage', 'record-lineage',
      'impact-analysis', 'link-status', 'data-classification', 'data-minimization', 'data-masking', 'pseudonymization', 'controlled-deletion', 'data-owner', 'data-steward', 'data-custodian', 'observability', 'incident-vs-warning'];
    for (const id of required) {
      const t = termById(id);
      expect(t, id).toBeDefined();
      expect(t!.modules, id).toContain('medallion');
      expect(t!.definition.length, id).toBeGreaterThan(60);
    }
    // Todo término de un capítulo 6 a 16 que no sea de los cinco primeros está en esos listados.
    const used = new Set(Object.values(CHAPTER_TERMS).flat());
    for (const id of required) expect(used.has(id), `${id} no aparece en ningún capítulo`).toBe(true);
  });
});

describe('Medallion: orden de capítulos y módulos de contenido', () => {
  const ORDER = ['Fundamentos', 'Fuentes e ingestión', 'Bronze', 'Silver', 'Gold', 'Contratos de datos', 'Quality Gates', 'Cuarentena y remediación', 'Ingestión incremental e idempotencia',
    'Evolución de esquemas', 'Versionado y Time Travel', 'Reprocesamiento y Backfill', 'Linaje entre capas', 'Gobernanza y seguridad', 'Observabilidad y resiliencia', 'Laboratorio experimental'];

  it('los 16 capítulos siguen el orden del encargo y cada módulo coincide con su posición', () => {
    expect(CHAPTERS.map((c) => c.title)).toEqual(ORDER);
    expect(CHAPTERS.map((c) => c.id)).toEqual(ORDER.map((_, i) => i + 1));
    expect(CHAPTER_MODULES).toHaveLength(16);
    for (const m of CHAPTER_MODULES) {
      expect(m.chapter.objective.length, `capítulo ${m.chapter.id}`).toBeGreaterThan(40);
      for (const q of m.questions) expect(q.chapter, q.id).toBe(m.chapter.id);
    }
  });

  it('las claves de elementos de los módulos no repiten las comunes ni entre sí', () => {
    const own = CHAPTER_MODULES.flatMap((m) => Object.keys(m.elementKeys ?? {}));
    expect(new Set(own).size, 'claves de capítulo repetidas').toBe(own.length);
    for (const k of own) expect(Object.hasOwn(COMMON_ELEMENT_KEYS, k), `${k} ya es una clave común`).toBe(false);
    expect(Object.keys(ELEMENT_KEYS)).toHaveLength(Object.keys(COMMON_ELEMENT_KEYS).length + own.length);
  });

  it('cada capítulo disponible tiene variantes únicas, vistas registradas y preguntas válidas', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      const ids = variantsOf(c).map((v) => v.id);
      expect(new Set(ids).size, `variantes del capítulo ${c.id}`).toBe(ids.length);
      expect(ids.length).toBeGreaterThan(0);
    }
    for (const c of CHAPTERS) for (const id of [...(c.stages ?? []), ...(c.stage ? [c.stage] : [])]) expect(stageViewById(id), `capítulo ${c.id}: vista ${id}`).toBeDefined();
    for (const c of CHAPTERS) if (c.stage && c.stages) expect(c.stages, `capítulo ${c.id}: stage debe estar en stages`).toContain(c.stage);
  });
});

describe('Medallion: registro de escenarios y variantes declarativas', () => {
  it('toda variante de todo capítulo nombra un escenario registrado y solo opciones que ese escenario acepta', () => {
    for (const c of CHAPTERS) for (const v of variantsOf(c)) {
      const spec = scenarioSpec(v.scenarioId);
      expect(spec, `capítulo ${c.id}/${v.id}: escenario ${v.scenarioId}`).toBeDefined();
      for (const k of Object.keys(v.options ?? {})) expect(spec!.accepts, `capítulo ${c.id}/${v.id}: opción ${k}`).toContain(k);
    }
  });

  it('los escenarios propios de capítulos llevan el número de su capítulo y no repiten los del dominio', () => {
    for (const m of CHAPTER_MODULES) for (const id of Object.keys(m.scenarios ?? {})) expect(id.startsWith(`ch${String(m.chapter.id).padStart(2, '0')}-`) || id.startsWith(`ch${m.chapter.id}-`), id).toBe(true);
    for (const id of Object.keys(CHAPTER_SCENARIOS)) expect(Object.hasOwn(CORE_SCENARIOS, id), id).toBe(false);
  });

  it('el registro reproduce las cifras de la especificación para cada escenario del dominio', () => {
    const total = (id: string, options?: Parameters<typeof runScenario>[1]) => runScenario(id, options).metrics.goldTotal.value;
    expect(total('v1', { policy: 'reject-affected' })).toBe(280000);
    expect(total('v2')).toBe(400000);
    expect(total('v3')).toBe(420000);
    expect(total('v3-retry')).toBe(420000);
    expect(total('non-idempotent')).toBe(440000);
    expect(total('only-ingest-unprotected')).toBe(420000);
    expect(total('only-append-unprotected')).toBe(420000);
    expect(total('exception')).toBe(320000);
    expect(runScenario('strict').run.outcome).toBe('blocked');
    expect(total('strict')).toBeNull();
    expect(runScenario('publish-failure').run.outcome).toBe('failed');
    expect(runScenario('publish-recovery').run.outcome).not.toBe('failed');
    expect(() => runScenario('inexistente')).toThrow();
  });

  it('las variantes de los capítulos 1 a 5 ejecutan lo mismo que antes (v1 por registro y v1 estricta)', () => {
    expect(runVariant(V1_BASE).run).toEqual(D.scenarioV1({ policy: 'reject-affected' }).run);
    expect(runVariant(V1_STRICT).run).toEqual(D.scenarioV1({ policy: 'block-all' }).run);
    for (const c of legacyChapters) expect(variantsOf(c)[0].id).toBe('base');
    expect(variantsOf(chapterById(1)).map((v) => v.id)).toEqual(['base', 'strict']);
    expect(variantsOf(chapterById(5)).map((v) => v.id)).toEqual(['base', 'strict']);
    for (const id of [2, 3, 4]) expect(variantsOf(chapterById(id)).map((v) => v.id)).toEqual(['base']);
  });

  it('la caché se indexa por escenario y opciones: mismas opciones comparten ejecución y las opciones ignoradas no la parten', () => {
    expect(runScenario('v1', { policy: 'reject-affected' })).toBe(runScenario('v1', { policy: 'reject-affected' }));
    expect(runScenario('v1', { policy: 'block-all' })).not.toBe(runScenario('v1', { policy: 'reject-affected' }));
    expect(runKey('v1', { policy: 'reject-affected' })).not.toBe(runKey('v1', { policy: 'block-all' }));
    expect(runKey('v3', { policy: 'reject-affected', idempotentIngest: true })).not.toBe(runKey('v3', { policy: 'reject-affected' }));
    // `strict` no acepta opciones: una política declarada no crea otra entrada.
    expect(runScenario('strict', { policy: 'allow-warnings' })).toBe(runScenario('strict'));
    expect(runKey('strict', { policy: 'allow-warnings' })).toBe(runKey('strict'));
    // La misma política por dos caminos (v1 con block-all y el escenario estricto) da el mismo resultado, aunque sean entradas distintas.
    expect(runScenario('v1', { policy: 'block-all' }).run).toEqual(runScenario('strict').run);
    expect(scenarioIds()).toEqual(expect.arrayContaining(Object.keys(CORE_SCENARIOS)));
  });

  it('el estado de interfaz arranca en la primera variante de cada capítulo y cambia con el escenario de la variante', () => {
    useMed.getState().setChapter(5);
    expect(useMed.getState().variantId).toBe('base');
    expect(useMed.getState().setVariant('strict')).toBe(true);
    expect(playback.getSnapshot().max).toBe(runScenario('strict').run.operations.length);
    expect(useMed.getState().setVariant('inexistente')).toBe(false);
    useMed.getState().setChapter(2);
    expect(useMed.getState().variantId).toBe('base');
  });

  it('el motor y la vista tratan toda ejecución registrada sin lanzar, en cada posición', () => {
    const base = chapterById(1);
    for (const id of scenarioIds()) {
      const variant = { id: 'prueba', label: id, note: '', scenarioId: id as never };
      const chapter = { ...base, variants: [variant] };
      const total = runVariant(variant).run.operations.length;
      for (let p = 0; p <= total; p++) {
        const v = viewAt(chapter, 'prueba', p);
        expect(v.position, `${id}@${p}`).toBe(p);
        expect(v.connectors).toHaveLength(5);
      }
    }
  });
});

describe('Medallion: enrutado de vistas por capítulo (`stage` y `stages`)', () => {
  const view = () => viewAt(chapterById(1), 'base', 12);
  const props = (v = view()) => ({ view: v, hidden: NONE, locked: false, reducedMotion: true });

  it('los capítulos 1 a 5 muestran solo el diagrama y sin pestañas', () => {
    for (const c of legacyChapters) {
      useMed.getState().setChapter(c.id);
      expect(stagesOf(c)).toEqual(['diagram']);
      const out = html(createElement(Stage, props(viewAt(c, 'base', 12))));
      expect(out).toContain('data-testid="diagram"');
      expect(out).not.toContain('role="tablist"');
    }
  });

  it('todo capítulo disponible abre una vista registrada: la vista propia que declara, o el diagrama de capas si no declara ninguna', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      useMed.getState().setChapter(c.id);
      const stages = stagesOf(c);
      for (const id of stages) expect(stageViewById(id), `capítulo ${c.id}: vista ${id}`).toBeDefined();
      expect(stages, `capítulo ${c.id}`).toContain(useMed.getState().stage);
      const total = runVariant(variantsOf(c)[0]).run.operations.length;
      const out = html(createElement(Stage, props(viewAt(c, variantsOf(c)[0].id, Math.min(12, total)))));
      expect(out.length, `capítulo ${c.id}: la vista inicial se renderiza`).toBeGreaterThan(200);
      if (stages.length > 1) {
        expect(out, `capítulo ${c.id}: pestañas`).toContain('role="tablist"');
        for (const id of stages) expect(out, `capítulo ${c.id}: pestaña ${id}`).toContain(`data-testid="view-${id}"`);
        // renderToStaticMarkup usa el estado inicial del store (vista «diagram» si el capítulo la ofrece; si no, la primera).
        const open = /data-view="([^"]+)"/.exec(out)?.[1];
        expect(stages, `capítulo ${c.id}: vista abierta`).toContain(open);
        expect(open).toBe(stages.includes('diagram') ? 'diagram' : stageOf(c));
      } else if (stages[0] === 'diagram') expect(out).toContain('data-testid="diagram"');
      // Cada vista del capítulo se renderiza por separado, sin candado y en el último instante de cada variante.
      for (const variant of variantsOf(c)) {
        const v = viewAt(c, variant.id, runVariant(variant).run.operations.length);
        for (const id of stages) expect(html(createElement(stageViewById(id)!.Component, { ...props(v) })).length, `capítulo ${c.id}/${variant.id}: vista ${id}`).toBeGreaterThan(50);
      }
    }
  });

  const withExtraView = (run: () => void) => {
    const extra: StageViewDef = { id: 'prueba', label: 'Prueba', hint: 'Vista de prueba', Component: () => createElement('p', { 'data-testid': 'vista-prueba' }, 'vista de prueba') };
    (STAGE_VIEWS as StageViewDef[]).push(extra);
    try { run(); } finally { (STAGE_VIEWS as StageViewDef[]).pop(); }
  };

  it('con varias vistas aparecen las pestañas y se muestra la vista del estado', () => {
    withExtraView(() => {
      const chapter = { ...chapterById(1), stage: 'prueba', stages: ['prueba', 'diagram'] };
      // renderToStaticMarkup usa el estado inicial del store (vista «diagram»).
      const out = html(createElement(Stage, props({ ...view(), chapter })));
      expect(out).toContain('role="tablist"');
      expect(out).toContain('data-testid="view-prueba"');
      expect(out).toContain('data-testid="view-diagram"');
      expect(out).toContain('data-testid="diagram"');
      expect(out).not.toContain('data-testid="vista-prueba"');
    });
  });

  it('una vista elegida que el capítulo no ofrece cae a la primera, y una vista sin registrar no se ofrece', () => {
    withExtraView(() => {
      const chapter = { ...chapterById(1), stage: 'prueba', stages: ['prueba', 'sin-registrar'] };
      expect(resolveStages(chapter, 'diagram')).toEqual({ stages: ['prueba'], current: 'prueba' });
      expect(resolveStages(chapter, 'sin-registrar')).toEqual({ stages: ['prueba'], current: 'prueba' });
      const out = html(createElement(Stage, props({ ...view(), chapter })));
      expect(out).toContain('data-testid="vista-prueba"');
      expect(out).not.toContain('role="tablist"');
      expect(resolveStages({ ...chapter, stages: ['prueba', 'diagram'] }, 'diagram').current).toBe('diagram');
      expect(resolveStages({ ...chapter, stages: undefined, stage: undefined }, 'x')).toEqual({ stages: ['diagram'], current: 'diagram' });
    });
  });

  it('al abrir un capítulo el estado toma su vista inicial', () => {
    useMed.getState().set({ stage: 'otra' });
    useMed.getState().setChapter(3);
    expect(useMed.getState().stage).toBe('diagram');
  });
});

describe('Medallion: VC-01, el candado no distingue aprobado de bloqueado o fallido en conectores ni nodos', () => {
  const diagram = (c: ReturnType<typeof chapterById>, variantId: string, p: number, hidden: ReadonlySet<string>) =>
    html(createElement(Diagram, { view: viewAt(c, variantId, p), hidden, layer: null, record: null, onLayer: () => {}, onRecord: () => {}, reducedMotion: true }));
  const states = (markup: string) => [...markup.matchAll(/<g class="med-conn" data-state="([a-z]+)"/g)].map((m) => m[1]);
  const GATES = new Set(['diagram:gates']);
  const failing = (id: string) => ({ ...chapterById(1), variants: [{ id: 'x', label: id, note: '', scenarioId: id as never }] });

  it('sin candado la política estricta sí dibuja un conector bloqueado (la prueba no es vacía)', () => {
    const end = runFor('strict').run.operations.length;
    expect(states(diagram(chapterById(1), 'strict', end, NONE))).toContain('blocked');
    expect(states(diagram(chapterById(1), 'base', runFor('base').run.operations.length, NONE))).toContain('passed');
  });

  it('con el candado, en la ejecución estricta todos los conectores son neutros en cada posición y se dibujan igual que en la base', () => {
    const strict = runFor('strict').run.operations.length;
    for (let p = 0; p <= strict; p++) expect(states(diagram(chapterById(1), 'strict', p, GATES)), `estricta@${p}`).toEqual(['idle', 'idle', 'idle', 'idle', 'idle']);
    const base = runFor('base').run.operations.length;
    for (let p = 0; p <= base; p++) expect(states(diagram(chapterById(1), 'base', p, GATES)), `base@${p}`).toEqual(['idle', 'idle', 'idle', 'idle', 'idle']);
  });

  it('con el candado, un fallo de publicación tampoco se distingue (conectores y nodo activo)', () => {
    const c = failing('publish-failure');
    const total = runScenario('publish-failure').run.operations.length;
    for (let p = 0; p <= total; p++) {
      const markup = diagram(c, 'x', p, GATES);
      expect(states(markup), `fallo@${p}`).toEqual(['idle', 'idle', 'idle', 'idle', 'idle']);
      expect(markup).not.toContain('med-conn-block');
    }
    expect(states(diagram(c, 'x', total, NONE))).toContain('blocked');
  });

  it('el nodo activo no depende del resultado de la operación: ninguna operación de ningún escenario cambia sus nodos con su estado', () => {
    for (const id of scenarioIds()) for (const op of runScenario(id).run.operations) {
      const reference = neutralNodesOf({ ...op, state: 'applied' });
      for (const state of ['applied', 'blocked', 'failed', 'skipped'] as const) expect(neutralNodesOf({ ...op, state }), `${id}/${op.opId}/${state}`).toEqual(reference);
    }
  });

  it('el diagrama dibuja el mismo nodo activo para una recepción fallida que para una persistida cuando el candado lo exige', () => {
    const v = viewAt(chapterById(1), 'base', 1);
    const failed = { ...v.op!, state: 'failed' as const };
    const synthetic = { ...v, op: failed, activeNodes: new Set(nodesOf(failed)) };
    const render = (view: typeof v, hidden: ReadonlySet<string>) => html(createElement(Diagram, { view, hidden, layer: null, record: null, onLayer: () => {}, onRecord: () => {}, reducedMotion: true }));
    const bronzeActive = (markup: string) => /data-node="bronze" data-active="([a-z]+)"/.exec(markup)?.[1];
    expect(bronzeActive(render(synthetic, NONE)), 'sin candado la recepción fallida no llega a Bronze').toBe('false');
    expect(bronzeActive(render(synthetic, GATES)), 'con candado se dibuja igual que la persistida').toBe(bronzeActive(render(v, GATES)));
    expect(bronzeActive(render(v, GATES))).toBe('true');
  });

  it('el nodo de Consumo y la recepción no declaran el resultado cuando es conclusión', () => {
    const strictEnd = runFor('strict').run.operations.length;
    const baseEnd = runFor('base').run.operations.length;
    const lines = (variant: string, end: number) => diagram(chapterById(1), variant, end, new Set(['diagram:gates', 'narrative:result']));
    const consumption = (markup: string) => /data-node="consumption".*?<\/g><\/g>/s.exec(markup)?.[0]?.replace(/ (class|data-[a-z]+|style|aria-[a-z]+|role|tabindex|x|y|width|height|rx)="[^"]*"/g, '').replace(/[▶▷▼]/g, '');
    expect(consumption(lines('strict', strictEnd))).toBeDefined();
    expect(consumption(lines('strict', strictEnd))).toEqual(consumption(lines('base', baseEnd)));
    expect(lines('base', baseEnd)).not.toContain('persistido');
  });
});

describe('Medallion: VC-02, inc-flow no adelanta el resultado final', () => {
  const FINAL = /Vigente al terminar<\/dt><dd>ventas_por_ciudad@\d+/;
  const render = (variantId: string, position: number, locked: boolean) => {
    const c = chapterById(9);
    const v = viewAt(c, variantId, position);
    return html(createElement(stageViewById('inc-flow')!.Component, { view: v, hidden: locked ? concealedKeys(9, true) : NONE, locked, reducedMotion: true }));
  };

  for (const variant of variantsOf(chapterById(9))) {
    it(`variante ${variant.id}: «Vigente al terminar» solo aparece en la última posición y nunca bajo el candado`, () => {
      const total = runVariant(variant).run.operations.length;
      for (let p = 0; p <= total; p++) {
        expect(render(variant.id, p, true), `${variant.id}@${p} con candado`).not.toMatch(FINAL);
        if (p < total) expect(render(variant.id, p, false), `${variant.id}@${p} sin candado`).not.toMatch(FINAL);
      }
      expect(render(variant.id, total, false), `${variant.id}@${total} sin candado`).toMatch(/Vigente al terminar/);
    });
  }

  it('al terminar la reproducción sin candado muestra la versión vigente final (@3 con 420.000 en la variante base)', () => {
    const total = runVariant(variantOf(chapterById(9), 'base')).run.operations.length;
    const out = render('base', total, false);
    expect(out).toMatch(FINAL);
    expect(out).toContain('ventas_por_ciudad@3');
    expect(out).toContain(fmtCop(420000));
    expect(render('base', 0, false)).toContain('se muestra al llegar al final');
  });
});

describe('Lote U (R3-04, R3-11, R4-04): pruebas de la interfaz', () => {
  const total = (id: number) => runVariant(variantsOf(chapterById(id))[0]).run.operations.length;
  const closing = (id: number, p: number, locked: boolean) => html(createElement(ChapterClosing, { view: viewAt(chapterById(id), null, p), hidden: concealedKeys(id, locked), locked }));

  it('R3-11: el prerrequisito aparece solo al inicio; conclusión y limitaciones, solo al final', () => {
    for (const c of AVAILABLE_CHAPTERS.filter((x) => x.stage !== 'lab')) {
      const t = total(c.id);
      const start = closing(c.id, 0, false);
      const mid = closing(c.id, Math.min(3, t - 1), false);
      const end = closing(c.id, t, false);
      expect(start, `cap. ${c.id} inicio`).not.toContain('chapter-conclusion');
      expect(mid, `cap. ${c.id} medio`).not.toContain('chapter-conclusion');
      expect(mid, `cap. ${c.id} medio`).not.toContain('chapter-limitations');
      expect(end, `cap. ${c.id} final`).toContain('chapter-conclusion');
      expect(end, `cap. ${c.id} final`).toContain('chapter-limitations');
      expect(end, `cap. ${c.id} final`).not.toContain('chapter-prerequisite');
      if (c.prerequisite) expect(start, `cap. ${c.id}`).toContain(esc(c.prerequisite));
    }
  });

  it('R3-11: bajo el candado la conclusión y las limitaciones se ocultan', () => {
    for (const c of AVAILABLE_CHAPTERS.filter((x) => x.stage !== 'lab')) {
      const end = closing(c.id, total(c.id), true);
      expect(end, `cap. ${c.id}`).not.toContain('chapter-conclusion');
      expect(end, `cap. ${c.id}`).not.toContain(esc(c.conclusion));
      expect(end, `cap. ${c.id}`).not.toContain('chapter-limitations');
    }
  });

  it('R4-04: el rótulo neutro de una variante coincide con el de la cabecera (Variante A, B…) y no contiene su nombre', () => {
    for (const c of AVAILABLE_CHAPTERS) {
      variantsOf(c).forEach((v, i) => {
        expect(variantTag(c, v.id)).toBe(`Variante ${String.fromCharCode(65 + i)}`);
        expect(variantTag(c, v.id)).not.toContain(v.label);
      });
    }
  });

  it('R3-04: las métricas esenciales de la Presentación omiten los detalles y conservan aceptados, rechazados, duplicados, total y gates', () => {
    const v = viewAt(chapterById(4), null, total(4));
    const full = html(createElement(MetricsPanel, { view: v, hidden: NONE }));
    const essential = html(createElement(MetricsPanel, { view: v, hidden: NONE, essential: true }));
    for (const id of ['received', 'persisted', 'gold-rows', 'gold-transactions', 'gold-average']) {
      expect(full, id).toContain(`data-testid="m-${id}"`);
      expect(essential, id).not.toContain(`data-testid="m-${id}"`);
    }
    for (const id of ['accepted', 'rejected', 'duplicates', 'gold-total', 'coverage']) expect(essential, id).toContain(`data-testid="m-${id}"`);
    expect(essential).toContain('data-testid="m-gates"');
  });
});
