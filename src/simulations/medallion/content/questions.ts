import type { QuestionContent } from '../../../shared/evaluation/contracts';

/** Pregunta formativa del módulo: el contenido común más su encuadre pedagógico (todos los campos son obligatorios). */
export interface MedQuestion extends QuestionContent {
  /** Capítulo (1–16) en el que se propone. */
  chapter: number;
  /** Objetivo de aprendizaje que evalúa, con verbo observable. */
  objective: string;
  /** Situación que da pie a la pregunta (no adelanta la respuesta). */
  context: string;
  /** Qué hacer en el simulador para comprobar la respuesta. */
  demo: string;
  /**
   * Política evidencia frente a respuesta (candado de evaluación). `evidence`: claves de elementos que la pregunta necesita
   * visibles. `reveals`: claves de elementos que contienen su conclusión y se ocultan con el candado. Si otra pregunta del
   * capítulo declara una clave como `evidence`, la evidencia gana (véase `concealedKeys`).
   */
  evidence: readonly string[];
  reveals: readonly string[];
}

/** Elementos de la interfaz que una pregunta puede declarar: evidencia (datos del motor) o conclusión (texto o marca que ya los interpreta). */
export const ELEMENT_KEYS: Readonly<Record<string, string>> = {
  'diagram:fichas': 'Evidencia · posición de cada registro (ficha) en las capas del diagrama',
  'diagram:reasons': 'Conclusión · motivo del bloqueo escrito en fichas, cuarentena y conectores',
  'diagram:gates': 'Conclusión · decisión de cada Quality Gate sobre los conectores y sus rótulos',
  'narrative:input': 'Evidencia · entrada de la operación activa',
  'narrative:values': 'Evidencia · valores afectados (original → transformado)',
  'narrative:result': 'Conclusión · resultado de la operación activa',
  'narrative:rule': 'Conclusión · regla o contrato (id y versión) y su criterio',
  'narrative:evidence': 'Conclusión · evidencia textual de la operación activa',
  'narrative:advance': 'Conclusión · condición de avance',
  'record:original': 'Evidencia · valor original (texto de origen) y procedencia del registro',
  'record:transformed': 'Evidencia · valor transformado del registro',
  'record:rules': 'Conclusión · reglas aplicadas, su resultado y el estado del registro',
  'record:lineage': 'Evidencia · linaje Bronze → Silver → Gold del registro',
  'metrics:counts': 'Evidencia · contadores de registros (recibidos, aceptados, rechazados, duplicados)',
  'metrics:gold': 'Evidencia · filas, transacciones, total y promedio de Gold',
  'metrics:gates': 'Conclusión · decisiones de los gates y resultado de la ejecución',
  'history:results': 'Conclusión · resultado y evidencia de cada entrada del historial',
  'code:active': 'Conclusión · línea de código activa y su anotación',
};

const ALL_CONCLUSIONS = ['diagram:reasons', 'diagram:gates', 'narrative:result', 'narrative:rule', 'narrative:evidence', 'narrative:advance', 'record:rules', 'metrics:gates', 'history:results', 'code:active'] as const;

const q = (
  id: string, chapter: number, prompt: string, objective: string, context: string, demo: string, answer: string, why: string, misconceptions: readonly string[],
  evidence: readonly string[], reveals: readonly string[],
): MedQuestion => ({ id, chapter, prompt, objective, context, demo, answer, why, misconceptions, evidence, reveals });

export const QUESTIONS: readonly MedQuestion[] = [
  // ── Capítulo 1 · Fundamentos ────────────────────────────────────────────────────────────────────────────────
  q('q1-1', 1, '¿Cuántos de los ocho registros llegan a Gold y dónde queda cada uno de los demás?',
    'Predecir el destino de cada registro de la ejecución y verificarlo en el diagrama.',
    'La empresa recibe ocho ventas de dos fuentes. Antes de reproducir, estime cuántas llegarán al consumo.',
    'Reproduzca la ejecución completa y observe en qué capa se detiene cada ficha.',
    'Llegan cuatro (R01, R02, R04 y R08). R03 queda en la cuarentena de Silver como duplicado excedente de R02; R05, R06 y R07 se rechazan en Silver por importe negativo, fecha inexistente y cliente C99 ausente del catálogo. Bronze conserva los ocho.',
    'Cada capa tiene una responsabilidad: Bronze conserva, Silver valida y estandariza, Gold agrega para el consumo. Un registro que incumple no avanza, pero tampoco se pierde: queda en cuarentena con su motivo.',
    ['Creer que los registros rechazados se borran: permanecen en Bronze y en la cuarentena.', 'Creer que Bronze valida: solo conserva el origen.'],
    ['diagram:fichas', 'metrics:counts'], [...ALL_CONCLUSIONS]),
  q('q1-2', 1, 'Si el contrato exigiera «todo o nada» (política block-all), ¿qué se publicaría?',
    'Comparar la política por registro con la política estricta y explicar qué publica cada una.',
    'Una regla de calidad es bloqueante: su incumplimiento puede detener el conjunto completo, según la política del Quality Gate.',
    'Elija la variante «Política estricta (block-all)», reproduzca hasta el final y compare las métricas de Gold.',
    'No se publica nada. R07 incumple la regla referencial (bloqueante) y el gate bronze→silver bloquea el conjunto: ninguna fila se promueve a Silver, Gold no se calcula y sus indicadores quedan «no disponibles» (nunca en cero). La versión publicada anteriormente, si existiera, permanecería intacta.',
    'La política decide el alcance del bloqueo: reject-affected excluye solo lo afectado; block-all detiene todo. Un resultado no calculado se representa como no disponible, porque un cero se leería como «no hubo ventas».',
    ['Creer que un bloqueo equivale a Gold vacío con total cero.', 'Creer que la política estricta borra los datos: Bronze y la cuarentena los conservan.'],
    ['diagram:fichas', 'metrics:gold'], [...ALL_CONCLUSIONS]),

  // ── Capítulo 2 · Fuentes e ingestión ────────────────────────────────────────────────────────────────────────
  q('q2-1', 2, '¿Qué diferencia existe entre ingerir y validar?',
    'Distinguir la ingestión (recibir y persistir con procedencia) de la validación (comprobar reglas) con ejemplos de la ejecución.',
    'R05 llega con importe «-5.000» y R06 con fecha «31/11/2026». Observe qué hace la ingestión con ellos.',
    'Avance por los eventos EV-0001 a EV-0005 y abra el registro R05 en el inspector.',
    'Ingerir es recibir lo que llega y persistirlo tal cual con su procedencia (fuente, lote, evento); no interpreta los valores. Validar es comprobar reglas de calidad y contratos de negocio, y ocurre después, en Silver. Por eso R05 y R06 se ingieren sin objeción y se rechazan más tarde.',
    'Separar las dos responsabilidades evita perder evidencia: si la ingestión rechazara datos «sucios», no habría nada que auditar ni reprocesar cuando cambien las reglas.',
    ['Creer que la ingestión limpia los datos.', 'Creer que un dato defectuoso no debe entrar al lago.'],
    ['diagram:fichas', 'narrative:input', 'narrative:values', 'record:original'], [...ALL_CONCLUSIONS]),
  q('q2-2', 2, '¿Qué identifica a un evento de ingestión y para qué sirve ese identificador?',
    'Identificar la clave de un evento (EV-…) y relacionarla con la procedencia y con la idempotencia.',
    'La ejecución recibe seis eventos: cinco de ventas y uno con el catálogo de clientes.',
    'Avance evento por evento y lea el identificador, la fuente, el lote y los registros de cada entrada.',
    'Lo identifica su eventId (EV-0001, EV-0002…). Sirve como clave de procedencia (de qué entrega viene cada fila de Bronze) y como clave de idempotencia: un evento ya persistido que se reentrega no se vuelve a escribir y solo queda anotado en el registro de recepciones.',
    'El identificador de evento es la unidad con la que el sistema distingue «una entrega nueva» de «la misma entrega otra vez».',
    ['Creer que el identificador del registro (R01) es el del evento.', 'Creer que reentregar un evento duplica los datos en Bronze.'],
    ['narrative:input', 'diagram:fichas', 'narrative:values'], [...ALL_CONCLUSIONS]),

  // ── Capítulo 3 · Bronze ─────────────────────────────────────────────────────────────────────────────────────
  q('q3-1', 3, '¿Por qué Bronze conserva los datos originales?',
    'Justificar la conservación del texto de origen comparando el valor original de un registro con su valor transformado.',
    'Seleccione R06: su fecha de origen es «31/11/2026», una fecha que no existe, y Silver la rechazará.',
    'Abra el inspector de R06 y compare el valor original con lo que Silver calcula para los registros aceptados (por ejemplo R01).',
    'Porque Bronze es la evidencia fiel del origen: permite auditar qué llegó, reprocesar con reglas nuevas o con nueva evidencia sin volver a pedir los datos, y demostrar que una cifra proviene de ellos. Solo se agrega: nada se modifica ni se borra, y la interpretación («100.000» → 100000) ocurre aguas abajo.',
    'Si Bronze transformara, una regla mal escrita destruiría información que no se podría recuperar. Conservar el origen convierte cualquier error posterior en recalculable.',
    ['Creer que Bronze debe guardar números y fechas ya tipados.', 'Creer que corregir un dato significa editar su fila de Bronze.'],
    ['record:original', 'narrative:values', 'diagram:fichas'], ['record:transformed', ...ALL_CONCLUSIONS]),
  q('q3-2', 3, '¿Por qué Bronze guarda el duplicado R03 y el importe «-5.000» si son datos defectuosos?',
    'Explicar por qué un dato defectuoso o redundante igualmente se conserva en Bronze.',
    'R03 repite la transacción T002 que ya envió ecommerce, y R05 trae un importe negativo.',
    'Observe en el diagrama que ambos registros quedan como fichas conservadas en Bronze aunque Silver los bloquee.',
    'Porque Bronze registra lo que ocurrió en el origen, no lo que debería haber ocurrido. Decidir que R03 es un duplicado excedente o que R05 incumple una regla es trabajo de Silver, con regla y versión. Si esas reglas cambian, Bronze permite volver a evaluar.',
    'Bronze separa «lo que llegó» de «lo que se acepta». Esa separación es la que hace reproducible y auditable el resto del pipeline.',
    ['Creer que un duplicado no debería haberse guardado.', 'Creer que guardar un dato defectuoso lo hace parte de Gold.'],
    ['record:original', 'diagram:fichas'], ['record:transformed', ...ALL_CONCLUSIONS]),

  // ── Capítulo 4 · Silver ─────────────────────────────────────────────────────────────────────────────────────
  q('q4-1', 4, '¿Qué garantías introduce Silver?',
    'Explicar qué garantías ofrece Silver y comprobar la conservación de la entrada: originales = aceptados + rechazados + duplicados.',
    'Silver recibe los ocho registros de Bronze y entrega una tabla validada y una cuarentena.',
    'Reproduzca el capítulo completo y compare los contadores con los ocho registros de entrada.',
    'Silver garantiza valores tipados y estandarizados (importe numérico, fecha ISO, ciudad normalizada), una fila por clave de negocio, referencias válidas al catálogo y trazabilidad de cada exclusión en cuarentena con su regla y versión. La entrada se conserva: 8 originales = 4 aceptados + 3 rechazados + 1 duplicado.',
    'La garantía no es «datos perfectos» sino «datos que cumplen un contrato explícito y versionado, y cuyo descarte queda explicado».',
    ['Creer que Silver corrige los datos rechazados.', 'Creer que los excluidos desaparecen: quedan en cuarentena.'],
    ['diagram:fichas', 'metrics:counts', 'narrative:values'], [...ALL_CONCLUSIONS]),
  q('q4-2', 4, '¿Por qué R03 es válida y aun así no llega a Gold?',
    'Identificar un duplicado excedente y la regla de precedencia que decide cuál fila se conserva.',
    'R02 (ecommerce) y R03 (stores) comparten la transacción T002, el mismo cliente y el mismo importe.',
    'Avance hasta la operación «Deduplicar por clave de negocio» y abra el registro R03.',
    'Porque es un duplicado excedente de R02: ambas filas tienen la misma clave de negocio (T002) y solo una puede contar. Gana la fuente ecommerce sobre stores y, a igualdad, el menor identificador de registro. R03 pasa a cuarentena y su importe no se suma dos veces.',
    'Deduplicar protege los totales: sin esta regla, Gold sumaría 50.000 dos veces.',
    ['Creer que R03 se rechaza por tener datos incorrectos.', 'Creer que se elige al azar cuál duplicado se conserva.'],
    ['diagram:fichas', 'narrative:values', 'narrative:input'], [...ALL_CONCLUSIONS]),
  q('q4-3', 4, '¿Qué regla rechaza a R07 y por qué no se corrige editando Bronze?',
    'Relacionar un rechazo con su regla y explicar por qué la corrección se hace con nueva evidencia y no editando Bronze.',
    'R07 pertenece al cliente C99, que no figura en el catálogo de clientes de esta ejecución.',
    'Avance hasta la validación de R07 y lea la regla, su versión y el valor observado.',
    'La regla referencial (R-REFERENCIAL-CLIENTE, versión 1, bloqueante): el cliente C99 no existe en el catálogo cat-v1. No se edita Bronze porque conserva el origen; el registro solo podría avanzar si llegara nueva evidencia (un catálogo posterior con C99) y se reprocesara desde Bronze.',
    'Corregir en el origen de verdad (nueva evidencia versionada) mantiene la auditoría: se puede explicar por qué la cifra cambió.',
    ['Creer que basta cambiar el cliente en Bronze.', 'Creer que una regla bloqueante solo afecta al registro que la incumple.'],
    ['diagram:fichas', 'narrative:values', 'narrative:input'], [...ALL_CONCLUSIONS]),

  // ── Capítulo 5 · Gold ───────────────────────────────────────────────────────────────────────────────────────
  q('q5-1', 5, '¿Puede Gold contener datos detallados?',
    'Distinguir un producto agregado de un producto de detalle y justificar cuándo Gold puede ser detallado.',
    'Gold publica dos productos: ventas_por_ciudad y ventas_detalle.',
    'Avance hasta la operación «Construir detalle» y compare el número de filas con el de ventas_por_ciudad.',
    'Sí. Gold no significa «siempre agregado» sino «preparado para un consumo concreto». ventas_detalle contiene una fila por transacción aceptada (cuatro) y se restringe a un consumidor autorizado, mientras que ventas_por_ciudad agrega a tres filas para la dirección comercial. Ambos usan solo filas aceptadas de Silver.',
    'La capa se define por su responsabilidad (consumo con contrato), no por el nivel de agregación. El detalle exige control de acceso y minimización.',
    ['Creer que Gold siempre es una tabla resumen.', 'Creer que Gold puede incluir registros en cuarentena.'],
    ['diagram:fichas', 'metrics:gold', 'narrative:values'], [...ALL_CONCLUSIONS]),
  q('q5-2', 5, '¿Cómo se rastrea un indicador hasta sus registros originales?',
    'Rastrear un indicador de Gold hasta los registros de Bronze que lo producen, pasando por Silver.',
    'El total publicado es 280.000. Alguien pregunta de dónde sale esa cifra.',
    'Seleccione cada registro aceptado y lea su linaje; compare con la fila de ciudad que lo contiene.',
    'Del indicador al total de las filas de ciudad de Gold (Bogotá 175.000 = R01 + R04, Medellín 50.000 = R02, Cali 55.000 = R08), de cada fila de ciudad a las filas de Silver que contribuyen y de cada fila de Silver a su fila de Bronze, con su fuente, lote y evento. El manifiesto de la versión lista los registros contribuyentes.',
    'El linaje es una cadena verificable de contribuciones: cada paso tiene regla y versión, por eso la cifra se puede defender y recalcular.',
    ['Creer que el indicador se calcula directamente sobre Bronze.', 'Creer que basta conocer la ciudad para saber qué registros lo componen.'],
    ['record:lineage', 'metrics:gold', 'diagram:fichas'], [...ALL_CONCLUSIONS]),
  q('q5-3', 5, '¿Por qué Gold publica 280.000 si la suma de todos los importes recibidos es 445.000?',
    'Reconciliar el total de Gold con los importes recibidos explicando cada diferencia.',
    'Bronze recibió ocho ventas con importes de 100.000, 50.000, 50.000, 75.000, -5.000, 40.000, 80.000 y 55.000.',
    'Reproduzca hasta el final y reste de 445.000 los importes de los registros que no avanzaron.',
    'Gold solo suma las filas aceptadas de Silver: 100.000 + 50.000 + 75.000 + 55.000 = 280.000. La diferencia de 165.000 corresponde a lo que no avanzó: el duplicado R03 (50.000), el importe negativo de R05 (-5.000), la fecha inexistente de R06 (40.000) y el cliente desconocido de R07 (80.000).',
    'El total de un producto de datos es la suma de lo que cumple su contrato, no de lo que llegó; cada diferencia tiene un motivo trazable.',
    ['Creer que Gold debería coincidir con la suma de Bronze.', 'Creer que el importe negativo se resta del total de Gold.'],
    ['metrics:gold', 'diagram:fichas', 'narrative:values', 'metrics:counts'], [...ALL_CONCLUSIONS]),
  q('q5-4', 5, 'Cuando el gate estricto bloquea la ejecución, ¿qué valor muestran los indicadores de Gold?',
    'Explicar por qué un resultado no calculado se representa como «no disponible» y no como cero.',
    'En la variante estricta, la ejecución termina sin calcular Gold.',
    'Elija la variante estricta, avance hasta el final y lea el panel de métricas.',
    'Muestran «no disponible» con su motivo, nunca cero. Un cero se leería como «no hubo ventas», cuando en realidad no hubo resultado: la ejecución quedó bloqueada y no publicó nada.',
    'Distinguir «cero» de «sin resultado» evita decisiones basadas en una cifra que nadie calculó.',
    ['Creer que un total en cero es una forma segura de representar la ausencia.', 'Creer que el bloqueo produce un Gold vacío publicado.'],
    ['metrics:gold', 'diagram:fichas'], [...ALL_CONCLUSIONS]),
];

export const questionsOf = (chapter: number): readonly MedQuestion[] => QUESTIONS.filter((x) => x.chapter === chapter);
export const questionById = (id: string): MedQuestion | undefined => QUESTIONS.find((x) => x.id === id);

/**
 * Claves de elementos que el candado oculta en un capítulo: las `reveals` de sus preguntas, salvo las que otra pregunta del
 * mismo capítulo necesita como `evidence` (la evidencia gana). Fuera de la evaluación bloqueada no se oculta nada.
 */
export function concealedKeys(chapterId: number, locked: boolean, questions: readonly MedQuestion[] = QUESTIONS): ReadonlySet<string> {
  if (!locked) return new Set();
  const own = questions.filter((x) => x.chapter === chapterId);
  const evidence = new Set(own.flatMap((x) => x.evidence));
  return new Set(own.flatMap((x) => x.reveals).filter((k) => !evidence.has(k)));
}

