import { ALL_CONCLUSIONS, q, type ChapterModule } from './common';

export const ch04: ChapterModule = {
  chapter: {
    id: 4, title: 'Silver', status: 'available', node: 'silver', segment: ['silver'],
    objective: 'Explicar qué garantías introduce Silver: aplicar reglas, estandarizar, deduplicar y enviar a cuarentena (Quarantine), y reconciliar 8 originales = 4 aceptados + 3 rechazados + 1 duplicado.',
    guide: '¿Qué registros pasan a Silver, cuáles se rechazan y por qué regla?',
    intro: 'Silver aplica el contrato bronze→silver: normaliza importes, fechas y ciudades, deduplica por clave de negocio (gana ecommerce sobre stores), valida la referencia al catálogo y envía a cuarentena lo que incumple. Cada registro conserva su regla, su versión y su linaje hasta Bronze.',
    notes: [
      'Reproduzca paso a paso y pida anticipar el resultado de cada validación.',
      'R03 es un duplicado excedente de R02 (T002): es válido pero redundante, por eso no cuenta dos veces.',
      'Cierre con la conservación: 8 = 4 + 3 + 1.',
    ],
  },
  questions: [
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

  ],
};
