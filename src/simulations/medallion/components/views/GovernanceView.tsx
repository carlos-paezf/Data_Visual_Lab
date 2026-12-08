import { useState } from 'react';
import {
  canAccess, classify, DATASET_COLUMNS, exposedClassification, maskValue, maxClassification, minimize, PRODUCT_COLUMNS, pseudonymize, PSEUDONYMIZATION_NOTE, ROLE_LABEL, ROLES,
  type AccessLevel, type Role,
} from '../../domain/governance';
import type { Classification, LakeState, LayerId, ProductId } from '../../domain/types';
import { fmtCop } from '../../content/format';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/governance.css';

type PayloadLayer = 'bronze' | 'silver' | 'gold';
const HIDDEN = 'oculto durante la evaluación';

const MATRIX: readonly { id: string; layer: PayloadLayer; label: string }[] = [
  { id: 'bronze.ventas_raw', layer: 'bronze', label: 'bronze.ventas_raw' },
  { id: 'bronze.clientes_raw', layer: 'bronze', label: 'bronze.clientes_raw' },
  { id: 'receipts', layer: 'bronze', label: 'Recepciones de Bronze (metadatos)' },
  { id: 'silver.ventas', layer: 'silver', label: 'silver.ventas' },
  { id: 'gold.ventas_por_ciudad', layer: 'gold', label: 'gold.ventas_por_ciudad' },
  { id: 'gold.ventas_detalle', layer: 'gold', label: 'gold.ventas_detalle' },
];

/** Columnas que se muestran en el detalle de un rol (dataset, capa, columna). */
const DETAIL: readonly { dataset: string; layer: PayloadLayer; column: string }[] = [
  { dataset: 'bronze.clientes_raw', layer: 'bronze', column: 'customerId' }, { dataset: 'bronze.clientes_raw', layer: 'bronze', column: 'cityRaw' },
  { dataset: 'bronze.clientes_raw', layer: 'bronze', column: 'email' }, { dataset: 'bronze.clientes_raw', layer: 'bronze', column: 'documento' },
  { dataset: 'silver.ventas', layer: 'silver', column: 'customerId' }, { dataset: 'silver.ventas', layer: 'silver', column: 'customerToken' }, { dataset: 'silver.ventas', layer: 'silver', column: 'city' },
  { dataset: 'gold.ventas_detalle', layer: 'gold', column: 'customerToken' }, { dataset: 'gold.ventas_detalle', layer: 'gold', column: 'amountCop' },
  { dataset: 'gold.ventas_por_ciudad', layer: 'gold', column: 'total' },
];

const ACCESS: Readonly<Record<AccessLevel, { glyph: string; text: string }>> = {
  allow: { glyph: '✓', text: 'lee' }, masked: { glyph: '◐', text: 'enmascarado' }, deny: { glyph: '⛔', text: 'sin acceso' },
};
const CLASS_TEXT: Readonly<Record<Classification, string>> = { public: 'público', internal: 'interno', restricted: 'restringido' };
const CLASS_GLYPH: Readonly<Record<Classification, string>> = { public: '○', internal: '◧', restricted: '■' };
const LAYER_LABEL: Readonly<Record<PayloadLayer, string>> = { bronze: 'Bronze', silver: 'Silver', gold: 'Gold' };

function AccessBadge({ level }: { level: AccessLevel }) {
  const a = ACCESS[level];
  return <span className="gov-access" data-access={level}><span aria-hidden="true">{a.glyph}</span> {a.text}</span>;
}
function ClassBadge({ cls }: { cls: Classification }) {
  return <span className="gov-class" data-class={cls}><span aria-hidden="true">{CLASS_GLYPH[cls]}</span> {CLASS_TEXT[cls]}</span>;
}

/** Valores de muestra tomados del estado del motor (el cliente C01 y la venta R01). */
function sampleValues(state: LakeState, run: StageViewProps['view']['mr']['run']): { bronze: Record<string, string>; redacted: string[]; redactionAction: string | null; silver: Record<string, string>; goldDetail: Record<string, string>; goldCity: Record<string, string> } {
  const cat = state.bronze.find((b) => b.dataset === 'bronze.clientes_raw' && b.payload.customerId === 'C01');
  const sv = state.silverVersions.filter((s) => !s.purged && s.version <= (run.silverVersion ?? Infinity)).pop() ?? state.silverVersions.filter((s) => !s.purged).pop();
  const row = sv?.rows.find((r) => r.recordId === 'R01');
  const detailVersion = [...state.goldVersions].reverse().find((g) => g.productId === 'ventas_detalle' && g.publication === 'published' && !g.purged);
  const detail = detailVersion?.rows.find((r) => r.kind === 'detail' && r.recordId === 'R01');
  const cityVersion = [...state.goldVersions].reverse().find((g) => g.productId === 'ventas_por_ciudad' && g.publication === 'published' && !g.purged);
  const city = cityVersion?.rows.find((r) => r.kind === 'city' && r.city === 'Bogotá');
  return {
    bronze: cat ? { ...cat.payload } : {}, redacted: cat?.redaction ? [...cat.redaction.attributes] : [], redactionAction: cat?.redaction?.actionId ?? null,
    silver: row ? { customerId: row.customerId, customerToken: row.customerToken ?? '—', city: row.city } : {},
    goldDetail: detail && detail.kind === 'detail' ? { customerToken: detail.customerToken ?? '—', city: detail.city, amountCop: fmtCop(detail.amountCop) } : {},
    goldCity: city && city.kind === 'city' ? { city: city.city, total: fmtCop(city.total) } : {},
  };
}

const layerDatasets = (layer: PayloadLayer): string[] => Object.keys(DATASET_COLUMNS).filter((d) => d.startsWith(`${layer}.`));

interface PolicyRow { readonly id: string; readonly label: string; readonly scope: 'principio' | 'escenario'; readonly cells: Readonly<Record<PayloadLayer, string>> }

function policyRows(state: LakeState, sample: ReturnType<typeof sampleValues>): PolicyRow[] {
  const cls = (layer: PayloadLayer) => {
    const cols = layerDatasets(layer).flatMap((d) => DATASET_COLUMNS[d]);
    const restricted = [...new Set(cols.filter((c) => classify(c) === 'restricted'))];
    return `máxima: ${CLASS_TEXT[maxClassification(cols.map(classify))]}${restricted.length ? ` (restringidos: ${restricted.join(', ')})` : ''}`;
  };
  const roles = (layer: PayloadLayer) => {
    const ds = layer === 'bronze' ? 'bronze.clientes_raw' : layer === 'silver' ? 'silver.ventas' : 'gold.ventas_detalle';
    const levels = ROLES.map((r) => canAccess(r, layer, ds).access);
    return `${levels.filter((l) => l !== 'deny').length} de ${ROLES.length} roles leen ${ds}${levels.includes('masked') ? ` (${levels.filter((l) => l === 'masked').length} con valores enmascarados)` : ''}`;
  };
  const sampleCatalog = Object.keys(sample.bronze).length ? sample.bronze : { customerId: 'C01', cityRaw: '', catalogVersion: '', email: '', documento: '' };
  const mini = minimize(sampleCatalog);
  const email = sample.bronze.email;
  const actions = state.actions ?? [];
  const redactedRows = state.bronze.filter((b) => b.redaction).length;
  const purged = state.silverVersions.filter((s) => s.purged).length + state.goldVersions.filter((g) => g.purged).length;
  return [
    { id: 'clasificacion', label: 'Clasificación', scope: 'escenario', cells: { bronze: cls('bronze'), silver: cls('silver'), gold: cls('gold') } },
    { id: 'acceso', label: 'Acceso', scope: 'escenario', cells: { bronze: roles('bronze'), silver: roles('silver'), gold: roles('gold') } },
    { id: 'minimizacion', label: 'Minimización', scope: 'principio', cells: {
      bronze: 'No minimiza: conserva el payload tal como llegó (append-only).',
      silver: `Descarta ${mini.dropped.length ? mini.dropped.join(' y ') : 'los atributos restringidos'}; conserva ${Object.keys(mini.kept).filter((k) => k === 'customerId').join(', ') || 'la clave'} como clave interna.`,
      gold: `Solo lo necesario: ${PRODUCT_COLUMNS.ventas_detalle.join(', ')}. El agregado no expone clientes.` } },
    { id: 'enmascaramiento', label: 'Enmascaramiento', scope: 'principio', cells: {
      bronze: email ? `Roles técnicos ven el valor enmascarado: ${maskValue(email)}.` : 'Los atributos restringidos ya fueron eliminados por retención.',
      silver: 'No hay atributos restringidos que enmascarar.', gold: 'No hay atributos restringidos que enmascarar.' } },
    { id: 'seudonimizacion', label: 'Seudonimización (simulada)', scope: 'principio', cells: {
      bronze: 'No aplica: conserva el código de cliente.', silver: `customerId C01 → ${pseudonymize('C01')} (token determinista con sal fija).`, gold: 'Expone solo el token del cliente en el detalle.' } },
    { id: 'retencion', label: 'Retención', scope: 'escenario', cells: {
      bronze: `Elimina de forma controlada los atributos restringidos tras N versiones${redactedRows ? `; ${redactedRows} fila(s) ya depuradas` : ''}.`,
      silver: `Conserva las últimas versiones; la vigente nunca se purga${purged ? `; ${purged} versión(es) purgadas en total` : ''}.`, gold: 'Igual que Silver: el manifiesto se conserva aunque se purgue el contenido.' } },
    { id: 'auditoria', label: 'Auditoría', scope: 'principio', cells: {
      bronze: `${state.receipts.length} recepciones registradas (también las repetidas y las fallidas).`,
      silver: `${state.silverVersions.length} versión(es) con sus comprobaciones y su cuarentena.`, gold: `${state.goldVersions.length} versión(es) con manifiesto; ${actions.length} acción(es) de gobernanza registradas.` } },
    { id: 'aprobacion', label: 'Aprobación', scope: 'escenario', cells: {
      bronze: 'El Data Owner autoriza el acceso a atributos restringidos.', silver: 'El Data Steward aprueba reglas y excepciones.', gold: 'El Data Owner aprueba el producto y la lista de consumidores.' } },
    { id: 'publicacion', label: 'Publicación', scope: 'principio', cells: {
      bronze: 'No se publica a consumidores.', silver: 'No se publica a consumidores: alimenta a Gold.', gold: 'Compuerta gold→consumo: ninguna columna supera la clasificación autorizada.' } },
    { id: 'eliminacion', label: 'Eliminación controlada', scope: 'principio', cells: {
      bronze: `Acción registrada con responsable, motivo y hash de evidencia${actions.some((a) => a.kind === 'retention-delete-attributes') ? '; ya hay una registrada' : ''}.`,
      silver: 'La purga de contenido queda registrada; nunca es silenciosa.', gold: 'La purga de contenido queda registrada; la versión vigente se conserva.' } },
  ];
}

const KIND_TEXT: Readonly<Record<string, string>> = {
  'retention-delete-attributes': 'eliminación controlada de atributos restringidos', 'retention-purge': 'purga de contenido por retención', rollback: 'rollback', restore: 'restauración',
};

/** Vista del capítulo 14: roles, clasificación, acceso por capa, minimización, retención y exposición de un atributo restringido. */
export function GovernanceView({ view, hidden, locked }: StageViewProps) {
  const { state, run } = view.mr;
  const [role, setRole] = useState<Role>('consumidor');
  const sample = sampleValues(state, run);
  const policies = policyRows(state, sample);
  const concealMatrix = hidden.has('gov:matrix');
  const concealDetail = hidden.has('gov:roledetail');
  const concealLayers = hidden.has('gov:layers');
  const concealExposure = hidden.has('gov:exposure');
  const concealRetention = hidden.has('gov:retention');

  const columns = run.request.productColumns ?? {};
  const exposure = exposedClassification(columns, ['ventas_por_ciudad', 'ventas_detalle']);
  const productRows = (['ventas_por_ciudad', 'ventas_detalle'] as ProductId[]).map((p) => ({ product: p, columns: columns[p] ?? PRODUCT_COLUMNS[p] }));
  const gate = run.gates.find((g) => g.gate === 'gold→consumo');
  const check = gate?.checks.find((c) => c.ruleId === 'GC-CLASIFICACION' || c.checkId.includes('GC-CLASIFICACION'));
  const detailGold = state.goldVersions.filter((g) => g.productId === 'ventas_detalle');
  const actions = state.actions ?? [];
  const redacted = state.bronze.filter((b) => b.redaction);

  const valueOf = (d: (typeof DETAIL)[number]): string => {
    const raw = d.dataset === 'bronze.clientes_raw' ? sample.bronze[d.column] : d.dataset === 'silver.ventas' ? sample.silver[d.column]
      : d.dataset === 'gold.ventas_detalle' ? sample.goldDetail[d.column] : sample.goldCity[d.column];
    if (raw === undefined) return sample.redacted.includes(d.column) ? `eliminado por retención (${sample.redactionAction})` : 'sin valor en la ejecución';
    return raw;
  };

  return (
    <div className="gov" data-testid="governance-view">
      <p className="gov-warn" data-testid="gov-simulated"><b>Simulación.</b> No se implementa seguridad real: la aplicación decide y enmascara sobre datos ficticios (correos de ejemplo.test y documentos de prueba). {PSEUDONYMIZATION_NOTE}</p>

      <section aria-label="Clasificación de atributos" className="gov-block">
        <h3>Clasificación de atributos</h3>
        <table className="gov-table" data-testid="gov-classification">
          <caption>Clasificación por atributo (decisión de gobernanza del escenario; un atributo desconocido se trata como restringido)</caption>
          <thead><tr><th scope="col">Atributo</th><th scope="col">Clasificación</th><th scope="col">Dónde existe</th></tr></thead>
          <tbody>
            {['customerId', 'cliente', 'cityRaw', 'email', 'documento', 'customerToken', 'importe', 'amountCop'].map((a) => (
              <tr key={a}>
                <th scope="row"><code>{a}</code></th><td><ClassBadge cls={classify(a)} /></td>
                <td>{Object.entries(DATASET_COLUMNS).filter(([, cols]) => cols.includes(a)).map(([d]) => d).join(', ') || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="muted gov-note"><b>Decisión del escenario, no principio general:</b> <code>cliente</code> es interno porque es un código opaco ficticio (C01); los atributos personales (<code>email</code>, <code>documento</code>) son restringidos. Si el código fuese un documento real, el Data Owner lo clasificaría como restringido.</p>
      </section>

      <section aria-label="Roles y acceso" className="gov-block">
        <h3>Roles y acceso por capa</h3>
        <table className="gov-table gov-matrix" data-testid="gov-matrix">
          <caption>Decisión de acceso (canAccess) de cada rol sobre cada dataset. El acceso a una capa no concede acceso a las anteriores.</caption>
          <thead><tr><th scope="col">Rol</th>{MATRIX.map((m) => <th key={m.id} scope="col">{m.label}</th>)}</tr></thead>
          <tbody>
            {ROLES.map((r) => (
              <tr key={r} data-selected={r === role}>
                <th scope="row"><button type="button" className="gov-pick" aria-pressed={r === role} onClick={() => setRole(r)} data-testid={`gov-role-${r}`}>{ROLE_LABEL[r]}</button></th>
                {MATRIX.map((m) => (
                  <td key={m.id}>{concealMatrix ? <span className="locked" title={HIDDEN}>·</span> : <AccessBadge level={canAccess(r, m.layer, m.id).access} />}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {concealMatrix && <p className="locked">La decisión de cada rol se oculta durante la evaluación; use la clasificación y las capas para razonarla.</p>}
      </section>

      <section aria-label={`Qué ve el rol ${ROLE_LABEL[role]}`} className="gov-block" data-testid="gov-roledetail" data-role={role}>
        <h3>Qué ve el rol: {ROLE_LABEL[role]}</h3>
        <table className="gov-table">
          <caption>Valor de muestra (cliente C01, venta R01) por columna, según la decisión de acceso</caption>
          <thead><tr><th scope="col">Capa</th><th scope="col">Dataset · columna</th><th scope="col">Clasificación</th><th scope="col">Acceso</th><th scope="col">Valor que ve</th><th scope="col">Motivo</th></tr></thead>
          <tbody>
            {DETAIL.map((d) => {
              const dec = canAccess(role, d.layer as LayerId, d.dataset, d.column);
              const raw = valueOf(d);
              const shown = dec.access === 'allow' ? raw : dec.access === 'masked' ? (raw.startsWith('eliminado') || raw.startsWith('sin valor') ? raw : maskValue(raw)) : '—';
              return (
                <tr key={`${d.dataset}.${d.column}`}>
                  <th scope="row">{LAYER_LABEL[d.layer]}</th><td><code>{d.dataset}.{d.column}</code></td><td><ClassBadge cls={classify(d.column)} /></td>
                  {concealDetail ? <td colSpan={3}><span className="locked">{HIDDEN}</span></td>
                    : <><td><AccessBadge level={dec.access} /></td><td><code>{shown}</code></td><td className="gov-reason">{dec.reason}</td></>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section aria-label="Tratamiento por capa" className="gov-block">
        <h3>Políticas por capa</h3>
        {concealLayers ? <p className="locked" data-testid="gov-layers-hidden">El tratamiento de cada capa se oculta durante la evaluación.</p> : (
          <table className="gov-table gov-layers" data-testid="gov-layers">
            <caption>Diez políticas por capa. «Principio» vale en general; «escenario» es una decisión de este caso.</caption>
            <thead><tr><th scope="col">Política</th><th scope="col">Alcance</th><th scope="col">Bronze</th><th scope="col">Silver</th><th scope="col">Gold</th></tr></thead>
            <tbody>
              {policies.map((p) => (
                <tr key={p.id}><th scope="row">{p.label}</th><td><span className="gov-scope" data-scope={p.scope}>{p.scope === 'principio' ? 'Principio general' : 'Decisión del escenario'}</span></td><td>{p.cells.bronze}</td><td>{p.cells.silver}</td><td>{p.cells.gold}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-label="Productos y exposición" className="gov-block" data-testid="gov-exposure-block">
        <h3>Columnas que expone cada producto</h3>
        <table className="gov-table" data-testid="gov-product-columns">
          <caption>Columnas configuradas por producto y su clasificación más alta</caption>
          <thead><tr><th scope="col">Producto</th><th scope="col">Columnas</th><th scope="col">Más alta</th></tr></thead>
          <tbody>
            {productRows.map((p) => (
              <tr key={p.product}><th scope="row"><code>{p.product}</code></th>
                <td>{p.columns.map((c) => <span key={c} className="gov-col" data-class={classify(c)}>{c} <span aria-hidden="true">{CLASS_GLYPH[classify(c)]}</span><span className="sr-only"> ({CLASS_TEXT[classify(c)]})</span></span>)}</td>
                <td><ClassBadge cls={maxClassification(p.columns.map(classify))} /></td></tr>
            ))}
          </tbody>
        </table>
        <div className="gov-exposure" data-testid="gov-exposure">
          {concealExposure ? <p className="locked">{HIDDEN}</p> : (
            <>
              <p><b>Compuerta gold→consumo:</b> {gate ? <span className="gov-gate" data-decision={gate.decision}>{gate.decision === 'blocked' ? '⛔ bloqueada' : gate.decision === 'authorized' ? '✓ autorizada' : gate.decision === 'partial' ? '◐ parcial' : 'requiere revisión'}</span> : 'no se evaluó'}
                {check ? <> · condición de clasificación: {check.status === 'fail' ? 'incumplida' : check.status === 'pass' ? 'cumplida' : check.status}{check.observed ? ` (observado ${check.observed})` : ''}</> : ''}</p>
              <p>{exposure.offenders.length > 0
                ? `Columnas restringidas expuestas por la configuración: ${exposure.offenders.join(', ')}.`
                : 'La configuración no expone columnas restringidas: ningún consumidor recibe atributos restringidos.'}</p>
              <ul className="gov-versions">
                {detailGold.map((g) => (
                  <li key={g.version}>ventas_detalle@{g.version}: {g.publication === 'published' ? 'publicada' : g.publication === 'superseded' ? 'reemplazada' : g.publication === 'blocked' ? 'bloqueada (no llegó a los consumidores)' : g.publication}
                    {state.published.ventas_detalle === g.version ? ' · versión vigente' : ''}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </section>

      <section aria-label="Retención y eliminación controlada" className="gov-block" data-testid="gov-retention">
        <h3>Retención y eliminación controlada</h3>
        {concealRetention ? <p className="locked">{HIDDEN}</p> : actions.length === 0 ? (
          <p className="muted">En este escenario no se ha aplicado ninguna retención: Bronze conserva todavía los atributos restringidos. La retención es una decisión de gobernanza (cuánto se conserva y cuándo se elimina), no inmutabilidad indefinida.</p>
        ) : (
          <>
            <ul className="gov-actions">
              {actions.map((a) => (
                <li key={a.actionId}><b>{a.actionId}</b> · {KIND_TEXT[a.kind] ?? a.kind} · capa {a.layer} · responsable: {a.by} · motivo: {a.reason} · evidencia conservada: {a.evidence.length} elemento(s)
                  {a.evidence[0]?.hash ? ` (p. ej. hash ${a.evidence[0].hash})` : ''}</li>
              ))}
            </ul>
            <p>Filas de Bronze depuradas: {redacted.length}. Cada una conserva su identidad y el hash del payload original; se eliminaron solo los atributos restringidos
              {redacted[0]?.redaction ? ` (${redacted[0].redaction.attributes.join(', ')})` : ''}. La publicación vigente no cambia de cifra con la retención.</p>
          </>
        )}
      </section>

      <p className="muted gov-note" data-testid="gov-limits"><b>Limitaciones.</b> Roles, clasificación y retención son decisiones de este escenario ficticio; las organizaciones reales las fijan con su Data Owner y su normativa. No hay autenticación, cifrado ni auditoría real.{locked ? '' : ' El Auditor lee metadatos, recepciones y manifiestos, no los atributos restringidos.'}</p>
    </div>
  );
}

export const governanceView: StageViewDef = {
  id: 'governance', label: 'Gobernanza', hint: 'Roles, clasificación, acceso por capa, minimización, retención y exposición de atributos restringidos', Component: GovernanceView,
};
