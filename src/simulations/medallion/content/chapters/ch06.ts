import { emptyLake, EVENTS_V1, runPipeline } from '../../domain';
import { ALL_CONCLUSIONS, q, type ChapterModule, SYNTHETIC_LIMIT } from './common';

/** Escenario propio del capítulo 6: el mismo conjunto de ocho ventas evaluado con `rules-v2` y los contratos 2.0. */
export const CH06_V2_SCENARIO = 'ch06-contratos-v2';
/** Identificador de la vista del capítulo (registro en `components/views/index.ts`). */
export const CONTRACT_VIEW = 'contract';

export const ch06: ChapterModule = {
  chapter: {
    id: 6, title: 'Contratos de datos', status: 'available', node: 'silver', segment: ['ingest', 'silver', 'gold', 'publish'],
    objective: 'Leer y comparar los contratos de datos (Data Contract) de los cuatro tramos, distinguir el tipo y la severidad de sus condiciones y localizar la regla o condición que incumple un conjunto.',
    guide: '¿Qué le exige cada tramo a los datos y qué condición del contrato incumple este conjunto?',
    intro: 'Un contrato de datos fija, para un tramo del pipeline, quién produce y quién consume los datos, qué esquema y qué reglas deben cumplir, con qué umbrales y bajo qué condiciones se promueven o se publican. Aquí se inspeccionan los cuatro contratos del escenario (ingestión → Bronze, Bronze → Silver, Silver → Gold y Gold → consumo), se comparan sus versiones 1.0 y 2.0 y se localiza qué regla o condición incumple el conjunto de ocho ventas a medida que avanzan las operaciones.',
    variants: [
      {
        id: 'base', label: 'Contratos 1.0 (rules-v1)', scenarioId: 'v1', options: { policy: 'reject-affected' },
        note: 'Configuración: ocho ventas del escenario base evaluadas con los contratos 1.0 y el conjunto de reglas rules-v1.',
      },
      {
        id: 'v2', label: 'Contratos 2.0 (rules-v2)', scenarioId: CH06_V2_SCENARIO,
        note: 'Configuración: las mismas ocho ventas evaluadas con los contratos 2.0 y el conjunto de reglas rules-v2.',
      },
    ],
    stage: CONTRACT_VIEW, stages: [CONTRACT_VIEW],
    conclusion: 'Un contrato de datos es un dato versionado entre un productor y un consumidor: el tipo de cada condición dice qué se promete y su severidad dice qué ocurre al incumplirla. Entre las versiones 1.0 y 2.0 del tramo Bronze → Silver cambian la regla de importe mínimo y el esquema, el mismo conjunto recibe otro veredicto sin tocar Bronze y el total de Gold sigue en 280.000.',
    limitations: [
      'Declarado pero no ejecutado: el contrato muestra la vigencia (desde y hasta), la frecuencia, el productor, el consumidor y el responsable, pero el motor no los hace cumplir (no valida fechas de vigencia ni la periodicidad). La compatibilidad solo interviene al evaluar un cambio de esquema (capítulo 10).',
      'Declarado pero no producido: el tipo de condición «regla de negocio» existe en el modelo y ninguna condición de conjunto de este escenario lo usa; la regla de importe mínimo de rules-v2 es una regla por registro, y las reglas por registro no llevan tipo.',
      'Decisión del escenario: los contratos 2.0 se aplican a toda la ejecución de la variante; no se modela la convivencia de versiones ni la migración de los consumidores.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Principio general: un contrato es un dato versionado entre un productor y un consumidor; distingue el contrato técnico (esquema, tipos, claves), la regla de negocio, la expectativa de calidad, el SLA y la condición de aceptación, y cada condición lleva una severidad que decide qué ocurre cuando se incumple.',
      'Decisión del escenario: el importe negativo se trata como incumplimiento (las devoluciones quedan fuera del caso) y el cliente inexistente en el catálogo es la única regla bloqueante de Bronze → Silver. Otro escenario podría decidir lo contrario.',
      'Decisión del escenario: los contratos 2.0 entran en vigor el 2026-12-05 y añaden la regla de negocio de importe mínimo 50.000 (rules-v2) y el cambio de esquema de Silver (token obligatorio y columna canal, también en Silver → Gold); no cambian los umbrales de Silver → Gold ni de Gold → consumo.',
      'Limitación: el motor no tipifica las reglas por registro (solo las condiciones de conjunto llevan tipo) y no hay una regla de negocio entre las condiciones de conjunto de este escenario. Los contratos son datos validados: el simulador no ejecuta código de usuario.',
      'Limitación: el YAML y el SQL son listados ilustrativos generados desde el contrato inspeccionado; la aplicación solo simula estos conceptos y no ejecuta ninguno.',
    ],
  },
  elementKeys: {
    'contract:detail': 'Evidencia · ficha del contrato: id, versión, partes, esquema, claves, vigencia, frecuencia, compatibilidad y clasificación',
    'contract:conditions': 'Evidencia · reglas y condiciones del contrato: descripción, comprobación, umbral y severidad',
    'contract:types': 'Conclusión · tipo de cada condición (contrato técnico, regla de negocio, expectativa de calidad, SLA, condición de aceptación)',
    'contract:diff': 'Conclusión · comparación de las versiones 1.0 y 2.0 y su efecto sobre el mismo conjunto',
    'contract:violations': 'Conclusión · regla o condición que incumple el conjunto y registros afectados',
  },
  scenarios: {
    [CH06_V2_SCENARIO]: {
      label: 'v1 con rules-v2 y contratos 2.0: las ocho ventas bajo la versión nueva',
      accepts: [],
      run: () => runPipeline(emptyLake(), { kind: 'initial', deliveries: EVENTS_V1, policy: 'reject-affected', rulesVersion: 'rules-v2', contractVersion: '2.0' }),
    },
  },
  questions: [
    q('q6-1', 6, 'En el contrato Gold → consumo, ¿de qué tipo es la condición de cobertura de fuentes y qué efecto tiene si se incumple?',
      'Distinguir el tipo de una condición del contrato de su severidad y explicar cómo cambia su efecto con la política de promoción.',
      'El contrato Gold → consumo declara cinco condiciones de publicación. Una exige que todas las fuentes esperadas hayan entregado datos.',
      'Abra la vista Contratos, elija el tramo Gold → consumo y compare la condición de cobertura de fuentes con la de cobertura mínima.',
      'Es un SLA (un compromiso sobre la entrega de las fuentes) de severidad error, no bloqueante. Con la política por registro, una fuente faltante rotula la publicación como incompleta; con block-all o require-review esa condición se escala y detiene la publicación. La cobertura mínima de aceptados es otro SLA, pero de severidad aviso: solo deja registro.',
      'El tipo dice qué se promete y a quién; la severidad dice qué ocurre al incumplirlo. Son dos ejes distintos: dos condiciones del mismo tipo pueden reaccionar de forma distinta.',
      ['Creer que toda condición incumplida detiene la publicación.', 'Confundir el tipo de condición con su severidad.'],
      ['contract:detail', 'contract:conditions'], ['contract:types', ...ALL_CONCLUSIONS]),
    q('q6-2', 6, '¿Qué regla del contrato Bronze → Silver incumple cada uno de estos registros y cuál es la única bloqueante?',
      'Localizar la regla y la severidad que incumple cada registro de un conjunto a partir del contrato.',
      'El conjunto trae R05 (importe −5.000), R06 (fecha 31/11/2026) y R07 (cliente C99, que no está en el catálogo cat-v1).',
      'Con el contrato Bronze → Silver abierto, avance hasta que se evalúen R05, R06 y R07 y abra la pestaña «Conjunto evaluado».',
      'R05 incumple la regla de importe no negativo, R06 la de fecha estricta (ambas de severidad error) y R07 la regla referencial de cliente, que es la única bloqueante. Con una política estricta esa regla detiene todo el conjunto; con la política por registro solo excluye a R07.',
      'El contrato permite localizar la causa: cada incumplimiento apunta a una regla con id, versión y severidad, y la reacción (excluir, bloquear, revisar) depende de la severidad y no de la intuición.',
      ['Creer que los tres registros incumplen la misma regla.', 'Creer que todos los incumplimientos tienen la misma severidad.'],
      ['contract:detail', 'contract:conditions', 'record:original'], ['contract:violations', ...ALL_CONCLUSIONS]),
    q('q6-3', 6, '¿Qué cambia entre las versiones 1.0 y 2.0 del contrato Bronze → Silver y qué consecuencia tiene para R06 (40.000)?',
      'Comparar dos versiones de un contrato e inferir su efecto sobre un registro del mismo conjunto.',
      'La versión 2.0 de los contratos entra en vigor el 2026-12-05 y el mismo conjunto de ocho ventas se vuelve a evaluar.',
      'En la vista Contratos compare las versiones 1.0 y 2.0 del tramo Bronze → Silver y cambie entre las dos variantes del capítulo.',
      'La 2.0 añade la regla de negocio de importe mínimo (50.000, de rules-v2), vuelve obligatorio el token de cliente en el esquema de Silver y añade la columna opcional canal. El contrato Silver → Gold repite ese cambio de esquema; los contratos de ingestión y de Gold → consumo solo suben de versión. R06 ya incumplía la fecha estricta y ahora incumple además el mínimo (40.000 < 50.000): dos reglas en lugar de una. El total de Gold sigue en 280.000.',
      'Una versión nueva del contrato cambia lo que se considera válido sin tocar Bronze; la diferencia entre versiones permite explicar por qué el mismo dato recibe otro veredicto.',
      ['Creer que una versión nueva del contrato modifica los datos ya almacenados.', 'Creer que añadir una regla siempre cambia el total publicado.'],
      ['contract:detail', 'contract:conditions'], ['contract:diff', ...ALL_CONCLUSIONS]),
    q('q6-4', 6, '¿En qué contrato y condición se comprueba que el total de Gold coincide con la suma de Silver, y es de promoción o de publicación?',
      'Ubicar una condición en el tramo y la fase (promoción o publicación) que le corresponden.',
      'Un revisor quiere saber en qué momento se comprueba que el total publicado coincide con los importes que lo componen.',
      'Recorra los tramos Silver → Gold y Gold → consumo y compare sus condiciones de promoción y de publicación.',
      'En el contrato Gold → consumo, condición de reconciliación: es una condición de publicación, de tipo contrato técnico y severidad bloqueante. La promoción Silver → Gold comprueba otra cosa: filas mínimas, conservación de la entrada (originales = aceptados + rechazados + duplicados + retenidos) y tasa de rechazo.',
      'Cada tramo comprueba lo que le toca: la promoción decide si la capa siguiente puede construirse y la publicación decide si el producto llega a los consumidores.',
      ['Creer que la reconciliación se hace al promover Silver a Gold.', 'Creer que promoción y publicación son la misma comprobación.'],
      ['contract:detail', 'contract:conditions'], ['contract:types', ...ALL_CONCLUSIONS]),
  ],
};
