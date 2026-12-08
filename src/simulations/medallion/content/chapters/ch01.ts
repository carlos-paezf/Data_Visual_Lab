import { ALL_CONCLUSIONS, q, V1_BASE, V1_STRICT, type ChapterModule, SYNTHETIC_LIMIT } from './common';

export const ch01: ChapterModule = {
  chapter: {
    id: 1, title: 'Fundamentos', status: 'available', node: undefined,
    objective: 'Describir la responsabilidad de cada capa de la Arquitectura Medallion (Medallion Architecture) y comprobar qué registros avanzan y cuáles no.',
    guide: '¿Qué le pasa a cada uno de los ocho registros de ventas desde la fuente hasta el consumo?',
    intro: 'Una empresa ficticia de comercio electrónico (cifras en COP, datos sintéticos) recibe ocho ventas de dos fuentes. La Arquitectura Medallion refina los datos por capas: Bronze conserva el origen, Silver valida y estandariza, Gold agrega y publica un producto de datos (Data Product). Recorra la ejecución operación por operación.',
    variants: [V1_BASE, V1_STRICT],
    conclusion: 'Cada capa tiene una responsabilidad distinta: Bronze conserva el origen, Silver valida y estandariza, y Gold agrega o detalla para un consumo concreto. Con la política por registro llegan cuatro de los ocho registros (R01, R02, R04 y R08) y los demás quedan apartados con su motivo; con block-all no se publica nada y los indicadores quedan «no disponibles», nunca en cero.',
    limitations: [
      'Principio general frente a este escenario: Medallion es un patrón de organización lógico. Bronze, Silver y Gold pueden ser esquemas, tablas o zonas de un mismo almacenamiento (por ejemplo, en la nube) y no sistemas físicos separados; el simulador representa solo las capas lógicas y no modela infraestructura, nube ni costos.',
      'Decisión del escenario: el duplicado R03 se aparta antes de validar y la regla referencial de cliente (la de R07) es la única bloqueante. Otro escenario podría decidir distinto.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Abra con el diagrama completo y pida predecir cuántos registros llegarán a Gold antes de reproducir.',
      'Pulse Espacio para reproducir y detenga en el primer registro bloqueado: ¿en qué capa y por qué regla?',
      'Compare con la variante estricta (block-all): una sola regla bloqueante detiene todo el conjunto.',
      'Principio general: Medallion no obliga a tres sistemas físicos; en la nube las capas suelen ser zonas o esquemas sobre un mismo almacenamiento. El simulador solo muestra las capas lógicas.',
    ],
  },
  questions: [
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

  ],
};
