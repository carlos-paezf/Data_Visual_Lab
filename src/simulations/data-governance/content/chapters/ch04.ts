import { PEPS, SUBJECTS, ASSETS, MATRIX, type ExceptionDraft, type Request, type ScenarioEvent } from '../../domain';
import { activation } from '../../domain/incidents';
import { engineModel, type EngineModel } from '../../state/model';
import { latticeModel, CLASSIFICATION_LABEL, PURPOSE_GATE } from '../../state/models/catalog';
import { defineScript, runScript } from '../../state/script';
import { FICTITIOUS_LIMIT, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { ENGINE_REVEALS, REQUEST_EVIDENCE } from './ch02.shared';
import { list, plural } from '../format';

/**
 * Capítulo 4 · Clasificación y deriva (agente D1, Incremento D). Casos M03 y M04 antes y después del incidente 4 (`correo` pasa de
 * confidencial a interno), más una excepción aprobada por el Owner. Los eventos clonan los de la matriz con otro identificador.
 */
type RequestEvent = Extract<ScenarioEvent, { kind: 'request' }>;
const original = (id: string): RequestEvent => MATRIX.find((c) => c.id === id)!.events[0] as RequestEvent;
const clone = (ev: RequestEvent, id: string, t: number, seq = 0): ScenarioEvent => ({ kind: 'request', t, seq, request: { ...ev.request, id, t, seq } as Request });

/** Excepción de aprobación del Owner: acota la lectura de `correo` para la analista, con vigencia corta. */
const EX_CORREO: ExceptionDraft = {
  id: 'EX-CORREO',
  scope: { subjects: [SUBJECTS.analyst], operations: ['read'], resources: [{ assets: [ASSETS.silverClientes], columns: ['cliente', 'correo'] }], purposes: ['analisis-comercial'] },
  validity: { from: 8, to: 11 }, requestedBy: SUBJECTS.analyst, overrides: [],
  obligations: [{ kind: 'project-only', columns: ['cliente', 'correo'] }, { kind: 'mask', column: 'correo', method: 'dominio' }],
  justification: 'Análisis comercial: la analista necesita el correo enmascarado por dominio para segmentar clientes durante una ventana corta; la finalidad es la misma que declara la solicitud.',
};

export const CH4_SCRIPT = defineScript({
  cases: ['M03', 'M04'],
  extraEvents: [
    activation('misclassification', 5),
    clone(original('M03'), 'M03-reclasificado', 6), clone(original('M04'), 'M04-reclasificado', 6, 1),
    { kind: 'request', t: 8, seq: 0, request: { id: 'approve-EX-CORREO', t: 8, seq: 0, subject: SUBJECTS.owner, purpose: null, pep: PEPS.app, operation: 'grant-approve', target: { kind: 'exception', draft: EX_CORREO } } },
    clone(original('M03'), 'M03-excepcion', 9),
  ],
});

export const CH4_VARIANTS: readonly Variant[] = [
  { id: 'm03', label: 'M03 · Lectura de correo antes de la deriva', scenario: 'ch4', request: 'M03',
    note: 'Con la clasificación original, la lectura de la columna de correo choca con la regla de finalidad: es la línea de base, la que la reclasificación va a alterar.' },
  { id: 'm03-reclasificado', label: 'M03 · La misma lectura tras reclasificar', scenario: 'ch4', request: 'M03-reclasificado',
    note: 'La misma petición después de que el incidente rebaja la clasificación de la columna: enseña a predecir el efecto de una reclasificación y que cambia la razón, no necesariamente el resultado.' },
  { id: 'm04', label: 'M04 · Otra lectura del mismo activo', scenario: 'ch4', request: 'M04',
    note: 'Un contraste: una lectura que no depende de la regla de finalidad. Enseña que la reclasificación solo mueve las decisiones que dependen de esa clasificación.' },
  { id: 'm03-excepcion', label: 'M03 · Con una excepción aprobada por el Owner', scenario: 'ch4', request: 'M03-excepcion',
    note: 'La misma petición con una excepción acotada y con vigencia: enseña que esta excepción solo surte efecto porque el incidente 4 degradó la clasificación de la columna. Es una señal de alarma (la clasificación está mal), no un camino gobernado para abrir lo que la clasificación cierra.' },
];

const run = runScript(CH4_SCRIPT);
const M = (id: string): EngineModel => engineModel(run, id);
const E = { m03: M('M03'), rec: M('M03-reclasificado'), m04: M('M04'), exc: M('M03-excepcion') } as const;
const L = latticeModel(run, 'silver.clientes');
const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const driftedCols = [...new Set(L.drift.map((d) => d.column))];

export const ch04: ChapterModule = {
  script: CH4_SCRIPT,
  chapter: {
    id: 4, title: 'Clasificación de información', opens: 'end',
    objective: 'Entender la retícula de clasificación, predecir qué cambia cuando una columna se reclasifica y reconocer la deriva de clasificación.',
    guide: '¿Qué cambia en las decisiones cuando una columna cambia de nivel, y cómo se detecta la deriva?',
    intro: 'La clasificación ordena la sensibilidad de las columnas en una retícula: público, interno, confidencial y restringido. Algunas reglas se activan solo desde cierto nivel: aquí, la regla de finalidad vigila las columnas confidenciales o superiores. El incidente 4 simula una reclasificación indebida de la columna de correo, que pasa de confidencial a interno. La vista permite elegir un nivel, ver qué dejaría de vigilarse y comparar las clasificaciones de base con las vigentes (deriva). El motor sigue decidiendo cada solicitud con la clasificación que tiene en ese instante; una excepción aprobada por el Owner puede dejar pasar la lectura, pero aquí solo funciona porque la clasificación está degradada: es una señal de alarma, no una solución. Los activos y las políticas son ficticios.',
    prerequisite: 'Capítulo 3 (catálogo y metadatos) y Data Quality / Medallion para la noción de capas y de activos derivados.',
    variants: CH4_VARIANTS,
    stages: ['catalog', 'engine'],
    terms: { core: ['classification-drift', 'data-classification'], support: ['quasi-identifier', 'metadata-catalog', 'default-deny'] },
    conclusion: ({ facts: m, variant }) => {
      const drift = L.drift.length === 0 ? 'sin deriva de clasificación' : `${plural(L.drift.length, 'columna difiere', 'columnas difieren')} de la base (${list(driftedCols)})`;
      return `${m.request.id}: el motor decidió «${m.decision.label}» (razón principal: ${principal(m)}). En ${L.asset}, ${drift}. La clasificación vigente de cada columna decide qué reglas se activan: reclasificar no es un cambio cosmético y debe detectarse comparando con la base. Variante: ${variant.label}.`;
    },
    limitations: [
      'La predicción de la vista lee la política (qué niveles activa la regla de finalidad); no ejecuta el motor.',
      'La deriva se calcula comparando las clasificaciones vigentes con la base de la ejecución; el simulador no explica por qué ocurrió.',
      FICTITIOUS_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de abrir la retícula, pida que predigan qué regla dejaría de vigilar la columna si bajara de nivel.',
      'M03 frente a M03 reclasificado: mismo resultado, otra razón. Insista en que la protección anterior venía de la regla y la actual solo de la denegación por defecto.',
      'La excepción: acotada a columnas, finalidad y vigencia, con obligaciones. Pregunte por qué funciona: porque la clasificación quedó degradada; si la columna siguiera confidencial, D-FINALIDAD la seguiría vigilando y la excepción (que no cancela esa regla) no abriría nada.',
      'Cierre: detectar la deriva exige una base contra la que comparar.',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Abra el capítulo con la pestaña «Retícula de clasificación» (es la inicial).', 'Tenga a mano la vista «Motor de políticas» para ver las razones.', 'Recuerde que el incidente 4 es simulado y que las políticas son ficticias.'],
    steps: [
      'Pregunta inicial: «si una columna baja de nivel, ¿se vuelve menos sensible?». Recoja respuestas.',
      'En la retícula, elija con las flechas un nivel para la columna de correo y lea la predicción.',
      'Abra M03 y luego su versión reclasificada: compare resultados y razones.',
      'Lea el bloque de deriva: ¿qué columnas difieren de la base y en qué activos?',
      'Abra la variante con la excepción y discuta por qué es una señal de alarma: solo funciona porque el incidente 4 degradó la clasificación, y lo correcto es corregir la clasificación, no tapar el síntoma.',
    ],
    discuss: ['¿Quién debería poder cambiar una clasificación y con qué aprobación?', '¿Qué señal temprana de deriva usaría en su organización?', 'Si una excepción solo funciona porque la clasificación está mal, ¿qué debería hacer el Owner primero?'],
    pitfalls: ['Creer que bajar la clasificación no cambia las decisiones.', 'Creer que la deriva se ve sin una base de comparación.', 'Confundir una excepción con una reclasificación.'],
    assess: ['El estudiante predice qué regla se activa o desactiva con un nivel.', 'Explica por qué la deriva se detecta contra una base.'],
  },
  questions: [
    q('q4-1', 4, 'En {{v:m03}} la analista pide leer la columna de correo con una finalidad comercial. ¿Qué decide el motor y qué regla lo explica?',
      'Ubicar la regla de finalidad como la que vigila las columnas confidenciales.',
      'La columna de correo está clasificada con un nivel alto. Existe una regla que mira la finalidad cuando la columna alcanza cierto nivel.',
      'Abra {{v:m03}} y mire las razones en el motor y la retícula de clasificación.',
      `El motor decidió «${E.m03.decision.label}»; razones: ${list(E.m03.decision.reasons.map((r) => r.code))}. La regla de finalidad vigila las columnas desde «${CLASSIFICATION_LABEL[PURPOSE_GATE]}».`,
      'Algunas reglas solo se activan desde un nivel de clasificación. Con el nivel original, esta lectura queda bajo vigilancia de finalidad.',
      ['Creer que la finalidad se evalúa igual para todas las columnas.', 'Creer que la clasificación no interviene en la decisión.'],
      [...REQUEST_EVIDENCE, 'catalog:ficha'],
      [...ENGINE_REVEALS, 'catalog:observed', 'catalog:stats', 'catalog:reveals'],
      ['rule-deny', 'default-deny']),
    q('q4-2', 4, 'Tras el incidente, la clasificación de correo baja. En {{v:m03-reclasificado}}, ¿cambia el resultado y qué cambia en la razón?',
      'Predecir el efecto de una reclasificación: puede cambiar la razón sin cambiar el resultado.',
      'La misma petición se repite después de que la columna cambia de nivel. La regla que antes la vigilaba ya no la alcanza.',
      'Compare {{v:m03}} con {{v:m03-reclasificado}}: primero el resultado, luego la razón principal.',
      `${E.m03.decision.label === E.rec.decision.label ? `El resultado se mantiene («${E.m03.decision.label}»).` : `El resultado pasa de «${E.m03.decision.label}» a «${E.rec.decision.label}».`} La razón principal pasa de ${principal(E.m03)} a ${principal(E.rec)}: la regla de finalidad ya no vigila la columna y la solicitud se deniega porque ningún permiso la concede.`,
      'Reclasificar quita la vigilancia de una regla, pero no concede nada: lo que antes bloqueaba una regla ahora lo bloquea la denegación por defecto. Un cambio de clasificación puede no verse en el resultado y aun así debilitar el control.',
      ['Creer que si el resultado no cambia, la reclasificación fue inocua.', 'Creer que bajar el nivel concede el acceso.'],
      [...REQUEST_EVIDENCE, 'catalog:ficha'],
      [...ENGINE_REVEALS, 'catalog:predict', 'catalog:observed'],
      ['default-deny', 'ya no vigila']),
    q('q4-3', 4, '¿Cómo se detecta la deriva de clasificación en {{v:m04}}, cuántas columnas difieren de la base y en cuántos activos aparece cada una?',
      'Reconocer la deriva comparando la clasificación vigente con la base.',
      'El incidente cambió la clasificación de una columna que existe en varios activos. La retícula guarda la base y la vigente.',
      'Abra {{v:m04}}, pestaña «Retícula de clasificación», y lea el bloque «Deriva de clasificación».',
      `${L.drift.length === 0 ? 'No hay deriva.' : `Difiere ${plural(driftedCols.length, 'columna', 'columnas')} de la base (${list(driftedCols)}), presente en ${plural(L.drift.length, 'activo', 'activos')}: (${list(L.drift.map((d) => `${d.asset}.${d.column}: ${CLASSIFICATION_LABEL[d.was]} a ${CLASSIFICATION_LABEL[d.now]}`))}).`} La deriva se calcula comparando la clasificación vigente con la de base.`,
      'La deriva solo se ve si existe una base contra la que comparar. Si la columna aparece en varios activos, la deriva se propaga y debe revisarse en todos.',
      ['Creer que la deriva se detecta mirando solo el estado actual.', 'Creer que afecta a un único activo.'],
      [...REQUEST_EVIDENCE, 'catalog:ficha'],
      [...ENGINE_REVEALS, 'catalog:drift', 'catalog:observed'],
      ['confidencial a interno', 'presente en']),
    q('q4-4', 4, 'En {{v:m03-excepcion}} el Owner aprueba una excepción. ¿Qué decide el motor y qué límites tiene la excepción?',
      'Ver que una excepción acotada solo surte efecto aquí porque la clasificación está degradada, y leerlo como señal de alarma.',
      'El Owner aprobó una excepción con vigencia y alcance antes de repetir la petición. Una excepción no cambia la clasificación.',
      'Abra {{v:m03-excepcion}} y mire en el motor las razones y las obligaciones.',
      `El motor decidió «${E.exc.decision.label}» (razón principal: ${principal(E.exc)}) con ${plural(E.exc.obligations.length, 'obligación', 'obligaciones')}: ${E.exc.obligations.map((o) => o.text).join('; ')}.`,
      'La excepción abre lo estrictamente necesario, para una persona, una finalidad y una ventana, y con obligaciones; no modifica la clasificación. Pero esta excepción no cancela ninguna regla (no declara denegaciones que cancelar): solo funciona porque el incidente 4 degradó la columna a «interno» y D-FINALIDAD ya no la vigila. Es una señal de alarma: lo correcto es restablecer la clasificación, no depender de la excepción.',
      ['Creer que una excepción reclasifica la columna.', 'Creer que una excepción no tiene límites.', 'Creer que la excepción es el camino gobernado para abrir lo que la clasificación cierra: aquí solo funciona porque la clasificación está mal.'],
      [...REQUEST_EVIDENCE, 'catalog:ficha'],
      [...ENGINE_REVEALS, 'catalog:observed'],
      ['exception-permit', 'correo (dominio)']),
  ],
  elementKeys: {},
};


