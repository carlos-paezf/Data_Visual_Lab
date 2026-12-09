import { LAB_PRESETS, LAB_VOLUME_EXPERIMENTAL, LAB_VOLUME_OFFERED, resolveOffered, runLab, type LabOutcome } from '../../domain/l5-lab';
import { fmtDiff, fmtInt } from '../format';
import { q, SIM_LIMITS, SYNTHETIC_LIMIT, type ChapterModule, type ChapterVariant } from './common';

/**
 * Capítulo 16 · Laboratorio experimental. Quien experimenta elige parámetros (D.14), registra una hipótesis ANTES de ejecutar y la
 * compara con las métricas y con la reconciliación contra el oráculo. El estado del laboratorio es de la propia vista (`state/lab.ts`);
 * los controles de reproducción recorren un caso de referencia (guion base con CDC correcto).
 */
export const CH16_VARIANT: ChapterVariant = {
  id: 'referencia', label: 'Referencia: guion base con CDC correcto', scriptId: 'base',
  note: 'Única variante: lo que cambia es la configuración que se elige en el laboratorio, no el guion; el guion base con CDC correcto es un caso de referencia reproducible con los controles.',
  strategies: [{ id: 'cdc', label: 'CDC basado en log', config: { strategy: 'log-cdc' } }],
};

const preset = (id: string) => LAB_PRESETS.find((p) => p.id === id)!.params;
const exec = (params: Record<string, unknown>, experimental = false): LabOutcome => runLab(resolveOffered(params, experimental)) as LabOutcome;
const counts = (o: LabOutcome) => o.recon.counts;
const dup = (o: LabOutcome): number => counts(o)?.duplicate ?? 0;
const diff = (o: LabOutcome): number | null => o.recon.aggregates?.diffCOP ?? null;

const E_OK = exec(preset('cdc-correcto'));
const E_APPEND = exec(preset('append-duplicados'));
const E_VERSIONED = exec({ ...preset('append-duplicados'), applyPolicy: 'versioned-upsert' });
const E_STRICT = exec(preset('esquema-estricto'));
const R_PCT = resolveOffered({ insertPct: 50, updatePct: 30, deletePct: 10 }, false);
const R_BIG = resolveOffered({ operations: 8000 }, false);
const R_BIG_EXP = resolveOffered({ operations: 8000 }, true);
const pctText = (r: typeof R_PCT): string => (r.effective ? `${r.effective.insertPct}/${r.effective.updatePct}/${r.effective.deletePct}` : 'rechazado');
const diffText = (n: number | null): string => (n === null ? 'no disponible' : `${fmtDiff(n)} COP`);

export const ch16: ChapterModule = {
  chapter: {
    id: 16, title: 'Laboratorio experimental', status: 'available',
    objective: 'Formular una hipótesis sobre el resultado de una configuración, registrarla antes de ejecutar y contrastarla con las métricas y con la reconciliación contra el oráculo, distinguiendo lo solicitado, lo aceptado y lo efectivo.',
    guide: '¿Qué espero que ocurra con esta configuración y qué parámetro cambiaría el resultado?',
    intro: `Aquí usted construye el escenario: elige los parámetros (volumen, proporción de operaciones, retención, políticas del consumidor, fallos del transporte, esquema y semilla), registra una hipótesis con cifras y ejecuta. Lo solicitado se valida (tipos, rangos, enteros), lo aceptado se coordina entre sí (las proporciones suman 100 %; las combinaciones imposibles se rechazan con motivo) y lo efectivo se mide sobre el guion que se generó. El volumen ofrecido es de hasta ${fmtInt(LAB_VOLUME_OFFERED)} operaciones, de forma provisional; ${fmtInt(LAB_VOLUME_EXPERIMENTAL)} se ofrece como experimental y rotulado, pendiente del benchmark de interfaz. No interviene ninguna IA: la hipótesis se compara aritméticamente con el motor y con el oráculo.`,
    prerequisite: 'Capítulos 1 a 15.',
    variants: [CH16_VARIANT], stage: 'lab', stages: ['lab'],
    listings: ['lab'],
    conclusion: (f) => `En la referencia (guion base con CDC correcto) el destino deja ${f.primary.rows} filas y ${fmtInt(f.primary.sum)} COP frente a ${f.expectedRows} filas y ${fmtInt(f.expectedSum)} COP del oráculo (diferencia ${fmtDiff(f.primary.diffCOP ?? 0)} COP). Con la semilla 1 y ${E_OK.profile.statements} sentencias, una escritura append con 30 % de eventos duplicados produce ${dup(E_APPEND)} claves duplicadas y ${diffText(diff(E_APPEND))}, mientras que la escritura versionada deja ${diffText(diff(E_VERSIONED))}. Pedir ${R_PCT.requested.insertPct}/${R_PCT.requested.updatePct}/${R_PCT.requested.deletePct} de inserción, actualización y eliminación se acepta pero se hace efectivo como ${pctText(R_PCT)}: lo solicitado, lo aceptado y lo efectivo son tres valores distintos, y una hipótesis registrada antes de ejecutar es la única forma de saber cuál de sus supuestos falló.`,
    limitations: [
      'Decisión del escenario: el laboratorio es un experimento activo. Sus resultados son visibles aunque la evaluación esté bloqueada, porque son la evidencia de lo que quien experimenta configuró; lo que el candado sigue ocultando son la conclusión y la narrativa del caso de referencia. Es la misma decisión que toma el laboratorio de Medallion (R4-12).',
      `Decisión del escenario: el volumen ofrecido se acota provisionalmente a ${fmtInt(LAB_VOLUME_OFFERED)} operaciones y registros iniciales; ${fmtInt(LAB_VOLUME_EXPERIMENTAL)} (el máximo del motor) se ofrece como experimental y rotulado, pendiente del benchmark de interfaz. El cálculo se hace en el navegador, se difiere un fotograma para mostrar «Ejecutando…» y puede tardar varios segundos.`,
      'Decisión del escenario: la hipótesis se compara solo con cifras (veredicto, claves divergentes y diferencia en COP); no hay evaluación automática del enunciado ni IA. El enunciado queda registrado para la discusión en clase.',
      'Decisión del escenario: el guion se genera con una semilla (misma semilla y parámetros, mismo resultado), por lo que no reproduce los importes fijos del escenario base; el caso de referencia sí los usa.',
      SIM_LIMITS,
      SYNTHETIC_LIMIT,
    ],
    notes: [
      'Pida que registren la hipótesis ANTES de ejecutar: una hipótesis acertada por casualidad enseña menos que una errada razonada.',
      'Empiece con el preset «CDC correcto» y compare su predicción de 0 divergencias; luego «Append con duplicados» y «Esquema incompatible, consumidor estricto».',
      'Cambie un parámetro cada vez. La semilla fija el guion: dos corridas con la misma semilla y parámetros dan el mismo resultado.',
      'Compare solicitado, aceptado, efectivo y medido en las proporciones: lo medido sale del guion generado, no del número escrito.',
      'Pruebe 8.000 operaciones sin y con el volumen experimental para ver el límite ofrecido y su rótulo.',
      'Con 5.000 operaciones la ejecución puede tardar unos segundos: es la ocasión de mostrar «Ejecutando…».',
    ],
  },
  elementKeys: {
    'lab:params': 'Evidencia · parámetros solicitados, aceptados y efectivos del laboratorio, con el motivo de cada ajuste',
    'lab:result': 'Evidencia · resultado del experimento (visible con el candado: experimento activo)',
  },
  questions: [
    q('q16-1', 16, 'Pide 50 % de inserciones, 30 % de actualizaciones y 10 % de eliminaciones. ¿Qué proporción se acepta, cuál es la efectiva y por qué no es la que escribió?',
      'Distinguir lo solicitado, lo aceptado y lo efectivo en parámetros que deben sumar 100 %.',
      'Las tres proporciones suman 90 %. Un colega sostiene que el laboratorio ejecutará exactamente lo que escribió.',
      'Escriba los tres porcentajes, lea la tabla «Solicitado, aceptado, efectivo y medido» y el motivo del ajuste antes de registrar la hipótesis.',
      `Se acepta 50/30/10 tal como se escribió, y como suman ${R_PCT.accepted ? R_PCT.accepted.insertPct + R_PCT.accepted.updatePct + R_PCT.accepted.deletePct : 0} se reescalan al hacerlos efectivos: ${pctText(R_PCT)}. Además, lo medido en el guion generado puede diferir un poco, porque cada sentencia se sortea y una eliminación sin filas libres se convierte en inserción.`,
      'Lo solicitado es una intención; lo efectivo es lo que el motor ejecuta, con su motivo; y lo medido es lo que de verdad ocurrió en los datos generados.',
      ['Creer que lo escrito es lo ejecutado.', 'Creer que el laboratorio rechaza proporciones que no suman 100.'],
      ['lab:params'], ['narrative:why', 'narrative:next']),
    q('q16-2', 16, 'Con 30 % de eventos duplicados, ¿qué resultado espera para una escritura append y para una versionada, con la misma semilla?',
      'Formular y contrastar una hipótesis sobre el efecto de la política de escritura ante duplicados.',
      'La cola entrega duplicados con el mismo guion y la misma semilla; solo cambia la política de escritura del consumidor.',
      'Elija el preset «Append con duplicados», registre una hipótesis con cifras, ejecute y repita con escritura versionada.',
      `Con append quedan ${dup(E_APPEND)} claves duplicadas y la diferencia es ${diffText(diff(E_APPEND))}; con escritura versionada, ${E_VERSIONED.metrics.find((m) => m.id === 'reconcile.divergences')?.value ?? 'no disponible'} claves divergentes y ${diffText(diff(E_VERSIONED))}. El oráculo y el motor ${E_APPEND.agree ? 'coinciden' : 'difieren'} en las categorías.`,
      'La reconciliación convierte la hipótesis en algo comprobable: se compara la cifra predicha con la que sale del motor frente al oráculo.',
      ['Creer que los duplicados siempre producen divergencia.', 'Creer que la semilla cambia la política de escritura.'],
      ['lab:params', 'lab:result'], ['narrative:why', 'narrative:next']),
    q('q16-3', 16, 'Pide 8.000 operaciones. ¿Qué cantidad se acepta con el volumen ofrecido y cuál con el volumen experimental activado?',
      'Reconocer el límite de volumen ofrecido y su rótulo experimental.',
      'El motor admite hasta 10.000 operaciones, pero la interfaz ofrece menos mientras no haya un benchmark que lo respalde.',
      'Escriba 8.000 operaciones, lea el motivo en la tabla y active «Volumen experimental».',
      `Sin el volumen experimental se aceptan ${R_BIG.accepted?.operations ?? 0} operaciones (motivo: volumen ofrecido acotado provisionalmente); con el volumen experimental se aceptan ${R_BIG_EXP.accepted?.operations ?? 0}, el experimento queda rotulado «experimental» y la ejecución puede tardar varios segundos.`,
      'Un límite honesto se declara y se explica: la cota es de la interfaz, no del motor, y no se oculta cuando se amplía.',
      ['Creer que el motor no admite más de 5.000.', 'Creer que la cota se aplica sin avisar.'],
      ['lab:params'], ['narrative:why', 'narrative:next']),
    q('q16-4', 16, 'Predice 0 claves divergentes con un cambio de esquema incompatible y un consumidor estricto. ¿Acierta su hipótesis?',
      'Contrastar una hipótesis con una reconciliación no evaluable sin confundirla con 0 divergencias.',
      'El esquema cambia a mitad del log y el consumidor estricto no conoce la versión nueva.',
      'Elija el preset «Esquema incompatible, consumidor estricto», registre «0 divergencias», ejecute y lea el veredicto.',
      `No: la reconciliación ${E_STRICT.recon.verdict === 'not-evaluable' ? 'no es evaluable' : 'es evaluable'} (${E_STRICT.recon.reason ?? 'sin motivo'}), así que no existe un conteo de divergencias ni una diferencia en COP: se muestran como no disponibles con su motivo, no como 0. La predicción correcta era «sin veredicto».`,
      'Cero divergencias es una afirmación sobre un destino verificado; sin comparación posible no se puede afirmar nada.',
      ['Creer que 0 y «no evaluable» son lo mismo.', 'Creer que bloquear el consumidor evita las divergencias.'],
      ['lab:params'], ['narrative:why', 'narrative:next']),
  ],
};
