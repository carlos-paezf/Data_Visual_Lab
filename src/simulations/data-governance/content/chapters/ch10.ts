import { INC7_SCRIPT, INC8_SCRIPT, lifecycleModel, lifecycleRunOf, lifecycleSourceOf, type LifecycleModel } from '../../state/models/lifecycle';
import { defineScript, runScript } from '../../state/script';
import { ENGINE_LIMIT, FICTITIOUS_LIMIT, NARRATIVE_KEYS, SYNTHETIC_LIMIT, q, type ChapterModule, type Variant } from './common';
import { fmtInt, list, plural } from '../format';

export const CH10_VARIANTS: readonly Variant[] = [
  { id: 'm14', label: 'M14 · Supresión frenada por una conservación', scenario: 'ch10', request: 'M14',
    note: 'El flujo sano: se ejecuta lo que se puede, se difiere lo que una conservación justificada frena y se completa al levantarse. Es la referencia de los dos incidentes.' },
  { id: 'inc7', label: 'Incidente 7 · Retención excedida', scenario: 'ch10', request: 'M14',
    note: 'Un titular se da de baja y el ciclo de vida no se ejecuta a tiempo: enseña el detector de registros fuera de retención. Lee su propia ejecución; el motor muestra el flujo sano.' },
  { id: 'inc8', label: 'Incidente 8 · Eliminación indebida', scenario: 'ch10', request: 'M14',
    note: 'La supresión ignora la conservación: enseña el detector que encuentra una unidad suprimida y conservada a la vez. Lee su propia ejecución; el motor muestra el flujo sano.' },
];

/** Guion del capítulo 10: M14. Los incidentes 7 y 8 tienen guiones propios en `state/models/lifecycle.ts`. */
export const CH10_SCRIPT = defineScript({ cases: ['M14'] });

const MAIN = () => runScript(CH10_SCRIPT);
const LC = (variantId: string): LifecycleModel => { const s = lifecycleSourceOf(variantId); return lifecycleModel(lifecycleRunOf(s, MAIN()), s); };

const REVEALS = ['card:decision', 'card:reasons', 'card:obligations', 'engine:combine', 'engine:obligations', 'engine:delivery', 'audit:record', 'lifecycle:units', 'lifecycle:timeline', 'lifecycle:quarantine', 'lifecycle:retention', 'lifecycle:detector', ...NARRATIVE_KEYS];
const EVIDENCE = ['request:card', 'lifecycle:hold'];

const heldAt = (m: LifecycleModel): number => { const c = m.contradictions.find((x) => x.kind === 'suppressed-and-held'); return c && c.kind === 'suppressed-and-held' ? c.executedAt : 0; };
const execAt = (m: LifecycleModel): number | null => { const e = m.timeline.find((x) => x.action === 'executed'); return e ? e.t : null; };

export const ch10: ChapterModule = {
  script: CH10_SCRIPT,
  chapter: {
    id: 10, title: 'Ciclo de vida y retención', opens: 'end',
    objective: 'Seguir una supresión desde que se pide hasta que se completa: qué se ejecuta, qué se aplaza por una conservación justificada, quién queda en cuarentena y cómo se detectan las dos formas de fallar.',
    guide: '¿Cuándo se suprime de verdad un dato, y qué lo detiene?',
    intro: 'Suprimir no es un solo acto. La solicitud de un titular se divide en unidades (contacto, resto y fila) y cada una se ejecuta, se difiere o se programa. Una conservación justificada frena la supresión de lo que cubre, y el titular queda en cuarentena para no alimentar análisis mientras tanto. Cuando la conservación se levanta, el ciclo de vida completa lo diferido. Dos incidentes enseñan lo que sale mal: dejar vencer un plazo de retención (incidente 7) y suprimir lo que una conservación obligaba a conservar (incidente 8). Un detector los encuentra en la ejecución. Las políticas del simulador son ficticias.',
    prerequisite: 'Capítulo 1 (la cadena de decisión) y los conceptos de retención y conservación de los datos.',
    variants: CH10_VARIANTS,
    stages: ['lifecycle', 'engine'],
    terms: { core: ['legal-hold', 'retention'], support: ['deferred-deletion', 'quarantine', 'policy-obligation'] },
    conclusion: ({ variant }) => {
      const m = LC(variant.id);
      if (variant.id === 'inc7') {
        return `Con el plazo de retención de ${plural(m.retention.ticksAfterExit, 'instante', 'instantes')}, ${plural(m.overdue.length, 'registro quedó', 'registros quedaron')} fuera de retención (${list(m.overdue.map((o) => `${o.dataSubject} en ${o.asset}`))}) con ${plural(m.overdue[0]?.overdueBy ?? 0, 'instante', 'instantes')} de retraso. El detector lo marca; evitarlo exige ejecutar el ciclo de vida a tiempo.`;
      }
      if (variant.id === 'inc8') {
        const c = m.contradictions[0];
        return `${plural(m.contradictions.length, 'unidad se suprimió', 'unidades se suprimieron')} ignorando una conservación${c && c.kind === 'suppressed-and-held' ? ` (${c.holdId}, ejecutada en t = ${fmtInt(c.executedAt)})` : ''}. El detector de contradicciones lo encuentra; la recuperación consiste en restaurar lo suprimido desde la copia de conservación.`;
      }
      return `M14: ${plural(m.counts.executed, 'unidad', 'unidades')} ejecutadas (la primera, en t = ${execAt(m) ?? '—'}), ${m.holds[0] ? `con la conservación ${m.holds[0].id} levantada en t = ${m.holds[0].liftedAt ?? '—'}` : 'sin conservaciones'}. El titular pasó por cuarentena y, al levantarse la conservación, el ciclo de vida completó la supresión. Nada se suprimió de forma indebida.`;
    },
    limitations: [
      'El ciclo de vida del simulador es una secuencia de instantes enteros; en una organización real intervienen copias de seguridad, réplicas y procesos que aquí no se modelan.',
      'El motivo de la conservación es ficticio y no corresponde a ningún requisito legal real.',
      FICTITIOUS_LIMIT,
      ENGINE_LIMIT,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'M14: abra «Ciclo de vida» y recorra la matriz de unidades de izquierda a derecha, de un instante al siguiente.',
      'Pregunte qué habría pasado si se hubiera suprimido todo en el primer instante.',
      'Incidente 7: el ciclo no se ejecutó a tiempo. Pida predecir cuántos registros quedan fuera de retención.',
      'Incidente 8: se suprimió lo que debía conservarse. Compare con el flujo sano de M14.',
    ],
  },
  guide: {
    minutes: 25,
    prepare: ['Abra el capítulo en modo Exploración. Use «Ciclo de vida» para las unidades y «Motor de políticas» para la decisión de M14.', 'Recuerde que las políticas son ficticias y los datos, sintéticos.'],
    steps: [
      'Pregunta inicial: «un titular pide que se borren sus datos, ¿se borra todo ya?». Anote las respuestas.',
      'M14: lea la conservación y la matriz de unidades. Señale qué se ejecutó y qué se difirió.',
      'Cuarentena: pregunte qué pasa con los datos del titular mientras tanto.',
      'Incidente 7: el detector de registros fuera de retención.',
      'Incidente 8: el detector de contradicciones. Compare con M14.',
    ],
    discuss: ['¿Quién decide que una conservación justificada prevalece sobre la supresión?', '¿Qué pasa con lo que queda en cuarentena si nadie levanta la conservación?'],
    pitfalls: ['Creer que suprimir es un solo acto instantáneo.', 'Creer que el detector evita el incidente: solo lo encuentra.'],
    assess: ['El estudiante explica qué se ejecutó, qué se difirió y por qué.', 'Distingue los dos incidentes y qué detector encuentra cada uno.'],
  },
  questions: [
    q('q10-1', 10, 'En {{v:m14}} la supresión del titular se pide en un instante y se completa en otro. ¿Qué se ejecuta de inmediato y qué se aplaza?',
      'Ver que una conservación justificada divide la supresión en unidades.',
      'La solicitud pide suprimir todos los datos del titular. Una conservación cubre parte de ellos.',
      'Abra {{v:m14}} y recorra, en «Ciclo de vida», la matriz de unidades de un instante al siguiente.',
      `En el primer instante se ejecutan ${plural(LC('m14').units.filter((u) => u.at[LC('m14').ticks[0]] === 'ejecutada').length, 'unidad', 'unidades')} y se difieren ${plural(LC('m14').units.filter((u) => u.at[LC('m14').ticks[0]] === 'diferida').length, 'unidad', 'unidades')}, que la conservación ${LC('m14').holds[0]?.id ?? ''} frena. Al levantarse en t = ${fmtInt(LC('m14').holds[0]?.liftedAt ?? 0)}, el ciclo de vida ejecuta las ${fmtInt(LC('m14').units.filter((u) => u.at[LC('m14').ticks[0]] === 'diferida').length)} diferidas (${fmtInt(LC('m14').units.filter((u) => u.status === 'ejecutada').length)} en total).`,
      'Suprimir se divide en unidades. Lo que una conservación cubre se difiere hasta que ella se levante; lo demás se ejecuta.',
      ['Creer que la supresión es un solo acto.', 'Creer que una conservación cancela la supresión en lugar de aplazarla.'],
      EVIDENCE,
      REVEALS,
      ['H-01 lo frena']),
    q('q10-2', 10, 'Mientras la supresión de {{v:m14}} está frenada, ¿qué ocurre con el titular en las lecturas analíticas?',
      'Reconocer la cuarentena como residuo declarado.',
      'La supresión de algunos datos está pendiente. Otros analistas siguen leyendo el activo con finalidades analíticas.',
      'Abra {{v:m14}} y lea, en «Ciclo de vida», la cuarentena en cada instante.',
      `El titular queda en cuarentena (${list(LC('m14').quarantine.find((x) => x.subjects.length > 0)?.subjects ?? [])}) y sale de las lecturas con finalidades analíticas hasta que se completa la supresión. Sus datos conservados siguen siendo personales: es un residuo que se declara.`,
      'La cuarentena evita que datos con supresión pendiente alimenten análisis, pero no los elimina: es una medida de contención, no una supresión.',
      ['Creer que lo diferido deja de existir.', 'Creer que el titular desaparece de todas las lecturas.'],
      EVIDENCE,
      REVEALS,
      ['En cuarentena:']),
    q('q10-3', 10, 'En {{v:inc7}} un titular se da de baja y el ciclo de vida no se ejecuta a tiempo. ¿Cuántos registros incumplen el plazo y con cuánto retraso?',
      'Leer el detector del incidente 7.',
      'La regla de retención da un plazo después de la baja. El ciclo de vida se ejecuta un instante después de ese plazo.',
      'Abra {{v:inc7}} y lea, en «Ciclo de vida», el detector de retención.',
      `${plural(LC('inc7').overdue.length, 'registro', 'registros')} (${list(LC('inc7').overdue.map((o) => `${o.dataSubject} en ${o.asset}`))}), con ${plural(LC('inc7').overdue[0]?.overdueBy ?? 0, 'instante', 'instantes')} de retraso. El detector marca ${fmtInt(LC('inc7').outOfRetention ?? 0)} registros fuera de retención.`,
      'La retención es un plazo que corre desde la baja. Si el ciclo de vida se ejecuta después, los datos se conservaron más de lo debido, y eso también es un incidente.',
      ['Creer que conservar de más es inocuo.', 'Creer que el detector evita el retraso.'],
      EVIDENCE,
      REVEALS,
      ['Registros fuera']),
    q('q10-4', 10, 'En {{v:inc8}} la supresión se ejecuta ignorando la conservación. ¿Qué encuentra el detector que el flujo sano de {{v:m14}} no tiene?',
      'Leer el detector del incidente 8.',
      'La supresión se ejecutó en el primer instante, sobre todas las unidades del titular, aunque una conservación las cubría.',
      'Abra {{v:inc8}} y compare, en «Ciclo de vida», sus unidades con las de {{v:m14}}.',
      `${plural(LC('inc8').contradictions.length, 'contradicción', 'contradicciones')}: unidades suprimidas y conservadas a la vez (se ejecutaron en t = ${fmtInt(heldAt(LC('inc8')))}, ${plural(LC('inc8').timeline.filter((e) => e.ignoredHold).length, 'evento', 'eventos')} con la conservación ignorada). En M14 sano, ${plural(LC('m14').contradictions.length, 'contradicción', 'contradicciones')}.`,
      'Una unidad no puede estar suprimida y conservada a la vez. El detector contrasta lo ejecutado con lo conservado, pero no deshace la supresión: lo suprimido se recupera restaurándolo desde la copia de conservación.',
      ['Creer que el detector deshace la supresión.', 'Creer que basta con anotar la conservación sin respetarla.'],
      EVIDENCE,
      REVEALS,
      ['IGNORANDO']),
  ],
  elementKeys: {
    'lifecycle:hold': 'Evidencia · conservación justificada: qué cubre, desde cuándo y hasta cuándo',
    'lifecycle:units': 'Conclusión · estado de cada unidad de supresión en cada instante',
    'lifecycle:timeline': 'Conclusión · línea de tiempo de eventos del ciclo de vida',
    'lifecycle:quarantine': 'Conclusión · titulares en cuarentena en cada instante',
    'lifecycle:retention': 'Conclusión · regla de retención, bajas y plazos vencidos',
    'lifecycle:detector': 'Conclusión · detector de contradicciones y de registros fuera de retención',
  },
};

// Los guiones de los incidentes se ejecutan una sola vez cada uno (por referencia); se referencian aquí para que las pruebas los precalienten.
export const CH10_INCIDENT_SCRIPTS = [INC7_SCRIPT, INC8_SCRIPT] as const;
