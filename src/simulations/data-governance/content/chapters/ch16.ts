import { engineModel, type EngineModel } from '../../state/model';
import { defineScript, runScript } from '../../state/script';
import { oracleForScript } from '../../state/lab';
import { caseTruth, kindLabel, reasonLabel } from '../../state/models/lab';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { fmtInt, list, plural } from '../format';

/**
 * Capítulo 16 · Laboratorio. Doce casos neutros (A a L): cada uno es una solicitud de la matriz. El estudiante predice y el simulador contrasta
 * el motor con el oráculo independiente. Las actividades por rol y el lote sintético viven en la vista `lab`.
 */
const CASES: readonly { readonly id: string; readonly request: string; readonly label: string; readonly note: string }[] = [
  { id: 'a', request: 'M01', label: 'A · Agregado con supresión', note: 'Una lectura agregada que la política permite con una obligación.' },
  { id: 'b', request: 'M02', label: 'B · Otra finalidad', note: 'La misma consulta que el caso A con otra finalidad: sin política que la permita.' },
  { id: 'c', request: 'M03', label: 'C · Correos sin necesidad', note: 'Una columna confidencial pedida con una finalidad que no la admite.' },
  { id: 'd', request: 'M05', label: 'D · Auditor con columnas enmascaradas', note: 'Una lectura permitida cuyas obligaciones transforman columnas.' },
  { id: 'e', request: 'M08', label: 'E · Aprobación de un acceso', note: 'Una aprobación de acceso temporal que pide y se autoaprueba quien no es el Owner del activo.' },
  { id: 'f', request: 'M12', label: 'F · Publicación de una columna', note: 'Una publicación hacia una capa de consumo que una prohibición estructural cubre.' },
  { id: 'g', request: 'M16', label: 'G · Filtro por identificador', note: 'Un agregado filtrado por una columna que no se puede entregar.' },
  { id: 'h', request: 'M21', label: 'H · Atributo ausente', note: 'Una condición que no se puede evaluar porque falta un atributo.' },
  { id: 'i', request: 'M24', label: 'I · Pedir todo', note: 'Una lectura de todas las columnas: se entrega solo lo necesario.' },
  { id: 'j', request: 'M13a', label: 'J · Excepción vigente', note: 'Una lectura amparada por una excepción temporal.' },
  { id: 'k', request: 'M14', label: 'K · Supresión de un titular', note: 'Una solicitud de supresión que puede quedar parcialmente diferida.' },
  { id: 'l', request: 'M22b', label: 'L · Catálogo', note: 'Una consulta de catálogo con estadísticas que se ocultan.' },
];

export const CH16_VARIANTS: readonly Variant[] = CASES.map((c) => ({ id: c.id, label: c.label, scenario: 'ch16', request: c.request, note: c.note }));

/** Guion del capítulo 16: los casos de la matriz que forman los doce casos (los eventos salen de `MATRIX`). */
export const CH16_SCRIPT = defineScript({ cases: ['M01', 'M02', 'M03', 'M05', 'M08', 'M12', 'M16', 'M21', 'M24', 'M13', 'M14', 'M22b'] });

const MODEL = (request: string): EngineModel => engineModel(runScript(CH16_SCRIPT), request);
const M = { a: MODEL('M01'), e: MODEL('M08'), g: MODEL('M16'), h: MODEL('M21'), i: MODEL('M24') } as const;

const truth = (request: string) => caseTruth(runScript(CH16_SCRIPT), oracleForScript(CH16_SCRIPT), request);
const principal = (m: EngineModel): string => (m.decision.reasons[0]?.code ?? 'sin razón').split('(')[0];
const kinds = (m: EngineModel): string => list(m.obligations.map((o) => kindLabel(o.kind)));

const ALL_CASES = CASES.map((c) => truth(c.request));
const AGREE = ALL_CASES.filter((t) => t.agree).length;

const REVEALS = ['lab:verdict', 'lab:engine', 'lab:oracle', 'lab:batch', 'lab:activity-queue', 'lab:activity-exception', 'lab:activity-attacker', 'lab:activity-committee', 'lab:activity-auditor', 'card:decision', 'card:reasons', 'card:obligations', 'audit:record', 'engine:combine', 'engine:obligations', 'engine:delivery', ...NARRATIVE_KEYS];
const EVIDENCE = ['request:card', 'request:policies', 'lab:case'];

export const ch16: ChapterModule = {
  script: CH16_SCRIPT,
  chapter: {
    id: 16, title: 'Laboratorio experimental', opens: 'end', variantNoun: 'Caso',
    objective: 'Predecir qué decide el motor de políticas ante una solicitud, con qué razón y con qué obligaciones, y contrastar la predicción con el motor y con un oráculo independiente; después, ejercitar cinco papeles reales y probar un lote sintético.',
    guide: '¿Qué decisión, razón y obligaciones espera, y qué le dice una segunda implementación independiente?',
    intro: 'Cada caso es una solicitud de datos sin pistas: usted predice el resultado, la razón principal y las obligaciones, y el simulador ejecuta el motor y lo contrasta con un oráculo escrito de forma independiente. Si coinciden, la decisión es más creíble; si difieren, el simulador muestra la diferencia en lugar de ocultarla. Las actividades le ponen en el papel de quien aprueba accesos, redacta una excepción, ataca por diferencia, decide un cambio o concilia una auditoría, y el lote sintético prueba el motor con cargas generadas con una semilla. Las políticas son ficticias y los datos, sintéticos.',
    prerequisite: 'Los capítulos 1 a 15: la cadena de decisión, las obligaciones, los roles, las excepciones, el ciclo de vida, el impacto de un cambio y la conciliación de la auditoría.',
    variants: CH16_VARIANTS,
    stages: ['lab', 'engine'],
    terms: { core: ['reference-oracle'], support: ['differential-testing', 'synthetic-workload', 'policy-decision-point', 'default-deny', 'policy-obligation'] },
    conclusion: ({ facts: m }) => {
      const t = truth(m.requestId);
      const verdict = t.agree ? 'el motor y el oráculo coinciden' : `el motor y el oráculo difieren (${plural(t.discrepancies.length, 'diferencia', 'diferencias')})`;
      return `${m.request.id}: el motor decidió «${m.decision.label}» (razón principal: ${reasonLabel(principal(m))}) con ${plural(m.obligations.length, 'obligación', 'obligaciones')}; ${verdict}. En los ${fmtInt(ALL_CASES.length)} casos coinciden ${fmtInt(AGREE)}. Una coincidencia aumenta la confianza, no la demuestra: ambas implementaciones podrían compartir un error.`;
    },
    limitations: [
      'El oráculo es una segunda implementación del mismo diseño: puede compartir una interpretación equivocada de la especificación.',
      'El lote sintético mide el motor en este navegador: los tiempos dependen del equipo y no son una promesa de rendimiento.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Pida la predicción por escrito antes de pulsar «Ejecutar y contrastar».',
      'Si el motor y el oráculo difieren en un caso, es un hallazgo: detenga la clase y discútalo.',
      'Las cinco actividades pueden repartirse por parejas, una por papel.',
      'El lote sintético sirve para hablar de escala: observe cómo crece el costo con titulares y solicitudes.',
    ],
  },
  guide: {
    minutes: 40,
    prepare: ['Abra el capítulo en modo Exploración y elija el caso A.', 'Tenga a mano el capítulo 9 (diferenciación) y el 13 y el 14 (auditoría e impacto de un cambio de política).'],
    steps: [
      'Caso A: cada estudiante predice resultado, razón y obligaciones y luego contrasta.',
      'Casos B a L: repita con los que el grupo discuta más; use el modo Evaluación para ocultar el resultado.',
      'Actividades: asigne un papel a cada pareja (cola, excepción, atacante, comité, auditor).',
      'Lote: ejecute uno pequeño y compare el costo estimado con el medido.',
    ],
    discuss: ['¿Qué aporta una segunda implementación independiente que no aporta repetir el motor?', '¿Qué haría si el motor y el oráculo difirieran en un caso real?'],
    pitfalls: ['Creer que una coincidencia demuestra que la decisión es correcta.', 'Creer que la excepción puede anular cualquier prohibición.'],
    assess: ['El estudiante predice resultado, razón y obligaciones y explica cada diferencia con la solución.', 'Redacta una excepción acotada y reconoce por qué una prohibición estructural no se anula.'],
  },
  questions: [
    q('q16-1', 16, 'En {{v:a}}, ¿cuál es el resultado, la razón principal y qué obligaciones exige la política?',
      'Predecir resultado, razón y obligaciones de una solicitud y contrastarlos.',
      'Un analista pide un agregado con una finalidad declarada. Hay que decidir sin ver la solución.',
      'Abra {{v:a}}, registre su predicción y pulse «Ejecutar y contrastar».',
      `Resultado «${M.a.decision.label}», razón principal: ${reasonLabel(principal(M.a))}. Obligaciones: ${kinds(M.a)}. ${truth('M01').agree ? 'El oráculo coincide con el motor.' : 'El oráculo difiere del motor: es un hallazgo.'} Acertar exige las tres cosas a la vez.`,
      'Decidir exige tres cosas a la vez: el resultado, la razón y lo que se debe cumplir antes de entregar.',
      ['Creer que permitir significa entregar todo lo pedido.', 'Dar solo el resultado sin la razón ni las obligaciones.'],
      EVIDENCE, REVEALS,
      ['Acertar exige', 'oráculo coincide']),
    q('q16-2', 16, 'En {{v:e}}, ¿se aprueba el acceso temporal y por qué?',
      'Aplicar la separación de funciones y la aprobación por el Owner.',
      'Una persona de ingeniería aprueba un acceso temporal que ella misma pide.',
      'Abra {{v:e}} y compare quién pide y quién aprueba.',
      `Resultado «${M.e.decision.label}» (razón principal: ${reasonLabel(principal(M.e))}). Quien aprueba es quien solicita y no es el Owner del activo.`,
      'La separación de funciones impide que quien pide se autorice a sí mismo; solo el Owner aprueba.',
      ['Creer que cualquier rol técnico puede aprobar sus propios accesos.'],
      EVIDENCE, REVEALS,
      ['no es el Owner del activo', 'solo el Owner']),
    q('q16-3', 16, 'En {{v:g}}, el agregado se filtra por una columna que no se puede entregar. ¿Qué decide el motor?',
      'Reconocer el uso indirecto de una columna fuera de alcance.',
      'El resultado entregado no contendría la columna, pero el filtro sí depende de ella.',
      'Abra {{v:g}} y compare las columnas entregadas con las que el filtro usa.',
      `Resultado «${M.g.decision.label}» (razón principal: ${reasonLabel(principal(M.g))}). Filtrar por una columna que no se entrega permite averiguar su valor por el resultado.`,
      'No basta con no entregar una columna: usarla para filtrar revela su contenido de forma indirecta.',
      ['Creer que lo que no se entrega no se puede inferir.'],
      EVIDENCE, REVEALS,
      ['averiguar su valor', 'revela su contenido']),
    q('q16-4', 16, 'En {{v:i}} se piden todas las columnas de clientes con una finalidad de modelado. ¿Qué se entrega?',
      'Distinguir lo pedido de lo entregado cuando la política recorta columnas.',
      'El científico de datos pide todo el recurso con una finalidad analítica.',
      'Abra {{v:i}} y compare las columnas pedidas con las entregadas.',
      `Resultado «${M.i.decision.label}»: ${M.i.delivery.columns.length === 0 ? 'ninguna columna' : plural(M.i.delivery.columns.length, 'columna entregada', 'columnas entregadas')} y obligaciones: ${kinds(M.i)}.`,
      'La política permite lo necesario para la finalidad y recorta el resto: pedir todo no es recibir todo.',
      ['Creer que una solicitud permitida entrega todas las columnas pedidas.'],
      EVIDENCE, REVEALS,
      ['recorta el resto', 'columnas entregadas']),
    q('q16-5', 16, 'En los doce casos, ¿en cuántos coinciden el motor y el oráculo, y qué significa que difieran?',
      'Interpretar el contraste entre dos implementaciones independientes.',
      'El simulador ejecuta el motor y un oráculo escrito de forma independiente sobre cada caso.',
      'Recorra los casos con «Ejecutar y contrastar» y cuente las coincidencias.',
      `Coinciden ${fmtInt(AGREE)} de ${fmtInt(ALL_CASES.length)}. ${AGREE === ALL_CASES.length ? 'Ninguna diferencia: más confianza, no demostración.' : 'Las diferencias se muestran como hallazgos: una de las dos implementaciones tiene un defecto.'}`,
      'La coincidencia de dos implementaciones independientes sube la confianza; la diferencia señala un defecto en una de ellas.',
      ['Creer que dos implementaciones que coinciden demuestran que son correctas.'],
      EVIDENCE, REVEALS,
      ['no la demuestra']),
  ],
  elementKeys: {
    'lab:case': 'Evidencia · el caso: solicitud, sujeto, finalidad y contexto',
    'lab:params': 'Evidencia · parámetros del lote sintético y su costo estimado',
    'lab:verdict': 'Conclusión · corrección de la predicción del estudiante',
    'lab:engine': 'Conclusión · decisión del motor para el caso',
    'lab:oracle': 'Conclusión · decisión del oráculo y diferencias con el motor',
    'lab:activity-queue': 'Conclusión · resultado de la cola de autorizaciones',
    'lab:activity-exception': 'Conclusión · resultado de la excepción redactada',
    'lab:activity-attacker': 'Conclusión · resultado del ataque por diferencia',
    'lab:activity-committee': 'Conclusión · impacto del cambio de política',
    'lab:activity-auditor': 'Conclusión · hallazgos de la conciliación',
    'lab:batch': 'Conclusión · resultado del lote sintético y su contraste con el oráculo',
    'card:decision': 'Conclusión · decisión en la tarjeta de solicitud',
    'card:reasons': 'Conclusión · razones de la decisión en la tarjeta de solicitud',
    'card:obligations': 'Conclusión · obligaciones en la tarjeta de solicitud',
  },
};
