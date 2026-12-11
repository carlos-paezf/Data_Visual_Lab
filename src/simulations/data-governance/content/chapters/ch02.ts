import { engineModel, type EngineModel } from '../../state/model';
import { raciModel, DUTY_LABEL } from '../../state/models/raci';
import { defineScript, runScript } from '../../state/script';
import { FICTITIOUS_LIMIT, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { ENGINE_REVEALS, REQUEST_EVIDENCE } from './ch02.shared';
import { list, plural } from '../format';

/**
 * Capítulo 2 · Roles y matriz RACI (agente D1, Incremento D). Casos de la matriz: M08 (autoaprobación), M09 (el Owner aprueba y el
 * ingeniero lee) y M27 (aprueba quien no es el Owner). Los eventos salen de `MATRIX`; ninguna cifra se escribe a mano.
 */
export const CH2_SCRIPT = defineScript({ cases: ['M08', 'M09', 'M27'] });

export const CH2_VARIANTS: readonly Variant[] = [
  { id: 'g1', label: 'G1 · El Owner aprueba el acceso temporal', scenario: 'ch2', request: 'approve-G1',
    note: 'El camino correcto: el Owner del activo aprueba lo que otra persona pidió. Enseña el patrón que las demás variantes rompen: quien pide, quien aprueba y quien custodia son sujetos distintos.' },
  { id: 'm08', label: 'M08 · Autoaprobación', scenario: 'ch2', request: 'M08',
    note: 'Quien pide la autorización la aprueba él mismo: enseña la separación de funciones (SoD) rota y que el motor la prohíbe aunque nadie más intervenga.' },
  { id: 'm27', label: 'M27 · Aprueba quien no es el Owner', scenario: 'ch2', request: 'M27',
    note: 'Aprueba otra persona, no el solicitante, pero no es el Owner del activo: enseña que separar funciones no basta, también hay que aprobar con el papel correcto.' },
  { id: 'm09', label: 'M09 · Lectura con la autorización aprobada', scenario: 'ch2', request: 'M09',
    note: 'Quien usa el dato lo lee con la autorización que el Owner aprobó: enseña los tres papeles (aprueba, custodia, usa) ocupados por sujetos distintos y que el custodio opera sin ser quien decide.' },
];

const run = runScript(CH2_SCRIPT);
const MODEL = (request: string): EngineModel => engineModel(run, request);
const M = { g1: MODEL('approve-G1'), m08: MODEL('M08'), m27: MODEL('M27'), m09: MODEL('M09') } as const;
const R = { g1: raciModel(run, 'approve-G1'), m08: raciModel(run, 'M08'), m27: raciModel(run, 'M27'), m09: raciModel(run, 'M09') } as const;

const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const codes = (m: EngineModel): string => list(m.decision.reasons.map((r) => r.code));
const actor = (r: (typeof R)[keyof typeof R], duty: 'aprueba' | 'custodia' | 'usa'): string => r.actors.find((a) => a.duty === duty)?.subject ?? 'nadie';
const ownerOf = (r: (typeof R)[keyof typeof R]): string => r.roles.find((x) => x.id === 'owner')?.holders.join(', ') || 'sin Owner';

export const ch02: ChapterModule = {
  script: CH2_SCRIPT,
  chapter: {
    id: 2, title: 'Roles y matriz RACI', opens: 'end',
    objective: 'Asignar a cada rol su papel (Responsable, Aprobador, Consultado, Informado) en las actividades sobre el dato y detectar cuándo una solicitud rompe la separación de funciones.',
    guide: '¿Quién aprobó, quién custodia y quién usó el dato, y son personas distintas?',
    intro: 'La gobernanza empieza por saber quién responde de cada cosa. La matriz RACI dice, para cada actividad (pedir una autorización, aprobarla, aplicar los controles, usar el dato, verificar la evidencia), quién es Responsable, quién es Aprobador, quién es Consultado y quién es Informado. Una actividad válida tiene un solo Aprobador. Después se compara la matriz con lo que ocurrió en cuatro solicitudes de la ejecución: la vista marca en la matriz quién actuó y comprueba la separación de funciones (nadie aprueba lo que pidió; quien aprueba, custodia y usa son sujetos distintos). La decisión final es del motor de políticas, que el capítulo permite abrir en la vista «Motor de políticas». La matriz y las políticas del simulador son ficticias.',
    prerequisite: 'Los roles Owner (decide), Steward (da significado a los datos) y Custodian (opera la plataforma) de Data Quality, Medallion y Data Lineage; aquí se asignan a actividades concretas.',
    variants: CH2_VARIANTS,
    stages: ['raci', 'engine'],
    terms: { core: ['raci-matrix', 'segregation-of-duties'], support: ['data-owner', 'data-steward', 'data-custodian', 'default-deny'] },
    conclusion: ({ variant, facts: m }) => {
      const r = raciModel(run, variant.request);
      const checks = r.checks;
      const sod = checks === null ? 'la solicitud no pone en juego una aprobación'
        : checks.separated ? 'quien aprueba, quien custodia y quien usa son sujetos distintos'
          : `se rompe la separación de funciones (${list(checks.conflicts.map(([a, b]) => `${DUTY_LABEL[a].toLowerCase()} y ${DUTY_LABEL[b].toLowerCase()} son ${actor(r, a === 'aprueba' ? 'aprueba' : a)}`))})`;
      const auth = checks === null ? '' : checks.authorized ? '; quien aprueba es el Owner del activo' : `; quien aprueba no es el Owner (${ownerOf(r)})`;
      return `${m.request.id}: aprueba ${actor(r, 'aprueba')}, custodia ${actor(r, 'custodia')} y usa ${actor(r, 'usa')}: ${sod}${auth}. El motor decidió «${m.decision.label}» (razón principal: ${principal(m)}) y el registro ${m.evidence.id} deja la evidencia. La matriz reparte la responsabilidad; la política y el motor la hacen cumplir.`;
    },
    limitations: [
      'La matriz RACI es un ejemplo ficticio: las organizaciones reales asignan los papeles según su estructura y sus procesos.',
      'La vista comprueba la separación de funciones con los datos de la solicitud (quién pide, aprueba, custodia y usa); no detecta colusión entre personas distintas.',
      FICTITIOUS_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de abrir cada variante, pida que predigan si el motor aprobará y por qué.',
      'G1: el patrón correcto. Pida que señalen en la matriz la celda en la que actuó el Owner.',
      'M08 frente a M27: ambas se deniegan, por razones distintas. En M08 se rompe la separación de funciones; en M27 no, pero aprueba quien no es el Owner.',
      'M09: los tres papeles los ocupan sujetos distintos y el custodio no decide; aun así el dato llega enmascarado.',
      'Cierre: aprobar, custodiar y usar son tres funciones; si una persona reúne dos, la solicitud se detiene.',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Abra el capítulo con la vista «Matriz RACI»: las celdas marcadas son las del sujeto que actuó en la solicitud.', 'Tenga a mano la vista «Motor de políticas» para contrastar la comprobación de la matriz con la decisión del motor.', 'Recuerde que la matriz, las políticas y los datos son ficticios.'],
    steps: [
      'Pregunta inicial: «si una persona pide un acceso, ¿quién debería aprobarlo y por qué no ella misma?». Deje que el grupo la responda antes de abrir la matriz.',
      'Recorra la matriz con las flechas y lea cada papel. Compruebe que cada actividad tiene un solo Aprobador.',
      'Abra G1 (el camino correcto) y luego M08: pida identificar qué papel se repite en M08.',
      'Compare M08 con M27: ambas se deniegan; pida explicar qué falla en cada una.',
      'Cierre con M09: los tres papeles en sujetos distintos y el dato entregado con máscaras.',
    ],
    discuss: ['¿Qué riesgo corre la organización si quien pide también aprueba?', '¿Por qué el Steward, que conoce los datos, no puede aprobar el acceso?', '¿Qué más habría que revisar si dos personas distintas se ponen de acuerdo?'],
    pitfalls: ['Creer que separar funciones es lo mismo que tener un aprobador: en M27 se separan y aun así se deniega.', 'Confundir al Custodian (opera) con el Owner (decide).', 'Creer que la matriz RACI ejecuta controles: solo asigna responsabilidades.'],
    assess: ['El estudiante lee la matriz y nombra el Aprobador de cada actividad.', 'Distingue una violación de la separación de funciones de una aprobación por quien no es Owner.'],
  },
  questions: [
    q('q2-1', 2, 'En {{v:g1}}, ¿qué decide el motor y por qué esta aprobación sí cumple el reparto de papeles?',
      'Reconocer el patrón correcto: quien aprueba es el Owner y no es quien pidió ni quien custodia.',
      'El ingeniero pidió una autorización temporal de lectura sobre las capas Bronze y Silver. Otra persona la aprueba. La matriz RACI y la solicitud dicen quién ocupa cada papel.',
      'Abra {{v:g1}} en la vista «Matriz RACI»: compare quién aprueba con el Owner de los activos y con quien pidió.',
      `El motor decidió «${M.g1.decision.label}» (razón principal: ${principal(M.g1)}). Aprueba ${actor(R.g1, 'aprueba')}, que es el Owner de ${list(R.g1.assets)}; quien pidió y usará el acceso es ${actor(R.g1, 'usa')} y custodia ${actor(R.g1, 'custodia')}. Los tres son sujetos distintos.`,
      'Aprobar es una función de gobernanza que corresponde al Owner del activo. Cuando coincide con el papel de la matriz y nadie reúne dos funciones, la política concede la aprobación.',
      ['Creer que cualquier rol con conocimiento del dato puede aprobar.', 'Creer que aprobar y custodiar son la misma función.'],
      [...REQUEST_EVIDENCE, 'raci:matrix', 'raci:actors'],
      [...ENGINE_REVEALS, 'raci:verdict'],
      ['rule-permit', 'Permitir']),
    q('q2-2', 2, 'En {{v:m08}} el ingeniero tiene un motivo legítimo para pedir el acceso. ¿Qué decide el motor y qué razón lo explica?',
      'Identificar la violación de la separación de funciones.',
      'El ingeniero pide una autorización y la aprueba él mismo. El motivo del acceso no cambia quién debe aprobarlo.',
      'Abra {{v:m08}} y compare, en la vista «Matriz RACI», quién pide con quién aprueba y con el Owner del activo.',
      `Se deniega (razones: ${codes(M.m08)}). Pide y aprueba el mismo sujeto, ${actor(R.m08, 'aprueba')}, y el Owner de los activos es ${ownerOf(R.m08)}: se rompe la separación de funciones y además aprueba quien no es el Owner.`,
      'Nadie aprueba su propia solicitud. La política lo prohíbe de forma estructural: ni una excepción lo anula, porque no depende de que el motivo sea bueno sino de que el control sea independiente.',
      ['Creer que un buen motivo justifica la autoaprobación.', 'Creer que la prohibición se levanta con una excepción.'],
      [...REQUEST_EVIDENCE, 'raci:matrix', 'raci:actors'],
      [...ENGINE_REVEALS, 'raci:verdict'],
      ['sod-violation', 'unauthorized-approver']),
    q('q2-3', 2, 'En {{v:m27}} aprueba el Steward, que no es quien pidió el acceso. ¿Qué decide el motor y por qué?',
      'Distinguir «sujetos distintos» de «el papel correcto».',
      'El Steward conoce el significado de los datos y no pidió el acceso. Aun así la política tiene un aprobador designado.',
      'Abra {{v:m27}}, mire quién aprueba y quién es el Owner en la vista «Matriz RACI», y después las razones en el motor.',
      `Se deniega (razón principal: ${principal(M.m27)}). Aprueba ${actor(R.m27, 'aprueba')}, que es el Steward y no el Owner (${ownerOf(R.m27)}). No se rompe la separación de funciones porque pide ${actor(R.m27, 'usa')}; falla el papel de quien aprueba.`,
      'La separación de funciones es necesaria pero no suficiente: la política dice quién tiene el papel de Aprobador en la matriz, y solo ese papel concede la autorización.',
      ['Creer que cualquier sujeto distinto del solicitante puede aprobar.', 'Creer que el Steward aprueba accesos por conocer los datos.'],
      [...REQUEST_EVIDENCE, 'raci:matrix', 'raci:actors'],
      [...ENGINE_REVEALS, 'raci:verdict'],
      ['unauthorized-approver', 'DENY']),
    q('q2-4', 2, 'En {{v:m09}} el ingeniero lee con la autorización que aprobó el Owner. ¿Qué decide el motor y qué hace con las columnas de identificación?',
      'Ver que el uso autorizado sigue sometido a obligaciones aunque los tres papeles estén bien separados.',
      'El Owner aprobó la autorización y el ingeniero la usa; el custodio opera la plataforma. Tener permiso no equivale a recibir todo sin protección.',
      'Abra {{v:m09}} y recorra las fases del motor: después de la combinación, lea las obligaciones y lo entregado.',
      `El motor decidió «${M.m09.decision.label}» (razón principal: ${principal(M.m09)}) con ${plural(M.m09.obligations.length, 'obligación', 'obligaciones')}: ${M.m09.obligations.map((o) => o.text).join('; ')}. Aprueba ${actor(R.m09, 'aprueba')}, custodia ${actor(R.m09, 'custodia')} y usa ${actor(R.m09, 'usa')}.`,
      'Separar funciones no sustituye a las obligaciones: el Owner autoriza el acceso y el punto de aplicación entrega el dato protegido; el ingeniero opera la plataforma sin ver identificadores.',
      ['Creer que una autorización aprobada entrega los datos sin protección.', 'Creer que la separación de funciones hace innecesarias las obligaciones.'],
      [...REQUEST_EVIDENCE, 'raci:matrix', 'raci:actors'],
      [...ENGINE_REVEALS, 'raci:verdict'],
      ['correo (total)', 'PERMIT+O']),
  ],
  elementKeys: {
    'raci:matrix': 'Evidencia · matriz RACI: papel de cada rol en cada actividad',
    'raci:actors': 'Evidencia · quién pide, aprueba, custodia y usa en la solicitud',
    'raci:verdict': 'Conclusión · separación de funciones, autorización del aprobador y decisión de cada aprobación',
  },
};
