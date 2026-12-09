import type { ProfileId } from '../../domain';
import { PROFILE_CAPABILITIES } from '../../domain';
import { scenarioFacts, type ProfileFacts } from '../../state/facts';
import { fmtInt, PROFILE_LABEL, SCHEMA_POLICY_LABEL } from '../format';
import { q, PROFILE_LIMIT, SYNTHETIC_LIMIT, type ChapterModule, type Variant } from './common';

export const CH1_VARIANTS: readonly Variant[] = [
  { id: 's0', label: 'S0 · carga de 8 registros brutos en los tres perfiles', scenario: 'S0-load', focus: 'lakehouse',
    note: 'Los mismos ocho registros brutos, las mismas reglas y la misma consulta en los tres perfiles: cambia dónde y cómo se guardan, no el resultado válido.' },
  { id: 's1', label: 'S1 · evolución de la tabla (E1 a E4)', scenario: 'S1-evolution', focus: 'lakehouse',
    note: 'Cuatro cambios confirmados (insertar, actualizar, eliminar y un cambio atómico de dos operaciones) y la misma consulta tras cada uno, con viaje en el tiempo a la versión 3.' },
  { id: 'lake-governed', label: 'Lake gobernado: ¿un Lake no tiene esquema?', scenario: 'S0-load', focus: 'lake',
    note: 'Desmonta «Lake = sin esquema ni organización»: el Lake aplica las mismas reglas antes de poner los objetos y se lee con un esquema de lectura declarado; lo que no tiene es una frontera atómica de escritura.' },
  { id: 'parquet-not-table', label: 'Parquet no es una tabla transaccional', scenario: 'S1-evolution', focus: 'lake',
    note: 'Desmonta «Parquet = tabla transaccional»: los archivos Parquet del Lake son visibles al listar apenas se ponen, así que un lector que lista a mitad de E4 ve un estado que nunca existió como versión.' },
];

const total = (f: ProfileFacts, label: string): number | null => f.final.find((x) => x.query.label.startsWith(label))?.total ?? null;

/** Texto «Warehouse 280.000 · Lake 280.000 · Lakehouse 280.000» de la consulta cuyo rótulo empieza por `label`. */
function totalsText(s: Readonly<Record<ProfileId, ProfileFacts>>, label: string): string {
  return (['warehouse', 'lake', 'lakehouse'] as const).map((p) => `${PROFILE_LABEL[p]} ${fmtInt(total(s[p], label) ?? 0)}`).join(' · ');
}

const S0 = scenarioFacts('S0-load');
const S1 = scenarioFacts('S1-evolution');
const lakeMid = S1.lake.intermediate.filter((x) => x.verdict.kind === 'divergent');
const MID = lakeMid.at(-1);

export const ch01: ChapterModule = {
  chapter: {
    id: 1, title: 'Fundamentos', experience: 'comparator',
    objective: 'Comparar, con los mismos ocho registros brutos y la misma consulta, qué cambia entre un Warehouse, un Lake y un Lakehouse (bruto, físico, lógico y analítico) y qué no cambia (el resultado válido).',
    guide: '¿Qué distingue de verdad a los tres perfiles si, con los mismos datos, la misma consulta devuelve la misma cifra?',
    intro: 'Un perfil arquitectónico no se define por un icono ni por una definición de diccionario, sino por mecanismos: dónde se guardan los datos, quién declara el esquema, qué archivos forman una tabla, cómo se publica un cambio y qué motor lee. El comparador ejecuta el mismo escenario en los tres perfiles y los muestra en cuatro estratos que no se confunden: bruto (lo que llegó), físico (archivos o segmentos), lógico (las filas que expone la tabla) y analítico (el resultado de una consulta, con el veredicto de un oráculo independiente).',
    prerequisite: 'ETL vs. ELT (orden de la transformación), calidad de datos (reglas y rechazos) y Medallion (capas): aquí se citan, no se reimplementan.',
    variants: CH1_VARIANTS,
    stages: ['comparator'],
    terms: { core: ['file-format', 'table-format'], support: ['data-warehouse', 'data-lake', 'lakehouse', 'technical-catalog', 'query-engine', 'schema-on-write', 'schema-on-read'] },
    conclusion: (f) => {
      const s = f.scenario;
      if (!s) return 'Sin cifras: la variante no ejecuta un escenario de carga.';
      if (f.variant.scenario === 'S0-load') {
        const w = s.warehouse;
        return `Los tres perfiles aplican las mismas reglas: de 8 registros brutos, ${w.valid} son válidos, ${w.rejected} se rechazan y ${w.duplicates} es un duplicado excedente. La suma de ventas es ${totalsText(s, 'total')} COP y todos coinciden con el oráculo independiente: la arquitectura cambia el mecanismo, no el resultado válido. Lo que sí cambia es lo que hay debajo: segmentos gestionados en el Warehouse, objetos visibles al listar en el Lake y archivos más un puntero de versión en el Lakehouse.`;
      }
      const mid = MID ? `En el Lake, un lector que lista a mitad de un trabajo ve ${fmtInt(MID.total ?? 0)} COP: el oráculo lo marca divergente, porque ese estado nunca fue una versión.` : 'El Lake no tuvo lecturas intermedias divergentes.';
      return `Tras E1 a E4 el total vigente es ${totalsText(s, 'E4 · total')} COP en los tres perfiles (la consulta final por ciudad coincide con el oráculo). ${mid} En el Lakehouse y en el Warehouse cada cambio se publica de una vez: no existe un estado intermedio observable.`;
    },
    limitations: [
      PROFILE_LIMIT,
      'Decisión del escenario: una sola tabla de hechos (fact_ventas, grano = una venta) y una dimensión (dim_cliente); las reglas se aplican antes de almacenar en los tres perfiles, porque conservar el bruto o validar al escribir es una política y no una consecuencia del perfil.',
      'El Lake de S1 reescribe archivos en trabajos no atómicos por diseño del escenario (A7): sirve para observar el estado intermedio, no describe a todo Lake (con un formato de tabla encima ya no sería este perfil).',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir si la consulta de ventas por ciudad devolverá lo mismo en los tres perfiles.',
      'Recorra los ocho registros: observe que reglas y rechazos son idénticos y que el bruto se conserva en una zona de aterrizaje en los tres perfiles.',
      'Cambie el perfil conductor y compare el estrato físico: segmentos, objetos sueltos y archivos con versión.',
      'Variante «Lake gobernado»: muestre el esquema de lectura declarado y pregunte qué le falta al Lake para publicar un cambio de forma atómica.',
      'Variante «Parquet no es una tabla»: avance con el Lake hasta E4 y compare la lectura intermedia con las versiones del Lakehouse.',
    ],
  },
  questions: [
    q('q1-1', 1, 'En S0, ¿cuánto suman las ventas válidas y cuánto vende cada ciudad en cada uno de los tres perfiles? ¿Cambia el resultado entre perfiles?',
      'Predecir el resultado de la misma consulta en los tres perfiles.',
      'Los tres perfiles reciben los mismos ocho registros brutos y aplican las mismas reglas antes de almacenar.',
      'Elija la variante S0, avance hasta el final y compare la fila «Analítico» de las tres columnas con el veredicto del oráculo.',
      `La suma es ${totalsText(S0, 'total')} COP y por ciudad ${S0.lakehouse.final[1].rows.map((r) => `${String(r['ciudad'])} ${fmtInt(Number(r['sum(importe)']))}`).join(', ')}: no cambia entre perfiles, y los tres son equivalentes al oráculo.`,
      'El resultado válido depende de los datos y de las reglas, no de la arquitectura; las arquitecturas se distinguen por mecanismos (dónde se guarda, cómo se publica, quién lee), no por la cifra.',
      ['Creer que un Lakehouse o un Warehouse devuelven cifras «más correctas» que un Lake.', 'Creer que cada arquitectura aplica reglas distintas.'],
      ['cmp:logical'], ['cmp:analytic', 'cmp:verdict', 'narrative:result', 'history:results', 'metrics:query'],
      [fmtInt(total(S0.lakehouse, 'total') ?? 0), '175.000']),
    q('q1-2', 1, '¿Cuántos de los ocho registros brutos llegan a la tabla y cuáles quedan fuera? ¿Por qué regla?',
      'Distinguir bruto (llegó) de lógico (publicado) y reconocer qué regla de validación rechaza cada registro.',
      'Un registro disponible en la zona de aterrizaje no está validado ni publicado.',
      'Avance las ocho validaciones y compare el estrato «Bruto» con el «Lógico».',
      `Llegan ${S0.warehouse.valid} de 8. Quedan fuera R05 (importe negativo, R-IMP), R06 (31/11 no existe, R-FEC), R07 (cliente C99 inexistente, R-CLI) y R03 (duplicado de la transacción T002, R-DUP, que conserva a R02 por llegar primero). La evidencia del rechazo se conserva.`,
      'Disponible ≠ validado ≠ publicado: el bruto se conserva, pero solo lo válido forma la tabla; las reglas son las mismas en los tres perfiles.',
      ['Creer que schema-on-write obliga a descartar el dato bruto.', 'Creer que un duplicado se rechaza por la misma regla que un dato inválido.'],
      ['cmp:raw', 'cmp:logical'], ['cmp:raw-status', 'narrative:result', 'narrative:explanation', 'narrative:metrics', 'history:results', 'code:active'],
      ['R-IMP', 'R-FEC', 'R-CLI', 'R-DUP']),
    q('q1-3', 1, 'En S1, durante E4 (actualizar T001 e insertar T009), ¿qué total ve un lector que lista los archivos entre los dos pasos del trabajo en el Lake? ¿Y en el Lakehouse?',
      'Explicar por qué un formato de archivo no es un formato de tabla: la publicación atómica.',
      'E4 cambia dos filas a la vez. En el Lake son dos pasos sobre objetos; en los perfiles con tabla es una sola versión.',
      'Elija la variante «Parquet no es una tabla transaccional», avance con el Lake hasta E4 y mire la lectura intermedia y su veredicto; luego repita con el Lakehouse.',
      `En el Lake, ${MID ? fmtInt(MID.total ?? 0) : '—'} COP, un estado que nunca fue una versión (el oráculo lo marca divergente). En el Lakehouse y en el Warehouse no hay lectura intermedia posible: el puntero de versión se intercambia una sola vez y se lee ${fmtInt(total(S1.lakehouse, 'E3 · total') ?? 0)} (V4) o ${fmtInt(total(S1.lakehouse, 'E4 · total') ?? 0)} (V5), nunca otro valor.`,
      'Parquet describe cómo se guarda UN archivo; qué archivos forman la tabla y cuándo un cambio es visible lo decide el formato de tabla con su commit atómico.',
      ['Creer que usar Parquet garantiza ACID.', 'Creer que todos los Lakehouse tienen las mismas garantías (aquí es un formato educativo).'],
      ['cmp:physical', 'cmp:logical'], ['cmp:analytic', 'cmp:verdict', 'cmp:profiles', 'narrative:result', 'narrative:explanation', 'history:results', 'metrics:query', 'metrics:tx'],
      [fmtInt(MID?.total ?? 0), 'DIVERGENTE', 'diverge']),
    q('q1-4', 1, 'El Lake de S0, ¿carece de esquema? ¿Qué esquema aplica cada perfil y cuándo?',
      'Desmontar «Lake = sin esquema» y distinguir esquema en escritura de esquema en lectura.',
      'El Lake guarda objetos; el motor que los lee necesita saber qué columnas y tipos esperar.',
      'Elija la variante «Lake gobernado», observe el estrato «Lógico» de cada columna y lea la línea de esquema.',
      `Los tres perfiles tienen esquema: el Warehouse lo declara al escribir (${SCHEMA_POLICY_LABEL[PROFILE_CAPABILITIES.warehouse.schemaPolicy]}); el Lake lo aplica al leer con un esquema de lectura declarado y reglas previas (${SCHEMA_POLICY_LABEL[PROFILE_CAPABILITIES.lake.schemaPolicy]}); el Lakehouse lo guarda en metadatos de tabla y además en cada archivo (${SCHEMA_POLICY_LABEL[PROFILE_CAPABILITIES.lakehouse.schemaPolicy]}).`,
      'Schema-on-read no es «sin esquema»: es esquema aplicado más tarde; sin contrato, los errores aparecen al leer. La diferencia con el Lakehouse es de mecanismo, no de existencia del esquema.',
      ['Creer que un Lake es un almacén desorganizado.', 'Creer que schema-on-write y schema-on-read son categorías excluyentes de arquitecturas.'],
      ['cmp:logical', 'cmp:physical'], ['cmp:schema', 'cmp:profiles', 'narrative:explanation', 'metrics:tx'],
      ['schema-on-read', 'schema-on-write']),
  ],
  elementKeys: {
    'cmp:raw': 'Evidencia · estrato bruto: los registros que llegaron (datos)',
    'cmp:raw-status': 'Conclusión · estado de cada registro bruto (válido, rechazado por qué regla, duplicado)',
    'cmp:physical': 'Evidencia · estrato físico: archivos o segmentos y su estado',
    'cmp:logical': 'Evidencia · estrato lógico: filas que expone el perfil',
    'cmp:schema': 'Conclusión · cuándo y dónde aplica el esquema cada perfil',
    'cmp:profiles': 'Conclusión · capacidades declaradas de cada perfil (transacciones, historial, motor, estadísticas)',
    'cmp:analytic': 'Conclusión · resultados de las consultas por perfil',
    'cmp:verdict': 'Conclusión · veredicto del oráculo independiente por consulta',
  },
};
