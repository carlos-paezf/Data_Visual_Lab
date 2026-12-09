import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { STAGE_VIEWS } from '../src/simulations/change-data-capture/components/views';
import { MetricsPanel } from '../src/simulations/change-data-capture/components/MetricsPanel';
import { ch13, CH13_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch13';
import { ch14, CH14_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch14';
import { chapterById, stagesOf } from '../src/simulations/change-data-capture/content/chapters';
import { concealedKeys, ELEMENT_KEYS, questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { consumerLog, stateAt } from '../src/simulations/change-data-capture/domain';
import { DISCLAIMER, LISTINGS } from '../src/simulations/change-data-capture/domain/code';
import { decisionOf, diffParts, emittedEvents, fieldChanges, peakLag, phasesUpTo, retentionSeries, verdictAt } from '../src/simulations/change-data-capture/domain/l4-derive';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { viewAt } from '../src/simulations/change-data-capture/state/view';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const NONE = new Set<string>();
const v13 = (id: string) => CH13_VARIANTS.find((v) => v.id === id)!;
const v14 = (id: string) => CH14_VARIANTS.find((v) => v.id === id)!;
const strat = (v: ReturnType<typeof runVariant>, id: string) => v.strategies.find((s) => s.spec.id === id)!;
const end = (run: { operations: readonly unknown[] }) => run.operations.length;

describe('CDC L4: capítulos disponibles y contrato', () => {
  it('los capítulos 13 y 14 están disponibles con variantes, notas, límites y al menos dos preguntas con evidencia, revelaciones y fugas', () => {
    for (const m of [ch13, ch14]) {
      const c = m.chapter;
      expect(c.status).toBe('available');
      expect(c.guide?.trim()).toBeTruthy();
      expect(c.notes?.length).toBeGreaterThan(0);
      expect(c.limitations.length).toBeGreaterThan(2);
      expect(m.questions.length).toBeGreaterThanOrEqual(2);
      for (const v of c.variants!) expect(v.note.length).toBeGreaterThan(40);
      for (const q of m.questions) {
        expect(q.evidence.length, q.id).toBeGreaterThan(0);
        expect(q.leaks.length, q.id).toBeGreaterThan(0);
        for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: ${k}`).toBeTruthy();
      }
    }
    expect(CH13_VARIANTS.map((v) => v.id)).toEqual(['optional', 'required', 'type', 'rename', 'drop']);
    expect(CH14_VARIANTS.map((v) => v.id)).toEqual(['short', 'long', 'recovery']);
  });

  it('las vistas del capítulo están registradas y los identificadores de código llevan prefijo propio', () => {
    const ids = new Set(STAGE_VIEWS.map((v) => v.id));
    for (const id of [...stagesOf(chapterById(13)), ...stagesOf(chapterById(14))]) expect(ids.has(id), id).toBe(true);
    for (const kind of ['ddl', 'schema-event', 'retention']) {
      const l = LISTINGS[kind];
      expect(l.lines[0].text).toContain(DISCLAIMER);
      for (const line of l.lines.slice(1)) expect(line.id.startsWith('l4.'), line.id).toBe(true);
    }
    expect(LISTINGS.ddl.lines.map((l) => l.text).join('\n')).toMatch(/ADD COLUMN canal text NOT NULL DEFAULT 'web'.*\n.*TYPE numeric\(12,2\).*\n.*RENAME COLUMN cliente TO customer_id.*\n.*DROP COLUMN cliente/);
    expect(LISTINGS['schema-event'].lines.map((l) => l.text).join('\n')).toContain('"schemaVersion": 2');
  });
});

describe('CDC L4: cifras del motor, capítulo 13', () => {
  it('opcional: el tolerante aplica los 9 eventos; el estricto rechaza ev-8, conserva ev-9 y no es evaluable', () => {
    const r = runVariant(v13('optional'));
    const tol = r.facts.strategies.find((s) => s.id === 'tolerant')!;
    const strict = r.facts.strategies.find((s) => s.id === 'strict')!;
    expect(tol.eventsApplied).toBe(9);
    expect(tol.rows).toBe(r.facts.expectedRows);
    expect(tol.diffCOP).toBe(0);
    expect(strict.eventsApplied).toBe(7);
    expect(strict.counts).toBeNull();
    const run = strat(r, 'strict').run;
    const log = consumerLog(run, end(run));
    expect(log.find((e) => e.outcome === 'rejected')?.eventId).toBe('ev-8');
    expect(log.find((e) => e.eventId === 'ev-9')?.outcome).toBe('pending');
    expect(stateAt(run, end(run)).consumer.status).toBe('blocked');
    expect(decisionOf(log, 'ev-8', true).kind).toBe('rejected');
    expect(decisionOf(log, 'ev-9', true).kind).toBe('held');
    expect(decisionOf(log, 'ev-9', false).kind).toBe('waiting');
    expect(decisionOf(log, 'ev-5', true).kind).toBe('applied');
  });

  it('renombramiento: el ingenuo por nombre deja cliente nulo con diferencia 0 COP; por posición y tolerante coinciden', () => {
    const f = runVariant(v13('rename')).facts;
    const byName = f.strategies.find((s) => s.id === 'naive-name')!;
    expect(byName.keysByStatus.different).toEqual(['T001', 'T009']);
    expect(byName.diffCOP).toBe(0);
    expect(f.strategies.find((s) => s.id === 'naive-positional')!.counts?.different).toBe(0);
    expect(f.strategies.find((s) => s.id === 'tolerant')!.counts?.different).toBe(0);
    const run = strat(runVariant(v13('rename')), 'naive-name').run;
    expect(stateAt(run, end(run)).target.rows.T001[0].cliente).toBeNull();
    const recon = runVariant(v13('rename')).strategies;
    expect(recon.length).toBe(4);
  });

  it('eliminación: el posicional desplaza valores (−149.997 COP); el tolerante pierde solo el cliente de la fila nueva', () => {
    const r = runVariant(v13('drop'));
    expect(r.facts.strategies.find((s) => s.id === 'naive-positional')!.diffCOP).toBe(-149997);
    const run = strat(r, 'naive-positional').run;
    const t1 = stateAt(run, end(run)).target.rows.T001[0];
    expect(t1.cliente).toBe('110000');
    expect(t1.importe).toBe(2);
    expect(r.facts.strategies.find((s) => s.id === 'tolerant')!.keysByStatus.different).toEqual(['T009']);
  });

  it('tipo y obligatoria: el tipo deja importe como texto en los ingenuos; la obligatoria no daña a quien lee lo que conoce', () => {
    const t = runVariant(v13('type')).facts;
    expect(t.strategies.find((s) => s.id === 'tolerant')!.counts?.different).toBe(0);
    expect(t.strategies.find((s) => s.id === 'naive-name')!.counts?.different).toBe(2);
    const req = runVariant(v13('required')).facts;
    for (const id of ['tolerant', 'naive-name', 'naive-positional']) expect(req.strategies.find((s) => s.id === id)!.counts?.different, id).toBe(0);
    const ev = emittedEvents(runVariant(v13('required')).primary.run, 99).filter((e) => e.schemaVersion > 1);
    expect(ev.map((e) => e.eventId)).toEqual(['ev-8', 'ev-9']);
    expect(fieldChanges(ev[0]).added).toEqual(['canal']);
    const rn = emittedEvents(runVariant(v13('rename')).primary.run, 99).filter((e) => e.schemaVersion > 1);
    expect(fieldChanges(rn[0])).toMatchObject({ added: ['customer_id'], removed: ['cliente'] });
    const ty = emittedEvents(runVariant(v13('type')).primary.run, 99).filter((e) => e.schemaVersion > 1);
    expect(fieldChanges(ty[0]).importeAsText).toBe(true);
  });

  it('diffParts describe solo las columnas que no coinciden con lo esperado', () => {
    const r = runVariant(v13('rename'));
    const row = strat(r, 'naive-name').run;
    void row;
    const view = viewAt(chapterById(13), 'rename', 1e9);
    const target = view.targets.find((t) => t.id === 'naive-name')!;
    const bad = target.recon.rows.filter((x) => x.status === 'different');
    expect(bad.map((x) => diffParts(x))).toEqual([['cliente = nulo (esperado C01)'], ['cliente = nulo (esperado C02)']]);
  });
});

describe('CDC L4: cifras del motor, capítulo 14', () => {
  it('desconexión corta: recuperable, 10 posiciones y espera de más de 24.000 ms, destino coincide', () => {
    const r = runVariant(v14('short'));
    const run = r.primary.run;
    const peak = peakLag(run);
    expect(peak.positions).toBe(10);
    expect(peak.ms).toBeGreaterThan(24000);
    const series = retentionSeries(run);
    const reconnectAt = run.operations.find((o) => o.kind === 'reconnect')!.index;
    expect(series[reconnectAt].windowOk).toBe(true);
    expect(series[reconnectAt].restartLsn).toBe(4);
    expect(series[reconnectAt].retainedFrom).toBe(1);
    expect(verdictAt(run, run.operations.find((o) => o.kind === 'disconnect')!.index)).toBe('delayed');
    expect(verdictAt(run, reconnectAt)).toBe('resumed');
    expect(r.facts.primary.counts?.match).toBe(r.facts.expectedRows);
    expect(r.facts.primary.diffCOP).toBe(0);
  });

  it('desconexión larga: la posición necesaria 4 no existe (primera 11); recovery-required y no evaluable', () => {
    const r = runVariant(v14('long'));
    const run = r.primary.run;
    const last = retentionSeries(run)[end(run)];
    expect(last.status).toBe('recovery-required');
    expect(last.restartLsn).toBe(4);
    expect(last.retainedFrom).toBe(11);
    expect(last.windowOk).toBe(false);
    expect(last.positionsBehind).toBeNull();
    expect(verdictAt(run, end(run))).toBe('window-lost');
    expect(r.facts.primary.counts).toBeNull();
    expect(r.facts.primary.eventsApplied).toBe(5);
    const wide = r.facts.strategies.find((s) => s.id === 'wide')!;
    expect(wide.counts?.match).toBe(r.facts.expectedRows);
    expect(phasesUpTo(run, end(run)).map((p) => p.id)).toEqual(expect.arrayContaining(['connector.disconnect', 'retention.advance', 'connector.recovery-required']));
  });

  it('recuperación: nuevo snapshot en la posición 13, checkpoint reiniciado y reconciliación sin diferencias', () => {
    const r = runVariant(v14('recovery'));
    const run = r.primary.run;
    expect(verdictAt(run, end(run))).toBe('recovered');
    const ph = phasesUpTo(run, end(run)).map((p) => p.id);
    expect(ph).toEqual(expect.arrayContaining(['connector.recovery-required', 'snapshot.start', 'checkpoint.persist']));
    expect(r.facts.primary.diffCOP).toBe(0);
    expect(r.facts.primary.counts?.match).toBe(r.facts.expectedRows);
    expect(r.facts.strategies.find((s) => s.id === 'stop')!.counts).toBeNull();
  });

  it('el retraso en posiciones y en ms se publican por separado y nunca como 0 cuando no están disponibles', () => {
    const run = runVariant(v14('long')).primary.run;
    const series = retentionSeries(run);
    expect(series.some((p) => p.positionsBehind === null)).toBe(true);
    expect(series.every((p) => Number.isFinite(p.oldestPendingMs))).toBe(true);
  });
});

describe('CDC L4: vistas y candado', () => {
  const chapters = [ch13, ch14];
  it('cada vista se renderiza en todas las variantes y posiciones, con y sin candado', () => {
    for (const m of chapters) {
      for (const v of m.chapter.variants!) {
        const total = runVariant(v).primary.run.operations.length;
        for (const pos of [0, 1, Math.floor(total / 2), total]) {
          const view = viewAt(m.chapter, v.id, pos);
          for (const id of stagesOf(m.chapter)) {
            const def = STAGE_VIEWS.find((x) => x.id === id)!;
            for (const locked of [false, true]) {
              const out = html(createElement(def.Component, { view, hidden: concealedKeys(m.chapter.id, locked), locked, reducedMotion: true }));
              expect(out.length, `${m.chapter.id}/${v.id}/${id}/${pos}`).toBeGreaterThan(50);
            }
          }
        }
      }
    }
  });

  it('las fugas de cada pregunta aparecen sin candado en la variante que la plantea y desaparecen bajo el candado en todas', () => {
    const own: Record<string, [number, string]> = { 'q13-1': [13, 'optional'], 'q13-2': [13, 'rename'], 'q13-3': [13, 'drop'], 'q14-1': [14, 'short'], 'q14-2': [14, 'long'], 'q14-3': [14, 'recovery'] };
    for (const m of chapters) {
      const hidden = concealedKeys(m.chapter.id, true);
      for (const q of questionsOf(m.chapter.id)) {
        const [, variantId] = own[q.id];
        const total = runVariant(m.chapter.variants!.find((v) => v.id === variantId)!).primary.run.operations.length;
        const open = stagesOf(m.chapter).map((id) => html(createElement(STAGE_VIEWS.find((x) => x.id === id)!.Component, { view: viewAt(m.chapter, variantId, total), hidden: NONE, locked: false, reducedMotion: true }))).join('\n');
        expect(q.leaks.some((l) => open.includes(l)), `${q.id}: alguna fuga debe verse sin candado`).toBe(true);
        for (const v of m.chapter.variants!) {
          const t = runVariant(v).primary.run.operations.length;
          for (const pos of [0, Math.floor(t / 2), t]) {
            const view = viewAt(m.chapter, v.id, pos);
            const shut = stagesOf(m.chapter).map((id) => html(createElement(STAGE_VIEWS.find((x) => x.id === id)!.Component, { view, hidden, locked: true, reducedMotion: true }))).join('\n') + html(createElement(MetricsPanel, { view, hidden }));
            for (const leak of q.leaks) expect(shut, `${q.id}/${v.id}/${pos}: «${leak}»`).not.toContain(leak);
          }
        }
      }
    }
  });

  it('la evidencia sigue visible bajo el candado: versiones de esquema y posiciones retenidas', () => {
    const v13view = viewAt(chapterById(13), 'rename', 1e9);
    const s = html(createElement(STAGE_VIEWS.find((x) => x.id === 'schemas')!.Component, { view: v13view, hidden: concealedKeys(13, true), locked: true, reducedMotion: true }));
    expect(s).toContain('customer_id');
    expect(s).toContain('v2');
    const v14view = viewAt(chapterById(14), 'long', 1e9);
    const r = html(createElement(STAGE_VIEWS.find((x) => x.id === 'l4-retention')!.Component, { view: v14view, hidden: concealedKeys(14, true), locked: true, reducedMotion: true }));
    expect(r).toContain('retainedFrom');
    expect(r).toContain('lag-positions');
  });
});
