import { E2_CHANGE, E4_CHANGE, type Change } from '../../domain';
import { impactFacts } from '../../state/chapterFacts';
import { TOTAL_NODE } from '../../state/facts';
import { plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, DEFAULT_RECORD, IMPACT_KEYS, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'downstream', depth: null, scope: 'node' } as const;
const base = { graph: NODE, record: DEFAULT_RECORD, cell: DEFAULT_CELL } as const;
/** Cambio del documento de C01: el valor nuevo es un texto cualquiera; la interfaz nunca lo muestra (la columna es restringida). */
const DOCUMENTO: Change = { kind: 'set-cell', source: 'clientes', row: { key: 'C01' }, column: 'documento', value: 'documento nuevo' };

export const CH11_VARIANTS: readonly Variant[] = [
  { id: 'c02', label: 'S0 · C02 cambia de ciudad', scenario: 'S0', ...base, analysis: { change: E2_CHANGE },
    note: 'El caso típico de falso positivo: el cliente cambia de ciudad, el linaje alcanza al total, pero el total no cambia porque solo se mueve entre ciudades.' },
  { id: 'rule', label: 'S0 · la regla de validación sube a 60.000', scenario: 'S0', ...base, analysis: { change: E4_CHANGE },
    note: 'Un cambio de regla alcanza a todo lo que pasa por la validación (potencial amplio), pero solo cambia lo que la regla deja fuera.' },
  { id: 'doc', label: 'S0 · se cambia el documento de C01', scenario: 'S0', ...base, analysis: { change: DOCUMENTO },
    note: 'Un atributo restringido que no se usa en las agregaciones: el impacto potencial lo alcanza, pero casi nada cambia al reejecutar.' },
  { id: 'doc-rg', label: 'RG · el mismo cambio con Gold proyectando el documento', scenario: 'RG', ...base, analysis: { change: DOCUMENTO },
    note: 'Con la opción de proyectar el atributo restringido hasta Gold el pipeline proyecta el documento hasta Gold: el mismo cambio ahora sí cambia una fila de Gold, y por eso el impacto efectivo crece.' },
  { id: 'inc11', label: 'Incidente 11 · dependencia oculta', scenario: 'INC11', ...base, analysis: { change: E2_CHANGE },
    note: 'El mismo cambio de C02, pero la integración y la agregación no emiten sus aristas: el efectivo contiene celdas que el potencial no alcanzó (falsos negativos, linaje incompleto).' },
];

const byId = (id: string): Variant => CH11_VARIANTS.find((v) => v.id === id)!;
const c02 = impactFacts(byId('c02'));
const rule = impactFacts(byId('rule'));
const doc = impactFacts(byId('doc'));
const docRg = impactFacts(byId('doc-rg'));
const inc11 = impactFacts(byId('inc11'));
const fpDatasets = (m: typeof c02) => list([...new Set(m.rows.filter((r) => r.group === 'false-positive').map((r) => r.dataset))]);
const fnDatasets = (m: typeof c02) => list([...new Set(m.rows.filter((r) => r.group === 'false-negative').map((r) => r.dataset))]);
/** Cuántos falsos positivos se estrechan a nivel de fila y cuántos quedan a nivel de columna: lo que la vista rotula, tomado del motor. */
const narrowingOf = (m: typeof c02): string => {
  const fp = m.rows.filter((r) => r.group === 'false-positive');
  const rec = fp.filter((r) => r.narrowing === 'record').length;
  return `los ${fp.length} nodos alcanzados que no cambian se leen ${rec === fp.length ? 'a nivel de fila' : rec === 0 ? 'a nivel de columna' : `${rec} a nivel de fila y ${fp.length - rec} a nivel de columna`}`;
};
const fpTotal = c02.rows.find((r) => r.group === 'false-positive' && r.dataset === 'ind.total_ventas');

export const ch11: ChapterModule = {
  chapter: {
    id: 11, title: 'Análisis de impacto', experience: 'trace', opens: 'end',
    objective: 'Distinguir el impacto potencial (lo que el linaje alcanza) del efectivo (lo que cambia al reejecutar) y leer sus falsos positivos y falsos negativos.',
    guide: 'Si cambia este dato, ¿qué alcanza el linaje y qué cambia de verdad?',
    intro: 'Antes de tocar un dato conviene saber qué depende de él. El impacto potencial sale de recorrer el linaje hacia abajo con una propagación ampliada (por columna, sin mirar valores): es prudente y puede alcanzar nodos que en realidad no cambian (falsos positivos). El impacto efectivo sale de volver a ejecutar el pipeline completo con el cambio y comparar las salidas: es lo que cambia de verdad. Todo lo efectivo debería estar dentro del potencial; si algo cambia sin que el linaje lo alcanzara (falso negativo), el linaje está incompleto. Elija la variante y compare, por dataset, el potencial con el efectivo.',
    prerequisite: 'Capítulos 3 y 6: linaje descendente y dependencias de valor, control y filtro.',
    variants: CH11_VARIANTS,
    stages: ['impact'],
    terms: { core: ['impact-analysis', 'potential-effective-impact'], support: ['downstream-lineage', 'data-lineage'] },
    conclusion: ({ variant }) => {
      if (variant.id === 'rule') return `La nueva regla alcanza ${plural(rule.potential, 'nodo', 'nodos')} (potencial) pero cambian ${rule.effective} (efectivo): ${plural(rule.falsePositives, 'falso positivo', 'falsos positivos')} y ${plural(rule.falseNegatives, 'falso negativo', 'falsos negativos')}. Habría que reprocesar ${rule.rowsToReprocess} de ${rule.rowsTotal} filas.`;
      if (variant.id === 'doc') return `Cambiar el documento de C01 alcanza ${plural(doc.potential, 'nodo', 'nodos')}, pero cambian ${doc.effective}: ${plural(doc.falsePositives, 'falso positivo', 'falsos positivos')} (${fpDatasets(doc)}). El documento no entra en ninguna agregación, así que Gold no cambia; en la vista, ${narrowingOf(doc)}.`;
      if (variant.id === 'doc-rg') return `Cuando Gold proyecta el documento el mismo cambio alcanza ${plural(docRg.potential, 'nodo', 'nodos')} y cambian ${docRg.effective}: ahora cambia también la fila de Gold que proyecta el documento. Quedan ${plural(docRg.falsePositives, 'falso positivo', 'falsos positivos')} y ${plural(docRg.falseNegatives, 'falso negativo', 'falsos negativos')}.`;
      if (variant.id === 'inc11') return `El potencial alcanza ${plural(inc11.potential, 'nodo', 'nodos')} pero cambian ${inc11.effective}: hay ${plural(inc11.falseNegatives, 'falso negativo', 'falsos negativos')} (${fnDatasets(inc11)}). Que el efectivo contenga celdas que el potencial no alcanzó indica linaje incompleto: una dependencia que nadie emitió ni declaró.`;
      return `El cambio de C02 alcanza ${plural(c02.potential, 'nodo', 'nodos')} (potencial) y cambian ${c02.effective} (efectivo): ${plural(c02.falsePositives, 'falso positivo', 'falsos positivos')} (${fpDatasets(c02)}) y ${plural(c02.falseNegatives, 'falso negativo', 'falsos negativos')}. El potencial es una cota segura: contiene todo lo que cambia${fpTotal ? ' y también el total, que no cambia' : ''}.`;
    },
    limitations: [
      'El impacto efectivo reejecuta el pipeline de la simulación con el cambio hipotético: no toca ningún dato ni sistema real.',
      'El potencial se estrecha a nivel de fila solo cuando el linaje por registro lo permite; en las agregaciones y las reglas queda a nivel de columna.',
      'Un falso positivo no es un error del linaje: es el precio de una cota segura. Un falso negativo sí revela un hueco del linaje.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra el cambio de C02: lea, por dataset, cuántos nodos alcanza el linaje y cuántos cambian.',
      'Compare el cambio de regla con el de una celda: el potencial es mucho más amplio.',
      'Pase a la variante en la que Gold proyecta el documento: el cambio llega a Gold.',
      'Abra el incidente 11: el aviso de linaje incompleto aparece cuando hay falsos negativos.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Variante del cambio de C02 con el panel lateral abierto.', 'Pregunta de arranque: «si cambiamos esto, ¿a quién avisamos?»'],
    steps: [
      'Pida predecir qué alcanza el cambio de C02 y luego leer la tabla de potencial y efectivo por dataset.',
      'Pida nombrar los falsos positivos y explicar por qué el total no cambia.',
      'Compare con el cambio de regla: potencial mucho más ancho, efectivo menor.',
      'Cierre con el incidente 11: falsos negativos = linaje incompleto, y por qué eso es más grave que un falso positivo.',
    ],
    discuss: ['¿A quién se avisa cuando el impacto potencial es mayor que el efectivo?', '¿Qué costaría reejecutar siempre para conocer el efectivo?'],
    pitfalls: ['Confundir «alcanzado» con «cambiado».', 'Creer que un falso positivo es un error del linaje.'],
    assess: ['Distingue impacto potencial y efectivo con cifras de la variante.', 'Explica qué indica un falso negativo.'],
  },
  questions: [
    q('q11-1', 11, 'En {{v:c02}}, si C02 cambia de ciudad, ¿cuántos nodos alcanza el linaje (impacto potencial) y cuántos cambian al reejecutar (impacto efectivo)?',
      'Leer el impacto potencial y el efectivo de un mismo cambio.', 'El potencial sale del linaje; el efectivo, de reejecutar el pipeline.',
      'En {{v:c02}}: sume, en la tabla por dataset, las columnas Potencial y Efectivo.',
      `El linaje alcanza ${plural(c02.potential, 'nodo', 'nodos')} (potencial) y cambian ${c02.effective} (efectivo).`,
      'El potencial es una cota segura calculada sin ejecutar nada; el efectivo es lo que de verdad cambia. La diferencia mide cuánto exagera la cota.',
      ['Creer que alcanzar un nodo es lo mismo que cambiarlo.', 'Sumar solo una de las dos columnas.'],
      ['impact:potential', 'impact:effective'], ['impact:summary', 'impact:false', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`${plural(c02.potential, 'nodo', 'nodos')} (potencial)`]),
    q('q11-2', 11, 'En {{v:c02}}, compare por dataset el impacto potencial con el efectivo: ¿el total de ventas cambia? ¿Qué datasets alcanza el linaje sin que cambien (falsos positivos) y cómo lo dedujo?',
      'Reconocer los falsos positivos del impacto potencial y explicar por qué lo son.', 'Un falso positivo está en el potencial pero no cambia al reejecutar.',
      'En {{v:c02}}: compare las columnas Potencial y Efectivo de la tabla por dataset; donde el potencial supera al efectivo, el linaje alcanza nodos que no cambian.',
      `El total no cambia: ${fpTotal ? 'es un falso positivo' : 'no figura entre los alcanzados'}. Los ${c02.falsePositives} falsos positivos están en ${fpDatasets(c02)}: C02 solo se mueve entre ciudades y la suma no se altera.`,
      'Cambiar la ciudad de un cliente reparte distinto el mismo dinero; el linaje por columna no puede saberlo sin mirar los valores.',
      ['Creer que el total cambia porque está aguas abajo.', 'Creer que un falso positivo indica un fallo del linaje.'],
      ['impact:potential', 'impact:effective'], ['impact:false', 'impact:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      [fpDatasets(c02), 'solo se mueve entre ciudades']),
    q('q11-3', 11, 'En {{v:inc11}}, compare por dataset el impacto potencial con el efectivo: ¿hay datasets que cambian sin haber sido alcanzados (falsos negativos)? ¿Qué indica eso sobre el linaje?',
      'Reconocer un falso negativo como señal de linaje incompleto.', 'Si cambia algo que el potencial no alcanzó, falta una arista en el linaje.',
      'En {{v:inc11}}: compare las columnas Potencial y Efectivo de la tabla por dataset; donde el efectivo supera al potencial, algo cambia sin que el linaje lo alcance.',
      `Sí: ${plural(inc11.falseNegatives, 'falso negativo', 'falsos negativos')} (${fnDatasets(inc11)}). Indican linaje incompleto: hay una dependencia que ninguna ejecución emitió ni el catálogo declaró.`,
      'Un falso positivo cuesta una revisión de más; un falso negativo cuesta un cambio que nadie esperaba.',
      ['Creer que el potencial siempre contiene al efectivo.', 'Pensar que los falsos negativos se arreglan ampliando la propagación.'],
      ['impact:potential', 'impact:effective'], ['impact:false', 'impact:summary', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['linaje incompleto']),
  ],
  elementKeys: IMPACT_KEYS,
};
