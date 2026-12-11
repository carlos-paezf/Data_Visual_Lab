import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CATALOG, availableModule } from '../src/platform/catalog';
import { metaOf } from '../src/platform/contracts';
import { parseRoute, simulationHref } from '../src/platform/router';
import { firstMention, GLOSSARY, glossaryMarkdown, searchGlossary, termById } from '../src/shared/glossary/glossary';
import { lastIndexAtTime, ReplayHistory } from '../src/shared/simulation/history';
import { CHAPTERS } from '../src/simulations/batch-vs-streaming/chapters';
import { History, indexAtTime } from '../src/simulations/batch-vs-streaming/engine/history/history';
import { runSimulation } from '../src/simulations/batch-vs-streaming/engine/simulate';
import type { Op, SimState, Trace } from '../src/simulations/batch-vs-streaming/engine/types';
import { narrate } from '../src/simulations/batch-vs-streaming/narrative';
import { eventTimeConfig, introConfig, pressureConfig } from '../src/simulations/batch-vs-streaming/scenarios';

describe('plataforma: catálogo y rutas', () => {
  it('hay nueve módulos disponibles y dos planificados, con identificadores únicos', () => {
    expect(CATALOG.filter((e) => e.status === 'available').map((e) => metaOf(e).id)).toEqual(['batch-vs-streaming', 'etl-vs-elt', 'data-quality', 'integration-vs-federation', 'medallion', 'change-data-capture', 'warehouse-lake-lakehouse', 'data-lineage', 'data-governance']);
    expect(CATALOG.filter((e) => e.status === 'planned')).toHaveLength(2);
    const ids = CATALOG.map((e) => metaOf(e).id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('una entrada planificada no tiene componente ni puede abrirse', () => {
    for (const e of CATALOG.filter((x) => x.status === 'planned')) {
      expect('module' in e).toBe(false);
      expect(availableModule(metaOf(e).id)).toBeUndefined();
    }
    expect(availableModule('batch-vs-streaming')?.meta.term).toBe('Batch vs. Stream Processing');
    expect(availableModule('etl-vs-elt')?.meta.term).toBe('ETL vs. ELT');
    expect(availableModule('data-quality')?.meta.term).toBe('Data Quality & Integrity');
  });

  it('toda ficha declara título en español, término en inglés, resumen y conceptos', () => {
    for (const e of CATALOG) {
      const m = metaOf(e);
      expect(m.id).toMatch(/^[a-z0-9-]+$/);
      expect(m.title.length).toBeGreaterThan(5);
      expect(m.term.length).toBeGreaterThan(2);
      expect(m.summary.length).toBeGreaterThan(30);
      expect(m.topics.length).toBeGreaterThan(1);
    }
  });

  it('las rutas se interpretan sin ambigüedad', () => {
    expect(parseRoute('')).toEqual({ name: 'library' });
    expect(parseRoute('#/')).toEqual({ name: 'library' });
    expect(parseRoute(simulationHref('batch-vs-streaming'))).toEqual({ name: 'simulation', id: 'batch-vs-streaming', params: {}, rejected: [] });
    // Rutas mal formadas: ya no se confunden con la biblioteca; se informan como dirección inválida.
    expect(parseRoute('#/sim/../../etc')).toEqual({ name: 'invalid', hash: '#/sim/../../etc' });
    expect(parseRoute('#/sim/<script>')).toEqual({ name: 'invalid', hash: '#/sim/<script>' });
  });
});

describe('infraestructura compartida: historial genérico', () => {
  it('reproduce y retrocede cualquier traza, sin conocer el dominio', () => {
    const ops = Array.from({ length: 5000 }, (_, i) => ({ t: i * 10, add: i % 7 }));
    const h = new ReplayHistory<{ sum: number; n: number }, (typeof ops)[number]>(ops, () => ({ sum: 0, n: 0 }), (s, op) => { s.sum += op.add; s.n++; });
    const at = (i: number) => ops.slice(0, i + 1).reduce((a, o) => a + o.add, 0);
    expect(h.seek(4999)).toEqual({ sum: at(4999), n: 5000 });
    for (const i of [3000, 17, 4200, -1, 2999, 0]) expect(h.seek(i)).toEqual({ sum: i < 0 ? 0 : at(i), n: i + 1 });
    expect(lastIndexAtTime(ops, 95)).toBe(9);
    expect(lastIndexAtTime(ops, -1)).toBe(-1);
  });

  it('el historial del módulo es el genérico con el estado del motor', () => {
    const trace = runSimulation(introConfig());
    const h = new History(trace);
    expect(h).toBeInstanceOf(ReplayHistory);
    const end = structuredClone(h.seek(trace.ops.length - 1));
    h.seek(indexAtTime(trace, 3000));
    expect(h.seek(trace.ops.length - 1)).toEqual(end);
  });
});

describe('glosario centralizado y terminología', () => {
  it('contiene las siete formas canónicas exigidas', () => {
    const want: [string, string][] = [
      ['batch', 'Procesamiento por lotes (Batch Processing)'], ['stream', 'Procesamiento de flujos (Stream Processing)'],
      ['microbatch', 'Procesamiento por microlotes (Microbatch Processing)'], ['backpressure', 'Contrapresión (Backpressure)'],
      ['event-time', 'Tiempo del evento (Event Time)'], ['processing-time', 'Tiempo de procesamiento (Processing Time)'],
      ['watermark', 'Marca de agua (Watermark)'],
    ];
    for (const [id, text] of want) expect(firstMention(termById(id)!)).toBe(text);
  });

  it('no hay términos repetidos y todos tienen definición', () => {
    expect(new Set(GLOSSARY.map((t) => t.id)).size).toBe(GLOSSARY.length);
    expect(new Set(GLOSSARY.map((t) => t.en)).size).toBe(GLOSSARY.length);
    for (const t of GLOSSARY) expect(t.definition.length).toBeGreaterThan(30);
  });

  it('la búsqueda ignora mayúsculas y tildes y admite ambos idiomas', () => {
    expect(searchGlossary('contrapresion').map((t) => t.id)).toContain('backpressure');
    expect(searchGlossary('WATERMARK').map((t) => t.id)).toContain('watermark');
    expect(searchGlossary('zzzz')).toEqual([]);
    expect(searchGlossary('', 'modulo-inexistente')).toEqual([]);
  });

  it('en los capítulos, la primera aparición de cada término usa la forma «español (inglés)»', () => {
    const texts = CHAPTERS.flatMap((c) => [c.title, c.objective, ...c.notes]);
    for (const id of ['batch', 'stream', 'microbatch', 'backpressure', 'event-time', 'processing-time', 'watermark']) {
      const term = termById(id)!;
      const first = texts.find((t) => t.toLowerCase().includes(term.en.toLowerCase()));
      expect(first, `${term.en} no aparece en los capítulos`).toBeDefined();
      expect(first!.toLowerCase(), `primera aparición de ${term.en}`).toContain(firstMention(term).toLowerCase());
    }
  });

  it('docs/glosario.md está sincronizado con la fuente', () => {
    const path = 'docs/glosario.md';
    if (process.env.UPDATE_GLOSSARY) writeFileSync(path, glossaryMarkdown());
    expect(existsSync(path)).toBe(true);
    expect(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')).toBe(glossaryMarkdown());
  });
});

describe('narrativa visual derivada del motor', () => {
  const stateAt = (trace: Trace, op: Op): SimState => new History(trace).seek(op.i);
  const firstOp = (trace: Trace, pred: (op: Op) => boolean) => trace.ops.find(pred)!;

  it('transformación: muestra el registro antes y después', () => {
    const trace = runSimulation(introConfig());
    const op = firstOp(trace, (o) => o.type === 'transform' && o.lane === 'stream');
    const n = narrate(op, stateAt(trace, op), trace);
    expect(n?.kind).toBe('transform');
    if (n?.kind !== 'transform') return;
    const amount = n.rows.find((r) => r.field.startsWith('amount'))!;
    expect(amount.before).toBe(`"${trace.byId[op.rec!].value}"`);
    expect(amount.after).toBe(String(trace.byId[op.rec!].value));
    expect(amount.changed).toBe(true);
    expect(n.rows.find((r) => r.field === 'tx_id')!.changed).toBe(false);
  });

  it('decisión: la validación enumera las reglas evaluadas y se detiene en la que falla', () => {
    const cfg = introConfig();
    cfg.events[1].value = null;
    const trace = runSimulation(cfg);
    const ok = firstOp(trace, (o) => o.type === 'validate' && o.lane === 'stream');
    const good = narrate(ok, stateAt(trace, ok), trace);
    expect(good?.kind === 'decision' && good.checks.every((c) => c.ok)).toBe(true);
    const bad = firstOp(trace, (o) => o.type === 'reject' && o.lane === 'stream');
    const n = narrate(bad, stateAt(trace, bad), trace);
    expect(n?.kind).toBe('decision');
    if (n?.kind !== 'decision') return;
    expect(n.checks).toHaveLength(1);
    expect(n.checks[0].ok).toBe(false);
    expect(n.outcome).toMatch(/rechaza/);
  });

  it('condición pendiente: en Batch, el registro espera al scheduler con el tiempo que falta', () => {
    const trace = runSimulation(introConfig());
    const op = firstOp(trace, (o) => o.type === 'append' && o.lane === 'batch');
    const s = stateAt(trace, op);
    const n = narrate(op, s, trace);
    expect(n?.kind).toBe('waiting');
    if (n?.kind !== 'waiting') return;
    expect(n.condition).toContain('5,0 s');
    expect(n.progress).toContain(`${((s.pipes.batch.sched.nextRun - s.now) / 1000).toLocaleString('es-CO', { minimumFractionDigits: 1, maximumFractionDigits: 2 })} s`);
  });

  it('condición pendiente: la contrapresión informa buffer y retenidos reales', () => {
    const cfg = pressureConfig();
    cfg.stream.bufferCapacity = 4;
    cfg.stream.overflow = 'block';
    const trace = runSimulation(cfg);
    const op = firstOp(trace, (o) => o.type === 'backpressure');
    const s = stateAt(trace, op);
    const n = narrate(op, s, trace);
    expect(n?.kind).toBe('waiting');
    if (n?.kind !== 'waiting') return;
    expect(n.progress).toContain(`retenidos aguas arriba ${s.pipes.stream.held.length}`);
    expect(n.progress).toContain('no se pierden');
  });

  it('consecuencias de un fallo: dependen de la garantía de entrega configurada', () => {
    const run = (delivery: 'at-most-once' | 'at-least-once') => {
      const cfg = introConfig();
      cfg.stream.delivery = delivery;
      cfg.incidents = [{ type: 'consumer_restart', at: 1300, duration: 1500 }];
      const trace = runSimulation(cfg);
      const op = firstOp(trace, (o) => o.type === 'crash' && o.lane === 'stream' && Boolean(o.rec));
      return { op, n: narrate(op, stateAt(trace, op), trace) };
    };
    const alo = run('at-least-once');
    expect(alo.op.data?.fate).toBe('requeue');
    expect(alo.n?.kind === 'failure' && alo.n.consequences.join(' ')).toMatch(/se volverá a entregar/);
    const amo = run('at-most-once');
    if (amo.op.data?.fate === 'lost') expect(amo.n?.kind === 'failure' && amo.n.consequences.join(' ')).toMatch(/se pierde/);
  });

  it('eventos tardíos: se muestra la condición evaluada y el desenlace', () => {
    const cfg = eventTimeConfig();
    const trace = runSimulation(cfg);
    const op = trace.ops.find((o) => o.type === 'window_update' || o.type === 'late_drop' || o.type === 'late_side');
    expect(op).toBeDefined();
    const n = narrate(op!, stateAt(trace, op!), trace);
    expect(n?.kind).toBe('decision');
    if (n?.kind === 'decision') expect(n.checks[0].condition).toMatch(/ya emitió/);
  });

  it('toda operación de fallo o descarte tiene consecuencias explícitas', () => {
    const cfg = pressureConfig();
    cfg.stream.bufferCapacity = 4;
    cfg.stream.overflow = 'drop';
    cfg.incidents = [{ type: 'sink_down', at: 3000, duration: 1500 }, { type: 'consumer_restart', at: 6000, duration: 1500 }];
    const trace = runSimulation(cfg);
    const h = new History(trace);
    for (const op of trace.ops.filter((o) => ['crash', 'drop', 'sink_down', 'capacity'].includes(o.type))) {
      const n = narrate(op, h.seek(op.i), trace);
      expect(n?.kind, `${op.type} en t=${op.t}`).toBe('failure');
    }
  });
});
