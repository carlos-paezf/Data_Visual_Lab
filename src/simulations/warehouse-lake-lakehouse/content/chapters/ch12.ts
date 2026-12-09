import type { Run } from '../../domain';
import { profileFacts, type ProfileFacts } from '../../state/facts';
import { readsAt, snapshotModel, type SnapRead } from '../../state/models-e-snap';
import { runFor, stateOf } from '../../state/runs';
import { fmtInt, NOT_AVAILABLE } from '../format';
import { ANSWER_SURFACES } from './da-shared';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type TeacherGuide, type Variant } from './common';

export const CH12_VARIANTS: readonly Variant[] = [
  { id: 'reads', label: 'Leer cada versión de la tabla', scenario: 'E12-versioning', focus: 'lakehouse', options: { variantId: 'lectura-por-version' },
    note: 'La tabla pasa de la versión 1 a la 5 (S1) y cada consulta fija la versión que lee. Enseña que una versión es una instantánea inmutable: leerla no mueve el puntero ni toca el estado vigente.' },
  { id: 'rollback', label: 'Deshacer un cambio publicando una versión nueva', scenario: 'E12-versioning', focus: 'lakehouse', options: { variantId: 'rollback' },
    note: 'El último cambio se considera un error y se restaura el manifiesto de una versión anterior. Desmonta «volver atrás borra lo posterior»: el rollback es una publicación nueva y el historial sigue ahí.' },
  { id: 'retention', label: 'Expirar versiones y limpiar archivos', scenario: 'E12-versioning', focus: 'lakehouse', options: { variantId: 'retencion-expiracion' },
    note: 'Una ventana de retención expira versiones, la limpieza elimina solo los archivos que ninguna versión retenida usa y, al final, se pierde el almacén. Enseña los límites del time travel: acotado por la retención y no es una copia de seguridad.' },
  { id: 'schema-history', label: 'Leer una versión anterior con su esquema', scenario: 'E12-versioning', focus: 'lakehouse', options: { variantId: 'esquema-historico' },
    note: 'Se renombra una columna y se añade otra opcional. Una versión anterior se lee con el esquema con que se escribió: su nombre viejo funciona y el nuevo no existe en ella, mientras que la columna añadida es nula en las filas antiguas.' },
  { id: 'lake', label: 'Intentar leer una versión anterior en un Lake', scenario: 'E12-versioning', focus: 'lake', options: { variantId: 'lake-sin-versiones' },
    note: 'Contraejemplo: sin formato de tabla el Lake solo conoce lo que hay ahora en la carpeta. Pedir una versión anterior no devuelve el estado vigente ni cero: informa que el perfil no conserva historial.' },
];


const run = (variantId: string, profile: 'lakehouse' | 'lake' = 'lakehouse'): ProfileFacts => profileFacts(runFor('E12-versioning', { profile, variantId }));
const RD = run('lectura-por-version');
const RB = run('rollback');
const RT = run('retencion-expiracion');
const RS = run('esquema-historico');
const RL = run('lake-sin-versiones', 'lake');

const endOf = (r: Run) => stateOf(r, r.steps.length);
const num = (n: number | null | undefined): string => (n === null || n === undefined ? NOT_AVAILABLE : fmtInt(n));
const read = (f: ProfileFacts, label: string): SnapRead => {
  const x = readsAt(f.run, f.run.steps.length).find((r) => r.label === label);
  if (!x) throw new Error(`lectura «${label}» no encontrada en ${f.run.scenarioId}`);
  return x;
};
const verdictText = (k: string | undefined): string => (k === 'equivalent' ? 'equivalente al oráculo' : k === 'divergent' ? 'DIVERGENTE del oráculo' : 'no evaluable por el oráculo');
const verdictOfRead = (f: ProfileFacts, label: string): string => verdictText(f.final.find((y) => y.query.label === label)?.verdict.kind);
const stepBy = (f: ProfileFacts, kind: string, operation: string) => f.run.steps.find((s) => s.kind === kind && s.input['operation'] === operation);
const metric = (s: ReturnType<typeof stepBy>, key: string): number | null => (s ? (s.metrics[key] ?? null) : null);
const vname = (id: number | null): string => (id === null ? NOT_AVAILABLE : `V${fmtInt(id)}`);

/* Lectura por versión */
const RD_MODEL = snapshotModel(endOf(RD.run));
const RD_TOTAL = (v: number): number | null => read(RD, `lectura de la versión ${v}`).total;
const RD_CUR = read(RD, 'lectura de la versión vigente');
const RD_V4 = RD_MODEL.versions.find((v) => v.id === 4);
const RD_V5 = RD_MODEL.versions.find((v) => v.id === 5);
const SHARED_4_5 = (RD_V4?.paths ?? []).filter((p) => (RD_V5?.paths ?? []).includes(p)).length;
const RD_STATE_TEXT = [1, 2, 3, 4, 5].map((v) => `V${v} ${num(RD_TOTAL(v))}`).join(', ');

/* Rollback */
const RB_MODEL = snapshotModel(endOf(RB.run));
const RB_NEW = RB_MODEL.versions.find((v) => v.state === 'current');
const RB_TARGET = RB_MODEL.versions.find((v) => v.id === RB_NEW?.restoredFrom);
const RB_SAME_MANIFEST = RB_NEW?.paths !== null && RB_NEW?.paths !== undefined && RB_TARGET?.paths != null && RB_NEW.paths.length === RB_TARGET.paths.length && RB_NEW.paths.every((p) => RB_TARGET.paths?.includes(p));
const RB_BEFORE = read(RB, 'lectura de la versión vigente antes del rollback');
const RB_AFTER = read(RB, 'lectura de la versión vigente tras el rollback');
const RB_V5 = read(RB, 'lectura de la versión 5 tras el rollback');

/* Retención */
const RT_MODEL = snapshotModel(endOf(RT.run));
const RT_BEFORE = read(RT, 'lectura de la versión 2 antes de expirar');
const RT_EXPIRED2 = read(RT, 'lectura de la versión 2 tras expirar');
const RT_V4 = read(RT, 'lectura de la versión 4 tras limpiar los archivos');
const RT_CUR = read(RT, 'lectura de la versión vigente tras limpiar los archivos');
const RT_LOST = read(RT, 'lectura de la versión 5 tras perder el almacén');
const RT_EXPIRE = stepBy(RT, 'maintenance', 'expirar versiones');
const RT_DELETE = stepBy(RT, 'maintenance', 'eliminar archivos de versiones expiradas');
const RT_LOSS = stepBy(RT, 'maintenance', 'perder el almacén (incidente simulado)');
const RT_EXPIRED_IDS = RT_MODEL.versions.filter((v) => v.state === 'expired').map((v) => vname(v.id)).join(', ');
const RT_KEPT_IDS = (() => { const s = snapshotModel(stateOf(RT.run, RT.run.steps.indexOf(RT_DELETE ?? RT.run.steps[0]) + 1)); return s.versions.filter((v) => v.state === 'current' || v.state === 'retained').map((v) => vname(v.id)).join(' y '); })();

/* Esquema histórico */
const RS_MODEL = snapshotModel(endOf(RS.run));
const RS_OLD = read(RS, 'versión 1 por el nombre original «importe»');
const RS_NEW = read(RS, 'versión 1 por el nombre nuevo «monto»');
const RS_CUR = read(RS, 'versión 4 por el nombre vigente «monto»');
const RS_CANAL = read(RS, 'versión vigente por canal');
const RS_CANAL_TEXT = RS_CANAL.resultRows.map((r) => `${r['canal'] === null || r['canal'] === undefined ? 'sin canal (nulo)' : String(r['canal'])} ${num(typeof r['sum(monto)'] === 'number' ? (r['sum(monto)'] as number) : null)}`).join(' y ');
const RS_SCHEMAS = RS_MODEL.schemas.length;

/* Lake */
const RL_CUR = read(RL, 'lectura del estado actual de la carpeta');
const RL_V1 = read(RL, 'lectura de la versión 1');

const GUIDE: TeacherGuide = {
  minutes: 40,
  prepare: ['Recuerde el capítulo 5: una versión se publica con un solo paso atómico sobre el puntero.', 'Decida con qué variante empieza; la de lectura por versión sirve de base para las demás.', 'Tenga a mano la distinción entre versión (metadatos) y archivo (almacén).'],
  steps: ['Variante de lectura: pida predecir el total de la versión 2 antes de ejecutar su consulta.', 'Muestre la matriz de manifiestos: qué archivos comparten dos versiones consecutivas y cuáles cambian.', 'Variante de rollback: haga que el grupo decida cuál versión restaurar y qué número tendrá la nueva.', 'Variante de retención: expire, consulte lo expirado y limpie; observe qué archivos sobreviven y por qué.', 'Cierre con la variante del esquema histórico y con el contraejemplo del Lake.'],
  discuss: ['¿Por qué una versión es inmutable y qué ganan los lectores con ello?', '¿Qué diferencia hay entre expirar una versión y borrar sus archivos?', '¿Cuánto historial necesita conservar su organización y quién decide la ventana de retención?'],
  pitfalls: ['Creer que el rollback borra las versiones posteriores.', 'Creer que una versión expirada devuelve el estado vigente o cero.', 'Creer que time travel sustituye a una copia de seguridad.', 'Creer que una versión anterior se lee con el esquema vigente.'],
  assess: ['Pida que expliquen con la evidencia de la ejecución por qué la consulta a una versión expirada no devuelve ni cero ni el estado vigente.', 'Pida que justifiquen qué archivos puede eliminar la limpieza y cuáles no.', 'Use las preguntas del capítulo en modo evaluación con el candado puesto.'],
};

export const ch12: ChapterModule = {
  chapter: {
    id: 12, title: 'Versionado y time travel', experience: 'run',
    objective: 'Explicar el versionado de una tabla por sus mecanismos y comprobarlo en el motor: cada publicación crea una instantánea inmutable, una consulta puede leer la versión que fija, un rollback publica una versión nueva sin borrar historial, la retención expira versiones y limita el time travel, y una versión anterior se lee con su propio esquema.',
    guide: '¿Qué conserva una tabla versionada, durante cuánto tiempo y qué ocurre cuando se pide una versión que ya no existe, o cuando se pierde el almacén que la guardaba?',
    intro: 'En el perfil Lakehouse cada commit crea una versión nueva con su manifiesto (qué archivos la forman) y mueve un único puntero. Las versiones anteriores siguen ahí, inmutables, mientras la retención las conserve: una consulta que fija una versión lee SU manifiesto, no el estado vigente. El rollback no vuelve el tiempo atrás: publica una versión nueva cuyo manifiesto es el de una anterior. La retención expira versiones (la consulta a una expirada informa «no disponible»), la limpieza elimina solo los archivos que ninguna versión retenida usa y el time travel, al vivir en el mismo almacén, no es una copia de seguridad. Cada versión se lee con el esquema con el que se escribió. En el Lake sin formato de tabla no hay nada de esto.',
    prerequisite: 'Capítulo 5 (Lakehouse), capítulo 8 (metadatos de tabla) y capítulo 10 (transacciones). Conceptos: instantánea de versión y consulta de versiones anteriores.',
    variants: CH12_VARIANTS,
    stages: ['snapshots'],
    terms: { core: ['snapshot', 'time-travel'], support: ['table-metadata', 'table-rollback', 'version-expiration', 'orphan-file', 'field-id'] },
    conclusion: (f) => {
      const r = f.run;
      if (!r) return 'Sin cifras: la variante no ejecuta consultas.';
      switch (f.variant.id) {
        case 'reads':
          return `Cada consulta leyó la versión que fijó: ${RD_STATE_TEXT}; la vigente (${vname(RD_CUR.readVersion)}) devuelve ${num(RD_CUR.total)} COP. Las ${num(RD_MODEL.versions.length)} versiones siguen retenidas y las consultas a versiones anteriores no movieron el puntero. Versiones consecutivas comparten archivos: ${vname(4)} y ${vname(5)} tienen ${num(SHARED_4_5)} en común.`;
        case 'rollback':
          return `Antes del rollback la vigente devolvía ${num(RB_BEFORE.total)} COP. Restaurar el manifiesto de ${vname(RB_NEW?.restoredFrom ?? null)} publicó la versión ${vname(RB_NEW?.id ?? null)} (padre ${vname(RB_NEW?.parent ?? null)}, mismo manifiesto: ${RB_SAME_MANIFEST ? 'sí' : 'no'}): la vigente pasó a ${num(RB_AFTER.total)} COP y la versión 5 sigue legible con ${num(RB_V5.total)} COP. El historial no se borró.`;
        case 'retention':
          return `Con una ventana de ${num(metric(RT_EXPIRE, 'retained'))} versiones expiraron ${RT_EXPIRED_IDS}: la consulta a ${vname(2)} pasó de ${num(RT_BEFORE.total)} COP a «no disponible» (${RT_EXPIRED2.reason ?? 'sin motivo'}), no a cero ni al estado vigente. La limpieza eliminó ${num(metric(RT_DELETE, 'deleted'))} archivos y conservó ${num(metric(RT_DELETE, 'keptReferenced'))} que una versión retenida aún referencia: ${vname(4)} sigue dando ${num(RT_V4.total)} COP. Tras perder el almacén, ${vname(5)} queda «no disponible» (${RT_LOST.reason ?? 'sin motivo'}): el time travel no es una copia de seguridad.`;
        case 'schema-history':
          return `La versión 1 se lee con el esquema con que se escribió: por «importe» suma ${num(RS_OLD.total)} COP (${verdictOfRead(RS, 'versión 1 por el nombre original «importe»')}), pero por «monto» ${RS_NEW.outcome === 'ok' ? 'responde' : 'falla'}: ${RS_NEW.detail ?? 'sin detalle'}. La versión vigente suma ${num(RS_CUR.total)} COP por «monto» y, por canal, ${RS_CANAL_TEXT}: las filas antiguas tienen la columna nueva nula. La tabla pasó por ${num(RS_SCHEMAS)} esquemas.`;
        default:
          return `En el Lake la carpeta suma ${num(RL_CUR.total)} COP ahora, pero la lectura de la versión 1 no está disponible (${RL_V1.reason ?? 'sin motivo'}): el perfil no conserva historial, y no devuelve ni el estado vigente ni cero. ${verdictText(RL_V1.verdict?.kind)}.`;
      }
    },
    limitations: [
      PROFILE_LIMIT,
      'Decisión del escenario: la ventana de retención de la variante de expiración (las dos últimas versiones) y la versión restaurada en el rollback son elecciones didácticas, no valores recomendados.',
      'El reloj es lógico (un tick por evento de dominio) y los bytes son SIMULADOS; no hay copias de seguridad, replicación ni durabilidad física: la pérdida del almacén es un incidente simulado.',
      'No se modela la lectura de una versión por fecha ni etiquetas o ramas de versiones; el formato de tabla es el educativo de este módulo, no Iceberg, Delta Lake ni Hudi.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué total devolverá la consulta a la versión 2 y si moverá el puntero de la tabla.',
      'En la variante de lectura, use la matriz de manifiestos para mostrar qué archivos comparten dos versiones consecutivas y cuáles reescribió el cambio.',
      'En el rollback, pregunte cuántas versiones habrá después y de qué versión será el padre de la nueva.',
      'En la retención, contraste «expirar» (metadatos) con «limpiar» (archivos) y pregunte por qué un archivo viejo puede seguir existiendo.',
      'Cierre la retención con la pérdida del almacén: todas las versiones se pierden juntas porque viven en él.',
      'En el esquema histórico, compare el nombre antiguo y el nuevo sobre la versión 1 y explique por qué no hay contradicción.',
      'Cierre con el Lake: pida el estado de hace un momento y observe que ni siquiera existe como versión.',
    ],
  },
  guide: GUIDE,
  questions: [
    q('q12-1', 12, 'Tras publicar cinco versiones, ¿qué total devuelve la consulta que fija la versión 2 y cuál la que fija la versión 4? ¿Cambia con ellas la versión vigente?',
      'Comprobar que una consulta con versión lee el snapshot que fija, no el estado vigente, y que leerlo no mueve el puntero.',
      'La tabla pasó por V1 (carga) y V2..V5 (E1..E4 de S1); cada consulta del escenario fija una versión distinta.',
      'Elija «Leer cada versión de la tabla» y avance hasta las lecturas; compare la columna «Pidió» con «Leyó».',
      `La versión 2 devuelve ${num(RD_TOTAL(2))} COP y la versión 4 ${num(RD_TOTAL(4))} COP, ambas equivalentes al oráculo. La vigente sigue siendo ${vname(RD_MODEL.counts.current)}: leer una versión anterior no la cambia.`,
      'Cada versión es una instantánea inmutable con su propio manifiesto; el planificador resuelve la versión pedida antes de leer archivos.',
      ['Creer que una consulta siempre lee el estado vigente.', 'Creer que leer una versión anterior la «restaura» o mueve el puntero.'],
      ['snap:schema'], [...ANSWER_SURFACES, 'snap:reads'], [fmtInt(RD_TOTAL(2) ?? 0), fmtInt(RD_TOTAL(4) ?? 0)]),
    q('q12-2', 12, 'Mire el manifiesto de la versión 4 y el de la versión 5: ¿cuántos archivos referencia cada una y cuántos comparten?',
      'Entender que las versiones comparten archivos inmutables y que solo se escriben los que cambian.',
      'El último cambio (E4) actualizó una fila e insertó otra con escritura copia al escribir.',
      'Con la variante de lectura, observe la matriz «Manifiesto de cada versión» en las columnas V4 y V5.',
      `La versión 4 referencia ${num(RD_V4?.paths?.length)} archivos y la 5 ${num(RD_V5?.paths?.length)}; ${num(SHARED_4_5)} son comunes a ambas. Solo se escribió lo que cambió; el resto se reutiliza.`,
      'Los archivos son inmutables: una versión nueva reutiliza los que no cambian y añade o retira referencias en el manifiesto, por eso conservar versiones cuesta menos que copiar la tabla.',
      ['Creer que cada versión es una copia completa de la tabla.', 'Creer que un cambio modifica el archivo existente.'],
      ['snap:schema'], ['snap:manifest', 'snap:files', 'narrative:result', 'narrative:metrics', 'inspector:step', 'history:results', 'metrics:storage'], ['son comunes a ambas', 'se reutiliza']),
    q('q12-3', 12, 'Tras restaurar una versión anterior, ¿qué total devuelve la vigente, sigue siendo legible la versión 5 y qué versión nueva se creó (número y padre)?',
      'Distinguir el rollback (publicar una versión nueva con un manifiesto anterior) de borrar historial.',
      'El último cambio se consideró un error y se decidió restaurar el manifiesto de la versión 4.',
      'Elija «Deshacer un cambio publicando una versión nueva» y compare la línea de versiones y las lecturas antes y después.',
      `La vigente pasa de ${num(RB_BEFORE.total)} a ${num(RB_AFTER.total)} COP y la versión 5 sigue devolviendo ${num(RB_V5.total)} COP. Se creó ${vname(RB_NEW?.id ?? null)} con padre ${vname(RB_NEW?.parent ?? null)} y el manifiesto de ${vname(RB_NEW?.restoredFrom ?? null)}.`,
      'El rollback es una publicación más (cambia el puntero hacia una versión nueva): nada se borra, el cambio «erróneo» sigue consultable y auditable.',
      ['Creer que el rollback elimina las versiones posteriores a la restaurada.', 'Creer que el rollback reutiliza el número de la versión restaurada.'],
      ['snap:schema'], [...ANSWER_SURFACES, 'snap:reads', 'snap:timeline', 'snap:manifest'], [fmtInt(RB_AFTER.total ?? 0), fmtInt(RB_V5.total ?? 0)]),
    q('q12-4', 12, 'Con una ventana que conserva solo las dos últimas versiones, ¿qué devuelve la consulta a la versión 2 y cuántos archivos elimina la limpieza?',
      'Entender que la retención acota el time travel y que la limpieza solo elimina archivos que ninguna versión retenida referencia.',
      'Se expiran las versiones anteriores a la ventana y después se eliminan los archivos de las expiradas.',
      'Elija «Expirar versiones y limpiar archivos» y avance hasta las lecturas posteriores a la expiración y a la limpieza.',
      `La lectura de ${vname(2)} pasa de ${num(RT_BEFORE.total)} COP a «no disponible» (${RT_EXPIRED2.detail ?? 'sin detalle'}): no es cero ni el estado vigente. Expiraron ${RT_EXPIRED_IDS} y quedaron ${RT_KEPT_IDS}. La limpieza eliminó ${num(metric(RT_DELETE, 'deleted'))} archivos y conservó ${num(metric(RT_DELETE, 'keptReferenced'))} porque una versión retenida los referencia; ${vname(4)} sigue dando ${num(RT_V4.total)} COP y la vigente ${num(RT_CUR.total)} COP.`,
      'Expirar solo toca metadatos y limpiar solo borra lo que nadie retenido necesita: así se acota el historial sin romper las versiones que se conservan.',
      ['Creer que una versión expirada devuelve el estado vigente.', 'Creer que «no disponible» es lo mismo que cero filas.', 'Creer que expirar borra al instante todos sus archivos.'],
      ['snap:schema'], [...ANSWER_SURFACES, 'snap:reads', 'snap:timeline', 'snap:files', 'metrics:storage'], [RT_EXPIRED2.detail ?? 'expiró por retención', fmtInt(RT_V4.total ?? 0)]),
    q('q12-5', 12, 'Si el almacén se pierde, ¿qué devuelve la consulta a la versión 5 y qué quedó de las versiones retenidas?',
      'Aceptar que time travel no es una copia de seguridad: las versiones viven en el mismo almacén que los datos.',
      'Después de limpiar, un incidente simulado destruye el almacén de la tabla.',
      'En la variante de retención, avance hasta el paso final y compare la línea de versiones con la lectura de la versión 5.',
      `La versión 5 queda «no disponible» (${RT_LOST.detail ?? 'sin detalle'}); se perdieron ${num(metric(RT_LOSS, 'filesRemoved'))} archivos y las ${num(RT_MODEL.counts.lost)} versiones que seguían retenidas.`,
      'Retener versiones protege contra errores lógicos (un cambio malo), no contra la pérdida del medio: para eso hace falta una copia en otra ubicación.',
      ['Creer que time travel sirve de copia de seguridad.', 'Creer que los metadatos sobreviven aunque se pierdan los archivos.'],
      ['snap:schema'], [...ANSWER_SURFACES, 'snap:reads', 'snap:timeline', 'snap:files', 'metrics:storage'], [RT_LOST.detail ?? 'el almacén se perdió', 'almacén se perdió']),
    q('q12-6', 12, 'Después de renombrar «importe» a «monto» y añadir la columna «canal», ¿qué devuelve la lectura de la versión 1 por «importe» y por «monto»? ¿Y la vigente por canal?',
      'Comprobar que una versión anterior se lee con el esquema con que se escribió y que una columna añadida es nula en las filas antiguas.',
      'La tabla pasó por tres esquemas: el original, el del renombrado y el de la columna nueva.',
      'Elija «Leer una versión anterior con su esquema» y compare las lecturas de la versión 1 con la de la versión vigente.',
      `Por «importe» suma ${num(RS_OLD.total)} COP (${verdictOfRead(RS, 'versión 1 por el nombre original «importe»')}); por «monto» falla: ${RS_NEW.detail ?? 'sin detalle'}. La vigente por canal da ${RS_CANAL_TEXT}.`,
      'El esquema forma parte de cada versión: el identificador de campo enlaza los nombres antiguos y nuevos, pero una versión sigue exponiendo el nombre que tenía.',
      ['Creer que el nombre nuevo se aplica a todas las versiones.', 'Creer que una columna añadida reescribe los archivos antiguos con valores.'],
      ['snap:schema'], [...ANSWER_SURFACES, 'snap:reads'], [RS_NEW.detail ?? 'no existe', fmtInt(RS_OLD.total ?? 0)]),
    q('q12-7', 12, 'En un Lake sin formato de tabla, ¿qué devuelve la lectura de la «versión 1» y por qué no puede devolver el estado anterior?',
      'Reconocer que el historial de versiones lo aporta el formato de tabla, no el almacenamiento.',
      'La carpeta recibió una carga y dos trabajos de escritura que reescribieron archivos.',
      'Elija «Intentar leer una versión anterior en un Lake» y avance hasta la última consulta.',
      `No está disponible (${RL_V1.detail ?? 'sin detalle'}); no devuelve el estado vigente (${num(RL_CUR.total)} COP) ni cero. Sin versiones ni manifiestos, lo anterior ya no existe.`,
      'Un almacén de objetos guarda archivos; las versiones, el puntero y el historial son metadatos de un formato de tabla.',
      ['Creer que el almacenamiento de objetos conserva versiones de las tablas.', 'Creer que el Lake devuelve el estado vigente cuando se le pide una versión.'],
      ['snap:schema'], [...ANSWER_SURFACES, 'snap:reads', 'snap:timeline', 'metrics:tx'], [RL_V1.detail ?? 'no conserva historial', 'no conserva historial']),
  ],
  elementKeys: {
    'snap:timeline': 'Conclusión · línea de versiones (estado, operación, padre, esquema y filas de cada versión)',
    'snap:reads': 'Conclusión · lecturas por versión (versión pedida, versión leída, resultado y veredicto)',
    'snap:files': 'Conclusión · archivos del almacén y su estado (activo, retenido, obsoleto, eliminado o perdido)',
    'snap:manifest': 'Conclusión · matriz de manifiestos (qué archivos referencia cada versión)',
    'snap:schema': 'Evidencia · esquemas de la tabla por identificador de campo',
  },
};
