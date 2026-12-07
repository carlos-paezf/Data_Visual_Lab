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

  /* ── 2 a 9 y 11: Incremento C ─────────────────────────────────────── */
  {
    id: 'q-dq-perfil-atipico', chapter: 2,
    objective: 'Distinguir un valor potencialmente atípico de un incumplimiento de regla.',
    context: 'El perfil del importe de ventas da Q1 = 62.500, mediana = 90.000, Q3 = 117.500 y cercas de Tukey en [−20.000; 200.000]. R03 declara −45.000 y R06 declara 150.000.',
    prompt: '¿Cuál de los dos importes marca el perfil como potencialmente atípico? ¿Coincide eso con lo que dicen las reglas VAL-01 y ACC-01 sobre cada uno?',
    answer: 'Solo −45.000 (R03) queda fuera de las cercas. También incumple VAL-01 (importe negativo). 150.000 (R06) está dentro de las cercas: el perfil no lo marca, pero incumple ACC-01 porque la factura dice 105.000.',
    why: 'El perfil describe la distribución y señala lo que está lejos del resto; una regla compara contra una condición declarada o contra una referencia. Un hallazgo estadístico puede coincidir con un incumplimiento (R03) o no (R06): no son lo mismo.',
    misconceptions: [
      'Suponer que lo más grande es lo atípico: 150.000 no sale de las cercas.',
      'Tratar todo valor fuera de las cercas como un error sin consultar la fuente.',
      'Creer que si el perfil no marca un valor, las reglas tampoco lo marcarán.',
    ],
    demo: 'Capítulo 2, variante «Ventas», columna amount. Después abra el capítulo 1 en el paso 7 y compare R03 y R06 en la matriz.',
  },
  {
    id: 'q-dq-perfil-nulos', chapter: 2,
    objective: 'Distinguir un nulo hallado por el perfil de una incidencia de completitud.',
    context: 'El perfil de ventas muestra un nulo en email y otro en phone.',
    prompt: 'Ambas columnas tienen un valor ausente. ¿Se registra una incidencia por cada una? ¿Qué hace falta para decidirlo?',
    answer: 'No necesariamente. El perfil solo cuenta los ausentes. Una incidencia exige una regla que declare la columna obligatoria: CMP-01 exige el correo (R03 incumple); ninguna regla exige el teléfono, así que R09 no genera incidencia.',
    why: 'Un nulo es un hecho; que sea un problema depende de si el dato es obligatorio para el propósito. La regla declara esa obligación y el perfil por sí solo no puede hacerlo.',
    misconceptions: [
      'Contar todo nulo como incumplimiento.',
      'Pensar que un nulo opcional baja la completitud.',
    ],
    demo: 'Capítulo 2, columnas email y phone. Luego capítulo 3 hasta el paso 1.',
  },
  {
    id: 'q-dq-completitud-opcional', chapter: 3,
    objective: 'Diferenciar un nulo obligatorio de uno opcional.',
    context: 'R03 no trae correo y R09 no trae teléfono. Se ejecuta la regla CMP-01 sobre el correo.',
    prompt: '¿Qué resultado recibe cada registro frente a las reglas de completitud del escenario y por qué?',
    answer: 'R03 recibe FAIL en CMP-01 porque el correo es obligatorio. R09 no recibe ninguna incidencia: el teléfono es opcional y ninguna regla lo exige. Una cadena vacía se trataría como ausente igual que un nulo.',
    why: 'La obligación la declara la regla. Una ausencia en un campo opcional es información, no un incumplimiento; en un campo obligatorio, cuenta como incumplimiento tanto el nulo como la cadena vacía.',
    misconceptions: [
      'Marcar R09 como incidencia por el teléfono vacío.',
      'Suponer que una cadena vacía es un valor presente.',
    ],
    demo: 'Capítulo 3. Observe la columna CMP-01 y abra R09 en el inspector.',
  },
  {
    id: 'q-dq-valido-inexacto', chapter: 4,
    objective: 'Distinguir un valor válido pero inexacto de uno inválido.',
    context: 'R06 declara un importe de 150.000 y la factura dice 105.000. R03 declara −45.000.',
    prompt: '¿Qué resultado recibe cada uno en VAL-01? ¿Qué regla detecta el problema de R06?',
    answer: 'R03 incumple VAL-01 (un importe no puede ser negativo). R06 cumple VAL-01 porque 150.000 es un importe posible, pero incumple ACC-01 al compararlo con la factura.',
    why: 'La validez comprueba que el valor esté dentro de lo permitido; la exactitud exige compararlo con la realidad o con una referencia. Un valor puede ser válido e inexacto.',
    misconceptions: [
      'Creer que un dato válido es un dato correcto.',
      'Esperar que VAL-01 detecte la diferencia con la factura.',
    ],
    demo: 'Capítulo 4. Compare las filas R03 y R06 en las columnas VAL-01 y, en el capítulo 1, ACC-01.',
  },
  {
    id: 'q-dq-cobertura-exactitud', chapter: 5,
    objective: 'Leer un resultado de exactitud junto con su cobertura.',
    context: 'ACC-01 compara el importe con la factura. La tabla de facturación solo tiene cinco de los diez pedidos.',
    prompt: 'Si otra fuente tuviera 8 de 10 importes exactos con las diez facturas, ¿se podría decir que es más exacta que ACC-01 con 4 de 5?',
    answer: 'No directamente. ACC-01 tiene 80 % de exactitud sobre una cobertura del 50 %; la otra fuente tiene 80 % sobre el 100 %. La cifra es igual pero la evidencia es muy distinta: en ACC-01 faltan cinco ventas por comprobar.',
    why: 'Resultado y cobertura son dos cifras. Con cobertura baja el resultado describe solo la parte comprobable y no se debe extrapolar al resto.',
    misconceptions: [
      'Comparar solo los porcentajes.',
      'Contar las cinco ventas sin factura como correctas o como incorrectas.',
    ],
    demo: 'Capítulo 5. En «Indicadores» compare el resultado y la cobertura de ACC-01.',
  },
  {
    id: 'q-dq-unicidad-precedencia', chapter: 6,
    objective: 'Distinguir duplicados excedentes de registros en grupos duplicados.',
    context: 'R02 (llegada 2) y R04 (llegada 4) comparten cliente, fecha, importe y canal, con pedidos distintos.',
    prompt: '¿Cuántos grupos duplicados, cuántos registros en grupos y cuántos duplicados excedentes hay, y qué registro es la incidencia?',
    answer: 'Hay 1 grupo, 2 registros en grupos duplicados y 1 duplicado excedente. La incidencia es R04, el que llegó después; R02 es el superviviente.',
    why: 'UNQ-01 conserva al primero en llegar y marca a los demás como excedentes. Son tres unidades distintas que no se deben mezclar.',
    misconceptions: [
      'Marcar a los dos registros como incidencia.',
      'Elegir el superviviente por el número de pedido.',
    ],
    demo: 'Capítulo 6. Abra R04 en el inspector tras el paso 3 y revise la vista «Indicadores».',
  },
  {
    id: 'q-dq-consistencia-referencia', chapter: 7,
    objective: 'Explicar qué ocurre cuando no hay referencia y por qué la fuente maestra también puede fallar.',
    context: 'CON-01 compara la ciudad de la venta con la del CRM. R05 pertenece al cliente C99 y R08 dice Cali.',
    prompt: '¿Qué resultado recibe R05 y entra en el denominador? Si R08 discrepa del CRM, ¿se puede afirmar que la venta es la equivocada?',
    answer: 'R05 es UNKNOWN: el cliente C99 no existe en el CRM, no hay con qué comparar, y no entra en el denominador (8 de 9). En R08 la regla solo prueba que las dos fuentes discrepan: el CRM podría estar desactualizado y no se sabe cuál es la correcta.',
    why: 'La consistencia compara fuentes; no decide cuál tiene razón. Sin referencia no hay resultado, ni cumple ni falla.',
    misconceptions: [
      'Contar R05 como fallo o como cumplimiento.',
      'Dar por cierto el CRM solo por ser la fuente maestra.',
    ],
    demo: 'Capítulo 7. Inspeccione R05 y R08 en la columna CON-01.',
  },
  {
    id: 'q-dq-oportunidad-umbral', chapter: 8,
    objective: 'Predecir el efecto de cambiar el umbral o el instante de evaluación.',
    context: 'TIM-01 exige datos actualizados hace siete días o menos al 30 de noviembre. R07 se actualizó hace 18 días.',
    prompt: '¿Qué pasa con TIM-01 si el umbral sube a 30 días? ¿Y si se mantiene el umbral de 7 días pero la evaluación se hace una semana después, el 7 de diciembre?',
    answer: 'Con 30 días, R07 cumple y TIM-01 queda en 10 de 10. Con 7 días y evaluación el 7 de diciembre, ninguno de los diez registros cumple (0 de 10): todos pasan a tener más de siete días.',
    why: 'La oportunidad depende del umbral y del instante de evaluación, no solo del dato. El mismo dato cambia de resultado sin que nadie lo toque.',
    misconceptions: [
      'Creer que la oportunidad es una propiedad fija del dato.',
      'Subir el umbral hasta que no haya incidencias sin justificarlo.',
    ],
    demo: 'Capítulo 8: use las variantes «Umbral de 30 días» y «Evaluar el 7 de diciembre».',
  },
  {
    id: 'q-dq-integridad-restriccion', chapter: 9,
    objective: 'Distinguir una restricción que impide la escritura de un control que la detecta después.',
    context: 'Se intenta insertar una venta con un identificador que ya existe (R10).',
    prompt: 'Compare «Con restricciones» y «Solo detección posterior»: ¿qué pasa con la tabla en cada caso y quién avisa del problema?',
    answer: 'Con restricciones, la clave primaria rechaza la inserción y la tabla sigue con 4 filas. Con solo detección, la inserción se acepta (5 filas) y un control posterior descubre el identificador repetido.',
    why: 'Una restricción impide el dato inválido en origen; la detección lo descubre cuando ya está escrito, y alguien debe corregirlo. Detectar no equivale a prevenir.',
    misconceptions: [
      'Creer que un informe de calidad evita que entre el dato inválido.',
      'Suponer que la restricción garantiza que los datos sean exactos.',
    ],
    demo: 'Capítulo 9, paso 1 en las dos primeras variantes.',
  },
  {
    id: 'q-dq-integridad-borrado', chapter: 9,
    objective: 'Comparar las políticas de borrado de una clave referenciada.',
    context: 'Se elimina el cliente C02, que tiene la venta R02.',
    prompt: 'Con restricciones, ¿qué ocurre con la venta R02 si el borrado se rechaza, si se hace en cascada o si el cliente queda nulo?',
    answer: 'Rechazar: no se elimina el cliente y R02 sigue intacta. En cascada: se elimina también R02, se pierde una venta real. Cliente nulo: R02 se conserva sin cliente.',
    why: 'Cada política protege algo distinto: rechazar conserva todo, cascada evita huérfanos pero destruye datos, y dejar nulo conserva la venta pero pierde la relación.',
    misconceptions: [
      'Creer que la cascada es siempre la mejor opción.',
      'Ignorar que dejar nulo crea un registro sin cliente.',
    ],
    demo: 'Capítulo 9, paso 6 en las variantes de borrado.',
  },
  {
    id: 'q-dq-indice-alto-bloqueante', chapter: 11,
    objective: 'Explicar por qué un índice alto no basta para declarar apto un dataset.',
    context: 'Con las siete reglas evaluadas, el índice del escenario base es alto y exactitud solo tiene un 50 % de cobertura.',
    prompt: '¿Qué valor tiene el índice y por qué es parcial? ¿Es apto para el reporte financiero? ¿Y para la segmentación de clientes?',
    answer: 'El índice es 89,81 % y es parcial: la exactitud tiene 50 % de cobertura, menos del 60 % mínimo, y se excluye. Aun así el dataset no es apto para el reporte financiero, porque VAL-01, UNQ-01 y ACC-01 son bloqueantes y tienen incumplimientos. Para segmentación de clientes sí es apto.',
    why: 'El índice resume; las reglas bloqueantes vetan. Y cada propósito exige cosas distintas: el mismo dato puede ser apto para uno y no para otro.',
    misconceptions: [
      'Declarar apto el dataset solo por el valor del índice.',
      'Contar la exactitud con cobertura insuficiente como si tuviera evidencia.',
    ],
    demo: 'Capítulo 11, paso final. Revise «Dimensiones del índice» y «Adecuación por propósito».',
  },
  {
    id: 'q-dq-indice-politica', chapter: 11,
    objective: 'Predecir el efecto de la política para las dimensiones sin evidencia suficiente.',
    context: 'En la variante inicial, la exactitud se excluye del índice y los pesos se reparten.',
    prompt: '¿Qué ocurre con el índice si la dimensión sin evidencia cuenta como 0? ¿Y si la política es no calcular?',
    answer: 'Contando 0 el índice baja a 76,98 %, porque se penaliza la falta de evidencia. Con la política de no calcular, el índice no es calculable.',
    why: 'La política es una decisión de gobierno: renormalizar da un índice más optimista pero parcial, contar 0 es prudente y bloquear no promete nada sin evidencia.',
    misconceptions: [
      'Creer que la política no afecta al resultado.',
      'Pensar que «no calculable» equivale a 0 %.',
    ],
    demo: 'Capítulo 11: compare las variantes «Sin evidencia cuenta 0» y «Sin evidencia bloquea».',
  },
];
