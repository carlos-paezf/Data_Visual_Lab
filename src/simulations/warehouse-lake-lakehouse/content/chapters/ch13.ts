import { compactionModel, type CompactionOp } from '../../state/models-e-compact';
import type { ProfileFacts } from '../../state/facts';
import { stateOf } from '../../state/runs';
import { fmtInt } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type TeacherGuide, type Variant } from './common';
import { ANSWER_SURFACES, counter, endMetadata, endPosition, factsOf, money, queryLike, verdictWord } from './da-shared';

const SCENARIO = 'E13-writes';

export const CH13_VARIANTS: readonly Variant[] = [
  { id: 'estrategias', label: 'Estrategias de escritura', scenario: SCENARIO, focus: 'lakehouse', options: { variantId: 'estrategias' },
    note: 'Una tabla particionada por fecha recibe un append, un merge (upsert), un overwrite de una partición y un overwrite de toda la tabla. Enseña qué archivos reemplaza cada estrategia y que ninguna duplica efectos: el oráculo confirma el total tras cada una.' },
  { id: 'cow-vs-mor', label: 'Copy-on-Write frente a Merge-on-Read', scenario: SCENARIO, focus: 'lakehouse', options: { variantId: 'cow-vs-mor' },
    note: 'Tres tablas gemelas reciben el mismo UPDATE y el mismo DELETE: una reescribe los archivos afectados, otra añade archivos de borrado por posición y otra por igualdad de clave. Enseña dónde se paga el trabajo (escritura o lectura) con el mismo resultado lógico.' },
  { id: 'archivos-pequenos', label: 'Archivos pequeños y compactación', scenario: SCENARIO, focus: 'lakehouse', options: { variantId: 'archivos-pequenos' },
    note: 'Cinco appends de una fila dejan una tabla con seis archivos; la compactación los reescribe como una versión nueva con el mismo conjunto lógico. Enseña el efecto en archivos abiertos y que los archivos antiguos siguen disponibles para la versión anterior.' },
  { id: 'fallo-y-limpieza', label: 'Fallo, conflicto y limpieza de huérfanos', scenario: SCENARIO, focus: 'lakehouse', options: { variantId: 'fallo-y-limpieza' },
    note: 'Una compactación falla antes del CAS, otra pierde contra un UPDATE concurrente, y la limpieza de huérfanos respeta una escritura en curso por su umbral de antigüedad. Enseña que mantener la tabla es escribir en ella y que la limpieza no puede borrar lo que alguien aún necesita.' },
];

const EST = factsOf(SCENARIO, 'estrategias', 'lakehouse');
const CVM = factsOf(SCENARIO, 'cow-vs-mor', 'lakehouse');
const PEQ = factsOf(SCENARIO, 'archivos-pequenos', 'lakehouse');
const FAL = factsOf(SCENARIO, 'fallo-y-limpieza', 'lakehouse');

const opsOf = (f: ProfileFacts): readonly CompactionOp[] => compactionModel(stateOf(f.run, endPosition(f))).tables.flatMap((t) => t.ops).sort((a, b) => a.n - b.n);
const modelOf = (f: ProfileFacts) => compactionModel(stateOf(f.run, endPosition(f)));
const opLike = (f: ProfileFacts, text: string): CompactionOp => {
  const hit = opsOf(f).find((o) => o.label.includes(text));
  if (!hit) throw new Error(`operación «${text}» no encontrada en ${f.run.scenarioId}`);
  return hit;
};
const files = (n: number): string => `${fmtInt(n)} ${n === 1 ? 'archivo' : 'archivos'}`;
const q13 = (f: ProfileFacts, text: string) => queryLike(f, text);

/* Estrategias */
const E_PART = opLike(EST, 'overwrite de la partición');
const E_PART_Q = q13(EST, 'V4');
const E_MERGE = opLike(EST, 'merge');
const E_MERGE_Q = q13(EST, 'V3');
const E_TABLE_Q = q13(EST, 'V5');

/* Copy-on-Write frente a Merge-on-Read */
const upd = (t: string) => q13(CVM, `después del UPDATE · ${t}`);
const dlt = (t: string) => q13(CVM, `después del DELETE · ${t}`);
const CVM_OPS = (label: string, kind: string): CompactionOp => {
  const hit = opsOf(CVM).find((o) => o.label.includes(label) && o.kind === kind);
  if (!hit) throw new Error(`operación ${kind} de ${label} no encontrada`);
  return hit;
};
const COW = 'Copy-on-Write';
const MORP = 'Merge-on-Read por posición';
const MORE = 'Merge-on-Read por igualdad de clave';
const U_COW = CVM_OPS(COW, 'update'), U_MORP = CVM_OPS(MORP, 'update'), U_MORE = CVM_OPS(MORE, 'update');
const delRead = (t: string): number => counter(dlt(t).query, 'deleteFilesRead');
const CVM_MODEL = modelOf(CVM);
const activeDeleteOf = (id: string): number => CVM_MODEL.tables.find((t) => t.id === id)?.count.activeDelete ?? 0;

/* Archivos pequeños */
const P_BEFORE = q13(PEQ, 'antes de compactar · total');
const P_AFTER = q13(PEQ, 'después de compactar · total');
const P_OLD = q13(PEQ, 'versión anterior a la compactación');
const P_COMPACT = opLike(PEQ, 'compactación');
const P_MODEL = modelOf(PEQ).tables[0];

/* Fallo y limpieza */
const F_FAIL = opLike(FAL, 'compactación 1');
const F_LOST = opLike(FAL, 'compactación 2 · publicar');
const F_AFTER_FAIL = q13(FAL, 'tras el fallo de la compactación');
const F_AFTER_CONFLICT = q13(FAL, 'tras el conflicto');
const F_AFTER_CLEAN = q13(FAL, 'tras la limpieza');
const F_END = q13(FAL, 'tras la compactación');
const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
const cleanOut = (nth: number) => FAL.run.steps.filter((s) => s.kind === 'maintenance')[nth]?.output ?? {};
const C1_DELETED = num(cleanOut(0)['deleted']), C1_PROTECTED = num(cleanOut(0)['protectedByThreshold']);
const C2_DELETED = num(cleanOut(1)['deleted']), C2_PROTECTED = num(cleanOut(1)['protectedByThreshold']);
const F_COMPACT_OK = opLike(FAL, 'compactación 3');
const F_VERSIONS = (endMetadata(FAL, 'versions') as readonly number[]).length;

const HIDE = [...ANSWER_SURFACES, 'compaction:ops', 'compaction:reads', 'compaction:compare'] as const;

export const CH13_GUIDE: TeacherGuide = {
  minutes: 50,
  prepare: ['Repase los capítulos del commit por intercambio del puntero y de las versiones retenidas: la compactación es una escritura más y se apoya en ambos.', 'Decida qué variante proyectará primero; las cuatro son independientes.'],
  steps: [
    'Estrategias: pida predecir qué archivos reemplaza cada escritura antes de reproducirla, y compare con la tabla de operaciones.',
    'Copy-on-Write frente a Merge-on-Read: pida que cada grupo defienda una estrategia para una tabla con muchas actualizaciones y otra con muchas lecturas.',
    'Archivos pequeños: compare los archivos abiertos antes y después de compactar; abra después la versión anterior y pregunte por qué sus archivos siguen ahí.',
    'Fallo y limpieza: provoque el fallo antes del CAS y pregunte qué ve un lector; después deje que la limpieza intente borrar y observe qué protege el umbral.',
  ],
  discuss: ['¿Por qué ninguna estrategia puede duplicar efectos monetarios aunque escriba archivos distintos?', '¿Cuándo conviene cambiar el costo de escritura por el de lectura, y cuándo compactar?', '¿Qué haría falta para limpiar huérfanos sin ayuda de un umbral de antigüedad?'],
  pitfalls: ['Creer que compactar cambia el resultado de las consultas: solo cambia los archivos.', 'Creer que Merge-on-Read no reescribe nada nunca: la compactación lo hace después.', 'Creer que un huérfano es un archivo corrupto: es un archivo sin versión que lo referencie.', 'Creer que limpiar huérfanos es seguro con cualquier umbral.'],
  assess: ['Que el estudiante explique con un contador de la ejecución dónde pagó el trabajo cada estrategia.', 'Que identifique qué archivos debe conservar la limpieza y por qué.', 'Que distinga fallo antes del CAS (huérfanos) de conflicto (CAS perdido).'],
};

export const ch13: ChapterModule = {
  chapter: {
    id: 13, title: 'Escrituras y compactación', experience: 'run',
    objective: 'Comparar las estrategias de escritura (append, overwrite, merge, Copy-on-Write y Merge-on-Read) por los archivos que escriben y los que las consultas deben leer, y comprobar que la compactación reduce los archivos abiertos sin cambiar el resultado, que puede fallar o perder un conflicto, y que la limpieza de huérfanos no borra lo que una escritura en curso necesita.',
    guide: '¿Dónde paga cada estrategia el trabajo (al escribir o al leer), qué cambia una compactación y qué debe respetar la limpieza de archivos?',
    intro: 'En una tabla con formato de tabla, escribir no es modificar archivos: es publicar una versión nueva. Un append añade archivos; un overwrite reemplaza los de una partición o los de toda la tabla; un merge actualiza por clave y añade lo nuevo. Al actualizar o borrar, Copy-on-Write reescribe los archivos afectados y Merge-on-Read deja los de datos intactos y añade archivos de borrado que cada consulta combina al leer. Con el tiempo, muchas escrituras pequeñas dejan muchos archivos pequeños; la compactación los reescribe como una versión nueva con las mismas filas. Es una escritura más: puede fallar, dejar huérfanos o perder contra otro escritor, y la limpieza de huérfanos solo puede borrar lo que ninguna versión ni escritura en curso necesita.',
    prerequisite: 'Capítulo 5 (Lakehouse: commit atómico) y capítulo 7 (archivos pequeños). Conceptos: Merge-on-Read y compactación.',
    variants: CH13_VARIANTS,
    stages: ['compaction'],
    terms: { core: ['merge-on-read', 'compaction'], support: ['copy-on-write', 'small-files', 'orphan-file', 'compare-and-swap', 'table-format', 'independent-reference'] },
    conclusion: (f) => {
      const r = f.run;
      if (!r) return 'Sin cifras: la variante no ejecuta un escenario.';
      if (f.variant.id === 'estrategias') {
        return `La sobrescritura de la partición fecha=2026-12-03 quita ${files(E_PART.filesRemoved)} y añade ${files(E_PART.filesAdded)}; el merge publica la versión ${fmtInt(E_MERGE.version ?? 0)} con total ${money(E_MERGE_Q.total)} COP y el overwrite de toda la tabla deja ${money(E_TABLE_Q.total)} COP, todos ${verdictWord(E_TABLE_Q.verdict)}. Ninguna estrategia duplicó efectos: cambian los archivos escritos, no el conjunto lógico que el oráculo reconstruye.`;
      }
      if (f.variant.id === 'cow-vs-mor') {
        return `Con el mismo UPDATE, Copy-on-Write escribe ${fmtInt(U_COW.bytesWritten)} bytes SIMULADOS y ningún archivo de borrado, y Merge-on-Read por posición escribe ${fmtInt(U_MORP.bytesWritten)} (${files(U_MORP.deleteFilesAdded)} de borrado); los tres suman ${money(upd(COW).total)} COP. En la lectura posterior al DELETE, Merge-on-Read por posición lee ${fmtInt(delRead(MORP))} archivos de borrado y Copy-on-Write ${fmtInt(delRead(COW))}: el trabajo no desaparece, cambia de lado.`;
      }
      if (f.variant.id === 'archivos-pequenos') {
        return `Antes de compactar la consulta abre ${files(counter(P_BEFORE.query, 'filesOpened'))} y después ${files(counter(P_AFTER.query, 'filesOpened'))}; el total sigue en ${money(P_AFTER.total)} COP, ${verdictWord(P_AFTER.verdict)}. La versión anterior sigue siendo legible (${money(P_OLD.total)} COP, ${files(counter(P_OLD.query, 'filesOpened'))} abiertos) porque sus archivos siguen referenciados: la compactación escribió ${files(P_COMPACT.filesAdded)} nuevo(s) y retiró ${files(P_COMPACT.filesRemoved)} de la versión vigente.`;
      }
      return `La compactación 1 falló antes del CAS: dejó ${files(F_FAIL.orphans)} huérfano(s) y la versión vigente siguió igual (total ${money(F_AFTER_FAIL.total)} COP). La compactación 2 perdió contra un UPDATE concurrente (${F_LOST.reason}). La limpieza con un umbral enorme borró ${fmtInt(C1_DELETED)} y protegió ${fmtInt(C1_PROTECTED)}; con el umbral de la escritura en curso borró ${fmtInt(C2_DELETED)} y protegió ${fmtInt(C2_PROTECTED)}. Al final la escritura en curso publicó y la compactación 3 también (versión ${fmtInt(F_COMPACT_OK.version ?? 0)}, total ${money(F_END.total)} COP).`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Decisión del escenario: el tamaño objetivo de la compactación y el umbral de «archivo pequeño» son parámetros declarados del escenario (bytes SIMULADOS), no valores universales; los tamaños salen de anchos fijos y no hay compresión real.',
      'Decisión del escenario: la limpieza de huérfanos usa el reloj lógico del dominio (un tick por evento) y su umbral es el único mecanismo de protección de una escritura en curso; un sistema real combina varios.',
      'La comparación entre Copy-on-Write y Merge-on-Read usa tablas de cinco filas: las magnitudes absolutas no se extrapolan; lo que se observa es la dirección del costo (escritura frente a lectura).',
      'El escenario no muestra una compactación que empeore la lectura: con estos datos las consultas leen igual o menos tras compactar; mezclar rangos de valores podría perder descarte por estadísticas, y aquí solo se declara.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir cada variante, pida predecir qué archivos escribe y cuáles retira la operación siguiente.',
      'Estrategias: contraste el overwrite de una partición con el de la tabla completa mirando qué archivos conserva cada uno.',
      'Copy-on-Write frente a Merge-on-Read: compare, en la tabla de comparación, bytes escritos con archivos de borrado leídos por la consulta.',
      'Archivos pequeños: reproduzca la consulta antes y después de compactar y observe que el resultado no cambia, solo los archivos abiertos.',
      'Fallo y limpieza: detenga la reproducción ante la escritura en curso y pida decidir qué debe borrar la limpieza.',
      'Cierre recordando que mantener una tabla (compactar, limpiar) es escribir en ella y se rige por las mismas reglas de commit.',
    ],
  },
  guide: CH13_GUIDE,
  questions: [
    q('q13-1', 13, 'En la variante «Estrategias de escritura», la cuarta escritura sobrescribe solo la partición fecha=2026-12-03. ¿Cuántos archivos quita y cuántos añade esa escritura, y qué total devuelve después la consulta según el oráculo?',
      'Reconocer que un overwrite de partición reemplaza solo los archivos de esa partición y que el resultado lógico sigue siendo el que el oráculo reconstruye.',
      'La tabla está particionada por fecha; la partición sobrescrita tenía una venta y las demás no se tocan.',
      'Reproduzca hasta la cuarta escritura, lea la tabla de operaciones y compare con la lista de archivos de la tabla.',
      `Quita ${files(E_PART.filesRemoved)} y añade ${files(E_PART.filesAdded)} (versión ${fmtInt(E_PART.version ?? 0)}); las otras particiones conservan sus archivos. La consulta devuelve ${money(E_PART_Q.total)} COP, ${verdictWord(E_PART_Q.verdict)}.`,
      'Overwrite de partición es una escritura acotada: reemplaza los archivos de su partición y nada más; por eso no pierde ni duplica filas del resto de la tabla.',
      ['Creer que un overwrite siempre reemplaza toda la tabla.', 'Creer que sobrescribir una partición borra los archivos de las demás.'],
      ['compaction:files'], [...HIDE], [money(E_PART_Q.total)]),
    q('q13-2', 13, 'Después del merge (actualiza una venta existente e inserta una nueva), ¿qué total devuelve la consulta y qué dice el oráculo? ¿Se duplicó algún efecto?',
      'Comprobar que el merge (upsert por clave) no duplica efectos monetarios aunque escriba archivos nuevos.',
      'El merge actualiza el importe de una venta que ya existía e inserta otra clave nueva.',
      'Reproduzca hasta la consulta posterior al merge y compare el resultado con la consulta anterior.',
      `El total es ${money(E_MERGE_Q.total)} COP, ${verdictWord(E_MERGE_Q.verdict)}: la venta actualizada cuenta una sola vez (con su importe nuevo) y la insertada se suma. Ningún efecto se duplicó aunque el motor escribió ${files(E_MERGE.filesAdded)} y retiró ${files(E_MERGE.filesRemoved)}.`,
      'La estrategia decide qué archivos se escriben; el conjunto lógico lo define la clave, y por eso el oráculo, que no mira archivos, coincide.',
      ['Creer que actualizar una fila suma el importe nuevo al viejo.', 'Creer que el merge y el append producen el mismo resultado cuando la clave ya existe.'],
      ['compaction:files'], [...HIDE], [money(E_MERGE_Q.total)]),
    q('q13-3', 13, 'Con el mismo UPDATE en las tres tablas, ¿cuántos bytes SIMULADOS escribe Copy-on-Write y cuántos Merge-on-Read por posición? ¿Cuántos archivos de borrado lee la consulta posterior al DELETE en cada una y qué total devuelven?',
      'Ver dónde paga cada estrategia el trabajo: Copy-on-Write al escribir, Merge-on-Read al leer, con el mismo resultado.',
      'Las tres tablas parten de los mismos datos y reciben el mismo UPDATE y el mismo DELETE.',
      'Elija la variante de Copy-on-Write frente a Merge-on-Read y lea la tabla de comparación al final.',
      `Copy-on-Write escribe ${fmtInt(U_COW.bytesWritten)} bytes y Merge-on-Read por posición ${fmtInt(U_MORP.bytesWritten)} (igualdad de clave: ${fmtInt(U_MORE.bytesWritten)}). Tras el DELETE, la consulta lee ${fmtInt(delRead(COW))} archivos de borrado en Copy-on-Write y ${fmtInt(delRead(MORP))} en Merge-on-Read por posición (${fmtInt(activeDeleteOf('fact_mor_pos'))} activos). El total es el mismo en las tres: ${money(dlt(COW).total)} COP, ${verdictWord(dlt(MORP).verdict)}.`,
      'Merge-on-Read evita reescribir los archivos de datos, pero obliga a cada consulta a combinar los archivos de borrado; Copy-on-Write hace lo contrario. El resultado lógico no depende de la estrategia.',
      ['Creer que Merge-on-Read es siempre más barato.', 'Creer que Copy-on-Write produce un resultado distinto al de Merge-on-Read.'],
      ['compaction:files'], [...HIDE], [money(dlt(COW).total)]),
    q('q13-4', 13, 'La tabla de la variante «Archivos pequeños y compactación» tiene seis archivos activos. ¿Cuántos archivos abre la consulta antes y después de compactar, qué total devuelve y puede consultarse todavía la versión anterior?',
      'Medir el efecto de la compactación en archivos abiertos y confirmar que conserva el conjunto lógico y la versión anterior.',
      'Cinco appends de una fila dejaron archivos diminutos; la compactación los reescribe en una versión nueva.',
      'Reproduzca las cinco consultas de la variante y compare las filas de la tabla de lecturas.',
      `Antes abre ${files(counter(P_BEFORE.query, 'filesOpened'))} y después ${files(counter(P_AFTER.query, 'filesOpened'))}; el total es ${money(P_AFTER.total)} COP en ambos casos (${verdictWord(P_AFTER.verdict)}). La versión anterior se sigue leyendo (${money(P_OLD.total)} COP, ${files(counter(P_OLD.query, 'filesOpened'))} abiertos) porque sus archivos siguen referenciados (${fmtInt(P_MODEL.count.retained)} retenidos).`,
      'La compactación solo cambia qué archivos materializan las mismas filas: el resultado no cambia, y los archivos que reemplazó se conservan mientras alguna versión retenida los referencie.',
      ['Creer que compactar borra los archivos antiguos al instante.', 'Creer que compactar modifica los datos.'],
      ['compaction:files'], [...HIDE], [money(P_AFTER.total)]),
    q('q13-5', 13, 'En la variante «Fallo, conflicto y limpieza», la primera compactación falla antes del CAS y la segunda coincide con un UPDATE. ¿Cuántos huérfanos deja el fallo, qué versión sigue vigente tras el conflicto y qué total devuelve la consulta?',
      'Distinguir un fallo antes del CAS (huérfanos, versión vigente intacta) de un conflicto con otro escritor (CAS perdido).',
      'Las dos compactaciones parten de la misma versión; el UPDATE concurrente reescribe uno de los archivos que la segunda compactación reemplazaba.',
      'Reproduzca los pasos de la compactación 1, la lectura posterior, y los pasos de la compactación 2 y su publicación.',
      `El fallo deja ${files(F_FAIL.orphans)} huérfano(s) y la versión vigente no cambia (total ${money(F_AFTER_FAIL.total)} COP). La compactación 2 pierde el CAS: ${F_LOST.reason}; tras el UPDATE concurrente la consulta devuelve ${money(F_AFTER_CONFLICT.total)} COP, ${verdictWord(F_AFTER_CONFLICT.verdict)}.`,
      'Publicar es lo único que cambia la versión vigente: un fallo antes del CAS, o un CAS perdido, solo deja archivos sin referenciar.',
      ['Creer que una compactación fallida deja la tabla a medias.', 'Creer que dos escritores que tocan el mismo archivo pueden publicar los dos.'],
      ['compaction:files'], [...HIDE], [money(F_AFTER_CONFLICT.total), 'ya no es la base']),
    q('q13-6', 13, 'La limpieza de huérfanos se ejecuta dos veces mientras hay una escritura en curso sin publicar. ¿Cuántos archivos borra y cuántos protege cada vez, y puede publicarse después la escritura en curso?',
      'Entender que el umbral de antigüedad protege las escrituras en curso y que la limpieza nunca toca archivos referenciados.',
      'Hay huérfanos de los dos intentos de compactación y, además, archivos candidatos de un append que todavía no publicó.',
      'Avance hasta los dos pasos de mantenimiento y lea el resultado de cada uno; después reproduzca la publicación.',
      `Con un umbral enorme borra ${fmtInt(C1_DELETED)} y protege ${fmtInt(C1_PROTECTED)}; con el umbral de la escritura en curso borra ${fmtInt(C2_DELETED)} y protege ${fmtInt(C2_PROTECTED)}. Los archivos activos y retenidos no se tocan; después la escritura en curso publica y la compactación 3 publica la versión ${fmtInt(F_COMPACT_OK.version ?? 0)}; la tabla conserva ${fmtInt(F_VERSIONS)} versiones y devuelve ${money(F_AFTER_CLEAN.total)} COP antes de la última compactación.`,
      'La limpieza decide por antigüedad: un umbral menor que la edad de una escritura en curso la dejaría sin archivos; por eso el umbral protege lo reciente aunque aún no esté referenciado.',
      ['Creer que cualquier archivo sin versión es basura inmediata.', 'Creer que la limpieza de huérfanos puede borrar archivos de versiones retenidas.'],
      ['compaction:files'], [...HIDE], [money(F_AFTER_CLEAN.total)]),
  ],
  elementKeys: {
    'compaction:files': 'Evidencia · archivos de datos y de borrado de cada tabla (partición, filas, bytes SIMULADOS y estado) con su resumen',
    'compaction:ops': 'Conclusión · operaciones de escritura (archivos añadidos y quitados, archivos de borrado, bytes escritos, resultado y huérfanos)',
    'compaction:reads': 'Conclusión · lecturas: archivos abiertos, archivos de borrado leídos, bytes SIMULADOS leídos, resultado y veredicto',
    'compaction:compare': 'Conclusión · comparación entre estrategias (bytes escritos y archivos de borrado frente a la lectura posterior)',
  },
};
