import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { STAGE_VIEWS } from '../src/simulations/change-data-capture/components/views';
import { MetricsPanel } from '../src/simulations/change-data-capture/components/MetricsPanel';
import { chapterById, stagesOf, variantsOf } from '../src/simulations/change-data-capture/content/chapters';
import { ch10 } from '../src/simulations/change-data-capture/content/chapters/ch10';
import { ch11 } from '../src/simulations/change-data-capture/content/chapters/ch11';
import { ch12 } from '../src/simulations/change-data-capture/content/chapters/ch12';
import { concealedKeys, ELEMENT_KEYS, questionsOf } from '../src/simulations/change-data-capture/content/questions';
import { DISCLAIMER, LISTINGS } from '../src/simulations/change-data-capture/domain/code';
import { CODE_REFS, consumerLog, SCRIPTS } from '../src/simulations/change-data-capture/domain';
import { boundaryAt } from '../src/simulations/change-data-capture/domain/l3-boundary';
import { checkpointAt, recoveryAt } from '../src/simulations/change-data-capture/domain/l3-checkpoint';
import { summarize, type RunSummary } from '../src/simulations/change-data-capture/domain/l3-facts';
import { cmpVer, orderingAt } from '../src/simulations/change-data-capture/domain/l3-order';
import { runVariant } from '../src/simulations/change-data-capture/state/scenario';
import { viewAt } from '../src/simulations/change-data-capture/state/view';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const CHAPTERS = [ch10, ch11, ch12];

const sumOf = (chapter: number, variant: string, strategy: string): RunSummary => {
  const v = variantsOf(chapterById(chapter)).find((x) => x.id === variant)!;
  return summarize(runVariant(v).strategies.find((s) => s.spec.id === `${variant}:${strategy}`)!.run);
};
const diffOf = (chapter: number, variant: string, strategy: string): number => {
  const v = variantsOf(chapterById(chapter)).find((x) => x.id === variant)!;
  return runVariant(v).facts.strategies.find((s) => s.id === `${variant}:${strategy}`)!.diffCOP ?? 0;
};
const runOf = (chapter: number, variant: string, strategy: string) => {
  const v = variantsOf(chapterById(chapter)).find((x) => x.id === variant)!;
  return runVariant(v).strategies.find((s) => s.spec.id === `${variant}:${strategy}`)!.run;
};

describe('CDC L3: capítulos 10 a 12 disponibles', () => {
  it('están disponibles con variantes justificadas, vistas registradas, limitaciones y al menos dos preguntas con evidencia, revelaciones y fugas', () => {
    const views = new Set(STAGE_VIEWS.map((v) => v.id));
    for (const m of CHAPTERS) {
      const c = m.chapter;
      expect(c.status).toBe('available');
      expect(c.guide?.trim()).toBeTruthy();
      expect(c.limitations.length).toBeGreaterThan(0);
      expect(c.notes?.length).toBeGreaterThan(0);
      for (const s of stagesOf(c)) expect(views.has(s), `${c.id}/${s}`).toBe(true);
      for (const v of variantsOf(c)) {
        expect(v.note.length, `${c.id}/${v.id}`).toBeGreaterThan(40);
        expect(runVariant(v).primary.run.status).toBe('ok');
      }
      expect(c.conclusion(runVariant(variantsOf(c)[0]).facts).length).toBeGreaterThan(40);
      const qs = questionsOf(c.id);
      expect(qs.length).toBeGreaterThanOrEqual(3);
      for (const x of qs) {
        expect(x.evidence.length, x.id).toBeGreaterThan(0);
        expect(x.reveals.length, x.id).toBeGreaterThan(0);
        expect(x.leaks.length, x.id).toBeGreaterThan(0);
        for (const k of [...x.evidence, ...x.reveals]) expect(ELEMENT_KEYS[k], `${x.id}: clave ${k}`).toBeDefined();
      }
    }
    expect(ch10.chapter.stage).toBe('order');
    expect(ch11.chapter.stage).toBe('checkpoint');
    expect(ch12.chapter.stage).toBe('boundary');
  });

  it('cada variante tiene su propio identificador de estrategias y las cifras de la conclusión salen del motor', () => {
    for (const m of CHAPTERS) {
      for (const v of variantsOf(m.chapter)) {
        const facts = runVariant(v).facts;
        for (const s of v.strategies) expect(s.id.startsWith(`${v.id}:`), s.id).toBe(true);
        const text = m.chapter.conclusion(facts);
        expect(text, `${m.chapter.id}/${v.id}`).not.toMatch(/undefined|NaN|\[object/);
        expect(text).toContain(facts.expectedRows.toString());
      }
    }
  });

  it('terminología: «efectivamente una vez»; «exactamente una vez» solo aparece negado y entre comillas', () => {
    const all = CHAPTERS.flatMap((m) => [m.chapter.intro ?? '', ...m.chapter.limitations, ...(m.chapter.notes ?? []), ...m.questions.flatMap((x) => [x.answer, x.why, x.prompt])]).join('\n');
    expect(all).toContain('efectivamente una vez');
    for (const hit of all.matchAll(/exactamente una vez/gi)) {
      const around = all.slice(Math.max(0, hit.index - 40), hit.index + 30);
      expect(around, around).toMatch(/«exactamente una vez»/);
    }
    expect(ch11.chapter.limitations.join(' ')).toMatch(/deduplicación.*idempotencia.*semántica de entrega.*garantía de procesamiento/s);
    expect(ch11.chapter.limitations.join(' ')).toMatch(/offset o checkpoint confirmado no garantiza por sí mismo un efecto único/);
    expect(ch12.chapter.limitations.join(' ')).toMatch(/no todo sistema CDC conserva los límites transaccionales/);
  });
});

describe('CDC L3: ordenamiento (capítulo 10)', () => {
  it('en orden, ambas políticas coinciden con el origen y la llegada es el orden lógico', () => {
    for (const s of ['ver', 'blind']) {
      expect(diffOf(10, 'in-order', s)).toBe(0);
      expect(sumOf(10, 'in-order', s).arrivalsLate).toBe(0);
    }
    const run = runOf(10, 'in-order', 'ver');
    const ord = orderingAt(run, run.operations.length);
    expect(ord.arrivalOffsets).toEqual(ord.logicalOffsets);
  });

  it('entrega duplicada: la versionada la descarta, la ciega escribe de más sin dañar y append duplica el efecto', () => {
    const v = sumOf(10, 'duplicate', 'ver');
    const b = sumOf(10, 'duplicate', 'blind');
    const a = sumOf(10, 'duplicate', 'append');
    expect(v.discardedDuplicate).toBe(1);
    expect(v.copies.T008).toBe(1);
    expect(v.repeatedEffects).toBe(0);
    expect(b.copies.T008).toBe(1);
    expect(b.repeatedEffects).toBe(1);
    expect(diffOf(10, 'duplicate', 'blind')).toBe(0);
    expect(a.copies.T008).toBe(2);
    expect(a.repeatedEffects).toBe(1);
    expect(diffOf(10, 'duplicate', 'append')).not.toBe(0);
  });

  it('desorden: la ciega retrocede T002 (incidente 7) y la versionada coincide con el origen; la llegada difiere del orden lógico', () => {
    const v = sumOf(10, 'reorder', 'ver');
    const b = sumOf(10, 'reorder', 'blind');
    expect(v.value.T002).toBe(72000);
    expect(b.value.T002).toBe(65000);
    expect(diffOf(10, 'reorder', 'ver')).toBe(0);
    expect(diffOf(10, 'reorder', 'blind')).toBe(-7000);
    expect(v.discardedStale).toBe(1);
    const run = runOf(10, 'reorder', 'ver');
    const ord = orderingAt(run, run.operations.length);
    expect(ord.arrivalOffsets).not.toEqual(ord.logicalOffsets);
    const t = ord.tracks.find((x) => x.key === 'T002')!;
    expect(t.byArrival).toBe(65000);
    expect(t.byVersion).toBe(72000);
    expect(t.diverges).toBe(true);
    expect(t.arrivals.filter((a) => a.late)).toHaveLength(1);
  });

  it('marcas iguales: dos transacciones con el mismo updated_at se distinguen por versión y el estado converge', () => {
    const run = runOf(10, 'ties', 'blind');
    const ord = orderingAt(run, run.operations.length);
    const a = ord.arrivals.find((x) => x.key === 'T008')!;
    const b = ord.arrivals.find((x) => x.key === 'T010')!;
    expect(a.updatedAt).not.toBeNull();
    expect(a.updatedAt).toBe(b.updatedAt);
    expect(a.tied && b.tied).toBe(true);
    expect(cmpVer(a.version, b.version)).toBeLessThan(0);
    expect(a.n).toBeGreaterThan(b.n);
    expect(diffOf(10, 'ties', 'ver')).toBe(0);
    expect(diffOf(10, 'ties', 'blind')).toBe(0);
  });

  it('borrado, reinserción y evento tardío: sin marcador la clave resucita (incidente 17)', () => {
    expect(sumOf(10, 'reinsert', 'blind').value.T003).toBe(80000);
    expect(diffOf(10, 'reinsert', 'blind')).toBe(80000);
    expect(sumOf(10, 'reinsert', 'ver').copies.T003).toBeUndefined();
    expect(diffOf(10, 'reinsert', 'ver')).toBe(0);
    expect(sumOf(10, 'reinsert', 'ver').discardedStale).toBe(1);
  });

  it('la decisión por llegada es coherente con el registro del consumidor y la ordenación es función pura de (ejecución, posición)', () => {
    const run = runOf(10, 'reorder', 'ver');
    for (const k of [0, 10, 40, 50, run.operations.length]) {
      expect(JSON.stringify(orderingAt(run, k))).toBe(JSON.stringify(orderingAt(run, k)));
    }
    const end = orderingAt(run, run.operations.length);
    const log = consumerLog(run, run.operations.length);
    expect(end.arrivals.filter((a) => a.decision === 'apply')).toHaveLength(log.filter((e) => e.outcome === 'applied').length);
    expect(end.arrivals.filter((a) => a.decision === 'stale')).toHaveLength(log.filter((e) => e.outcome === 'skipped-stale').length);
  });
});

describe('CDC L3: checkpoints e idempotencia (capítulo 11)', () => {
  it('fallo tras persistir: append repite el efecto; la versionada y el checkpoint en el mismo commit, no', () => {
    expect(sumOf(11, 'after-persist', 'append').repeatedEffects).toBe(1);
    expect(sumOf(11, 'after-persist', 'append').copies.T002).toBe(3);
    expect(sumOf(11, 'after-persist', 'ver').repeatedEffects).toBe(0);
    expect(sumOf(11, 'after-persist', 'ver').discardedDuplicate).toBe(1);
    expect(sumOf(11, 'after-persist', 'same').repeatedEffects).toBe(0);
    expect(sumOf(11, 'after-persist', 'same').redeliveries).toBe(0);
    expect(diffOf(11, 'after-persist', 'ver')).toBe(0);
  });

  it('checkpoint prematuro: el offset acreditado no tiene efecto y el destino pierde el evento (incidente 11)', () => {
    const e = sumOf(11, 'before-commit', 'early');
    expect(e.creditedWithoutEffect).toEqual([6]);
    expect(e.value.T002).toBe(50000);
    expect(diffOf(11, 'before-commit', 'early')).toBe(-15000);
    expect(e.redeliveries).toBe(0);
    expect(sumOf(11, 'before-commit', 'late').creditedWithoutEffect).toEqual([]);
    expect(diffOf(11, 'before-commit', 'late')).toBe(0);
    const run = runOf(11, 'before-commit', 'early');
    const f = checkpointAt(run, run.operations.length);
    expect(f.consumerOffset).toBe(9);
    expect(f.creditedWithoutEffect.map((c) => c.offset)).toEqual([6]);
    expect(f.cells.find((c) => c.offset === 6)!.state).toBe('no-effect');
  });

  it('fallo antes de persistir: se reentrega y no se pierde nada (incidente 9)', () => {
    for (const s of ['late', 'same']) {
      expect(diffOf(11, 'before-persist', s)).toBe(0);
      expect(sumOf(11, 'before-persist', s).creditedWithoutEffect).toEqual([]);
    }
    expect(sumOf(11, 'before-persist', 'late').redeliveries).toBe(1);
  });

  it('reinicio del conector: eventId no reconoce la re-captura; posición y versión sí (incidente 19)', () => {
    expect(sumOf(11, 'restart', 'event-id').repeatedEffects).toBe(3);
    expect(sumOf(11, 'restart', 'position').repeatedEffects).toBe(0);
    expect(sumOf(11, 'restart', 'position').discardedDuplicate).toBe(3);
    expect(sumOf(11, 'restart', 'ver').repeatedEffects).toBe(0);
    expect(diffOf(11, 'restart', 'ver')).toBe(0);
    expect(diffOf(11, 'restart', 'event-id')).toBeGreaterThan(0);
  });

  it('el checkpoint muestra posición leída, aplicada, confirmada, restartLsn y offset coherentes con el estado', () => {
    const run = runOf(11, 'after-persist', 'ver');
    const f = checkpointAt(run, run.operations.length);
    expect(f.readLsn).toBe(13);
    expect(f.confirmedCommitLsn).toBe(13);
    expect(f.restartLsn).toBe(14);
    expect(f.appliedCommitLsn).toBe(13);
    expect(f.consumerOffset).toBe(9);
    expect(f.appliedOffset).toBe(9);
    expect(f.crashes).toBe(1);
  });

  it('la línea de tiempo no adelanta lo futuro, crece de forma monótona y ordena fallo, reintento, reentrega y confirmación', () => {
    const run = runOf(11, 'after-persist', 'ver');
    let prev = 0;
    for (let k = 0; k <= run.operations.length; k++) {
      const items = recoveryAt(run, k);
      expect(items.length).toBeGreaterThanOrEqual(prev);
      for (const i of items) expect(i.opIndex).toBeLessThanOrEqual(k);
      prev = items.length;
    }
    const phases = recoveryAt(run, run.operations.length).map((i) => i.phase);
    const idx = (p: string) => phases.indexOf(p as never);
    expect(idx('failure')).toBeGreaterThanOrEqual(0);
    expect(idx('failure')).toBeLessThan(idx('retry'));
    expect(idx('retry')).toBeLessThan(idx('redelivery'));
    expect(phases).toContain('discard');
    expect(phases[phases.length - 1]).toBe('confirmation');
    expect(recoveryAt(runOf(10, 'in-order', 'ver'), runOf(10, 'in-order', 'ver').operations.length)).toEqual([]);
    expect(recoveryAt(runOf(11, 'restart', 'event-id'), 200).some((i) => i.phase === 'restart')).toBe(true);
    expect(recoveryAt(runOf(11, 'restart', 'event-id'), 200).some((i) => i.phase === 'recapture')).toBe(true);
  });
});

describe('CDC L3: atomicidad (capítulo 12)', () => {
  it('un commit por evento deja C104 a medias entre dos commits; atomic, no (incidente 12)', () => {
    expect(sumOf(12, 'atomic', 'per-event').partialLabels).toEqual(['C104 1/2']);
    expect(sumOf(12, 'atomic', 'atomic').partialCommits).toBe(0);
    expect(sumOf(12, 'atomic', 'per-event').targetCommits).toBe(sumOf(12, 'atomic', 'atomic').targetCommits + 1);
    expect(diffOf(12, 'atomic', 'per-event')).toBe(0);
    const run = runOf(12, 'atomic', 'per-event');
    const mid = run.operations.find((o) => o.actor === 'target' && o.kind === 'commit' && (o.detail?.offsets as number[])[0] === 8)!;
    const b = boundaryAt(run, mid.index);
    expect(b.partial.map((t) => `${t.txId} ${t.applied}/${t.size}`)).toEqual(['C104 1/2']);
    expect(boundaryAt(run, run.operations.length).partial).toEqual([]);
  });

  it('con fallo entre las sentencias de C104, el estado parcial dura hasta la reentrega y atomic no lo expone', () => {
    const run = runOf(12, 'crash-between', 'per-event');
    const crash = run.operations.find((o) => o.actor === 'consumer' && o.kind === 'crash')!;
    const at = boundaryAt(run, crash.index);
    expect(at.partial).toHaveLength(1);
    expect(at.txs.find((t) => t.txId === 'C104')!.events.map((e) => e.state)).toEqual(['applied', 'interrupted']);
    expect(boundaryAt(run, run.operations.length).partial).toHaveLength(0);
    expect(sumOf(12, 'crash-between', 'atomic').partialCommits).toBe(0);
    expect(diffOf(12, 'crash-between', 'per-event')).toBe(0);
    expect(diffOf(12, 'crash-between', 'atomic')).toBe(0);
  });

  it('el checkpoint en el mismo commit evita la reentrega tras un fallo posterior al commit', () => {
    expect(sumOf(12, 'same-transaction', 'same').redeliveries).toBe(0);
    expect(sumOf(12, 'same-transaction', 'after').redeliveries).toBe(2);
    expect(sumOf(12, 'same-transaction', 'after').discardedDuplicate).toBe(2);
    expect(boundaryAt(runOf(12, 'same-transaction', 'same'), 1000).checkpointInCommit).toBe(true);
  });

  it('el checkpoint antes del commit pierde C104 completa y no se corrige solo (incidente 11)', () => {
    const e = sumOf(12, 'checkpoint-early', 'early');
    expect(e.creditedWithoutEffect).toEqual([8, 9]);
    expect(diffOf(12, 'checkpoint-early', 'early')).toBe(-50000);
    expect(e.partialCommits).toBe(0);
    expect(diffOf(12, 'checkpoint-early', 'late')).toBe(0);
  });
});

describe('CDC L3: vistas y candado', () => {
  const defOf = (id: string) => STAGE_VIEWS.find((x) => x.id === id)!;
  const renderStage = (c: number, v: string, pos: number, id: string, locked: boolean) => {
    const chapter = chapterById(c);
    const view = viewAt(chapter, v, pos);
    return html(createElement(defOf(id).Component, { view, hidden: concealedKeys(c, locked), locked, reducedMotion: true }))
      + (locked ? html(createElement(MetricsPanel, { view, hidden: concealedKeys(c, locked) })) : '');
  };

  it('las cuatro vistas están registradas con identificador único y se renderizan en todas las variantes y posiciones, con y sin candado', () => {
    for (const id of ['order', 'checkpoint', 'recovery', 'boundary']) expect(STAGE_VIEWS.filter((v) => v.id === id)).toHaveLength(1);
    for (const m of CHAPTERS) {
      for (const v of variantsOf(m.chapter)) {
        const total = runVariant(v).primary.run.operations.length;
        for (const pos of [0, 1, Math.floor(total / 2), total - 3, total]) {
          for (const id of stagesOf(m.chapter)) {
            for (const locked of [false, true]) expect(renderStage(m.chapter.id, v.id, pos, id, locked).length, `${m.chapter.id}/${v.id}/${id}/${pos}`).toBeGreaterThan(50);
          }
        }
      }
    }
}, 60000);

  it('bajo el candado ninguna vista ni métrica deja ver la respuesta (leaks) y al menos una variante la muestra sin candado', () => {
    for (const m of CHAPTERS) {
      const c = m.chapter;
      for (const qn of questionsOf(c.id)) {
        let shownOpen = false;
        for (const v of variantsOf(c)) {
          const total = runVariant(v).primary.run.operations.length;
          for (const pos of [0, Math.floor(total / 2), total - 3, total]) {
            for (const id of stagesOf(c)) {
              const shut = renderStage(c.id, v.id, pos, id, true);
              for (const leak of qn.leaks) expect(shut, `${qn.id}/${v.id}/${id}/${pos}: «${leak}» bajo candado`).not.toContain(leak);
              if (pos === total) { const open = renderStage(c.id, v.id, pos, id, false); if (qn.leaks.some((l) => open.includes(l))) shownOpen = true; }
            }
          }
        }
        expect(shownOpen, `${qn.id}: sus fugas deben aparecer sin candado en alguna variante`).toBe(true);
      }
    }
}, 60000);

  it('el rótulo de variante bajo el candado es neutro y los tres capítulos usan sus vistas especializadas', () => {
    const view = viewAt(chapterById(11), 'before-commit', 5);
    const shut = html(createElement(defOf('checkpoint').Component, { view, hidden: concealedKeys(11, true), locked: true, reducedMotion: true }));
    expect(shut).toContain('Variante B');
    expect(shut).not.toContain('Checkpoint antes del commit (incidente 11)');
  });

  it('las vistas respetan el candado: con el resultado oculto no aparece la decisión ni el estado parcial', () => {
    const t = (id: string, c: number, v: string) => { const total = runVariant(variantsOf(chapterById(c)).find((x) => x.id === v)!).primary.run.operations.length; return renderStage(c, v, total, id, true); };
    expect(t('order', 10, 'reorder')).not.toMatch(/descartar:|✓ aplicar|llegó después de una versión|la llegada difiere|≠/);
    expect(t('boundary', 12, 'crash-between')).not.toMatch(/⚠|parcial|temporalmente/);
    expect(t('checkpoint', 11, 'before-commit')).not.toMatch(/prematuro|sin efecto en el destino/);
    const open = renderStage(10, 'reorder', runVariant(variantsOf(chapterById(10)).find((x) => x.id === 'reorder')!).primary.run.operations.length, 'order', false);
    expect(open).toMatch(/descartar: llegó una versión posterior antes/);
    expect(open).toMatch(/la llegada difiere de la versión/);
  });
});

describe('CDC L3: código ilustrativo', () => {
  it('los listados de L3 abren con el aviso, tienen líneas con id único y solo citan codeRef del motor', () => {
    const own = ['l3-order', 'l3-upsert', 'l3-tx'];
    for (const k of own) {
      const l = LISTINGS[k];
      expect(l, k).toBeDefined();
      expect(l.lines[0].text).toContain(DISCLAIMER);
      expect(new Set(l.lines.map((x) => x.id)).size).toBe(l.lines.length);
      for (const line of l.lines) for (const r of line.refs ?? []) expect(Object.keys(CODE_REFS), `${k}/${line.id}`).toContain(r);
      expect(l.lines.some((x) => (x.refs ?? []).length > 0)).toBe(true);
    }
    expect(LISTINGS['l3-upsert'].dialect).toContain('PostgreSQL');
    expect(LISTINGS['l3-upsert'].lines.map((x) => x.text).join('\n')).toMatch(/ON CONFLICT \(txn\) DO UPDATE[\s\S]*WHERE \(EXCLUDED\.ver_commit_lsn, EXCLUDED\.ver_seq\) > \(v\.ver_commit_lsn, v\.ver_seq\)/);
    expect(LISTINGS['l3-tx'].lines.map((x) => x.text).join('\n')).toMatch(/same-transaction/);
  });

  it('los guiones usados existen', () => {
    for (const m of CHAPTERS) for (const v of variantsOf(m.chapter)) expect(SCRIPTS[v.scriptId]).toBeDefined();
  });
});
