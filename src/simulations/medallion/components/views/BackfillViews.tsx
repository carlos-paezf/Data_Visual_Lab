import { useMemo, useState, type ReactNode } from 'react';
import { BF_LISTINGS } from '../../content/chapters/e2-listings';
import { fmtCop, NOT_AVAILABLE } from '../../content/format';
import { diffRules, RULESETS } from '../../domain/rules';
import { PRODUCT_IDS } from '../../domain/gold';
import type { Operation, PipelineRun, ProductId, ProductVersion, SilverVersion } from '../../domain/types';
import { diffProducts, diffSilver, goldAt, publishedOf, silverAt } from '../../domain/versions';
import type { MedView } from '../../state/view';
import { Choice, Concealed, DataTable, Facts, HIDDEN_STATE, ListingPane, Mark, OpStrip, Panel, pct, pointerAt, statusAt, versionVisible } from './ProductKit';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/backfill.css';

/**
 * Capítulo 12 · reprocesamiento y Backfill. Cuatro vistas: qué cambió y por qué (evidencia, versión de origen, registros y productos),
 * parámetros y cobertura del Backfill, ciclo de publicación atómica con fallo y recuperación, y código. Todo sale de la ejecución del motor.
 */

const PID: ProductId = 'ventas_por_ciudad';
const money = (n: number | null | undefined): string => (n === null || n === undefined ? NOT_AVAILABLE : fmtCop(n));
const lastOf = <T,>(xs: readonly T[]): T | undefined => xs[xs.length - 1];
const KIND_TEXT: Readonly<Record<PipelineRun['kind'], string>> = {
  initial: 'carga inicial', reprocess: 'reprocesamiento completo desde Bronze', incremental: 'ingestión incremental', retry: 'reintento desde el último checkpoint válido', backfill: 'Backfill (reprocesamiento acotado)',
};
const PUBLICATION_TEXT: Readonly<Record<ProductVersion['publication'], string>> = {
  computed: 'calculada', candidate: 'candidata', published: 'publicada y vigente', blocked: 'candidata bloqueada', failed: 'candidata fallida', superseded: 'sustituida',
};
const hasContent = (v: ProductVersion | undefined): v is ProductVersion => v !== undefined && !v.purged && v.publication !== 'failed' && v.publication !== 'blocked';
const contractText = (m: ProductVersion['manifest']): string => {
  const e = Object.entries(m.contractVersions);
  return new Set(e.map(([, v]) => v)).size === 1 ? `${e.length} contratos @${e[0]?.[1] ?? '?'}` : e.map(([k, v]) => `${k}@${v}`).join(', ');
};
const intervalText = (i: { batches?: readonly string[]; from?: string; to?: string } | undefined): string =>
  !i ? 'ninguno: se reprocesa todo Bronze' : i.batches ? `lotes ${i.batches.join(', ')}` : `fechas de venta del ${i.from} al ${i.to}`;

interface Ctx {
  run: PipelineRun;
  cand: ProductVersion | undefined;
  prev: ProductVersion | undefined;
  silverNew: SilverVersion | undefined;
  silverOld: SilverVersion | undefined;
  silverDone: boolean;
  goldDone: boolean;
}

/** Candidato de la ejecución, versión anterior con contenido y avance de la reproducción (función pura de la ejecución y la posición). */
function ctxOf(view: MedView): Ctx {
  const { state, run } = view.mr;
  const n = run.goldVersions[PID];
  const cand = n === undefined ? undefined : goldAt(state, PID, n);
  const pool = state.goldVersions.filter((g) => g.productId === PID && (g.publication === 'published' || g.publication === 'superseded') && (cand ? g.version < cand.version : true));
  const prev = cand ? lastOf(pool) : publishedOf(state, PID) ?? undefined;
  const silverNew = run.silverVersion !== null ? silverAt(state, run.silverVersion) : undefined;
  const oldVersion = prev?.manifest.silverVersion;
  const silverOld = oldVersion !== undefined && oldVersion !== run.silverVersion ? silverAt(state, oldVersion) : oldVersion === undefined ? undefined : state.silverVersions.filter((s) => s.version < (run.silverVersion ?? 0)).slice(-1)[0];
  const applied = run.operations.slice(0, view.position);
  const hasSilverGate = run.operations.some((o) => o.kind === 'gate-decision' && o.input.gate === 'bronze→silver');
  return {
    run, cand, prev, silverNew, silverOld,
    silverDone: !hasSilverGate || applied.some((o) => o.kind === 'gate-decision' && o.input.gate === 'bronze→silver'),
    goldDone: applied.some((o) => o.kind === 'compute-indicator' && o.input.indicator === 'total'),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 1 · qué cambió, por qué y con qué evidencia
// ---------------------------------------------------------------------------------------------------------------

function reasonsOf(view: MedView, c: Ctx, recordId: string, kind: 'added' | 'excluded' | 'modified', fields: readonly string[], conceal: boolean): string {
  const { state } = view.mr;
  const parts: string[] = [];
  const row = c.silverNew?.rows.find((r) => r.recordId === recordId);
  const oldQ = c.silverOld?.quarantine.find((q) => q.recordId === recordId);
  const newQ = c.silverNew?.quarantine.find((q) => q.recordId === recordId);
  if (kind === 'added' && oldQ) parts.push(conceal ? 'antes: regla y motivo ocultos durante la evaluación' : `antes: ${oldQ.ruleId}@${oldQ.ruleVersion} (${oldQ.reason})`);
  if (kind === 'excluded' && newQ) parts.push(conceal ? 'ahora: regla y motivo ocultos durante la evaluación' : `ahora: ${newQ.ruleId}@${newQ.ruleVersion} (${newQ.reason})`);
  const fixes = (row?.correctionIds ?? []).map((id) => state.corrections.find((x) => x.correctionId === id)).filter((x) => x !== undefined);
  if (kind !== 'excluded') for (const f of fixes) parts.push(`evidencia ${f.correctionId} (${f.field} → ${f.value}; ${f.evidence}; autorizó ${f.authorizedBy})`);
  if ((fields.includes('city') || kind === 'added') && c.silverNew && c.silverOld && c.silverNew.catalogVersion !== c.silverOld.catalogVersion) parts.push(`catálogo ${c.silverOld.catalogVersion ?? '—'} → ${c.silverNew.catalogVersion ?? '—'}`);
  if (kind === 'excluded' && c.silverNew && c.silverOld && c.silverNew.rulesVersion !== c.silverOld.rulesVersion) parts.push(`reglas ${c.silverOld.rulesVersion} → ${c.silverNew.rulesVersion}`);
  return parts.length ? parts.join('; ') : 'sin cambio de evidencia registrado';
}

export function BfChangesView({ view, hidden, locked }: StageViewProps) {
  const c = useMemo(() => ctxOf(view), [view]);
  const verdict = hidden.has('bf:verdict');
  const { state, run } = view.mr;
  const { cand, prev, silverNew, silverOld } = c;
  const canSilver = c.silverDone && silverNew && silverOld && !silverNew.purged && !silverOld.purged;
  const sd = canSilver ? diffSilver(silverOld, silverNew) : null;
  const pd = c.goldDone && hasContent(cand) && hasContent(prev) ? diffProducts(prev, cand) : null;
  const recordRows: ReactNode[][] = sd ? [
    ...sd.added.map((id) => [id, <Mark key="a" glyph="+" text="entra a Silver" kind="ok" />, reasonsOf(view, c, id, 'added', [], verdict)]),
    ...sd.excluded.map((id) => [id, <Mark key="e" glyph="−" text="sale de Silver" kind="bad" />, reasonsOf(view, c, id, 'excluded', [], verdict)]),
    ...sd.modified.map((m) => [m.recordId, <Mark key="m" glyph="±" text={m.changes.map((x) => `${x.field}: ${x.from ?? '—'} → ${x.to ?? '—'}`).join('; ')} kind="warn" />, reasonsOf(view, c, m.recordId, 'modified', m.changes.map((x) => x.field), verdict)]),
  ] : [];
  const products: ReactNode[][] = PRODUCT_IDS.map((p) => {
    const n = run.goldVersions[p]; const v = n === undefined ? undefined : goldAt(state, p, n);
    const before = state.goldVersions.filter((g) => g.productId === p && g.version !== n && (g.publication === 'published' || g.publication === 'superseded') && (n === undefined || g.version < n)).slice(-1)[0];
    return [p, before ? `@${before.version}` : '—', v ? `@${v.version} (${statusAt(view, v, PUBLICATION_TEXT, locked)})` : 'sin versión nueva', hasContent(v) ? `${v.rows.length} filas` : NOT_AVAILABLE, hasContent(v) ? String(v.manifest.contributingRecordIds.length) : NOT_AVAILABLE];
  });
  const evidence = silverNew ? [...new Set(silverNew.rows.flatMap((r) => r.correctionIds))].map((id) => state.corrections.find((x) => x.correctionId === id)).filter((x) => x !== undefined) : [];
  const m = (cand ?? prev)?.manifest;
  return (
    <div className="kit-view bf-view" data-testid="bf-changes">
      <OpStrip view={view} neutral={verdict} />
      <Panel id="bf-used-h" title="Qué versiones se usaron" hint={`${run.runId} · ${KIND_TEXT[run.kind]}`}>
        <Facts label="Versiones que intervienen" items={[
          ['Versión nueva', cand ? `${PID}@${cand.version} (${statusAt(view, cand, PUBLICATION_TEXT, locked)})` : 'ninguna: el candidato es idéntico a lo publicado'],
          ['Versión anterior conservada', prev ? `${PID}@${prev.version} · ${hasContent(prev) ? money(prev.summary?.total) : NOT_AVAILABLE}` : 'ninguna'],
          ['Total del candidato', c.goldDone ? (hasContent(cand) ? money(cand.summary?.total) : NOT_AVAILABLE) : 'se conoce al calcular los indicadores'],
          ['Entradas del candidato', m ? `Bronze@${m.bronzeVersion} · catálogo ${m.catalogVersion ?? '—'} · Silver@${m.silverVersion} · ${m.rulesVersion} · ${contractText(m)}` : NOT_AVAILABLE],
        ]} />
      </Panel>
      <Panel id="bf-diff-h" title="Qué cambió en Gold" hint="filas de ciudad entre la versión anterior y la nueva">
        {pd ? (
          <DataTable caption="Filas de ciudad que cambian entre la versión anterior y la nueva" head={['Ciudad', 'Cambio', 'Antes (transacciones · total)', 'Después (transacciones · total)']}
            rows={pd.rows.length ? pd.rows.map((r) => [r.key, r.change === 'added' ? '+ añadida' : r.change === 'removed' ? '− eliminada' : '± modificada', r.from ? `${r.from.transactions} · ${fmtCop(r.from.total)}` : '—', r.to ? `${r.to.transactions} · ${fmtCop(r.to.total)}` : '—']) : [['—', 'sin cambios', '—', '—']]} />
        ) : <p className="kit-na" data-testid="bf-gold-na">{c.goldDone ? `${NOT_AVAILABLE}: ${cand ? 'el candidato no tiene contenido de Gold (fallido o bloqueado) o la versión anterior está purgada' : 'esta ejecución no creó una versión nueva'}.` : 'Avance hasta el cálculo de los indicadores para ver qué cambia en Gold.'}</p>}
      </Panel>
      <Panel id="bf-recs-h" title="Qué registros cambiaron y por qué" hint="Silver entre la versión anterior y la nueva, con la evidencia que lo permitió">
        {sd ? (
          <DataTable caption="Registros que entran, salen o cambian en Silver y evidencia de cada cambio" head={['Registro', 'Cambio', 'Por qué y con qué evidencia']}
            rows={recordRows.length ? recordRows : [['—', 'sin cambios', 'el reproceso produce el mismo Silver']]} />
        ) : <p className="kit-na" data-testid="bf-silver-na">{c.silverDone ? `${NOT_AVAILABLE}: falta una de las dos versiones de Silver o su contenido está purgado.` : 'Avance hasta la decisión del gate Bronze→Silver para ver qué registros cambian.'}</p>}
        <Facts label="Evidencia aplicada y registros contribuyentes" items={[
          ['Correcciones aplicadas', evidence.length ? evidence.map((e) => `${e.correctionId} sobre ${e.targetRecordId} (${e.field} → ${e.value}; evento ${e.eventId})`).join(' · ') : 'ninguna'],
          ['Catálogo', silverNew ? `${silverOld?.catalogVersion ?? '—'} → ${silverNew.catalogVersion ?? '—'}` : '—'],
          ['Reglas', silverNew ? `${silverOld?.rulesVersion ?? '—'} → ${silverNew.rulesVersion}` : '—'],
          ['Registros contribuyentes del candidato', m && hasContent(cand) ? m.contributingRecordIds.join(', ') : NOT_AVAILABLE],
        ]} />
      </Panel>
      <Panel id="bf-prod-h" title="Productos afectados">
        <DataTable caption="Versiones de cada producto antes y después de la ejecución" head={['Producto', 'Versión anterior', 'Versión nueva', 'Contenido', 'Registros contribuyentes']} rows={products} />
      </Panel>
      {verdict ? <Concealed what="Lectura del reprocesamiento" /> : (
        <Panel id="bf-verdict-h" title="Lectura del reprocesamiento">
          <p data-testid="bf-verdict">
            {cand && prev
              ? `${PID}@${cand.version} nace de reconstruir desde Bronze con nueva evidencia o reglas nuevas; ${PID}@${prev.version} no se toca${hasContent(prev) ? ` y conserva ${money(prev.summary?.total)}` : ''}. La cifra cambia por la evidencia y por la versión de las reglas, no porque cambie un dato de Bronze.`
              : 'Reprocesar con las mismas entradas produce el mismo resultado: el motor no crea una versión nueva y la publicación vigente no cambia.'}
          </p>
        </Panel>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 2 · parámetros y cobertura del Backfill
// ---------------------------------------------------------------------------------------------------------------

export function BfParamsView({ view, hidden }: StageViewProps) {
  const c = useMemo(() => ctxOf(view), [view]);
  const verdict = hidden.has('bf:verdict');
  const { run } = view.mr;
  const { cand, prev, silverNew, silverOld } = c;
  const bf = silverNew?.backfill;
  const interval = run.request.interval ?? bf?.interval;
  const comp = (cand ?? prev)?.completeness;
  const rd = silverNew && silverOld && silverNew.rulesVersion !== silverOld.rulesVersion && RULESETS[silverNew.rulesVersion] && RULESETS[silverOld.rulesVersion] ? diffRules(RULESETS[silverOld.rulesVersion], RULESETS[silverNew.rulesVersion]) : null;
  const m = (cand ?? prev)?.manifest;
  const products = PRODUCT_IDS.filter((p) => run.goldVersions[p] !== undefined).map((p) => `${p}@${run.goldVersions[p]}`);
  return (
    <div className="kit-view bf-view" data-testid="bf-params">
      <OpStrip view={view} neutral={verdict} />
      <Panel id="bf-par-h" title="Parámetros de la ejecución" hint={run.runId}>
        <DataTable caption="Parámetros del reprocesamiento o Backfill" head={['Parámetro', 'Valor']} rows={[
          ['Tipo de ejecución', KIND_TEXT[run.kind]],
          ['Intervalo', intervalText(interval)],
          ['Versión de origen', silverNew ? `Bronze@${silverNew.bronzeVersion} · catálogo ${silverNew.catalogVersion ?? '—'}${bf?.baseSilverVersion != null ? ` · Silver base @${bf.baseSilverVersion}` : ''}` : NOT_AVAILABLE],
          ['Reglas', silverNew ? `${silverNew.rulesVersion}${rd ? ` (frente a ${rd.fromVersion}: ${[...rd.added.map((r) => `+ ${r.id} ${Object.entries(r.params).map(([k, v]) => `${k}=${v}`).join(' ')}`), ...rd.removed.map((r) => `− ${r.id}`), ...rd.changed.map((x) => `± ${x.id}`)].join('; ')})` : ''}` : NOT_AVAILABLE],
          ['Contrato', m ? contractText(m) : NOT_AVAILABLE],
          ['Política de escritura', bf ? bf.writePolicy : silverNew ? `Silver en modo ${silverNew.writeMode}` : NOT_AVAILABLE],
          ['Política de promoción', silverNew?.policy ?? run.gates[0]?.policy ?? '—'],
          ['Productos recalculados', products.length ? products.join(', ') : 'ninguno: sin versión nueva'],
        ]} />
      </Panel>
      <Panel id="bf-cov-h" title="Cobertura declarada" hint="una versión incompleta se rotula, nunca se oculta">
        {comp ? (
          <>
            <Facts label="Cobertura de la versión" items={[
              ['Alcance', comp.scope === 'backfill' ? 'Backfill (partición reprocesada más el resto vigente)' : 'completo (todo Bronze)'],
              ['¿Completa?', <Mark key="c" glyph={comp.complete ? '✓' : '✕'} text={comp.complete ? 'completa' : 'incompleta'} kind={comp.complete ? 'ok' : 'bad'} />],
              ['Fuentes esperadas', comp.expectedSources.join(', ') || '—'],
              ['Fuentes sin entrega completa', comp.missingSources.join(', ') || 'ninguna'],
              ['Cobertura de fuentes', pct(comp.sourceCoverage)],
              ['Registros reprocesados', String(comp.reprocessed)],
              ['Conservados fuera del intervalo', String(comp.carriedOver)],
              ['Filas de Bronze sin cubrir', String(comp.notCovered)],
            ]} />
            <p data-testid="bf-cov-note">{comp.note}</p>
          </>
        ) : <p className="kit-na" data-testid="bf-cov-na">{NOT_AVAILABLE}: sin versión con cobertura declarada en esta ejecución.</p>}
        {bf && (
          <Facts label="Registros del Backfill" items={[
            ['Reprocesados desde Bronze', bf.reprocessedRecordIds.join(', ') || 'ninguno'],
            ['Filas obsoletas conservadas por merge', bf.staleKeptRecordIds.length ? bf.staleKeptRecordIds.join(', ') : 'ninguna'],
          ]} />
        )}
        {verdict ? <Concealed what="Lectura de la política de escritura" /> : bf && (
          <p data-testid="bf-params-verdict">
            {bf.staleKeptRecordIds.length > 0
              ? `Con merge, ${bf.staleKeptRecordIds.join(', ')} se conserva aunque el reproceso ya no lo produce: la fila queda obsoleta y el resultado no refleja la regla nueva.`
              : 'Con replace-partition, la partición reprocesada sustituye a la anterior y el candidato refleja la regla nueva; el resto del Silver vigente se conserva.'}
          </p>
        )}
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 3 · ciclo de publicación atómica
// ---------------------------------------------------------------------------------------------------------------

interface Step { id: string; label: string; detail: string; idx: number | null; kind: 'done' | 'failed' | 'blocked' | 'skipped' | 'na' }

function stepsOf(run: PipelineRun): Step[] {
  const ops = run.operations;
  const find = (p: (o: Operation) => boolean): number | null => { const i = ops.findIndex(p); return i >= 0 ? i : null; };
  const kindOf = (i: number | null, ok: Step['kind'] = 'done'): Step['kind'] => {
    if (i === null) return 'na';
    const s = ops[i].state;
    return s === 'failed' ? 'failed' : s === 'blocked' || s === 'held' ? 'blocked' : s === 'skipped' ? 'skipped' : ok;
  };
  const cand = find((o) => o.result === 'backfill: candidato') ?? find((o) => o.kind === 'aggregate');
  const valid = find((o) => o.result === 'backfill: validación') ?? find((o) => o.kind === 'gate-decision' && o.input.gate === 'gold→consumo');
  const conf = find((o) => o.result.startsWith('backfill: confirmación') || o.result === 'confirmación requerida');
  const pub = find((o) => (o.kind === 'publish' || o.kind === 'publish-failed' || (o.kind === 'noop' && o.layer === 'publish' && !o.result.includes('confirmación'))));
  const fail = find((o) => o.kind === 'publish-failed');
  const resume = find((o) => o.kind === 'resume-checkpoint');
  return [
    { id: 'candidate', label: 'Candidato', detail: 'Se calcula en un área separada: no toca la publicación vigente.', idx: cand, kind: kindOf(cand) },
    { id: 'validate', label: 'Validación', detail: 'Gates silver→gold y gold→consumo y cobertura declarada.', idx: valid, kind: kindOf(valid) },
    { id: 'confirm', label: 'Confirmación', detail: 'Una ejecución parcial exige confirmación explícita antes de reemplazar a una publicación completa.', idx: conf, kind: kindOf(conf) },
    { id: 'publish', label: 'Publicación', detail: 'El puntero vigente cambia en una sola operación (publicación atómica).', idx: pub, kind: kindOf(pub) },
    { id: 'fail', label: 'Fallo', detail: 'Si la escritura falla, la versión vigente anterior sigue intacta y el candidato queda fallido.', idx: fail, kind: fail === null ? 'na' : 'failed' },
    { id: 'recover', label: 'Recuperación', detail: 'El reintento reanuda desde el último checkpoint válido, sin recalcular lo ya validado.', idx: resume, kind: kindOf(resume) },
  ];
}

const STEP_VIEW: Readonly<Record<Step['kind'] | 'pending', { glyph: string; text: string }>> = {
  done: { glyph: '✓', text: 'hecho' }, failed: { glyph: '✕', text: 'fallo' }, blocked: { glyph: '⛔', text: 'bloqueado' }, skipped: { glyph: '↷', text: 'sin cambios' }, na: { glyph: '—', text: 'no aplica en esta ejecución' }, pending: { glyph: '○', text: 'pendiente' },
};

export function BfLifecycleView({ view, hidden, locked }: StageViewProps) {
  const verdict = hidden.has('bf:verdict');
  const { state, run } = view.mr;
  const steps = useMemo(() => stepsOf(run), [run]);
  const current = steps.reduce((acc, s, i) => (s.idx !== null && s.idx < view.position ? i : acc), -1);
  const label = (s: Step) => { const k = s.idx === null ? 'na' : s.idx < view.position ? s.kind : 'pending'; return STEP_VIEW[k]; };
  const ptr = PRODUCT_IDS.map((p) => ({ p, ...pointerAt(view, p) }));
  const vs = state.goldVersions.filter((g) => g.productId === PID && versionVisible(view, g));
  const outcome = run.outcome;
  // VC-02 (R4-03): «Vigente al terminar» y «Estado final» son el resultado de la ejecución; solo se muestran al llegar al final y nunca bajo el candado.
  const atEnd = view.total > 0 && view.position >= view.total && !locked && hidden.size === 0;
  const later = locked || hidden.size > 0 ? HIDDEN_STATE : 'se muestra al llegar al final de la reproducción';
  return (
    <div className="kit-view bf-view" data-testid="bf-lifecycle">
      <OpStrip view={view} neutral={verdict} />
      <Panel id="bf-life-h" title="Ciclo de la publicación" hint="candidato → validación → confirmación → publicación, o fallo → recuperación">
        <ol className="kit-steps" aria-label="Pasos del ciclo de publicación" data-testid="bf-steps">
          {steps.map((s, i) => {
            const v = label(s);
            return (
              <li key={s.id} aria-current={i === current ? 'step' : undefined} data-step={s.id}>
                <span className="glyph" aria-hidden="true">{v.glyph}</span>
                <span><b>{s.label}: {v.text}</b>{!verdict && <small>{s.detail}</small>}</span>
              </li>
            );
          })}
        </ol>
      </Panel>
      <Panel id="bf-ptr-h" title="Versión vigente de cada producto" hint="lo que ven los consumidores">
        <DataTable caption="Puntero de publicación de cada producto antes, durante y después de la ejecución" head={['Producto', 'Vigente antes', 'Vigente ahora', 'Vigente al terminar', 'Candidato de esta ejecución']}
          rows={ptr.map((x) => {
            const n = run.goldVersions[x.p];
            const v = n === undefined ? undefined : goldAt(state, x.p, n);
            const pubIdx = run.operations.findIndex((o) => (o.kind === 'publish' || o.kind === 'publish-failed') && (o.kind === 'publish-failed' || o.input.product === x.p));
            const decided = pubIdx >= 0 && view.position > pubIdx;
            return [x.p, x.before === null ? 'ninguna' : `@${x.before}`, x.now === null ? 'ninguna' : `@${x.now}`, !atEnd ? later : x.after === null ? 'ninguna' : `@${x.after}`, v ? `@${v.version} · ${locked ? HIDDEN_STATE : decided ? PUBLICATION_TEXT[v.publication] : 'candidata'}` : 'sin versión nueva'];
          })} />
        <DataTable caption="Versiones de ventas_por_ciudad y su estado final" head={['Versión', 'Estado final', 'Total', 'Ejecución']}
          rows={vs.map((v) => [`@${v.version}`, atEnd ? PUBLICATION_TEXT[v.publication] : later, hasContent(v) ? money(v.summary?.total) : NOT_AVAILABLE, v.manifest.runId])} />
      </Panel>
      {verdict ? <Concealed what="Lectura de la publicación atómica" /> : (
        <Panel id="bf-life-verdict-h" title="Lectura de la publicación atómica">
          <p data-testid="bf-life-verdict">
            {outcome === 'failed'
              ? `La ejecución falló: los consumidores siguen viendo ${PID}@${ptr[0].after ?? '—'} y el candidato queda como versión fallida con indicadores no disponibles. Una ejecución parcial nunca reemplaza en silencio una publicación completa.`
              : outcome === 'unchanged'
                ? 'El resultado es idéntico a lo publicado: no hay versión nueva ni cambio de puntero.'
                : outcome === 'published'
                  ? `El candidato pasó validación${run.kind === 'backfill' ? ' y confirmación' : ''} y el puntero cambió de una sola vez a ${PID}@${ptr[0].after ?? '—'}; nunca hubo una versión intermedia visible.`
                  : 'La ejecución no publicó: la versión vigente no cambia.'}
          </p>
        </Panel>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 4 · código
// ---------------------------------------------------------------------------------------------------------------

const FOCUS = [
  { id: 'candidate', text: 'Candidato', note: 'Reprocesa solo el intervalo desde Bronze con la versión de reglas indicada.' },
  { id: 'replace', text: 'replace-partition', note: 'La partición reprocesada sustituye a la anterior.' },
  { id: 'merge', text: 'merge', note: 'Combina por clave de negocio; lo que el reproceso ya no produce se conserva.' },
  { id: 'validate', text: 'Validación', note: 'El candidato es un Silver completo y pasa los gates.' },
  { id: 'confirm', text: 'Confirmación', note: 'Una ejecución parcial exige confirmación explícita.' },
  { id: 'publish', text: 'Publicación', note: 'El puntero vigente cambia en una sola operación.' },
  { id: 'recover', text: 'Recuperación', note: 'Reintento desde el checkpoint registrado.' },
] as const;
type Focus = (typeof FOCUS)[number]['id'] | 'fail';

const focusOf = (op: Operation | null): Focus | null => {
  if (!op) return null;
  if (op.result === 'backfill: candidato') return 'candidate';
  if (op.result === 'backfill: validación') return 'validate';
  if (op.result.startsWith('backfill: confirmación')) return 'confirm';
  if (op.kind === 'publish') return 'publish';
  if (op.kind === 'publish-failed') return 'fail';
  if (op.kind === 'resume-checkpoint') return 'recover';
  return null;
};

export function BfCodeView({ view, hidden, reducedMotion }: StageViewProps) {
  const [picked, setPicked] = useState<Focus | null>(null);
  const concealed = hidden.has('code:active') || hidden.has('bf:verdict');
  const derived = concealed ? null : focusOf(view.op);
  const focus = picked ?? derived;
  const shown = focus === 'fail' ? 'publish' : focus;
  return (
    <div className="kit-view bf-view" data-testid="bf-code">
      <OpStrip view={view} neutral={hidden.has('bf:verdict')} />
      <Panel id="bf-code-h" title="Código del reprocesamiento y la publicación atómica" hint="Sintaxis dependiente del motor (Delta Lake); la aplicación solo simula">
        <Choice label="Paso que se resalta" value={shown ?? ''} options={FOCUS.map((x) => ({ id: x.id as string, text: x.text }))} onChange={(id) => setPicked(id as Focus)} testId="bf-focus" />
        <ListingPane listings={BF_LISTINGS} focus={shown} annotation={FOCUS.find((x) => x.id === shown)?.note} instant={reducedMotion} />
      </Panel>
    </div>
  );
}

export const backfillViews: readonly StageViewDef[] = [
  { id: 'bf-changes', label: 'Qué cambió', hint: 'Versiones usadas, filas y registros que cambian, evidencia que lo permitió y productos afectados', Component: BfChangesView },
  { id: 'bf-params', label: 'Backfill', hint: 'Parámetros del reprocesamiento o Backfill y cobertura declarada de la versión', Component: BfParamsView },
  { id: 'bf-lifecycle', label: 'Publicación atómica', hint: 'Ciclo candidato, validación, confirmación y publicación; fallo y recuperación; versión vigente', Component: BfLifecycleView },
  { id: 'bf-code', label: 'Código', hint: 'Listados del candidato, la política de escritura y la publicación atómica', Component: BfCodeView },
];
