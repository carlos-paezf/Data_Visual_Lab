import { catalogFacts } from '../../state/chapterFacts';
import { TOTAL_NODE } from '../../state/facts';
import type { StatusReason } from '../../domain';
import { REASON_LABEL, fmtInt, plural } from '../format';
import { CATALOG_KEYS, CONSTRUCTION_LIMIT, DEFAULT_CELL, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;
const SILVER_ROW = { dataset: 'silver.ventas', ordinal: 1 } as const;
const base = { graph: NODE, record: SILVER_ROW, cell: DEFAULT_CELL } as const;

/** Cada variante es una sola configuración: E6 (pérdida de evidencia) o UN incidente (1, 2, 11 o 12), nunca una combinación. */
export const CH13_VARIANTS: readonly Variant[] = [
  { id: 'e6', label: 'E6 · la integración pierde su evidencia', scenario: 'E6', ...base,
    note: 'El escenario que la especificación asigna al linaje incompleto: la ejecución existe pero ya no hay respaldo; sus aristas pasan a declaradas y las de fila, a desconocidas.' },
  { id: 'inc1', label: 'Incidente 1 · una dependencia que el catálogo no declara', scenario: 'INC1', ...base,
    note: 'La ejecución emitió la arista y el catálogo no la declara: está confirmada pero con discrepancia «no declarada».' },
  { id: 'inc2', label: 'Incidente 2 · el catálogo declara una dependencia falsa', scenario: 'INC2', ...base,
    note: 'El catálogo afirma una dependencia que ninguna ejecución respalda: queda declarada y contradicha por la ejecución.' },
  { id: 'inc11', label: 'Incidente 11 · dependencia oculta', scenario: 'INC11', ...base,
    note: 'La dependencia no se emitió ni se declaró: el grafo no muestra ninguna discrepancia y solo el impacto efectivo delata el hueco.' },
  { id: 'inc12', label: 'Incidente 12 · aristas inferidas por heurística', scenario: 'INC12', ...base,
    note: 'Con la inferencia activa aparecen aristas inferidas por heurística (el motivo de cada una se lee en la lista): son sugerencias, no confirmaciones.' },
];

const byId = (id: string): Variant => CH13_VARIANTS.find((v) => v.id === id)!;
const e6 = catalogFacts(byId('e6'));
const inc1 = catalogFacts(byId('inc1'));
const inc2 = catalogFacts(byId('inc2'));
const inc11 = catalogFacts(byId('inc11'));
const inc12 = catalogFacts(byId('inc12'));
const disc = (m: typeof e6) => m.discrepancies.notInCatalog + m.discrepancies.contradicted + m.discrepancies.unverifiable;
const lvl = (m: typeof e6) => m.byLevel.table.declared + m.byLevel.column.declared + m.byLevel.run.declared;
/** Motivos de inferencia que el motor emitió en el listado de aristas señaladas (p. ej. «coinciden nombre y tipo»); la posición tras un renombre solo si aparece. */
const inferenceReasons = (m: typeof e6): string => list([...new Set(m.flagged.filter((e) => e.status === 'inferred').map((e) => REASON_LABEL[e.reason as StatusReason] ?? e.reason))]);
const inferred = (m: typeof e6) => m.byLevel.table.inferred + m.byLevel.column.inferred + m.byLevel.run.inferred;

export const ch13: ChapterModule = {
  chapter: {
    id: 13, title: 'Linaje incompleto e incertidumbre', experience: 'trace', opens: 'end',
    objective: 'Contrastar lo que el catálogo declara con lo que las ejecuciones observaron, e identificar aristas desconocidas, inferidas y discrepancias.',
    guide: '¿Qué afirma el catálogo que nadie observó, y qué observó una ejecución que el catálogo no afirma?',
    intro: 'El linaje tiene dos orígenes. El catálogo declara dependencias (lo que se dice que ocurre) y las ejecuciones las observan con evidencia (lo que ocurrió). Cuando coinciden, la arista está confirmada. Cuando no, hay una discrepancia: observada y no declarada, declarada y contradicha, o declarada sin evidencia con la que verificarla. Además puede haber aristas inferidas por una heurística (una sugerencia) y aristas desconocidas, donde no hay ninguna evidencia. Un linaje incompleto es el que no muestra algo que existe: por eso, ante la duda, se contrasta con el impacto efectivo. Cada variante es un solo escenario o incidente.',
    prerequisite: 'Capítulos 3, 9 y 11: estados de las aristas, ejecuciones con evidencia e impacto efectivo.',
    variants: CH13_VARIANTS,
    stages: ['catalog'],
    terms: { core: ['incomplete-lineage', 'catalog-discrepancy'], support: ['metadata-catalog', 'lineage-confidence', 'process-execution'] },
    conclusion: ({ variant }) => {
      if (variant.id === 'inc1') return `El catálogo declara ${fmtInt(inc1.declaredInCatalog)} aristas y las ejecuciones confirman ${fmtInt(inc1.observedConfirmed)}: hay ${plural(inc1.discrepancies.notInCatalog, 'arista observada que el catálogo no declara', 'aristas observadas que el catálogo no declara')}. Está confirmada (la respalda una ejecución) pero el catálogo está incompleto.`;
      if (variant.id === 'inc2') return `El catálogo declara ${fmtInt(inc2.declaredInCatalog)} aristas y ${plural(inc2.discrepancies.contradicted, 'queda contradicha', 'quedan contradichas')} por las ejecuciones: se muestra como declarada, nunca como confirmada, porque nadie la observó.`;
      if (variant.id === 'inc11') return `El grafo no muestra ninguna discrepancia (${fmtInt(disc(inc11))}) y aun así hay ${plural(inc11.runsWithIncompleteReads.length, 'ejecución con lecturas no declaradas', 'ejecuciones con lecturas no declaradas')} (${list(inc11.runsWithIncompleteReads)}). El impacto efectivo del cambio de C02 tiene ${plural(inc11.falseNegatives ?? 0, 'falso negativo', 'falsos negativos')}: el linaje incompleto no avisa, hay que contrastarlo.`;
      if (variant.id === 'inc12') return `La heurística infiere ${plural(inferred(inc12), 'arista', 'aristas')} sin evidencia de ejecución (${inferenceReasons(inc12) || 'motivo no listado'}): son sugerencias y se presentan como inferidas, no como confirmadas. Además, ${plural(inc12.discrepancies.notInCatalog, 'arista observada no está declarada', 'aristas observadas no están declaradas')} en el catálogo.`;
      return `La ejecución ${list(e6.runsWithoutEvidence)} perdió su evidencia: ${fmtInt(lvl(e6))} aristas pasan de confirmadas a declaradas (${fmtInt(e6.discrepancies.unverifiable)} sin verificar) y la fila ${e6.unknownRecord?.node ?? '—'} tiene ${plural(e6.unknownRecord?.unknownEdges ?? 0, 'arista desconocida', 'aristas desconocidas')}. Los valores no cambian; cambia cuánto se puede afirmar.`;
    },
    limitations: [
      'El catálogo y las ejecuciones son simulados: las discrepancias y las aristas inferidas se generan por construcción para enseñar su lectura.',
      'Una arista inferida es una heurística (nombre, tipo, posición, contención de valores): sugiere, nunca confirma.',
      'El linaje incompleto no se ve en el grafo: se detecta por contraste (falsos negativos del impacto, lecturas no declaradas).',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra E6: lea la matriz por nivel y estado y busque las aristas declaradas y desconocidas.',
      'Compare los incidentes 1 y 2: la misma discrepancia al revés (observada y no declarada, o declarada y contradicha).',
      'En el incidente 11 no hay ninguna arista marcada: mire la completitud y el falso negativo.',
      'En el incidente 12 aparecen aristas inferidas: lea el motivo de cada una (la heurística que las sugirió).',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Variante E6 con el panel lateral abierto.', 'Pregunta de arranque: «¿cuánto de lo que dice el catálogo ha visto alguien ejecutarse?»'],
    steps: [
      'Pida leer la matriz: cuántas aristas hay confirmadas y cuántas no, por nivel.',
      'Pida clasificar cada arista del listado: declarada, inferida o desconocida, y su motivo.',
      'Compare los incidentes 1 y 2 para distinguir «observada y no declarada» de «declarada y contradicha».',
      'Cierre con el incidente 11: sin discrepancias visibles, el hueco solo aparece en el falso negativo.',
    ],
    discuss: ['¿Qué haría con una arista declarada que ninguna ejecución respalda?', '¿Cómo se detecta un linaje incompleto que no deja ninguna marca?'],
    pitfalls: ['Tratar una arista declarada o inferida como confirmada.', 'Creer que sin discrepancias el linaje está completo.'],
    assess: ['Clasifica una arista como confirmada, declarada, inferida o desconocida y justifica el motivo.', 'Explica por qué el incidente 11 no deja discrepancias visibles.'],
  },
  questions: [
    q('q13-1', 13, 'En {{v:e6}}, ¿cuántas aristas del grafo quedan solo declaradas por la pérdida de evidencia y qué ejecución la perdió? Explique por qué ninguna desaparece.',
      'Contar las aristas declaradas y reconocer la ejecución que perdió su evidencia.', 'Sin evidencia, una arista que antes estaba confirmada solo puede quedar declarada.',
      'En {{v:e6}}: lea la matriz por nivel y estado y la lista de completitud.',
      `${fmtInt(lvl(e6))} aristas quedan declaradas (${e6.byLevel.table.declared} de tabla, ${e6.byLevel.column.declared} de columna y ${e6.byLevel.run.declared} de ejecución); la ejecución sin evidencia es ${list(e6.runsWithoutEvidence)}.`,
      'El linaje confirma solo lo que una ejecución con evidencia emitió; lo demás se degrada con su motivo, sin desaparecer.',
      ['Creer que las aristas desaparecen.', 'Contar solo las aristas de tabla.'],
      ['catalog:matrix'], ['catalog:edges', 'catalog:why', 'catalog:record', 'catalog:reads', 'catalog:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${fmtInt(lvl(e6))} aristas quedan declaradas`]),
    q('q13-2', 13, 'Compare {{v:inc1}} con {{v:inc2}}: ¿qué afirma el catálogo y qué observó la ejecución en cada una, y cuál de las dos exagera lo que se sabe?',
      'Distinguir una arista observada y no declarada de una declarada y contradicha.', 'La discrepancia depende de quién afirma qué: el catálogo, la ejecución o ambos.',
      'En {{v:inc1}} y en {{v:inc2}}: compare el estado de la arista marcada en cada una.',
      `Primera: ${plural(inc1.discrepancies.notInCatalog, 'arista observada', 'aristas observadas')} que el catálogo no declara (confirmada, no declarada). Segunda: ${plural(inc2.discrepancies.contradicted, 'arista declarada', 'aristas declaradas')} que la ejecución contradice (declarada, nunca confirmada).`,
      'En el primer caso falta metadato en el catálogo; en el segundo sobra una afirmación sin respaldo. Las dos se corrigen en el catálogo, pero con efectos distintos.',
      ['Tratar las dos como el mismo defecto.', 'Presentar como confirmada la arista declarada.'],
      ['catalog:edges'], ['catalog:why', 'catalog:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['(declarada, nunca confirmada)']),
    q('q13-3', 13, 'En {{v:inc11}} no hay aristas con discrepancia. Prediga qué señales distintas del grafo delatarían un linaje incompleto y compruébelas con la matriz y el impacto efectivo del cambio de C02.',
      'Reconocer cómo se delata un linaje incompleto que no deja marcas.', 'Lo que ninguna ejecución emitió ni el catálogo declaró no aparece en el grafo.',
      'En {{v:inc11}}: lea la matriz y compárela con el impacto efectivo del cambio de C02.',
      `Hay ${fmtInt(disc(inc11))} discrepancias, pero ${plural(inc11.runsWithIncompleteReads.length, 'ejecución tiene lecturas no declaradas', 'ejecuciones tienen lecturas no declaradas')} y el impacto efectivo tiene ${plural(inc11.falseNegatives ?? 0, 'falso negativo', 'falsos negativos')}: cambia algo que el linaje no alcanzó.`,
      'El linaje incompleto no avisa; se detecta contrastando con otra fuente de verdad, aquí la reejecución.',
      ['Creer que sin discrepancias el linaje está completo.', 'Buscar la arista ausente en la lista de discrepancias.'],
      ['catalog:matrix', 'catalog:record'], ['catalog:summary', 'catalog:edges', 'catalog:reads', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['lecturas no declaradas']),
  ],
  elementKeys: CATALOG_KEYS,
};
