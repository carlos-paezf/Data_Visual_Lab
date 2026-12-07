/** Guion sugerido para el docente, por capítulo. */
export const NOTES: Readonly<Record<number, readonly string[]>> = {
  1: [
    'Antes de reproducir, pida una predicción: ¿cuántos de los diez registros pasarán todas las reglas?',
    'Avance regla por regla y detenga la reproducción en UNQ-01 y ACC-01: son las reglas con más lección (precedencia y cobertura).',
    'Cierre con la vista «Indicadores»: contraste incidencias (7) con registros afectados (6) y resultado con cobertura.',
    'Pregunte qué diría un directivo ante «casi todo está al 90 %» y conecte con las reglas bloqueantes.',
  ],
  10: [
    'Empiece con «Por regla» para recordar el escenario y pase a «Por celda»: el motor inspecciona un par registro–regla por paso.',
    'Use la banda de operación: entrada, condición, valor observado, resultado, evidencia e impacto en la métrica.',
    'Detenga la reproducción en R03 de CMP-01: el indicador cae de 100 % a 66,67 % y termina en 90 %.',
    'Cierre con «Referencia caída»: la regla no se ejecuta y el resultado es ERROR, no FAIL; el indicador no es calculable.',
  ],
  2: [
    'Pida primero una predicción: ¿qué valores del importe parecen sospechosos antes de calcular nada?',
    'Recorra la columna amount: señale que −45.000 sale de las cercas y 150.000 no.',
    'Contraste con el capítulo 1: R03 incumple VAL-01 y R06 incumple ACC-01; el perfil solo marca a uno.',
    'Cierre con el mensaje: un hallazgo estadístico no es una incidencia hasta que una regla lo declara.',
  ],
  3: [
    'Distinga tres ausencias: nulo en campo obligatorio, nulo en campo opcional y cadena vacía.',
    'Compare R03 (falla) y R09 (no es incidencia).',
    'Pregunte quién decide que el teléfono es opcional: la regla, no el perfil.',
    'Cierre con la cadena vacía: para un campo obligatorio cuenta como ausente.',
    'Muestre R09 en FMT-02: NOT_APPLICABLE, porque sin teléfono no hay formato que validar.',
  ],
  4: [
    'Muestre R03 (−45.000) como inválido y R06 (150.000) como válido.',
    'Avance a ACC-01 en el capítulo 1 para ver quién detecta la inexactitud de R06.',
    'Pregunte qué control adicional haría falta para que un importe válido también fuera exacto.',
  ],
  5: [
    'Ponga en pantalla la vista «Indicadores» en el paso 5.',
    'Insista en leer siempre el resultado con la cobertura: 80 % sobre el 50 %.',
    'Pregunte qué decisión cambiaría si la facturación cubriera las diez ventas.',
  ],
  6: [
    'Dibuje el grupo: R02 y R04, mismo cliente, fecha, importe y canal.',
    'Distinga grupo (1), registros en grupos (2) y excedente (1).',
    'Justifique la precedencia: gana el primero en llegar, el desempate es estable.',
  ],
  7: [
    'Abra R05: el cliente C99 no existe en el CRM, el resultado es UNKNOWN.',
    'Con R08, pregunte quién tiene razón y qué evidencia haría falta.',
    'Cierre con el denominador: 8 de 9 y no 8 de 10.',
  ],
  8: [
    'Haga predecir antes de cambiar la variante: ¿qué le pasa a R07 con 30 días?',
    'Pregunte quién fija el umbral y con qué criterio de negocio.',
    'Cierre con «Evaluar el 7 de diciembre»: ningún registro cumple y nadie ha tocado los datos.',
  ],
  9: [
    'Ejecute las seis escrituras con restricciones y luego sin ellas.',
    'Pregunte quién se entera del dato inválido y cuándo.',
    'Compare las tres políticas de borrado antes de elegir una.',
  ],
  11: [
    'Empiece por el paso final y lea el índice antes de mirar la adecuación por propósito.',
    'Muestre que el índice parcial es alto aunque tres reglas bloqueantes fallen.',
    'En modo Laboratorio, pida que modifiquen pesos y vean que el veto de las bloqueantes no cambia.',
  ],
  12: [
    'Pida que ordenen los eslabones antes de avanzar: ¿qué es síntoma y qué es causa?',
    'Avance paso a paso y detenga en el JOIN: C02 tiene dos filas en el CRM.',
    'Insista en el conteo: 9 filas para 9 ventas no prueba que no haya duplicación.',
    'Cierre con la hipótesis de la migración: nadie la ha comprobado.',
  ],
  13: [
    'Empiece por el plan responsable y señale cada rechazo o excepción en la bitácora.',
    'Compare con «Imputar» y «Excluir todo»: ¿qué plan publica más ventas y cuál inventa datos?',
    'Mire la tabla por dimensión: consistencia y oportunidad empeoran en el plan responsable.',
    'Insista en que una excepción no cambia el resultado técnico.',
  ],
  15: [
    'Recorra las diez etapas de R06 y pregunte quién actúa en cada una antes de mostrarlo.',
    'Contraste R07 (excepción) y R08 (en revisión): solo una llega a cerrarse.',
    'Use la matriz de roles para justificar quién aprueba excepciones.',
  ],
  14: [
    'Pida primero una predicción: ¿mejorará el modelo tratado al contaminado? Y si mejora, ¿alcanzará a la referencia?',
    'Avance una tubería por paso y lea la banda: filas, duplicados de prueba presentes en el entrenamiento y filas desplazadas.',
    'Deje la comparación honesta: con la semilla por defecto el tratado no mejora al contaminado, pero con otras semillas (49 de 60 probadas) sí lo mejora: una sola ejecución no basta. Diferencias menores de 0,5 puntos se consideran ruido.',
    'Muestre «Variante experimental» al final y pregunte por qué un F1 de 96 % no es un buen resultado.',
    'En modo Laboratorio, aumente el desfase o la subrepresentación y observe que el tratamiento no los corrige.',
  ],
  16: [
    'Recorra las cinco etapas: generar, evaluar, leer el manifiesto, comparar y casos difíciles.',
    'Contraste «Por par» y «Por registro»: el mismo dataset da recall distinto porque la unidad es distinta.',
    'Con «Anomalías solapadas» busque un par enmascarado en la matriz y explique por qué cuenta como falso negativo.',
    'Con «Tasas altas en pocos registros» lea la tabla de ajustes: pedido frente a aplicado y su origen.',
    'En Laboratorio suba N a 10.000: la matriz solo dibuja 50 filas por página, el volumen lógico sigue siendo el mismo.',
  ],
};
