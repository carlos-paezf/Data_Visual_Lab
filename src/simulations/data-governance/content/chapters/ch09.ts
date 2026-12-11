import { engineModel, type EngineModel } from '../../state/model';
import { comparatorModel, type ComparatorModel } from '../../state/models/comparator';
import { defineScript, runScript } from '../../state/script';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { fmtInt, list, plural } from '../format';

export const CH9_VARIANTS: readonly Variant[] = [
  { id: 'm05', label: 'M05 · Enmascarar para auditoría', scenario: 'ch9', request: 'M05',
    note: 'El auditor recibe documento y correo enmascarados: enseña qué es enmascarar y que cada titular sigue siendo distinguible, es decir, que no es anonimizar.' },
  { id: 'm24', label: 'M24 · Seudónimo en lugar del identificador', scenario: 'ch9', request: 'M24',
    note: 'El identificador del cliente llega como seudónimo: enseña qué protege la clave y qué pasa si el seudónimo se calcula sin ella.' },
  { id: 'm19a', label: 'M19 · Primera de dos consultas permitidas', scenario: 'ch9', request: 'M19-A-v1',
    note: 'Un total que cumple el umbral k: es la mitad de una resta. Enseña que k protege cada respuesta, no la diferencia entre dos.' },
  { id: 'm19v2', label: 'M19 · La segunda consulta, bloqueada por diferenciación', scenario: 'ch9', request: 'M19-B-v2',
    note: 'La política v2 niega la segunda consulta del par: enseña el control que corta la reconstrucción y su costo, que es negar una consulta válida por sí sola.' },
  { id: 'm25', label: 'M25 · Ordenar por una columna enmascarada', scenario: 'ch9', request: 'M25',
    note: 'El orden se calcula sobre el valor protegido: enseña que una columna enmascarada no filtra el orden real, pero tampoco sirve para ordenar con sentido.' },
];

/** Guion del capítulo 9: los casos de la matriz que lo forman (los eventos salen de `MATRIX`). */
export const CH9_SCRIPT = defineScript({ cases: ['M05', 'M19', 'M24', 'M25'] });

const RUN = () => runScript(CH9_SCRIPT);
const MODEL = (request: string): EngineModel => engineModel(RUN(), request);
const M = { m05: MODEL('M05'), m24: MODEL('M24'), m19a: MODEL('M19-A-v1'), m19v2: MODEL('M19-B-v2'), m25: MODEL('M25') } as const;
const CMP = (request: string): ComparatorModel => comparatorModel(RUN(), request);

const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const REVEALS = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', 'comparator:view', ...NARRATIVE_KEYS];

export const ch09: ChapterModule = {
  script: CH9_SCRIPT,
  chapter: {
    id: 9, title: 'Enmascaramiento, anonimización y seudonimización', opens: 'end',
    objective: 'Distinguir tres cosas que suelen confundirse y reconocer el límite de cada una: ni el enmascaramiento ni el seudónimo son anonimización, y el umbral k no basta.',
    guide: '¿Se puede volver al dato original, o llegar a una persona, a partir de lo que se entregó?',
    intro: 'Enmascarar oculta parte de un valor; seudonimizar lo reemplaza por otro que solo la clave permite relacionar con el original; anonimizar sería no poder identificar a nadie, ni siquiera combinando datos, y es mucho más difícil de lograr. Este capítulo no enseña una técnica salvadora: enseña su límite. Un seudónimo calculado sin clave se revierte con un diccionario. Dos totales que cumplen el umbral k se restan y aíslan a un titular. Y una columna enmascarada se puede usar para ordenar sin revelar su valor. Use la vista del comparador para comparar el original con lo entregado. Las políticas del simulador son ficticias.',
    prerequisite: 'Capítulo 8: la minimización y la proyección que ejecuta el punto de aplicación.',
    variants: CH9_VARIANTS,
    stages: ['comparator', 'engine'],
    terms: { core: ['anonymization', 'pseudonymization'], support: ['data-masking', 'k-anonymity', 'differencing-attack', 'small-group-suppression'] },
    conclusion: ({ facts: m, variant }) => {
      const c = CMP(m.request.id);
      const head = `${m.request.id}: la decisión fue «${m.decision.label}» (razón principal: ${principal(m)}).`;
      if (variant.id === 'm05') {
        const mk = c.masks[0];
        return `${head} ${mk ? `En «${mk.column}» se transformaron ${plural(mk.transformed, 'celda', 'celdas')}, pero quedan ${plural(mk.distinctProtected, 'valor protegido distinto', 'valores protegidos distintos')} para ${plural(mk.distinctOriginal, 'original', 'originales')}.` : ''} Enmascarar oculta parte del valor; no vuelve anónimo al titular, porque ${list(c.identifiersInClear.map((x) => x.column)) || 'otras columnas'} siguen en claro.`;
      }
      if (variant.id === 'm24') {
        const p = c.pseudonyms[0];
        return `${head} ${p ? `El seudónimo de «${p.column}» es ${p.mode === 'con-clave' ? 'con clave' : 'sin clave'}: un diccionario de ${plural(p.candidates, 'candidato', 'candidatos')}, sin conocer la clave, revierte ${fmtInt(p.reversed)} de ${fmtInt(p.distinctProtected)}; sin clave se revertirían ${fmtInt(p.reversedIfUnkeyed)}.` : ''} Seudonimizar no es anonimizar: la clave protege, pero quien la tenga puede volver al titular.`;
      }
      if (variant.id === 'm19a' || variant.id === 'm19v2') {
        const r = c.reconstruction;
        return `${head} ${r ? (r.blocked ? `La resta entre ${r.a.id} y ${r.b.id} no existe porque la segunda consulta no se entregó.` : `${fmtInt(r.a.total ?? 0)} − ${fmtInt(r.b.total ?? 0)} = ${fmtInt(r.difference ?? 0)}: ${r.isolated.length === 1 ? `el importe de ${r.isolated[0]}` : 'un grupo mínimo'}.`) : ''} El umbral k protege cada respuesta por separado y no basta contra la diferencia entre dos.`;
      }
      const s = c.sort?.columns[0];
      return `${head} ${s ? `El orden por «${s.column}» se calcula sobre el valor protegido (${plural(s.distinctProtected, 'valor distinto', 'valores distintos')}).` : ''} Usar un valor protegido para ordenar no lo revela, pero tampoco ordena con sentido.`;
    },
    limitations: [
      'El simulador no demuestra anonimización ni mide riesgo de reidentificación: muestra tres límites concretos sobre datos sintéticos.',
      'El umbral k es un solo control, con un valor fijo y ficticio; no equivale a un modelo de privacidad formal. Es una frecuencia mínima por celda de la respuesta, análoga al k, y no el k-anonimato de una publicación completa.',
      'La clave del seudónimo del simulador es pública (viaja en el paquete de la aplicación): lo que se enseña (la propiedad I15) solo vale dentro del modelo y no protege nada real.',
      'El control de diferenciación solo detecta pares de consultas; combinaciones de tres o más no se vigilan.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'M05: abra «Comparador» y pregunte si, viendo solo el resultado, el auditor podría distinguir a dos titulares.',
      'M24: el seudónimo con clave y el mismo seudónimo sin clave no tienen el mismo riesgo.',
      'M19: use el par de consultas. Pida predecir qué se obtiene al restar antes de abrir la diferencia.',
      'M25: pregunte qué se revela al ordenar por una columna que no se puede leer.',
      'Cierre: ninguna de las tres cosas es anonimizar, y el umbral k no basta.',
    ],
  },
  guide: {
    minutes: 25,
    prepare: ['Abra el capítulo en modo Exploración. «Comparador» es para quien gobierna el dato: quien solicita no la ve.', 'Recuerde que las políticas son ficticias y los datos, sintéticos.'],
    steps: [
      'Pregunta inicial: «si un campo está enmascarado, ¿el dato es anónimo?». Anote las respuestas.',
      'M05: compare original y protegido. Cuente los valores distintos antes y después.',
      'M24: el seudónimo. Pida predecir qué pasa si se calcula sin clave.',
      'M19: el par de totales. Pida restar y luego abra la diferencia; después compare con la consulta bloqueada.',
      'M25: el orden sobre el valor protegido.',
    ],
    discuss: ['¿Qué haría falta para que un resultado fuera anónimo de verdad?', '¿Qué cuesta bloquear una consulta que por sí sola es válida?'],
    pitfalls: ['Llamar anónimo a un dato enmascarado o seudonimizado.', 'Creer que cumplir el umbral k en cada respuesta basta.'],
    assess: ['El estudiante distingue enmascarar, seudonimizar y anonimizar con un ejemplo del simulador.', 'Explica cómo dos respuestas válidas se restan y aíslan a un titular.'],
  },
  questions: [
    q('q9-1', 9, 'En {{v:m05}} el auditor recibe documento y correo enmascarados. ¿Se puede distinguir a un titular de otro solo con lo que recibe?',
      'Reconocer que enmascarar no es anonimizar.',
      'Dos columnas llegan con parte de su valor oculto. Otras columnas de la misma fila llegan en claro.',
      'Abra {{v:m05}} y cuente, en «Comparador», los valores distintos antes y después de la máscara.',
      `Sí: ${list(CMP('M05').masks.map((m) => `«${m.column}» pasa de ${plural(m.distinctOriginal, 'valor original', 'valores originales')} a ${plural(m.distinctProtected, 'valor protegido distinto', 'valores protegidos distintos')}`))}; además ${list(CMP('M05').identifiersInClear.map((x) => x.column))} siguen en claro. La máscara oculta parte del valor, pero cada titular sigue siendo distinguible.`,
      'Enmascarar reduce lo que se ve de un campo, no el vínculo entre filas y personas. Anonimizar exigiría que nadie pudiera ser reidentificado.',
      ['Creer que un campo enmascarado hace anónimo al titular.', 'Creer que lo que queda en claro no importa.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['*****', '***@']),
    q('q9-2', 9, 'En {{v:m24}} el identificador del cliente llega como seudónimo. ¿Qué lo protege y qué pasaría si se calculara sin clave?',
      'Entender el límite de la seudonimización.',
      'El científico de datos recibe un valor que ya no es el identificador original, pero sigue siendo el mismo para el mismo cliente.',
      'Abra {{v:m24}} y, en «Comparador», lea la prueba de diccionario del seudónimo.',
      `Lo protege la clave: un diccionario de ${plural(CMP('M24').pseudonyms[0]?.candidates ?? 0, 'candidato', 'candidatos')} revierte, sin conocer la clave, ${fmtInt(CMP('M24').pseudonyms[0]?.reversed ?? 0)} de ${fmtInt(CMP('M24').pseudonyms[0]?.distinctProtected ?? 0)} seudónimos; si el seudónimo se calculara sin clave revertiría ${fmtInt(CMP('M24').pseudonyms[0]?.reversedIfUnkeyed ?? 0)}. Y aun con clave, quien la tenga vuelve al titular: seudonimizar no es anonimizar.`,
      'Un seudónimo solo es tan fuerte como la clave que lo genera. Sin clave, un diccionario de identificadores posibles lo revierte.',
      ['Creer que cualquier seudónimo es irreversible.', 'Creer que el seudónimo anonimiza.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['pseudonymize']),
    q('q9-3', 9, '{{v:m19a}} y su pareja cumplen el umbral k cada una. ¿Qué se obtiene al restar los dos totales?',
      'Ver que el umbral k protege cada respuesta, no la diferencia entre dos.',
      'El analista pide dos totales de ventas: uno de todos los clientes y otro que excluye una ciudad. Ambos son válidos por separado.',
      'Abra {{v:m19a}} y, en «Comparador», lea la reconstrucción por diferencia.',
      `Restar ${fmtInt(CMP('M19-A-v1').reconstruction?.a.total ?? 0)} y ${fmtInt(CMP('M19-A-v1').reconstruction?.b.total ?? 0)} da ${fmtInt(CMP('M19-A-v1').reconstruction?.difference ?? 0)}, ${CMP('M19-A-v1').reconstruction?.isolated.length === 1 ? `el importe del titular ${CMP('M19-A-v1').reconstruction?.isolated[0]}` : 'el importe de un grupo mínimo'}. Cada respuesta cumple k y aun así la diferencia aísla a una persona.`,
      'El umbral k cuenta titulares en cada respuesta. No ve la relación entre dos respuestas que difieren en un solo titular.',
      ['Creer que si cada consulta es válida, el conjunto también lo es.', 'Creer que suprimir grupos pequeños impide la inferencia.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['C07']),
    q('q9-4', 9, 'En {{v:m19v2}} la segunda consulta del par se deniega aunque por sí sola sería válida. ¿Qué evita esa denegación y qué cuesta?',
      'Reconocer el control de diferenciación y su costo.',
      'La política vigente reconoce que dos consultas permitidas se pueden combinar. La segunda coincide con la primera salvo un titular.',
      'Abra {{v:m19v2}} y compare su razón principal con la de la consulta equivalente en la política anterior.',
      `Se deniega (razón principal: ${principal(M.m19v2)}): sin la segunda consulta no hay resta y no se aísla a ningún titular. El costo es negar una consulta que por sí sola cumpliría la política; quien la necesita debe justificarla de otra forma.`,
      'Un control contra la diferenciación sacrifica consultas válidas para cortar la reconstrucción. No elimina el riesgo: lo traslada a lo que se decide permitir.',
      ['Creer que bloquear la segunda consulta es un error de la política.', 'Creer que se puede resolver sin costo.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['differencing-blocked']),
    q('q9-5', 9, 'En {{v:m25}} el auditor pide los clientes ordenados por una columna que recibe enmascarada. ¿Con qué valor se ordena?',
      'Ver que el uso se hace sobre el valor protegido.',
      'La columna de orden llega con todos sus valores iguales. El orden de las filas, sin embargo, se define.',
      'Abra {{v:m25}} y, en «Comparador», lea la prueba del orden.',
      `Con el valor protegido: la columna de orden tiene ${plural(CMP('M25').sort?.columns[0]?.distinctProtected ?? 0, 'valor distinto', 'valores distintos')} frente a ${fmtInt(CMP('M25').sort?.columns[0]?.distinctOriginal ?? 0)} originales, así que el orden real no se revela y, con empates, manda el orden de origen. Es un uso del valor protegido, no del original.`,
      'El punto de aplicación calcula con lo que entrega: enmascarar una columna también cambia lo que se puede hacer con ella.',
      ['Creer que ordenar por una columna enmascarada revela su orden original.', 'Creer que el orden se calcula antes de enmascarar.'],
      ['request:card', 'request:policies'],
      REVEALS,
      ['***@correo.test']),
  ],
  elementKeys: {
    'comparator:view': 'Evidencia · vista del comparador: valores originales frente a protegidos y pruebas de límite',
  },
};
