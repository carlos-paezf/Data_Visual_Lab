import { engineModel, type EngineModel } from '../../state/model';
import { fichaModel, type FichaModel } from '../../state/models/catalog';
import { defineScript, runScript } from '../../state/script';
import { FICTITIOUS_LIMIT, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { ENGINE_REVEALS, REQUEST_EVIDENCE } from './ch02.shared';
import { list, plural } from '../format';

/**
 * Capítulo 3 · Catálogo y metadatos (agente D1, Incremento D). Casos de la matriz: M22 (consulta sin estadísticas), M22b (estadísticas
 * de columnas no sensibles) y M23 (estadísticas que delatan un grupo pequeño). Todas las cifras salen de la ejecución.
 */
export const CH3_SCRIPT = defineScript({ cases: ['M22', 'M22b', 'M23'] });

export const CH3_VARIANTS: readonly Variant[] = [
  { id: 'm22', label: 'M22 · Consulta del catálogo con estadísticas ocultas', scenario: 'ch3', request: 'M22',
    note: 'El catálogo describe la estructura del activo pero oculta las estadísticas: enseña que la ficha (metadatos técnicos, de negocio y operativos) es útil sin entregar ningún valor.' },
  { id: 'm22b', label: 'M22b · Estadísticas de columnas poco sensibles', scenario: 'ch3', request: 'M22b',
    note: 'Aquí el catálogo sí muestra estadísticas, pero de columnas poco sensibles: enseña que el catálogo puede ser generoso donde el riesgo es bajo.' },
  { id: 'm23', label: 'M23 · Estadísticas que delatan un grupo pequeño', scenario: 'ch3', request: 'M23',
    note: 'Las estadísticas del catálogo incluyen el mínimo de una columna de conteos: enseña que los metadatos también pueden revelar información (un grupo menor que el umbral) aunque no se lea ninguna fila.' },
];

const run = runScript(CH3_SCRIPT);
const E = { m22: engineModel(run, 'M22'), m22b: engineModel(run, 'M22b'), m23: engineModel(run, 'M23') } as const;
const F = { m22: fichaModel(run, 'M22')!, m22b: fichaModel(run, 'M22b')!, m23: fichaModel(run, 'M23')! } as const;

const principal = (m: EngineModel): string => m.decision.reasons[0]?.code ?? 'sin razón';
const shown = (f: FichaModel): string[] => f.columns.filter((c) => c.stats).map((c) => c.id);

export const ch03: ChapterModule = {
  script: CH3_SCRIPT,
  chapter: {
    id: 3, title: 'Catálogo y metadatos', opens: 'end',
    objective: 'Leer la ficha de un activo (metadatos técnicos, de negocio y operativos) y reconocer qué revelan las estadísticas que el catálogo publica.',
    guide: '¿Qué dice el catálogo del activo y qué información deja ver sin leer ninguna fila?',
    intro: 'El catálogo es el inventario de los datos: para cada activo guarda metadatos técnicos (capa, columnas, tipos, de dónde se deriva), de negocio (Owner, Steward, Custodian, qué columnas son personales o cuasi-identificadoras) y operativos (calidad, retención, cuántas columnas muestran estadísticas). Parece inofensivo porque no entrega filas, pero las estadísticas (valores distintos, rango, ejemplos) también informan: un mínimo pequeño en una columna de conteos delata un grupo reducido. La vista muestra la ficha con tres tarjetas y marca lo que cada estadística revela; la decisión de publicarlas es del motor de políticas. Las políticas y los datos del simulador son ficticios y sintéticos.',
    prerequisite: 'Medallion (capas Bronze, Silver y Gold) y Data Lineage (de qué activo se deriva cada uno).',
    variants: CH3_VARIANTS,
    stages: ['catalog', 'engine'],
    terms: { core: ['quasi-identifier', 'metadata'], support: ['metadata-catalog', 'data-classification'] },
    conclusion: ({ facts: m, variant }) => {
      const f = fichaModel(run, variant.request)!;
      const s = shown(f);
      const stats = s.length === 0 ? 'no muestra estadísticas de ninguna columna' : `muestra estadísticas de ${plural(s.length, 'columna', 'columnas')} (${list(s)})`;
      const rev = f.reveals.length === 0 ? 'sin revelaciones adicionales' : `${plural(f.reveals.length, 'revelación', 'revelaciones')}: ${f.reveals.map((r) => r.column === '*' ? 'estructura sin valores' : r.column).join(', ')}`;
      return `${m.request.id}: la ficha de ${f.asset} ${stats}; ${rev}. El motor decidió «${m.decision.label}» (razón principal: ${principal(m)}) y el registro ${m.evidence.id} deja la evidencia. Los metadatos no son neutros: lo que el catálogo publica es también una forma de entregar información.`;
    },
    limitations: [
      'La ficha muestra las estadísticas que el motor decidió publicar para esta consulta; no calcula nuevas estadísticas.',
      'Las notas sobre lo que revelan (cuasi-identificadores, mínimos por debajo del umbral) son lecturas didácticas derivadas de las etiquetas y de las estadísticas, no un análisis de riesgo de reidentificación.',
      FICTITIOUS_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Pida a cada grupo que prediga qué columnas mostrarían estadísticas antes de abrir cada variante.',
      'M22: la ficha completa con estadísticas ocultas. Use las tres tarjetas para repasar los tipos de metadatos.',
      'M22b frente a M23: ambas publican estadísticas; solo M23 delata un grupo pequeño con el mínimo de un conteo.',
      'Cierre: los metadatos son datos; publicar estadísticas es una decisión de gobernanza.',
    ],
  },
  guide: {
    minutes: 15,
    prepare: ['Abra el capítulo con la vista «Catálogo»: la pestaña «Ficha del activo» muestra las tres tarjetas de metadatos.', 'Tenga a mano la vista «Motor de políticas» para contrastar la ficha con la decisión del motor.', 'Recuerde que los activos, las políticas y los datos son ficticios.'],
    steps: [
      'Pregunta inicial: «si no puedo leer ninguna fila, ¿qué puedo saber del dato?». Deje que el grupo enumere.',
      'Abra M22 y recorra las tres tarjetas: técnicos, de negocio y operativos. Pida clasificar cada campo.',
      'Abra M22b: ¿qué columnas muestran estadísticas y por qué son poco sensibles?',
      'Abra M23: pida localizar la columna de conteos y su mínimo; compárelo con el umbral de grupo pequeño.',
      'Cierre: el catálogo también necesita política.',
    ],
    discuss: ['¿Qué metadatos de negocio ayudan a decidir quién aprueba un acceso?', '¿Por qué un cuasi-identificador no identifica solo pero sí en combinación?', '¿Qué estadística omitiría usted del catálogo y por qué?'],
    pitfalls: ['Creer que los metadatos nunca son sensibles.', 'Confundir un cuasi-identificador con un identificador directo.', 'Creer que ocultar las filas basta para proteger a los titulares.'],
    assess: ['El estudiante clasifica un campo de la ficha como técnico, de negocio u operativo.', 'Explica por qué un mínimo pequeño en un conteo revela un grupo reducido.'],
  },
  questions: [
    q('q3-1', 3, 'En {{v:m22}}, el catálogo describe el activo pero no muestra estadísticas. ¿Qué decide el motor y qué tipos de metadatos sí aparecen en la ficha?',
      'Distinguir metadatos técnicos, de negocio y operativos y ver que la ficha es útil sin valores.',
      'La analista consulta el catálogo de un activo con datos personales. El catálogo guarda mucha información sobre el activo además de sus filas.',
      'Abra {{v:m22}} en la vista «Catálogo»: lea las tres tarjetas y la columna de estadísticas.',
      `El motor decidió «${E.m22.decision.label}» (razón principal: ${principal(E.m22)}). La ficha de ${F.m22.asset} muestra metadatos técnicos (capa ${F.m22.technical.layer}, ${plural(F.m22.technical.columns, 'columna', 'columnas')}), de negocio (Owner ${F.m22.business.owner}, Steward ${F.m22.business.steward}, Custodian ${F.m22.business.custodian}) y operativos (calidad ${F.m22.operational.quality}); ${F.m22.operational.statsShown} de ${F.m22.columns.length} columnas muestran estadísticas.`,
      'El catálogo describe cómo es y quién responde de un activo sin entregar sus valores. Es la base para decidir accesos con criterio.',
      ['Creer que el catálogo solo guarda nombres de columnas.', 'Creer que sin estadísticas la ficha no sirve para gobernar.'],
      [...REQUEST_EVIDENCE, 'catalog:ficha'],
      [...ENGINE_REVEALS, 'catalog:stats', 'catalog:reveals', 'catalog:drift', 'catalog:predict', 'catalog:observed'],
      ['PERMIT+O', 'columnas muestran']),
    q('q3-2', 3, 'En {{v:m22b}} el catálogo sí muestra estadísticas. ¿De qué columnas y por qué es razonable publicarlas?',
      'Ver que el catálogo puede publicar estadísticas de columnas poco sensibles.',
      'La consulta pide la ficha del mismo activo y el catálogo responde con estadísticas para algunas columnas. No todas las columnas pesan igual en riesgo.',
      'Abra {{v:m22b}} y lea la columna «Estadísticas» junto a la clasificación de cada columna.',
      `Muestra estadísticas de ${plural(shown(F.m22b).length, 'columna', 'columnas')}: ${list(shown(F.m22b))}. El motor decidió «${E.m22b.decision.label}» (razón principal: ${principal(E.m22b)}). Son columnas de baja clasificación: no son identificadores directos, pero pueden ser cuasi-identificadores (véase la pregunta sobre cuasi-identificadores) y el riesgo de singularizar a un titular por combinación sigue ahí.`,
      'La política admite estadísticas de columnas de baja sensibilidad; el catálogo ayuda a descubrir datos sin exponer los identificadores directos. Que no identifiquen por sí solas no significa que no haya riesgo: combinadas con otras pueden singularizar a un titular.',
      ['Creer que cualquier estadística es igual de sensible.', 'Creer que publicar estadísticas siempre es un riesgo.', 'Creer que una columna que no es identificador directo no deja riesgo: puede ser cuasi-identificadora.'],
      [...REQUEST_EVIDENCE, 'catalog:ficha'],
      [...ENGINE_REVEALS, 'catalog:stats', 'catalog:reveals'],
      ['PERMIT', 'baja clasificación']),
    q('q3-3', 3, 'En {{v:m23}} no se lee ninguna fila, pero las estadísticas del catálogo delatan algo. ¿Qué delatan y por qué?',
      'Reconocer que las estadísticas son información: un mínimo pequeño delata un grupo reducido.',
      'La consulta de catálogo incluye estadísticas de una columna de conteos. La lectura agregada suprime los grupos pequeños, pero el catálogo no pasa por ese filtro.',
      'Abra {{v:m23}} y lea la sección «Lo que revelan las estadísticas».',
      `${F.m23.reveals.length > 0 ? F.m23.reveals.map((r) => r.text).join(' ') : 'No hay revelaciones.'} El motor decidió «${E.m23.decision.label}» (razón principal: ${principal(E.m23)}).`,
      'Los metadatos no son neutros: un mínimo o un rango puede singularizar a un grupo. Publicar estadísticas debe pasar por la misma cautela que publicar datos.',
      ['Creer que el catálogo no puede filtrar información de los titulares.', 'Creer que la supresión de grupos pequeños protege también al catálogo.'],
      [...REQUEST_EVIDENCE, 'catalog:ficha'],
      [...ENGINE_REVEALS, 'catalog:stats', 'catalog:reveals'],
      ['grupo reducido', 'umbral']),
    q('q3-4', 3, '¿Qué columnas de {{v:m22b}} son cuasi-identificadoras y qué hace que lo sean?',
      'Reconocer los cuasi-identificadores en los metadatos de negocio.',
      'La ficha marca algunas columnas con una etiqueta de riesgo que no es identificador directo. Combinadas, permiten singularizar a un titular.',
      'Abra {{v:m22b}} y lea la tarjeta de metadatos de negocio y la columna «Etiquetas».',
      `Son cuasi-identificadoras ${F.m22b.business.quasiIdentifiers.length > 0 ? list(F.m22b.business.quasiIdentifiers) : 'ninguna columna'}; los identificadores directos son ${F.m22b.business.directIdentifiers.length > 0 ? list(F.m22b.business.directIdentifiers) : 'ninguno'}. Por sí solas no identifican, pero combinadas con otras columnas pueden singularizar a un titular.`,
      'Un cuasi-identificador no señala a nadie por sí mismo; el riesgo está en la combinación. Por eso el catálogo lo etiqueta.',
      ['Creer que solo los identificadores directos son un riesgo.', 'Creer que un cuasi-identificador identifica solo.'],
      [...REQUEST_EVIDENCE, 'catalog:ficha'],
      [...ENGINE_REVEALS, 'catalog:stats', 'catalog:reveals'],
      ['combinadas con otras', 'identificadores directos son']),
  ],
  elementKeys: {
    'catalog:ficha': 'Evidencia · ficha del activo: metadatos técnicos, de negocio y operativos',
    'catalog:stats': 'Conclusión · estadísticas que el catálogo publicó por columna',
    'catalog:reveals': 'Conclusión · lo que revelan las estadísticas publicadas',
    'catalog:drift': 'Conclusión · deriva de clasificación frente a la base',
    'catalog:predict': 'Conclusión · predicción de qué cambia con otro nivel de clasificación',
    'catalog:observed': 'Conclusión · decisión de cada solicitud observada sobre el activo',
  },
};


