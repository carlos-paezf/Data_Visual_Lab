import { fmtDiff, fmtInt, RECON_LABEL } from '../format';
import { runVariant } from '../../state/scenario';
import { consumerLog, stateAt, type SchemaKind } from '../../domain';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant, type Facts, type StrategyFacts } from './common';

/** Posición del log en que el productor cambia el esquema: BEGIN de C104. Sus dos cambios (11 y 12) salen con el esquema nuevo. */
const SCHEMA_AT = 10;
const RECON_DIFFERENT = RECON_LABEL.different;

const CONSUMERS = [
  { id: 'tolerant', label: 'Consumidor tolerante', schema: 'tolerant' },
  { id: 'strict', label: 'Consumidor estricto', schema: 'strict' },
  { id: 'naive-name', label: 'Consumidor ingenuo por nombre', schema: 'naive-name' },
  { id: 'naive-positional', label: 'Consumidor ingenuo por posición', schema: 'naive-positional' },
] as const;

/** Mismo guion y mismo cambio de esquema; solo cambia la política de esquema del consumidor. */
const variant = (id: string, label: string, kind: SchemaKind, note: string): ChapterVariant => ({
  id, label, note, scriptId: 'base', primary: 'tolerant',
  strategies: CONSUMERS.map((c) => ({ id: c.id, label: c.label, config: { strategy: 'log-cdc' as const, schemaChanges: [{ atLsn: SCHEMA_AT, kind }], consumer: { schema: c.schema } } })),
});

export const CH13_VARIANTS: readonly ChapterVariant[] = [
  variant('optional', 'Columna opcional (incidente 13)', 'add-optional',
    'Cambio compatible: añade canal (admite nulos). Enseña que un consumidor estricto bloquea la replicación aunque el cambio no dañe a nadie, mientras los otros tres lo ignoran sin error.'),
  variant('required', 'Columna obligatoria con valor por defecto', 'add-required',
    "Añade canal NOT NULL DEFAULT 'web'. Los eventos anteriores no llevan la columna y los nuevos sí, con el valor 'web': enseña que el valor por defecto no evita el rechazo del estricto ni afecta a quien lee solo las columnas que conoce."),
  variant('type', 'Cambio de tipo', 'change-type',
    'importe viaja como texto decimal. Enseña que tolerante convierte con una regla declarada y que los ingenuos aplican el texto como si fuera el número: el destino cambia de tipo sin error.'),
  variant('rename', 'Renombramiento (incidente 14)', 'rename',
    'cliente pasa a customer_id. Enseña que el consumidor por nombre deja cliente nulo con la suma intacta, y que el consumidor por posición, por casualidad, no se entera.'),
  variant('drop', 'Eliminación de columna', 'drop-column',
    'Se elimina cliente. Enseña que el consumidor por posición desplaza los valores (cliente recibe el importe, importe recibe la versión) y que incluso el tolerante pierde el dato de las filas nuevas.'),
];

const byId = (f: Facts, id: string): StrategyFacts => f.strategies.find((s) => s.id === id) as StrategyFacts;
const RUN = Object.fromEntries(CH13_VARIANTS.map((v) => [v.id, runVariant(v)])) as Record<string, ReturnType<typeof runVariant>>;
const F = (v: string, c: string): StrategyFacts => byId(RUN[v].facts, c);
const divergent = (s: StrategyFacts): number => (s.counts ? s.counts.missing + s.counts.extra + s.counts.different + s.counts.duplicate : 0);
const different = (s: StrategyFacts): string => (s.keysByStatus.different ?? []).join(' y ') || '—';
const runOf = (v: string, c: string) => (RUN[v].strategies.find((s) => s.spec.id === c) as (typeof RUN)[string]['strategies'][number]).run;
const lastRows = (v: string, c: string, key: string) => {
  const run = runOf(v, c);
  return stateAt(run, run.operations.length).target.rows[key]?.[0];
};
const v2events = RUN.optional.primary.run.events.filter((e) => e.schemaVersion > 1);
const EV_FIRST = v2events[0]?.eventId ?? '';
const EV_SECOND = v2events[1]?.eventId ?? '';
const strictRun = runOf('optional', 'strict');
const strictLog = consumerLog(strictRun, strictRun.operations.length);
const strictReject = strictLog.find((e) => e.outcome === 'rejected');
const strictHeld = strictLog.filter((e) => e.outcome === 'pending').length;

const state = (s: StrategyFacts): string =>
  s.counts === null
    ? `no evaluable (${s.eventsApplied ?? 0} eventos aplicados)`
    : divergent(s) === 0 ? 'sin divergencia'
      : `${divergent(s)} clave(s) distinta(s) (${different(s)}), diferencia ${fmtDiff(s.diffCOP ?? 0)} COP`;

export const ch13: ChapterModule = {
  chapter: {
    id: 13, title: 'Evolución de esquemas', status: 'available',
    objective: 'Predecir el efecto de cada cambio de esquema del productor en un consumidor tolerante, uno estricto y dos ingenuos (por nombre y por posición), y detectarlo con la reconciliación.',
    guide: '¿Qué hace cada consumidor cuando, a mitad del log, el productor cambia el esquema?',
    intro: 'A partir de la posición 10 del log el productor cambia el esquema de ventas: los eventos de C104 salen con schemaVersion 2. Cuatro consumidores leen el mismo log con políticas distintas: el tolerante ignora lo que no conoce y aplica reglas declaradas; el estricto rechaza una versión desconocida y bloquea la replicación; los dos ingenuos leen por nombre o por posición sin comprobar nada. Elija la variante (el tipo de cambio), prediga el destino de cada consumidor y compárelo con el estado esperado del oráculo.',
    prerequisite: 'Capítulo 8 (Eventos de cambio)',
    variants: CH13_VARIANTS, stage: 'schemas', stages: ['schemas', 'diagram', 'recon'],
    listings: ['ddl', 'schema-event'],
    conclusion: (f) => {
      const parts = f.strategies.map((s) => `${s.label}: ${state(s)}`).join('; ');
      const silent = f.strategies.filter((s) => s.counts !== null && divergent(s) > 0 && (s.diffCOP ?? 0) === 0);
      const tail = silent.length > 0 ? ` En ${silent.length} consumidor(es) el total coincide con el del origen (diferencia 0 COP) y aun así hay claves con valor distinto: solo la comparación clave por clave lo detecta.` : '';
      const blocked = f.strategies.find((s) => s.counts === null);
      const held = blocked && f.primary.eventsApplied !== null && blocked.eventsApplied !== null ? ` El consumidor bloqueado aplicó ${blocked.eventsApplied} de ${f.primary.eventsApplied} eventos: los demás quedan conservados, sin aplicar.` : '';
      return `Al corte (${fmtInt(f.cutAt)} ms) el origen tiene ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP. ${parts}.${tail}${held}`;
    },
    limitations: [
      'Principio general: la evolución de esquemas se gobierna con contratos versionados y reglas de compatibilidad. Un cambio compatible para el productor puede ser incompatible para un consumidor, y el daño suele ser silencioso (valores nulos o desplazados sin error).',
      'Decisión del escenario: la DDL no viaja como cambio de datos; el simulador anuncia el esquema nuevo con el campo schemaVersion de cada evento. No hay Schema Registry: cada consumidor declara una versión conocida fija (v1) y el tolerante aplica reglas fijas de renombramiento y de conversión de tipo.',
      'Decisión del escenario: los consumidores ingenuos son antipatrones didácticos. Con eliminación de columna, incluso el tolerante pierde el dato de cliente en las filas nuevas porque el evento ya no lo trae; solo conserva el valor previo de las filas que ya existían.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de reproducir, pida predecir qué hará cada consumidor con los dos eventos de esquema nuevo.',
      'En la variante de renombramiento compare la columna «Diferencia (COP)» con la de claves distintas: el total puede coincidir y los valores no.',
      'En la variante de eliminación de columna abra el Reconciliador y lea qué valor ocupa cada columna en el consumidor por posición.',
      'Con el estricto, pregunte qué ocurre con los eventos que llegan detrás del rechazado: se conservan sin aplicar y el checkpoint no avanza.',
    ],
  },
  elementKeys: {
    'schemas:events': 'Evidencia · eventos emitidos con su versión de esquema, posición del log y campos',
    'schemas:decision': 'Conclusión · decisión de cada consumidor sobre cada evento y eventos conservados',
    'schemas:detect': 'Conclusión · interpretación en el destino y claves que detecta la reconciliación',
  },
  questions: [
    q('q13-1', 13, `A partir de la posición ${SCHEMA_AT} el productor añade la columna opcional canal. ¿Qué hacen el consumidor tolerante y el estricto con ${EV_FIRST} y ${EV_SECOND}?`,
      'Predecir la decisión de un consumidor tolerante y de uno estricto ante un cambio de esquema compatible.',
      'Los eventos de C104 salen con schemaVersion 2 (columna nueva canal, opcional). Ambos consumidores conocen solo la versión 1.',
      'Elija la variante «Columna opcional», lleve la reproducción al final y compare la decisión de cada consumidor.',
      `El tolerante ignora la columna nueva y aplica los ${F('optional', 'tolerant').eventsApplied} eventos: ${F('optional', 'tolerant').rows} filas, ${fmtInt(F('optional', 'tolerant').sum)} COP, ${state(F('optional', 'tolerant'))}. El estricto rechaza ${EV_FIRST} («${strictReject?.reason ?? ''}»), bloquea la replicación y conserva ${strictHeld} evento(s) más sin aplicar: solo ${F('optional', 'strict').eventsApplied} eventos aplicados, el checkpoint no avanza y la reconciliación queda ${state(F('optional', 'strict')).split(' (')[0]}.`,
      'Un cambio de esquema compatible no daña los datos, pero un consumidor estricto lo trata como una versión desconocida: detiene la replicación para no interpretar mal, y los eventos originales esperan intactos hasta que se despliegue el esquema nuevo.',
      ['Creer que añadir una columna opcional nunca afecta a ningún consumidor.', 'Creer que el consumidor estricto descarta los eventos que no entiende.'],
      ['schemas:events'], ['schemas:decision', 'schemas:detect', 'recon:verdict', 'diagram:tables', 'diagram:divergence', 'metrics:events', 'metrics:volume', 'metrics:reconcile', 'narrative:why'],
      ['pendientes conservados', 'conservado, sin aplicar']),
    q('q13-2', 13, 'El productor renombra cliente a customer_id. ¿Qué valor queda en cliente en el destino del consumidor que lee por el nombre antiguo y cómo se detecta si el total coincide?',
      'Predecir la interpretación errónea de un consumidor ingenuo por nombre y reconocer que la suma no basta para detectarla.',
      'Dos eventos llegan con customer_id en lugar de cliente. El consumidor por nombre sigue buscando cliente; el tolerante tiene una regla de renombramiento declarada.',
      'Elija la variante «Renombramiento», lleve la reproducción al final y compare las filas de cada consumidor con el esperado.',
      `El consumidor por nombre deja cliente nulo en ${different(F('rename', 'naive-name'))}: ${divergent(F('rename', 'naive-name'))} claves distintas con una diferencia de ${fmtDiff(F('rename', 'naive-name').diffCOP ?? 0)} COP, porque el importe es correcto. Solo la reconciliación clave por clave lo detecta. El tolerante aplica la regla de renombramiento y no tiene divergencias (${state(F('rename', 'tolerant'))}).`,
      'El renombramiento es incompatible para quien lee por nombre: el dato no se pierde ni falla nada, simplemente no se encuentra. Una verificación de totales no lo ve; una comparación por clave sí.',
      ['Creer que si el total coincide el destino es correcto.', 'Creer que el consumidor por nombre falla con un error al no encontrar la columna.'],
      ['schemas:events'], ['schemas:decision', 'schemas:detect', 'recon:verdict', 'diagram:tables', 'diagram:divergence', 'metrics:events', 'metrics:volume', 'metrics:reconcile', 'narrative:why'],
      ['cliente = nulo', RECON_DIFFERENT]),
    q('q13-3', 13, 'El productor elimina la columna cliente. ¿Qué valores recibe T001 en el destino del consumidor que lee por posición y cuánto se aleja del origen?',
      'Predecir cómo desplaza los valores un consumidor por posición ante la eliminación de una columna y compararlo con el tolerante.',
      'Los eventos nuevos traen solo txn, importe y row_version. El consumidor por posición toma la segunda y la tercera columna como cliente e importe.',
      'Elija la variante «Eliminación de columna», lleve la reproducción al final y abra el Reconciliador.',
      `En T001 el consumidor por posición guarda cliente = ${lastRows('drop', 'naive-positional', 'T001')?.cliente ?? '—'} (el importe) e importe = ${lastRows('drop', 'naive-positional', 'T001')?.importe ?? '—'} (la versión de la fila): ${divergent(F('drop', 'naive-positional'))} claves distintas (${different(F('drop', 'naive-positional'))}) y una diferencia de ${fmtDiff(F('drop', 'naive-positional').diffCOP ?? 0)} COP. El tolerante conserva el cliente previo de T001 pero no puede recuperar el de la fila nueva: ${state(F('drop', 'tolerant'))}.`,
      'Leer por posición supone que el orden de las columnas no cambia. Al eliminar una columna todas las siguientes se desplazan: no hay error, hay valores en el lugar equivocado. Ni siquiera el consumidor tolerante puede inventar el dato que el evento ya no trae.',
      ['Creer que leer por posición es más seguro que leer por nombre.', 'Creer que el consumidor tolerante siempre deja el destino igual al origen.'],
      ['schemas:events'], ['schemas:decision', 'schemas:detect', 'recon:verdict', 'diagram:tables', 'diagram:divergence', 'metrics:events', 'metrics:volume', 'metrics:reconcile', 'narrative:why'],
      ['importe = 2', RECON_DIFFERENT]),
  ],
};
