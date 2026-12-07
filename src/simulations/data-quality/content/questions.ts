import type { DqQuestion } from './types';

/**
 * Banco de preguntas formativas de Calidad e integridad de datos. Son situacionales: cada una parte de un caso del
 * escenario base y su respuesta se comprueba en el simulador. Las cifras son las que calcula el motor
 * (`domain/evaluate.ts`): 10 registros, 7 incidencias, 6 afectados (60 %), 4 sin incumplimientos; indicadores
 * 9/10, 9/10, 9/10, 9/10, 4/5 (cobertura 50 %), 9/10 y 8/9 (88,89 %).
 * Orden de las reglas: 1 CMP-01, 2 VAL-01, 3 UNQ-01, 4 INT-01, 5 ACC-01, 6 TIM-01, 7 CON-01.
 */
export const QUESTIONS: readonly DqQuestion[] = [
  /* ── 1. Fundamentos ──────────────────────────────────────────────────── */
  {
    id: 'q-dq-incidencias-afectados', chapter: 1,
    objective: 'Distinguir incidencias de registros afectados y calcular ambos a partir de la matriz.',
    context: 'Las siete reglas han recorrido las diez ventas. En la matriz, el registro R03 aparece con dos celdas en rosa (✕): una en CMP-01 y otra en VAL-01.',
    prompt: 'Cuente las celdas ✕ de toda la matriz y los registros que tienen al menos una. ¿Por qué las dos cifras no coinciden y cuántos registros quedan sin incumplimientos detectados?',
    answer: 'Hay 7 incidencias (celdas con FAIL) y 6 registros afectados (60 %). R03 acumula dos incidencias, por eso hay una incidencia más que registros afectados. Quedan 4 registros sin incumplimientos detectados: R01, R02, R09 y R10.',
    why: 'Una incidencia es un par registro–regla con resultado FAIL; un registro afectado es el que tiene al menos una. Son unidades distintas y no se pueden sumar ni sustituir. «Sin incumplimientos detectados» no significa «correcto»: solo que ninguna regla encontró un fallo.',
    misconceptions: [
      'Contar 7 registros afectados: se confunde una incidencia con un registro.',
      'Suponer que R09 está afectado por no tener teléfono: el teléfono es opcional y ninguna regla del escenario lo exige.',
      'Creer que los 4 registros limpios son «datos correctos»: solo pasaron las siete reglas que existen.',
    ],
    demo: 'Capítulo 1. Reproduzca hasta el paso 7 y abra la vista «Indicadores»: el resumen del dataset muestra las unidades por separado. Active «Resaltar registros con varias incidencias» en la matriz.',
  },
  {
    id: 'q-dq-denominador', chapter: 1,
    objective: 'Interpretar un indicador con su numerador, su denominador y su cobertura.',
    context: 'CMP-01, VAL-01, UNQ-01, INT-01 y TIM-01 dan 9 de 10. ACC-01 da 4 de 5 y CON-01 da 8 de 9.',
    prompt: '¿Por qué los denominadores de ACC-01 y de CON-01 son menores que 10? ¿Qué cobertura tiene cada una y qué significa el 80 % de ACC-01?',
    answer: 'El denominador cuenta solo los registros evaluables (cumple o falla). ACC-01 solo puede comparar los 5 pedidos que tienen factura: su cobertura es 50 % y el 80 % describe esos 5, no las 10 ventas. En CON-01, R05 (cliente C99) no tiene fila en el CRM: es UNKNOWN, el denominador es 9, el resultado 8/9 = 88,89 % y la cobertura 90 %.',
    why: 'UNKNOWN, NOT_APPLICABLE, ERROR y sin evaluar quedan fuera del denominador: no cuentan como cumplimiento ni como incumplimiento. Por eso se publica la cobertura junto al resultado; un 80 % sobre el 50 % es una afirmación mucho más débil que un 80 % sobre el 100 %.',
    misconceptions: [
      'Contar los UNKNOWN como cumplimientos: el indicador sería 9/10 y ocultaría que no se pudo comparar.',
      'Contar los UNKNOWN como fallos: se inflarían las incidencias con casos que no se pudieron decidir.',
      'Leer el 80 % de exactitud como «el 80 % de las ventas tiene el importe correcto».',
    ],
    demo: 'Capítulo 1, paso 5 (ACC-01). En la vista «Indicadores» compare la columna de cobertura y la de no evaluables por estado de ACC-01 y CON-01.',
  },
  {
    id: 'q-dq-bloqueantes', chapter: 1,
    objective: 'Justificar por qué un dataset con indicadores altos puede no declararse apto.',
    context: 'Casi todos los indicadores están en 90 % o más. VAL-01, UNQ-01 y ACC-01 están marcadas como bloqueantes en el catálogo de reglas.',
    prompt: 'Un directivo propone declarar el dataset apto para reportes financieros porque «casi todo está al 90 %». ¿Qué le responde, usando las reglas bloqueantes?',
    answer: 'No se puede declarar apto: hay incidencias en tres reglas bloqueantes (R03 en VAL-01, R04 en UNQ-01 y R06 en ACC-01). Una regla bloqueante incumplida impide la declaración sea cual sea el porcentaje de las demás: un promedio mezcla fallos graves para un reporte financiero (importes y duplicados) con otros que no lo afectan.',
    why: 'Un porcentaje alto mide proporción, no gravedad. Las reglas bloqueantes expresan lo que el propósito no tolera: un importe negativo, una venta duplicada o un importe distinto del facturado alteran un reporte financiero aunque sean pocos registros.',
    misconceptions: [
      'Promediar los indicadores y declarar apto si el promedio supera un umbral.',
      'Aceptar una excepción y dar por resuelto el FAIL: el resultado técnico se conserva; la excepción es una decisión organizacional.',
    ],
    demo: 'Capítulo 1. En la vista «Reglas» vea qué reglas son bloqueantes; en «Indicadores» compruebe las incidencias en reglas bloqueantes del resumen.',
  },

  /* ── 10. Motor de reglas ─────────────────────────────────────────────── */
  {
    id: 'q-dq-fail-error', chapter: 10,
    objective: 'Distinguir un resultado FAIL de un resultado ERROR.',
    context: 'En la variante «Referencia caída» la tabla de facturación no está disponible y ACC-01 se ha ejecutado sobre las diez ventas.',
    prompt: '¿Qué resultado obtiene ACC-01 para R06 (importe 150.000) y por qué no genera una incidencia? ¿Qué le ocurre al indicador de la regla?',
    answer: 'Obtiene ERROR en las diez celdas, R06 incluida. No es una incidencia porque la regla no pudo ejecutarse: no se sabe si el importe es correcto. El indicador queda «no calculable» (ninguna celda es evaluable) con cobertura de 0 % y desaparece la incidencia de R06 que sí existía con la referencia disponible.',
    why: 'FAIL es un hallazgo sobre el dato; ERROR es un fallo de la regla o de su referencia. Convertir un ERROR en FAIL acusaría al dato sin evidencia; convertirlo en PASS lo declararía correcto sin comprobarlo. Por eso el motor lo separa y lo expone.',
    misconceptions: [
      'Tratar ERROR como FAIL y abrir incidencias sobre datos que no se han podido evaluar.',
      'Ignorar el ERROR y mantener el indicador anterior: el 80 % del escenario base ya no existe.',
      'Pensar que el ERROR se corrige en el registro: se corrige en la regla o en su referencia.',
    ],
    demo: 'Capítulo 10, variante «Referencia caída». La reproducción abre en el paso 5: observe la columna ACC-01 de la matriz y su indicador.',
  },
  {
    id: 'q-dq-indicador-parcial', chapter: 10,
    objective: 'Predecir cómo cambia un indicador mientras el motor recorre las celdas de una regla.',
    context: 'En la variante «Por celda», CMP-01 se evalúa registro a registro. Las dos primeras celdas (R01 y R02) cumplen.',
    prompt: 'Cuando el motor inspecciona R03 en CMP-01, ¿qué valor tiene el indicador antes y después de esa celda? ¿Es ese el resultado final de la regla?',
    answer: 'Pasa de 2/2 (100 %) a 2/3 (66,67 %) al registrar el FAIL de R03. No es el resultado final: tras evaluar los siete registros restantes, que cumplen, el indicador termina en 9/10 (90 %).',
    why: 'El indicador se recalcula con las celdas evaluadas hasta ese punto: numerador PASS, denominador PASS + FAIL. Un valor parcial depende de cuántas celdas se han recorrido y puede oscilar; solo el recorrido completo da el resultado de la regla.',
    misconceptions: [
      'Citar el 66,67 % como la completitud del correo: es un valor parcial.',
      'Creer que el indicador solo puede bajar: puede subir al evaluar celdas que cumplen.',
    ],
    demo: 'Capítulo 10, variante «Por celda». Avance hasta el paso 3 y lea el impacto en métricas de la banda; continúe hasta el paso 10.',
  },
  {
    id: 'q-dq-superviviente', chapter: 10,
    objective: 'Justificar qué registro de un grupo de duplicados se marca como incidencia.',
    context: 'R02 (pedido O-1002, llegada 2) y R04 (pedido O-1011, llegada 4) comparten cliente, fecha, importe y canal. UNQ-01 conserva al primero en llegar.',
    prompt: 'En UNQ-01, ¿cuál de los dos registros resulta incidencia y cuál es el superviviente? ¿Cuántos duplicados excedentes y cuántos registros en grupos duplicados hay?',
    answer: 'R04 es la incidencia (duplicado excedente) y R02 el superviviente, porque llegó primero. Hay 1 duplicado excedente y 2 registros en grupos duplicados (un grupo).',
    why: 'La regla declara su precedencia («first-ingested»): gana el menor orden de llegada, con desempate estable por identificador. El indicador cuenta excedentes (9/10), no registros del grupo: contar ambos daría 8/10 y penalizaría al registro legítimo.',
    misconceptions: [
      'Marcar ambos registros como incidencia.',
      'Elegir al superviviente por el número de pedido en lugar de la precedencia declarada.',
      'Mezclar «grupos duplicados» (1), «registros en grupos» (2) y «duplicados excedentes» (1).',
    ],
    demo: 'Capítulo 10, variante «Por celda». Avance hasta la celda 22 (R02, UNQ-01) y la 24 (R04); revise el grupo en la evidencia y en la vista «Indicadores».',
  },
];
