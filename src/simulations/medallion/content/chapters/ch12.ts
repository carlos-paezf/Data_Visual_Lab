import { runPipeline } from '../../domain/pipeline';
import { scenarioV2 } from '../../domain/scenarios';
import type { RunRequest } from '../../domain/types';
import { q, type ChapterModule, SYNTHETIC_LIMIT } from './common';

const CONCLUSIONS = ['bf:verdict', 'history:results', 'metrics:gates'] as const;

/** Backfill sobre el lago de v2 (`@2` vigente, 400.000): el intervalo se reprocesa con `rules-v2` y se combina con el resto vigente. */
const backfill = (request: Omit<RunRequest, 'kind'>) => () => runPipeline(scenarioV2().state, { kind: 'backfill', rulesVersion: 'rules-v2', ...request });
const BATCH = { batches: ['B-2026-12-02'] } as const;

export const ch12: ChapterModule = {
  chapter: {
    id: 12, title: 'Reprocesamiento y Backfill', status: 'available', node: 'silver', segment: ['silver', 'gold', 'publish'],
    objective: 'Reconstruir un producto desde Bronze con nueva evidencia (v1 → v2: 280.000 a 400.000), justificar qué cambió, con qué evidencia y versión de origen, y distinguir un Backfill acotado de una publicación completa gracias a la publicación atómica.',
    guide: '¿Qué cambió en el producto, por qué, con qué evidencia y qué versión ven los consumidores mientras tanto?',
    intro: 'Reprocesar es reconstruir Silver y Gold desde Bronze con evidencia o reglas nuevas, sin tocar lo publicado. Decisión del escenario: v2 aplica la corrección COR-001 (R06 pasa al 2026-11-30) y el catálogo cat-v2 (C99 → Barranquilla): seis válidas, un rechazado (R05), un duplicado (R03) y 400.000, con Cali 95.000 y Barranquilla 80.000; la @1 conserva 280.000. Un Backfill reprocesa solo un intervalo (lotes o fechas de venta) y lo combina con el Silver vigente; el candidato declara su cobertura, se valida, se confirma y se publica de forma atómica: una ejecución parcial o fallida nunca reemplaza en silencio a una publicación completa. Los productos de Gold se explican en el explorador: Gold no es solo agregación.',
    variants: [
      { id: 'base', label: 'Reprocesamiento v1 → v2 (COR-001 y cat-v2)', note: 'Reprocesa desde Bronze con la corrección COR-001 y el catálogo cat-v2; @1 sigue intacta.', scenarioId: 'v2' },
      { id: 'batch', label: 'Backfill del lote B-2026-12-02 con rules-v2 · replace-partition', note: 'Reprocesa un lote con la regla de importe mínimo; la partición reprocesada sustituye a la anterior.', scenarioId: 'ch12-backfill-batch' },
      { id: 'merge', label: 'Backfill del mismo lote con rules-v2 · merge', note: 'Misma partición y reglas con política de escritura merge por clave de negocio.', scenarioId: 'ch12-backfill-merge' },
      { id: 'dates', label: 'Backfill por fechas de venta (2026-12-03) con rules-v2', note: 'El intervalo se define por fecha de venta, no por lote.', scenarioId: 'ch12-backfill-dates' },
      { id: 'publish-failure', label: 'Fallo de publicación del candidato v2', note: 'La escritura de Gold falla; la versión vigente anterior sigue intacta.', scenarioId: 'publish-failure' },
      { id: 'publish-recovery', label: 'Recuperación tras el fallo (reintento desde el checkpoint)', note: 'El reintento reanuda desde el último checkpoint válido y publica.', scenarioId: 'publish-recovery' },
    ],
    stage: 'bf-changes', stages: ['bf-changes', 'bf-params', 'bf-lifecycle', 'prod-explorer', 'bf-code'],
    conclusion: 'Reprocesar reconstruye Silver y Gold desde Bronze con evidencia o reglas nuevas sin tocar lo publicado: v1 → v2 pasa de 280.000 a 400.000 por la corrección COR-001 y el catálogo cat-v2, y la @1 sigue consultable. Un Backfill reprocesa solo un intervalo y se publica de forma atómica: una ejecución parcial o fallida nunca reemplaza en silencio a una publicación completa, y la política de escritura (replace-partition frente a merge) puede cambiar el resultado.',
    limitations: [
      'Decisión del escenario: el Backfill reprocesa un único intervalo (lotes o fechas de venta) y lo combina con el Silver vigente; en producción también hay que coordinar particiones, costos y el orden de reprocesamiento.',
      'Decisión del escenario: la política de escritura por defecto es replace-partition y un Backfill cuyo resultado no cambia lo publicado no crea una versión de Gold.',
      'Los listados SQL y PySpark del Backfill son ilustrativos: usan una vista validada con las reglas indicadas, pero la aplicación no los ejecuta.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Empiece por «Qué cambió» en la variante base: pida que prediga qué registros pasan a Silver antes de mostrar la tabla y la evidencia (COR-001 y cat-v2).',
      'Compare «replace-partition» y «merge» sobre el mismo lote: el resultado depende de la política de escritura, no solo de las reglas.',
      'En «Publicación atómica» siga el fallo y la recuperación operación por operación; subraye qué versión ven los consumidores en cada momento.',
      'En «Productos de datos» muestre que ventas_detalle es Gold sin ser agregado, y qué columnas y consumidores lo distinguen de ventas_por_ciudad.',
      'Limitación: el Backfill del simulador reprocesa un solo intervalo y combina con Silver vigente; en producción también hay que coordinar particiones, costos y orden de reprocesamiento.',
    ],
  },
  scenarios: {
    'ch12-backfill-batch': { label: 'v2 con Backfill del lote B-2026-12-02 y rules-v2 (replace-partition)', accepts: [], run: backfill({ interval: BATCH }) },
    'ch12-backfill-merge': { label: 'v2 con Backfill del lote B-2026-12-02 y rules-v2 (merge)', accepts: [], run: backfill({ interval: BATCH, writePolicy: 'merge' }) },
    'ch12-backfill-dates': { label: 'v2 con Backfill por fechas de venta (2026-12-03) y rules-v2', accepts: [], run: backfill({ interval: { from: '2026-12-03', to: '2026-12-03' } }) },
  },
  elementKeys: {
    'bf:changes': 'Evidencia · qué cambió: versiones usadas, filas de Gold, registros de Silver con su evidencia y productos afectados',
    'bf:params': 'Evidencia · parámetros del reprocesamiento o Backfill (intervalo, origen, reglas, contrato, política de escritura, productos)',
    'bf:coverage': 'Evidencia · cobertura declarada y registros reprocesados, conservados u obsoletos',
    'bf:lifecycle': 'Evidencia · pasos del ciclo candidato, validación, confirmación, publicación, fallo y recuperación',
    'bf:pointer': 'Evidencia · versión vigente de cada producto antes, durante y después de la ejecución, y estado de cada versión',
    'bf:verdict': 'Conclusión · textos que interpretan el reprocesamiento, la política de escritura y la publicación atómica',
    'prod:card': 'Evidencia · ficha del producto de datos (propósito, responsable, origen, contrato, versión, cobertura, calidad, consumidores, columnas y contenido)',
    'prod:verdict': 'Conclusión · lectura del producto (qué significa Gold para ese consumo)',
  },
  questions: [
    q('q12-1', 12, '¿Qué evidencia permitió que Cali pasara de 55.000 a 95.000 y el total de 280.000 a 400.000, qué versiones se usaron y qué ocurre con la @1?',
      'Justificar el cambio de una cifra publicada con la evidencia nueva, las versiones de origen y los registros que contribuyen, sin alterar la versión anterior.',
      'La dirección pregunta por qué cambió el producto sin que cambiara ningún dato de origen.',
      'En la variante base abra «Qué cambió» y lea la tabla de registros con su evidencia y las versiones usadas.',
      'Dos evidencias que Bronze ya contenía como eventos propios: la corrección COR-001 (R06 pasa al 2026-11-30) y el catálogo cat-v2 (C99 → Barranquilla). Con ellas R06 deja de rechazarse (Cali suma 40.000) y R07 entra a Silver (Barranquilla 80.000): seis válidas, un rechazado (R05), un duplicado (R03) y 400.000. Se usaron Bronze@2, cat-v2, rules-v1 y los contratos 1.0. La @1 no se toca: conserva 280.000 y sigue consultable.',
      'La cifra cambia por evidencia y por versión de reglas, no por una edición de Bronze: por eso se puede explicar, auditar y reproducir.',
      ['Creer que reprocesar reescribe la versión publicada anteriormente.', 'Creer que Bronze se modificó para corregir R06.'],
      ['bf:changes', 'metrics:gold'], [...CONCLUSIONS]),
    q('q12-2', 12, 'En el Backfill del lote B-2026-12-02 con rules-v2, ¿qué total produce el candidato, qué registros reprocesa, qué conserva y cómo declara su cobertura?',
      'Interpretar los parámetros de un Backfill por lote y la cobertura declarada del candidato.',
      'Se reprocesa solo el lote B-2026-12-02 con rules-v2 (importe mínimo 50.000) mientras la @2 (400.000) sigue vigente.',
      'Abra la variante «Backfill del lote B-2026-12-02 con rules-v2 · replace-partition» y lea «Qué cambió» y «Backfill».',
      'El candidato produce 360.000. Reprocesa los tres registros del lote (R04, R05 y R06): R04 sigue siendo válido, R05 sigue rechazado y R06 (40.000) queda excluido por la regla nueva. Los cuatro registros restantes del Silver vigente se conservan fuera del intervalo, así que el candidato es un Silver completo (cinco aceptados, dos rechazados y un duplicado). La cobertura se declara con alcance Backfill y completa: todas las fuentes entregaron y Silver cubre todo Bronze.',
      'Un Backfill no recalcula todo: reprocesa una partición y la combina con lo vigente, y por eso debe declarar qué cubre.',
      ['Creer que un Backfill sustituye todo el producto con el intervalo.', 'Creer que reprocesar un lote deja el resto del producto sin datos.'],
      ['bf:params', 'bf:coverage', 'bf:changes'], [...CONCLUSIONS]),
    q('q12-3', 12, 'Si la publicación del candidato falla, ¿qué versión ven los consumidores, en qué estado queda el candidato y qué hace el reintento?',
      'Explicar la publicación atómica a partir del ciclo y de la versión vigente ante un fallo y su recuperación.',
      'Durante la publicación del candidato v2 la escritura de Gold falla.',
      'Abra «Fallo de publicación del candidato v2», avance hasta el final y lea «Publicación atómica»; después abra la variante de recuperación.',
      'Los consumidores siguen viendo la @1 (280.000): la publicación es atómica y un fallo no reemplaza a la vigente. El candidato queda como versión fallida (@2), sin contenido de Gold y con indicadores «no disponibles», nunca 0, y consume su número de versión. El reintento reanuda desde el checkpoint válido de Silver sin recalcularlo y publica como @3 con 400.000.',
      'La atomicidad garantiza que nadie ve un resultado a medias; el fallo deja evidencia y la recuperación no repite trabajo ya validado.',
      ['Creer que un fallo deja publicado un resultado parcial.', 'Creer que el reintento reutiliza el número de versión fallido.'],
      ['bf:lifecycle', 'bf:pointer'], [...CONCLUSIONS]),
    q('q12-4', 12, 'Con las mismas reglas y el mismo lote, ¿por qué replace-partition llega a 360.000 y merge deja los 400.000?',
      'Comparar políticas de escritura de un Backfill y explicar por qué una puede conservar filas obsoletas.',
      'Dos ingenieros reprocesan el lote B-2026-12-02 con rules-v2: uno con replace-partition y el otro con merge.',
      'Compare las variantes del lote con replace-partition y con merge y lea las filas obsoletas conservadas en «Backfill».',
      'replace-partition sustituye la partición reprocesada: R06 ya no pasa la regla de importe mínimo y sale del candidato (360.000). merge combina por clave de negocio y conserva la fila de R06 aunque el reproceso ya no la produce (queda rotulada como obsoleta), así que el resultado es idéntico a lo publicado: no hay versión nueva y siguen los 400.000. La política de escritura es una decisión del escenario que cambia el resultado; no hay una elección válida para todos los casos.',
      'Merge protege contra pérdidas pero puede arrastrar filas que una regla nueva debería excluir; replace aplica la regla nueva a toda la partición.',
      ['Creer que merge y replace producen siempre el mismo Silver.', 'Creer que un Backfill siempre crea una versión nueva.'],
      ['bf:params', 'bf:coverage'], [...CONCLUSIONS]),
    q('q12-5', 12, '¿Puede Gold ser detallado y qué distingue a los dos productos entre sí (consumidores, columnas, contrato y limitaciones)?',
      'Comparar los productos de datos de Gold y justificar que Gold se define por su consumo con contrato, no por su nivel de agregación.',
      'Un analista autorizado pide los datos por transacción y un directivo pide el resumen por ciudad; ambos viven en Gold.',
      'Abra «Productos de datos» y alterne entre los dos productos.',
      'Sí. Gold significa «preparado para un consumo concreto». ventas_por_ciudad agrega solo filas aceptadas por ciudad para direccion-comercial y analitica, sin clientes. ventas_detalle publica una fila por transacción aceptada para un consumidor autorizado, con el token seudonimizado del cliente. Ambos salen del mismo Silver y del mismo contrato de consumo, pero cambian consumidores, columnas y limitaciones.',
      'El contrato y el control de acceso, no la agregación, definen un producto de Gold; el detalle exige minimización.',
      ['Creer que Gold siempre es una tabla resumen.', 'Creer que quien lee Gold puede leer también Bronze.'],
      ['prod:card'], ['prod:verdict']),
  ],
};
