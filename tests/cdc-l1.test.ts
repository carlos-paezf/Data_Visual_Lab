import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { STAGE_VIEWS } from '../src/simulations/change-data-capture/components/views';
import { chapterById, stagesOf, variantsOf } from '../src/simulations/change-data-capture/content/chapters';
import { CH3_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch03';
import { CH4_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch04';
import { CH5_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch05';
import { CH9_VARIANTS } from '../src/simulations/change-data-capture/content/chapters/ch09';
import { fmtDiff, fmtInt } from '../src/simulations/change-data-capture/content/format';
import { concealedKeys, questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { metricsAt, SCRIPTS, stateAt } from '../src/simulations/change-data-capture/domain';
import { activeLines, ALL_CODE_REFS, DISCLAIMER, LISTINGS, listingOf } from '../src/simulations/change-data-capture/domain/code';
import { l1Code } from '../src/simulations/change-data-capture/domain/code/l1';
import { loadTraces, publicationPhase } from '../src/simulations/change-data-capture/domain/l1-fullload';
import { cursorSetupOf, originChips, queryTraces } from '../src/simulations/change-data-capture/domain/l1-incremental';
import { captureOutcome, changeRows, deleteRecords } from '../src/simulations/change-data-capture/domain/l1-mechanisms';
import { expectedAt, runVariant, type CdcRun } from '../src/simulations/change-data-capture/state/scenario';
import { viewAt } from '../src/simulations/change-data-capture/state/view';
import type { Facts, StrategyFacts } from '../src/simulations/change-data-capture/content/chapters/common';
import type { Run } from '../src/simulations/change-data-capture/domain';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const NONE = new Set<string>();
const CHAPTERS = [3, 4, 5, 9] as const;
const VARIANTS = { 3: CH3_VARIANTS, 4: CH4_VARIANTS, 5: CH5_VARIANTS, 9: CH9_VARIANTS } as const;
const by = (cr: CdcRun, id: string): Run => (cr.strategies.find((s) => s.spec.id === id) as CdcRun['strategies'][number]).run;
const fact = (f: Facts, id: string): StrategyFacts => f.strategies.find((s) => s.id === id) as StrategyFacts;
const v = (list: readonly { id: string }[], id: string) => list.find((x) => x.id === id) as (typeof list)[number] & Parameters<typeof runVariant>[0];
const run = (list: readonly { id: string }[], id: string) => runVariant(v(list, id));
const last = (r: Run) => r.operations.length;
const targetRows = (r: Run) => stateAt(r, last(r)).target.rows;
const keysOf = (f: StrategyFacts, s: 'missing' | 'extra' | 'different' | 'duplicate') => [...(f.keysByStatus[s] ?? [])];
const metric = (cr: CdcRun, id: string, mid: string) => { const r = by(cr, id); return metricsAt(r, last(r), expectedAt(cr.script, r.cut.at)).find((m) => m.id === mid)?.value ?? null; };

describe('L1: capítulos 3, 4, 5 y 9 completos', () => {
  it('están disponibles, con objetivo, variantes justificadas, notas, limitaciones, guía y al menos dos preguntas con evidencia y candado', () => {
    for (const id of CHAPTERS) {
      const c = chapterById(id);
      expect(c.status, `cap. ${id}`).toBe('available');
      expect(c.objective.length).toBeGreaterThan(40);
      expect(c.guide?.trim()).toBeTruthy();
      expect(c.intro?.length ?? 0).toBeGreaterThan(40);
      expect(c.notes?.length ?? 0).toBeGreaterThanOrEqual(4);
      expect(variantsOf(c).length).toBeGreaterThanOrEqual(3);
      for (const x of variantsOf(c)) expect(x.note.length, `${id}/${x.id}`).toBeGreaterThan(60);
      expect(new Set(variantsOf(c).map((x) => x.id)).size).toBe(variantsOf(c).length);
      expect(c.limitations.length).toBeGreaterThanOrEqual(4);
      const qs = questionsOf(id);
      expect(qs.length).toBeGreaterThanOrEqual(3);
      for (const x of qs) { expect(x.evidence.length).toBeGreaterThan(0); expect(x.reveals.length).toBeGreaterThan(0); expect(Array.isArray(x.leaks)).toBe(true); }
      expect(stagesOf(c)[0]).toBe({ 3: 'fullload', 4: 'incremental', 5: 'mechanisms', 9: 'deletes' }[id]);
    }
    expect(chapterById(4).limitations.join(' ')).toContain('no cierra la pérdida de las filas que confirman tarde');
    expect(chapterById(9).limitations.join(' ')).toContain('no se generaliza a sistemas incrementales que sí gestionan eliminaciones');
  });

  it('las vistas de L1 están registradas y cada variante produce un Run válido', () => {
    const ids = new Set(STAGE_VIEWS.map((x) => x.id));
    for (const id of ['fullload', 'incremental', 'mechanisms', 'deletes']) expect(ids.has(id)).toBe(true);
    for (const id of CHAPTERS) for (const x of VARIANTS[id]) for (const s of runVariant(x).strategies) expect(s.run.status, `${id}/${x.id}/${s.spec.id}`).toBe('ok');
  });

  it('la conclusión cita las cifras del motor (filas, COP y diferencias) de cada estrategia de cada variante', () => {
    for (const id of CHAPTERS) {
      const c = chapterById(id);
      for (const x of VARIANTS[id]) {
        const cr = runVariant(x);
        const text = c.conclusion(cr.facts);
        expect(text, `${id}/${x.id}`).toContain(fmtInt(cr.facts.expectedSum));
        for (const s of cr.facts.strategies) {
          expect(text, `${id}/${x.id}/${s.id} suma`).toContain(fmtInt(s.sum));
          if (s.diffCOP !== null && s.diffCOP !== 0) expect(text, `${id}/${x.id}/${s.id} diferencia`).toContain(fmtDiff(s.diffCOP));
        }
      }
    }
  });

  it('las respuestas de las preguntas citan cifras del motor', () => {
    const append = fact(run(CH3_VARIANTS, 'append').facts, 'append');
    expect(questionsOf(3).find((x) => x.id === 'q3-1')!.answer).toContain(fmtInt(append.sum));
    const ties = run(CH4_VARIANTS, 'ties').facts;
    expect(questionsOf(4).find((x) => x.id === 'q4-2')!.answer).toContain(fmtDiff(fact(ties, 'strict-ties').diffCOP ?? 0));
    const soft = run(CH9_VARIANTS, 'soft').facts;
    expect(questionsOf(9).find((x) => x.id === 'q9-2')!.answer).toContain(fmtDiff(fact(soft, 'soft-skip').diffCOP ?? 0));
  });
});

describe('L1 · capítulo 3: cada variante produce el efecto declarado', () => {
  it('reemplazo atómico: tras dos cargas el destino coincide con el origen y la publicada no cambia mientras se lee', () => {
    const cr = run(CH3_VARIANTS, 'atomic');
    const f = fact(cr.facts, 'atomic');
    expect(f.diffCOP).toBe(0);
    expect(f.rows).toBe(cr.facts.expectedRows);
    const r = by(cr, 'atomic');
    const traces = loadTraces(r, last(r));
    expect(traces).toHaveLength(2);
    expect(traces.every((t) => t.published && t.mode === 'atomic-replace')).toBe(true);
    // Durante la lectura de la segunda carga la tabla publicada es la de la primera.
    const second = traces[1];
    const mid = second.startOp + 2;
    expect(publicationPhase(r, mid)).toBe('old-intact');
    expect(Object.keys(stateAt(r, mid).target.rows)).toHaveLength(traces[0].totalRows);
  });

  it('append: claves repetidas y la eliminada permanece', () => {
    const cr = run(CH3_VARIANTS, 'append');
    const f = fact(cr.facts, 'append');
    expect(keysOf(f, 'duplicate').length).toBeGreaterThanOrEqual(2);
    expect(keysOf(f, 'extra')).toEqual(['T003']);
    expect(f.diffCOP).toBeGreaterThan(0);
    expect(publicationPhase(by(cr, 'append'), last(by(cr, 'append')))).toBe('duplicated');
    const t = targetRows(by(cr, 'append'));
    expect(t.T001).toHaveLength(2);
  });

  it('fallo: vaciar e insertar publica un estado parcial; el reemplazo atómico conserva la carga anterior', () => {
    const cr = run(CH3_VARIANTS, 'fail');
    const tr = by(cr, 'truncate'); const at = by(cr, 'atomic-fail');
    const t = loadTraces(tr, last(tr)); const a = loadTraces(at, last(at));
    expect(t[1].state).toBe('failed'); expect(t[1].failedAfter).toBe(5); expect(t[1].totalRows).toBe(cr.facts.expectedRows);
    expect(a[1].state).toBe('failed');
    expect(publicationPhase(tr, last(tr))).toBe('failed-partial');
    expect(publicationPhase(at, last(at))).toBe('failed-discarded');
    // La ventana vacía existe tras el vaciado de la segunda carga.
    const trunc = tr.operations.filter((o) => o.kind === 'truncate')[1];
    expect(publicationPhase(tr, trunc.index)).toBe('empty-window');
    expect(Object.keys(stateAt(tr, trunc.index).target.rows)).toHaveLength(0);
    expect(keysOf(fact(cr.facts, 'truncate'), 'missing')).toEqual(['T010']);
    const af = fact(cr.facts, 'atomic-fail');
    expect(keysOf(af, 'different').length).toBeGreaterThan(0);
    expect(keysOf(af, 'extra')).toEqual(['T003']);
    expect(Object.keys(targetRows(at))).toHaveLength(a[0].totalRows);
  });
});

describe('L1 · capítulo 4: cada variante produce el efecto declarado', () => {
  it('base estricta converge y cada consulta lee solo lo que supera al watermark', () => {
    const cr = run(CH4_VARIANTS, 'strict');
    expect(fact(cr.facts, 'strict').diffCOP).toBe(0);
    const q = queryTraces(by(cr, 'strict'), last(by(cr, 'strict')));
    expect(q[0].watermarkBefore).toBeNull();
    expect(q[0].rowsRead).toBe(cr.script.initial.length);
    expect(q[1].watermarkBefore).toBe(q[0].watermarkAfter);
    expect(q.reduce((n, x) => n + x.rowsRead, 0)).toBe(fact(cr.facts, 'strict').rowsRead);
  });

  it('marcas iguales: la estricta pierde T010, la inclusiva relee y el cursor compuesto desempata', () => {
    const cr = run(CH4_VARIANTS, 'ties');
    const s = fact(cr.facts, 'strict-ties'); const i = fact(cr.facts, 'inclusive'); const c = fact(cr.facts, 'composite');
    expect(keysOf(s, 'missing')).toEqual(['T010']);
    expect(i.diffCOP).toBe(0); expect(c.diffCOP).toBe(0);
    expect(s.rowsRead!).toBeLessThan(c.rowsRead!);
    expect(c.rowsRead!).toBeLessThan(i.rowsRead!);
  });

  it('marca sin actualizar: el cursor temporal pierde T002 y la secuencia no', () => {
    const cr = run(CH4_VARIANTS, 'skip');
    expect(keysOf(fact(cr.facts, 'timestamp-skip'), 'different')).toEqual(['T002']);
    expect(fact(cr.facts, 'sequence').diffCOP).toBe(0);
  });

  it('transacción larga: se pierde T007; la ventana lo recupera con más lectura y el cursor compuesto no lo recupera', () => {
    const cr = run(CH4_VARIANTS, 'long-tx');
    expect(keysOf(fact(cr.facts, 'max-seen'), 'different')).toEqual(['T007']);
    expect(fact(cr.facts, 'lookback').diffCOP).toBe(0);
    expect(fact(cr.facts, 'lookback').rowsRead!).toBeGreaterThan(fact(cr.facts, 'max-seen').rowsRead!);
    expect(keysOf(fact(cr.facts, 'composite-long'), 'different')).toEqual(['T007']);
  });

  it('la partición «se lee / no se lee» de la vista coincide con las filas que devolvió cada consulta del motor', () => {
    let checked = 0;
    for (const x of CH4_VARIANTS) {
      const cr = runVariant(x);
      for (const s of cr.strategies) {
        const r = s.run; const setup = cursorSetupOf(r)!;
        for (const op of r.operations.filter((o) => o.actor === 'extractor' && o.kind === 'query')) {
          const wm = (op.detail as { watermarkBefore: number | string | null }).watermarkBefore;
          const chips = originChips(r, cr.script, op.at, setup, wm);
          const ahead = chips.filter((c) => c.ahead).map((c) => c.key).sort();
          expect(ahead, `${x.id}/${s.spec.id}@${op.at}`).toEqual([...(op.detail as { keys: string[] }).keys].sort());
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(30);
  });

  it('la tabla ordenada incluye la escritura sin confirmar de la transacción larga', () => {
    const cr = run(CH4_VARIANTS, 'long-tx');
    const r = by(cr, 'max-seen'); const setup = cursorSetupOf(r)!;
    const chips = originChips(r, cr.script, 6000, setup, 7000);
    expect(chips.filter((c) => c.pending).map((c) => c.key)).toEqual(['T007']);
    expect(chips.some((c) => c.key === 'T007' && !c.pending)).toBe(true);
  });
});

describe('L1 · capítulo 5: mecanismos ante el DELETE y el ROLLBACK', () => {
  const cr = runVariant(CH5_VARIANTS[0]);
  it('los tres variantes comparten el mismo guion y estrategias', () => {
    for (const x of CH5_VARIANTS) expect(runVariant(x).strategies.map((s) => s.spec.id).sort()).toEqual(['log', 'polling', 'triggers']);
    for (const x of CH5_VARIANTS) expect(runVariant(x).primary.spec.id).toBe(x.primary);
    expect(CH5_VARIANTS.map((x) => x.primary)).toEqual(['polling', 'triggers', 'log']);
  });
  it('polling no ve el DELETE; triggers y log sí; la transacción abortada no llega a ninguno', () => {
    expect(keysOf(fact(cr.facts, 'polling'), 'extra')).toEqual(['T003']);
    expect(fact(cr.facts, 'triggers').diffCOP).toBe(0);
    expect(fact(cr.facts, 'log').diffCOP).toBe(0);
    const del = deleteRecords(by(cr, 'log'))[0];
    const rows = changeRows(by(cr, 'log'));
    const abortedRow = rows.find((x) => x.aborted)!;
    const at = (id: string, spec: { txId: string; key: string }) => captureOutcome(by(cr, id), last(by(cr, id)), spec).state;
    expect(at('polling', del)).toBe('unseen');
    expect(at('triggers', del)).toBe('captured');
    expect(at('log', del)).toBe('captured');
    expect(at('polling', abortedRow)).toBe('no-trace');
    expect(at('triggers', abortedRow)).toBe('no-trace');
    expect(at('log', abortedRow)).toBe('discarded');
    expect(captureOutcome(by(cr, 'log'), 0, del).state).toBe('future');
  });
  it('el trigger agrega una escritura por sentencia, también la de la transacción abortada, y el log solo lee la tabla en el snapshot (R1-01)', () => {
    const statements = by(cr, 'triggers').log.filter((x) => ['INSERT', 'UPDATE', 'DELETE'].includes(x.type)).length;
    expect(metric(cr, 'triggers', 'source.triggerWrites')).toBe(statements);
    const snapshotRows = by(cr, 'log').operations.filter((o) => o.actor === 'snapshot' && o.kind === 'row' && o.refs.eventId !== undefined).length;
    expect(snapshotRows).toBeGreaterThan(0);
    expect(metric(cr, 'log', 'transfer.rowsRead')).toBe(snapshotRows);
    expect(metric(cr, 'polling', 'source.triggerWrites')).toBeNull();
  });
  it('el DELETE confirmado queda «a la espera» hasta la siguiente lectura del polling', () => {
    const r = by(cr, 'polling'); const del = deleteRecords(r)[0];
    const commit = r.operations.find((o) => o.kind === 'commit' && o.refs.txId === del.txId)!;
    expect(captureOutcome(r, commit.index, del).state).toBe('waiting');
  });
});

describe('L1 · capítulo 9: eliminaciones', () => {
  const cr = runVariant(CH9_VARIANTS[1]);
  it('sin tratamiento deja la clave y los demás tratamientos la retiran; el borrado lógico sin updated_at falla', () => {
    const none = fact(cr.facts, 'none');
    expect(keysOf(none, 'extra')).toEqual(['T003']);
    expect(none.diffCOP).toBe(75000);
    for (const id of ['soft', 'tombstone', 'cdc']) expect(fact(cr.facts, id).diffCOP, id).toBe(0);
    expect(keysOf(fact(cr.facts, 'soft-skip'), 'extra')).toEqual(['T003']);
    expect(CH9_VARIANTS.map((x) => x.primary)).toEqual(['none', 'soft', 'tombstone', 'cdc']);
    expect(CH9_VARIANTS.map((x) => x.strategies.length)).toEqual([4, 5, 4, 4]);
    for (const x of CH9_VARIANTS) expect(runVariant(x).primary.spec.id).toBe(x.primary);
  });
  it('el cursor compuesto no cambia el resultado sin tratamiento (la fila no existe)', () => {
    const r = runVariant({ id: 'x', label: 'x', note: 'x', scriptId: 'base', strategies: [{ id: 'c', label: 'c', config: { strategy: 'incremental', cursorKind: 'composite', deleteHandling: 'none' } }] });
    expect(keysOf(fact(r.facts, 'c'), 'extra')).toEqual(['T003']);
  });
  it('la huella del DELETE se deduce del motor: marca actualizada, tombstone y registro del log', () => {
    const soft = by(cr, 'soft'); const skip = by(cr, 'soft-skip'); const tomb = by(cr, 'tombstone');
    const at = last(soft) ;
    const del = deleteRecords(soft)[0];
    const chip = (r: Run) => originChips(r, cr.script, Infinity, cursorSetupOf(r)!, stateAt(r, at).extractor.watermark).find((c) => c.key === del.key && (c.deleted || c.tombstone));
    expect(chip(soft)?.deleted).toBe(true);
    expect(chip(soft)!.updatedAt).toBeGreaterThan(cr.script.initial.find((x) => x.txn === del.key)!.updatedAt ?? 0);
    expect(chip(skip)!.updatedAt).toBe(del.beforeImporte === 0 ? 0 : cr.script.initial.find((x) => x.txn === del.key)!.updatedAt);
    expect(chip(tomb)!.tombstone).toBe(true);
  });
});

describe('L1: código ilustrativo', () => {
  it('los listados de L1 abren con el aviso y tienen identificadores de línea únicos', () => {
    for (const l of l1Code.listings ?? []) {
      expect(l.lines[0].text).toContain(DISCLAIMER);
      expect(new Set(l.lines.map((x) => x.id)).size).toBe(l.lines.length);
      expect(LISTINGS[l.kind]).toBeDefined();
      expect(l.dialect).toContain('PostgreSQL');
    }
  });
  it('cada codeRef que emiten mis escenarios resalta una línea y los de SQL, también en un listado de L1', () => {
    const refs = new Set<string>();
    for (const id of CHAPTERS) for (const x of VARIANTS[id]) for (const s of runVariant(x).strategies) for (const op of s.run.operations) refs.add(op.codeRef);
    const own = (l1Code.listings ?? []);
    for (const ref of refs) {
      expect(ALL_CODE_REFS.includes(ref), ref).toBe(true);
      const kind = listingOf(ref);
      expect(kind, ref).not.toBeNull();
      expect(activeLines(kind!, ref).length, ref).toBeGreaterThan(0);
      if (ref.startsWith('sql.') && !ref.startsWith('sql.reconcile')) expect(own.some((l) => l.lines.some((ln) => ln.refs?.includes(ref as never))), `l1 ${ref}`).toBe(true);
    }
    expect(refs.size).toBeGreaterThan(15);
  });
});

describe('L1: vistas y candado', () => {
  it('cada vista de L1 se renderiza en todas las variantes y posiciones, con y sin candado, y muestra sus identificadores', () => {
    for (const id of CHAPTERS) {
      const c = chapterById(id);
      for (const x of variantsOf(c)) {
        const total = runVariant(x).primary.run.operations.length;
        for (const pos of [0, Math.floor(total / 2), total]) {
          const view = viewAt(c, x.id, pos);
          for (const sid of stagesOf(c)) {
            const def = STAGE_VIEWS.find((d) => d.id === sid)!;
            for (const locked of [false, true]) {
              const out = html(createElement(def.Component, { view, hidden: concealedKeys(id, locked), locked, reducedMotion: locked }));
              expect(out.length, `${id}/${x.id}/${sid}/${pos}`).toBeGreaterThan(80);
            }
          }
        }
      }
    }
  }, 30_000);

  it('bajo el candado el rótulo de la variante es neutro y los veredictos no aparecen', () => {
    for (const id of CHAPTERS) {
      const c = chapterById(id);
      const x = variantsOf(c)[variantsOf(c).length - 1];
      const view = viewAt(c, x.id, runVariant(x).primary.run.operations.length);
      const def = STAGE_VIEWS.find((d) => d.id === stagesOf(c)[0])!;
      const locked = html(createElement(def.Component, { view, hidden: concealedKeys(id, true), locked: true, reducedMotion: true }));
      expect(locked).not.toContain(x.label);
      expect(locked).toContain('Variante ');
      expect(locked).not.toMatch(/divergente\(s\)/);
      const open = html(createElement(def.Component, { view, hidden: NONE, locked: false, reducedMotion: true }));
      expect(open).toContain(x.label);
    }
  });

  it('con movimiento reducido ninguna vista de L1 emite clases de animación', () => {
    for (const id of CHAPTERS) {
      const c = chapterById(id);
      const x = variantsOf(c)[0];
      const view = viewAt(c, x.id, Math.floor(runVariant(x).primary.run.operations.length / 2));
      const def = STAGE_VIEWS.find((d) => d.id === stagesOf(c)[0])!;
      expect(html(createElement(def.Component, { view, hidden: NONE, locked: false, reducedMotion: true }))).not.toContain('cdc-l1-anim');
    }
  });

  it('la vista Incremental muestra el watermark antes → después, y la de Eliminaciones la huella del DELETE', () => {
    const c4 = chapterById(4);
    const strict = variantsOf(c4)[0];
    const q2 = runVariant(strict).primary.run.operations.filter((o) => o.kind === 'query')[1];
    const view = viewAt(c4, strict.id, q2.index);
    const out = html(createElement(STAGE_VIEWS.find((d) => d.id === 'incremental')!.Component, { view, hidden: NONE, locked: false, reducedMotion: true }));
    expect(out).toContain('data-testid="inc-strict-wm"');
    expect(out).toContain(fmtInt((q2.detail as { watermarkBefore: number }).watermarkBefore));
    const c9 = chapterById(9);
    const total = runVariant(variantsOf(c9)[1]).primary.run.operations.length;
    const del = html(createElement(STAGE_VIEWS.find((d) => d.id === 'deletes')!.Component, { view: viewAt(c9, 'soft', total), hidden: NONE, locked: false, reducedMotion: true }));
    expect(del).toContain('deleted = true');
    expect(del).toContain('ventas_deleted');
    expect(del).toContain('no lo actualizó');
  });

  it('las escenas usan guiones declarados en el motor', () => {
    for (const id of CHAPTERS) for (const x of VARIANTS[id]) expect(SCRIPTS[x.scriptId]).toBeDefined();
  });
});
