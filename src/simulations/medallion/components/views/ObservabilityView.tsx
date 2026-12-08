import { useState } from 'react';
import { variantTag } from '../../state/view';
import { incidentById, INCIDENTS, type IncidentDef } from '../../domain/incidents';
import { lakeMetrics } from '../../domain/metrics';
import type { LakeState, Metric, PipelineRun, ProductId, RunOutcome } from '../../domain/types';
import { fmtAvg, fmtCop, fmtInt, fmtPct, LAYER_SHORT, metricText, NOT_AVAILABLE, OP_LABEL, STATE_GLYPH, STATE_LABEL } from '../../content/format';
import { runScenario, type MedRun } from '../../state/scenario';
import { scenarioSpec } from '../../state/scenarios';
import { variantsOf } from '../../content/chapters';
import { useMed } from '../../state/store';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/observability.css';

const HIDDEN = 'oculto durante la evaluación';
const MASKED_REASON = 'motivo no mostrado durante la evaluación';
const PRODUCTS: readonly ProductId[] = ['ventas_por_ciudad', 'ventas_detalle'];

const OUTCOME: Readonly<Record<RunOutcome, { glyph: string; text: string }>> = {
  published: { glyph: '✓', text: 'publicada' }, unchanged: { glyph: '=', text: 'sin cambios' }, blocked: { glyph: '⛔', text: 'bloqueada' },
  'review-required': { glyph: '⏸', text: 'requiere revisión' }, failed: { glyph: '✕', text: 'fallida' },
};
const PUBLICATION_TEXT: Readonly<Record<string, string>> = {
  computed: 'calculada', candidate: 'candidata', published: 'publicada', blocked: 'bloqueada', failed: 'fallida', superseded: 'reemplazada',
};

const variantKey = (id: string): string => id.toLowerCase();
const OUTCOMES = new Map<string, RunOutcome>();
/** Estado final que dejó la ejecución de cada incidente (se calcula una vez; el motor es determinista). */
const outcomeOf = (id: string): RunOutcome => {
  const hit = OUTCOMES.get(id);
  if (hit) return hit;
  const o = runScenario(`ch15-${variantKey(id)}`).run.outcome;
  OUTCOMES.set(id, o);
  return o;
};
/** Incidente que inyecta la variante (`i12`, `i02-block`); `undefined` si es la referencia u otro escenario. */
const incidentOfVariant = (variantId: string): IncidentDef | undefined => (/^i\d\d(-|$)/.test(variantId) ? incidentById(variantId.slice(0, 3).toUpperCase()) : undefined);

interface ProductImpact { readonly product: ProductId; readonly before: number | null; readonly after: number | null; readonly candidate: number | null; readonly candidateState: string | null; readonly incomplete: boolean; readonly changed: boolean }

/** Versión vigente antes y después de la ejecución, derivada del estado (la que reemplazó queda `superseded`). */
function impactOf(state: LakeState, run: PipelineRun): ProductImpact[] {
  return PRODUCTS.map((product) => {
    const after = state.published[product];
    const candidate = run.goldVersions[product] ?? null;
    const v = candidate === null ? undefined : state.goldVersions.find((g) => g.productId === product && g.version === candidate);
    const became = v?.publication === 'published';
    const previous = became && candidate !== null
      ? state.goldVersions.filter((g) => g.productId === product && g.version < candidate && g.publication === 'superseded').map((g) => g.version).sort((a, b) => a - b).pop() ?? null
      : after;
    return { product, before: previous, after, candidate, candidateState: v?.publication ?? null, incomplete: v?.completeness?.complete === false, changed: previous !== after };
  });
}
const vText = (n: number | null): string => (n === null ? 'ninguna' : `@${n}`);

function resumeOf(run: PipelineRun): string | null {
  const resume = run.operations.find((o) => o.kind === 'resume-checkpoint');
  if (resume) return `Reanudó desde el checkpoint de ${LAYER_SHORT[(String(resume.input.layer) as 'silver')] ?? String(resume.input.layer)} (ejecución ${String(resume.input.fromRun)}).`;
  const discarded = run.operations.find((o) => o.kind === 'noop' && /checkpoint/i.test(o.result));
  if (discarded) return 'Descartó el checkpoint y reprocesó desde Bronze (el resultado equivale al de una ejecución desde cero).';
  return null;
}

function consequenceOf(run: PipelineRun, impact: readonly ProductImpact[]): string {
  const city = impact.find((i) => i.product === 'ventas_por_ciudad')!;
  const keep = `La versión vigente de ventas_por_ciudad ${city.after === null ? 'no existe todavía' : `sigue siendo ${vText(city.after)}`}.`;
  if (run.outcome === 'failed') return `La ejecución ${run.runId} falló y no produjo resultado. ${keep}`;
  if (run.outcome === 'blocked') return `La compuerta bloqueó el candidato${city.candidate !== null ? ` ${vText(city.candidate)}` : ''}. ${keep}`;
  if (run.outcome === 'review-required') return `El candidato quedó a la espera de revisión. ${keep}`;
  if (run.outcome === 'unchanged') return `El resultado coincide con la versión vigente: no se creó una versión nueva. ${keep}`;
  return city.incomplete ? `Se publicó ${vText(city.candidate)} rotulada INCOMPLETA: la cobertura está por debajo de lo esperado. Vigente ahora: ${vText(city.after)}.`
    : `Se publicó ${vText(city.candidate)}. Vigente ahora: ${vText(city.after)}.`;
}

interface Card { readonly id: string; readonly label: string; readonly metric: Metric; readonly format?: (n: number) => string; readonly kind: 'medida' | 'estimada' }

function Facts({ cards, mask, title }: { cards: readonly Card[]; mask: boolean; title: string }) {
  return (
    <dl className="obs-facts" aria-label={title}>
      {cards.map((c) => {
        const raw = metricText(c.metric, c.format);
        const reason = raw.reason === null ? null : mask ? MASKED_REASON : raw.reason;
        return (
          <div key={c.id} data-testid={`obs-m-${c.id}`} data-kind={c.kind} data-available={mask ? undefined : raw.reason === null}>
            <dt>{c.label} <span className="obs-kind" data-kind={c.kind}>{c.kind === 'estimada' ? 'estimada' : 'medida'}</span></dt>
            <dd className={raw.reason === null ? '' : 'na'}><span data-testid={`obs-m-${c.id}-value`}>{raw.text}</span>{reason !== null && <small>{reason}</small>}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Lo que no depende de la posición se calcula una vez por ejecución (el motor es determinista y `MedRun` está en caché). */
interface Derived { readonly lake: ReturnType<typeof lakeMetrics>; readonly impact: ProductImpact[]; readonly recovery: MedRun | null; readonly recImpact: ProductImpact[] | null }
const DERIVED = new WeakMap<object, Derived>();
function derive(mr: MedRun, recoveryId: string | null, options: StageViewProps['view']['variant']['options']): Derived {
  const hit = DERIVED.get(mr);
  if (hit) return hit;
  const recovery = recoveryId && scenarioSpec(recoveryId) ? runScenario(recoveryId, options) : null;
  const made: Derived = { lake: lakeMetrics(mr.state), impact: impactOf(mr.state, mr.run), recovery, recImpact: recovery ? impactOf(recovery.state, recovery.run) : null };
  DERIVED.set(mr, made);
  return made;
}

/** Vista del capítulo 15: indicadores del motor, incidente inyectado, publicación atómica, checkpoints y recuperación. */
export function ObservabilityView({ view, hidden, locked }: StageViewProps) {
  const setVariant = useMed((s) => s.setVariant);
  const [picked, setPicked] = useState<{ variant: string; incident: string } | null>(null);
  const variantDef = incidentOfVariant(view.variant.id);
  const chosen = picked && picked.variant === view.variant.id ? incidentById(picked.incident) : undefined;
  const def = chosen ?? variantDef;
  // La vista muestra la ejecución del incidente elegido en el catálogo; si no es la de la variante, el reproductor y el diagrama siguen en la variante.
  const own = chosen && chosen.id !== variantDef?.id ? runScenario(`ch15-${variantKey(chosen.id)}`) : null;
  const aligned = own === null;
  const mr: MedRun = own ?? view.mr;
  const { state, run, metrics: m, graph } = mr;
  const variantIds = new Set(variantsOf(view.chapter).map((v) => v.id));
  const recoveryId = def ? `ch15-${variantKey(def.id)}-recup` : null;
  const { lake, impact, recovery, recImpact } = derive(mr, recoveryId, aligned ? view.variant.options : undefined);
  const failed = run.outcome === 'failed';
  const maskReasons = hidden.has('obs:state');
  const policy = (aligned ? view.variant.options?.policy : undefined) ?? def?.defaultPolicy ?? run.request.policy ?? 'reject-affected';
  const gatesOk = run.gates.filter((g) => g.decision === 'authorized' || g.decision === 'partial').length;
  const na = (why: string): Metric => ({ value: null, reason: why });
  const failedWhy = `Ejecución ${run.runId} ${run.outcome}: no produjo un resultado publicable`;

  const runCards: Card[] = [
    // Recibidos y persistidos cuentan las ventas de esta ejecución; en una ejecución fallida no son un resultado y no se muestran como 0.
    { id: 'received', label: 'Recibidos', metric: failed ? na(failedWhy) : m.received, kind: 'medida' },
    { id: 'persisted', label: 'Persistidos en Bronze', metric: failed ? na(failedWhy) : m.persisted, kind: 'medida' },
    { id: 'evaluated', label: 'Evaluados', metric: m.evaluated, kind: 'medida' },
    { id: 'accepted', label: 'Aceptados', metric: m.accepted, kind: 'medida' },
    { id: 'rejected', label: 'Rechazados', metric: m.rejected, kind: 'medida' },
    { id: 'duplicates', label: 'Duplicados excedentes', metric: m.duplicates, kind: 'medida' },
    { id: 'contracts', label: 'Contratos satisfechos (compuertas autorizadas)', metric: failed ? na(failedWhy) : run.gates.length ? { value: gatesOk } : na('Ninguna compuerta se evaluó'), kind: 'medida' },
    { id: 'gates-blocked', label: 'Compuertas bloqueadas', metric: m.gatesBlocked, kind: 'medida' },
    { id: 'gold-rows', label: 'Filas de ciudad en Gold', metric: m.goldRows, kind: 'medida' },
    { id: 'gold-total', label: 'Total de Gold (resumen derivado)', metric: m.goldTotal, format: fmtCop, kind: 'medida' },
    { id: 'gold-average', label: 'Promedio por transacción', metric: m.goldAverage, format: fmtAvg, kind: 'medida' },
    { id: 'coverage', label: 'Cobertura (aceptados / originales)', metric: m.coverage, format: fmtPct, kind: 'medida' },
    { id: 'run-checkpoints', label: 'Checkpoints de la ejecución', metric: m.checkpoints, kind: 'medida' },
    { id: 'cross-batch', label: 'Duplicados entre lotes no detectados (advertencia)', metric: m.crossBatchDuplicates, kind: 'medida' },
  ];
  const lakeCards: Card[] = [
    { id: 'lake-receipts', label: 'Recepciones registradas', metric: { value: lake.receipts }, kind: 'medida' },
    { id: 'lake-duplicate-deliveries', label: 'Reentregas absorbidas', metric: { value: lake.duplicateDeliveries }, kind: 'medida' },
    { id: 'lake-versions-bronze', label: 'Versiones de Bronze', metric: { value: lake.versions.bronze }, kind: 'medida' },
    { id: 'lake-versions-silver', label: 'Versiones de Silver', metric: { value: lake.versions.silver }, kind: 'medida' },
    { id: 'lake-versions-gold', label: 'Versiones de Gold', metric: { value: lake.versions.gold }, kind: 'medida' },
    { id: 'lake-published', label: 'Productos publicados', metric: { value: lake.publishedProducts }, kind: 'medida' },
    { id: 'lake-incomplete', label: 'Productos publicados incompletos', metric: { value: lake.incompleteProducts }, kind: 'medida' },
    { id: 'lake-unpublished', label: 'Productos sin publicación vigente', metric: { value: lake.unpublishedProducts }, kind: 'medida' },
    { id: 'lake-failed', label: 'Ejecuciones fallidas', metric: { value: lake.failedRuns }, kind: 'medida' },
    { id: 'lake-retries', label: 'Reintentos', metric: { value: lake.retries }, kind: 'medida' },
    { id: 'lake-checkpoints', label: 'Checkpoints del lago', metric: { value: lake.checkpoints }, kind: 'medida' },
    { id: 'lake-age', label: 'Antigüedad de la publicación (minutos simulados)', metric: lake.publicationAgeMinutes, format: fmtInt, kind: 'estimada' },
    { id: 'lake-lineage', label: 'Linaje disponible (registros con camino confirmado)', metric: lake.lineageAvailable, format: fmtPct, kind: 'medida' },
  ];

  const pick = (id: string): void => {
    if (variantIds.has(variantKey(id))) { setPicked(null); setVariant(variantKey(id)); } else setPicked({ variant: view.variant.id, incident: id });
  };
  const resume = resumeOf(run);
  const recoveryResume = recovery ? resumeOf(recovery.run) : null;
  const notPublished = state.goldVersions.filter((g) => g.publication === 'failed' || g.publication === 'blocked');
  const hasNode = (id: string): boolean => graph.nodes.some((n) => n.id === id);
  const failingOps = run.operations.filter((o) => o.state === 'failed' || o.state === 'blocked');
  const outcome = OUTCOME[run.outcome];
  const concealState = hidden.has('obs:state');

  return (
    <div className="obs" data-testid="observability-view" {...(locked ? {} : { 'data-variant': view.variant.id })}>
      <section className="obs-block" aria-label="Catálogo de incidentes">
        <h3>Catálogo de incidentes I01–I18</h3>
        <div className="obs-catalog" tabIndex={0} role="region" aria-label="Tabla del catálogo de incidentes (desplazable)">
          <table className="obs-table" data-testid="obs-catalog">
            <caption>Elija un incidente para inyectarlo. El estado es el que dejó la ejecución del motor.</caption>
            <thead><tr><th scope="col">Id</th><th scope="col">Incidente</th><th scope="col">Capa</th><th scope="col">Política por defecto</th><th scope="col">Estado</th><th scope="col">Reproductor</th></tr></thead>
            <tbody>
              {INCIDENTS.map((d) => {
                const outcomeId = outcomeOf(d.id);
                const o = OUTCOME[outcomeId];
                const current = def?.id === d.id;
                return (
                  <tr key={d.id} data-selected={current} data-testid={`obs-row-${variantKey(d.id)}`}>
                    <th scope="row"><button type="button" className="obs-pick" aria-pressed={current} onClick={() => pick(d.id)}>{d.id}</button></th>
                    <td>{d.name}</td><td>{LAYER_SHORT[d.layer]}</td><td>{d.defaultPolicy}</td>
                    <td>{concealState ? <span className="locked">·</span> : <span className="obs-state" data-outcome={outcomeId}><span aria-hidden="true">{o.glyph}</span> {o.text}</span>}</td>
                    <td>{variantIds.has(variantKey(d.id)) ? 'sí (variante)' : 'solo en la vista'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="obs-block obs-incident" aria-label="Incidente inyectado" data-testid="obs-incident">
        <h3>{def && (chosen || !locked) ? `${def.id} · ${def.name}` : locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}</h3>
        {!aligned && <p className="obs-notice" data-testid="obs-notice">Las cifras de esta vista son las del incidente elegido. El reproductor, el diagrama y las métricas del pie siguen en la variante «{locked ? variantTag(view.chapter, view.variant.id) : view.variant.label}»; elija una variante marcada «sí» en el catálogo para recorrer su ejecución paso a paso.</p>}
        {!hidden.has('obs:incident') && (
          <dl className="obs-grid" data-testid="obs-incident-facts">
            <div><dt>Causa</dt><dd>{def ? def.cause : 'Ninguna perturbación declarada: ejecución del escenario indicado.'}</dd></div>
            <div><dt>Capa afectada</dt><dd>{def ? LAYER_SHORT[def.layer] : '—'}</dd></div>
            <div><dt>Política</dt><dd>{policy}{def ? ` (opciones: ${def.policyOptions.join(', ')})` : ''}</dd></div>
            <div><dt>Escenario del motor</dt><dd>{locked ? variantTag(view.chapter, view.variant.id) : aligned ? scenarioSpec(view.variant.scenarioId)?.label ?? view.variant.scenarioId : scenarioSpec(`ch15-${variantKey(def!.id)}`)?.label}</dd></div>
          </dl>
        )}
        {concealState ? <p className="locked" data-testid="obs-state-hidden">El estado, la consecuencia y la evidencia se ocultan durante la evaluación.</p> : (
          <dl className="obs-grid" data-testid="obs-state">
            <div><dt>Estado</dt><dd><span className="obs-state big" data-outcome={run.outcome} data-testid="obs-outcome"><span aria-hidden="true">{outcome.glyph}</span> {outcome.text}</span></dd></div>
            <div className="wide"><dt>Consecuencia</dt><dd>{consequenceOf(run, impact)}</dd></div>
            <div className="wide"><dt>Evidencia registrada</dt>
              <dd>
                {run.incidents.length === 0 && failingOps.length === 0 ? 'La ejecución no registró incidentes ni operaciones bloqueadas o fallidas.' : (
                  <ul className="obs-list">
                    {run.incidents.map((i, n) => <li key={`${i.code}-${n}`}><b>{i.severity === 'warning' ? 'advertencia' : 'incidente'}</b> · {i.code} ({LAYER_SHORT[i.layer]}): {i.message}</li>)}
                    {failingOps.map((o) => <li key={o.opId}><b>{STATE_LABEL[o.state]}</b> · {OP_LABEL[o.kind]}: {o.evidence}</li>)}
                  </ul>
                )}
              </dd></div>
          </dl>
        )}
      </section>

      <section className="obs-block" aria-label="Indicadores del motor" data-testid="obs-metrics">
        <h3>Indicadores derivados del motor</h3>
        <p className="muted obs-legend"><span className="obs-kind" data-kind="medida">medida</span> la cuenta el motor sobre el estado; <span className="obs-kind" data-kind="estimada">estimada</span> es una aproximación pedagógica en minutos simulados. Un indicador sin resultado se muestra «{NOT_AVAILABLE}», nunca como 0.</p>
        <h4>De la ejecución {run.runId} ({run.kind})</h4>
        <Facts cards={runCards} mask={maskReasons} title="Indicadores de la ejecución" />
        <h4>Del lago</h4>
        <Facts cards={lakeCards} mask={maskReasons} title="Indicadores del lago" />
      </section>

      <section className="obs-block" aria-label="Publicación atómica" data-testid="obs-publication">
        <h3>Publicación atómica y versión vigente</h3>
        {hidden.has('obs:publication') ? <p className="locked">{HIDDEN}</p> : (
          <table className="obs-table">
            <caption>El candidato reemplaza a la versión vigente solo si se publica de una sola vez</caption>
            <thead><tr><th scope="col">Producto</th><th scope="col">Vigente antes</th><th scope="col">Candidato</th><th scope="col">Vigente después</th><th scope="col">¿Cambió el puntero?</th></tr></thead>
            <tbody>
              {impact.map((i) => (
                <tr key={i.product}>
                  <th scope="row"><code>{i.product}</code></th><td>{vText(i.before)}</td>
                  <td>{i.candidate === null ? 'sin candidato' : `@${i.candidate} (${PUBLICATION_TEXT[i.candidateState ?? ''] ?? i.candidateState ?? '—'}${i.incomplete ? ', INCOMPLETA' : ''})`}</td>
                  <td>{vText(i.after)}</td>
                  <td><span className="obs-changed" data-changed={i.changed}>{i.changed ? '↻ sí' : '= no'}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="muted obs-note">Numeración de versiones (decisión normativa): un candidato fallido o bloqueado consume su número; las versiones no se borran ni se renumeran.</p>
      </section>

      <section className="obs-block" aria-label="Checkpoints" data-testid="obs-checkpoints">
        <h3>Checkpoints de la ejecución</h3>
        {run.checkpoints.length === 0 ? <p className="muted">Esta ejecución no dejó checkpoints.</p> : (
          <table className="obs-table">
            <caption>Un reintento reanuda desde el último checkpoint válido cuya huella de configuración coincide</caption>
            <thead><tr><th scope="col">Capa</th><th scope="col">Versión</th><th scope="col">Instante simulado</th><th scope="col">Válido</th></tr></thead>
            <tbody>
              {run.checkpoints.map((c, n) => (
                <tr key={`${c.layer}-${c.version}-${n}`}><th scope="row">{LAYER_SHORT[c.layer]}</th><td>@{c.version}</td><td>{c.at}</td><td>{c.valid ? '✓ válido' : '✕ inválido'}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="obs-block" aria-label="Advertencias e incidentes" data-testid="obs-severity">
        <h3>Advertencia o incidente</h3>
        {hidden.has('obs:severity') ? <p className="locked">{HIDDEN}</p> : run.incidents.length === 0 ? <p className="muted">La ejecución no registró advertencias ni incidentes.</p> : (
          <table className="obs-table">
            <caption>Una advertencia deja evidencia sin cambiar el resultado ni la compuerta; un incidente sí cambia la ejecución</caption>
            <thead><tr><th scope="col">Código</th><th scope="col">Capa</th><th scope="col">Clase</th><th scope="col">Mensaje</th></tr></thead>
            <tbody>
              {run.incidents.map((i, n) => (
                <tr key={`${i.code}-${n}`}><th scope="row">{i.code}</th><td>{LAYER_SHORT[i.layer]}</td>
                  <td><span className="obs-class" data-class={i.severity === 'warning' ? 'warning' : 'incident'}><span aria-hidden="true">{i.severity === 'warning' ? '△' : '✕'}</span> {i.severity === 'warning' ? 'advertencia' : 'incidente'}</span></td>
                  <td>{i.message}{i.crossBatchDuplicates ? ` — ${i.crossBatchDuplicates.map((c) => `${c.recordId} repite a ${c.baseRecordId} (${c.txn})`).join('; ')}` : ''}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="obs-block" aria-label="Impacto en el linaje" data-testid="obs-lineage">
        <h3>Impacto en el linaje</h3>
        {hidden.has('obs:lineage') ? <p className="locked">{HIDDEN}</p> : (
          <>
            <p>Registros contribuyentes de la versión vigente con camino confirmado hasta Bronze: <b>{lake.lineageAvailable.value === null ? NOT_AVAILABLE : fmtPct(lake.lineageAvailable.value)}</b>{lake.lineageAvailable.value === null && lake.lineageAvailable.reason ? ` (${lake.lineageAvailable.reason})` : ''}.</p>
            {notPublished.length === 0 ? <p className="muted">No hay candidatos sin publicar: todas las versiones calculadas se publicaron o fueron reemplazadas.</p> : (
              <ul className="obs-list">
                {notPublished.map((g) => (
                  <li key={`${g.productId}-${g.version}`}>{g.productId}@{g.version} ({PUBLICATION_TEXT[g.publication]}): {hasNode(`version:gold:${g.productId}@${g.version}`) ? 'figura en el grafo de linaje como versión, pero ningún consumidor depende de ella' : 'no figura en el grafo de linaje'}.</li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>

      <section className="obs-block" aria-label="Recuperación" data-testid="obs-recovery">
        <h3>Recuperación</h3>
        {hidden.has('obs:recovery') ? <p className="locked">{HIDDEN}</p> : (
          <>
            {def && <p><b>Política de recuperación:</b> {def.recovery}.</p>}
            {resume && <p data-testid="obs-resume"><b>En esta ejecución:</b> {resume}</p>}
            {recovery && recImpact ? (
              <table className="obs-table" data-testid="obs-recovery-run">
                <caption>Ejecución de recuperación ({recovery.run.kind}) sobre el lago que dejó el incidente</caption>
                <thead><tr><th scope="col">Estado</th><th scope="col">Reanudación</th><th scope="col">ventas_por_ciudad vigente</th><th scope="col">Total de Gold</th></tr></thead>
                <tbody><tr>
                  <td><span className="obs-state" data-outcome={recovery.run.outcome}><span aria-hidden="true">{OUTCOME[recovery.run.outcome].glyph}</span> {OUTCOME[recovery.run.outcome].text}</span></td>
                  <td>{recoveryResume ?? 'Reprocesó desde Bronze: no había un checkpoint compatible que reanudar.'}</td>
                  <td>{vText(recImpact[0].after)}</td>
                  <td>{(() => { const t = metricText(recovery.metrics.goldTotal, fmtCop); return t.reason === null ? t.text : `${t.text} (${t.reason})`; })()}</td>
                </tr></tbody>
              </table>
            ) : <p className="muted">{def?.id === 'I13' ? 'La propia ejecución es el reintento que recupera: no hay una segunda ejecución.' : 'Este caso no declara una ejecución de recuperación.'}</p>}
          </>
        )}
      </section>

      <section className="obs-block" aria-label="Operaciones de la ejecución" data-testid="obs-ops">
        <h3>Operaciones de la ejecución{aligned ? ` · posición ${view.position} de ${view.total}` : ` · ${run.operations.length} operaciones (sin reproducir)`}</h3>
        <ol className="obs-ops" tabIndex={0} aria-label="Lista de operaciones de la ejecución (desplazable)">
          {run.operations.map((o, n) => (
            <li key={o.opId} aria-current={aligned && n + 1 === view.position ? 'step' : undefined} data-applied={!aligned || n < view.position}>
              <span className="obs-op-n">{n + 1}</span> {OP_LABEL[o.kind]} <small>{LAYER_SHORT[o.layer]}</small>
              {concealState ? null : <span className="obs-op-state" data-state={o.state}> <span aria-hidden="true">{STATE_GLYPH[o.state]}</span> {STATE_LABEL[o.state]}</span>}
            </li>
          ))}
        </ol>
      </section>

      <p className="muted obs-note" data-testid="obs-limits"><b>Limitaciones.</b> Es una selección de incidentes del anexo D.3 sobre datos sintéticos: no hay planificadores, alertas, SLA reales ni infraestructura. La antigüedad se mide en minutos simulados y es una estimación pedagógica.</p>
    </div>
  );
}

export const observabilityView: StageViewDef = {
  id: 'observability', label: 'Observabilidad', hint: 'Indicadores del motor, incidentes inyectables, publicación atómica, checkpoints y recuperación', Component: ObservabilityView,
};
