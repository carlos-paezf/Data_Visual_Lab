import { useMemo, useState, type ReactNode } from 'react';
import { VER_LISTINGS } from '../../content/chapters/e2-listings';
import { fmtAvg, fmtCop, fmtInt, NOT_AVAILABLE } from '../../content/format';
import { CONTRACT_SETS, diffContracts } from '../../domain/contracts';
import { cityRowsOf } from '../../domain/gold';
import { contributorsOf, nodeId } from '../../domain/lineage';
import { runPipeline } from '../../domain/pipeline';
import { diffRules, RULESETS } from '../../domain/rules';
import type { LakeState, LineageGraph, ProductId, ProductVersion } from '../../domain/types';
import { diffProducts, diffSilver, goldAt, publicationTimeline, publishedOf, restoreVersion, rollbackPublication, silverAt } from '../../domain/versions';
import type { MedView } from '../../state/view';
import { Choice, Concealed, DataTable, Facts, ListingPane, Mark, OpStrip, Panel, pointerAt, statusAt, tickText, versionVisible } from './ProductKit';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/version.css';

/**
 * Capítulo 11 · versionado y Time Travel. Cuatro vistas: comparador de versiones, operaciones sobre versiones (consulta histórica,
 * restauración, rollback, reprocesamiento y retroceso pedagógico), los cuatro tiempos con las dos clases de versión y el código.
 * Las operaciones se calculan sobre una COPIA del lago de la ejecución: la ejecución y su estado no se alteran.
 */

const PID: ProductId = 'ventas_por_ciudad';
const ACTOR = { by: 'data-owner', reason: 'demostración en el simulador' } as const;
const PUBLICATION_TEXT: Readonly<Record<ProductVersion['publication'], string>> = {
  computed: 'calculada', candidate: 'candidata', published: 'vigente (publicada)', blocked: 'candidata bloqueada', failed: 'candidata fallida', superseded: 'sustituida',
};
const totalOf = (v: ProductVersion | undefined | null): number | null => v?.summary?.total ?? null;
const money = (n: number | null): string => (n === null ? NOT_AVAILABLE : fmtCop(n));
const versionsOf = (state: LakeState): ProductVersion[] => state.goldVersions.filter((g) => g.productId === PID);

/** Versiones de ventas_por_ciudad que existen en la posición actual de la ejecución abierta. */
const visibleVersions = (view: MedView): ProductVersion[] => versionsOf(view.mr.state).filter((v) => versionVisible(view, v));

/** Versión por defecto de cada selector: la vigente (B) y la anterior con contenido (A). */
function defaults(view: MedView, vs: readonly ProductVersion[]): { a: number; b: number } {
  // R4-03: la vigente en la posición actual (no la que deja la ejecución al terminar) y solo entre las versiones ya creadas.
  const now = pointerAt(view, PID).now;
  const b = now !== null && vs.some((v) => v.version === now) ? now : vs[vs.length - 1]?.version ?? 1;
  const before = vs.filter((v) => v.version < b && (v.publication === 'superseded' || v.publication === 'published'));
  return { a: before[before.length - 1]?.version ?? b, b };
}

function VersionSelect({ id, label, value, versions, onChange }: { id: string; label: string; value: number; versions: readonly ProductVersion[]; onChange: (v: number) => void }) {
  return (
    <label className="kit-select" htmlFor={id}>{label}
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {versions.map((v) => <option key={v.version} value={v.version}>{`${PID}@${v.version}`}</option>)}
      </select>
    </label>
  );
}

const contractText = (m: ProductVersion['manifest']): string => {
  const entries = Object.entries(m.contractVersions);
  const set = new Set(entries.map(([, v]) => v));
  return set.size === 1 ? `${entries.length} contratos @${[...set][0]}` : entries.map(([k, v]) => `${k}@${v}`).join(', ');
};
const contractSetOf = (m: ProductVersion['manifest']): string | undefined => { const vs = Object.values(m.contractVersions); return vs.every((v) => v === vs[0]) ? vs[0] : undefined; };

/** Registros con camino confirmado hasta Bronze (un contenido purgado solo se reconstruye desde el manifiesto). */
function lineageOf(graph: LineageGraph, v: ProductVersion): { linked: number; total: number } {
  const rows = cityRowsOf(v);
  const ids = v.manifest.contributingRecordIds;
  const linked = ids.filter((rid) => {
    const row = rows.find((r) => r.contributingRecordIds.includes(rid));
    return row ? contributorsOf(graph, nodeId.goldCity(PID, v.version, row.city), { confirmedOnly: true }).some((n) => n.kind === 'bronze-record' && n.label.startsWith(`${rid} `)) : false;
  }).length;
  return { linked, total: ids.length };
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 1 · comparador de versiones
// ---------------------------------------------------------------------------------------------------------------

export function VerCompareView({ view, hidden, locked }: StageViewProps) {
  const { state, graph } = view.mr;
  const vs = useMemo(() => visibleVersions(view), [view]);
  const d = useMemo(() => defaults(view, vs), [view, vs]);
  const [pa, setA] = useState<number | null>(null);
  const [pb, setB] = useState<number | null>(null);
  const nums = vs.map((v) => v.version);
  const a = pa !== null && nums.includes(pa) ? pa : d.a;
  const b = pb !== null && nums.includes(pb) ? pb : d.b;
  const va = vs.find((v) => v.version === a); const vb = vs.find((v) => v.version === b);
  const body = va && vb ? <Comparison state={state} graph={graph} va={va} vb={vb} /> : <p>No hay versiones que comparar.</p>;
  return (
    <div className="kit-view ver-view" data-testid="ver-compare">
      <OpStrip view={view} neutral={false} />
      <Panel id="ver-cat-h" title="Catálogo de versiones" hint={`${PID} · ${vs.length} versiones, incluidas las candidatas que no se publicaron`}>
        <DataTable caption="Versiones del producto ventas_por_ciudad con sus dependencias" head={['Versión', 'Estado', 'Bronze', 'Catálogo', 'Silver', 'Reglas', 'Contratos', 'Total', 'Contenido']}
          rows={vs.map((v) => [`@${v.version}`, statusAt(view, v, PUBLICATION_TEXT, locked), `@${v.manifest.bronzeVersion}`, v.manifest.catalogVersion ?? '—', `@${v.manifest.silverVersion}`, v.manifest.rulesVersion, contractText(v.manifest), money(totalOf(v)), v.purged ? 'purgado: solo manifiesto' : 'disponible'])} />
        {!hidden.has('ver:verdict') && <p className="kit-note" data-testid="ver-numbering">Decisión normativa del simulador: un candidato fallido o bloqueado consume su número de versión; las versiones no se borran ni se renumeran.</p>}
      </Panel>
      <div className="kit-toolbar">
        <VersionSelect id="ver-a" label="Versión A (antes)" value={a} versions={vs} onChange={setA} />
        <VersionSelect id="ver-b" label="Versión B (después)" value={b} versions={vs} onChange={setB} />
      </div>
      {body}
    </div>
  );
}

function Comparison({ state, graph, va, vb }: { state: LakeState; graph: LineageGraph; va: ProductVersion; vb: ProductVersion }) {
  const ma = va.manifest; const mb = vb.manifest;
  const sa = silverAt(state, ma.silverVersion); const sb = silverAt(state, mb.silverVersion);
  const rowsOf = (n: number) => state.bronzeVersions.find((x) => x.version === n)?.rowCount;
  const same = (x: string | number | null, y: string | number | null) => (x === y ? <Mark glyph="=" text="igual" kind="idle" /> : <Mark glyph="≠" text="distinto" kind="warn" />);
  const deps: [string, string, string, string | number | null, string | number | null][] = [
    ['Bronze', `@${ma.bronzeVersion} (${rowsOf(ma.bronzeVersion) ?? '?'} filas)`, `@${mb.bronzeVersion} (${rowsOf(mb.bronzeVersion) ?? '?'} filas)`, ma.bronzeVersion, mb.bronzeVersion],
    ['Catálogo', ma.catalogVersion ?? '—', mb.catalogVersion ?? '—', ma.catalogVersion, mb.catalogVersion],
    ['Silver', `@${ma.silverVersion}${sa ? (sa.purged ? ' (purgada)' : ` (${sa.rows.length} filas)`) : ''}`, `@${mb.silverVersion}${sb ? (sb.purged ? ' (purgada)' : ` (${sb.rows.length} filas)`) : ''}`, ma.silverVersion, mb.silverVersion],
    ['Reglas', ma.rulesVersion, mb.rulesVersion, ma.rulesVersion, mb.rulesVersion],
    ['Contratos', contractText(ma), contractText(mb), contractText(ma), contractText(mb)],
    ['Ejecución', ma.runId, mb.runId, ma.runId, mb.runId],
  ];
  const canDiff = sa && sb && !sa.purged && !sb.purged && va.publication !== 'failed' && vb.publication !== 'failed' && va.publication !== 'blocked' && vb.publication !== 'blocked';
  const sd = canDiff ? diffSilver(sa, sb) : null;
  const hasContent = (v: ProductVersion) => !v.purged && v.publication !== 'failed' && v.publication !== 'blocked';
  const pd = hasContent(va) && hasContent(vb) ? diffProducts(va, vb) : null;
  const rulesDiff = ma.rulesVersion !== mb.rulesVersion && RULESETS[ma.rulesVersion] && RULESETS[mb.rulesVersion] ? diffRules(RULESETS[ma.rulesVersion], RULESETS[mb.rulesVersion]) : null;
  const ca = contractSetOf(ma); const cb = contractSetOf(mb);
  const contractDiff = ca && cb && ca !== cb && CONTRACT_SETS[ca] && CONTRACT_SETS[cb] ? diffContracts(CONTRACT_SETS[ca], CONTRACT_SETS[cb]) : null;
  const la = lineageOf(graph, va); const lb = lineageOf(graph, vb);
  const ind = (n: number | null, id: string) => (n === null ? NOT_AVAILABLE : id === 'promedio' ? fmtAvg(n) : id === 'total' ? fmtCop(n) : fmtInt(n));
  return (
    <>
      <Panel id="ver-deps-h" title={`Dependencias del manifiesto: @${va.version} frente a @${vb.version}`}>
        <DataTable caption="Entradas de cada versión según su manifiesto" head={['Entrada', `@${va.version}`, `@${vb.version}`, 'Cambio']}
          rows={deps.map(([k, x, y, p, q]) => [k, x, y, same(p, q)])} />
        <ul aria-label="Cambios de reglas y contratos entre las dos versiones" data-testid="ver-rules-diff">
          {rulesDiff === null && contractDiff === null && <li>Reglas y contratos sin cambios entre las dos versiones (el contrato es otro eje de versión: puede cambiar sin que cambie el dataset).</li>}
          {rulesDiff?.added.map((r) => <li key={r.id}>Regla añadida en {rulesDiff.toVersion}: {r.id}@{r.version} ({r.kind}{r.field ? ` sobre ${r.field}` : ''})</li>)}
          {rulesDiff?.removed.map((r) => <li key={r.id}>Regla retirada: {r.id}</li>)}
          {rulesDiff?.changed.map((c) => <li key={c.id}>Regla modificada {c.id}: {c.changes.map((x) => `${x.field} ${x.from} → ${x.to}`).join('; ')}</li>)}
          {contractDiff?.map((c) => <li key={c.contractId}>Contrato {c.contractId}: {c.status === 'changed' ? c.changes.map((x) => `${x.what} ${x.from} → ${x.to}`).join('; ') : c.status}</li>)}
        </ul>
      </Panel>
      <Panel id="ver-recs-h" title="Registros agregados, modificados y excluidos">
        {sd ? (
          <ul data-testid="ver-silver-diff" aria-label="Diferencias de Silver">
            <li>Agregados a Silver: {sd.added.length ? sd.added.join(', ') : 'ninguno'}</li>
            <li>Excluidos de Silver: {sd.excluded.length ? sd.excluded.join(', ') : 'ninguno'}</li>
            <li>Modificados: {sd.modified.length ? sd.modified.map((m) => `${m.recordId} (${m.changes.map((c) => `${c.field}: ${c.from ?? '—'} → ${c.to ?? '—'}`).join('; ')})`).join(' · ') : 'ninguno'}</li>
          </ul>
        ) : <p className="kit-na" data-testid="ver-silver-na">{NOT_AVAILABLE}: el contenido de Silver de una de las dos versiones fue purgado por la retención; solo se conserva su manifiesto.</p>}
        {pd ? (
          <>
            <DataTable caption="Filas de ciudad que cambian entre las dos versiones" head={['Ciudad', 'Cambio', `@${va.version}`, `@${vb.version}`]}
              rows={pd.rows.length ? pd.rows.map((r) => [r.key, r.change === 'added' ? '+ añadida' : r.change === 'removed' ? '− eliminada' : '± modificada', r.from ? `${r.from.transactions} · ${fmtCop(r.from.total)}` : '—', r.to ? `${r.to.transactions} · ${fmtCop(r.to.total)}` : '—'])
                : [['—', 'sin cambios', '—', '—']]} />
            <DataTable caption="Indicadores que cambian entre las dos versiones" head={['Indicador', `@${va.version}`, `@${vb.version}`]}
              rows={pd.indicators.length ? pd.indicators.map((i) => [i.id, ind(i.from, i.id), ind(i.to, i.id)]) : [['—', 'sin cambios', 'sin cambios']]} />
          </>
        ) : <p className="kit-na" data-testid="ver-product-na">{NOT_AVAILABLE}: una de las dos versiones de Gold no tiene contenido (candidata fallida o bloqueada, o purgada por la retención); los indicadores no se muestran como 0.</p>}
      </Panel>
      <Panel id="ver-lineage-h" title="Linaje de cada versión" hint="registros contribuyentes con camino hasta Bronze">
        <Facts label="Linaje de las dos versiones" items={[
          [`@${va.version}`, `${la.linked} de ${la.total} con camino confirmado${va.purged ? ' (contenido purgado: reconstruido desde el manifiesto)' : ''}`],
          [`@${vb.version}`, `${lb.linked} de ${lb.total} con camino confirmado${vb.purged ? ' (contenido purgado: reconstruido desde el manifiesto)' : ''}`],
        ]} />
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 2 · consulta histórica, restauración, rollback, reprocesamiento y retroceso pedagógico
// ---------------------------------------------------------------------------------------------------------------

interface OpResult { id: string; label: string; versions: number; pointer: number | null; total: number | null; action: string; note: string; state: LakeState | null }

function simulate(state: LakeState, target: number, position: number, total: number): OpResult[] {
  const count = (s: LakeState) => versionsOf(s).length;
  const ptr = (s: LakeState) => s.published[PID];
  const tot = (s: LakeState) => totalOf(publishedOf(s, PID));
  const base = { versions: count(state), pointer: ptr(state), total: tot(state) };
  const found = goldAt(state, PID, target);
  const out: OpResult[] = [
    { id: 'query', label: 'Consulta histórica', ...base, action: '—', note: !found ? `No existe ${PID}@${target}` : found.purged ? `@${target}: contenido purgado, solo manifiesto` : `devuelve @${target}: ${money(totalOf(found))}`, state },
    { id: 'replay', label: 'Retroceso pedagógico de la animación', ...base, action: '—', note: `posición ${position} de ${total} de la reproducción; el lago no se toca`, state },
  ];
  const action = (id: string, label: string, r: { state: LakeState; action: { actionId: string } | null; error?: string }): OpResult => ({
    id, label, versions: count(r.state), pointer: ptr(r.state), total: tot(r.state), action: r.action?.actionId ?? '—', note: r.error ?? `${r.action ? 'acción registrada con responsable y motivo' : ''}`, state: r.error ? null : r.state,
  });
  out.push(action('restore', 'Restauración', restoreVersion(state, PID, target, ACTOR)));
  out.push(action('rollback', 'Rollback de la publicación', rollbackPublication(state, PID, target, ACTOR)));
  try {
    const r = runPipeline(state, { kind: 'reprocess' });
    out.push({ id: 'reprocess', label: 'Reprocesamiento desde Bronze', versions: count(r.state), pointer: ptr(r.state), total: tot(r.state), action: '—', note: `ejecución ${r.run.runId}: ${r.run.outcome === 'unchanged' ? 'el resultado es idéntico a lo publicado' : r.run.outcome === 'published' ? 'publicó una versión nueva' : `terminó ${r.run.outcome}`}`, state: r.state });
  } catch {
    out.push({ id: 'reprocess', label: 'Reprocesamiento desde Bronze', ...base, action: '—', note: 'no se pudo recalcular desde este estado del lago', state: null });
  }
  return out;
}

function effectText(base: { versions: number; pointer: number | null }, r: OpResult): ReactNode {
  const parts: string[] = [];
  if (r.versions !== base.versions) parts.push(`crea ${r.versions - base.versions} versión nueva`);
  if (r.pointer !== base.pointer) parts.push(`mueve el puntero de @${base.pointer ?? '—'} a @${r.pointer ?? '—'}`);
  return parts.length === 0 ? <Mark glyph="○" text="no modifica el lago" kind="idle" /> : <Mark glyph="●" text={parts.join(' y ')} kind="warn" />;
}

export function VerActionsView({ view, hidden }: StageViewProps) {
  const { state } = view.mr;
  const verdict = hidden.has('ver:verdict');
  const vs = useMemo(() => visibleVersions(view), [view]);
  const [pt, setT] = useState<number | null>(null);
  const nums = vs.map((v) => v.version);
  const d = defaults(view, vs);
  const target = pt !== null && nums.includes(pt) ? pt : d.a;
  const results = useMemo(() => simulate(state, target, view.position, view.total), [state, target, view.position, view.total]);
  const base = results[0];
  const timeline = (s: LakeState | null) => (s ? publicationTimeline(s, PID) : []);
  const after = (id: string) => results.find((r) => r.id === id)?.state ?? null;
  const tl = (title: string, s: LakeState | null) => (
    <DataTable caption={title} head={['Instante', 'Evento', 'Versión', 'Responsable', 'Motivo']}
      rows={s ? timeline(s).map((e) => [tickText(e.at), e.kind === 'publish' ? 'publicación' : e.kind === 'restore' ? 'restauración' : 'rollback', `@${e.version}`, e.by ?? '—', e.reason ?? '—']) : [['—', 'no disponible: la operación no se puede aplicar', '—', '—', '—']]} />
  );
  return (
    <div className="kit-view ver-view" data-testid="ver-actions">
      <OpStrip view={view} neutral={false} />
      <div className="kit-toolbar">
        <VersionSelect id="ver-target" label="Versión objetivo" value={target} versions={vs} onChange={setT} />
        <span className="kit-note">Las operaciones se simulan sobre una copia del lago: la ejecución abierta no cambia.</span>
      </div>
      <Panel id="ver-ops-h" title="Qué le pasa al lago con cada operación" hint={`objetivo ${PID}@${target}`}>
        <DataTable caption="Efecto medido de cada operación sobre versiones y puntero de publicación"
          head={['Operación', 'Efecto', 'Versiones después', 'Puntero vigente después', 'Total vigente después', 'Acción registrada', 'Resultado']}
          rows={results.map((r) => [r.label, effectText(base, r), String(r.versions), r.pointer === null ? 'ninguno' : `@${r.pointer}`, money(r.total), r.action, r.note || '—'])} />
      </Panel>
      <Panel id="ver-tl-h" title="Línea de tiempo de la publicación" hint="publicaciones, restauraciones y rollbacks de ventas_por_ciudad">
        <div className="kit-grid">
          {tl('Línea de tiempo de la ejecución abierta', state)}
          {tl(`Línea de tiempo tras restaurar @${target}`, after('restore'))}
          {tl(`Línea de tiempo tras el rollback a @${target}`, after('rollback'))}
        </div>
      </Panel>
      {verdict ? <Concealed what="Lectura de las operaciones" /> : (
        <Panel id="ver-verdict-h" title="Lectura de las operaciones">
          <ul data-testid="ver-verdict">
            <li>Consulta histórica y retroceso pedagógico solo leen: no crean versiones ni mueven el puntero. El retroceso pedagógico ni siquiera consulta una versión: reconstruye lo que mostraba la animación.</li>
            <li>Restauración copia una versión antigua como versión nueva: aumenta el número de versiones y la copiada no se toca.</li>
            <li>Rollback mueve el puntero a una versión que ya estuvo publicada: no crea versiones y exige responsable y motivo.</li>
            <li>Reprocesamiento recalcula desde Bronze: si el resultado coincide con lo publicado no hay versión nueva.</li>
          </ul>
        </Panel>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 3 · tiempos y versiones
// ---------------------------------------------------------------------------------------------------------------

export function VerTimesView({ view, hidden, locked }: StageViewProps) {
  const verdict = hidden.has('ver:verdict');
  const vs = useMemo(() => visibleVersions(view), [view]);
  const d = defaults(view, vs);
  const [pv, setV] = useState<number | null>(null);
  const v = vs.find((x) => x.version === pv) ?? vs.find((x) => x.version === d.b) ?? vs[vs.length - 1];
  if (!v) return <div className="kit-view"><p>No hay versiones de {PID}.</p></div>;
  const m = v.manifest;
  const t = m.times;
  return (
    <div className="kit-view ver-view" data-testid="ver-times">
      <OpStrip view={view} neutral={false} />
      <div className="kit-toolbar"><VersionSelect id="ver-times-sel" label="Versión" value={v.version} versions={vs} onChange={setV} /></div>
      <div className="kit-grid">
        <Panel id="ver-t4-h" title="Cuatro tiempos" hint={`${PID}@${v.version}`}>
          <DataTable caption="Los cuatro tiempos del manifiesto de la versión" head={['Tiempo', 'Qué responde', 'Valor']}
            rows={[
              ['Del dato', '¿Cuándo ocurrió la venta?', t ? (t.dataTime.from ? `${t.dataTime.from} a ${t.dataTime.to}` : '—') : NOT_AVAILABLE],
              ['De ingestión', '¿Cuándo llegó la última fila contribuyente a Bronze?', t ? tickText(t.ingestedAt) : NOT_AVAILABLE],
              ['De procesamiento', '¿Cuándo se calculó esta versión?', t ? tickText(t.processedAt) : NOT_AVAILABLE],
              ['De publicación', '¿Desde cuándo la ven los consumidores?', t ? tickText(t.publishedAt) : NOT_AVAILABLE],
            ]} />
          {m.restoredFrom && <p>Esta versión se creó por restauración de {m.restoredFrom.productId}@{m.restoredFrom.version}.</p>}
          {t?.publishedAt === null && <p className="kit-note">Sin instante de publicación: la versión es {statusAt(view, v, PUBLICATION_TEXT, locked)} y nunca llegó a publicarse.</p>}
        </Panel>
        <Panel id="ver-t2-h" title="Versión de dataset y versión de contrato" hint="dos ejes de versión distintos">
          <DataTable caption="Versiones de dataset y de contrato que usó la versión" head={['Eje', 'Elemento', 'Versión']}
            rows={[
              ['Dataset', 'Bronze', `@${m.datasetVersions?.bronze ?? m.bronzeVersion}`],
              ['Dataset', 'Catálogo', m.datasetVersions?.catalog ?? m.catalogVersion ?? '—'],
              ['Dataset', 'Silver', `@${m.datasetVersions?.silver ?? m.silverVersion}`],
              ['Reglas', 'Conjunto de reglas', m.rulesVersion],
              ...Object.entries(m.contractVersions).map(([k, ver]) => ['Contrato', k, `@${ver}`]),
            ]} />
        </Panel>
      </div>
      {verdict ? <Concealed what="Lectura de los tiempos y las versiones" /> : (
        <Panel id="ver-tv-h" title="Lectura de los tiempos y las versiones">
          <ul data-testid="ver-times-verdict">
            <li>El tiempo del dato describe el negocio; los otros tres describen el sistema. Una corrección tardía cambia el tiempo de procesamiento y de publicación, no el del dato.</li>
            <li>Una versión de dataset cambia cuando cambian los datos (Bronze, catálogo, Silver); una versión de contrato cambia cuando cambia el acuerdo (esquema, reglas, umbrales). Pueden cambiar de forma independiente.</li>
          </ul>
        </Panel>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Vista 4 · código
// ---------------------------------------------------------------------------------------------------------------

const FOCUS = [
  { id: 'query', text: 'Consulta histórica', note: 'Solo lectura: devuelve el contenido de una versión sin cambiar nada.' },
  { id: 'history', text: 'Historial', note: 'Lista las versiones registradas y sus operaciones.' },
  { id: 'restore', text: 'Restauración', note: 'Crea una versión nueva con el contenido de la antigua.' },
  { id: 'rollback', text: 'Rollback', note: 'Mueve el puntero de publicación; no es una función de la tabla.' },
  { id: 'reprocess', text: 'Reprocesamiento', note: 'Recalcula desde Bronze con las reglas y el catálogo indicados.' },
] as const;

export function VerCodeView({ view, reducedMotion }: StageViewProps) {
  const [focus, setFocus] = useState<(typeof FOCUS)[number]['id']>('query');
  return (
    <div className="kit-view ver-view" data-testid="ver-code">
      <OpStrip view={view} neutral={false} />
      <Panel id="ver-code-h" title="Código de las operaciones sobre versiones" hint="Sintaxis dependiente del motor (Delta Lake o Iceberg); la aplicación solo simula">
        <Choice label="Operación que se resalta" value={focus} options={FOCUS.map((x) => ({ id: x.id, text: x.text }))} onChange={setFocus} testId="ver-focus" />
        <ListingPane listings={VER_LISTINGS} focus={focus} annotation={FOCUS.find((x) => x.id === focus)?.note} instant={reducedMotion} />
      </Panel>
    </div>
  );
}

export const versionViews: readonly StageViewDef[] = [
  { id: 'ver-compare', label: 'Comparador', hint: 'Catálogo de versiones y comparador con dependencias, registros, indicadores y linaje', Component: VerCompareView },
  { id: 'ver-actions', label: 'Consultar y restaurar', hint: 'Consulta histórica, restauración, rollback, reprocesamiento y retroceso pedagógico', Component: VerActionsView },
  { id: 'ver-times', label: 'Tiempos y versiones', hint: 'Tiempos del dato, de ingestión, de procesamiento y de publicación; versiones de dataset y de contrato', Component: VerTimesView },
  { id: 'ver-code', label: 'Código', hint: 'Listados de consulta histórica, restauración, rollback y reprocesamiento', Component: VerCodeView },
];
