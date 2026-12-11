/**
 * Incremento D (agente D3): capítulos 12 a 15 y vistas `audit`, `impact` e `indicators`.
 *  - formato de las preguntas, candado (leaks) y barrido de LEAK_PATTERNS;
 *  - I16: las vistas no recalculan; I7: reevaluar con lo guardado reproduce; I8: el registro no guarda literales;
 *  - cadena íntegra, estado al detectar derivado frente a una ejecución independiente, métricas nulas con motivo.
 */
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { LEAK_PATTERNS, runScenario } from '../src/simulations/data-governance/domain';
import { CHAPTERS } from '../src/simulations/data-governance/content/chapters';
import { ELEMENT_KEYS, concealedKeys, questionsOf, resolveQuestion } from '../src/simulations/data-governance/content/questions';
import { VARIANT_REF } from '../src/simulations/data-governance/content/variants';
import { ChapterClosing } from '../src/simulations/data-governance/components/ChapterClosing';
import { NarrativeCard } from '../src/simulations/data-governance/components/NarrativeCard';
import { Explain, History } from '../src/simulations/data-governance/components/SidePanel';
import { AuditView } from '../src/simulations/data-governance/components/views/AuditView';
import { ImpactView } from '../src/simulations/data-governance/components/views/ImpactView';
import { IndicatorsView } from '../src/simulations/data-governance/components/views/IndicatorsView';
import { PHASE_COUNT } from '../src/simulations/data-governance/state/model';
import { auditModel, chainText, reevaluate } from '../src/simulations/data-governance/state/models/audit';
import { indicatorsModel } from '../src/simulations/data-governance/state/models/indicators';
import { runExecutions, runFor, scenarioEvents } from '../src/simulations/data-governance/state/run';
import { buildView } from '../src/simulations/data-governance/state/view';
import { runScript } from '../src/simulations/data-governance/state/script';
import { CH15_BASELINE, CH15_SCRIPT } from '../src/simulations/data-governance/content/chapters/ch15.script';
import { renderLive, textOf } from './dg-c-render';

const IDS = [12, 13, 14, 15] as const;
const NONE: ReadonlySet<string> = new Set();
const visibleText = (q: ReturnType<typeof questionsOf>[number]) => [q.prompt, q.context, q.demo].join('\n');

describe.each(IDS)('capítulo %i', (id) => {
  const chapter = CHAPTERS.find((c) => c.id === id)!;
  const qs = questionsOf(id);
  const LOCKED = concealedKeys(id, true);

  it('existe, con 3 a 5 variantes y como máximo 2 términos núcleo', () => {
    expect(chapter).toBeTruthy();
    expect(chapter.variants.length).toBeGreaterThanOrEqual(3);
    expect(chapter.variants.length).toBeLessThanOrEqual(5);
    expect(chapter.terms.core.length).toBeLessThanOrEqual(2);
    for (const v of chapter.variants) expect(v.note.length).toBeGreaterThan(30);
  });

  it('tiene de 3 a 5 preguntas completas, con claves existentes y sin solaparse evidencia y reveals', () => {
    expect(qs.length).toBeGreaterThanOrEqual(3);
    expect(qs.length).toBeLessThanOrEqual(5);
    for (const q of qs) {
      for (const f of ['prompt', 'objective', 'context', 'demo', 'answer', 'why'] as const) expect(q[f].trim().length, `${q.id}.${f}`).toBeGreaterThan(10);
      expect(q.misconceptions.length).toBeGreaterThan(0);
      for (const k of [...q.evidence, ...q.reveals]) expect(ELEMENT_KEYS[k], `${q.id}: ${k}`).toBeTruthy();
      expect(q.reveals.filter((k) => q.evidence.includes(k)), q.id).toEqual([]);
      for (const m of [q.prompt, q.context, q.demo, q.answer, q.why].join('\n').matchAll(new RegExp(VARIANT_REF.source, 'g'))) expect(chapter.variants.some((v) => v.id === m[1])).toBe(true);
    }
    expect(concealedKeys(id, false).size).toBe(0);
  });

  it('los leaks son cortos, no numéricos y no aparecen en el enunciado, el contexto ni la demostración', () => {
    for (const q of qs) {
      expect(q.leaks.length, q.id).toBeGreaterThan(0);
      for (const leak of q.leaks) {
        expect(leak.length, `${q.id}: ${leak}`).toBeLessThanOrEqual(40);
        expect(leak).not.toMatch(/^\d+([.,]\d+)?$/);
        for (const locked of [false, true]) expect(visibleText(resolveQuestion(q, locked)), `${q.id}: «${leak}»`).not.toContain(leak);
      }
    }
  });

  it('el guion se ejecuta una sola vez y cada variante construye su vista', () => {
    const a = runFor(chapter.variants[0].scenario);
    const before = runExecutions();
    for (const v of chapter.variants) for (let p = 0; p <= PHASE_COUNT; p++) buildView(id, v.id, p);
    expect(runFor(chapter.variants[0].scenario)).toBe(a);
    expect(runExecutions()).toBe(before);
  });

  it('el cierre y las limitaciones declaran políticas ficticias y no afirman cumplimiento legal', () => {
    const text = [chapter.intro, ...(chapter.limitations ?? [])].join('\n').toLowerCase();
    expect(text).toMatch(/ficticia/);
    expect(text).not.toMatch(/cumple (con )?(la )?(ley|gdpr|rgpd|iso)/);
    const view = buildView(id, chapter.variants[0].id, PHASE_COUNT);
    expect(textOf(renderLive(createElement(ChapterClosing, { view, hidden: NONE, locked: false })))).toContain('Conclusión');
  });

  it('bajo el candado ningún leak aparece en las superficies de las vistas ni en las compartidas, en ninguna variante', () => {
    const views = chapter.stages.map((s) => ({ audit: AuditView, impact: ImpactView, indicators: IndicatorsView } as Record<string, typeof AuditView>)[s]).filter(Boolean);
    for (const v of chapter.variants) {
      for (const p of [0, PHASE_COUNT]) {
        const view = buildView(id, v.id, p);
        const props = { view, hidden: LOCKED, locked: true, reducedMotion: true };
        const text = [
          ...views.map((V) => renderLive(createElement(V, props))),
          renderLive(createElement(NarrativeCard, { view, hidden: LOCKED, locked: true })),
          renderLive(createElement(ChapterClosing, { view, hidden: LOCKED, locked: true })),
          renderLive(createElement(Explain, { view, hidden: LOCKED, locked: true })),
          renderLive(createElement(History, { view, hidden: LOCKED })),
        ].map(textOf).join('\n');
        for (const q of qs) for (const leak of q.leaks) expect(text, `${q.id} · ${v.id} · fase ${p}: «${leak}»`).not.toContain(leak);
      }
    }
  });
});

describe('vistas: ningún patrón de fuga en ninguna variante, con y sin candado (I3, I8)', () => {
  it('LEAK_PATTERNS no coincide con el texto de audit, impact e indicators', () => {
    for (const id of IDS) {
      const chapter = CHAPTERS.find((c) => c.id === id)!;
      for (const hidden of [NONE, concealedKeys(id, true)]) {
        for (const v of chapter.variants) {
          const view = buildView(id, v.id, PHASE_COUNT);
          const props = { view, hidden, locked: hidden.size > 0, reducedMotion: true };
          const html = [AuditView, ImpactView, IndicatorsView].map((V) => renderLive(createElement(V, props))).join('\n');
          for (const pat of LEAK_PATTERNS) expect(textOf(html), `${id}/${v.id}: ${String(pat)}`).not.toMatch(pat);
        }
      }
    }
  });
});

describe('auditoría (capítulo 13)', () => {
  const run = runFor('ch13');
  const a = auditModel(run, 'M03');

  it('la cadena final se verifica y los registros reprocesados van al final con su pepSeq original', () => {
    expect(a.final.verification.ok).toBe(true);
    expect(a.final.gaps).toEqual([]);
    const tail = a.final.rows.slice(-a.reprocessed.length);
    expect(tail.map((r) => r.seq)).toEqual([...a.reprocessed]);
    expect(tail.every((r) => r.reprocessed)).toBe(true);
  });

  it('el estado al detectar tiene huecos y hallazgos, y coincide con una ejecución independiente que se detiene antes de la recuperación', () => {
    expect(a.detected).not.toBeNull();
    expect(a.detected!.findings.length).toBeGreaterThan(0);
    expect(a.detected!.gaps.length).toBeGreaterThan(0);
    const events = scenarioEvents('ch13').filter((e) => !(e.kind === 'incident' && !e.active));
    const without = runScenario({ events, incidents: ['missing-audit-evidence'] });
    expect(without.audit.records.map((r) => r.requestId)).toEqual(a.detected!.rows.map((r) => r.requestId));
    expect(without.reconciliation.map((r) => [r.kind, r.requestId])).toEqual(a.detected!.findings.map((f) => [f.kind, f.requestId]));
  });

  it('I7: reevaluar con lo guardado reproduce cada decisión, y el registro no guarda literales (I8)', () => {
    for (const r of run.audit.records) {
      const ev = reevaluate(run, r.requestId);
      expect(ev?.reproduces, r.requestId).toBe(true);
    }
    expect(chainText(a)).not.toMatch(/"literal:[^s]|=literal:str\s*[\w']/);
    for (const r of run.audit.records) expect(JSON.stringify(r)).not.toContain('@');
  });
});

describe('indicadores (capítulo 15)', () => {
  const run = runScript(CH15_SCRIPT);
  const base = runScript(CH15_BASELINE);
  const m = indicatorsModel(run, base);

  it('el incidente 1 añade cuádruplas alcanzables y el índice cambia de forma coherente con la métrica', () => {
    expect(m.privilege.baseline).not.toBeNull();
    expect(m.privilege.addedReachable!).toBeGreaterThan(0);
    expect(m.privilege.coherent).toBe(true);
    expect(m.privilege.excess.length).toBeGreaterThan(0);
  });

  it('cada métrica trae definición y límites, y un valor nulo explica el motivo (no es cero)', () => {
    for (const g of m.groups) for (const x of g.metrics) {
      expect(x.definition.length, x.id).toBeGreaterThan(20);
      expect(x.limits.length, x.id).toBeGreaterThan(10);
      if (x.value === null) expect(x.nullExplanation, x.id).toBeTruthy();
    }
    const empty = indicatorsModel(runScenario({ events: [] }), null);
    expect(empty.nulls.length).toBeGreaterThan(0);
    for (const n of empty.nulls) expect(n.nullExplanation?.length ?? 0).toBeGreaterThan(10);
  });
});

describe('calidad (capítulo 12)', () => {
  it('la puerta cierra con la calidad rechazada y abre con la aprobada, y la nota de madurez es solo concepto', () => {
    const run = runFor('ch12');
    expect(run.requests['M28-rechazada'].decision.outcome).toBe('DENY');
    expect(run.requests['M28-aprobada'].decision.outcome).not.toBe('DENY');
    const html = textOf(renderLive(createElement(IndicatorsView, { view: buildView(12, 'm28r', PHASE_COUNT), hidden: NONE, locked: false, reducedMotion: true })));
    expect(html).toContain('Puerta de calidad');
    expect(html).toContain('no una política');
  });
});
