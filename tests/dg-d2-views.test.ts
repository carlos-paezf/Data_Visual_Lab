/**
 * Pruebas del Incremento D, agente D2: modelos y vistas de comparador, ciclo de vida, autorizaciones y contrato.
 * Los modelos leen la ejecución congelada (I16): ninguna vista ejecuta el motor.
 */
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { CHAPTERS } from '../src/simulations/data-governance/content/chapters';
import { CH7_SCRIPT } from '../src/simulations/data-governance/content/chapters/ch07';
import { CH9_SCRIPT } from '../src/simulations/data-governance/content/chapters/ch09';
import { CH10_SCRIPT } from '../src/simulations/data-governance/content/chapters/ch10';
import { CH11_SCRIPT } from '../src/simulations/data-governance/content/chapters/ch11';
import { comparatorModel } from '../src/simulations/data-governance/state/models/comparator';
import { INC7_SCRIPT, INC8_SCRIPT, lifecycleModel } from '../src/simulations/data-governance/state/models/lifecycle';
import { grantsModel } from '../src/simulations/data-governance/state/models/grants';
import { CONTRACT_VARIANTS, contractModel } from '../src/simulations/data-governance/state/models/contract';
import { runExecutions } from '../src/simulations/data-governance/state/run';
import { runScript } from '../src/simulations/data-governance/state/script';
import { PHASE_COUNT } from '../src/simulations/data-governance/state/model';
import { buildView } from '../src/simulations/data-governance/state/view';
import { ComparatorView } from '../src/simulations/data-governance/components/views/ComparatorView';
import { ContractView } from '../src/simulations/data-governance/components/views/ContractView';
import { GrantsView } from '../src/simulations/data-governance/components/views/GrantsView';
import { LifecycleView } from '../src/simulations/data-governance/components/views/LifecycleView';
import { renderLive, textOf } from './dg-c-render';

const NONE: ReadonlySet<string> = new Set();
const props = (chapter: number, variant: string, position = PHASE_COUNT) => ({ view: buildView(chapter, variant, position), hidden: NONE, locked: false, reducedMotion: true });

describe('modelo del comparador', () => {
  it('M19: la diferencia entre dos totales válidos aísla a un titular (A − B = 600 000, C07)', () => {
    const r = comparatorModel(runScript(CH9_SCRIPT), 'M19-A-v1').reconstruction!;
    expect(r.blocked).toBe(false);
    expect(r.difference).toBe(600_000);
    expect(r.isolated).toEqual(['C07']);
  });

  it('M19 bajo la política v2: la segunda consulta se deniega y no hay diferencia', () => {
    const r = comparatorModel(runScript(CH9_SCRIPT), 'M19-B-v2').reconstruction!;
    expect(r.blocked).toBe(true);
    expect(r.difference).toBeNull();
  });

  it('M05: enmascarar deja distinguibles a los titulares y los identificadores siguen en claro', () => {
    const m = comparatorModel(runScript(CH9_SCRIPT), 'M05');
    expect(m.masks.map((x) => x.column).sort()).toEqual(['correo', 'documento']);
    for (const x of m.masks.filter((y) => y.column === 'documento')) expect(x.distinctProtected).toBe(x.distinctOriginal);
    expect(m.identifiersInClear.length).toBeGreaterThan(0);
  });

  it('M24: la proyección elimina cuatro columnas y el identificador llega como seudónimo', () => {
    const m = comparatorModel(runScript(CH9_SCRIPT), 'M24');
    expect(m.dropped).toEqual(['nombre', 'documento', 'correo', 'consentimiento_marketing']);
    expect(m.pseudonyms[0].reversedIfUnkeyed).toBeGreaterThan(m.pseudonyms[0].reversed);
  });

  it('M25: se ordena por el valor protegido', () => {
    const s = comparatorModel(runScript(CH9_SCRIPT), 'M25').sort!;
    expect(s.columns[0].distinctProtected).toBe(1);
  });

  it('el modelo no escribe en la ejecución y se memoiza por ejecución y solicitud', () => {
    const run = runScript(CH9_SCRIPT);
    expect(comparatorModel(run, 'M05')).toBe(comparatorModel(run, 'M05'));
  });
});

describe('modelo del ciclo de vida', () => {
  it('M14: seis de las nueve unidades se difieren por la conservación y todas se ejecutan al levantarla', () => {
    const m = lifecycleModel(runScript(CH10_SCRIPT));
    expect(m.units).toHaveLength(9);
    expect(m.counts.executed).toBe(9);
    expect(m.holds[0].id).toBe('H-01');
    expect(m.contradictions).toHaveLength(0);
    const first = m.ticks[0];
    expect(m.units.filter((u) => u.at[first] === 'ejecutada')).toHaveLength(3);
    expect(m.units.filter((u) => u.at[first] === 'diferida')).toHaveLength(6);
    expect(m.quarantine.some((x) => x.subjects.includes('C05'))).toBe(true);
  });

  it('incidente 7: tres registros fuera de retención con un tick de retraso', () => {
    const m = lifecycleModel(runScript(INC7_SCRIPT), 'incidente-7');
    expect(m.overdue).toHaveLength(3);
    expect(m.overdue[0].overdueBy).toBe(1);
    expect(m.outOfRetention).toBe(3);
  });

  it('incidente 8: la supresión ignora la conservación y el detector encuentra la contradicción', () => {
    const m = lifecycleModel(runScript(INC8_SCRIPT), 'incidente-8');
    expect(m.contradictions.length).toBe(6);
    expect(m.contradictions[0].kind).toBe('suppressed-and-held');
    expect(m.timeline.some((e) => e.ignoredHold)).toBe(true);
  });
});

describe('modelo de autorizaciones y excepciones', () => {
  it('EX-01: vigente mientras rige, vencida al cumplirse el plazo, y las solicitudes dependientes quedan listadas', () => {
    const m = grantsModel(runScript(CH7_SCRIPT));
    const ex = m.rows.find((r) => r.id === 'EX-01')!;
    expect(ex.kind).toBe('excepcion');
    expect(ex.states[0]).toBe('active');
    expect(ex.states[ex.states.length - 1]).toBe('expired');
    expect(ex.scope.purposes.length).toBeGreaterThan(0);
    expect(m.evaluations.map((e) => e.requestId)).toEqual(['M13a', 'M13c', 'M13b']);
  });
});

describe('modelo del contrato', () => {
  it('cada una de las cuatro variantes del dominio informa exactamente las infracciones que declara', () => {
    expect(CONTRACT_VARIANTS).toHaveLength(4);
    for (const v of CONTRACT_VARIANTS) expect(contractModel(v).matchesExpected, v).toBe(true);
    expect(contractModel('cumplido').violations).toHaveLength(0);
  });

  it('la finalidad violada coincide con el uso registrado por el incidente 3', () => {
    const run = runScript(CH11_SCRIPT);
    const m = contractModel('finalidad-violada', run);
    expect(m.use).not.toBeNull();
    expect(m.checks.find((c) => c.id === 'purpose')!.delivered).toBe(m.use!.used);
  });
});

describe('vistas', () => {
  it('cada vista se dibuja en cada variante y fase sin ejecutar el motor otra vez (I16)', () => {
    for (const s of [CH7_SCRIPT, CH9_SCRIPT, CH10_SCRIPT, CH11_SCRIPT]) runScript(s);
    runScript(INC7_SCRIPT); runScript(INC8_SCRIPT);
    const before = runExecutions();
    const plan: [number, typeof LifecycleView][] = [[7, GrantsView], [7, ComparatorView], [8, ComparatorView], [9, ComparatorView], [10, LifecycleView], [11, ContractView]];
    for (const [id, View] of plan) {
      for (const v of CHAPTERS.find((c) => c.id === id)!.variants) for (let p = 0; p <= PHASE_COUNT; p++) renderLive(createElement(View, props(id, v.id, p)));
    }
    expect(runExecutions()).toBe(before);
  });

  it('las matrices son rejillas con una sola celda en el orden del Tab y estados con glifo y texto', () => {
    const html = renderLive(createElement(LifecycleView, props(10, 'm14')));
    const grids = html.match(/<table[^>]*role="grid"[\s\S]*?<\/table>/g) ?? [];
    expect(grids.length).toBeGreaterThan(0);
    for (const g of grids) expect((g.match(/tabindex="0"/g) ?? []).length, 'celdas con tabindex=0').toBe(1);
    for (const td of html.match(/<td[^>]*data-state="[^"]+"[^>]*>[\s\S]*?<\/td>/g) ?? []) expect(textOf(td).trim()).toMatch(/^\S+ \S+/);
  });

  it('el ciclo de vida con candado enmascara unidades, línea de tiempo, cuarentena, retención y detector', () => {
    const hidden = new Set(['lifecycle:units', 'lifecycle:timeline', 'lifecycle:quarantine', 'lifecycle:retention', 'lifecycle:detector']);
    const html = renderLive(createElement(LifecycleView, { ...props(10, 'inc8'), hidden, locked: true }));
    expect((html.match(/data-masked="true"/g) ?? []).length).toBe(5);
    expect(html).not.toContain('data-testid="lifecycle-i9"');
    expect(html).not.toContain('data-testid="lifecycle-units"');
  });

  it('el detector del incidente 8 aparece en su variante y no en el flujo sano', () => {
    expect(renderLive(createElement(LifecycleView, props(10, 'inc8')))).toContain('data-found="true"');
    expect(renderLive(createElement(LifecycleView, props(10, 'm14')))).not.toContain('data-contradiction=');
  });

  it('el contrato se rotula como ejemplo ficticio y distingue contrato de política', () => {
    const text = textOf(renderLive(createElement(ContractView, props(11, 'esquema-roto'))));
    expect(text).toContain('ficticio');
    expect(text).toMatch(/Un contrato no es una política/);
  });
});
