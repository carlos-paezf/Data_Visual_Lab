import { governanceFacts } from '../../state/chapterFacts';
import { TOTAL_NODE } from '../../state/facts';
import { ROLE_LABEL, plural } from '../format';
import { CONSTRUCTION_LIMIT, DEFAULT_CELL, GOV_KEYS, REDACTION_LIMIT, SYNTHETIC_LIMIT, list, q, type ChapterModule, type Variant } from './common';

const NODE = { node: TOTAL_NODE, direction: 'upstream', depth: null, scope: 'node' } as const;

export const CH14_VARIANTS: readonly Variant[] = [
  { id: 's0', label: 'S0 · una fila de clientes con su documento', scenario: 'S0', graph: NODE, record: { dataset: 'crm.clientes', ordinal: 1 }, cell: DEFAULT_CELL,
    note: 'El caso base: «documento» es restringido y el pipeline no lo proyecta a Gold, así que la restricción se queda aguas arriba.' },
  { id: 'inc10', label: 'Incidente 10 · Gold proyecta el documento', scenario: 'INC10', graph: NODE, record: { dataset: 'gold.ventas_ciudad', ordinal: 1 }, cell: DEFAULT_CELL,
    note: 'Con la opción restrictedToGold el atributo restringido llega a una tabla de consumo: la fila de Gold hereda la restricción y cada rol la ve distinta.' },
];

const byId = (id: string): Variant => CH14_VARIANTS.find((v) => v.id === id)!;
const s0 = governanceFacts(byId('s0'));
const inc10 = governanceFacts(byId('inc10'));
const asCustodio = governanceFacts(byId('s0'), 'custodio');
const doc = s0.columns.find((c) => c.name === 'documento')!;
const rolesOf = (vis: 'visible' | 'masked' | 'hidden') => list((['analista', 'auditor', 'custodio'] as const).filter((r) => doc.byRole[r] === vis).map((r) => ROLE_LABEL[r].toLowerCase()));
const goldNodes = inc10.propagation.filter((p) => p.classification === 'restricted' && p.node.startsWith('gold.')).map((p) => p.node);

export const ch14: ChapterModule = {
  chapter: {
    id: 14, title: 'Gobierno, privacidad y auditoría', experience: 'trace', opens: 'end',
    objective: 'Leer cómo cambia lo que se ve del linaje según el rol, y reconocer que la redacción ocurre en un único punto de salida.',
    guide: '¿Qué recibe cada rol de una columna restringida y hasta dónde llega esa restricción?',
    intro: 'El linaje puede revelar datos que el lector no debe ver: un valor, una clave de fila, una suma. Por eso cada columna tiene una clasificación (pública, interna o restringida) y cada rol una regla: el custodio recibe el valor, el auditor una máscara que deja solo los últimos caracteres y el analista no recibe nada. Esa regla se aplica en un único punto de salida, la redacción del dominio, por el que pasa todo resultado de una consulta de linaje: la interfaz nunca recibe el original, solo lo que su rol permite. Cambie de rol con el selector y compare la fila y la matriz. Después, en el incidente 10, mire hasta dónde se propaga la restricción.',
    prerequisite: 'Capítulos 2 y 8: metadatos y clasificación de columnas, y dependencias de valor.',
    variants: CH14_VARIANTS,
    stages: ['governance'],
    terms: { core: ['role-based-redaction', 'restricted-propagation'], support: ['data-classification', 'data-masking', 'column-lineage'] },
    conclusion: ({ variant }) => {
      if (variant.id === 'inc10') return `La fila de Gold tiene ${plural(inc10.restrictedColumns, 'columna restringida', 'columnas restringidas')} (${list(inc10.columns.filter((c) => c.classification === 'restricted').map((c) => c.name))}): la restricción se propagó hasta ${list(goldNodes)}. Cada rol la recibe distinta (${rolesOf('hidden')} no la recibe, ${rolesOf('masked')} recibe una máscara y ${rolesOf('visible')} el valor), y la redacción se aplica en el mismo punto, aunque la columna esté en Gold.`;
      return `La fila tiene ${plural(s0.restrictedColumns, 'columna restringida', 'columnas restringidas')} (documento): ${rolesOf('hidden')} no la recibe, ${rolesOf('masked')} recibe una máscara y ${rolesOf('visible')} el valor. La restricción llega a Gold en ${plural(s0.restrictedInGold, 'columna', 'columnas')}: el linaje de columna permite comprobarlo antes de publicar.`;
    },
    limitations: [
      REDACTION_LIMIT,
      'La matriz de roles es una simplificación de tres perfiles; un sistema real combina roles, propósitos, consentimientos y registros de acceso.',
      'No hay registro de auditoría de accesos: el simulador muestra qué recibe cada rol, no quién consultó qué.',
      CONSTRUCTION_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Cambie de rol con el selector y observe qué columnas cambian en la fila y cuáles no.',
      'En la matriz, busque la única columna cuya visibilidad depende del rol.',
      'En el incidente 10, siga «documento» hasta Gold y relacione la propagación con la clasificación.',
      'Lea el eco de la consulta: es el mismo literal con otro texto según el rol.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Variante S0 con el rol Analista y el panel lateral abierto.', 'Pregunta de arranque: «¿qué le muestra el linaje a quien no puede ver el dato?»'],
    steps: [
      'Pida leer la fila como analista y localizar la columna que no recibe valor.',
      'Cambie a Auditor y a Custodio y pida describir qué cambió y qué no.',
      'Lea la matriz de roles: la única columna que depende del rol y las tres formas de visibilidad.',
      'Pase al incidente 10 y pida seguir la restricción hasta Gold y explicar por qué hereda la clasificación.',
    ],
    discuss: ['¿Quién debería poder pedir el valor completo de una columna restringida, y quién lo registra?', '¿Qué otras cosas, además del valor, podrían delatarlo (una suma, una clave de fila, un mensaje de error)?'],
    pitfalls: ['Pensar que ocultar el valor en pantalla basta: la redacción debe ocurrir antes de que el dato salga del dominio.', 'Creer que la redacción es una medida de seguridad: aquí es una demostración con datos sintéticos.'],
    assess: ['Describe qué recibe cada rol de una columna restringida.', 'Explica por qué una columna de Gold puede heredar una restricción.'],
  },
  questions: [
    q('q14-1', 14, 'En la fila de clientes de S0, ¿qué recibe cada rol de la columna documento?',
      'Distinguir las tres formas de visibilidad: valor, máscara y oculto.', 'Una misma columna produce tres vistas distintas según el rol: no es el dato el que cambia sino su redacción.',
      'Variante S0: lea la matriz «Qué recibe cada rol».',
      `Oculta para ${rolesOf('hidden')}; enmascarada, con solo los últimos caracteres, para ${rolesOf('masked')}; con su valor para ${rolesOf('visible')}.`,
      'Cada rol recibe lo mínimo que necesita: el custodio gestiona el dato, el auditor lo verifica sin poder reutilizarlo y el analista no lo necesita.',
      ['Creer que el analista recibe el valor con una máscara.', 'Creer que la máscara deja ver el valor completo.'],
      ['governance:roles'], ['governance:record', 'governance:summary', 'governance:echo', 'narrative:result', 'narrative:explanation', 'history:results'],
      ['Oculta para']),
    q('q14-2', 14, 'En el incidente 10, ¿a qué columnas de Gold llega la clasificación restringida de documento?',
      'Seguir una columna restringida hasta las tablas de consumo.', 'Quien recibe un valor restringido hereda su clasificación aunque se llame distinto.',
      'Variante Incidente 10: lea la lista de columnas a las que llega «documento».',
      `Llega a ${list(goldNodes)}: ${plural(inc10.restrictedInGold, 'columna', 'columnas')} de Gold ${inc10.restrictedInGold === 1 ? 'hereda' : 'heredan'} la clasificación restringida.`,
      'Publicar Gold sin revisar su linaje de columna expondría el atributo que se protegió en el origen.',
      ['Creer que la restricción termina en la tabla de origen.', 'Creer que Gold solo contiene agregados y no puede llevar el atributo.'],
      ['governance:propagation'], ['governance:summary', 'governance:echo', 'governance:record', 'narrative:result', 'narrative:explanation', 'history:results'],
      [goldNodes[0] ?? 'gold.']),
    q('q14-3', 14, 'Una consulta de impacto repite el documento de C01 en su pregunta: ¿qué eco recibe el analista y qué ocurre con el custodio?',
      'Reconocer que la redacción también barre el eco de la consulta.', 'El valor protegido puede colarse en un mensaje o en el eco de la pregunta, no solo en una celda.',
      'Variante S0: compare el eco con el rol Analista y con el rol Custodio.',
      `El analista recibe «${s0.echo}»: la redacción sustituye el literal antes de que el resultado salga del dominio. El custodio, que tiene permiso, ${asCustodio.echo === s0.echo ? 'recibe lo mismo' : 'recibe el valor sin sustituir'}.`,
      'Un único punto de salida garantiza que ningún camino (celda, clave, suma, mensaje o eco) devuelva el valor a quien no puede verlo.',
      ['Creer que solo se ocultan las celdas.', 'Creer que cada vista decide por su cuenta qué ocultar.'],
      ['governance:record'], ['governance:echo', 'governance:summary', 'governance:propagation', 'narrative:result', 'narrative:explanation', 'history:results'],
      [`recibe «${s0.echo}»`]),
  ],
  elementKeys: GOV_KEYS,
};
