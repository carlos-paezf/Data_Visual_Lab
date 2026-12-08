import { useMemo, useState } from 'react';
import { INC_LISTINGS } from '../../content/chapters/e2-listings';
import { fmtCop, fmtInt } from '../../content/format';
import { publishedOf, silverAt } from '../../domain/versions';
import type { IngestionEvent, IngestOutcome, LakeState, PipelineRun, SilverVersion } from '../../domain/types';
import { runScenario } from '../../state/scenario';
import type { MedView } from '../../state/view';
import { Choice, Concealed, DataTable, Facts, ListingPane, MetricText, OpStrip, Panel, pointerAt } from './ProductKit';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/incremental.css';

/**
 * Capítulo 9 · ingestión incremental e idempotencia. Cuatro vistas del mismo recorrido: el evento a través de las capas, la matriz de
 * protecciones con la evidencia del motor (incidentes `warning`), las identidades y el código. Todas las cifras salen de la ejecución.
 */

const OUTCOME_TEXT: Readonly<Record<IngestOutcome, string>> = {
  persisted: 'persistida en Bronze', 'duplicate-delivery': 'entrega duplicada: no se escribe', 'transport-error': 'error de transporte', 'parse-error': 'error de lectura', 'technical-reject': 'rechazo técnico',
};
const WRITE_TEXT = { merge: 'MERGE por clave de negocio', append: 'APPEND (sin clave de negocio)' } as const;

const silverOfRun = (state: LakeState, run: PipelineRun): SilverVersion | undefined => {
  const v = run.silverVersion ?? publishedOf(state, 'ventas_por_ciudad')?.manifest.silverVersion;
  return v === undefined || v === null ? undefined : silverAt(state, v);
};
const dupCount = (s: SilverVersion | undefined): number => (s ? s.quarantine.filter((q) => q.category === 'duplicate-excess').length : 0);
const lastOf = <T,>(xs: readonly T[]): T | undefined => xs[xs.length - 1];

interface Flow {
  eventId: string;
  txn: string | null;
  receipts: readonly IngestionEvent[];
  rowsShown: number;
  bronzeNow: number;
  silverRows: number | null;
  silverWithKey: number | null;
  idempotent: boolean;
  mode: 'merge' | 'append';
}

/** Lo que se ve del evento de la ejecución en la posición actual: función pura de (ejecución, posición). */
function flowOf(view: MedView): Flow {
  const { state, run } = view.mr;
  const ops = run.operations;
  const ingest = ops.map((o, idx) => ({ o, idx })).filter((x) => x.o.kind === 'ingest-event');
  const eventId = String(ingest[0]?.o.input.eventId ?? lastOf(state.receipts)?.eventId ?? '');
  const mine = ingest.filter((x) => String(x.o.input.eventId) === eventId);
  const applied = mine.filter((x) => x.idx < view.position);
  const rowsOf = (xs: typeof mine) => xs.reduce((t, x) => t + Number(x.o.output.rows ?? 0), 0);
  const all = state.bronze.filter((b) => b.eventId === eventId);
  const rowsShown = Math.max(0, all.length - rowsOf(mine) + rowsOf(applied));
  const key = (id: string, attempt: number) => `${id}#${attempt}`;
  const runKeys = new Set(mine.map((x) => key(eventId, Number(x.o.input.attempt))));
  const doneKeys = new Set(applied.map((x) => key(eventId, Number(x.o.input.attempt))));
  const receipts = state.receipts.filter((r) => r.eventId === eventId && (!runKeys.has(key(r.eventId, r.attempt)) || doneKeys.has(key(r.eventId, r.attempt))));
  const bronzeSales = state.bronze.filter((b) => b.dataset === 'bronze.ventas_raw').length;
  const totalRunRows = ingest.filter((x) => state.bronze.some((b) => b.eventId === String(x.o.input.eventId) && b.dataset === 'bronze.ventas_raw')).reduce((t, x) => t + Number(x.o.output.rows ?? 0), 0);
  const appliedRows = ingest.filter((x) => x.idx < view.position && state.bronze.some((b) => b.eventId === String(x.o.input.eventId) && b.dataset === 'bronze.ventas_raw')).reduce((t, x) => t + Number(x.o.output.rows ?? 0), 0);
  const sv = silverOfRun(state, run);
  const prev = sv ? lastOf(state.silverVersions.filter((s) => s.version < sv.version)) : undefined;
  const gateSeen = ops.slice(0, view.position).some((o) => o.kind === 'gate-decision' && o.input.gate === 'bronze→silver');
  const shown = gateSeen ? sv : prev;
  const txn = all[0]?.payload.txn ?? null;
  return {
    eventId, txn, receipts, rowsShown, bronzeNow: bronzeSales - totalRunRows + appliedRows,
    silverRows: shown ? shown.rows.length : null, silverWithKey: shown && txn ? shown.rows.filter((r) => r.txnId === txn).length : null,
    idempotent: run.request.idempotentIngest !== false, mode: run.request.silverWriteMode ?? 'merge',
  };
}

const verdictOf = (f: Flow): string => {
  const lastReceipt = lastOf(f.receipts);
  if (!lastReceipt) return 'Todavía no se ha recibido el evento.';
  if (lastReceipt.outcome === 'duplicate-delivery') return `La reentrega de ${f.eventId} (intento ${lastReceipt.attempt}) se descartó en la recepción porque su eventId ya estaba persistido: Bronze conserva ${f.rowsShown} fila del evento y el total no cambia.`;
  if (f.rowsShown > 1) {
    return f.silverWithKey !== null && f.silverWithKey > 1
      ? `La reentrega se escribió otra vez en Bronze (${f.rowsShown} filas del evento) y, con escritura ${f.mode.toUpperCase()}, Silver conserva ${f.silverWithKey} filas con la misma clave de negocio: el total se cuenta dos veces.`
      : `La reentrega se escribió otra vez en Bronze (${f.rowsShown} filas del evento), pero la clave de negocio ${f.txn ?? ''} se deduplicó en Silver: el total no cambia.`;
  }
  return `Primera recepción de ${f.eventId}: se persiste ${f.rowsShown} fila en Bronze y la clave de negocio ${f.txn ?? ''} se agrega una sola vez.`;
};

// ---------------------------------------------------------------------------------------------------------------
// Vista 1 · recorrido del evento
// ---------------------------------------------------------------------------------------------------------------

export function IncFlowView({ view, hidden, locked }: StageViewProps) {
  const f = useMemo(() => flowOf(view), [view]);
  const verdict = hidden.has('inc:verdict');
  const ptr = pointerAt(view, 'ventas_por_ciudad');
  // VC-02: «Vigente al terminar» es el resultado final de la ejecución; adelantarlo en una posición intermedia (o mostrarlo
  // bajo el candado) anticipa la conclusión de la animación. Solo se muestra al llegar al final de la reproducción.
  const concealed = locked || hidden.size > 0;
  const atEnd = view.total > 0 && view.position >= view.total && !concealed;
  const { state } = view.mr;
  const versionTotal = (v: number | null) => (v === null ? null : state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === v)?.summary?.total ?? null);
  const layer = view.op?.layer ?? null;
  const last = lastOf(f.receipts);
  return (
    <div className="kit-view inc-view" data-testid="inc-flow">
      <OpStrip view={view} neutral={verdict} />
      <Panel id="inc-flow-h" title="Recorrido del evento" hint={f.eventId ? `${f.eventId} · clave de negocio ${f.txn ?? '—'}` : undefined}>
        <ol className="kit-flow" aria-label="Etapas del recorrido">
          <li data-active={layer === 'ingest'}>
            <h4>1. Recepción</h4>
            <span className="figure" data-testid="inc-attempts">{f.receipts.length}</span>
            <small>intentos registrados{last ? ` · último: ${OUTCOME_TEXT[last.outcome]}` : ''}</small>
          </li>
          <li data-active={layer === 'bronze'}>
            <h4>2. Bronze</h4>
            <span className="figure" data-testid="inc-bronze-event">{f.rowsShown}</span>
            <small>filas del evento · {fmtInt(f.bronzeNow)} filas de ventas en total</small>
          </li>
          <li data-active={layer === 'silver'}>
            <h4>3. Silver</h4>
            <span className="figure" data-testid="inc-silver-key">{f.silverWithKey === null ? '—' : f.silverWithKey}</span>
            <small>filas con la clave {f.txn ?? '—'} · {f.silverRows === null ? 'sin versión de Silver' : `${fmtInt(f.silverRows)} filas de Silver`}</small>
          </li>
          <li data-active={layer === 'gold'}>
            <h4>4. Gold</h4>
            <span className="figure" data-testid="inc-gold-total"><MetricText metric={view.metrics.goldTotal} format={fmtCop} /></span>
            <small>total calculado por esta ejecución</small>
          </li>
          <li data-active={layer === 'publish'}>
            <h4>5. Publicación</h4>
            <span className="figure" data-testid="inc-pointer">{ptr.now === null ? 'sin publicación' : `@${ptr.now}`}</span>
            <small>vigente ahora{versionTotal(ptr.now) !== null ? ` · ${fmtCop(versionTotal(ptr.now)!)}` : ''}</small>
          </li>
        </ol>
        <Facts label="Versión vigente antes y después" items={[
          ['Vigente antes de la ejecución', ptr.before === null ? 'ninguna' : `ventas_por_ciudad@${ptr.before}${versionTotal(ptr.before) !== null ? ` · ${fmtCop(versionTotal(ptr.before)!)}` : ''}`],
          ['Vigente al terminar', !atEnd ? (concealed ? 'oculto en evaluación' : 'se muestra al llegar al final de la reproducción') : ptr.after === null ? 'ninguna' : `ventas_por_ciudad@${ptr.after}${versionTotal(ptr.after) !== null ? ` · ${fmtCop(versionTotal(ptr.after)!)}` : ''}`],
        ]} />
      </Panel>
      <Panel id="inc-receipts-h" title="Registro de recepciones del evento" hint="El registro de recepciones conserva todas las recepciones, también las repetidas">
        {f.receipts.length === 0 ? <p className="kit-note">Avance hasta la operación de recepción para ver el registro.</p> : (
          <DataTable caption={`Recepciones del evento ${f.eventId}`} head={['Evento', 'Intento', 'Recibido', 'Resultado', 'Detalle']}
            rows={f.receipts.map((r) => [r.eventId, String(r.attempt), `t=${r.receivedAt}`, OUTCOME_TEXT[r.outcome], r.detail])} />
        )}
      </Panel>
      {verdict ? <Concealed what="Lectura del caso" /> : (
        <Panel id="inc-verdict-h" title="Lectura del caso"><p data-testid="inc-verdict">{verdictOf(f)}</p></Panel>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 2 · protecciones, matriz de configuraciones e incidente de evidencia
// ---------------------------------------------------------------------------------------------------------------

const CONFIG_IDS = ['v3-retry', 'only-append-unprotected', 'only-ingest-unprotected', 'non-idempotent'] as const;

interface ConfigRow { id: string; idem: boolean; mode: 'merge' | 'append'; second: string; bronze: number; keyed: number; total: number | null; version: number | null; warnings: number | null; acted: string }

function configRow(id: string): ConfigRow {
  const r = runScenario(id);
  const { state, run } = r;
  const last = lastOf(state.receipts);
  const sv = silverOfRun(state, run);
  const prev = sv ? lastOf(state.silverVersions.filter((s) => s.version < sv.version)) : undefined;
  const txn = state.bronze.find((b) => b.eventId === last?.eventId)?.payload.txn;
  const pub = publishedOf(state, 'ventas_por_ciudad');
  const acted = last?.outcome === 'duplicate-delivery' ? 'idempotencia de la ingestión' : sv && dupCount(sv) > dupCount(prev) ? 'MERGE por clave de negocio en Silver' : 'ninguna';
  return {
    id, idem: run.request.idempotentIngest !== false, mode: run.request.silverWriteMode ?? 'merge', second: last ? OUTCOME_TEXT[last.outcome] : '—',
    bronze: state.bronze.filter((b) => b.eventId === last?.eventId).length, keyed: sv && txn ? sv.rows.filter((x) => x.txnId === txn).length : 0,
    total: pub?.summary?.total ?? null, version: state.published.ventas_por_ciudad, warnings: r.metrics.crossBatchDuplicates.value, acted,
  };
}

export function IncProtectionsView({ view, hidden }: StageViewProps) {
  const rows = useMemo(() => CONFIG_IDS.map(configRow), []);
  const verdict = hidden.has('inc:verdict');
  const current = CONFIG_IDS.findIndex((id) => id === view.variant.scenarioId);
  const { run } = view.mr;
  return (
    <div className="kit-view inc-view" data-testid="inc-protections">
      <OpStrip view={view} neutral={verdict} />
      <Panel id="inc-matrix-h" title="Configuraciones de protección" hint="Cada fila es una ejecución completa del motor tras la reentrega">
        <DataTable caption="Cifras de cada configuración de protecciones tras la reentrega"
          head={['Configuración', 'Ingestión idempotente', 'Escritura de Silver', '2.ª recepción', 'Filas del evento en Bronze', 'Filas Silver con la clave', 'Total vigente', 'Versión vigente', 'Advertencias de duplicado entre lotes', ...(verdict ? [] : ['Protección que actuó'])]}
          current={current}
          rows={rows.map((r, i) => [`C${i + 1}`, r.idem ? 'sí' : 'no', WRITE_TEXT[r.mode], r.second, String(r.bronze), String(r.keyed), r.total === null ? 'no disponible' : fmtCop(r.total), r.version === null ? '—' : `@${r.version}`, r.warnings === null ? 'no disponible' : String(r.warnings), ...(verdict ? [] : [r.acted])])} />
        {verdict && <Concealed what="Qué protección actuó en cada configuración" />}
        <p className="kit-note">La fila resaltada es la variante abierta.{verdict ? '' : ' Una sola protección basta para conservar el total; sin ninguna, el motor lo cuenta dos veces.'}</p>
      </Panel>
      <Panel id="inc-incident-h" title="Incidentes registrados por la ejecución" hint={`${run.runId} · ${run.incidents.length} registrado${run.incidents.length === 1 ? '' : 's'}`}>
        {run.incidents.length === 0 ? <p data-testid="inc-no-incident">Esta ejecución no registró incidentes.</p> : (
          <DataTable caption="Incidentes de la ejecución" head={['Código', 'Severidad', 'Capa', 'Registros', 'Regla', 'Motivo']}
            rows={run.incidents.map((i) => [i.code, i.severity ?? '— (sin marca de advertencia)', i.layer, (i.recordIds ?? []).join(', ') || '—', verdict ? 'oculta durante la evaluación' : i.ruleId ? `${i.ruleId}@${i.ruleVersion ?? '?'}` : '—', verdict ? 'oculto durante la evaluación' : i.reason ?? i.message])} />
        )}
        {run.incidents.flatMap((i) => i.crossBatchDuplicates ?? []).length > 0 && (
          <DataTable caption="Pares de duplicado de negocio entre lotes que no se deduplicaron" head={['Clave de negocio', 'Fila del lote', 'Evento', 'Lote', 'Fila de la base', 'Evento de la base', 'Lote de la base']}
            rows={run.incidents.flatMap((i) => i.crossBatchDuplicates ?? []).map((d) => [d.txn, `${d.recordId} / ${d.rowId}`, d.eventId, d.batchId, `${d.baseRecordId} / ${d.baseRowId}`, d.baseEventId, d.baseBatchId])} />
        )}
        <Facts label="Indicador de duplicados entre lotes" items={[['Duplicados de negocio entre lotes sin deduplicar', <MetricText key="m" metric={view.mr.metrics.crossBatchDuplicates} />]]} />
        <dl className="kit-facts" aria-label="Cómo leer la severidad">
          <div><dt>warning</dt><dd>Evidencia que no cambia el resultado ni la decisión del gate: la ejecución termina y publica.</dd></div>
          <div><dt>fallo (failed)</dt><dd>La ejecución no produce resultado: sus indicadores quedan «no disponibles» y la publicación vigente no cambia.</dd></div>
        </dl>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 3 · identidades y conceptos
// ---------------------------------------------------------------------------------------------------------------

const CONCEPTS: readonly [string, string][] = [
  ['Duplicado de entrega', 'El mismo evento (mismo eventId) llega más de una vez. La idempotencia de la ingestión lo reconoce y no vuelve a escribirlo.'],
  ['Duplicado de negocio', 'Dos registros distintos describen la misma venta (misma clave de negocio, como la txn). Se resuelve en Silver con una regla de deduplicación y una precedencia entre fuentes.'],
  ['Reintento', 'La fuente o el orquestador repite una operación tras un fallo o una duda. Es seguro solo si la operación es idempotente.'],
  ['Nueva versión', 'Un resultado distinto del publicado crea una versión nueva; un resultado idéntico no (el motor lo informa como «sin cambios»).'],
  ['Evento de corrección', 'Información complementaria con evento propio (por ejemplo COR-001). No reescribe la fila de Bronze: Silver la aplica.'],
  ['Identificador técnico', 'Identifica el registro de origen (recordId) o la fila física de Bronze (rowId). No dice nada de la venta.'],
  ['Clave de negocio', 'Identifica la venta (txn). Es la clave con la que Silver deduplica y con la que MERGE decide actualizar o insertar.'],
];

export function IncIdentityView({ view, hidden }: StageViewProps) {
  const f = useMemo(() => flowOf(view), [view]);
  const verdict = hidden.has('inc:verdict');
  const { state } = view.mr;
  const mine = state.bronze.filter((b) => b.eventId === f.eventId).slice(0, f.rowsShown);
  const groups = new Map<string, Set<string>>();
  for (const b of state.bronze.filter((x) => x.dataset === 'bronze.ventas_raw')) groups.set(b.payload.txn, new Set([...(groups.get(b.payload.txn) ?? []), b.recordId]));
  const pairTxn = [...groups.entries()].find(([, ids]) => ids.size > 1)?.[0];
  const pair = pairTxn ? state.bronze.filter((b) => b.payload.txn === pairTxn) : [];
  const toRow = (b: (typeof mine)[number]) => [b.rowId, b.recordId, b.payload.txn, b.eventId, b.batchId, b.sourceId];
  const head = ['Fila de Bronze', 'Registro técnico (recordId)', 'Clave de negocio (txn)', 'Evento (eventId)', 'Lote', 'Fuente'];
  const sameRecord = mine.length > 1 && new Set(mine.map((b) => b.recordId)).size === 1;
  return (
    <div className="kit-view inc-view" data-testid="inc-identity">
      <OpStrip view={view} neutral={verdict} />
      <Panel id="inc-id-h" title="Identificadores del evento en Bronze" hint={`${f.eventId} · filas visibles hasta la operación ${view.position}`}>
        {mine.length === 0 ? <p className="kit-note">Avance hasta la recepción del evento para ver sus filas.</p> : <DataTable caption={`Filas de Bronze del evento ${f.eventId}`} head={head} rows={mine.map(toRow)} />}
        {pair.length > 0 && (
          <>
            <p className="kit-note">Misma clave de negocio {pairTxn} recibida por dos fuentes (registros técnicos distintos):</p>
            <DataTable caption={`Filas de Bronze con la clave de negocio ${pairTxn}`} head={head} rows={pair.map(toRow)} />
          </>
        )}
        {verdict ? <Concealed what="Clasificación de cada caso" /> : (
          <ul data-testid="inc-classification">
            {mine.length > 0 && <li>{sameRecord ? `Las ${mine.length} filas comparten recordId y eventId: es un duplicado de entrega que se escribió en Bronze.` : `El evento ${f.eventId} tiene ${mine.length} fila en Bronze: no hay duplicado de entrega persistido.`}</li>}
            {pair.length > 1 && <li>Las filas con la clave {pairTxn} vienen de eventos y fuentes distintos: es un duplicado de negocio, no de entrega.</li>}
          </ul>
        )}
      </Panel>
      <Panel id="inc-concepts-h" title="Siete conceptos que no son lo mismo" hint="definiciones generales, no del caso">
        <dl className="kit-facts inc-concepts" aria-label="Conceptos de identidad y duplicidad">
          {CONCEPTS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
        </dl>
      </Panel>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 4 · código
// ---------------------------------------------------------------------------------------------------------------

const FOCUS = [
  { id: 'guard', text: 'Guardia de ingestión', note: 'WHERE NOT EXISTS por event_id: una entrega ya persistida no se vuelve a escribir.' },
  { id: 'noguard', text: 'Ingestión sin guardia', note: 'Sin clave de idempotencia la misma entrega se escribe otra vez en Bronze.' },
  { id: 'merge', text: 'Silver con MERGE', note: 'ON s.txn = n.txn: una fila por clave de negocio.' },
  { id: 'append', text: 'Silver con APPEND', note: 'Agrega todo sin mirar la clave de negocio.' },
] as const;

export function IncCodeView({ view, hidden, reducedMotion }: StageViewProps) {
  const concealed = hidden.has('code:active');
  const f = useMemo(() => flowOf(view), [view]);
  const [picked, setPicked] = useState<(typeof FOCUS)[number]['id'] | null>(null);
  const focus = picked ?? (concealed ? null : f.idempotent ? 'guard' : 'noguard');
  return (
    <div className="kit-view inc-view" data-testid="inc-code">
      <OpStrip view={view} neutral={hidden.has('inc:verdict')} />
      <Panel id="inc-code-h" title="Código de las dos protecciones" hint="Sintaxis dependiente del motor (Delta Lake); la aplicación solo simula">
        <Choice label="Concepto que se resalta" value={focus ?? ''} options={FOCUS.map((x) => ({ id: x.id as string, text: x.text }))} onChange={(id) => setPicked(id as (typeof FOCUS)[number]['id'])} testId="inc-focus" />
        <ListingPane listings={INC_LISTINGS} focus={focus} annotation={FOCUS.find((x) => x.id === focus)?.note} instant={reducedMotion} />
      </Panel>
    </div>
  );
}

export const incrementalViews: readonly StageViewDef[] = [
  { id: 'inc-flow', label: 'Recorrido del evento', hint: 'Recepción, Bronze, Silver, Gold y publicación de un evento incremental', Component: IncFlowView },
  { id: 'inc-protections', label: 'Protecciones', hint: 'Configuraciones de idempotencia, cifras del motor e incidentes de la ejecución', Component: IncProtectionsView },
  { id: 'inc-identity', label: 'Identidades', hint: 'Identificadores técnicos, claves de negocio y tipos de duplicado', Component: IncIdentityView },
  { id: 'inc-code', label: 'Código', hint: 'Listados de la guardia de idempotencia y de la escritura de Silver', Component: IncCodeView },
];
