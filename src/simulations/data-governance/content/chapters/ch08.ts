import { engineModel, type EngineModel } from '../../state/model';
import { comparatorModel, TREATMENT_LABEL, type ComparatorModel } from '../../state/models/comparator';
import { defineScript, runScript } from '../../state/script';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { list, plural } from '../format';

export const CH8_VARIANTS: readonly Variant[] = [
  { id: 'm24', label: 'M24 · Pedir todo y recibir lo necesario', scenario: 'ch8', request: 'M24',
    note: 'Una solicitud de todas las columnas con una finalidad que necesita pocas: enseña que la política exige la proyección y que la minimización la ejecuta el punto de aplicación.' },
  { id: 'm01', label: 'M01 · Agregado: ya es mínimo', scenario: 'ch8', request: 'M01',
    note: 'Un agregado por ciudad: enseña que pedir un resultado agregado es una forma de minimizar, y que aun así se suprimen los grupos pequeños.' },
  { id: 'm03', label: 'M03 · Una columna que la finalidad no necesita', scenario: 'ch8', request: 'M03',
    note: 'Pedir una columna que la finalidad no admite: enseña que minimizar a veces es negar, no recortar.' },
  { id: 'm04', label: 'M04 · Filas de clientes sin regla que las permita', scenario: 'ch8', request: 'M04',
    note: 'Pedir filas de clientes sin una política que las permita: enseña que sin permiso no hay proyección posible y que se deniega por defecto.' },
];

/** Guion del capítulo 8: los casos de la matriz que lo forman (los eventos salen de `MATRIX`). */
export const CH8_SCRIPT = defineScript({ cases: ['M24', 'M01', 'M03', 'M04'] });

const RUN = () => runScript(CH8_SCRIPT);
const MODEL = (request: string): EngineModel => engineModel(RUN(), request);
const M = { m24: MODEL('M24'), m01: MODEL('M01'), m03: MODEL('M03'), m04: MODEL('M04') } as const;
const CMP = (request: string): ComparatorModel => comparatorModel(RUN(), request);

const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const effectList = (m: EngineModel): string => m.delivery.effects.map((e) => e.kind).join(', ');
const REVEALS = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', 'comparator:view', ...NARRATIVE_KEYS];

export const ch08: ChapterModule = {
  script: CH8_SCRIPT,
  chapter: {
    id: 8, title: 'Minimización', opens: 'end',
    objective: 'Reconocer que la minimización la exige la política y la ejecuta el punto de aplicación: quien pide todo recibe solo lo que su finalidad necesita.',
    guide: '¿Qué pidió quien solicitó y qué necesitaba realmente?',
    intro: 'Pedir todo es fácil; necesitar todo, casi nunca. La política declara qué columnas necesita cada finalidad y, cuando una solicitud pide más, el punto de aplicación recorta la proyección antes de entregar: lo que no se necesita no sale. Una columna que el resultado conserva puede llegar transformada. Y a veces minimizar es negar: si ninguna política permite la lectura, no hay nada que recortar. Compare las cuatro variantes y lea, en la vista del comparador, qué se recortó y qué se transformó. Las políticas del simulador son ficticias.',
    prerequisite: 'Capítulo 1 (la cadena de decisión) y capítulo 7 (la finalidad forma parte de la solicitud).',
    variants: CH8_VARIANTS,
    stages: ['engine', 'comparator'],
    terms: { core: ['data-minimization'], support: ['policy-obligation', 'small-group-suppression', 'purpose-limitation', 'pseudonymization'] },
    conclusion: ({ facts: m }) => {
      const c = CMP(m.request.id);
      const dropped = c.dropped.length > 0 ? `; no se entregaron ${plural(c.dropped.length, 'columna', 'columnas')} (${list(c.dropped)})` : '';
      return `${m.request.id}: la decisión fue «${m.decision.label}» (razón principal: ${principal(m)})${dropped}. ${m.delivery.delivered ? `El punto de aplicación ejecutó ${effectList(m) || 'ninguna transformación'} y entregó ${plural(m.delivery.rowCount, 'fila', 'filas')}.` : 'No se entregó ningún dato.'} La política exige lo mínimo y el punto de aplicación lo ejecuta; minimizar no es anonimizar.`;
    },
    limitations: [
      'La proyección exigida es la mínima según el catálogo ficticio de finalidades; en una organización real habría que justificar cada columna.',
      'Minimizar reduce la exposición pero no la elimina: lo que se entrega sigue siendo personal si identifica a alguien.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de abrir M24, pida predecir cuántas columnas llegarán de las que se pidieron.',
      'M24: pase de «Motor de políticas» a «Comparador» y marque cada columna recortada y la que llegó transformada.',
      'M03 y M04: aquí no hay proyección que hacer; la minimización es una denegación.',
      'Cierre: lo que se recorta lo decide la política; quien lo ejecuta es el punto de aplicación.',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Abra el capítulo en modo Exploración. La vista «Comparador» es para quien gobierna el dato: quien solicita no la ve.', 'Recuerde que las políticas son ficticias y los datos, sintéticos.'],
    steps: [
      'Pregunta inicial: «si pido todas las columnas de una tabla, ¿las recibo?». Deje que el grupo la responda.',
      'Abra M24 y recorra la cadena: la obligación exige la proyección y el punto de aplicación la ejecuta.',
      'Abra «Comparador» y compare lo pedido con lo entregado, columna a columna.',
      'M01: un agregado ya es una forma de minimizar. M03 y M04: aquí minimizar es negar.',
    ],
    discuss: ['¿Quién decide qué columnas necesita una finalidad?', '¿Qué riesgo queda en lo que sí se entrega?'],
    pitfalls: ['Creer que minimizar es ocultar columnas en la pantalla.', 'Creer que una columna entregada transformada ya es anónima.'],
    assess: ['El estudiante explica qué columnas se recortaron y por qué.', 'Distingue recortar de negar.'],
  },
  questions: [
    q('q8-1', 8, 'En {{v:m24}} el científico de datos pide todas las columnas de clientes. ¿Cuántas recibe y qué columnas quedan fuera?',
      'Ver que la política exige la proyección y que el punto de aplicación la ejecuta.',
      'La solicitud pide toda la tabla con una finalidad analítica que no necesita los datos de contacto ni el documento.',
      'Abra {{v:m24}} y compare, en «Comparador», las columnas pedidas con las entregadas.',
      `Recibe ${plural(M.m24.delivery.columns.length, 'columna', 'columnas')} (${list(M.m24.delivery.columns)}); quedan fuera ${plural(CMP('M24').dropped.length, 'columna', 'columnas')} (${list(CMP('M24').dropped)}). La decisión fue «${M.m24.decision.label}» (razón principal: ${principal(M.m24)}) y la proyección la ejecutó el punto de aplicación.`,
      'Quien pide todo recibe solo lo que su finalidad necesita: la política declara el mínimo y el punto de aplicación lo cumple antes de entregar.',
      ['Creer que se entrega todo lo pedido y luego se oculta en pantalla.', 'Creer que la política recorta las columnas por sí misma.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['project-only', 'PERMIT+O']),
    q('q8-2', 8, 'En {{v:m24}}, de las columnas que sí llegan, ¿alguna llega transformada en lugar de en claro?',
      'Distinguir una columna recortada de una columna transformada.',
      'La proyección deja pocas columnas. Una de ellas identifica al titular y la finalidad no necesita saber quién es.',
      'Abra {{v:m24}} y mire, en «Comparador», el tratamiento de cada columna entregada.',
      `Sí: ${list(CMP('M24').lens.filter((l) => l.treatment !== 'claro' && l.treatment !== 'eliminada' && l.treatment !== 'no-entregada').map((l) => `${l.column} (${TREATMENT_LABEL[l.treatment].toLowerCase()})`))}. Se transformaron ${plural(M.m24.delivery.effects.filter((e) => e.kind === 'pseudonymize').reduce((n, e) => n + e.count, 0), 'celda', 'celdas')} con seudónimo; el resto de las columnas entregadas llegan en claro.`,
      'Minimizar combina dos gestos: recortar lo que no se necesita y transformar lo que se necesita pero no hace falta identificar.',
      ['Creer que lo que llega tiene que estar todo en claro.', 'Creer que un seudónimo es anonimización.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['pseudonymize']),
    q('q8-3', 8, '{{v:m03}} y {{v:m24}} piden más de lo que la finalidad necesita. ¿Por qué una recibe datos y la otra no?',
      'Entender que a veces minimizar es negar.',
      'En una solicitud hay una política que permite una lectura con proyección; en la otra, la columna pedida no admite la finalidad.',
      'Abra las dos y compare la política que aplica en cada tarjeta de solicitud.',
      `${M.m24.request.id} se permite con una proyección obligatoria (${M.m24.decision.label}) y se entregan ${plural(M.m24.delivery.rowCount, 'fila', 'filas')}. ${M.m03.request.id} se deniega (razón principal: ${principal(M.m03)}) y no se entrega nada: la columna pedida no admite la finalidad, y no hay proyección que la salve.`,
      'Cuando se puede recortar, se recorta; cuando lo pedido es la propia columna que la finalidad no admite, se niega.',
      ['Creer que siempre se puede entregar «lo permitido» y omitir el resto.', 'Creer que denegar es lo contrario de minimizar.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['rule-deny']),
    q('q8-4', 8, 'En {{v:m04}} se piden las filas de clientes con una finalidad comercial. ¿Por qué no se entrega ni siquiera una proyección mínima?',
      'Ver que sin permiso no hay proyección posible.',
      'La solicitud pide filas con identificador, ciudad y segmento. Ninguna política concede esa lectura.',
      'Abra {{v:m04}} y mire qué políticas apuntan a la solicitud.',
      `${M.m04.targeted.length === 0 ? `Ninguna de las ${M.m04.totalPolicies} políticas` : 'Ninguna política'} permite esa lectura; el motor deniega por defecto (razón principal: ${principal(M.m04)}) y no se entrega nada. Minimizar presupone que algo se permite: una proyección mínima de algo prohibido sigue estando prohibida.`,
      'La minimización opera sobre lo permitido. Si la política no permite la lectura, no hay mínimo que entregar.',
      ['Creer que se entrega «lo menos posible» aunque no haya permiso.', 'Creer que la denegación por defecto necesita una regla explícita.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['default-deny', 'denegación por defecto']),
  ],
  elementKeys: {
    'comparator:view': 'Evidencia · vista del comparador: columnas pedidas, entregadas y su tratamiento',
  },
};
