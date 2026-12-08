import { scenarioV3 } from '../../domain/scenarios';
import { applyRetention } from '../../domain/versions';
import { q, type ChapterModule, SYNTHETIC_LIMIT } from './common';

const CONCLUSIONS = ['ver:verdict', 'history:results', 'metrics:gates'] as const;

/** v3 (tres versiones publicadas) con una retención simulada: la ejecución es la misma, el lago conserva menos contenido. */
const withRetention = (keepLast: number) => () => { const r = scenarioV3(); return { state: applyRetention(r.state, keepLast), run: r.run }; };

export const ch11: ChapterModule = {
  chapter: {
    id: 11, title: 'Versionado y Time Travel', status: 'available', node: 'gold', segment: ['gold', 'publish'],
    objective: 'Comparar versiones del producto (entradas, registros, indicadores y linaje), consultar @1 (280.000), @2 (400.000) y @3 (420.000) sin alterar nada y distinguir consulta histórica, retroceso pedagógico, restauración, reprocesamiento y rollback.',
    guide: '¿Qué versión estoy viendo, de qué entradas sale y qué operación puedo aplicar sobre ella sin dañar lo ya publicado?',
    intro: 'Cada publicación tiene un manifiesto: las versiones de Bronze, catálogo, Silver, reglas y contratos que la produjeron, sus registros contribuyentes y cuatro tiempos (del dato, de ingestión, de procesamiento y de publicación). Principio general: una versión publicada es inmutable. Decisión del escenario: los candidatos fallidos o bloqueados consumen su número de versión y las versiones no se borran ni se renumeran; las versiones disponibles dependen de la retención simulada. Las operaciones se calculan sobre una copia del lago: el retroceso de la animación solo reconstruye lo que se mostraba y no toca el lago.',
    variants: [
      { id: 'base', label: 'Tres versiones publicadas (@1, @2 y @3)', note: 'El lago conserva el contenido de todas las versiones.', scenarioId: 'v3' },
      { id: 'retention-2', label: 'Retención de las dos últimas versiones', note: 'Con keepLast = 2 el contenido de @1 se purga; su manifiesto se conserva.', scenarioId: 'ch11-retention-2' },
      { id: 'retention-1', label: 'Retención de la última versión', note: 'Con keepLast = 1 solo la vigente conserva contenido.', scenarioId: 'ch11-retention-1' },
      { id: 'failed', label: 'Candidato fallido entre dos versiones publicadas', note: 'El reproceso falló al publicar (@2) y el reintento publicó después (@3).', scenarioId: 'publish-recovery' },
    ],
    stage: 'ver-compare', stages: ['ver-compare', 'ver-actions', 'ver-times', 'ver-code'],
    conclusion: 'Una versión publicada es inmutable: consultar @1 (280.000), @2 (400.000) o @3 (420.000) es una lectura que no cambia nada, mientras que la restauración crea una versión nueva y el rollback mueve el puntero de publicación. La retención decide qué contenido se conserva y no qué versiones existen: una versión purgada conserva su manifiesto y sus indicadores quedan «no disponibles», nunca en cero.',
    limitations: [
      'Decisión del escenario: las versiones @n son manifiestos propios del simulador, y un candidato fallido o bloqueado consume su número, de modo que las versiones no se renumeran. En motores reales el número o la instantánea lo asigna el motor y la sintaxis de Time Travel cambia.',
      'Límite de los motores reales: la ventana consultable está acotada por la retención y por la limpieza de archivos antiguos; pasada esa ventana una versión ya no se puede consultar aunque su metadato exista. Time Travel no sustituye a una copia de respaldo.',
      'Los tiempos de ingestión, procesamiento y publicación son instantes simulados (minutos desde el inicio del escenario) y no relojes reales; el simulador publica en el mismo instante en que procesa. El tiempo del dato es el de la venta, y la fecha de R06 en @2 procede de una corrección, no del origen.',
      'La retención y las operaciones de consulta, restauración y rollback se calculan sobre una copia del lago: no modifican el lago que se muestra.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Empiece por el comparador con @2 y @3: dependencias iguales salvo Bronze y Silver, un registro añadido (R09) y el total de 400.000 a 420.000.',
      'En «Consultar y restaurar» muestre que la consulta histórica y el retroceso de la animación no modifican el lago, y que restauración y rollback sí lo hacen, de forma distinta.',
      'Abra la retención de la última versión: el contenido de @1 desaparece pero su manifiesto permanece; los indicadores quedan «no disponibles», nunca en cero.',
      'Con el candidato fallido, pida que prediga el número de la versión publicada tras el reintento antes de abrir el comparador.',
      'Limitación: las versiones @n son manifiestos propios del simulador; en Delta Lake o Iceberg el número de versión lo asigna el motor y la sintaxis de Time Travel difiere.',
      'Límite de los motores reales: Time Travel solo alcanza las versiones que la retención y la limpieza de archivos no hayan eliminado, y no sustituye a una copia de respaldo. Los tiempos del simulador son instantes simulados.',
    ],
  },
  scenarios: {
    'ch11-retention-2': { label: 'v3 con retención simulada de las dos últimas versiones', accepts: [], run: withRetention(2) },
    'ch11-retention-1': { label: 'v3 con retención simulada de la última versión', accepts: [], run: withRetention(1) },
  },
  elementKeys: {
    'ver:compare': 'Evidencia · catálogo de versiones y comparador (dependencias del manifiesto, registros agregados, modificados y excluidos, indicadores y linaje)',
    'ver:retention': 'Evidencia · contenido disponible o purgado de cada versión según la retención',
    'ver:actions': 'Evidencia · efecto medido de cada operación (versiones, puntero de publicación, acción registrada y línea de tiempo)',
    'ver:times': 'Evidencia · tiempos del dato, de ingestión, de procesamiento y de publicación; versiones de dataset y de contrato',
    'ver:verdict': 'Conclusión · textos que interpretan las operaciones, los tiempos y la numeración de versiones',
  },
  questions: [
    q('q11-1', 11, '¿Qué operación usa para dar la cifra «según @1», qué devuelve y qué cambia en el lago?',
      'Distinguir una consulta histórica (solo lectura) de una operación que modifica el lago y comprobar que la versión vigente no cambia.',
      'La versión @3 (420.000) es la vigente. Un auditor pide la cifra «según @1» para reconstruir un informe anterior.',
      'En «Consultar y restaurar» elija @1 como versión objetivo y lea la fila de consulta histórica; compare @1 y @3 en el comparador.',
      'Una consulta histórica (Time Travel) de ventas_por_ciudad@1: devuelve 280.000 y no cambia nada. El número de versiones y el puntero vigente (@3) son los mismos antes y después. No es una restauración (que crearía una versión nueva) ni un rollback (que movería el puntero).',
      'Consultar el pasado es una lectura: la versión publicada es inmutable, por eso se puede consultar sin riesgo para los consumidores.',
      ['Creer que consultar @1 hace que los consumidores vean @1.', 'Creer que Time Travel es lo mismo que restaurar.'],
      ['ver:compare', 'ver:actions', 'ver:retention'], [...CONCLUSIONS]),
    q('q11-2', 11, 'Compare rollback y restauración hacia @2: ¿cuántas versiones existen después, cuál es la vigente y qué deja registrado cada operación?',
      'Contrastar rollback y restauración por su efecto sobre el número de versiones, el puntero de publicación y el registro de acciones.',
      'La cifra de @3 resulta cuestionable y se decide que los consumidores vuelvan a ver el contenido de @2 mientras se investiga.',
      'En «Consultar y restaurar» elija @2 como versión objetivo y lea las filas Restauración y Rollback y las líneas de tiempo.',
      'Rollback: el puntero pasa a @2 y no se crea ninguna versión (siguen tres); queda una acción registrada con responsable y motivo y @3 queda sustituida, no borrada. Restauración: se crea la versión @4 con el contenido de @2, que pasa a ser la vigente (cuatro versiones); @2 no se toca y el manifiesto de @4 declara de qué versión se copió. Rollback sirve para volver rápido a lo ya publicado; restauración, para que la decisión quede como una versión nueva en el historial.',
      'Las dos operaciones cambian lo que ven los consumidores, pero solo una cambia el historial de versiones; por eso ambas exigen responsable y motivo.',
      ['Creer que el rollback borra la versión @3.', 'Creer que la restauración modifica @2.'],
      ['ver:actions'], [...CONCLUSIONS]),
    q('q11-3', 11, 'Con la retención de la última versión, un auditor pide el total de @1 y su linaje. ¿Qué puede responder el sistema y qué ya no?',
      'Explicar qué conserva y qué pierde una versión purgada y por qué su indicador no se muestra como cero.',
      'Se aplica una retención que conserva solo la última versión (keepLast = 1) y se pide el total y el linaje de @1.',
      'Abra la variante «Retención de la última versión», compare @1 con @3 en el comparador y lea la columna Contenido.',
      'Puede responder con el manifiesto de @1 (entradas, reglas, contratos, registros contribuyentes y tiempos), pero su contenido está purgado: el total y los indicadores aparecen «no disponibles» con su motivo, nunca 0, y el linaje solo se reconstruye desde el manifiesto, sin camino confirmado hasta Bronze. La versión vigente nunca se purga, y una versión purgada no se puede restaurar ni servir en un rollback.',
      'La retención decide qué contenido se conserva, no qué versiones existen: la identidad y el manifiesto permanecen para auditar.',
      ['Creer que una versión purgada desaparece del catálogo.', 'Creer que un indicador sin contenido vale cero.'],
      ['ver:retention', 'ver:compare'], [...CONCLUSIONS]),
    q('q11-4', 11, 'Para @2, ¿cuándo ocurrieron las ventas, desde cuándo las ven los consumidores y qué versión de contrato y de dataset se aplicó?',
      'Leer en el manifiesto los cuatro tiempos y separar la versión de dataset de la versión de contrato.',
      'Un consumidor pregunta por la procedencia de la versión @2 del producto.',
      'En la vista «Tiempos y versiones» elija @2 y lea las dos tablas.',
      'Las ventas ocurrieron en el rango del tiempo del dato (del 2026-11-30 al 2026-12-03, porque la corrección COR-001 mueve R06 al 30 de noviembre). Los consumidores la ven desde el tiempo de publicación, que en el simulador coincide con el de procesamiento y es posterior al de ingestión (son instantes simulados, no relojes reales). La versión de contrato es la 1.0, mientras que las versiones de dataset son Bronze@2, catálogo cat-v2 y Silver@2: son ejes distintos y pueden cambiar de forma independiente.',
      'Los tiempos del sistema (ingestión, procesamiento y publicación) no dicen cuándo ocurrió la venta, y reprocesar datos no cambia el contrato.',
      ['Creer que la fecha de publicación es la fecha de la venta.', 'Creer que una versión nueva de dataset implica un contrato nuevo.'],
      ['ver:times'], [...CONCLUSIONS]),
    q('q11-5', 11, 'Tras un fallo de publicación y un reintento exitoso, ¿qué número tiene la versión publicada y por qué no es la @2?',
      'Explicar que un candidato fallido consume su número de versión y que las versiones no se renumeran.',
      'El reproceso falló al publicar (candidato @2 fallido, vigente @1) y el reintento publicó después.',
      'Abra la variante «Candidato fallido entre dos versiones publicadas» y lea el catálogo de versiones.',
      'La @3. El candidato fallido ya consumió el número @2 (queda como versión fallida, sin contenido y con indicadores no disponibles, nunca 0) y las versiones no se borran ni se renumeran. Mientras tanto los consumidores siguieron viendo la @1; el reintento reanudó desde el checkpoint y publicó la @3 con 400.000. Es una decisión normativa del simulador, no una ley de todos los motores.',
      'Una numeración que nunca reutiliza números mantiene la trazabilidad: cada intento deja huella.',
      ['Creer que un candidato fallido no deja versión.', 'Creer que la versión @2 vuelve a ocuparse en el reintento.'],
      ['ver:compare', 'ver:actions'], [...CONCLUSIONS]),
  ],
};
