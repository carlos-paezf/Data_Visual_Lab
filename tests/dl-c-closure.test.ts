/**
 * Cierre E (revisiones R3 y R4): una prueba por hallazgo. Las cifras se comparan con el motor (consultas directas al dominio o una
 * reconstrucción independiente), nunca con números escritos a mano en el contenido.
 */
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { CHAPTER_MODULES, CHAPTERS } from '../src/simulations/data-lineage/content/chapters';
import { QUESTIONS, concealedKeys, questionsOf, resolveQuestion } from '../src/simulations/data-lineage/content/questions';
import { VARIANT_REF, resolveVariantRefs, variantOptionLabel, variantTag } from '../src/simulations/data-lineage/content/variants';
import { GENERAL_NOTES } from '../src/simulations/data-lineage/content/teacherGuide';
import { fmtInt } from '../src/simulations/data-lineage/content/format';
import { INCIDENT_IDS, queryLineage, runPipeline, scenarioConfig, stateAt, type ScenarioId } from '../src/simulations/data-lineage/domain';
import { buildView, type ViewSelection } from '../src/simulations/data-lineage/state/view';
import { LAB_INITIAL, modes, playback, useDl } from '../src/simulations/data-lineage/state/store';
import { exportModel } from '../src/simulations/data-lineage/state/lineageExport';
import { traceRunFor } from '../src/simulations/data-lineage/state/runs';
import { versionsFacts } from '../src/simulations/data-lineage/state/chapterFacts';
import { runsModel } from '../src/simulations/data-lineage/state/model';
import { GraphView } from '../src/simulations/data-lineage/components/views/GraphView';
import { ImpactView } from '../src/simulations/data-lineage/components/views/ImpactView';
import { LabPanel, LabWorkspace } from '../src/simulations/data-lineage/components/views/LabWorkspace';
import { RunsView } from '../src/simulations/data-lineage/components/views/RunsView';
import { VersionComparator } from '../src/simulations/data-lineage/components/views/VersionComparator';
import { RoleSelector } from '../src/simulations/data-lineage/components/Stage';
import { SidePanel } from '../src/simulations/data-lineage/components/SidePanel';
import { STAGE_VIEWS } from '../src/simulations/data-lineage/components/Stage';
import { Header } from '../src/simulations/data-lineage/components/Header';
import { RecordInspector } from '../src/simulations/data-lineage/components/views/RecordInspector';
import { RootCauseView } from '../src/simulations/data-lineage/components/views/RootCauseView';
import { CatalogDiscrepancyView } from '../src/simulations/data-lineage/components/views/CatalogDiscrepancyView';
import { ContributionsView } from '../src/simulations/data-lineage/components/views/ContributionsView';
import { renderLive } from './dl-c-render';

const selOf = (v: (typeof CHAPTERS)[number]['variants'][number], role: ViewSelection['role'] = 'analista'): ViewSelection => ({ role, graph: v.graph, record: v.record, cell: v.cell, edge: null, column: v.column, run: v.run });
const chapter = (n: number) => CHAPTERS.find((c) => c.id === n)!;
const variant = (n: number, id: string) => chapter(n).variants.find((v) => v.id === id)!;
const question = (id: string) => QUESTIONS.find((q) => q.id === id)!;
const run = (id: ScenarioId) => { const r = runPipeline(scenarioConfig(id)); if (r.status !== 'ok') throw new Error(`${id} rechazado`); return r.run; };
const viewOf = (n: number, id: string, role: ViewSelection['role'] = 'analista', at = Number.MAX_SAFE_INTEGER) => buildView(n, id, selOf(variant(n, id), role), at);
const noop = () => undefined;

/** Todo el texto que un estudiante puede leer en una pregunta (las respuestas y las explicaciones salen aparte). */
const visibleText = (q: ReturnType<typeof question>) => [q.prompt, q.context, q.demo].join('\n');

/* ------------------------------------------------------------------------------------------------------------------ */
describe('C1: las preguntas nombran las variantes con el rótulo del selector', () => {
  const withSelector = CHAPTERS.filter((c) => c.variants.length > 1);

  it('ninguna pregunta deja una marca sin resolver ni apunta a una variante inexistente', () => {
    for (const q of QUESTIONS) {
      const c = chapter(q.chapter);
      const raw = [q.prompt, q.context, q.demo, q.answer, q.why, q.objective, ...q.misconceptions].join('\n');
      for (const m of raw.matchAll(new RegExp(VARIANT_REF.source, 'g'))) expect(c.variants.some((v) => v.id === m[1]), `${q.id}: {{v:${m[1]}}}`).toBe(true);
      for (const locked of [false, true]) {
        const r = resolveQuestion(q, locked);
        expect([r.prompt, r.context, r.demo, r.answer, r.why, r.objective, ...r.misconceptions].join('\n'), `${q.id} (locked=${locked})`).not.toMatch(/\{\{v:|«\?»/);
      }
    }
  });

  it('en Evaluación toda referencia a una variante dentro de una pregunta existe en el selector', () => {
    let refs = 0;
    for (const c of withSelector) {
      const tags = new Set(c.variants.map((v) => variantOptionLabel(c, v.id, true)));
      for (const q of questionsOf(c.id)) {
        const r = resolveQuestion(q, true);
        for (const m of [r.prompt, r.context, r.demo, r.answer, r.why].join('\n').matchAll(/«((?:Variante|Caso) [A-Z])»/g)) { refs += 1; expect(tags.has(m[1]), `${q.id}: «${m[1]}» no está en el selector (${[...tags].join(', ')})`).toBe(true); }
      }
    }
    expect(refs, 'la prueba ve referencias reales').toBeGreaterThan(20);
  });

  it('fuera de Evaluación la referencia es la etiqueta exacta del selector', () => {
    for (const c of withSelector) for (const q of questionsOf(c.id)) {
      const r = [q.prompt, q.context, q.demo].join('\n');
      for (const m of r.matchAll(new RegExp(VARIANT_REF.source, 'g'))) {
        const v = c.variants.find((x) => x.id === m[1])!;
        expect(resolveVariantRefs(`{{v:${v.id}}}`, c, false)).toBe(`«${v.label}»`);
        expect(variantOptionLabel(c, v.id, false)).toBe(v.label);
      }
    }
  });

  it('bajo el candado una pregunta visible no delata el escenario ni el incidente de una variante', () => {
    const FORBIDDEN = /\b(S0|E[1-8]|RG)\b|[Ii]ncidentes? \d+|Recuperación|contradictoria/;
    for (const c of withSelector) for (const q of questionsOf(c.id)) {
      if (c.id === 16 && q.id === 'q16-2') continue; // habla del catálogo de incidentes (11 y 12), no de una variante del selector
      const r = resolveQuestion(q, true);
      expect(visibleText(r), q.id).not.toMatch(FORBIDDEN);
    }
  });

  it('el rótulo neutro es el mismo que pinta la cabecera y sigue el orden de las variantes', () => {
    for (const c of withSelector) c.variants.forEach((v, i) => {
      expect(variantTag(c, v.id)).toBe(`${c.variantNoun ?? 'Variante'} ${String.fromCharCode(65 + i)}`);
      expect(variantOptionLabel(c, v.id, true)).toBe(variantTag(c, v.id));
    });
    expect(variantTag(chapter(16), chapter(16).variants[0].id)).toBe('Caso A');
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('C2 y M7: la evidencia de cada pregunta es visible bajo el candado', () => {
  it('ninguna clave de evidencia está oculta en el capítulo (por pregunta)', () => {
    for (const m of CHAPTER_MODULES) {
      const hidden = concealedKeys(m.chapter.id, true);
      for (const q of m.questions) {
        for (const k of q.evidence) expect(hidden.has(k), `${q.id}: la evidencia ${k} está en concealedKeys`).toBe(false);
        for (const k of q.evidence) expect(q.reveals.includes(k), `${q.id}: ${k} es a la vez evidencia y revelación`).toBe(false);
      }
    }
  });

  it('R4-A1 (mutante b): el capítulo 16 oculta la corrección del laboratorio bajo el candado', () => {
    const hidden = concealedKeys(16, true);
    expect(hidden.has('lab:result')).toBe(true);
    expect(hidden.has('lab:experiment'), 'es la evidencia de q16-3').toBe(false);
    expect(hidden.has('lab:case')).toBe(false);
    expect(hidden.has('lab:choices')).toBe(false);
  });

  it('q14-3 se responde con la matriz de roles y q12-3 con el ascenso: sus claves no están ocultas', () => {
    expect(question('q14-3').evidence).toEqual(['governance:roles']);
    expect(concealedKeys(14, true).has('governance:echo')).toBe(true);
    expect(question('q12-3').evidence).toEqual(['rootcause:ascent']);
    expect(concealedKeys(12, true).has('rootcause:candidates')).toBe(true);
    expect(concealedKeys(12, true).has('rootcause:ascent')).toBe(false);
  });

  it('q1-3 cita la insignia «+n» del lienzo (visible), no el contador de ocultos de la lista (oculto)', () => {
    const q = question('q1-3');
    expect(q.evidence).toEqual(['graph:canvas']);
    expect(concealedKeys(1, true).has('graph:summary')).toBe(true);
    expect(concealedKeys(1, true).has('graph:canvas')).toBe(false);
    expect(q.prompt).toContain('insignia');
    expect(q.prompt).not.toMatch(/contador/i);
    // La insignia del lienzo de verdad dice lo que la respuesta cita.
    const v1 = chapter(1).variants[0];
    const v = viewOf(1, v1.id);
    const d1 = buildView(1, v1.id, { ...selOf(v1), graph: { ...v1.graph, depth: 1 } }, Number.MAX_SAFE_INTEGER).graph!;
    const badges = d1.nodes.filter((n) => n.hiddenBeyond > 0);
    expect(badges.length).toBeGreaterThan(0);
    for (const b of badges) expect(q.answer).toContain(`«+${b.hiddenBeyond}»`);
    expect(v.graph!.status).toBe('ok');
  });

  it('con impact:false oculto la tabla por dataset no deja columnas de falsos positivos ni negativos', () => {
    for (const id of ['c02', 'inc11']) {
      const view = viewOf(11, id);
      const hidden = concealedKeys(11, true);
      expect(hidden.has('impact:false')).toBe(true);
      const html = renderLive(createElement(ImpactView, { view, hidden, locked: true, reducedMotion: true }));
      expect(html, id).not.toMatch(/Falso positivo<|Falso negativo<|data-fn=/);
      const open = renderLive(createElement(ImpactView, { view, hidden: new Set<string>(), locked: false, reducedMotion: true }));
      expect(open, `${id} sin candado`).toMatch(/Falso positivo<.*Falso negativo</s);
    }
  });

  it('q11-2 y q11-3 se deducen de Potencial y Efectivo, que siguen visibles', () => {
    for (const id of ['q11-2', 'q11-3']) expect(question(id).evidence).toEqual(['impact:potential', 'impact:effective']);
    const view = viewOf(11, 'inc11');
    const html = renderLive(createElement(ImpactView, { view, hidden: concealedKeys(11, true), locked: true, reducedMotion: true }));
    expect(html).toContain('Potencial');
    expect(html).toContain('Efectivo');
    // Se puede deducir el falso negativo: en algún dataset el efectivo supera al potencial.
    expect(view.impact!.byDataset.some((d) => d.effective > d.potential)).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('R3-A1: la conclusión de ch05 en E3 sale de la ejecución E3', () => {
  it('el total de E3 vale lo que dice el motor y tiene sus contribuyentes', () => {
    const e3 = run('E3');
    const r = queryLineage(e3, { kind: 'contributions', cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop' } }, { role: 'analista' });
    expect(r.status).toBe('ok');
    if (r.status !== 'ok') return;
    const value = r.data.value.kind === 'value' ? r.data.value.value : -1;
    const text = chapter(5).conclusion({ variant: variant(5, 'e3'), facts: undefined as never });
    expect(text).toContain(`El total de ventas (${fmtInt(value)}) tiene ${r.data.distinctSources} contribuyentes distintos`);
    expect(value).toBe(205000);
    expect(r.data.distinctSources).toBe(3);
    expect(text).not.toContain('280.000');
    const s0 = chapter(5).conclusion({ variant: variant(5, 's0'), facts: undefined as never });
    expect(s0).toContain('280.000');
  });

  it('la nota de E3 no afirma que ninguna otra celda cambie: cambian las que contenían la fila y solo ellas', () => {
    expect(variant(5, 'e3').note).not.toMatch(/ninguna otra cambia/i);
    const s0 = run('S0');
    const e3 = run('E3');
    const cells = [{ dataset: 'gold.ventas_ciudad', rowKey: 'Bogotá' }, { dataset: 'gold.ventas_ciudad', rowKey: 'Cali' }, { dataset: 'gold.ventas_ciudad', rowKey: 'Medellín' }, { dataset: 'ind.total_ventas', rowKey: '*' }] as const;
    let changed = 0;
    let same = 0;
    for (const c of cells) {
      const ask = (r: ReturnType<typeof run>) => queryLineage(r, { kind: 'contributions', cell: { ...c, column: 'total_cop' } }, { role: 'analista' });
      const a = ask(s0); const b = ask(e3);
      if (a.status !== 'ok' || b.status !== 'ok') continue;
      const lost = a.data.contributions.some((x) => x.source.key === 'T003') && !b.data.contributions.some((x) => x.source.key === 'T003');
      const differs = JSON.stringify(a.data.value) !== JSON.stringify(b.data.value);
      expect(differs, `${c.rowKey}: cambia exactamente si contenía T003`).toBe(a.data.contributions.some((x) => x.source.key === 'T003'));
      if (lost) changed += 1; else same += 1;
    }
    expect(changed).toBeGreaterThanOrEqual(2); // su ciudad y el total
    expect(same).toBeGreaterThanOrEqual(1); // y alguna celda que no la contenía no cambia
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('R3-A2: el incidente 3 se enseña como lo que es y la consulta histórica está en el capítulo 10', () => {
  it('ch12 ya no presenta el incidente 3 como un reprocesamiento; usa el escenario E7', () => {
    expect(chapter(12).variants.some((v) => v.scenario === 'INC3')).toBe(false);
    expect(chapter(12).variants.map((v) => v.id)).toContain('e7');
    expect(JSON.stringify(chapter(12)) + JSON.stringify(questionsOf(12))).not.toMatch(/[Ii]ncidente 3/);
  });

  it('ch10 tiene la variante as-of con la consulta con versiones registradas frente a la última versión', () => {
    const v = variant(10, 'e7-asof');
    expect(v.analysis?.asOf?.pin).toEqual({ dataset: 'ind.total_ventas', version: 1 });
    const m = versionsFacts(v).asOf!;
    const e7 = run('E7');
    const ask = (hooks?: { ignoreRecordedVersions: true }) => {
      const r = queryLineage(e7, { kind: 'contributions', cell: { dataset: 'ind.total_ventas', rowKey: '*', column: 'total_cop', version: 1 }, asOf: { kind: 'version', dataset: 'ind.total_ventas', version: 1 } }, { role: 'analista', ...(hooks ? { hooks } : {}) });
      if (r.status !== 'ok') throw new Error(r.reason);
      return r.data;
    };
    const good = ask();
    const naive = ask({ ignoreRecordedVersions: true });
    expect(good.reconstruction.kind).toBe('exact');
    expect(m.recorded.kind).toBe('exact');
    expect(m.recorded.sum).toBe(280000);
    expect(naive.reconstruction.kind).toBe('mismatch');
    expect(m.latest.kind).toBe('mismatch');
    expect(m.latest.sum).toBe(295000);
    expect(m.recorded.contributors.map((c) => c.value)).toEqual(good.contributions.map((c) => c.value * c.multiplicity));
  });

  it('la vista muestra los dos lados, q10-4 la usa como evidencia y la respuesta cita las cifras del motor', () => {
    const html = renderLive(createElement(VersionComparator, { view: viewOf(10, 'e7-asof'), hidden: concealedKeys(10, true), locked: true, reducedMotion: true }));
    expect(html).toMatch(/data-asof="recorded" data-kind="exact"/);
    expect(html).toMatch(/data-asof="latest" data-kind="mismatch"/);
    const q = question('q10-4');
    expect(q.evidence).toEqual(['versions:asof']);
    expect(concealedKeys(10, true).has('versions:asof')).toBe(false);
    expect(q.answer).toContain('280.000');
    expect(q.answer).toContain('295.000');
    expect(q.prompt).toContain('{{v:e7-asof}}');
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('R3-A3: el evento START no lleva estado final ni evidencia', () => {
  it('START solo tiene la identidad de la ejecución y COMPLETE/FAIL llevan el estado y la evidencia, en todas las ejecuciones', () => {
    let ends = 0;
    for (const sc of ['S0', 'E5', 'E6', 'E7'] as const) {
      const t = traceRunFor(sc);
      for (const r of t.run.runs) for (const role of ['analista', 'auditor', 'custodio'] as const) {
        const m = exportModel(t, r.runId, role);
        expect(m.status).toBe('ok');
        const doc = JSON.parse(m.json) as { events: { eventType: string; run: { runId: string; facets: Record<string, unknown> }; outputs: unknown[] }[] };
        const [start, end] = doc.events;
        expect(start.eventType).toBe('START');
        expect(start.run.facets, `${sc}/${r.runId}`).toEqual({});
        expect(JSON.stringify(start), `${sc}/${r.runId}: START`).not.toMatch(/evidence|status|reason|succeeded|failed|skipped|readsComplete/);
        expect(start.outputs).toEqual([]);
        expect(end.eventType).toBe(r.status === 'succeeded' ? 'COMPLETE' : r.status === 'failed' ? 'FAIL' : 'OTHER');
        expect(end.run.facets).toMatchObject({ status: r.status, evidence: { present: r.evidencePresent, readsComplete: r.readsComplete } });
        ends += 1;
        expect(m.start!.eventType).toBe('START');
        expect(m.end!.run.facets.evidence.present).toBe(r.evidencePresent);
      }
    }
    expect(ends).toBeGreaterThan(30);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('R3-M1, M2, M3, M4, M5: lo que dice el texto es lo que muestra la vista y el motor', () => {
  const row = (html: string, id: string) => new RegExp(`<tr[^>]*data-run="${id}"[^>]*>(.*?)</tr>`, 's').exec(html)?.[1] ?? '';

  it('M1: una ejecución omitida dice «omitida» (no «terminada») y su estado final conserva el estado', () => {
    const view = viewOf(9, 'e7');
    const html = renderLive(createElement(RunsView, { view, hidden: new Set<string>(), locked: false, reducedMotion: true }));
    const r9 = view.runs!.rows.find((x) => x.runId === 'R9')!;
    expect(r9.status).toBe('omitida');
    const situation = (id: string) => /<span class="dl-status"><b[^>]*>[^<]*<\/b> ([^<]*)<\/span>/.exec(row(html, id))?.[1];
    expect(situation('R9')).toBe('omitida');
    expect(row(html, 'R9')).toContain('omitida · ');
    expect(situation('R10')).toBe('terminada');
    expect(html).not.toMatch(/ \(no-change\)|\( \(/);
  });

  it('M1: una ejecución fallida dice «fallida»', () => {
    const t = traceRunFor('E5');
    const html = renderLive(createElement(RunsView, { view: { ...viewOf(9, 'e7'), runs: runsModel(t, { runId: 'R11' }, 'analista', t.steps.length) }, hidden: new Set<string>(), locked: false, reducedMotion: true }));
    const sit = (id: string) => /<span class="dl-status"><b[^>]*>[^<]*<\/b> ([^<]*)<\/span>/.exec(row(html, id))?.[1];
    expect(sit('R11')).toBe('fallida');
    expect(sit('R12')).toBe('omitida');
  });

  it('M2: la conclusión de E5 nombra el fallo de R11, no cuenta R9 entre las omitidas por él y lista los desactualizados del dominio', () => {
    const m = versionsFacts(variant(10, 'e5'));
    const text = chapter(10).conclusion({ variant: variant(10, 'e5'), facts: undefined as never });
    expect(text).toContain('R11 (validate)');
    expect(text).toContain(m.failed[0].reason);
    const omitted = /\(([^)]*)\) y no se produce/.exec(text)?.[1] ?? '';
    expect(omitted).not.toContain('R9');
    for (const id of ['R12', 'R13', 'R14', 'R15', 'R16']) expect(omitted).toContain(id);
    for (const d of m.stale) expect(text).toContain(d);
    expect(text).not.toMatch(/ninguna fila ni celda cambia\b(?! de valor)/);
  });

  it('M2: la vista de E5 dice que cambian el esquema y la huella y lista fallo, omitidas por el fallo, omitidas por otro motivo y desactualizados', () => {
    const html = renderLive(createElement(VersionComparator, { view: viewOf(10, 'e5'), hidden: new Set<string>(), locked: false, reducedMotion: true }));
    expect(html).toContain('cambian el esquema y la huella');
    expect(html).not.toContain('la versión nueva no aporta contenido distinto');
    expect(html).toMatch(/data-testid="versions-failed"[^>]*>Ejecución fallida: R11 \(validate\)/);
    expect(html).toMatch(/data-testid="versions-skipped-failure"[^>]*>Omitidas por ese fallo: R12[^<]*R16/);
    expect(html).not.toMatch(/versions-skipped-failure[^>]*>[^<]*R9/);
    expect(html).toMatch(/data-testid="versions-skipped"[^>]*>Omitidas por otro motivo: R9/);
    expect(html).toContain('data-testid="versions-stale"');
  });

  it('M3: la respuesta de q8-2 cita cada arista de entrada de n_ventas con el tipo que el explorador muestra', () => {
    const v = viewOf(8, 's0');
    const hops = v.columns!.up.hops.filter((h) => h.depth === 1);
    expect(hops.length).toBeGreaterThan(0);
    const a = question('q8-2').answer;
    for (const h of hops) {
      expect(a).toContain(h.from);
      expect(a).toContain(`${h.from} (${h.transformation}, ${h.bearsValue ? 'transporta valor' : 'no transporta valor'})`);
    }
    expect(question('q8-2').prompt).not.toMatch(/clave de grupo/);
  });

  it('M4: la conclusión de la variante «doc» dice a qué nivel se leen los falsos positivos, igual que la lista de la vista', () => {
    const view = viewOf(11, 'doc');
    const fp = view.impact!.rows.filter((r) => r.group === 'false-positive');
    const rec = fp.filter((r) => r.narrowing === 'record').length;
    const html = renderLive(createElement(ImpactView, { view, hidden: new Set<string>(), locked: false, reducedMotion: true }));
    expect((html.match(/\(a nivel de fila\)/g) ?? []).length).toBe(rec);
    expect((html.match(/\(a nivel de columna\)/g) ?? []).length).toBe(fp.length - rec);
    const text = chapter(11).conclusion({ variant: variant(11, 'doc'), facts: undefined as never });
    expect(text).toContain(rec === fp.length ? 'a nivel de fila' : rec === 0 ? 'a nivel de columna' : `${rec} a nivel de fila`);
    expect(variant(11, 'doc').note).not.toMatch(/linaje por columna/);
  });

  it('BAJO: los falsos negativos no llevan «(a nivel de columna)»', () => {
    const html = renderLive(createElement(ImpactView, { view: viewOf(11, 'inc11'), hidden: new Set<string>(), locked: false, reducedMotion: true }));
    const fn = /data-testid="impact-fn-list"[^>]*>(.*?)<\/ul>/s.exec(html)?.[1] ?? '';
    expect(fn.length).toBeGreaterThan(0);
    expect(fn).not.toMatch(/a nivel de (columna|fila)/);
  });

  it('M5: la etiqueta del incidente 12 describe lo que el motor emite (no promete un renombre que no aparece)', () => {
    const m = viewOf(13, 'inc12').catalog!;
    const reasons = new Set(m.flagged.filter((e) => e.status === 'inferred').map((e) => e.reason));
    const label = variant(13, 'inc12').label;
    const text = chapter(13).conclusion({ variant: variant(13, 'inc12'), facts: undefined as never });
    expect(reasons.size).toBeGreaterThan(0);
    if (!reasons.has('inference:rename-position')) {
      expect(label).not.toMatch(/renombre/i);
      expect(text).not.toMatch(/renombre/i);
    }
    // Cada motivo de inferencia que el motor emite aparece, con su texto, en la conclusión.
    expect(text).toMatch(/coinciden nombre y tipo|los valores se contienen|coincide la posición tras un renombre/);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('R3-M6 y M8: carga conceptual y calidad de las preguntas', () => {
  it('M6: las preguntas de los capítulos 1 a 4 no exigen conceptos de capítulos posteriores', () => {
    const LATER: readonly (readonly [RegExp, string])[] = [
      [/\brol(es)?\b|redacci|enmascar|oculto para/i, 'roles y redacción (cap. 14)'],
      [/clave de (integración|grupo)|integration/i, 'integración y agregación (caps. 6 a 8)'],
      [/contribuy|contribución|aportes?\b/i, 'contribuciones (cap. 5)'],
      [/falsos? (positivo|negativo)|impacto (potencial|efectivo)/i, 'impacto (cap. 11)'],
    ];
    for (const n of [1, 2, 3, 4]) for (const q of questionsOf(n)) {
      const text = visibleText(q);
      for (const [re, what] of LATER) expect(text, `${q.id}: adelanta ${what}`).not.toMatch(re);
    }
  });

  it('M6: el capítulo 1 presenta «Contribuciones» sin evaluarla', () => {
    expect(chapter(1).intro).toMatch(/Contribuciones/);
    expect(chapter(1).intro).toMatch(/no se evalúa/);
    for (const q of questionsOf(1)) expect(q.evidence.concat(q.reveals).some((k) => k.startsWith('contrib:'))).toBe(false);
  });

  it('M8: las once preguntas señaladas exigen razonar (predecir, comparar, justificar o explicar)', () => {
    const REASON = /\b(prediga|compare|justifi\w+|explique|deduj\w+|decida)\b/i;
    for (const id of ['q4-1', 'q4-2', 'q6-1', 'q6-2', 'q8-2', 'q2-2', 'q3-3', 'q14-1', 'q10-3', 'q13-1', 'q13-3']) expect(question(id).prompt, id).toMatch(REASON);
  });

  it('M9: q16-3 no dirige la predicción y distingue el fallo del motor del linaje incompleto', () => {
    const q = question('q16-3');
    expect(q.prompt + q.demo).not.toMatch(/prediga\s+«?Cambia|prediga\s+cambia/i);
    expect(q.why).toMatch(/fallo del motor/);
    expect(q.why).toMatch(/falsos negativos/);
    expect(q.why).not.toMatch(/si divergieran, el linaje sería incompleto/);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('R3-M10: las aristas se seleccionan con teclado en todos los modos', () => {
  it('cada arista dibujada es un botón con nombre accesible y una parada de tabulador, también con la lista de caminos oculta', () => {
    const view = viewOf(1, chapter(1).variants[0].id);
    const edges = view.graph!.edges.length;
    expect(edges).toBeGreaterThan(0);
    for (const hidden of [new Set<string>(), concealedKeys(1, true)]) {
      const html = renderLive(createElement(GraphView, { view, hidden, locked: hidden.size > 0, reducedMotion: true }));
      const hits = [...html.matchAll(/<path[^>]*class="hit"[^>]*>/g)].map((m) => m[0]);
      expect(hits.length).toBe(edges);
      for (const h of hits) { expect(h).toContain('role="button"'); expect(h).toContain('tabindex="0"'); expect(h).toMatch(/aria-label="Arista [^"]+"/); }
    }
    expect(concealedKeys(1, true).has('graph:paths')).toBe(true);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('Laboratorio: revalidación, contador de intentos y reinicio (R4-M3, R4-B1, R4-B2)', () => {
  const lab = () => useDl.getState().lab;
  beforeEach(() => { useDl.getState().setChapter(16); useDl.setState({ labAttempts: {} }); });

  it('B1: labSubmit revalida el borrador (ids inválidos, repetidos y pares incompatibles no se envían)', () => {
    const forge = (draft: number[]) => useDl.setState({ lab: { ...LAB_INITIAL, draft } });
    for (const bad of [[999], [9, 9], [9, 12], [1.5], [Number.NaN], [-1]]) { forge(bad); expect(useDl.getState().labSubmit(), JSON.stringify(bad)).toBe(false); expect(lab().submitted).toBeNull(); }
    forge([]); expect(useDl.getState().labSubmit()).toBe(false);
    expect(INCIDENT_IDS).toContain(9);
    forge([9]); expect(useDl.getState().labSubmit()).toBe(true);
  });

  it('B2: labExperiment valida su entrada y no cambia el estado si es inválida', () => {
    const before = lab();
    for (const bad of [null, undefined, 3, 'x', { preset: 7 }, { preset: 'no-existe' }, { predict: 'quizá' }, { checked: 'sí' }, { preset: {} }]) {
      expect(useDl.getState().labExperiment(bad as never), JSON.stringify(bad)).toBe(false);
      expect(lab()).toBe(before);
    }
    expect(useDl.getState().labExperiment({ predict: 'unchanged' })).toBe(true);
    expect(lab().predict).toBe('unchanged');
  });

  it('M3: el contador de intentos es visible, sube con cada envío y no se borra al reiniciar el diagnóstico ni al cambiar de caso', () => {
    const v0 = chapter(16).variants[0].id;
    const v1 = chapter(16).variants[1].id;
    const counter = () => /data-testid="lab-attempts" data-attempts="(\d+)"[^>]*>Intentos de este caso: ([\d.]+)\./.exec(renderLive(createElement(LabWorkspace, { view: viewOf(16, useDl.getState().variantId), hidden: new Set<string>(), locked: false, reducedMotion: true })));
    useDl.getState().setVariant(v0);
    expect(counter()?.[1]).toBe('0');
    useDl.getState().labToggle(9); useDl.getState().labSubmit();
    expect(counter()?.slice(1)).toEqual(['1', '1']);
    useDl.getState().labReset();
    useDl.getState().labToggle(9); useDl.getState().labSubmit();
    expect(counter()?.[1]).toBe('2');
    useDl.getState().setVariant(v1);
    expect(counter()?.[1]).toBe('0');
    useDl.getState().setVariant(v0);
    expect(counter()?.[1]).toBe('2');
  });

  it('M3: reiniciar el diagnóstico conserva el experimento de predicción y la revelación sigue hasta reiniciar', () => {
    useDl.getState().labExperiment({ preset: 'borrar', predict: 'disappears', checked: true });
    useDl.getState().labToggle(9); useDl.getState().labSubmit();
    expect(lab().submitted).not.toBeNull();
    const html = (hidden: ReadonlySet<string>) => renderLive(createElement(LabWorkspace, { view: viewOf(16, useDl.getState().variantId), hidden, locked: hidden.size > 0, reducedMotion: true }));
    expect(html(new Set())).toContain('data-testid="lab-result"');
    useDl.getState().labReset();
    expect(lab()).toMatchObject({ draft: [], submitted: null, preset: 'borrar', predict: 'disappears', checked: true });
    expect(html(new Set())).toContain('data-testid="lab-outcome"');
  });

  it('R4-A1 (mutante a): cambiar de capítulo o de variante reinicia el laboratorio, también en la vista conectada', () => {
    useDl.getState().labToggle(9); useDl.getState().labSubmit();
    useDl.getState().labExperiment({ predict: 'disappears', checked: true });
    expect(lab().submitted).not.toBeNull();
    const html = () => renderLive(createElement(LabWorkspace, { view: viewOf(16, useDl.getState().variantId), hidden: new Set<string>(), locked: false, reducedMotion: true }));
    expect(html()).toContain('lab-result');
    expect(useDl.getState().setVariant(chapter(16).variants[1].id)).toBe(true);
    expect(lab()).toEqual(LAB_INITIAL);
    expect(html()).not.toContain('lab-result');
    useDl.getState().labToggle(9); useDl.getState().labSubmit();
    expect(lab().submitted).not.toBeNull();
    useDl.getState().setChapter(1);
    expect(lab()).toEqual(LAB_INITIAL);
    useDl.getState().setChapter(16);
    expect(lab().draft).toEqual([]);
    expect(html()).not.toContain('lab-result');
  });

  it('LabPanel puro: recibe los intentos por props', () => {
    const html = renderLive(createElement(LabPanel, { view: viewOf(16, chapter(16).variants[0].id), hidden: new Set<string>(), locked: false, reducedMotion: true, lab: LAB_INITIAL, attempts: 3, actions: { toggle: noop, submit: noop, reset: noop, experiment: noop, open: noop } }));
    expect(html).toContain('Intentos de este caso: 3.');
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('R4-A1: historial y estado real del almacén', () => {
  beforeEach(() => { useDl.getState().setChapter(3); useDl.getState().set({ sideTab: 'explain' }); });

  it('la pestaña Historial del panel lateral lista un paso por evento aplicado y sigue a la reproducción', () => {
    useDl.getState().set({ sideTab: 'history' });
    expect(useDl.getState().sideTab).toBe('history');
    const render = (position: number) => renderLive(createElement(SidePanel, { view: buildView(3, 's0', selOf(variant(3, 's0')), position), hidden: new Set<string>(), locked: false }));
    expect(render(0)).toContain('Sin pasos aplicados todavía.');
    for (const k of [1, 5, 9]) {
      const html = render(k);
      expect((html.match(/Paso \d+/g) ?? []).length, `paso ${k}`).toBe(k);
      expect(html).toContain('Historial de pasos de la ejecución');
    }
    useDl.getState().set({ sideTab: 'explain' });
    expect(renderLive(createElement(SidePanel, { view: buildView(3, 's0', selOf(variant(3, 's0')), 5), hidden: new Set<string>(), locked: false }))).not.toContain('Historial de pasos de la ejecución');
  });

  it('el historial oculta el detalle de cada paso bajo el candado pero conserva los pasos', () => {
    useDl.getState().set({ sideTab: 'history' });
    const view = buildView(3, 's0', selOf(variant(3, 's0')), 4);
    const open = renderLive(createElement(SidePanel, { view, hidden: new Set<string>(), locked: false }));
    const locked = renderLive(createElement(SidePanel, { view, hidden: concealedKeys(3, true), locked: true }));
    expect((locked.match(/Paso \d+/g) ?? []).length).toBe(4);
    expect(locked.length).toBeLessThan(open.length);
    for (const s of view.trace.steps.slice(0, 4)) if (s.detail.length > 30) expect(locked).not.toContain(s.detail);
  });

  it('sideTab solo acepta las pestañas conocidas', () => {
    useDl.getState().set({ sideTab: 'history' });
    useDl.getState().set({ sideTab: 'otra' as never });
    expect(useDl.getState().sideTab).toBe('history');
  });

  it('el ayudante de render usa el estado real del almacén y restaura el inicial al terminar', () => {
    const before = { ...useDl.getInitialState() };
    useDl.getState().set({ sideTab: 'history' });
    const html = renderLive(createElement(RoleSelector));
    expect(html).toContain('role="radiogroup"');
    expect(useDl.getInitialState().sideTab).toBe(before.sideTab);
    // Sin el ayudante, renderToStaticMarkup ve el estado inicial: lo que esta prueba protege.
    useDl.getState().labToggle(9);
    expect(useDl.getInitialState().lab).toBe(before.lab);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('R4-M1 (I9): la reproducción real coincide con una reconstrucción independiente', () => {
  /** Pliegue propio sobre los eventos crudos: no usa `stateAt`, `replayAll` ni `applyEvent` del dominio. */
  const independent = (id: ScenarioId, k: number) => {
    const events = run(id).events.slice(0, Math.max(0, k));
    return {
      seq: events.length === 0 ? 0 : events[events.length - 1].seq,
      runsStarted: events.filter((e) => e.kind === 'run-start').map((e) => (e as { runId: string }).runId),
      runsEnded: events.filter((e) => e.kind === 'run-end').map((e) => (e as { runId: string }).runId),
      opsDone: events.filter((e) => e.kind === 'op').map((e) => (e as { opId: string }).opId),
      versions: events.filter((e) => e.kind === 'version').map((e) => { const r = (e as { ref: { dataset: string; version: number } }).ref; return `${r.dataset}@${r.version}`; }),
    };
  };
  const live = (chapterId: number, variantId: string) => {
    const v = variant(chapterId, variantId);
    const view = buildView(chapterId, variantId, selOf(v), playback.getSnapshot().position);
    return { view, ours: { seq: view.replay.seq, runsStarted: view.replay.runsStarted, runsEnded: view.replay.runsEnded, opsDone: view.replay.opsDone, versions: view.replay.versions }, scenario: v.scenario as ScenarioId };
  };

  it('avanzar, retroceder, buscar fuera de rango y con NaN dan siempre el estado de la reconstrucción independiente', () => {
    useDl.getState().setChapter(3);
    playback.restart();
    const total = playback.getSnapshot().max;
    expect(total).toBeGreaterThan(10);
    const actions: readonly (readonly [string, () => void, number | null])[] = [
      ['avanzar', () => playback.step(1), 1], ['avanzar', () => playback.step(1), 2], ['avanzar', () => playback.step(1), 3],
      ['retroceder', () => playback.step(-1), 2], ['saltar a 7', () => playback.seek(7), 7], ['retroceder', () => playback.step(-1), 6],
      ['buscar fuera de rango (negativo)', () => playback.seek(-40), 0], ['retroceder en 0', () => playback.step(-1), 0],
      ['buscar fuera de rango (enorme)', () => playback.seek(1e9), total], ['avanzar en el final', () => playback.step(1), total],
      ['buscar NaN', () => playback.seek(Number.NaN), total], ['buscar Infinity', () => playback.seek(Number.POSITIVE_INFINITY), total],
      ['buscar fraccionario', () => playback.seek(4.4), 4], ['reiniciar', () => playback.restart(), 0],
    ];
    for (const [name, act, expected] of actions) {
      act();
      const { ours, scenario } = live(3, useDl.getState().variantId);
      const pos = playback.getSnapshot().position;
      expect(pos, name).toBe(expected);
      expect(ours, `${name} (posición ${pos})`).toEqual(independent(scenario, pos));
    }
  });

  it('cambiar de variante con la reproducción en marcha detiene el avance y reconstruye el estado de la variante nueva', () => {
    useDl.getState().setChapter(3);
    playback.restart();
    playback.step(1); playback.step(1);
    playback.play();
    expect(playback.getSnapshot().status).toBe('playing');
    playback.tick(1500, 1500);
    const before = playback.getSnapshot().position;
    expect(before).toBeGreaterThan(2);
    expect(useDl.getState().setVariant('e6')).toBe(true);
    const snap = playback.getSnapshot();
    expect(snap.status).not.toBe('playing');
    const { ours, scenario } = live(3, 'e6');
    expect(scenario).toBe('E6');
    expect(snap.max).toBe(run('E6').events.length);
    expect(ours).toEqual(independent('E6', snap.position));
    playback.tick(5000, 6500); // un temporizador atrasado no mueve nada tras el cambio
    expect(playback.getSnapshot().position).toBe(snap.position);
  });

  it('la reconstrucción independiente coincide con el dominio en todos los pasos de S0 y E6 (control de la propia prueba)', () => {
    for (const id of ['S0', 'E6'] as const) {
      const r = run(id);
      for (let k = 0; k <= r.events.length; k++) {
        const d = stateAt(r, k);
        expect({ seq: d.seq, runsStarted: d.runsStarted, runsEnded: d.runsEnded, opsDone: d.opsDone, versions: d.versions }, `${id} paso ${k}`).toEqual(independent(id, k));
      }
    }
  });

  it('un mutante de la reconstrucción SÍ se detecta: omitir un evento rompe la igualdad', () => {
    const r = run('S0');
    const wrong = { ...independent('S0', 10), opsDone: independent('S0', 10).opsDone.slice(1) };
    const d = stateAt(r, 10);
    expect({ seq: d.seq, runsStarted: d.runsStarted, runsEnded: d.runsEnded, opsDone: d.opsDone, versions: d.versions }).not.toEqual(wrong);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('Erratas, formato y metadatos (R3-BAJO)', () => {
  /** Todo texto del contenido que un estudiante o docente puede leer, en cada variante y modo. */
  const surfaces = (): { where: string; text: string }[] => {
    const out: { where: string; text: string }[] = [];
    for (const m of CHAPTER_MODULES) {
      const c = m.chapter;
      out.push({ where: `${c.id} intro`, text: c.intro }, { where: `${c.id} objetivo`, text: c.objective });
      for (const v of c.variants) {
        out.push({ where: `${c.id}/${v.id} etiqueta`, text: v.label }, { where: `${c.id}/${v.id} nota`, text: v.note ?? '' });
        out.push({ where: `${c.id}/${v.id} conclusión`, text: c.conclusion(buildView(c.id, v.id, selOf(v), 0).facts) });
      }
      for (const q of m.questions) for (const locked of [false, true]) {
        const r = resolveQuestion(q, locked);
        out.push({ where: `${q.id} (${locked ? 'candado' : 'abierto'})`, text: [r.prompt, r.context, r.demo, r.answer, r.why, r.objective, ...r.misconceptions].join('\n') });
      }
      for (const n of [...c.notes, ...c.limitations, ...m.guide.steps, ...m.guide.prepare, ...m.guide.discuss, ...m.guide.pitfalls, ...m.guide.assess]) out.push({ where: `${c.id} guía`, text: n });
    }
    return out;
  };

  it('ningún texto anida paréntesis ni dice «terminó exitosa/fallida/omitida» ni deja estados del motor en inglés', () => {
    const nested = (s: string): boolean => { let depth = 0; for (const ch of s) { if (ch === '(') { depth += 1; if (depth > 1) return true; } else if (ch === ')') depth = Math.max(0, depth - 1); } return false; };
    for (const { where, text } of surfaces()) {
      expect(nested(text), `${where}: paréntesis anidados en «${text.slice(0, 160)}»`).toBe(false);
      expect(text, where).not.toMatch(/termin(ó|a|ó con estado) (exitosa|fallida|omitida|succeeded|failed|skipped)/i);
      expect(text, where).not.toMatch(/\b(succeeded|failed|skipped)\b/);
      expect(text, where).not.toMatch(/\( \(|\(\s*\)|\bundefined\b|\bNaN\b|\[object/);
    }
  });

  it('los miles se escriben con punto en todo el contenido', () => {
    for (const { where, text } of surfaces()) expect(text, where).not.toMatch(/\b\d{1,3}[  ]\d{3}\b/);
  });

  it('concordancia: «quedan» con plural en la conclusión del capítulo 5', () => {
    const text = chapter(5).conclusion({ variant: variant(5, 's0'), facts: undefined as never });
    const n = viewOf(5, 's0').contributions!.related.length;
    expect(text).toContain(n === 1 ? 'queda como evidencia aparte' : 'quedan como evidencia aparte');
  });

  it('las cifras de ch09 salen del motor: las aristas de ejecución de la integración sin evidencia', () => {
    const r = run('E6').runs.find((x) => x.runId === 'R5')!;
    expect(question('q9-3').answer).toContain(`sus ${r.inputs.length + r.outputs.length} aristas de ejecución`);
    expect(chapter(9).conclusion({ variant: variant(9, 's0'), facts: undefined as never })).toMatch(/quedó exitosa|quedó succeeded/i);
  });

  it('el título del capítulo 14 es el de la especificación y la guía del capítulo 16 cabe en 12 a 20 minutos', () => {
    expect(chapter(14).title).toBe('Gobernanza, privacidad y auditoría');
    for (const m of CHAPTER_MODULES) expect(m.guide.minutes, `capítulo ${m.chapter.id}`).toBeGreaterThanOrEqual(12);
    for (const m of CHAPTER_MODULES) expect(m.guide.minutes, `capítulo ${m.chapter.id}`).toBeLessThanOrEqual(20);
  });

  it('las notas generales ya no dicen que faltan capítulos', () => {
    expect(GENERAL_NOTES.join('\n')).not.toMatch(/los demás se añaden|capítulos 1 a 13|capítulos 1 a 15/);
    expect(GENERAL_NOTES.join('\n')).toContain('16 capítulos');
  });

  it('el selector de rol tiene una sola parada de tabulador (el rol vigente) y la región de la vista tiene un nombre corto', () => {
    useDl.getState().setChapter(1);
    const html = renderLive(createElement(RoleSelector));
    expect([...html.matchAll(/role="radio"[^>]*tabindex="(-?\d)"/g)].map((m) => m[1]).sort()).toEqual(['-1', '-1', '0']);
    const stage = readFileSync('src/simulations/data-lineage/components/Stage.tsx', 'utf8');
    expect(stage).toContain('aria-label={def.label}');
    expect(stage).not.toContain('aria-label={def.hint}');
    expect(stage).toMatch(/ArrowRight/);
  });

  it('el texto de los nodos pendientes no se atenúa por debajo del contraste mínimo', () => {
    const css = readFileSync('src/simulations/data-lineage/styles/dl.css', 'utf8');
    const rule = /\.dl-node\.ghost\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/opacity:\s*1\b/);
  });

  it('las aristas con foco tienen un indicador visible', () => {
    expect(readFileSync('src/simulations/data-lineage/styles/dl.css', 'utf8')).toMatch(/\.dl-edge \.hit:focus-visible/);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ */
describe('Ronda 2 · fugas bajo el candado en las vistas renderizadas', () => {
  /** Compara sin mayúsculas ni tildes: un fragmento no puede esquivar la prueba cambiando de caja. */
  const fold = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const textOf = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ');
  /** Variantes que muestra el estudiante al responder: las que la pregunta nombra (o todas si no nombra ninguna). */
  const variantsOf = (q: ReturnType<typeof question>) => {
    const c = chapter(q.chapter);
    const ids = new Set([...[q.prompt, q.demo].join('\n').matchAll(new RegExp(VARIANT_REF.source, 'g'))].map((m) => m[1]));
    return c.variants.filter((v) => ids.size === 0 || ids.has(v.id));
  };

  it('ninguna vista del capítulo, renderizada bajo el candado, contiene un fragmento `leaks` de sus preguntas', () => {
    const found: string[] = [];
    let checked = 0;
    for (const c of CHAPTERS) {
      const hidden = concealedKeys(c.id, true);
      for (const q of questionsOf(c.id)) for (const v of variantsOf(q)) for (const stage of c.stages) {
        const def = STAGE_VIEWS.find((s) => s.id === stage)!;
        useDl.getState().setChapter(c.id);
        useDl.getState().setVariant(v.id);
        const view = buildView(c.id, v.id, selOf(v), Number.MAX_SAFE_INTEGER);
        const text = textOf(renderLive(createElement(def.Component, { view, hidden, locked: true, reducedMotion: true })));
        checked += 1;
        const folded = fold(text);
        for (const leak of q.leaks) if (folded.includes(fold(leak))) found.push(`${q.id} · ${v.id} · ${stage}: «${leak}»`);
      }
    }
    expect(checked).toBeGreaterThan(200);
    expect(found).toEqual([]);
  });

  it('item 4: ninguna vista de investigación del laboratorio nombra el mecanismo de un incidente, en los 14 casos, abierta o con candado', () => {
    const MECHANISM = /restrictedToGold|dimensionDedupe|ignoreRecordedVersions|dedupePolicy|evidenceLoss|emissionGaps|Gold proyecta|proyecta el atributo|INC\d|[Ii]ncidentes? \d|escenario [SE]\d|\b(?:S0|E[1-8]|RG)\b/;
    const c = chapter(16);
    expect(c.variants.length).toBe(14);
    const views = ['graph', 'columns', 'records', 'impact', 'rootcause'] as const;
    const found: string[] = [];
    for (const v of c.variants) for (const locked of [false, true]) for (const id of views) {
      const def = STAGE_VIEWS.find((s) => s.id === id)!;
      useDl.getState().setChapter(16);
      useDl.getState().setVariant(v.id);
      const view = buildView(16, v.id, selOf(v), Number.MAX_SAFE_INTEGER);
      const html = renderLive(createElement(def.Component, { view, hidden: locked ? concealedKeys(16, true) : new Set<string>(), locked, reducedMotion: true }));
      const hit = MECHANISM.exec(textOf(html)) ?? MECHANISM.exec(html.replace(/data-testid="[^"]*"/g, ''));
      if (hit) found.push(`${v.id} · ${id} · locked=${locked}: «${hit[0]}»`);
    }
    expect(found).toEqual([]);
  });

  it('item 1: la cabecera del capítulo 16 bajo candado rotula el selector «Caso A…» igual que la pregunta y el panel', () => {
    useDl.getState().setChapter(16);
    useDl.getState().setVariant(chapter(16).variants[0].id);
    const html = renderLive(createElement(Header, { libraryHref: '#/', term: 'Linaje', locked: true }));
    const options = [...html.matchAll(/<option[^>]*>([^<]*)<\/option>/g)].map((m) => m[1]);
    const cases = options.filter((o) => /^(Caso|Variante) [A-Z]$/.test(o));
    expect(cases).toEqual(chapter(16).variants.map((_, i) => `Caso ${String.fromCharCode(65 + i)}`));
    expect(html).not.toContain('Variante A');
    // En el capítulo 3 sigue siendo «Variante X» y las opciones no exponen el id.
    useDl.getState().setChapter(3);
    const h3 = renderLive(createElement(Header, { libraryHref: '#/', term: 'Linaje', locked: true }));
    expect([...h3.matchAll(/<option[^>]*>(Variante [A-Z])<\/option>/g)].length).toBe(chapter(3).variants.length);
    expect(h3).not.toMatch(/value="e6"/);
  });

  it('item 2: ninguna pregunta nombra bajo candado un mecanismo, un valor del cambio ni una causa en su enunciado, contexto o demostración', () => {
    const SPOILERS = /dimensionDedupe|reprocesamiento legítimo|pasa a 550\.000|pierde su registro|restrictedToGold|La recuperación añade|se omite/;
    for (const q of QUESTIONS) expect(visibleText(resolveQuestion(q, true)), q.id).not.toMatch(SPOILERS);
    for (const id of ['q7-2', 'q11-1', 'q12-3', 'q8-3']) expect(question(id).prompt, id).toContain('{{v:');
  });

  it('item 2: las vistas no imprimen identificadores internos ni paréntesis anidados', () => {
    const view = viewOf(12, 'inc5');
    const html = textOf(renderLive(createElement(RootCauseView, { view, hidden: new Set<string>(), locked: false, reducedMotion: true })));
    expect(html).not.toMatch(/escenario S0|restrictedToGold/);
    const impact = textOf(renderLive(createElement(ImpactView, { view: viewOf(11, 'doc-rg'), hidden: new Set<string>(), locked: false, reducedMotion: true })));
    expect(impact).not.toContain('restrictedToGold');
    const nested = (s: string) => /\([^()]*\([^()]*\)/.test(s);
    expect(nested(html)).toBe(false);
  });

  it('item 3: el veredicto de la consulta histórica se oculta bajo el candado y las cifras siguen visibles', () => {
    const view = viewOf(10, 'e7-asof');
    const locked = textOf(renderLive(createElement(VersionComparator, { view, hidden: concealedKeys(10, true), locked: true, reducedMotion: true })));
    expect(locked).not.toMatch(/no coincide|Reconstrucción exacta/);
    expect(locked).toContain('280.000');
    expect(locked).toContain('295.000');
    expect(concealedKeys(10, true).has('versions:verdict')).toBe(true);
    const open = textOf(renderLive(createElement(VersionComparator, { view, hidden: new Set<string>(), locked: false, reducedMotion: true })));
    expect(open).toMatch(/no coincide/);
  });

  it('item 3: la completitud del catálogo oculta lecturas no declaradas y la marca de linaje incompleto, y deja los falsos negativos', () => {
    const view = viewOf(13, 'inc11');
    const hidden = concealedKeys(13, true);
    expect(hidden.has('catalog:reads')).toBe(true);
    expect(hidden.has('catalog:record')).toBe(false);
    const t = textOf(renderLive(createElement(CatalogDiscrepancyView, { view, hidden, locked: true, reducedMotion: true })));
    expect(t).not.toMatch(/lecturas no declaradas|linaje incompleto|Ejecuciones sin evidencia/);
    expect(t).toContain('Falsos negativos');
  });

  it('item 5: un diagnóstico no admite más de dos incidentes (ni por la interfaz ni forzando el borrador)', () => {
    useDl.getState().setChapter(16);
    expect(useDl.getState().labToggle(1)).toBe(true);
    expect(useDl.getState().labToggle(3)).toBe(true);
    expect(useDl.getState().labToggle(5), 'un tercero se rechaza').toBe(false);
    expect(useDl.getState().lab.draft).toEqual([1, 3]);
    useDl.setState({ lab: { ...LAB_INITIAL, draft: [1, 3, 5] } });
    expect(useDl.getState().labSubmit()).toBe(false);
    expect(useDl.getState().lab.submitted).toBeNull();
    useDl.setState({ lab: { ...LAB_INITIAL, draft: [1, 3] } });
    expect(useDl.getState().labSubmit()).toBe(true);
  });

  it('item 5: los intentos del laboratorio se reinician al cambiar de modo (entrar en Evaluación)', () => {
    useDl.getState().setChapter(16);
    useDl.setState({ labAttempts: {} });
    useDl.getState().labToggle(9); useDl.getState().labSubmit();
    expect(Object.values(useDl.getState().labAttempts)).toEqual([1]);
    modes.setMode('evaluation', 'clave-7');
    try {
      expect(useDl.getState().labAttempts).toEqual({});
      expect(useDl.getState().lab).toEqual(LAB_INITIAL);
    } finally {
      modes.setMode('exploration', 'clave-7');
    }
  });

  it('el laboratorio ofrece una opción rotulada por cada predicción del dominio (también «se bloquea»)', async () => {
    const { LAB_PREDICTIONS } = await import('../src/simulations/data-lineage/domain');
    const html = renderLive(createElement(LabWorkspace, { view: viewOf(16, chapter(16).variants[0].id), hidden: new Set<string>(), locked: false, reducedMotion: true }));
    for (const p of LAB_PREDICTIONS) expect(html, p).toMatch(new RegExp(`data-testid="lab-predict-${p}"[^>]*/> [A-ZÁ][^<]+</label>`));
    expect(html).not.toContain('undefined');
  });

  it('ronda 3 · q5-3: pide el valor que decide la disposición (que solo da el inspector) y la vista no lo da hecho', () => {
    const q = question('q5-3');
    expect(q.prompt).toMatch(/qué valor/i);
    expect(q.evidence).toEqual(['rec:values', 'rec:rule']);
    const view = viewOf(5, 's0');
    const html = textOf(renderLive(createElement(ContributionsView, { view, hidden: concealedKeys(5, true), locked: true, reducedMotion: true })));
    // La vista de contribuciones dice la regla y el estado, pero no el importe de T004 ni la conclusión «es negativo».
    expect(fold(html)).not.toContain('es negativo');
    const amount = /es (-?[\d.]+):/.exec(q.answer)?.[1];
    expect(amount, 'el importe sale del motor y figura en la respuesta').toBeDefined();
    expect(html).not.toMatch(new RegExp(`T004[^.]*${amount!.replace(/[.-]/g, '\\$&')}`));
  });

  it('G03 r3 · q5-2/q5-3: bajo candado el inspector da la DEFINICIÓN de la regla y los valores, no el veredicto por fila', () => {
    for (const id of ['q5-2', 'q5-3']) expect(question(id).evidence, id).toContain('rec:rule');
    const hidden = concealedKeys(5, true);
    expect(hidden.has('rec:rule')).toBe(false);
    useDl.getState().setChapter(5);
    useDl.getState().setVariant('s0');
    const view = viewOf(5, 's0');
    const html = textOf(renderLive(createElement(RecordInspector, { view, hidden, locked: true, reducedMotion: true })));
    expect(fold(html)).toContain('regla de validacion importe-positivo@1: importe_cop > 0');
    expect(fold(html)).not.toMatch(/rechazad|no cumple la regla|negativo/);
  });

  it('ronda 3 · q13-2: bajo candado la fila de discrepancia da el estado y quién la afirma, sin la frase que interpreta la evidencia', () => {
    for (const id of ['inc1', 'inc2']) {
      const view = viewOf(13, id);
      const locked = textOf(renderLive(createElement(CatalogDiscrepancyView, { view, hidden: concealedKeys(13, true), locked: true, reducedMotion: true })));
      expect(concealedKeys(13, true).has('catalog:why')).toBe(true);
      expect(locked, id).toMatch(/Lo afirma: (el catálogo|la ejecución)/);
      expect(fold(locked), id).not.toMatch(/contradice|no la declara|no hay evidencia para verificarla/);
      const open = textOf(renderLive(createElement(CatalogDiscrepancyView, { view, hidden: new Set<string>(), locked: false, reducedMotion: true })));
      expect(fold(open), id).toMatch(/contradice|no la declara/);
    }
  });

  it('ronda 3 · la prueba de fugas ignora mayúsculas y tildes', () => {
    expect(fold('MULTIPLICIDAD Él')).toBe(fold('multiplicidad el'));
  });
});