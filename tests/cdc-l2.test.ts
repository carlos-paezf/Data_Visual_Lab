import { createElement } from 'react';
import { MetricsPanel } from '../src/simulations/change-data-capture/components/MetricsPanel';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { STAGE_VIEWS } from '../src/simulations/change-data-capture/components/views';
import { CHAPTERS, chapterById, stagesOf, variantsOf } from '../src/simulations/change-data-capture/content/chapters';
import { ELEMENT_KEYS, concealedKeys, questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { CODE_REFS, getIncident, runScenario, SCRIPTS, stateAt } from '../src/simulations/change-data-capture/domain';
import { DISCLAIMER, LISTINGS } from '../src/simulations/change-data-capture/domain/code';
import { L2_DISCLAIMER, l2Code } from '../src/simulations/change-data-capture/domain/code/l2';
import { emittedEvents, inspectEvent } from '../src/simulations/change-data-capture/domain/l2-event';
import { logExplorerAt } from '../src/simulations/change-data-capture/domain/l2-log';
import { snapshotAt } from '../src/simulations/change-data-capture/domain/l2-snapshot';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { viewAt } from '../src/simulations/change-data-capture/state/view';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const variantRun = (chapter: number, id: string) => {
  const v = variantsOf(chapterById(chapter)).find((x) => x.id === id)!;
  const cr = runVariant(v);
  return { cr, run: cr.primary.run, total: cr.primary.run.operations.length, facts: cr.facts };
};
const viewHtml = (chapter: number, variant: string, pos: number, stage: string, locked: boolean): string => {
  const view = viewAt(chapterById(chapter), variant, pos);
  const def = STAGE_VIEWS.find((x) => x.id === stage)!;
  return html(createElement(def.Component, { view, hidden: concealedKeys(chapter, locked), locked, reducedMotion: true }));
};

describe('CDC L2: capítulos 6, 7 y 8 completos', () => {
  it('están disponibles, con variantes justificadas, vistas registradas y preguntas con evidencia', () => {
    const expected: Record<number, string[]> = {
      6: ['base', 'aborted', 'as-read'],
      7: ['consistent-cut', 'fuzzy-from-start', 'fuzzy-append', 'fuzzy-from-end', 'restart', 'resume-without-cut', 'log-only'],
      8: ['full', 'key-only'],
    };
    for (const id of [6, 7, 8]) {
      const c = CHAPTERS.find((x) => x.id === id)!;
      expect(c.status).toBe('available');
      expect(variantsOf(c).map((v) => v.id)).toEqual(expected[id]);
      for (const v of variantsOf(c)) expect(v.note.length).toBeGreaterThan(40);
      for (const s of stagesOf(c)) expect(STAGE_VIEWS.some((v) => v.id === s), `${id}/${s}`).toBe(true);
      const qs = questionsOf(id);
      expect(qs.length).toBeGreaterThanOrEqual(2);
      for (const x of qs) for (const k of [...x.evidence, ...x.reveals]) expect(ELEMENT_KEYS[k], `${x.id}: ${k}`).toBeTruthy();
      expect(c.limitations.length).toBeGreaterThan(3);
      expect(c.notes?.length).toBeGreaterThanOrEqual(4);
    }
    expect(stagesOf(chapterById(6))[0]).toBe('log-explorer');
    expect(stagesOf(chapterById(7))[0]).toBe('snapshot-inspector');
    expect(stagesOf(chapterById(8))[0]).toBe('event-inspector');
  });

  it('cada variante usa una estrategia con su mismo identificador y la conclusión se deriva del motor (sin cifras escritas a mano)', () => {
    for (const id of [6, 7, 8]) {
      const c = chapterById(id);
      const texts = new Set<string>();
      for (const v of variantsOf(c)) {
        expect(v.strategies[0].id).toBe(v.id);
        const t = c.conclusion(runVariant(v).facts);
        expect(t, `${id}/${v.id}`).not.toMatch(/undefined|NaN|\[object/);
        texts.add(t);
      }
      expect(texts.size, `capítulo ${id}: una conclusión por variante`).toBe(variantsOf(c).length);
    }
    const base = variantRun(6, 'base');
    const m = logExplorerAt(base.run, base.total);
    expect(chapterById(6).conclusion(base.facts)).toContain(`${m.counts.records} registros`);
    const fend = variantRun(7, 'fuzzy-from-end');
    expect(chapterById(7).conclusion(fend.facts)).toContain('2 hueco(s)');
  });

  it('las preguntas no escriben cifras sueltas: cada respuesta cita las del motor', () => {
    const q61 = questionsOf(6).find((x) => x.id === 'q6-1')!;
    const a = variantRun(6, 'aborted');
    const rollback = a.run.log.find((r) => r.type === 'ROLLBACK')!;
    expect(q61.answer).toContain(`posición ${rollback.lsn}`);
    expect(q61.answer).toContain('0 eventos');
    const q74 = questionsOf(7).find((x) => x.id === 'q7-4')!;
    expect(q74.answer).toContain('−35.000');
  });
});

describe('CDC L2: Transaction Log Explorer (derivación pura)', () => {
  it('base: 13 registros, 4 transacciones confirmadas y 5 eventos desde el log; cuenta registros, no resta posiciones', () => {
    const { run, total } = variantRun(6, 'base');
    const m = logExplorerAt(run, total);
    expect(m.counts).toMatchObject({ records: 13, dataRecords: 5, controlRecords: 8, committed: 4, aborted: 0, open: 0, events: 5, eventsUncommitted: 0 });
    expect(m.groups.map((g) => g.txId)).toEqual(['C101', 'C102', 'C103', 'C104']);
    const c104 = m.groups.find((g) => g.txId === 'C104')!;
    expect(c104.records.map((r) => r.lsn)).toEqual([10, 11, 12, 13]);
    expect(c104.dataRecords).toBe(2);
    expect(c104.emitted).toBe(2);
    expect(c104.records.at(-1)!.lsn - c104.records[0].lsn).not.toBe(c104.emitted);
    expect(m.groups.reduce((n, g) => n + g.dataRecords, 0)).toBe(m.counts.dataRecords);
  });

  it('posición del log, offset y checkpoint no coinciden y el checkpoint refleja el último COMMIT', () => {
    const { run, total } = variantRun(6, 'base');
    const m = logExplorerAt(run, total);
    expect(m.positions.written).toBe(13);
    expect(m.positions.lastOffset).toBe(9);
    expect(m.positions.checkpoint).toEqual({ offset: 9, commitLsn: 13 });
    const del = run.log.find((r) => r.type === 'DELETE')!;
    const row = m.groups.flatMap((g) => g.records).find((r) => r.lsn === del.lsn)!;
    expect(row.offset).not.toBe(del.lsn);
    expect(row.fate).toBe('emitted');
  });

  it('con A201 el conector retiene la operación y la descarta al leer el ROLLBACK, sin emitir nada', () => {
    const { run, total } = variantRun(6, 'aborted');
    const upd = run.log.find((r) => r.txId === 'A201' && r.type === 'UPDATE')!;
    const rb = run.log.find((r) => r.type === 'ROLLBACK')!;
    const readRollback = run.operations.find((o) => o.actor === 'connector' && o.kind === 'discard' && o.refs.lsn === rb.lsn)!;
    const before = logExplorerAt(run, readRollback.index - 1).groups.find((g) => g.txId === 'A201')!;
    expect(before.records.find((r) => r.lsn === upd.lsn)!.fate).toBe('held');
    const end = logExplorerAt(run, total);
    const g = end.groups.find((x) => x.txId === 'A201')!;
    expect(g.status).toBe('aborted');
    expect(g.emitted).toBe(0);
    expect(g.records.find((r) => r.lsn === upd.lsn)!.fate).toBe('discarded');
    expect(end.counts).toMatchObject({ aborted: 1, committed: 4, events: 5, eventsUncommitted: 0 });
  });

  it('as-read emite la operación de A201 antes del ROLLBACK y el destino diverge', () => {
    const { run, total, facts } = variantRun(6, 'as-read');
    const end = logExplorerAt(run, total);
    expect(end.counts.eventsUncommitted).toBe(1);
    expect(end.groups.find((g) => g.txId === 'A201')!.emitted).toBe(1);
    expect(facts.primary.diffCOP).not.toBe(0);
    expect(facts.primary.keysByStatus.different).toEqual(['T007']);
  });

  it('es función pura de la posición: ir y volver da lo mismo', () => {
    const { run, total } = variantRun(6, 'aborted');
    const a = JSON.stringify(logExplorerAt(run, Math.floor(total / 2)));
    logExplorerAt(run, total); logExplorerAt(run, 0);
    expect(JSON.stringify(logExplorerAt(run, Math.floor(total / 2)))).toBe(a);
    expect(logExplorerAt(run, 0).groups).toEqual([]);
  });
});

describe('CDC L2: Snapshot Inspector (derivación pura)', () => {
  const tally = (id: string) => snapshotAt(variantRun(7, id).run, variantRun(7, id).total);

  it('cada variante da el resultado esperado: huecos, solapamientos absorbidos o efectivos', () => {
    expect(tally('consistent-cut').tally).toMatchObject({ gaps: 0, overlaps: 0, effective: 0, viaLog: 4 });
    expect(tally('fuzzy-from-start').tally).toMatchObject({ gaps: 0, overlaps: 2, effective: 0, absorbed: 2 });
    expect(tally('fuzzy-append').tally).toMatchObject({ gaps: 0, overlaps: 2, effective: 1, absorbed: 1 });
    expect(tally('fuzzy-from-end').tally).toMatchObject({ gaps: 2, overlaps: 0 });
    expect(tally('restart').tally).toMatchObject({ gaps: 0, overlaps: 0 });
    expect(tally('resume-without-cut').tally).toMatchObject({ gaps: 2, overlaps: 0 });
  });

  it('sin snapshot (mode none) el destino queda con 4 filas frente a 5 y falta T007', () => {
    const { facts } = variantRun(7, 'log-only');
    expect(facts.expectedRows).toBe(5);
    expect(facts.primary.rows).toBe(4);
    expect(facts.primary.keysByStatus.missing).toEqual(['T007']);
    expect(facts.primary.counts?.missing).toBe(1);
  });

  it('el veredicto del inspector concuerda con la reconciliación: hueco ⇒ diferencia; sin hueco ni efectivo ⇒ coincide', () => {
    for (const v of variantsOf(chapterById(7))) {
      const { facts, run, total } = variantRun(7, v.id);
      const t = snapshotAt(run, total).tally;
      const diverges = (facts.primary.diffCOP ?? 0) !== 0;
      // Sin snapshot no hay corte: la divergencia se debe a filas preexistentes nunca leídas, no a un hueco ni a un solapamiento de la transición.
      if (v.id === 'log-only') { expect(diverges).toBe(true); expect(t.gaps + t.effective).toBe(0); continue; }
      expect(diverges, v.id).toBe(t.gaps > 0 || t.effective > 0);
      expect(facts.primary.counts?.pending).toBe(0);
    }
  });

  it('las claves de hueco son exactamente las que la reconciliación marca como faltantes o distintas (sin duplicadas)', () => {
    const { facts, run, total } = variantRun(7, 'fuzzy-from-end');
    const keys = snapshotAt(run, total).changes.filter((c) => c.verdict === 'gap').map((c) => c.key).sort();
    expect(keys).toEqual([...(facts.primary.keysByStatus.missing ?? []), ...(facts.primary.keysByStatus.different ?? [])].sort());
    const r = variantRun(7, 'resume-without-cut');
    const rk = snapshotAt(r.run, r.total).changes.filter((c) => c.verdict === 'gap').map((c) => c.key).sort();
    expect(rk).toEqual([...(r.facts.primary.keysByStatus.missing ?? []), ...(r.facts.primary.keysByStatus.different ?? [])].sort());
  });

  it('el streaming arranca en L + 1 con corte al inicio y desde el final solo al terminar; el veredicto espera al fin de la lectura', () => {
    const c = variantRun(7, 'consistent-cut');
    const start = c.run.operations.find((o) => o.actor === 'snapshot' && o.kind === 'start')!;
    const during = snapshotAt(c.run, start.index);
    expect(during.streamFrom).toBe((start.refs.lsn ?? 0) + 1);
    const fe = variantRun(7, 'fuzzy-from-end');
    const feStart = fe.run.operations.find((o) => o.actor === 'snapshot' && o.kind === 'start')!;
    expect(snapshotAt(fe.run, feStart.index).streamFrom).toBeNull();
    const end = fe.run.operations.find((o) => o.actor === 'snapshot' && o.kind === 'end')!;
    for (const k of [feStart.index, end.index - 1]) expect(snapshotAt(fe.run, k).changes.every((x) => x.verdict === 'pending')).toBe(true);
    expect(snapshotAt(fe.run, end.index).streamFrom).toBe(14);
  });

  it('la interrupción: estado interrumpido, nuevo intento con corte nuevo o reanudación con cortes mezclados', () => {
    const r = variantRun(7, 'restart');
    const intr = r.run.operations.find((o) => o.actor === 'snapshot' && o.kind === 'interrupt')!;
    expect(snapshotAt(r.run, intr.index).status).toBe('interrupted');
    const done = snapshotAt(r.run, r.total);
    expect(done.attempt).toBe(2);
    expect(done.cutLsn).toBeGreaterThan(0);
    expect(done.mixedCuts).toBe(false);
    expect(done.reads.filter((x) => !x.current).map((x) => x.key)).toEqual(['T001', 'T002']);
    const u = variantRun(7, 'resume-without-cut');
    const m = snapshotAt(u.run, u.total);
    expect(m.attempt).toBe(1);
    expect(m.resumed).toBe(true);
    expect(m.mixedCuts).toBe(true);
  });

  it('las variantes de interrupción y de corte reproducen exactamente las configuraciones de los incidentes 1 y 2', () => {
    const same = (id: string, inc: number, which: 'activation' | 'recoveryScenario') => {
      const ref = getIncident(inc)![which]!;
      const ops = runScenario(SCRIPTS[ref.scriptId], ref.config).operations.map((o) => `${o.at}|${o.actor}.${o.kind}|${o.effect}`);
      expect(variantRun(7, id).run.operations.map((o) => `${o.at}|${o.actor}.${o.kind}|${o.effect}`), id).toEqual(ops);
    };
    same('restart', 1, 'recoveryScenario');
    same('resume-without-cut', 1, 'activation');
    same('fuzzy-from-end', 2, 'activation');
    same('fuzzy-from-start', 2, 'recoveryScenario');
  });
});

describe('CDC L2: Change Event Inspector (derivación pura)', () => {
  it('lista los eventos emitidos en orden de offset: r, c, u, d y los cuenta', () => {
    const { run, total } = variantRun(8, 'full');
    const list = emittedEvents(run, total);
    expect(list.map((e) => e.operation).join('')).toBe('rrrrcuduc');
    expect(list.map((e) => e.offset)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(emittedEvents(run, 0)).toEqual([]);
  });

  it('con la imagen anterior completa no faltan campos de before; con solo la clave faltan cliente, importe y row_version', () => {
    for (const [id, absent] of [['full', 0], ['key-only', 3]] as const) {
      const { run, total } = variantRun(8, id);
      const upd = run.events.find((e) => e.operation === 'u' && e.businessKey === 'T001')!;
      const e = inspectEvent(run, total, upd.offset)!;
      expect(e.beforeImage).toBe(id === 'full' ? 'full' : 'key-only');
      expect(e.absent.filter((a) => a.path.startsWith('before.')).length, id).toBe(absent);
      expect(e.fields.find((f) => f.path === 'source.snapshotLsn')!.presence).toBe('not-applicable');
      if (id === 'key-only') {
        expect(Object.keys(upd.before ?? {})).toEqual(['txn']);
        expect(e.absent.find((a) => a.path === 'before.importe')!.reason).toMatch(/identidad de réplica/);
      }
    }
  });

  it('INSERT sin before, DELETE sin after y lectura de snapshot sin transacción ni posición', () => {
    const { run, total } = variantRun(8, 'full');
    const of = (op: string) => inspectEvent(run, total, run.events.find((e) => e.operation === op)!.offset)!;
    expect(of('c').absent.find((a) => a.path === 'before')!.presence).toBe('not-applicable');
    expect(of('d').absent.find((a) => a.path === 'after')!.presence).toBe('not-applicable');
    const r = of('r');
    expect(r.event.transactionId).toBeNull();
    expect(r.absent.map((a) => a.path)).toEqual(expect.arrayContaining(['before', 'source.transactionId', 'source.logPosition']));
  });

  it('los cuatro tiempos están ordenados y appliedAt no existe hasta que el destino aplica el evento', () => {
    const { run, total } = variantRun(8, 'full');
    const upd = run.events.find((e) => e.operation === 'u' && e.businessKey === 'T001')!;
    const e = inspectEvent(run, total, upd.offset)!;
    const t = e.times;
    expect(t.appliedAt).not.toBeNull();
    expect(t.modifiedAt).toBeLessThan(t.commitTime!);
    expect(t.commitTime!).toBeLessThanOrEqual(t.capturedAt);
    expect(t.capturedAt).toBeLessThanOrEqual(t.appliedAt!);
    const emit = run.operations.find((o) => o.actor === 'connector' && o.kind === 'emit' && o.refs.eventId === upd.eventId)!;
    expect(inspectEvent(run, emit.index, upd.offset)!.times.appliedAt).toBeNull();
    expect(inspectEvent(run, emit.index - 1, upd.offset)).toBeNull();
  });

  it('el JSON del listado de código coincide con el evento ev-8 que produce el motor', () => {
    const { run, total } = variantRun(8, 'full');
    const ev = run.events.find((e) => e.eventId === 'ev-8')!;
    const lines = LISTINGS['l2-event'].lines;
    const from = lines.findIndex((l) => l.id === 'l2evt.open');
    const to = lines.findIndex((l) => l.id === 'l2evt.close');
    const parsed = JSON.parse(lines.slice(from, to + 1).map((l) => l.text).join('\n')) as Record<string, unknown>;
    const mine = inspectEvent(run, total, ev.offset)!;
    const reparsed = JSON.parse(mine.jsonLines.map((l) => l.text).join('\n')) as Record<string, unknown>;
    expect(parsed).toEqual(reparsed);
  });
});

describe('CDC L2: código ilustrativo', () => {
  it('cada listado abre con el aviso, tiene ids únicos por línea y solo usa codeRef válidos', () => {
    expect(L2_DISCLAIMER).toBe(DISCLAIMER);
    expect(l2Code.listings?.map((l) => l.kind)).toEqual(['l2-log', 'l2-snapshot', 'l2-event']);
    for (const l of l2Code.listings ?? []) {
      expect(l.lines[0].text).toContain(DISCLAIMER);
      const ids = l.lines.map((x) => x.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const line of l.lines) for (const r of line.refs ?? []) expect(Object.keys(CODE_REFS), `${l.kind}/${line.id}`).toContain(r);
    }
  });

  it('el SQL del snapshot se declara PostgreSQL ilustrativo y nunca configuración de Debezium', () => {
    const sql = LISTINGS['l2-snapshot'];
    expect(sql.dialect).toMatch(/PostgreSQL declarado/);
    const text = sql.lines.map((l) => l.text).join('\n');
    expect(text).toMatch(/REPEATABLE READ/);
    expect(text).toMatch(/SET TRANSACTION SNAPSHOT/);
    expect(text).not.toMatch(/connector\.class|database\.hostname|"name":/i);
  });
});

describe('CDC L2: vistas', () => {
  it('cada vista se pinta en todas las variantes y posiciones, con y sin candado, y con movimiento reducido', () => {
    for (const id of [6, 7, 8]) {
      const c = chapterById(id);
      for (const v of variantsOf(c)) {
        const total = runVariant(v).primary.run.operations.length;
        for (const pos of [0, Math.floor(total / 2), total]) {
          for (const stage of stagesOf(c)) for (const locked of [false, true]) {
            const out = viewHtml(id, v.id, pos, stage, locked);
            expect(out.length, `${id}/${v.id}/${stage}/${pos}`).toBeGreaterThan(80);
            expect(out).not.toMatch(/undefined|NaN|\[object/);
          }
        }
      }
    }
    expect(viewHtml(6, 'base', 5, 'log-explorer', false)).toContain('data-reduced="true"');
  });

  it('bajo el candado el Log Explorer no nombra COMMIT ni ROLLBACK, ni lo que hizo el conector, ni los conteos', () => {
    for (const v of variantsOf(chapterById(6))) {
      const total = runVariant(v).primary.run.operations.length;
      for (const pos of [0, Math.floor(total / 2), total]) {
        const out = viewHtml(6, v.id, pos, 'log-explorer', true);
        expect(out, `${v.id}/${pos}`).not.toMatch(/COMMIT|ROLLBACK|descartado|confirmada|abortada/);
        expect(out).not.toContain('data-testid="count-committed"');
      }
    }
    const open = viewHtml(6, 'aborted', runVariant(variantsOf(chapterById(6))[1]).primary.run.operations.length, 'log-explorer', false);
    expect(open).toMatch(/ROLLBACK/);
    expect(open).toMatch(/transacción abortada/);
  });

  it('bajo el candado el Snapshot Inspector oculta el veredicto y el modo, pero deja ver el corte, las filas y las transacciones', () => {
    const { total } = variantRun(7, 'fuzzy-from-end');
    const shut = viewHtml(7, 'fuzzy-from-end', total, 'snapshot-inspector', true);
    expect(shut).not.toMatch(/hueco|Huecos|solapamiento|Solapamientos|fuzzy-from|cortes distintos/);
    expect(shut).toContain('data-testid="snap-cut"');
    expect(shut).toContain('data-testid="snap-reads"');
    expect(shut).toContain('data-testid="snap-changes"');
    const open = viewHtml(7, 'fuzzy-from-end', total, 'snapshot-inspector', false);
    expect(open).toMatch(/hueco/);
    expect(open).toContain('fuzzy-from-end');
  });

  it('bajo el candado el Change Event Inspector oculta los campos ausentes y la imagen anterior, pero deja ver el JSON, las identidades y los tiempos', () => {
    const { total } = variantRun(8, 'key-only');
    const shut = viewHtml(8, 'key-only', total, 'event-inspector', true);
    expect(shut).not.toMatch(/∅ ausente|solo la clave|incompleta/);
    expect(shut).toContain('data-testid="event-inspector-json"');
    expect(shut).toContain('data-testid="event-identities"');
    expect(shut).toContain('data-testid="event-times"');
    const open = viewHtml(8, 'key-only', total, 'event-inspector', false);
    expect(open).toMatch(/no aplica/);
    expect(open).toMatch(/solo la clave/);
  });

  it('el estado final de ningún capítulo depende de la pestaña: dos pintados dan el mismo HTML', () => {
    const a = viewHtml(7, 'resume-without-cut', 20, 'snapshot-inspector', false);
    viewHtml(7, 'consistent-cut', 5, 'snapshot-inspector', false);
    expect(viewHtml(7, 'resume-without-cut', 20, 'snapshot-inspector', false)).toBe(a);
    const s = stateAt(runVariant(variantsOf(chapterById(7))[0]).primary.run, 3);
    expect(s.position).toBe(3);
  });
});

describe('CDC L2: candado de las preguntas', () => {
  it('bajo el candado, ninguna vista ni el panel de métricas deja ver los leaks de los capítulos 6 a 8', () => {
    for (const id of [6, 7, 8]) {
      const c = chapterById(id);
      const hidden = concealedKeys(id, true);
      const qs = questionsOf(id).filter((x) => x.leaks.length > 0);
      for (const v of variantsOf(c)) {
        const total = runVariant(v).primary.run.operations.length;
        for (const pos of [0, Math.floor(total / 2), total]) {
          const view = viewAt(c, v.id, pos);
          const shut = stagesOf(c).map((s) => html(createElement(STAGE_VIEWS.find((x) => x.id === s)!.Component, { view, hidden, locked: true, reducedMotion: true }))).join('\n')
            + html(createElement(MetricsPanel, { view, hidden }));
          for (const q of qs) for (const leak of q.leaks) expect(shut, `${q.id}/${v.id}/${pos}: «${leak}»`).not.toContain(leak);
        }
      }
    }
  });
});
