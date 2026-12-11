import { engineModel, type EngineModel } from '../../state/model';
import { qualityModel, CRITERION_LABEL } from '../../state/models/indicators.quality';
import { defineScript, eventsOf, runScript } from '../../state/script';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { list, plural } from '../format';

/**
 * Capítulo 12 · Calidad como control (agente D3, Incremento D). Casos de la matriz: M28 (la puerta de calidad antes de Gold, con la
 * calidad rechazada y con la aprobada), M12 (publicar correos en Gold) y M02 (el mismo agregado con otra finalidad). Todas las cifras y
 * los nombres salen de la ejecución del guion; las políticas son ficticias.
 */
export const CH12_SCRIPT = defineScript({ cases: ['M02', 'M12', 'M28'] });

export const CH12_VARIANTS: readonly Variant[] = [
  { id: 'm28r', label: 'M28 · Calidad rechazada: la puerta cierra', scenario: 'ch12', request: 'M28-rechazada',
    note: 'La política de publicación en Gold exige calidad aprobada en el origen: con la calidad rechazada la condición falla, la política no aplica y la publicación cae en la denegación por defecto.' },
  { id: 'm28a', label: 'M28 · Calidad aprobada: la puerta abre', scenario: 'ch12', request: 'M28-aprobada',
    note: 'La misma publicación del mismo ingeniero con la calidad aprobada: solo cambia el estado de calidad del origen. Enseña que la puerta es una condición de un permiso y que el permiso lo da la política.' },
  { id: 'm12', label: 'M12 · Calidad aprobada, publicación prohibida', scenario: 'ch12', request: 'M12',
    note: 'El origen pasa la puerta y, aun así, publicar correos en Gold se deniega: la calidad es necesaria para publicar, no suficiente, y una prohibición estructural prevalece sobre cualquier permiso.' },
  { id: 'm02', label: 'M02 · Dato con calidad, finalidad inadecuada', scenario: 'ch12', request: 'M02',
    note: 'Un agregado con calidad aprobada que sirve a un tablero no sirve para actuar sobre una persona: enseña que la adecuación al propósito es otra pregunta distinta de la calidad técnica.' },
];

const RUN = runScript(CH12_SCRIPT);
const EVENTS = eventsOf(CH12_SCRIPT);
const E = (id: string): EngineModel => engineModel(RUN, id);
const Q = (id: string) => qualityModel(RUN, EVENTS, id);
const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const codes = (m: EngineModel): string => list(m.decision.reasons.map((r) => r.code.split('(')[0]));

const DECISION_KEYS = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record'];
const EVIDENCE = ['request:card', 'request:policies', 'quality:assets'];

/** Criterios de adecuación que cumple y que no cumple la celda de la solicitud. */
const fitnessOf = (id: string) => {
  const s = Q(id).selected;
  return { fit: s?.fit ?? false, ok: (s?.criteria ?? []).filter((c) => c.ok).map((c) => CRITERION_LABEL[c.id as keyof typeof CRITERION_LABEL].toLowerCase()), bad: (s?.criteria ?? []).filter((c) => !c.ok).map((c) => CRITERION_LABEL[c.id as keyof typeof CRITERION_LABEL].toLowerCase()), asset: s?.assetId ?? '', purpose: s?.purpose ?? '' };
};

export const ch12: ChapterModule = {
  script: CH12_SCRIPT,
  chapter: {
    id: 12, title: 'Calidad como control', opens: 'end',
    objective: 'Distinguir la calidad técnica de un dato, que es lo único que ve la puerta de calidad antes de Gold, de su adecuación al propósito, y reconocer que ninguna de las dos sustituye a la política que decide.',
    guide: '¿Un dato con calidad aprobada sirve para cualquier uso?',
    intro: 'La calidad también es un control: antes de publicar en Gold, la política exige que el activo de origen tenga la calidad aprobada. Esa puerta mira un solo dato técnico, el estado de calidad del origen, y es una condición de un permiso: quien decide sigue siendo la política. Pero un dato técnicamente perfecto puede no servir para lo que se quiere hacer con él: un agregado alimenta un tablero y no sirve para decidir sobre una persona. Compare las cuatro variantes: cambie la calidad del origen, publique algo prohibido y pida el mismo agregado con otra finalidad. La adecuación que muestra el simulador es un ejemplo declarativo, no una política. Las políticas son ficticias.',
    prerequisite: 'Data Quality (adecuación al propósito) y arquitectura Medallion (Bronze, Silver y Gold), y los roles y la política de las vistas anteriores; aquí solo se citan.',
    variants: CH12_VARIANTS,
    stages: ['engine', 'indicators'],
    terms: { core: ['quality-gate', 'fitness-for-purpose'], support: ['default-deny', 'deny-overrides', 'policy-decision-point'] },
    conclusion: ({ facts: m }) => {
      const qm = Q(m.requestId);
      const f = fitnessOf(m.requestId);
      const gate = qm.gate
        ? `La puerta de calidad ${qm.gate.conditionHolds ? 'se cumple' : 'falla'}: ${qm.gate.assetId} tiene calidad «${qm.gate.quality}» y la política exige «${qm.gate.required}».`
        : 'Esta solicitud no pasa por la puerta de calidad.';
      const fit = f.asset ? ` La adecuación de ${f.asset} a la finalidad ${f.purpose}: ${f.fit ? 'apto' : `no apto (falla ${list(f.bad)})`}.` : '';
      return `${m.request.id}: ${m.decision.label} (razones: ${codes(m)}). ${gate}${fit} La calidad técnica es necesaria y no suficiente: decide la política, y que el dato sirva para el propósito es otra pregunta.`;
    },
    limitations: [
      'La calidad del simulador tiene dos estados por activo (aprobada o rechazada): no mide dimensiones de calidad ni ejecuta reglas de calidad sobre los datos.',
      'La adecuación al propósito de este capítulo es un ejemplo declarativo con tres criterios (calidad técnica, granularidad por titular y consentimiento disponible), no una política ni un algoritmo de calidad.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de abrir M28, pida predecir qué cambia si solo se modifica el estado de calidad del origen.',
      'M28: use el panel de Indicadores (calidad como control) para ver el estado de calidad en el instante de cada publicación.',
      'M12: la calidad está aprobada y la publicación se deniega; pregunte cuál de las dos cosas decide.',
      'M02: abra la matriz de adecuación y recorra las celdas con las flechas; compare el agregado de Gold con el de Silver.',
      'Cierre: la calidad es una condición del permiso, la adecuación es otra pregunta y la decisión es de la política.',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Abra el capítulo en modo Exploración: la cadena completa de M28 con la calidad rechazada aparece al cargar.', 'Tenga a mano el panel de Indicadores, que muestra la calidad de cada activo, la puerta y la matriz de adecuación.'],
    steps: [
      'Pregunta inicial: «si un dato tiene calidad aprobada, ¿sirve para cualquier uso?». Anote las respuestas antes de abrir la puerta de calidad.',
      'Recorra M28 con la calidad rechazada y después aprobada. Pida señalar qué dato de la solicitud o del contexto cambió.',
      'Abra M12: la calidad del origen está aprobada y la publicación se deniega. Pregunte qué control decide.',
      'Cierre con M02 y la matriz de adecuación: el mismo agregado sirve a un tablero y no a una finalidad que actúa sobre una persona.',
    ],
    discuss: ['¿Qué aporta la puerta de calidad que no aporta la política, y al revés?', '¿Quién debería definir el criterio de adecuación de un dato para un propósito?'],
    pitfalls: ['Creer que calidad aprobada equivale a «sirve para todo uso».', 'Creer que la puerta de calidad concede el permiso: solo es una condición del permiso.', 'Creer que la matriz de adecuación es una política del motor: es un ejemplo declarativo.'],
    assess: ['El estudiante explica por qué una publicación se deniega con la calidad rechazada y se permite con la aprobada.', 'Distingue, con un ejemplo de la matriz, calidad técnica de adecuación al propósito.'],
  },
  questions: [
    q('q12-1', 12, 'En {{v:m28r}} el ingeniero tiene el rol que publica en Gold y pide publicar desde silver.ventas. ¿Qué decide el motor y por qué?',
      'Reconocer la puerta de calidad como una condición del permiso de publicar.',
      'La política de publicación en Gold da el permiso al ingeniero solo si se cumple una condición sobre el activo de origen.',
      'Abra {{v:m28r}}, lea la calidad de silver.ventas en el panel de Indicadores y compárela con lo que exige la política.',
      `El motor decide «${E('M28-rechazada').decision.label}» (razón principal: ${principal(E('M28-rechazada'))}). La puerta falla: la política exige calidad «${Q('M28-rechazada').gate?.required}» en ${Q('M28-rechazada').gate?.assetId} y vale «${Q('M28-rechazada').gate?.quality}». La condición es falsa, la política no aplica y, sin otra que lo permita, se deniega por defecto.`,
      'La calidad es una condición del permiso, no un permiso. Cuando la condición falla, el permiso no existe y la denegación por defecto cierra la publicación.',
      ['Creer que el ingeniero necesita otro rol: tiene el que publica, falla la condición del activo.', 'Creer que la puerta decide por sí sola: la decisión la toma el motor con la política.'],
      EVIDENCE, [...DECISION_KEYS, 'quality:gate', 'indicators:requests', ...NARRATIVE_KEYS],
      ['condition-false', 'La condición falla', 'DENY']),
    q('q12-2', 12, 'Compare {{v:m28r}} con {{v:m28a}}: es la misma publicación del mismo ingeniero. ¿Qué dato cambió y qué decide el motor en la segunda?',
      'Aislar la calidad del origen como lo único que cambia entre las dos decisiones.',
      'Las dos solicitudes comparten sujeto, recurso, operación y finalidad; solo se separan por el instante en que se piden.',
      'Alterne entre {{v:m28r}} y {{v:m28a}}: mire la calidad de silver.ventas en cada instante y la decisión de la tarjeta.',
      `Cambió la calidad de ${Q('M28-aprobada').gate?.assetId}: de «${Q('M28-rechazada').gate?.quality}» a «${Q('M28-aprobada').gate?.quality}». Con la condición cumplida la política de publicación aplica y el motor decide «${E('M28-aprobada').decision.label}» (razón principal: ${principal(E('M28-aprobada'))}).`,
      'Una decisión depende del contexto que lee: el mismo sujeto, el mismo recurso y la misma finalidad dan decisiones distintas cuando cambia un dato del activo.',
      ['Creer que cambió el rol del ingeniero o su finalidad: no cambiaron.', 'Creer que la decisión anterior se «corrige» sola: son dos solicitudes distintas con su propio registro.'],
      EVIDENCE, [...DECISION_KEYS, 'quality:gate', 'indicators:requests', ...NARRATIVE_KEYS],
      ['rule-permit', 'Permitir', 'condition-false']),
    q('q12-3', 12, '{{v:m12}} publica la columna de correos de silver.clientes en Gold y el origen tiene calidad aprobada. ¿Qué decide el motor y qué razón principal deja?',
      'Entender que pasar la puerta de calidad no basta para publicar.',
      'El activo de origen cumple lo que exige la política de publicación. La solicitud, sin embargo, publica una columna de otro tipo.',
      'Abra {{v:m12}} y mire la política que aplica a la solicitud y qué ocurre cuando una denegación estructural y un permiso aplican a la vez.',
      `El motor decide «${E('M12').decision.label}» (razón principal: ${principal(E('M12'))}; razones: ${codes(E('M12'))}). La política de publicación sí aplica (calidad aprobada), pero una prohibición estructural sobre columnas confidenciales prevalece.`,
      'La calidad es necesaria para publicar, no suficiente. La denegación prevalece sobre el permiso y una prohibición estructural no se exceptúa: ninguna calidad la levanta.',
      ['Creer que con calidad aprobada se puede publicar cualquier columna.', 'Creer que una excepción podría levantar la prohibición estructural: no se puede.'],
      EVIDENCE, [...DECISION_KEYS, 'indicators:requests', 'indicators:catalog', 'indicators:authorizations', 'indicators:lifecycle', 'indicators:privilege', 'indicators:maturity', ...NARRATIVE_KEYS],
      ['structural-deny', 'DENY']),
    q('q12-4', 12, 'gold.ventas_ciudad tiene calidad técnica aprobada y alimenta un tablero. En {{v:m02}} se pide con otra finalidad. ¿Qué dice la adecuación al propósito y qué criterio no se cumple?',
      'Distinguir la calidad técnica de la adecuación al propósito.',
      'El mismo activo puede servir a una finalidad y no a otra, aunque su calidad técnica no cambie.',
      'Abra {{v:m02}}, vaya al panel de Indicadores y recorra la matriz de adecuación con las flechas hasta la celda de esa finalidad.',
      `${fitnessOf('M02').asset} con la finalidad ${fitnessOf('M02').purpose}: ${fitnessOf('M02').fit ? 'apto' : 'no apto'}. Cumple ${list(fitnessOf('M02').ok)}, pero falla ${list(fitnessOf('M02').bad)}. Además, el motor decide «${E('M02').decision.label}» (razón principal: ${principal(E('M02'))}): la política y la adecuación son preguntas distintas.`,
      'La calidad técnica solo dice que el dato está bien hecho; la adecuación dice si sirve para el propósito. Un agregado ya no sabe de quién es cada fila, así que no sirve para actuar sobre una persona.',
      ['Creer que calidad aprobada equivale a apto para todo uso.', 'Creer que la matriz de adecuación es una política que el motor aplica: es un ejemplo declarativo.'],
      EVIDENCE, [...DECISION_KEYS, 'quality:fitness', 'indicators:requests', ...NARRATIVE_KEYS],
      ['no apto', 'Granularidad por titular', 'default-deny']),
  ],
  elementKeys: {
    'quality:assets': 'Evidencia · calidad técnica de cada activo de Silver y Gold en el instante de la solicitud',
    'quality:gate': 'Conclusión · resultado de la puerta de calidad: la condición, la calidad y la razón',
    'quality:fitness': 'Conclusión · adecuación de cada activo a cada finalidad y sus criterios',
    'indicators:requests': 'Conclusión · solicitudes por resultado, denegaciones por razón y obligaciones aplicadas',
  },
};

/** Cifras de la ejecución para las pruebas y la guía: cuántos activos y finalidades recorre la matriz de adecuación. */
export const ch12Facts = (): { assets: number; purposes: number; cells: number } => {
  const m = Q('M28-rechazada');
  return { assets: m.assets.length, purposes: m.purposes.length, cells: m.matrix.length };
};
export const ch12Text = (): string => `${plural(ch12Facts().cells, 'celda', 'celdas')} de adecuación`;
