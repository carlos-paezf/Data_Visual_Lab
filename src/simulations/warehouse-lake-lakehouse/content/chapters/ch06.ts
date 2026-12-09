import { profileFacts } from '../../state/facts';
import { runFor, totalsOf } from '../../state/runs';
import { fmtInt } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type Variant } from './common';

export const CH6_VARIANTS: readonly Variant[] = [
  { id: 'same', label: 'Mismo contenido en CSV, JSON, Avro y Parquet', scenario: 'D6-formats', focus: 'lake', options: { variantId: 'mismo-contenido' },
    note: 'Las mismas 24 filas se guardan en los cuatro formatos y se consultan con el mismo filtro: cambian los bytes simulados que se guardan y que se leen; no cambia el resultado.' },
  { id: 'parquet-lake', label: 'Dos archivos Parquet de un mismo cambio en el Lake', scenario: 'D6-formats', focus: 'lake', options: { variantId: 'parquet-no-tabla' },
    note: 'Desmonta «Parquet = formato de tabla»: el cambio son dos archivos Parquet puestos en dos pasos y el lector que lista entre ambos ve un estado que nunca fue una versión.' },
  { id: 'parquet-table', label: 'El mismo cambio publicado por el formato de tabla', scenario: 'D6-formats', focus: 'lakehouse', options: { variantId: 'parquet-no-tabla' },
    note: 'Contraste: los mismos archivos Parquet, pero publicados en un solo commit del formato de tabla; mientras tanto el lector sigue viendo la versión anterior.' },
];

const SAME = profileFacts(runFor('D6-formats', { profile: 'lake', variantId: 'mismo-contenido' }));
const LAKE = profileFacts(runFor('D6-formats', { profile: 'lake', variantId: 'parquet-no-tabla' }));
const LH = profileFacts(runFor('D6-formats', { profile: 'lakehouse', variantId: 'parquet-no-tabla' }));

export const FORMAT_NAMES = ['CSV', 'JSON', 'Avro', 'Parquet'] as const;
const sizes = SAME.run.steps.filter((s) => s.kind === 'lake-put').map((s) => Number(s.metrics['bytesWritten'] ?? 0));
const reads = SAME.queries.map((x) => totalsOf(x.operators).bytesSimulated);
const bySize = FORMAT_NAMES.map((n, i) => ({ n, b: sizes[i] ?? 0 }));
const byRead = FORMAT_NAMES.map((n, i) => ({ n, b: reads[i] ?? 0 }));
const pairs = (xs: readonly { n: string; b: number }[]): string => xs.map((x) => `${x.n} ${fmtInt(x.b)}`).join(', ');
const minOf = (xs: readonly { n: string; b: number }[]): string => [...xs].sort((a, b) => a.b - b.b)[0]?.n ?? '—';
const maxOf = (xs: readonly { n: string; b: number }[]): string => [...xs].sort((a, b) => b.b - a.b)[0]?.n ?? '—';
const verdictsSame = SAME.final.map((x) => x.verdict.kind);
const sameTotal = ((): number | null => { const rows = SAME.final[0]?.rows ?? []; return rows.length === 0 ? null : rows.reduce((a, r) => a + Object.values(r).reduce<number>((b, v) => b + (typeof v === 'number' ? v : 0), 0), 0); })();
const sameGroups = SAME.final[0]?.rows.length ?? 0;
const mid = LAKE.intermediate[0];
const lakeFinal = LAKE.final.at(-1);
const lhDuring = LH.final.find((x) => x.query.label.startsWith('lector durante'));
const lhFinal = LH.final.at(-1);
const num = (n: number | null | undefined): string => (n === null || n === undefined ? 'no disponible' : fmtInt(n));

export const ch06: ChapterModule = {
  chapter: {
    id: 6, title: 'Formatos', experience: 'run',
    objective: 'Comparar cuatro formatos de archivo con el mismo contenido (qué guardan, cuánto ocupan y cuántos bytes lee la misma consulta) y distinguir un formato de archivo, que describe UN archivo, de un formato de tabla, que decide qué archivos forman una versión.',
    guide: '¿Qué cambia cuando el mismo contenido se guarda en otro formato y qué NO puede resolver ningún formato de archivo por sí solo?',
    intro: 'Un formato de archivo decide cómo se codifican filas y columnas dentro de UN archivo: orientación (filas o columnas), si guarda tipos, si guarda identificadores de campo y si el pie del archivo trae estadísticas por grupo de filas. El explorador compara CSV, JSON, Avro y Parquet con las mismas 24 filas; el inspector abre el pie, los grupos y las columnas de un archivo Parquet. Todos los tamaños y los bytes leídos son SIMULADOS con anchos fijos, no hay codificación binaria ni compresión real. La segunda parte muestra el límite: dos archivos Parquet de un mismo cambio no hacen una versión de tabla.',
    prerequisite: 'Capítulos 1 y 4 (Lake) y 5 (Lakehouse). Conceptos: formato de archivo y formato de tabla.',
    variants: CH6_VARIANTS,
    stages: ['formats', 'parquet'],
    terms: { core: ['file-format', 'file-footer'], support: ['row-group', 'table-format', 'data-skipping', 'independent-reference'] },
    conclusion: (f) => {
      const r = f.run;
      if (!r) return 'Sin cifras: la variante no ejecuta un escenario.';
      if (f.variant.id === 'same') {
        const ok = verdictsSame.every((v) => v === 'equivalent');
        return `Con las mismas 24 filas, el tamaño simulado es ${pairs(bySize)} bytes y la consulta lee ${pairs(byRead)} bytes simulados (menos: ${minOf(byRead)}; más: ${maxOf(byRead)}). El resultado es el mismo en los cuatro formatos (${sameGroups} ciudades, suma ${num(sameTotal)}) y ${ok ? 'todos son equivalentes al oráculo independiente' : 'el oráculo marcó una diferencia'}: el formato cambia el costo, no la respuesta.`;
      }
      if (f.variant.id === 'parquet-lake') {
        const m = r.intermediate[0] ?? mid;
        return `En el Lake los dos archivos Parquet del cambio se ponen uno a uno. El lector que lista entre ambos suma ${num(m?.total)} y el veredicto es ${m?.verdict.kind === 'divergent' ? 'DIVERGENTE' : (m?.verdict.kind ?? 'no disponible')}: ese estado nunca fue una versión. Cuando el trabajo termina el total es ${num(lakeFinal?.total)}. Parquet describe cada archivo; no decide cuándo el cambio es visible.`;
      }
      return `Con el formato de tabla los mismos archivos Parquet se publican en un único commit. Mientras se escriben, el lector suma ${num(lhDuring?.total)} (la versión anterior, ${lhDuring?.verdict.kind === 'equivalent' ? 'equivalente al oráculo' : (lhDuring?.verdict.kind ?? 'no disponible')}) y tras el commit suma ${num(lhFinal?.total)}. Qué archivos forman la tabla lo decide el formato de tabla, no el formato de archivo.`;
    },
    limitations: [
      PROFILE_LIMIT,
      'No hay codificación binaria ni compresión real: los tamaños y los bytes leídos son SIMULADOS con anchos fijos (txn 6 B, ciudad 8 B, importe 8 B, fecha 4 B, pie 32 B) y el sobrecoste de campo de JSON es una regla del escenario, no una medición.',
      'Decisión del escenario: 24 filas sin partición en cuatro grupos de seis filas; la consulta es una sola, tipada, con el mismo filtro para todos los formatos (sin SQL arbitrario).',
      'Un formato de archivo real tiene muchas más opciones (compresión, diccionarios, anidamiento); aquí solo se modelan las que cambian lo que el lector puede hacer: orientación, tipos, identificadores de campo y estadísticas por grupo.',
      'Simplificación del modelo: la cabecera de Avro lleva el esquema y en este módulo se simula con 32 bytes y con identificadores de campo (fieldId); el Avro real identifica los campos por nombre y los renombrados se resuelven con alias. Parquet lleva el pie al final del archivo y Avro la cabecera al principio.',
      'El «formato de tabla» del contraste es el educativo de este módulo: no describe a Iceberg, Delta Lake ni Hudi.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué formato ocupa menos y cuál lee menos bytes con el mismo filtro: no son necesariamente el mismo.',
      'Recorra la tabla comparativa por columnas de propiedades (orientación, tipos, identificador de campo, estadísticas) antes de mostrar los bytes.',
      'Abra el inspector de Parquet: pie de 32 bytes simulados, cuatro grupos de seis filas y estadísticas mínimo, máximo y nulos por columna.',
      'Variante «Dos archivos Parquet»: avance hasta la lectura intermedia y pregunte si el total que se ve alguna vez fue una versión.',
      'Variante de contraste: repita con el formato de tabla y compare qué ve el lector durante la escritura.',
      'Insista en que nada de esto es compresión real: la lección es qué metadatos permite leer cada formato, no cuántos bytes ocuparía un archivo de verdad.',
    ],
  },
  questions: [
    q('q6-1', 6, 'Con las mismas 24 filas, ¿cuántos bytes simulados ocupa el archivo en cada formato y cuál es el menor y el mayor?',
      'Relacionar el tamaño simulado con lo que cada formato guarda (tipos, identificadores, pie, sobrecoste de campo).',
      'Los cuatro archivos contienen exactamente las mismas filas; solo cambia la forma de codificarlas.',
      'Elija la variante «Mismo contenido», avance hasta que los cuatro archivos estén puestos y compare la columna de tamaño simulado de la tabla.',
      `${pairs(bySize)} bytes simulados: el menor es ${minOf(bySize)} y el mayor ${maxOf(bySize)}. JSON paga el nombre del campo en cada fila; Avro guarda tipos y una CABECERA con el esquema; Parquet guarda tipos y un PIE con las estadísticas; en ambos se simulan 32 bytes fijos.`,
      'El tamaño depende de lo que el formato añade (nombres de campo, cabecera, pie), no de las filas, que son las mismas.',
      ['Creer que un formato columnar siempre ocupa menos que uno por filas.', 'Creer que el tamaño simulado es el tamaño real de un archivo comprimido.'],
      ['formats:traits'], ['formats:sizes', 'parquet:chunks', 'metrics:storage', 'code:active', 'narrative:result', 'narrative:metrics', 'narrative:explanation', 'inspector:step', 'history:results'],
      sizes.map((b) => fmtInt(b))),
    q('q6-2', 6, 'Con el mismo filtro, ¿cuántos bytes simulados lee la consulta en cada formato y qué formato lee menos? ¿Por qué?',
      'Distinguir tamaño guardado de bytes leídos: la orientación por columnas y el pie permiten leer solo lo necesario.',
      'La consulta usa solo ciudad e importe; el archivo tiene además txn y fecha.',
      'Con la variante «Mismo contenido», avance hasta la última consulta y compare la columna de bytes leídos con la orientación de cada formato.',
      `${pairs(byRead)} bytes simulados leídos: lee menos ${minOf(byRead)}. Un formato por columnas lee solo las dos columnas que la consulta necesita (más el pie); uno por filas lee la fila entera.`,
      'Leer menos columnas solo ahorra bytes si el formato las guarda por separado y declara dónde empieza cada una.',
      ['Creer que todos los formatos leen lo mismo si el resultado es el mismo.', 'Creer que el formato más pequeño en disco es siempre el que menos lee.'],
      ['formats:traits'], ['formats:read', 'metrics:query', 'code:active', 'narrative:result', 'narrative:metrics', 'narrative:explanation', 'inspector:step', 'history:results'],
      reads.map((b) => fmtInt(b)).filter((t) => !sizes.map((b) => fmtInt(b)).includes(t))),
    q('q6-3', 6, 'La misma consulta sobre los cuatro formatos, ¿devuelve el mismo resultado? ¿Qué dice el oráculo independiente?',
      'Reconocer que el formato cambia el costo de leer y no el resultado correcto.',
      'El oráculo calcula el resultado esperado sobre las filas lógicas, sin leer ningún archivo.',
      'Avance hasta el final de la variante «Mismo contenido» y compare el resultado y el veredicto por formato.',
      `Sí: en los cuatro formatos devuelve ${sameGroups} ciudades con suma ${num(sameTotal)} y el veredicto es ${verdictsSame.every((v) => v === 'equivalent') ? 'equivalente en todos' : 'distinto en alguno'}. Lo que cambia es el costo (bytes leídos), no la respuesta.`,
      'La corrección depende de los datos y del lector, no del formato; el formato afecta el costo y las optimizaciones posibles.',
      ['Creer que un formato «mejor» devuelve datos distintos.', 'Creer que el oráculo depende del formato del archivo.'],
      ['formats:traits'], ['formats:result', 'narrative:result', 'history:results', 'code:active', 'inspector:step'],
      [num(sameTotal)]),
    q('q6-4', 6, 'En el Lake, un cambio se escribe como dos archivos Parquet puestos en dos pasos. ¿Qué total ve un lector que lista entre ambos y fue alguna vez una versión?',
      'Desmontar «Parquet = formato de tabla»: el formato de archivo no define qué archivos forman una versión.',
      'Los archivos Parquet son visibles al listar apenas se ponen; no hay puntero de versión que los agrupe.',
      'Elija la variante «Dos archivos Parquet», avance con el Lake hasta la lectura intermedia y compare su veredicto con el del final.',
      `El lector suma ${num(mid?.total)} y el veredicto es ${mid?.verdict.kind === 'divergent' ? 'DIVERGENTE' : (mid?.verdict.kind ?? 'no disponible')}: ese estado nunca fue una versión. Al terminar el trabajo suma ${num(lakeFinal?.total)}.`,
      'Parquet describe cómo se guarda UN archivo; el cambio sigue siendo dos objetos sueltos y el lector puede verlos a medias.',
      ['Creer que usar Parquet garantiza ACID.', 'Creer que un cambio de dos archivos es atómico porque ambos son Parquet.'],
      ['parquet:footer', 'parquet:groups'], ['formats:result', 'narrative:result', 'narrative:metrics', 'history:results', 'metrics:query', 'code:active', 'inspector:step'],
      [num(mid?.total), 'DIVERGENTE', 'diverge']),
    q('q6-5', 6, 'Con el mismo cambio publicado por el formato de tabla, ¿qué total ve el lector mientras se escriben los archivos y tras el commit?',
      'Contrastar la publicación en un solo commit con los archivos sueltos del Lake.',
      'Los archivos candidatos existen en el almacén, pero ninguna versión los incluye todavía.',
      'Elija la variante de contraste (Lakehouse) y compare la lectura durante la escritura con la lectura tras el commit.',
      `Durante la escritura suma ${num(lhDuring?.total)} (la versión anterior, ${lhDuring?.verdict.kind === 'equivalent' ? 'equivalente al oráculo' : (lhDuring?.verdict.kind ?? 'no disponible')}); tras el commit suma ${num(lhFinal?.total)}. Nunca se ve un valor intermedio porque el puntero de versión se intercambia una sola vez.`,
      'Qué archivos forman la tabla y cuándo un cambio es visible lo decide el formato de tabla con su commit atómico, no el formato del archivo.',
      ['Creer que el formato de tabla reemplaza al formato de archivo.', 'Creer que los archivos candidatos ya forman parte de la tabla.'],
      ['parquet:footer', 'parquet:groups'], ['formats:result', 'narrative:result', 'narrative:metrics', 'history:results', 'metrics:query', 'code:active', 'inspector:step'],
      [num(lhDuring?.total), num(lhFinal?.total)]),
  ],
  elementKeys: {
    'formats:traits': 'Evidencia · propiedades de cada formato (orientación, tipos, identificador de campo, estadísticas por grupo, pie fijo)',
    'formats:sizes': 'Conclusión · tamaño simulado del archivo en cada formato',
    'formats:read': 'Conclusión · bytes simulados leídos por la consulta en cada formato',
    'formats:result': 'Conclusión · resultado y veredicto de la consulta en cada formato',
    'parquet:footer': 'Evidencia · pie del archivo Parquet (versión, filas, grupos, bytes fijos)',
    'parquet:groups': 'Evidencia · grupos de filas del archivo Parquet y sus filas',
    'parquet:stats': 'Conclusión · estadísticas mínimo, máximo y nulos por columna de cada grupo',
    'parquet:chunks': 'Conclusión · bytes simulados de cada fragmento de columna',
  },
};
