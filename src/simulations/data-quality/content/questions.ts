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
    why: 'UNKNOWN, NOT_APPLICABLE, ERROR y sin evaluar quedan fuera del denominador: no cuentan como cumplimiento ni como incumplimiento. La cobertura es evaluables entre aplicables: los registros que no aplican a la regla (NOT_APPLICABLE) no cuentan ni en el numerador ni en el denominador. Por eso se publica la cobertura junto al resultado; un 80 % sobre el 50 % es una afirmación mucho más débil que un 80 % sobre el 100 %.',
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
    answer: 'R03 recibe FAIL en CMP-01 porque el correo es obligatorio. R09 no recibe ninguna incidencia: el teléfono es opcional y FMT-02 solo valida el formato cuando hay teléfono, así que para R09 el resultado es NOT_APPLICABLE. Una cadena vacía se trataría como ausente igual que un nulo.',
    why: 'La obligación la declara la regla. Una ausencia en un campo opcional es información, no un incumplimiento; en un campo obligatorio, cuenta como incumplimiento tanto el nulo como la cadena vacía.',
    misconceptions: [
      'Marcar R09 como incidencia por el teléfono vacío.',
      'Suponer que una cadena vacía es un valor presente.',
    ],
    demo: 'Capítulo 3 (abre con las ocho reglas evaluadas). Compare la fila R09 en CMP-01 y FMT-02 y abra R09 en el inspector.',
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
    id: 'q-dq-integridad-set-null', chapter: 9,
    objective: 'Reconocer que SET NULL exige una clave foránea anulable y cuesta completitud.',
    context: 'Se elimina el cliente C02 con la política «dejar el cliente nulo» y la venta R02 queda con cliente nulo.',
    prompt: '¿Qué debe cumplir la columna customer_id para que SET NULL sea posible y qué se pierde en la venta R02?',
    answer: 'La clave foránea debe admitir nulos. La integridad referencial se conserva (no hay huérfanos), pero R02 se queda sin cliente: baja la completitud de customer_id.',
    why: 'Si la columna fuese obligatoria (NOT NULL) la política no se podría aplicar. Es un compromiso: se evita el huérfano a cambio de un dato ausente que alguna regla de completitud detectará.',
    misconceptions: [
      'Creer que SET NULL funciona con una clave foránea obligatoria.',
      'Suponer que conservar la venta no tiene coste para la calidad del dato.',
    ],
    demo: 'Capítulo 9, variante «Borrado con cliente nulo», paso 6.',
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

  /* ── 12, 13 y 15: Incremento D, bloque 2 ───────────────────────────── */
  {
    id: 'q-dq-causa-cadena', chapter: 12,
    objective: 'Separar síntoma, causa inmediata, causa raíz e hipótesis.',
    context: 'El indicador de ventas de Medellín reporta 280.000 y, recalculado sobre la tabla de ventas, da 160.000. La tabla enriquecida se construyó con un JOIN contra el CRM.',
    prompt: 'Clasifique estos eslabones: el indicador inflado, el JOIN uno a muchos, el CRM sin clave única y la migración del 15 de noviembre. ¿Cuál es una causa confirmada y cuál solo una hipótesis?',
    answer: 'El indicador inflado es el síntoma. El JOIN uno a muchos es la causa inmediata (C02 tiene dos filas en el CRM). La causa raíz es que el CRM no garantiza unicidad en customer_id. La migración es solo una hipótesis: nada en los datos demuestra cuándo se creó la segunda fila.',
    why: 'Solo se afirma lo que los datos o los metadatos demuestran. Rotular una conjetura como causa lleva a corregir en el sitio equivocado.',
    misconceptions: [
      'Corregir el indicador y dar el problema por resuelto: el síntoma volvería a aparecer.',
      'Tomar la migración como causa por ser verosímil.',
      'Llamar causa raíz al JOIN, que es solo el mecanismo.',
    ],
    demo: 'Capítulo 12, variante «Cadena del CRM duplicado». Avance los siete pasos y lea la evidencia de cada eslabón.',
  },
  {
    id: 'q-dq-causa-conteo', chapter: 12,
    objective: 'Explicar por qué un control de conteo de filas puede no detectar una duplicación.',
    context: 'La tabla enriquecida tiene 9 filas para 9 ventas.',
    prompt: '¿Descarta eso un problema de duplicación? Compare el total reportado con el recalculado.',
    answer: 'No. El total reportado es 745.000 y el recalculado 685.000: sobran 60.000. El JOIN repite las ventas de C02 (+120.000) y el INNER JOIN descarta R05 (−60.000), de modo que el número de filas coincide por casualidad.',
    why: 'Dos errores de signo contrario pueden compensarse en el conteo. Un buen control compara también importes y revisa por separado los huérfanos y la cardinalidad de la clave.',
    misconceptions: [
      'Dar por bueno un conteo de filas igual.',
      'Creer que el INNER JOIN corrige la duplicación.',
    ],
    demo: 'Capítulo 12: pasos 3 y 5, y la tabla «Indicador reportado frente a las ventas».',
    // La tabla del síntoma (745.000 / 685.000, Medellín 280.000 / 160.000) es observación: no revela la causa raíz.
    evidence: ['cap12:tabla-sintoma'],
  },
  {
    id: 'q-dq-remediacion-dimensiones', chapter: 13,
    objective: 'Anticipar que resolver incidencias puede empeorar el resultado de otra dimensión.',
    context: 'Se ejecuta el plan «Con evidencia y responsables»: se corrige R06 con la factura, se deduplica R04, se pone R05 en cuarentena, se pide a la fuente R08 y R03 y se acepta la excepción de R07.',
    prompt: 'Al final del plan, ¿mejoran todas las dimensiones? ¿Cuántas ventas quedan publicadas?',
    answer: 'Completitud, validez, exactitud, unicidad e integridad llegan al 100 %, pero consistencia baja de 88,89 % a 85,71 % y oportunidad de 90 % a 85,71 %: al retirar registros que cumplían, los incumplimientos que quedan (R08 y R07) pesan más. Quedan publicadas 7 ventas, por 625.000 COP.',
    why: 'Sacar registros reduce a la vez denominador y volumen publicado. Un indicador puede empeorar aunque la calidad de lo que queda sea igual, y el costo es publicar menos.',
    misconceptions: [
      'Esperar que toda dimensión mejore con cualquier tratamiento.',
      'Ignorar cuántas ventas dejaron de publicarse.',
    ],
    demo: 'Capítulo 13, variante «Con evidencia y responsables», paso final: tabla «Resultado por dimensión».',
  },
  {
    id: 'q-dq-remediacion-imputar', chapter: 13,
    objective: 'Explicar que imputar no prueba exactitud.',
    context: 'En el plan «Imputar para completar» el correo de R03 se rellena con una constante y su importe negativo se sustituye por la mediana.',
    prompt: 'Tras la revalidación, ¿pasan CMP-01 y VAL-01? ¿Qué procedencia tiene cada valor y qué acción sí es confirmada?',
    answer: 'Sí, ambas reglas pasan. Pero el correo es un supuesto y el importe un valor estimado: no son los datos reales. Solo la corrección de R06 con la factura tiene procedencia confirmada.',
    why: 'Una regla de formato o de completitud se satisface con cualquier valor plausible. Imputar mejora el indicador sin demostrar que el dato sea cierto, por eso se registra la procedencia.',
    misconceptions: [
      'Considerar corregido el dato porque la regla pasó.',
      'No distinguir entre estimar y confirmar con una referencia.',
    ],
    demo: 'Capítulo 13, variante «Imputar para completar»: columna Procedencia de la bitácora.',
  },
  {
    id: 'q-dq-remediacion-excepcion', chapter: 13,
    objective: 'Distinguir una excepción aceptada de un incumplimiento resuelto.',
    context: 'El negocio acepta que el reporte mensual tolere datos de hasta 30 días y aprueba una excepción para R07 en TIM-01.',
    prompt: '¿Qué resultado técnico tiene R07 después y cuál es su tratamiento? ¿Quién puede aprobar una excepción?',
    answer: 'El resultado técnico sigue siendo FAIL; el tratamiento pasa a ACCEPTED_EXCEPTION. Solo la aprueban el propietario de datos o el responsable de negocio, y una regla bloqueante no admite excepción.',
    why: 'El resultado técnico y la decisión organizacional se guardan por separado: aceptar un riesgo no cambia lo que el dato es.',
    misconceptions: [
      'Creer que la excepción convierte el FAIL en PASS.',
      'Pensar que ingeniería puede aprobar excepciones.',
    ],
    demo: 'Capítulo 13, variante «Con evidencia y responsables», paso 5: columnas Técnico y Tratamiento.',
    // Se evalúa quién puede aprobar: el aprobador se oculta; quién actúa en el plan es contexto y se mantiene visible.
    reveals: ['band:aprobador'],
    evidence: ['cap13:responsables'],
  },
  {
    id: 'q-dq-gobernanza-roles', chapter: 15,
    objective: 'Separar quién responde por el dato de quién ejecuta la corrección.',
    context: 'La incidencia de R06 (importe distinto de la factura) se corrigió con la factura.',
    prompt: '¿Quién asume la responsabilidad del dato en la etapa «Asignar responsable» y quién ejecutó la corrección en «Tratar»? ¿Quién cierra la incidencia?',
    answer: 'Responde el propietario de datos; la corrección la ejecutó el responsable de datos (steward), y la cierra el propietario, con Auditoría verificando. Ejecutar y responder son papeles distintos.',
    why: 'La ejecución puede delegarse, la responsabilidad del dato no. Auditoría verifica que cada cambio sea trazable, no cierra ni modifica datos.',
    misconceptions: [
      'Suponer que quien corrige es también quien responde.',
      'Pensar que Auditoría ejecuta el tratamiento o cierra la incidencia.',
    ],
    demo: 'Capítulo 15, variante «R06»: avance hasta la etapa 10 y lea quién actúa en cada una.',
  },
  {
    id: 'q-dq-gobernanza-excepcion', chapter: 15,
    objective: 'Justificar quién aprueba una excepción y por qué.',
    context: 'La incidencia de R07 en TIM-01 termina con una excepción aceptada.',
    prompt: '¿Qué rol aprueba la excepción? ¿Por qué no puede decidirla el custodio técnico?',
    answer: 'Lo aprueba negocio. El custodio técnico opera la plataforma, pero no responde por el uso del dato: la matriz de roles solo da la capacidad de aprobar excepciones al propietario de datos y a negocio.',
    why: 'Aceptar un riesgo es una decisión sobre el uso del dato, no una tarea técnica; por eso la autoridad es de quien responde por ese uso.',
    misconceptions: [
      'Dejar que quien opera el flujo decida qué calidad es suficiente.',
      'Cerrar sin dejar constancia de la aprobación.',
    ],
    demo: 'Capítulo 15, variante «R07»: etapas 6 y 8 y matriz de roles.',
  },
  {
    id: 'q-dq-gobernanza-cierre', chapter: 15,
    objective: 'Explicar por qué una incidencia no se cierra mientras siga fallando.',
    context: 'La incidencia de R08 se envió a la fuente para que corrija la ciudad.',
    prompt: '¿Hasta qué etapa llega y por qué no puede llegar a «Cerrar y monitorear»?',
    answer: 'Llega hasta «Revalidar», donde la regla sigue dando FAIL; el tratamiento es UNDER_REVIEW y la etapa 10 queda pendiente.',
    why: 'Cerrar exige que la revalidación pase o que haya una excepción aprobada; una solicitud pendiente no cambia el dato.',
    misconceptions: [
      'Cerrar la incidencia al enviar la solicitud.',
      'Suponer que revisar es lo mismo que corregir.',
    ],
    demo: 'Capítulo 15, variante «R08».',
  },

  /* ── 14. Calidad para ML ─────────────────────────────────────────────── */
  {
    id: 'q-dq-ml-tratamiento', chapter: 14,
    objective: 'Comprobar con las cifras si un tratamiento mejora al modelo, sin darlo por supuesto.',
    context: 'Se entrena el mismo modelo con datos limpios, con datos contaminados y con los contaminados tras deduplicar, winsorizar, imputar y estandarizar (configuración por defecto).',
    prompt: '¿Qué F1 obtiene cada tubería? ¿Mejora el tratamiento al contaminado y qué problemas del dataset no corrige?',
    answer: 'Referencia 56,25 %, contaminado 49,31 % y tratado 47,55 %: con esta semilla el tratamiento no mejora el F1, lo reduce 1,8 puntos (con otras semillas suele mejorarlo: una sola ejecución no basta). Elimina 200 duplicados y limita los extremos, pero no corrige el desfase de medición de la prueba (594 filas), la subrepresentación de la región Pacífica (137 filas menos en el entrenamiento) ni las 98 etiquetas invertidas. Además las pruebas no son idénticas (660 y 600 filas), así que la comparación es orientativa.',
    why: 'Un tratamiento arregla los defectos que ataca y nada más. Con un desfase en la prueba y etiquetas erróneas, el tope de la métrica lo pone el dato que no se corrigió; medir el efecto es la única forma honesta de saber si ayudó.',
    misconceptions: [
      'Suponer que limpiar siempre mejora la métrica.',
      'Comparar métricas de pruebas distintas como si fueran del mismo conjunto.',
      'Olvidar que algunos defectos (etiquetas, desfase) no los corrige una limpieza de filas.',
    ],
    demo: 'Capítulo 14, variante «Contaminación moderada», paso 3: tabla de tuberías y «Lectura de la comparación». Compare con la variante «Sin contaminación».',
  },
  {
    id: 'q-dq-ml-duplicados', chapter: 14,
    objective: 'Explicar por qué los duplicados repartidos entre entrenamiento y prueba falsean la evaluación.',
    context: 'La tubería contaminada parte el conjunto después de que se hayan duplicado filas; la tratada deduplica antes de partir.',
    prompt: '¿Cuántas filas de prueba tienen un duplicado exacto en el entrenamiento en cada una de las dos tuberías y por qué importa?',
    answer: 'En la contaminada hay 81 filas de prueba con un duplicado exacto en el entrenamiento; en la tratada, 0 (se retiraron 200 filas antes de partir). Con duplicados repartidos, el modelo ya vio parte de la prueba y la métrica deja de medir la generalización.',
    why: 'La prueba solo sirve si el modelo no la ha visto. Deduplicar después de partir no repara esa mezcla; hay que hacerlo antes.',
    misconceptions: [
      'Deduplicar solo el entrenamiento, después de partir.',
      'Creer que más filas parecidas siempre ayudan al modelo.',
    ],
    demo: 'Capítulo 14, pasos 2 y 3: columna «Valor observado» de la banda (duplicados de prueba presentes en el entrenamiento).',
  },
  {
    id: 'q-dq-ml-fuga', chapter: 14,
    objective: 'Reconocer una evaluación inválida por fuga de datos y no presentarla como mejor resultado.',
    context: 'En la variante experimental se añade una variable derivada de la etiqueta y el F1 de esa tubería es 96,44 %, frente a 56,25 % de la referencia.',
    prompt: '¿Puede declararse esa tubería el mejor resultado? ¿Por qué?',
    answer: 'No. La variable account_closure_notice se obtiene a partir de la etiqueta y no existe en el momento de predecir: el modelo repite la respuesta. La evaluación es inválida, se muestra aparte y no se compara con las tuberías válidas.',
    why: 'Una métrica sobresaliente es sospechosa cuando una variable contiene información del futuro o de la etiqueta. La validez de la evaluación se juzga por cómo se construyó, no por su valor.',
    misconceptions: [
      'Elegir la tubería de mayor F1 sin revisar sus variables.',
      'Creer que una variable muy predictiva siempre es buena.',
    ],
    demo: 'Capítulo 14, variante «Variante experimental», paso 4: recuadro de la variante y su nota.',
    // El rótulo «Variante experimental» delata la respuesta: con el candado se sustituye por «Cuarta tubería».
    reveals: ['cap14:rotulo-variante'],
  },

  /* ── 16. Laboratorio ─────────────────────────────────────────────────── */
  {
    id: 'q-dq-lab-unidad', chapter: 16,
    objective: 'Explicar por qué la unidad de comparación cambia la precision y el recall.',
    context: 'Un dataset sintético de 214 registros con anomalías sembradas se evalúa con las siete reglas base. En la comparación por par registro–regla todo coincide con el manifiesto.',
    prompt: '¿Qué recall se obtiene por par registro–regla y cuál por registro? ¿Qué anomalías explican la diferencia?',
    answer: 'Por par, precisión y recall son 100 % (63 aciertos, ningún falso positivo ni negativo). Por registro, el recall es 92,42 % (61 de 66 registros anómalos): cinco anomalías no las cubre ninguna regla base: cuatro importes extremos pero válidos y un duplicado contradictorio sin factura.',
    why: 'Por par solo se cuentan los pares que el manifiesto espera, es decir, lo que alguna regla debía ver. Por registro cuenta toda anomalía sembrada, también las que no tienen regla. Las dos unidades miden cosas distintas y no se mezclan.',
    misconceptions: [
      'Decir que el motor es perfecto porque el recall por par es 100 %.',
      'Mezclar pares y registros en un mismo denominador.',
    ],
    demo: 'Capítulo 16, variantes «Por par registro–regla» y «Por registro», etapas 4 y 5.',
  },
  {
    id: 'q-dq-lab-enmascarada', chapter: 16,
    objective: 'Identificar una anomalía enmascarada y su efecto en el recall.',
    context: 'Con anomalías solapadas, R00001 tiene la ciudad cambiada y, además, un cliente que no existe en el CRM.',
    prompt: '¿Qué resultado da CON-01 sobre R00001? ¿Cuenta como falso negativo y cuántos pares enmascarados hay en el dataset?',
    answer: 'CON-01 da «desconocido»: sin fila del cliente en el CRM no hay con qué comparar la ciudad. El par esperado no se marca, así que es un falso negativo y a la vez una anomalía enmascarada. Hay 13 pares enmascarados; el recall por par es 93,12 % (176 aciertos y 13 falsos negativos) y la precisión 100 %.',
    why: 'Un dato roto puede impedir que otra regla evalúe. La anomalía existe y el manifiesto la conoce, pero el motor no puede afirmarla ni descartarla.',
    misconceptions: [
      'Contar los «desconocido» como aciertos o como cumplimientos.',
      'Suponer que una regla que no falla significa que el dato está bien.',
    ],
    demo: 'Capítulo 16, variante «Anomalías solapadas», etapa 5: ejemplos de enmascaradas; busque R00001 en la matriz.',
  },
  {
    id: 'q-dq-lab-esquema', chapter: 16,
    objective: 'Distinguir un error de regla por cambio de esquema de una incidencia.',
    context: 'En la variante de cambio de esquema se renombra la columna email de ventas.',
    prompt: '¿Qué resultado da CMP-01, son incidencias y cómo afecta al universo de la comparación?',
    answer: 'CMP-01 da «error» en las 214 celdas: no pudo ejecutarse. No son incidencias; esas celdas quedan fuera del universo (1.284 pares en lugar de 1.498) y los 10 pares esperados de CMP-01 no se cuentan. Por registro el recall baja a 77,27 % (51 de 66).',
    why: 'Un error dice que la regla no pudo evaluar, no que el dato esté mal. Tratarlo como cumplimiento ocultaría el problema y tratarlo como fallo inventaría incidencias.',
    misconceptions: [
      'Contar el error como falla o como cumplimiento.',
      'No revisar que el esquema de origen cambió antes de culpar a los datos.',
    ],
    demo: 'Capítulo 16, variante «Cambio de esquema», etapas 4 y 5.',
  },
  {
    id: 'q-dq-lab-recompras', chapter: 16,
    objective: 'Interpretar los falsos positivos de una regla de duplicados frente a recompras legítimas.',
    context: 'En la variante «Recompras legítimas» el 5 % de los registros se parece a otro (mismo cliente, importe y canal) pero es una compra real.',
    prompt: '¿Qué ocurre con la precisión de la regla de unicidad y qué indica un falso positivo en la matriz de confusión?',
    answer: 'La regla marca esas recompras como duplicados: aparecen 10 falsos positivos por pares y la precisión baja de 100 % a 86,30 %, porque lo detectado supera a lo esperado en el manifiesto. El recall se mantiene en 100 %.',
    why: 'Una regla que no distingue una repetición legítima de un duplicado mide parecido, no error. Los falsos positivos cuestan revisión humana y confianza; la clave de negocio debe incluir lo que distingue una compra de otra.',
    misconceptions: [
      'Pensar que todo lo que la regla marca es un error real.',
      'Evaluar la regla solo por el recall e ignorar la precisión.',
    ],
    demo: 'Capítulo 16, variante «Recompras legítimas», etapa 4: recuento de falsos positivos.',
  },
];

const NONE: ReadonlySet<string> = new Set();

/**
 * Política evidencia frente a respuesta: claves de elementos que deben ocultarse en un capítulo con el candado de
 * evaluación. Es la unión de los `reveals` de las preguntas del capítulo, menos toda clave que otra pregunta del mismo
 * capítulo declare como `evidence` (conflicto: la evidencia gana, porque ocultar lo que una pregunta necesita para
 * resolverse la dejaría sin solución). Sin candado no se oculta nada.
 */
export function concealedKeys(chapterId: number, locked: boolean, questions: readonly DqQuestion[] = QUESTIONS): ReadonlySet<string> {
  if (!locked) return NONE;
  const own = questions.filter((q) => q.chapter === chapterId);
  const evidence = new Set(own.flatMap((q) => q.evidence ?? []));
  return new Set(own.flatMap((q) => q.reveals ?? []).filter((k) => !evidence.has(k)));
}
