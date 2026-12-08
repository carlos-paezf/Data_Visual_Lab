import { describe, expect, it } from 'vitest';
import { AVAILABLE_CHAPTERS, CHAPTERS, chapterById, variantsOf } from '../src/simulations/medallion/content/chapters';
import { CLOSING_KEYS } from '../src/simulations/medallion/content/chapters/common';
import { BF_LISTINGS } from '../src/simulations/medallion/content/chapters/e2-listings';
import { narrate } from '../src/simulations/medallion/content/narrative';
import { concealedKeys, ELEMENT_KEYS, QUESTIONS, questionsOf } from '../src/simulations/medallion/content/questions';
import { CODE_KINDS, LISTINGS } from '../src/simulations/medallion/domain/code';
import { CONTRACTS_V1, CONTRACTS_V2, diffContracts } from '../src/simulations/medallion/domain/contracts';
import { labAccept, labExecute, labTable } from '../src/simulations/medallion/domain/lab';
import * as D from '../src/simulations/medallion/domain';
import { scenarioIds, scenarioSpec } from '../src/simulations/medallion/state/scenarios';
import { runVariant } from '../src/simulations/medallion/state/scenario';
import { conditionSql, contractTableSql } from '../src/simulations/medallion/components/views/ContractCode';
import { gateSql } from '../src/simulations/medallion/components/views/GateCode';
import { quarantineSql } from '../src/simulations/medallion/components/views/QuarantineCode';
import { GLOSSARY, termById } from '../src/shared/glossary/glossary';

/**
 * Lote C (contenido) del Incremento F: cierre de cada capítulo (R3-11, R3-12), contrato de la narrativa (R1-02), listados (R1-04, R1-08,
 * R1-09), limitaciones declaradas (R1-10, R1-14, R2-14, R2-16) y cifras de la prosa comparadas con el motor.
 */

const variantRun = (chapterId: number, variantId: string) => runVariant(variantsOf(chapterById(chapterId)).find((v) => v.id === variantId)!);
const total = (chapterId: number, variantId: string) => variantRun(chapterId, variantId).metrics.goldTotal.value;
const fmt = (n: number): string => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const chapterText = (id: number): string => {
  const c = chapterById(id);
  return [c.conclusion, ...c.limitations, c.prerequisite ?? '', ...(c.notes ?? [])].join(' ');
};
const allProse = (): string[] => [
  ...CHAPTERS.flatMap((c) => [c.objective, c.guide ?? '', c.intro ?? '', c.conclusion, ...c.limitations, c.prerequisite ?? '', ...(c.notes ?? []), ...(c.variants ?? []).flatMap((v) => [v.label, v.note])]),
  ...QUESTIONS.flatMap((q) => [q.prompt, q.objective, q.context, q.demo, q.answer, q.why, ...q.misconceptions]),
];

describe('Contenido: cierre de cada capítulo (R3-11 y R3-12)', () => {
  it('los 16 capítulos tienen conclusión, limitaciones no vacías y declaran que los datos son sintéticos y el código ilustrativo', () => {
    expect(AVAILABLE_CHAPTERS.length).toBe(16);
    for (const c of CHAPTERS) {
      expect(typeof c.conclusion, `cap. ${c.id}`).toBe('string');
      expect(c.conclusion.length, `cap. ${c.id}: conclusión`).toBeGreaterThan(80);
      expect(c.limitations.length, `cap. ${c.id}: limitaciones`).toBeGreaterThanOrEqual(2);
      for (const l of c.limitations) expect(l.trim().length, `cap. ${c.id}`).toBeGreaterThan(30);
      expect(new Set(c.limitations).size, `cap. ${c.id}: limitaciones repetidas`).toBe(c.limitations.length);
      const joined = norm(c.limitations.join(' '));
      expect(joined, `cap. ${c.id}`).toContain('sinteticos');
      expect(joined, `cap. ${c.id}`).toContain('ilustrativos');
    }
  });

  it('el prerrequisito, cuando existe, remite a un simulador previo por su nombre; los capítulos 4, 5, 8 y 13 lo declaran', () => {
    const SIMULATORS = ['Calidad e integridad de datos', 'ETL frente a ELT', 'Integración frente a federación'];
    for (const c of CHAPTERS) if (c.prerequisite !== undefined) expect(SIMULATORS.some((s) => c.prerequisite!.includes(`«${s}»`)), `cap. ${c.id}`).toBe(true);
    expect(chapterById(4).prerequisite).toContain('Calidad e integridad de datos');
    expect(chapterById(8).prerequisite).toContain('Calidad e integridad de datos');
    expect(chapterById(5).prerequisite).toContain('Integración frente a federación');
    expect(chapterById(13).prerequisite).toContain('Integración frente a federación');
  });

  it('la conclusión y las limitaciones son elementos registrados que el candado oculta en todos los capítulos y ninguna pregunta usa como evidencia', () => {
    for (const k of CLOSING_KEYS) expect(ELEMENT_KEYS[k], k).toMatch(/^Conclusión/);
    for (const q of QUESTIONS) {
      for (const k of CLOSING_KEYS) {
        expect(q.reveals, `${q.id}`).toContain(k);
        expect(q.evidence, `${q.id}`).not.toContain(k);
      }
    }
    for (const c of CHAPTERS) {
      const hidden = concealedKeys(c.id, true);
      for (const k of CLOSING_KEYS) expect(hidden.has(k), `cap. ${c.id}: ${k}`).toBe(true);
      expect(concealedKeys(c.id, false).size).toBe(0);
    }
  });

  it('la conclusión no copia la respuesta literal de ninguna pregunta del capítulo', () => {
    for (const c of CHAPTERS) for (const q of questionsOf(c.id)) {
      expect(norm(c.conclusion).includes(norm(q.answer)), `${q.id}`).toBe(false);
      expect(norm(q.answer).includes(norm(c.conclusion)), `${q.id}`).toBe(false);
    }
  });
});

describe('Contenido: limitaciones declaradas (R1-10, R1-14, R2-14, R2-16, laboratorio y política de cuarentena)', () => {
  it('R1-10: el duplicado se aparta antes de validar y R03 no se llama «válido»', () => {
    for (const id of [4, 7, 8]) expect(norm(chapterText(id)), `cap. ${id}`).toMatch(/antes de validar/);
    const bad = allProse().filter((t) => !/^Creer que/.test(t) && /R03[^.]{0,80}(es un dato|son) v[aá]lid|R03 es v[aá]lida|es v[aá]lido pero|dato es v[aá]lido/i.test(t));
    expect(bad).toEqual([]);
    expect(QUESTIONS.find((q) => q.id === 'q4-2')!.prompt).not.toMatch(/v[aá]lida/);
  });

  it('R1-14: el contenido de una entrega rechazada no se conserva; los capítulos 2, 10 y 15 lo declaran y el motor lo cumple', () => {
    for (const id of [2, 10, 15]) expect(norm(chapterText(id)), `cap. ${id}`).toMatch(/no (conserva|se conserva)/);
    const rec = { recordId: 'RX', sourceId: 'ecommerce', format: 'JSON', payload: { txn: 'T1' } } as unknown as D.SourceRecord;
    const d: D.Delivery = { eventId: 'EV-X', sourceId: 'ecommerce', batchId: 'B', dataset: 'bronze.ventas_raw', receivedAt: 1, records: [rec], failure: 'technical-reject' };
    const r = D.ingestDelivery(D.emptyLake(), d);
    expect(r.state.bronze).toHaveLength(0);
    expect(JSON.stringify(r.state.receipts)).not.toContain('T1');
  });

  it('R2-14: los capítulos 6 y 7 declaran lo que el motor no produce, y es cierto', () => {
    expect(norm(chapterText(6))).toMatch(/declarado pero no ejecutado/);
    expect(norm(chapterText(7))).toMatch(/declarado pero no producido/);
    const statuses = new Set<string>();
    for (const id of scenarioIds()) for (const sv of scenarioSpec(id)!.run({}).state.silverVersions) for (const c of sv.checks) statuses.add(c.status);
    expect(statuses.has('technical-error' as never)).toBe(false);
    expect(statuses.has('pending' as never)).toBe(false);
    const types = new Set([...CONTRACTS_V1, ...CONTRACTS_V2].flatMap((c) => [...c.promotionCondition, ...c.publicationCondition].map((x) => x.type)));
    expect(types.has('business-rule' as never)).toBe(false);
  });

  it('R2-16: Silver conserva el código de cliente junto con su token y el detalle de Gold solo expone el token; el capítulo 14 lo declara', () => {
    const v1 = D.scenarioV1();
    const row = v1.state.silverVersions[0].rows[0];
    expect(row.customerId).toBeTruthy();
    expect(row.customerToken).toBeTruthy();
    const detail = v1.state.goldVersions.find((g) => g.productId === 'ventas_detalle')!.rows[0] as D.GoldDetailRow;
    expect(detail.customerToken).toBeTruthy();
    expect(detail.customerId).toBeUndefined();
    expect(norm(chapterText(14))).toMatch(/dentro de silver/);
    expect(norm(chapterText(14))).toMatch(/reidentificar/);
  });

  it('laboratorio: declara I02, I10, I11 e I12 y la política de cuarentena derivada de la promoción', () => {
    const text = chapterText(16);
    for (const i of ['I02', 'I10', 'I11', 'I12']) expect(text).toContain(i);
    expect(norm(text)).toMatch(/politica de cuarentena/);
    expect(norm(text)).toMatch(/politica de promocion/);
  });

  it('con block-all la cuarentena es la misma y los válidos quedan retenidos, no en cuarentena', () => {
    const strict = D.scenarioStrict();
    expect(strict.state.quarantine.map((q) => q.recordId).sort()).toEqual(['R03', 'R05', 'R06', 'R07']);
    expect(strict.run.gates[0].decision).toBe('blocked');
    expect(strict.run.gates[0].held.length + strict.run.gates[0].promoted.length).toBe(7);
    expect(strict.run.gates[0].promoted).toEqual([]);
  });

  it('ningún texto afirma que la aplicación usa Spark, Delta Lake, Iceberg ni Hudi', () => {
    const prose = allProse().join('\n');
    expect(prose).not.toMatch(/Hudi/);
    expect(prose).not.toMatch(/\b(la aplicaci[oó]n|el simulador) (usa|ejecuta|emplea|utiliza) (Spark|Delta|Iceberg)/i);
    for (const k of CODE_KINDS) {
      const l = LISTINGS[k];
      if (/Spark|Delta/.test(l.dialect)) expect(norm(l.dialect), k).toMatch(/ilustrativ/);
    }
  });
});

describe('Contenido: contrato de la narrativa derivado del manifiesto (R1-02)', () => {
  const contractsOf = (r: D.ScenarioResult): Set<string> => {
    const out = new Set<string>();
    r.run.operations.forEach((op, i) => out.add(narrate(op, i + 1, r.run.operations.length, r.state, r.run).contract));
    return out;
  };

  it('la variante 2.0 del capítulo 6 muestra los contratos @2.0 y la base los @1.0', () => {
    const v2 = contractsOf(variantRun(6, 'v2'));
    expect([...v2].every((c) => c.endsWith('@2.0')), [...v2].join(',')).toBe(true);
    const base = contractsOf(variantRun(6, 'base'));
    expect([...base].every((c) => c.endsWith('@1.0')), [...base].join(',')).toBe(true);
  });

  it('una ejecución bloqueada toma el conjunto de contratos de su petición', () => {
    const r = D.runPipeline(D.emptyLake(), { kind: 'initial', deliveries: D.EVENTS_V1, policy: 'block-all', rulesVersion: 'rules-v2', contractVersion: '2.0' } as D.RunRequest);
    expect(r.run.outcome).toBe('blocked');
    const out = contractsOf(r);
    expect([...out].every((c) => c.endsWith('@2.0')), [...out].join(',')).toBe(true);
  });
});

describe('Contenido: listados de código (R1-04, R1-08, R1-09)', () => {
  const yaml = LISTINGS.yaml.lines.map((l) => l.text).join('\n');

  it('R1-08: el YAML sale de CONTRACTS_V1 y contiene cada contrato, regla, umbral y condición', () => {
    for (const c of CONTRACTS_V1) {
      expect(yaml, c.id).toContain(`id: ${c.id}`);
      for (const f of c.schema) expect(yaml, `${c.id}.${f.name}`).toContain(`campo: ${f.name}`);
      for (const r of c.rules) expect(yaml, r).toContain(`id: ${r}`);
      for (const t of Object.keys(c.thresholds)) expect(yaml, t).toContain(`${t}: ${c.thresholds[t]}`);
      for (const cd of [...c.promotionCondition, ...c.publicationCondition]) expect(yaml, cd.id).toContain(`id: ${cd.id}`);
    }
    for (const id of ['GC-COBERTURA-FUENTES', 'GC-CLASIFICACION', 'minSourceCoverage', 'SG-CONSERVACION']) expect(yaml).toContain(id);
  });

  it('R1-08: el SQL de cada contrato incluye la tabla que gobierna, generada desde su esquema', () => {
    for (const c of CONTRACTS_V1) {
      const t = contractTableSql(c).map((l) => l.text).join('\n');
      expect(t).toContain(`CREATE TABLE IF NOT EXISTS ${c.dataset}`);
      for (const f of c.schema) expect(t).toContain(f.name);
      const cond = [...c.promotionCondition, ...c.publicationCondition][0];
      expect(conditionSql(c, cond).map((l) => l.text).join('\n')).toContain(`CREATE TABLE IF NOT EXISTS ${c.dataset}`);
    }
  });

  it('R1-04: el SQL y el PySpark del Backfill pasan por la vista validada y usan batch_id, no «lote» ni Bronze en crudo', () => {
    for (const l of BF_LISTINGS) {
      const text = l.lines.map((x) => x.text).join('\n');
      expect(text, l.id).toMatch(/batch_id/);
      expect(text, l.id).toMatch(/ventas_validadas_v2/);
      expect(text, l.id).not.toMatch(/\blote\b\s*=/);
      expect(text, l.id).not.toMatch(/FROM bronze\.ventas_raw WHERE/);
      expect(text, l.id).not.toMatch(/spark\.table\('bronze\.ventas_raw'\)/);
    }
  });

  it('R1-09: los listados definen lo que usan (ok, evaluado, rechazos) y comparten tablas y columnas', () => {
    const sql = LISTINGS.sql.lines.map((l) => l.text).join('\n');
    expect(sql).toMatch(/AS ok\b/);
    expect(sql).toMatch(/TEMP VIEW evaluado/);
    expect(sql).not.toMatch(/validado_con_fallos/);
    expect(sql).not.toMatch(/FROM rechazos/);
    expect(sql).toMatch(/Window|ROW_NUMBER/);
    const spark = LISTINGS.pyspark.lines.map((l) => l.text).join('\n');
    expect(spark).toMatch(/import functions as F, Window/);
    expect(spark).toMatch(/def gate_bronce_plata/);
    // El detalle de Gold no expone el código de cliente (solo el token), igual que el motor.
    expect(sql).toMatch(/SELECT txn_id, customer_token/);
    expect(spark).toMatch(/customer_token/);
    for (const k of ['sql', 'pandas', 'pyspark'] as const) expect(LISTINGS[k].lines.map((l) => l.text).join('\n'), k).not.toMatch(/\.\.\.\s*$/m);
  });

  it('R1-09: la decisión del gate usa las concesiones y distingue los avisos según la política de la variante', () => {
    const text = (p: Parameters<typeof gateSql>[0]) => gateSql(p).map((l) => l.text).join('\n');
    expect(text('authorized-exception')).toMatch(/calidad\.concesiones/);
    expect(text('reject-affected')).not.toMatch(/calidad\.concesiones/);
    expect(text('allow-warnings')).toMatch(/severidad <> 'aviso'/);
    expect(text('reject-affected')).not.toMatch(/severidad <> 'aviso'/);
  });

  it('R1-09: el listado de cuarentena usa las mismas columnas que el motor (correction_id, target_record_id, field, value)', () => {
    const text = quarantineSql().map((l) => l.text).join('\n');
    expect(text).toMatch(/target_record_id/);
    expect(text).toMatch(/c\.field = 'fecha'/);
    expect(text).not.toMatch(/registro_objetivo|registro_id|ventas_aceptadas/);
  });
});

describe('Contenido: glosario alineado con el motor (R1-05, R1-06, R1-12)', () => {
  const def = (id: string): string => { const t = termById(id)!; return `${t.definition} ${t.note ?? ''}`; };

  it('R1-05: Gold no se define solo como agregación', () => {
    expect(def('gold-layer')).toMatch(/agregados/);
    expect(def('gold-layer')).toMatch(/detalle/);
    expect(def('gold-layer')).not.toMatch(/agrega los datos validados en indicadores/);
  });

  it('R1-06: recepciones, manifiesto, Silver, cuarentena, checkpoint e idempotencia coinciden con el motor', () => {
    expect(def('receipt-log')).toMatch(/también las repetidas y las fallidas/);
    expect(def('receipt-log')).not.toMatch(/ya persistidos/);
    expect(def('publication-manifest')).toMatch(/versiones de Bronze, catálogo, Silver, reglas y contratos/);
    expect(def('silver-layer')).toMatch(/duplicados excedentes/);
    expect(def('silver-layer')).not.toMatch(/solo contiene registros que cumplen/);
    expect(def('quarantine')).toMatch(/duplicados excedentes/);
    expect(def('quarantine-ledger')).toMatch(/abierta o resuelta/);
    expect(def('checkpoint')).toMatch(/huella de la configuración/);
    expect(def('idempotence')).toMatch(/eventId/);
    expect(def('bronze-layer')).toMatch(/no interpreta ni corrige/i);
  });

  it('R1-12: la nube, las capas lógicas y los límites reales de Time Travel están en el glosario y en los capítulos 1, 3 y 11', () => {
    expect(def('medallion')).toMatch(/lógicas/);
    expect(def('lakehouse')).toMatch(/nube/);
    expect(def('time-travel')).toMatch(/respaldo/);
    expect(norm(chapterText(1))).toMatch(/nube/);
    expect(norm(chapterText(3))).toMatch(/nube/);
    expect(norm(chapterText(11))).toMatch(/respaldo/);
    expect(GLOSSARY.filter((t) => t.modules.includes('medallion')).length).toBeGreaterThan(40);
  });

  it('R1-03 y R1-13: ni Bronze se presenta como absoluto ni conserva las recepciones', () => {
    const prose = allProse().join('\n');
    expect(prose).not.toMatch(/ninguna operación posterior modifica ni elimina/);
    expect(prose).not.toMatch(/Bronze conserva todas las recepciones/);
    expect(norm(chapterText(3))).toMatch(/no interpreta ni corrige/i);
    expect(norm(chapterText(2))).toMatch(/no interpreta ni corrige/i);
    expect(norm(chapterById(9).intro ?? '')).toMatch(/registro de recepciones, y no bronze, conserva/);
  });
});

describe('Contenido: cifras de la prosa frente al motor', () => {
  it('escenario base (capítulos 1, 4 y 5): cuatro aceptados, 280.000 y reconciliación con 445.000', () => {
    const v1 = D.scenarioV1();
    expect(v1.state.silverVersions[0].rows.map((r) => r.recordId).sort()).toEqual(['R01', 'R02', 'R04', 'R08']);
    expect(D.EXPECTED.v1.total).toBe(280000);
    expect(total(1, 'base')).toBe(280000);
    const received = D.EVENTS_V1.filter((e) => e.dataset === 'bronze.ventas_raw').flatMap((e) => e.records).map((r) => D.parseAmount(String(r.payload.importe)));
    expect(received).toHaveLength(8);
    const sum = received.reduce<number>((a, b) => a + (b ?? 0), 0);
    expect(sum).toBe(445000);
    expect(sum - 280000).toBe(165000);
    const gold = v1.state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad')!;
    const cities = Object.fromEntries(gold.rows.filter((r): r is D.GoldCityRow => r.kind === 'city').map((r) => [r.city, r.total]));
    expect(cities).toEqual({ Bogotá: 175000, Cali: 55000, Medellín: 50000 });
    expect(v1.state.goldVersions.find((g) => g.productId === 'ventas_detalle')!.rows).toHaveLength(4);
  });

  it('capítulo 6: la 2.0 cambia reglas y esquemas; R06 incumple dos reglas; Gold sigue en 280.000', () => {
    const diff = JSON.stringify(diffContracts(CONTRACTS_V1, CONTRACTS_V2));
    expect(diff).toContain('customerToken');
    expect(diff).toContain('canal');
    const v2 = variantRun(6, 'v2');
    const r06 = v2.state.silverVersions.at(-1)!.checks.filter((c) => c.recordId === 'R06' && c.status === 'fail').map((c) => c.ruleId).sort();
    expect(r06).toEqual(['R-FECHA-ESTRICTA', 'R-IMPORTE-MINIMO']);
    expect(v2.metrics.goldTotal.value).toBe(280000);
    const gc = CONTRACTS_V1.find((c) => c.id === 'C-GOLD-CONSUMO')!;
    expect(gc.publicationCondition).toHaveLength(5);
    expect(gc.publicationCondition.find((c) => c.id === 'GC-COBERTURA-FUENTES')).toMatchObject({ type: 'sla', severity: 'error' });
  });

  it('capítulo 7: siete candidatos con block-all y la excepción GR-001 a 320.000', () => {
    const strict = variantRun(7, 'strict');
    expect(strict.run.gates[0].held.length + strict.run.gates[0].promoted.length).toBe(7);
    expect(strict.run.gates[0].decision).toBe('blocked');
    expect(variantRun(7, 'base').run.gates[0].decision).toBe('partial');
    expect(total(7, 'exception')).toBe(320000);
    expect(variantRun(7, 'sin-evidencia').run.gates[0].decision).toBeDefined();
  });

  it('capítulo 8: cuatro entradas de cuarentena; corrección 320.000, catálogo 360.000 y ambas 400.000', () => {
    expect(variantRun(8, 'base').state.quarantine.map((q) => q.recordId).sort()).toEqual(['R03', 'R05', 'R06', 'R07']);
    expect(total(8, 'correccion')).toBe(320000);
    expect(total(8, 'catalogo')).toBe(360000);
    expect(total(8, 'v2')).toBe(400000);
    expect(total(8, 'excepcion')).toBe(320000);
  });

  it('capítulo 9: 420.000 con idempotencia, 440.000 sin protecciones', () => {
    for (const v of ['base', 'retry', 'append', 'no-key']) expect(total(9, v), v).toBe(420000);
    expect(total(9, 'none')).toBe(440000);
    const retry = variantRun(9, 'retry');
    expect(retry.state.receipts.filter((r) => r.eventId === 'EV-0009')).toHaveLength(2);
  });

  it('capítulo 11: @1 280.000, @2 400.000 y @3 420.000; tiempos @2 y publicación igual al procesamiento', () => {
    const base = variantRun(11, 'base');
    const pc = (v: number) => base.state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === v)!;
    expect([1, 2, 3].map((v) => pc(v).summary?.total)).toEqual([280000, 400000, 420000]);
    const t = pc(2).manifest.times!;
    expect(t.dataTime).toEqual({ from: '2026-11-30', to: '2026-12-03' });
    expect(t.ingestedAt!).toBeLessThan(t.processedAt);
    expect(pc(2).manifest.publishedAt).toBe(t.processedAt);
    expect(Object.values(pc(2).manifest.contractVersions).every((v) => v === '1.0')).toBe(true);
    expect(variantRun(11, 'retention-1').state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === 1)!.purged).toBe(true);
  });

  it('capítulo 12: v2 a 400.000, Backfill del lote a 360.000', () => {
    expect(total(12, 'base')).toBe(400000);
    expect(total(12, 'batch')).toBe(360000);
    expect(total(12, 'publish-recovery')).toBe(400000);
  });

  it('capítulo 13: Bogotá (175.000) sale de R01 y R04', () => {
    const g = D.scenarioV1().state.goldVersions.find((x) => x.productId === 'ventas_por_ciudad')!;
    const bogota = g.rows.find((r): r is D.GoldCityRow => r.kind === 'city' && r.city === 'Bogotá')!;
    expect(bogota.total).toBe(175000);
    expect([...bogota.contributingRecordIds].sort()).toEqual(['R01', 'R04']);
  });

  it('capítulo 15: I12 y su recuperación (reanuda desde Silver); sin idempotencia 440.000', () => {
    const rec = scenarioSpec('ch15-i12-recup')!.run({});
    expect(rec.run.publishedVersion).toBe(3);
    expect(rec.state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === 3)!.summary?.total).toBe(400000);
    expect(rec.run.operations.some((o) => /checkpoint válido de Silver/.test(`${o.result} ${o.evidence}`))).toBe(true);
    expect(total(15, 'sin-idempotencia')).toBe(440000);
  });

  it('capítulo 16: con 8 registros, 0,1 de inválidos es 1 registro (12,5 %)', () => {
    const acc = labAccept({ seed: 4, records: 8, invalidRate: 0.1, nullRate: 0, businessDupRate: 0, referentialErrorRate: 0, deliveryDupRate: 0 });
    const e = labExecute(acc.accepted);
    expect(e.data.profile.negatives + e.data.profile.badDates).toBe(1);
    expect(labTable(acc, e).find((r) => r.key === 'invalidRate')!.effective).toContain('12,5 %');
  });

  it('toda cifra con separador de miles citada en la prosa existe en el motor', () => {
    const known = new Set<number>([445000, 165000, 50000]);
    const add = (n: number | null | undefined) => { if (typeof n === 'number') known.add(Math.abs(n)); };
    for (const id of scenarioIds()) {
      const r = scenarioSpec(id)!.run({});
      for (const b of r.state.bronze) { const a = D.parseAmount(String(b.payload.importe ?? '')); add(a ?? undefined); }
      for (const g of r.state.goldVersions) {
        add(g.summary?.total);
        for (const row of g.rows) { if (row.kind === 'city') add(row.total); else add(row.amountCop); }
      }
    }
    const cited = [...allProse().join('\n').matchAll(/(?<![\d.,])\d{1,3}(?:\.\d{3})+(?![\d.]*\d)/g)].map((m) => m[0]);
    expect(cited.length).toBeGreaterThan(40);
    const unknown = [...new Set(cited)].filter((c) => !known.has(Number(c.replace(/\./g, ''))));
    expect(unknown, `cifras sin respaldo en el motor: ${unknown.join(', ')}`).toEqual([]);
    expect(fmt(445000)).toBe('445.000');
  });
});
