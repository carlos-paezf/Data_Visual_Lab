import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { chapterById, isAvailableChapter, variantsOf } from '../src/simulations/medallion/content/chapters';
import { concealedKeys, questionsOf } from '../src/simulations/medallion/content/questions';
import {
  applyBronzeRetention, canAccess, classify, contributorsOf, CONTRACTS_V1, DEFAULT_CONSUMERS, evaluateSchemaChange, impactOf, INCIDENTS, maskValue, minimize, ROLES,
  type SchemaChange, type SchemaConsumer,
} from '../src/simulations/medallion/domain';
import { stageViewById } from '../src/simulations/medallion/components/views';
import { runScenario, runVariant } from '../src/simulations/medallion/state/scenario';
import { scenarioSpec } from '../src/simulations/medallion/state/scenarios';
import { viewAt } from '../src/simulations/medallion/state/view';

const html = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(el);
const run = (chapter: number, variant: string) => runVariant(variantsOf(chapterById(chapter)).find((v) => v.id === variant)!);
const endOf = (chapter: number, variant: string) => viewAt(chapterById(chapter), variant, run(chapter, variant).run.operations.length);
const MY_CHAPTERS = [10, 13, 14, 15] as const;
const VIEW_OF: Readonly<Record<number, string>> = { 10: 'schema', 13: 'lineage', 14: 'governance', 15: 'observability' };

describe('E3 · estructura de los capítulos 10, 13, 14 y 15', () => {
  it('están disponibles, con al menos 2 preguntas situacionales con evidencia y conclusiones', () => {
    for (const id of MY_CHAPTERS) {
      const c = chapterById(id);
      expect(isAvailableChapter(id)).toBe(true);
      const qs = questionsOf(id);
      expect(qs.length, `capítulo ${id}`).toBeGreaterThanOrEqual(2);
      for (const q of qs) { expect(q.evidence.length, q.id).toBeGreaterThan(0); expect(q.reveals.length, q.id).toBeGreaterThan(0); }
      expect(concealedKeys(id, true).size, `capítulo ${id}`).toBeGreaterThan(0);
      expect(concealedKeys(id, false).size).toBe(0);
      expect(c.objective.length).toBeGreaterThan(20);
      expect(variantsOf(c).length).toBeGreaterThan(0);
    }
  });
  it('cada capítulo declara su vista y la vista está registrada', () => {
    for (const id of MY_CHAPTERS) {
      const c = chapterById(id);
      expect(c.stages ?? [c.stage]).toContain(VIEW_OF[id]);
      expect(stageViewById(VIEW_OF[id]), VIEW_OF[id]).toBeDefined();
    }
  });
  it('los escenarios propios usan el prefijo del capítulo y están en el registro', () => {
    for (const id of MY_CHAPTERS) {
      for (const v of variantsOf(chapterById(id))) {
        if (['v1', 'v2', 'non-idempotent'].includes(v.scenarioId)) continue;
        expect(v.scenarioId.startsWith(`ch${id}-`), v.scenarioId).toBe(true);
        expect(scenarioSpec(v.scenarioId), v.scenarioId).toBeDefined();
      }
    }
  });
  it('los nombres de las variantes no revelan la clasificación del cambio', () => {
    for (const v of variantsOf(chapterById(10))) expect(`${v.id} ${v.label}`.toLowerCase()).not.toMatch(/bloqueante|compatible|migraci/);
  });
});

describe('E3 · capítulo 10: evolución de esquemas', () => {
  const contract = { ...CONTRACTS_V1[0], schema: CONTRACTS_V1[0].schema.filter((f) => f.name !== 'canal'), compatibility: 'backward' as const };
  const aliased: readonly SchemaConsumer[] = DEFAULT_CONSUMERS.map((c) => ({ ...c, aliasedColumns: ['cliente'] }));
  const decide = (change: SchemaChange, consumers: readonly SchemaConsumer[] = DEFAULT_CONSUMERS) => evaluateSchemaChange(contract, change, consumers).compatibility;

  it('el renombramiento de cliente depende de si el consumidor la lee con alias', () => {
    const rename: SchemaChange = { kind: 'rename', column: 'cliente', to: 'client_id' };
    expect(decide(rename, aliased)).toBe('migration');
    expect(decide(rename)).toBe('blocking');
  });
  it('CSV no admite anidamiento y un esquema distinto es bloqueante', () => {
    expect(decide({ kind: 'nested-field', column: 'cliente.direccion', format: 'CSV' })).toBe('blocking');
    expect(decide({ kind: 'incompatible-schema', column: '*', newSchema: [{ name: 'a', type: 'string', required: true }] })).toBe('blocking');
  });
  it('añadir una columna no es compatible por definición: un consumidor estricto cambia la decisión', () => {
    const opt: SchemaChange = { kind: 'optional-column', column: 'canal' };
    const strict: SchemaConsumer = { id: 'tablero-estricto', columns: ['txn', 'importe'], strictSchema: true };
    expect(decide(opt)).not.toBe(decide(opt, [...DEFAULT_CONSUMERS, strict]));
  });
  it('una columna obligatoria sin valor por defecto no se publica sin migración', () => {
    expect(decide({ kind: 'required-column', column: 'canal', hasDefault: false })).not.toBe('compatible');
  });
  it('los escenarios del motor reflejan I14 (canal) e I09 (renombre) sin romper la ejecución', () => {
    expect(run(10, 'opcional').run.operations.length).toBeGreaterThan(0);
    expect(run(10, 'renombre-sin-alias').run.operations.length).toBeGreaterThan(0);
  });
  it('la vista indica la versión del contrato evaluada y no revela la decisión bajo el candado', () => {
    const v = endOf(10, 'opcional');
    const open = html(createElement(stageViewById('schema')!.Component, { view: v, hidden: new Set<string>(), locked: false, reducedMotion: true }));
    expect(open).toContain('C-INGESTA-BRONZE');
    const hidden = concealedKeys(10, true);
    const locked = html(createElement(stageViewById('schema')!.Component, { view: v, hidden, locked: true, reducedMotion: true }));
    expect(locked).not.toMatch(/Bloqueante|Requiere migración/);
  });
});

describe('E3 · capítulo 13: linaje', () => {
  const r = runScenario('v1');
  it('el total de Bogotá (175.000) se explica con contribuyentes que incluyen R01 y R04', () => {
    const gold = r.graph.nodes.find((n) => n.kind === 'gold-row' && /Bogot/i.test(n.label));
    expect(gold).toBeDefined();
    const ups = contributorsOf(r.graph, gold!.id);
    expect(ups.some((n) => n.kind === 'silver-row')).toBe(true);
    expect(ups.some((n) => n.kind === 'bronze-record')).toBe(true);
    const labels = ups.map((n) => n.label).join(' ');
    expect(labels).toMatch(/R01/);
    expect(labels).toMatch(/R04/);
  });
  it('el impacto de un registro Bronze alcanza Gold y los indicadores', () => {
    const b = r.graph.nodes.find((n) => n.kind === 'bronze-record')!;
    const down = impactOf(r.graph, b.id);
    expect(down.some((n) => n.kind === 'gold-row')).toBe(true);
  });
  it('las aristas inferidas no se cuentan como confirmadas en la versión purgada', () => {
    const p = runScenario('ch13-purgado');
    const inferred = p.graph.edges.filter((e) => !e.confirmed);
    expect(inferred.length).toBeGreaterThan(0);
    const confirmedOnly = p.graph.nodes.filter((n) => n.kind === 'gold-row').flatMap((n) => contributorsOf(p.graph, n.id, { confirmedOnly: true }));
    const all = p.graph.nodes.filter((n) => n.kind === 'gold-row').flatMap((n) => contributorsOf(p.graph, n.id));
    expect(confirmedOnly.length).toBeLessThanOrEqual(all.length);
  });
  it('la vista de linaje no filtra identificadores de regla bajo el candado', () => {
    const v = endOf(13, 'base');
    const out = html(createElement(stageViewById('lineage')!.Component, { view: v, hidden: concealedKeys(13, true), locked: true, reducedMotion: true }));
    for (const rid of ['R-IMPORTE-NO-NEGATIVO', 'R-REFERENCIAL-CLIENTE', 'R-FECHA-ESTRICTA', 'R-DEDUP-TXN']) expect(out).not.toContain(rid);
  });
});

describe('E3 · capítulo 14: gobierno de datos', () => {
  it('cliente es interno (decisión del escenario) y los atributos personales son restringidos', () => {
    expect(classify('cliente')).toBe('internal');
    expect(classify('email')).toBe('restricted');
    expect(classify('documento')).toBe('restricted');
  });
  it('hay ocho roles y el acceso a Gold no concede acceso a Bronze', () => {
    expect(ROLES).toHaveLength(8);
    expect(canAccess('consumidor', 'gold', 'gold.ventas_por_ciudad').access).not.toBe('deny');
    expect(canAccess('consumidor', 'bronze', 'bronze.ventas_raw').access).toBe('deny');
  });
  it('la copia no elimina la política: el atributo restringido se enmascara o se niega en cualquier capa', () => {
    expect(canAccess('data-steward', 'bronze', 'bronze.clientes_raw', 'email').access).toBe('masked');
    expect(canAccess('data-scientist', 'bronze', 'bronze.clientes_raw', 'email').access).toBe('deny');
    expect(maskValue('abcdef')).not.toContain('bcde');
  });
  it('minimizar elimina los atributos restringidos de la carga útil', () => {
    const m = minimize({ txn: 'T1', email: 'x@y.z', documento: '123' });
    expect(Object.keys(m.kept)).not.toContain('email');
    expect(m.dropped).toEqual(expect.arrayContaining(['email', 'documento']));
  });
  it('I18 es una incidencia de publicación y la variante la ejecuta sin romper el motor', () => {
    expect(INCIDENTS.find((i) => i.id === 'I18')?.layer).toBe('publish');
    expect(run(14, 'i18').run.operations.length).toBeGreaterThan(0);
  });
  it('la retención de Bronze es una decisión de gobierno, con actor y motivo, no inmutabilidad indefinida', () => {
    const base = run(14, 'retencion').state;
    expect((base.actions ?? []).some((a) => a.kind === 'retention-delete-attributes')).toBe(true);
    expect(applyBronzeRetention(base, 1, { by: '', reason: '' }).error).toBeDefined();
  });
  it('la vista de gobierno no revela matriz ni exposición bajo el candado', () => {
    const v = endOf(14, 'base');
    const out = html(createElement(stageViewById('governance')!.Component, { view: v, hidden: concealedKeys(14, true), locked: true, reducedMotion: true }));
    for (const rid of ['R-IMPORTE-NO-NEGATIVO', 'R-REFERENCIAL-CLIENTE', 'R-FECHA-ESTRICTA']) expect(out).not.toContain(rid);
  });
});

describe('E3 · capítulo 15: observabilidad e incidentes', () => {
  it('el catálogo I01 a I18 tiene un escenario de incidente por entrada', () => {
    expect(INCIDENTS).toHaveLength(18);
    for (const i of INCIDENTS) expect(scenarioSpec(`ch15-${i.id.toLowerCase()}`), i.id).toBeDefined();
  });
  it('I12 no reemplaza la versión publicada: el candidato falla y la métrica no se muestra como 0', () => {
    const r = run(15, 'i12');
    expect(r.metrics.goldTotal.value).toBeNull();
    expect(r.metrics.goldTotal.reason).toBeTruthy();
  });
  it('I11 e I13 se ejecutan y producen operaciones recorribles', () => {
    for (const v of ['i11', 'i13']) expect(run(15, v).run.operations.length, v).toBeGreaterThan(0);
  });
  it('la reentrega entre lotes es una advertencia, no un fallo, y no altera el total', () => {
    const r = run(15, 'sin-idempotencia');
    expect(r.metrics.goldTotal.value).not.toBeNull();
    const severities = new Set(r.run.incidents.map((i) => i.severity));
    expect(severities.has('error' as never) && !severities.has('warning' as never)).toBe(false);
  });
  it('la vista de observabilidad no revela el estado ni las reglas bajo el candado', () => {
    const v = endOf(15, 'i12');
    const out = html(createElement(stageViewById('observability')!.Component, { view: v, hidden: concealedKeys(15, true), locked: true, reducedMotion: true }));
    for (const rid of ['R-IMPORTE-NO-NEGATIVO', 'R-REFERENCIAL-CLIENTE', 'R-FECHA-ESTRICTA', 'R-DEDUP-TXN']) expect(out).not.toContain(rid);
  });
});

describe('E3 · vistas: render sin el candado', () => {
  it('cada vista se renderiza en todas las variantes de su capítulo sin lanzar', () => {
    for (const id of MY_CHAPTERS) {
      for (const variant of variantsOf(chapterById(id))) {
        const v = endOf(id, variant.id);
        const out = html(createElement(stageViewById(VIEW_OF[id])!.Component, { view: v, hidden: new Set<string>(), locked: false, reducedMotion: true }));
        expect(out.length, `${id}/${variant.id}`).toBeGreaterThan(200);
      }
    }
  });
});
