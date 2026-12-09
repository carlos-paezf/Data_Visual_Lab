import type { Json } from '../../domain';
import { INCIDENTS, LAB_CAPACITY, LAB_REJECT_MS, LAB_WARN_MS } from '../../domain';
import {
  buildIncidentRun, buildLabRun, defaultsOf, DEFAULT_INCIDENT_ID, HYPOTHESIS_EXPECT_LABEL, HYPOTHESIS_METRIC_LABEL, incidentVariantId,
} from '../../integration/scenarios-e16';
import { asObject, asText, stateOf } from '../../state/runs';
import type { Run } from '../../domain';
import { fmtInt, NOT_AVAILABLE, VERDICT_LABEL } from '../format';
import { ANSWER_SURFACES } from './da-shared';
import { q, SYNTHETIC_LIMIT, type ChapterModule, type TeacherGuide, type Variant } from './common';

export const CH16_VARIANTS: readonly Variant[] = [
  { id: 'laboratorio', label: 'Laboratorio paramétrico', scenario: 'E16-lab', focus: 'lakehouse', options: { variantId: 'laboratorio' },
    note: 'El estudiante pide valores y ve cómo pasan de solicitados a aceptados y a efectivos (cada ajuste con su motivo) antes de ejecutar; el resultado se compara con el oráculo y las métricas medidas son SIMULADAS. Enseña que lo que se ejecuta es lo efectivo, no lo pedido.' },
  { id: 'hipotesis', label: 'Hipótesis antes de ejecutar', scenario: 'E16-lab', focus: 'lakehouse', options: { variantId: 'hipotesis' },
    note: 'Se registra una hipótesis antes de ejecutar y se evalúa contra la misma carga sin optimizaciones: confirmada, refutada o no evaluable. Enseña a predecir antes de medir.' },
  { id: 'limites', label: 'Límites del laboratorio', scenario: 'E16-lab', focus: 'lakehouse', options: { variantId: 'limites' },
    note: 'Un experimento por encima de la capacidad oficial y con demasiadas rondas se rechaza ANTES de ejecutar, con el motivo visible; así la interfaz no se bloquea. Enseña que un límite declarado es una decisión de diseño, no un error.' },
  { id: 'incidentes', label: 'Catálogo de incidentes', scenario: 'E16-incident', focus: 'lakehouse', options: { variantId: incidentVariantId(DEFAULT_INCIDENT_ID) },
    note: 'Dieciocho incidentes con causa, activación, evidencia observada, impacto, recuperación y resultado (converge, requiere recuperación externa o no disponible). Enseña que algunas fallas se recuperan dentro del sistema y otras no.' },
];

/* ───────────── Cifras derivadas de ejecuciones reales (valores por defecto de cada variante) ───────────── */

const lab = (variantId: 'laboratorio' | 'hipotesis' | 'limites'): Run => {
  const r = buildLabRun(defaultsOf(variantId), variantId);
  if (r.status !== 'ok') throw new Error(r.reason);
  return r.run;
};
const incident = (id: number): Run => {
  const r = buildIncidentRun(id);
  if (r.status !== 'ok') throw new Error(r.reason);
  return r.run;
};
const finalOf = (run: Run) => stateOf(run, run.steps.length);
const arr = (v: Json | undefined): readonly Json[] => (Array.isArray(v) ? v : []);

const LAB = lab('laboratorio');
const LAB_STATE = finalOf(LAB);
const LAB_META = asObject(LAB_STATE.metadata['lab']);
const LAB_AN = asObject(asObject(LAB_STATE.analytic['lab'])['measured']);
const ADJ = arr(LAB_META['adjustments']).map(asObject);
const ADJ_TEXT = ADJ.map((a) => `${asText(a['param'])}: ${asText(a['reason'])}`).join(' · ') || 'ningún ajuste';
const ADJ_PARAMS = [...new Set(ADJ.map((a) => asText(a['param'])))].join(', ') || 'ninguno';
const n = (v: Json | undefined): string => (typeof v === 'number' ? fmtInt(v) : NOT_AVAILABLE);
const verdictWord = (k: string): string => VERDICT_LABEL[k] ?? k;
const LAB_LINE = `${n(LAB_AN['filesOpened'])} archivos abiertos de ${n(LAB_AN['filesCandidates'])} candidatos, ${n(LAB_AN['bytesSimulated'])} bytes SIMULADOS leídos, ${n(LAB_AN['rowsReturned'])} filas devueltas`;

const HYP = lab('hipotesis');
const HYP_AN = asObject(finalOf(HYP).analytic['hypothesis']);
const HYP_STATE = HYP_AN['holds'] === true ? 'confirmada' : HYP_AN['holds'] === false ? 'refutada' : 'no evaluable';
const HYP_METRIC = HYPOTHESIS_METRIC_LABEL[asText(HYP_AN['metric']) as keyof typeof HYPOTHESIS_METRIC_LABEL] ?? asText(HYP_AN['metric']);
const HYP_EXPECT = HYPOTHESIS_EXPECT_LABEL[asText(HYP_AN['expect']) as keyof typeof HYPOTHESIS_EXPECT_LABEL] ?? asText(HYP_AN['expect']);

const LIM = lab('limites');
const LIM_STATE = finalOf(LIM);
const LIM_META = asObject(LIM_STATE.metadata['lab']);
const LIM_REASON = asText(asObject(LIM_STATE.analytic['lab'])['reason']);
const LIM_ESTIMATE = asObject(LIM_META['estimate']);

interface IncSummary { id: number; title: string; outcome: string; declared: string; consistent: boolean; holdsAll: boolean; recoveryText: string }
const summarize = (id: number): IncSummary => {
  const run = incident(id);
  const st = finalOf(run);
  const inc = asObject(st.analytic['incident']);
  const rec = asObject(inc['recovery']);
  const def = INCIDENTS.find((i) => i.id === id);
  const checks = arr(rec['checks']).map(asObject);
  return {
    id, title: def?.title ?? String(id), outcome: asText(rec['observedOutcome']), declared: asText(rec['declaredOutcome']), consistent: rec['consistent'] === true,
    holdsAll: checks.every((c) => c['holds'] === true), recoveryText: def?.recovery.summary ?? '',
  };
};
const OUTCOME_WORD: Readonly<Record<string, string>> = {
  converges: 'converge (el sistema vuelve a un estado correcto)', unavailable: 'sigue «no disponible» con su motivo', 'external-recovery-required': 'requiere recuperación externa',
};
const INC_OK = summarize(DEFAULT_INCIDENT_ID);
const INC_EXT = summarize(10);
const INC_NA = summarize(14);
const incOutcome = (s: IncSummary): string => OUTCOME_WORD[s.outcome] ?? s.outcome;

export const CH16_GUIDE: TeacherGuide = {
  minutes: 60,
  prepare: ['Repase los capítulos 9 (consultas y optimización), 13 (escrituras y compactación) y 14 (costos ilustrativos): el laboratorio los combina.', 'Recuerde al grupo que los bytes y los tiempos son SIMULADOS y que el cálculo ocurre en el navegador: el laboratorio tiene límites declarados.'],
  steps: [
    'Variante del laboratorio: pida predecir qué ajustará el motor antes de avanzar; después compare solicitado, aceptado y efectivo.',
    'Variante de hipótesis: pida escribir la hipótesis antes de pulsar «Ejecutar» y evaluarla con los números medidos.',
    'Variante de límites: cambie los registros y las rondas y observe cuándo aparece el aviso y cuándo el rechazo.',
    'Variante de incidentes: elija un incidente, pida explicar la causa y la evidencia esperada y luego avance hasta el resultado de la recuperación.',
  ],
  discuss: ['¿Por qué el motor ejecuta lo efectivo y no lo pedido, y qué ocurre con un valor hostil?', '¿Qué hace evaluable a una hipótesis y por qué se registra antes de ejecutar?', '¿Por qué conviene rechazar un experimento antes de ejecutarlo?', '¿Qué diferencia hay entre una recuperación que converge, una que requiere acción externa y un resultado que sigue no disponible?'],
  pitfalls: ['Creer que lo solicitado es lo que se ejecuta.', 'Creer que una hipótesis confirmada se generaliza a otros volúmenes o perfiles.', 'Tomar los milisegundos estimados de CPU como el tiempo SIMULADO de la consulta.', 'Creer que toda falla se recupera dentro del sistema.'],
  assess: ['Que el estudiante justifique por qué cada parámetro se ajustó y cite el motivo que muestra el motor.', 'Que formule una hipótesis evaluable, la registre antes de ejecutar y la declare confirmada, refutada o no evaluable con la evidencia.', 'Que clasifique un incidente por su resultado de recuperación y diga qué evidencia lo sostiene.'],
};

export const ch16: ChapterModule = {
  guide: CH16_GUIDE,
  chapter: {
    id: 16, title: 'Laboratorio', experience: 'lab',
    objective: 'Diseñar un experimento paramétrico sobre el motor real (parámetros solicitados, aceptados y efectivos), registrar una hipótesis antes de ejecutar, interpretar el resultado frente al oráculo y las métricas SIMULADAS, reconocer los límites declarados del laboratorio y recorrer los incidentes con su causa, evidencia y recuperación.',
    guide: '¿Qué se ejecuta realmente cuando se piden valores, qué dicen las métricas medidas frente al oráculo, cuándo se rechaza un experimento y qué incidentes se recuperan dentro del sistema?',
    intro: 'El laboratorio deja elegir el perfil, el volumen, la organización de los archivos, la consulta, las optimizaciones, las escrituras y los precios. Lo que se pide pasa por tres estados: solicitado (lo escrito), aceptado (saneado) y efectivo (coherente entre sí); cada ajuste lleva su motivo. Nada se calcula hasta pulsar «Ejecutar», y antes de ejecutar se estima el costo de CPU: se avisa a partir de un umbral y se rechaza a partir de otro. El resultado se compara con un oráculo independiente y se acompaña de métricas medidas SIMULADAS; una hipótesis registrada antes se evalúa al final. La última variante es el catálogo de dieciocho incidentes, cada uno con causa, activación, evidencia observada, impacto y recuperación.',
    prerequisite: 'Capítulos 9 (consultas y optimización), 12 (versionado), 13 (escrituras y compactación) y 14 (costos ilustrativos). Conceptos: hipótesis evaluable y resultado de la recuperación.',
    variants: CH16_VARIANTS,
    stages: ['pruning'],
    terms: { core: ['lab-hypothesis', 'recovery-outcome'], support: ['independent-reference', 'small-files', 'compaction', 'data-skipping', 'partition-pruning'] },
    conclusion: (f) => {
      const id = f.variant.id;
      const run = f.run?.run;
      if (!run) return 'Sin cifras: la variante no tiene una ejecución.';
      const st = finalOf(run);
      if (id === 'incidentes') {
        const inc = asObject(st.analytic['incident']);
        const rec = asObject(inc['recovery']);
        const meta = asObject(st.metadata['incident']);
        if (Object.keys(rec).length === 0) return 'El incidente no llegó a ejecutarse: el motor devolvió un error controlado.';
        const ob = asText(rec['observedOutcome']);
        return `Incidente ${asText(meta['id'])} («${asText(meta['title'])}»): la recuperación ${OUTCOME_WORD[ob] ?? ob}; el resultado ${rec['consistent'] === true ? 'coincide' : 'NO coincide'} con el declarado (${asText(rec['declaredOutcome'])}). Hay dieciocho incidentes: algunos se recuperan dentro del sistema y otros no. Las activaciones y recuperaciones son configuraciones del motor simulado.`;
      }
      const meta = asObject(st.metadata['lab']);
      const an = asObject(st.analytic['lab']);
      if (an['executed'] !== true) {
        return `El experimento NO se ejecutó: ${asText(an['reason']) || 'sin motivo'}. La estimación previa lo rechazó antes de generar datos (capacidad oficial ${fmtInt(LAB_CAPACITY.official)} registros, experimental ${fmtInt(LAB_CAPACITY.experimental)}; rechazo desde ${fmtInt(LAB_REJECT_MS)} ms estimados de CPU).`;
      }
      const m = asObject(an['measured']);
      const adj = arr(meta['adjustments']).length;
      const hyp = asObject(st.analytic['hypothesis']);
      const hypText = Object.keys(hyp).length > 0 && hyp['evaluated'] === true ? ` Hipótesis: ${asText(hyp['text'])}.` : '';
      return `Se ejecutó lo EFECTIVO (${adj} ajustes sobre lo solicitado): ${n(m['filesOpened'])} archivos abiertos de ${n(m['filesCandidates'])}, ${n(m['bytesSimulated'])} bytes SIMULADOS, ${n(m['rowsReturned'])} filas, veredicto del oráculo: ${verdictWord(asText(m['verdict']))}.${hypText} Costo ilustrativo ${n(m['totalCostMilli'])} milli-uc; tiempo SIMULADO ${typeof m['simulatedMs'] === 'number' ? `${fmtInt(m['simulatedMs'] as number)} ms` : NOT_AVAILABLE}.`;
    },
    limitations: [
      `La capacidad oficial del laboratorio es ${fmtInt(LAB_CAPACITY.official)} registros y la experimental ${fmtInt(LAB_CAPACITY.experimental)}; el cálculo ocurre en el navegador y el estimador avisa desde ${fmtInt(LAB_WARN_MS)} ms y rechaza desde ${fmtInt(LAB_REJECT_MS)} ms de CPU estimados (no es el tiempo SIMULADO de la consulta).`,
      'El límite de 3000 ms se calibró en esta máquina; el cálculo es síncrono (sin Web Workers) y bloquea la página mientras corre. Cifra medida: en WebKit el peor caso aceptado tarda cerca del 68 % del límite; en un equipo más lento puede acercarse más.',
      'Los bytes, los tiempos y los costos son SIMULADOS o ilustrativos (milli-uc): no son una medición de rendimiento ni precios de ningún proveedor.',
      'Una hipótesis confirmada vale para estos datos sintéticos y esta carga; no se generaliza a otros volúmenes, perfiles ni formatos.',
      'Los incidentes son configuraciones del motor simulado, no reproducciones de fallas de productos; sus recuperaciones se observan, no se suponen.',
      'Decisión del escenario: el laboratorio usa una sola consulta tipada y un conjunto fijo de parámetros (sin SQL arbitrario); cada parámetro se sanea antes de ejecutar.',
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Antes de ejecutar, pida predecir qué parámetros ajustará el motor y por qué.',
      'Escribir en el formulario no ejecuta nada: el cálculo ocurre solo al pulsar «Ejecutar», y mientras tanto se muestra «Ejecutando…».',
      'Compare siempre solicitado, aceptado y efectivo: lo que se ejecuta es lo efectivo, y cada ajuste lleva su motivo.',
      'Registre la hipótesis ANTES de ejecutar y evalúela con los números medidos; una hipótesis refutada enseña tanto como una confirmada.',
      'Suba los registros y las rondas hasta ver el aviso y el rechazo: el límite protege la interfaz y su motivo queda visible.',
      'En los incidentes, distinga lo declarado (lo que debe observarse) de lo observado (lo que el motor midió).',
    ],
  },
  questions: [
    q('q16-1', 16, 'Con los valores solicitados de la variante «Laboratorio paramétrico», ¿qué parámetros ajusta el motor antes de ejecutar y por qué? ¿Qué se ejecuta: lo solicitado o lo efectivo?',
      'Distinguir valor solicitado, aceptado y efectivo, y reconocer que cada ajuste lleva un motivo.',
      'Los valores pedidos incluyen un formato y unas unidades de cómputo que el perfil elegido puede no admitir tal cual.',
      'Elija la variante «Laboratorio paramétrico», avance hasta el paso de resolución y lea la tabla solicitado → aceptado → efectivo.',
      `Se ajustan: ${ADJ_PARAMS}. Motivos: ${ADJ_TEXT}. Se ejecuta lo EFECTIVO, nunca lo solicitado.`,
      'El dominio sanea primero (aceptado) y hace coherentes los valores entre sí después (efectivo); así un valor hostil o incoherente nunca llega al motor.',
      ['Creer que el motor ejecuta exactamente lo que se escribió.', 'Creer que un ajuste es un error del estudiante.'],
      ['lab:form'], [...ANSWER_SURFACES, 'lab:flow', 'lab:result', 'lab:stages', 'lab:estimate', 'lab:hypothesis'],
      [ADJ_PARAMS === 'ninguno' ? 'sin ajustes' : ADJ_TEXT.slice(0, 60)]),
    q('q16-2', 16, 'En la ejecución del laboratorio, ¿coincide el resultado de la consulta con el oráculo independiente? ¿Cuántos archivos se abren y cuántos bytes SIMULADOS se leen?',
      'Leer el resultado frente al oráculo y las métricas medidas, sabiendo que los bytes son SIMULADOS.',
      'El oráculo reconstruye las filas desde los registros generados, sin archivos, estadísticas ni planificador.',
      'Avance hasta el final de la variante «Laboratorio paramétrico» y lea el veredicto y la tabla de métricas medidas.',
      `Veredicto del oráculo: ${verdictWord(asText(LAB_AN['verdict']))}. Métricas medidas: ${LAB_LINE}.`,
      'Un resultado equivalente al oráculo dice que el motor devolvió las filas correctas; los bytes y los archivos dicen cuánto trabajo costó, y son SIMULADOS.',
      ['Creer que un resultado correcto implica un costo bajo.', 'Tomar los bytes SIMULADOS como bytes reales del navegador.'],
      ['lab:form'], [...ANSWER_SURFACES, 'lab:result', 'lab:stages'],
      [n(LAB_AN['bytesSimulated'])]),
    q('q16-3', 16, 'En la variante «Hipótesis antes de ejecutar», ¿la hipótesis registrada se confirma, se refuta o no es evaluable? ¿Con qué evidencia?',
      'Evaluar una hipótesis registrada antes de ejecutar con aritmética sobre dos ejecuciones reales.',
      'La hipótesis compara una métrica entre la ejecución con las optimizaciones y la misma carga sin ellas.',
      'Avance hasta el final de la variante «Hipótesis antes de ejecutar» y lea el bloque de hipótesis.',
      `La hipótesis «con las optimizaciones, ${HYP_METRIC} será ${HYP_EXPECT} que sin ellas» queda ${HYP_STATE}: ${asText(HYP_AN['text'])}.`,
      'Una hipótesis es evaluable porque nombra una métrica y un sentido; se evalúa con los dos valores medidos, no con una impresión.',
      ['Creer que una hipótesis refutada es un fallo del experimento.', 'Creer que confirmar una hipótesis prueba que vale para cualquier volumen.'],
      ['lab:form'], [...ANSWER_SURFACES, 'lab:hypothesis', 'lab:result', 'lab:stages'],
      [asText(HYP_AN['text']).slice(0, 60)]),
    q('q16-4', 16, 'En la variante «Límites del laboratorio», ¿se ejecuta el experimento? ¿Qué motivo da el motor y cuáles son las capacidades oficial y experimental?',
      'Reconocer que un experimento se rechaza antes de ejecutar y que los límites son una decisión declarada.',
      'La variante pide el volumen experimental con muchas rondas de escritura y varios escritores.',
      'Avance hasta el final de la variante «Límites del laboratorio», lea la estimación y el motivo del rechazo.',
      `No se ejecuta (${asText(asObject(LIM_STATE.analytic['lab'])['outcome'])}): ${LIM_REASON}. Capacidad oficial: ${fmtInt(LAB_CAPACITY.official)} registros; experimental: ${fmtInt(LAB_CAPACITY.experimental)}. Aviso desde ${fmtInt(LAB_WARN_MS)} ms y rechazo desde ${fmtInt(LAB_REJECT_MS)} ms de CPU estimados${typeof LIM_ESTIMATE['effectiveMs'] === 'number' ? ` (estimación: ${fmtInt(LIM_ESTIMATE['effectiveMs'] as number)} ms)` : ''}.`,
      'Estimar antes de ejecutar protege la interfaz: el rechazo ocurre sin generar datos y deja el motivo a la vista.',
      ['Creer que un rechazo es un fallo del motor.', 'Creer que la estimación de CPU es el tiempo SIMULADO de la consulta.'],
      ['lab:form'], [...ANSWER_SURFACES, 'lab:capacity', 'lab:estimate', 'lab:flow', 'lab:result', 'lab:stages'],
      LIM_REASON ? [LIM_REASON.slice(0, 50)] : []),
    q('q16-5', 16, `En el catálogo de incidentes, el incidente 10 («${INC_EXT.title}») y el 14 («${INC_NA.title}»): ¿qué resultado tiene la recuperación de cada uno y en qué se diferencian?`,
      'Distinguir una recuperación que requiere acción externa de un resultado que sigue «no disponible».',
      'Ambos incidentes terminan sin un estado correcto dentro del sistema, pero por razones distintas.',
      'Elija el incidente 10 y avance hasta «resultado de la recuperación»; repita con el incidente 14.',
      `Incidente 10: ${incOutcome(INC_EXT)}. Incidente 14: ${incOutcome(INC_NA)}. En el primero falta un recurso fuera del sistema que permita restaurar; en el segundo el dato sigue sin poder entregarse y se informa «no disponible» con su motivo en lugar de un cero o del estado vigente.`,
      'El simulador no inventa una solución: informa cuando la recuperación debe venir de fuera o cuando lo perdido no se puede entregar.',
      ['Creer que toda falla se recupera dentro del sistema.', 'Creer que «no disponible» equivale a cero.'],
      ['inc:catalog'], [...ANSWER_SURFACES, 'inc:recovery', 'inc:evidence'],
      ['falta un recurso fuera del sistema', 'sigue sin poder entregarse']),
    q('q16-6', 16, `En el incidente ${INC_OK.id} («${INC_OK.title}»), ¿qué resultado tiene la recuperación y coincide con el declarado por el catálogo?`,
      'Comparar lo declarado con lo observado en la recuperación de un incidente.',
      'Cada incidente declara de antemano cuál será el resultado de su recuperación; el motor lo observa de verdad.',
      `Elija el incidente ${INC_OK.id}, avance hasta el final y lea el resultado observado y el declarado.`,
      `La recuperación ${incOutcome(INC_OK)}; lo declarado es «${INC_OK.declared}» y ${INC_OK.consistent ? 'coincide con lo observado' : 'NO coincide con lo observado'}. Las comprobaciones de evidencia ${INC_OK.holdsAll ? 'se cumplen todas' : 'no se cumplen todas'}.`,
      'Declarar y observar son cosas distintas: la prueba de que la recuperación funcionó es el valor observado, no la intención del catálogo.',
      ['Creer que declarar un resultado equivale a obtenerlo.'],
      ['inc:catalog'], [...ANSWER_SURFACES, 'inc:recovery', 'inc:evidence'],
      [`lo declarado es «${INC_OK.declared}»`, 'coincide con lo observado']),
  ],
  elementKeys: {
    'lab:form': 'Evidencia · formulario de parámetros solicitados y de la hipótesis (nunca contiene resultados)',
    'lab:capacity': 'Conclusión · capacidad oficial y experimental, aviso y rechazo (límites declarados)',
    'lab:flow': 'Conclusión · parámetros solicitados, aceptados y efectivos con el motivo de cada ajuste',
    'lab:estimate': 'Conclusión · estimación previa de CPU, aviso o rechazo y su motivo',
    'lab:stages': 'Conclusión · etapas del experimento ya completadas',
    'lab:result': 'Conclusión · veredicto del oráculo y métricas medidas SIMULADAS',
    'lab:hypothesis': 'Conclusión · hipótesis registrada y su evaluación (confirmada, refutada o no evaluable)',
    'inc:catalog': 'Evidencia · definición del incidente: precondiciones, causa y activación',
    'inc:evidence': 'Conclusión · evidencia observada tras la activación e impacto',
    'inc:recovery': 'Conclusión · recuperación y su resultado observado frente al declarado',
  },
};

