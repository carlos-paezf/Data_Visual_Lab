import { engineModel, type EngineModel } from '../../state/model';
import { contractModel, CHECK_LABEL, type ContractModel } from '../../state/models/contract';
import { defineScript, runScript } from '../../state/script';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { CAMPAIGN_REQUEST, campaignEvents } from './d2common';
import { list, plural } from '../format';

export const CH11_VARIANTS: readonly Variant[] = [
  { id: 'cumplido', label: 'Contrato cumplido', scenario: 'ch11', request: 'M01',
    note: 'La entrega coincide con lo prometido en esquema, clasificación, finalidad y frescura: es el punto de comparación y enseña qué significa cumplir un contrato.' },
  { id: 'finalidad-violada', label: 'Finalidad distinta de la pactada', scenario: 'ch11', request: CAMPAIGN_REQUEST,
    note: 'La entrega se usa para una finalidad que el contrato no incluye: enseña que el contrato se viola aunque la decisión de acceso haya sido correcta (incidente 3).' },
  { id: 'esquema-roto', label: 'Esquema distinto del prometido', scenario: 'ch11', request: 'M24',
    note: 'El productor entrega columnas que no son las del contrato: enseña que un cambio de esquema rompe al consumidor aunque nadie haya violado ninguna política.' },
  { id: 'sla-incumplido', label: 'Nivel de servicio incumplido', scenario: 'ch11', request: 'M17b',
    note: 'Los datos llegan más viejos de lo prometido: enseña que el contrato también compromete la frescura, no solo el contenido.' },
];

/** Guion del capítulo 11: M01, M24 y M17b, más el incidente 3 con la solicitud de la campaña (la finalidad violada). */
export const CH11_SCRIPT = defineScript({ cases: ['M01', 'M24', 'M17b'], extraEvents: campaignEvents() });

const RUN = () => runScript(CH11_SCRIPT);
const MODEL = (request: string): EngineModel => engineModel(RUN(), request);
const CT = (id: string): ContractModel => contractModel(id as ContractModel['variant'], RUN());
const E = { cumplido: MODEL('M01'), 'finalidad-violada': MODEL(CAMPAIGN_REQUEST), 'esquema-roto': MODEL('M24'), 'sla-incumplido': MODEL('M17b') } as const;

const violatedChecks = (m: ContractModel): string => list(m.checks.filter((c) => c.violated).map((c) => CHECK_LABEL[c.id].toLowerCase()));
const REVEALS = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', 'contract:verdict', ...NARRATIVE_KEYS];
const EVIDENCE = ['request:card', 'contract:terms', 'contract:delivery'];

export const ch11: ChapterModule = {
  script: CH11_SCRIPT,
  chapter: {
    id: 11, title: 'Contratos y responsabilidades', opens: 'end',
    objective: 'Reconocer que un contrato de datos es una promesa del productor al consumidor que se puede violar de cuatro formas, que su violación no es lo mismo que una decisión de acceso incorrecta y que alguien responde por ella.',
    guide: '¿Qué prometió el productor y qué recibió el consumidor?',
    intro: 'La política decide quién puede leer; el contrato dice qué se promete entregar. Un contrato de datos fija el esquema, la clasificación máxima, las finalidades admitidas, la frescura y quién responde. Obliga a las dos partes: el productor se compromete a entregar lo prometido y el consumidor, a usarlo solo para las finalidades pactadas. Se viola de cuatro formas: un esquema distinto, una clasificación superada, una finalidad que el contrato no incluye o datos más viejos de lo prometido. Puede violarse sin que ninguna política se haya incumplido, y a la inversa. Compare las cuatro variantes con el contrato cumplido y busque qué columna del esquema, qué finalidad o qué plazo falla. Los contratos del simulador son ejemplos ficticios.',
    prerequisite: 'Capítulos 1 y 7: la decisión de acceso y la finalidad. Idea general de contrato de datos y de nivel de servicio.',
    variants: CH11_VARIANTS,
    stages: ['contract', 'engine'],
    terms: { core: ['data-contract', 'contract-violation'], support: ['sla', 'purpose-limitation', 'fitness-for-purpose'] },
    conclusion: ({ variant }) => {
      const m = CT(variant.id);
      if (m.violations.length === 0) return `${m.id}: la entrega cumple el contrato en esquema, clasificación, finalidad y frescura (edad ${m.ageTicks}, máximo ${m.freshnessTicks}). Cumplir el contrato no es lo mismo que cumplir las políticas: son dos controles distintos.`;
      return `${m.id}: el contrato se viola en ${violatedChecks(m)} (${plural(m.violations.length, 'infracción', 'infracciones')}). Responde ${m.responsible}.${m.use ? ` La decisión de acceso de ${m.use.requestId} fue para ${m.use.decided ?? 'ninguna finalidad'} y el uso registrado fue ${m.use.used ?? 'ninguno'}.` : ''} El contrato no sustituye a la política ni la política al contrato.`;
    },
    limitations: [
      'Los cuatro contratos son ejemplos ficticios con valores fijos; el simulador no negocia ni versiona contratos.',
      'La responsabilidad se asigna a un rol del catálogo; en una organización real también hay acuerdos entre equipos que aquí no se modelan.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Cumplido: lea el contrato y la entrega columna a columna antes de abrir la comprobación.',
      'Finalidad violada: pregunte si la política habría permitido la lectura y qué control detectó el uso distinto.',
      'Esquema roto: busque qué columna cambió de tipo o falta.',
      'Nivel de servicio: pregunte cuánto tarda en notarse un dato viejo.',
    ],
  },
  guide: {
    minutes: 20,
    prepare: ['Abra el capítulo en modo Exploración. «Contrato» muestra lo prometido y lo entregado; «Motor de políticas» muestra la decisión de acceso.', 'Los contratos son ejemplos ficticios.'],
    steps: [
      'Pregunta inicial: «si el productor cambia una columna, ¿quién se entera y quién responde?». Anote las respuestas.',
      'Variante cumplida: lea lo prometido y lo entregado.',
      'Finalidad violada: compare la decisión con el uso registrado.',
      'Esquema roto y nivel de servicio: busque la diferencia en cada tabla.',
    ],
    discuss: ['¿Quién debería detectar que un contrato se violó?', '¿Puede violarse un contrato sin violarse ninguna política?'],
    pitfalls: ['Creer que un contrato es una política.', 'Creer que cumplir el contrato prueba que los datos son de calidad.'],
    assess: ['El estudiante nombra qué parte del contrato se violó en cada variante.', 'Distingue el contrato de la política de acceso.'],
  },
  questions: [
    q('q11-1', 11, 'En {{v:cumplido}}, ¿el productor cumple lo prometido en las cuatro dimensiones del contrato?',
      'Reconocer qué significa cumplir un contrato.',
      'El productor entrega un agregado al consumidor. El contrato fija esquema, clasificación, finalidad y frescura.',
      'Abra {{v:cumplido}} y compare, en «Contrato», lo prometido con lo entregado en cada dimensión.',
      `Sí: ${plural(CT('cumplido').columns.length, 'columna', 'columnas')} coinciden en nombre y tipo, ninguna supera la clasificación máxima, la finalidad figura en el contrato y la edad (${CT('cumplido').ageTicks}) no supera el máximo (${CT('cumplido').freshnessTicks}). ${plural(CT('cumplido').violations.length, 'infracción', 'infracciones')}.`,
      'Cumplir un contrato es coincidir en esquema, clasificación, finalidad y frescura. Es una condición distinta de la decisión de acceso.',
      ['Creer que cumplir el contrato prueba que los datos son correctos.', 'Creer que basta una de las cuatro dimensiones.'],
      EVIDENCE,
      REVEALS,
      ['La entrega cumple el contrato']),
    q('q11-2', 11, 'En {{v:finalidad-violada}} la lectura se decidió con una finalidad y el contrato se entregó para otra. ¿Qué dimensión se viola y quién responde?',
      'Ver que el contrato se viola aunque la decisión de acceso sea correcta.',
      'La campaña de marketing recibe un agregado que el contrato destinaba al análisis comercial.',
      'Abra {{v:finalidad-violada}} y compare, en «Contrato», las finalidades pactadas con la de la entrega.',
      `Se viola ${violatedChecks(CT('finalidad-violada'))}: la entrega se usa para ${CT('finalidad-violada').checks.find((c) => c.id === 'purpose')?.delivered}, que no figura entre ${list((CT('finalidad-violada').checks.find((c) => c.id === 'purpose')?.promised ?? '').split(', '))}. El responsable del contrato es ${CT('finalidad-violada').responsible}, pero la desviación de finalidad es del consumidor (${CT('finalidad-violada').consumer}). La decisión de acceso fue «${E['finalidad-violada'].decision.label}» y nada la contradijo: el contrato y la política son controles distintos.`,
      'El contrato obliga a las dos partes y compromete el uso, no solo la lectura. La desviación de finalidad es del consumidor, que usó la entrega para otra finalidad; el contrato tiene además un responsable asignado.',
      ['Creer que una decisión de acceso correcta implica una entrega conforme.', 'Creer que el contrato solo obliga al productor: el consumidor también se obliga a respetar las finalidades pactadas.'],
      EVIDENCE,
      REVEALS,
      ['no figura en el contrato', 'La finalidad de la entrega']),
    q('q11-3', 11, 'En {{v:esquema-roto}} nadie violó ninguna política y aun así el contrato falla. ¿Qué cambió en lo entregado?',
      'Reconocer la ruptura del esquema.',
      'El productor entrega columnas para un modelo analítico. Entre lo prometido y lo entregado hay una diferencia.',
      'Abra {{v:esquema-roto}} y busque, en la tabla del esquema, las filas que no coinciden.',
      `Fallan ${plural(CT('esquema-roto').columns.filter((c) => c.problem !== 'ok').length, 'columna', 'columnas')}: ${list(CT('esquema-roto').columns.filter((c) => c.problem !== 'ok').map((c) => `${c.column} (${c.problem === 'missing' ? 'falta' : c.problem === 'type-changed' ? 'cambió de tipo' : c.problem === 'undeclared' ? 'no estaba declarada' : 'supera la clasificación'})`))}. La decisión de acceso fue «${E['esquema-roto'].decision.label}»: el esquema roto no se ve en la política.`,
      'Un cambio de esquema rompe al consumidor aunque la política permita la lectura. Es una violación del contrato, no del acceso.',
      ['Creer que solo una política puede ser incumplida.', 'Creer que añadir columnas no rompe nada.'],
      EVIDENCE,
      REVEALS,
      ['Falta la columna', 'Cambió el tipo']),
    q('q11-4', 11, 'En {{v:sla-incumplido}} los datos llegan, pero el contrato falla. ¿Cuánto se pasó la edad de lo prometido?',
      'Ver que el contrato compromete la frescura.',
      'El contrato promete datos con una edad máxima. La entrega usa datos de otro instante.',
      'Abra {{v:sla-incumplido}} y compare, en «Contrato», la edad de los datos con la frescura prometida.',
      `La edad es ${CT('sla-incumplido').ageTicks} y el máximo prometido, ${CT('sla-incumplido').freshnessTicks}: se pasó por ${plural(CT('sla-incumplido').ageTicks - CT('sla-incumplido').freshnessTicks, 'instante', 'instantes')}. Responde ${CT('sla-incumplido').responsible}.`,
      'El nivel de servicio también es una promesa: un dato viejo entregado a tiempo sigue incumpliendo el contrato.',
      ['Creer que entregar es cumplir.', 'Creer que la frescura solo importa para datos en tiempo real.'],
      EVIDENCE,
      REVEALS,
      ['más viejos de lo prometido']),
  ],
  elementKeys: {
    'contract:terms': 'Evidencia · lo prometido en el contrato: productor, consumidor, finalidades, frescura y responsable',
    'contract:delivery': 'Evidencia · lo entregado: esquema, clasificación, finalidad y edad de los datos',
    'contract:verdict': 'Conclusión · comprobación del contrato: qué dimensión se viola y quién responde',
  },
};
