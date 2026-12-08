import { applyLayerRetention } from '../../domain/governance';
import { scenarioV2 } from '../../domain/scenarios';
import { ALL_CONCLUSIONS, q, type ChapterModule, SYNTHETIC_LIMIT } from './common';

/**
 * Capítulo 13 · Linaje entre capas. La vista `lineage` es un explorador del grafo de linaje del motor (`buildLineage`,
 * `contributorsOf`, `impactOf`). Distingue cinco linajes (tabla, columna, registro, ejecución y versión) y rotula cada vínculo como
 * confirmado (evidencia registrada), inferido (reconstruido del manifiesto de una versión purgada) o declarado (catálogo del
 * escenario que el motor no mide).
 *
 * `ch13-purgado` parte del reproceso v2 y aplica la retención por capa (Silver y Gold conservan solo la última versión): el contenido de
 * Silver@1 y Gold@1 se purga y su linaje solo puede reconstruirse del manifiesto, es decir, queda inferido.
 */
export const ch13: ChapterModule = {
  chapter: {
    id: 13, title: 'Linaje entre capas', status: 'available', node: 'gold', segment: ['silver', 'gold', 'publish'],
    objective: 'Rastrear un indicador de Gold hasta los registros de Bronze que lo producen, las reglas y las versiones que intervinieron, y distinguir el linaje confirmado del inferido y del declarado.',
    guide: '¿De qué registros sale la cifra de Bogotá y qué cambia si uno de ellos se corrige?',
    intro: 'El linaje responde dos preguntas opuestas: de dónde viene un dato (contribuyentes, hacia atrás) y qué se ve afectado si cambia (impacto, hacia adelante). Seleccione un registro Bronze, una fila Silver, una columna, una regla, una transformación, una fila Gold, un indicador o una versión y observe el recorrido. Cada vínculo declara si está confirmado por evidencia registrada, inferido de un manifiesto o solo declarado en el catálogo.',
    variants: [
      { id: 'base', label: 'v1 · escenario base (ocho ventas)', note: 'Linaje de la versión ventas_por_ciudad@1 con su Silver@1.', scenarioId: 'v1' },
      { id: 'reproceso', label: 'v2 · reproceso con la corrección COR-001 y cat-v2', note: 'Añade la corrección vinculada y una versión nueva de catálogo y de Silver.', scenarioId: 'v2' },
      { id: 'purgado', label: 'v2 con Silver@1 y Gold@1 purgados por retención', note: 'La retención por capa purgó el contenido de las versiones anteriores; sus manifiestos se conservan.', scenarioId: 'ch13-purgado' },
    ],
    stage: 'lineage', stages: ['lineage', 'diagram'],
    conclusion: 'El linaje responde dos preguntas opuestas: de dónde viene una cifra (contribuyentes, hacia atrás) y qué se ve afectado si cambia (impacto, hacia adelante). Bogotá (175.000) sale de R01 y R04. Cada vínculo es confirmado (evidencia registrada), inferido (reconstruido de un manifiesto) o declarado (catálogo), y solo el primero es evidencia.',
    limitations: [
      'Decisión del escenario: el linaje de tabla y de columna es declarado (catálogo y contratos del escenario) y el motor no lo mide. El de registro, ejecución y versión sale de las ejecuciones simuladas.',
      'El grafo se deriva de las operaciones del motor; no se modela la captura automática del linaje desde herramientas externas ni su intercambio con otros sistemas.',
      SYNTHETIC_LIMIT,
    ],
    prerequisite: 'Linaje de datos: simulador «Integración frente a federación».',
    notes: [
      'Seleccione «Fila Gold» y Bogotá: los contribuyentes son R01 y R04 (T001, T003) y suman 175.000; compárelo con la reconciliación.',
      'Cambie a «Impacto» desde un registro Bronze: así se contesta «¿qué se ve afectado si lo corrijo?» (análisis de impacto).',
      'Linaje de tabla y de columna son declarados (catálogo y contratos del escenario): el motor no los mide. Linaje de registro, ejecución y versión sí salen del motor.',
      'En la variante con versiones purgadas, el vínculo Bronze → Gold@1 se reconstruye del manifiesto: está inferido, no confirmado. Active «solo vínculos confirmados» para comprobar qué desaparece.',
      'Las cardinalidades 1:1, 1:N, N:1 y N:M se calculan sobre las aristas mostradas; una regla se aplica a muchas filas y cada fila tiene muchas reglas.',
    ],
  },
  scenarios: {
    'ch13-purgado': {
      label: 'v2 con la retención por capa aplicada (Silver y Gold conservan la última versión)',
      accepts: [],
      run: () => {
        const v2 = scenarioV2();
        const kept = applyLayerRetention(v2.state, { silverKeepLast: 1, goldKeepLast: 1 }, { by: 'Data Custodian', reason: 'Retención por capa del escenario (decisión de gobernanza)' });
        return { state: kept.state, run: v2.run };
      },
    },
  },
  elementKeys: {
    'lineage:catalog': 'Evidencia · registros Bronze, filas Silver y filas Gold del escenario, con su ciudad, importe y versión',
    'lineage:status': 'Evidencia · estado de cada vínculo (confirmado, inferido o declarado) y tipos de linaje',
    'lineage:trace': 'Conclusión · contribuyentes (hacia atrás) e impacto (hacia adelante) del elemento seleccionado',
    'lineage:relations': 'Conclusión · relaciones y cardinalidad observada del recorrido',
    'lineage:reconcile': 'Conclusión · reconciliación del importe con los registros que contribuyen',
  },
  questions: [
    q('q13-1', 13, '¿De qué registros de Bronze sale la cifra de Bogotá (175.000) y qué transacciones son?',
      'Rastrear una fila de Gold hasta sus registros de origen y reconciliar su importe con la suma de los contribuyentes.',
      'La dirección comercial duda de la cifra de Bogotá publicada en ventas_por_ciudad@1.',
      'Elija «Fila Gold», Bogotá, y lea los contribuyentes y la reconciliación.',
      'Sale de R01 (T001, 100.000) y R04 (T003, 75.000): 100.000 + 75.000 = 175.000. Pasan por las filas Silver de T001 y T003, por la agregación por ciudad y por las reglas de validación, y la ejecución RUN-001 las produjo. Los demás registros de ecommerce y tiendas no contribuyen a Bogotá.',
      'El linaje de registro permite reconciliar una cifra con sus orígenes: si la suma no coincidiera, habría un registro ausente o de más.',
      ['Creer que el total de Gold sale «del archivo» completo.', 'Contar R03 (duplicado excedente) como contribuyente.'],
      ['lineage:catalog', 'lineage:status'], ['lineage:trace', 'lineage:reconcile', 'lineage:relations', ...ALL_CONCLUSIONS]),
    q('q13-2', 13, 'Si se descubre que R01 está mal registrado en la fuente, ¿qué productos e indicadores quedan en duda?',
      'Realizar un análisis de impacto desde un registro de Bronze hacia las capas posteriores.',
      'El equipo de la fuente avisa de un error en el importe de R01.',
      'Elija «Registro Bronze», R01, y cambie al sentido «Impacto».',
      'R01 afecta a su fila Silver (T001), a la fila Gold de Bogotá, a los indicadores que dependen de esa fila (transacciones, total y promedio) y al detalle de ventas_detalle, además de las versiones que los contienen. Corregir R01 exige recalcular esa cadena (reprocesar desde Bronze) y publicar una versión nueva; no se edita la versión publicada.',
      'El linaje hacia adelante convierte un hallazgo puntual en una lista acotada de lo que hay que revisar y recalcular.',
      ['Creer que solo cambia la fila Bronze.', 'Corregir editando la versión ya publicada.'],
      ['lineage:catalog', 'lineage:status'], ['lineage:trace', 'lineage:relations', 'lineage:reconcile', ...ALL_CONCLUSIONS]),
    q('q13-3', 13, 'Para explicar por qué R03 no aparece en Gold, ¿basta el linaje de tabla o hace falta otro tipo de linaje?',
      'Distinguir el linaje de tabla, de columna, de registro, de ejecución y de versión según la pregunta que responden.',
      'Una analista pregunta por qué T002 aparece una sola vez en Gold si hay dos registros con esa transacción.',
      'Observe la tabla de tipos de linaje y seleccione R03 en «Registro Bronze».',
      'Hace falta el linaje de registro: el de tabla solo dice que bronze.ventas_raw alimenta a silver.ventas. El de registro muestra que R03 es duplicado de R02 (relación duplicado de, N:1) y por eso no contribuye a Gold. Cada tipo responde una pregunta distinta: tabla (qué datasets), columna (qué columnas), registro (qué filas), ejecución (qué corrida) y versión (qué versión).',
      'Elegir el tipo de linaje equivocado da una respuesta correcta pero inútil: la granularidad debe coincidir con la pregunta.',
      ['Creer que un solo linaje sirve para todo.', 'Creer que el linaje de tabla explica por qué un registro concreto no está en Gold.'],
      ['lineage:catalog', 'lineage:status'], ['lineage:trace', 'lineage:relations', ...ALL_CONCLUSIONS]),
    q('q13-4', 13, 'Tras la retención, Silver@1 y Gold@1 ya no conservan su contenido. ¿El vínculo entre Bronze y Gold@1 sigue siendo confirmado?',
      'Reconocer cuándo un vínculo de linaje es inferido y no confirmado, y no presentarlo como evidencia registrada.',
      'La retención por capa purgó el contenido de las versiones anteriores; el manifiesto de cada versión se conserva.',
      'Abra la variante con versiones purgadas, elija «Versión», Gold@1, y alterne «solo vínculos confirmados».',
      'No: queda inferido. Sin el contenido de Silver@1 no hay evidencia de fila que una cada registro con la versión; el motor reconstruye el vínculo Bronze → Gold@1 a partir del manifiesto (registros contribuyentes) y lo marca como no confirmado. La interfaz debe decirlo: un vínculo inferido no se presenta como confirmado.',
      'El manifiesto prueba qué registros contribuyeron, pero no por qué filas intermedias; esa diferencia es la que separa lo confirmado de lo inferido.',
      ['Creer que la purga borra el linaje por completo.', 'Presentar un vínculo reconstruido como si fuese evidencia.'],
      ['lineage:catalog', 'lineage:status'], ['lineage:trace', 'lineage:relations', ...ALL_CONCLUSIONS]),
  ],
};
