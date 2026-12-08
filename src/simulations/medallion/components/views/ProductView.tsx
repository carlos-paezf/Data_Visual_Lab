import { useState } from 'react';
import { fmtAvg, fmtCop, fmtInt, NOT_AVAILABLE } from '../../content/format';
import { CONTRACT_SETS, CONTRACTS_V1 } from '../../domain/contracts';
import { classify, PRODUCT_COLUMNS } from '../../domain/governance';
import { cityRowsOf, PRODUCT_IDS, PRODUCTS } from '../../domain/gold';
import type { Classification, GoldDetailRow, ProductId, ProductVersion } from '../../domain/types';
import { Choice, Concealed, DataTable, Facts, Mark, OpStrip, Panel, pct, pointerAt, statusAt, tickText, versionVisible } from './ProductKit';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/product.css';

/**
 * Explorador de productos de datos (capítulo 12): nombre, propósito, responsable, origen, contrato, versión, actualización, cobertura,
 * calidad, estado de publicación, consumidores y limitaciones de cada producto de Gold. Gold no es solo agregación: `ventas_detalle`
 * publica una fila por transacción para un consumidor autorizado.
 */

const CLASS_TEXT: Readonly<Record<Classification, string>> = { public: 'pública', internal: 'interna', restricted: 'restringida' };
const PUBLICATION_TEXT: Readonly<Record<ProductVersion['publication'], string>> = {
  computed: 'calculada', candidate: 'candidata', published: 'publicada y vigente', blocked: 'candidata bloqueada', failed: 'candidata fallida', superseded: 'sustituida',
};
const QUALITY_TEXT: Readonly<Record<ProductVersion['qualityStatus'], string>> = {
  ok: 'sin observaciones', warnings: 'con advertencias', 'with-exceptions': 'con excepciones autorizadas', blocked: 'bloqueada', failed: 'fallida',
};

export function ProductExplorerView({ view, hidden, locked }: StageViewProps) {
  const { state } = view.mr;
  const verdict = hidden.has('prod:verdict');
  const [pid, setPid] = useState<ProductId>('ventas_por_ciudad');
  const product = PRODUCTS.find((p) => p.id === pid) ?? PRODUCTS[0];
  // R4-03: la versión vigente es la de la posición actual (el puntero cambia al publicar), y solo hay versiones ya creadas.
  const nowVersion = pointerAt(view, pid).now;
  const live = nowVersion === null ? undefined : state.goldVersions.find((g) => g.productId === pid && g.version === nowVersion);
  const versions = state.goldVersions.filter((g) => g.productId === pid && versionVisible(view, g));
  const latest = versions[versions.length - 1];
  const shown = live ?? latest;
  const m = shown?.manifest;
  const contract = (m && CONTRACT_SETS[m.contractVersions[product.contract] ?? '']?.find((c) => c.id === product.contract)) ?? CONTRACTS_V1.find((c) => c.id === product.contract);
  const columns = PRODUCT_COLUMNS[pid];
  const hasRows = !!live && !live.purged;
  const cities = live ? cityRowsOf(live) : [];
  const details = live ? (live.rows.filter((r): r is GoldDetailRow => r.kind === 'detail')) : [];
  const indicator = (id: string) => live?.indicators.find((i) => i.id === id);
  const indText = (id: string, f: (n: number) => string) => { const i = indicator(id); return i === undefined ? '—' : i.value === null ? `${NOT_AVAILABLE} (${i.reason ?? 'no calculable'})` : f(i.value); };
  const aggVersion = pointerAt(view, 'ventas_por_ciudad').now;
  const aggregate = state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === (aggVersion ?? -1));
  return (
    <div className="kit-view prod-view" data-testid="prod-explorer">
      <OpStrip view={view} neutral={false} />
      <div className="kit-toolbar">
        <Choice label="Producto de datos" value={pid} options={PRODUCT_IDS.map((id) => ({ id, text: id }))} onChange={setPid} testId="prod-choice" />
      </div>
      <Panel id="prod-card-h" title={pid} hint="tarjeta del producto de datos" testId="prod-card">
        <Facts label={`Ficha de ${pid}`} items={[
          ['Propósito', product.purpose],
          ['Responsable', product.owner],
          ['Origen', m ? `Silver@${m.silverVersion} ← Bronze@${m.bronzeVersion} · catálogo ${m.catalogVersion ?? '—'} · ${m.rulesVersion} · ejecución ${m.runId}` : NOT_AVAILABLE],
          ['Contrato', contract ? `${contract.id}@${contract.version} · consumidor ${contract.consumer} · compatibilidad ${contract.compatibility} · clasificación ${CLASS_TEXT[contract.classification]}` : product.contract],
          ['Versión vigente', live ? `@${live.version}` : 'ninguna: no hay publicación vigente'],
          ['Última versión candidata', latest ? `@${latest.version} · ${statusAt(view, latest, PUBLICATION_TEXT, locked)}` : 'ninguna'],
          ['Actualización (publicación)', live ? tickText(live.manifest.publishedAt) : NOT_AVAILABLE],
          ['Completitud de fuentes', live?.completeness ? <Mark key="sc" glyph={live.completeness.sourcesComplete ? '✓' : '✕'} text={live.completeness.sourcesComplete ? `completa (${pct(live.completeness.sourceCoverage)} de las fuentes esperadas)` : `incompleta: faltan ${live.completeness.missingSources.join(', ') || 'filas de Bronze sin cubrir'}${live.completeness.noReceiptSources.length ? ` (sin filas persistidas en Bronze: ${live.completeness.noReceiptSources.join(', ')}; ausencia de evidencia, no un fallo comprobado)` : ''}`} kind={live.completeness.sourcesComplete ? 'ok' : 'bad'} /> : NOT_AVAILABLE],
          ...(live?.completeness?.excludedSources?.length ? [['Fuentes excluidas por declaración', live.completeness.excludedSources.join(', ')] as [string, string]] : []),
          ['Cobertura de registros', live?.completeness ? `${pct(live.completeness.recordCoverage)} (${live.completeness.acceptedRecords} de ${live.completeness.evaluatedRecords} registros evaluados llegaron al producto)${live.completeness.partialRecords ? ' · parcial: algún registro evaluado no llegó' : ''} · ${live.completeness.recordNote}` : NOT_AVAILABLE],
          ['Cobertura', live ? `${pct(live.coverage)} de los registros evaluados aceptados${live.completeness ? ` · ${live.completeness.note}` : ''}` : NOT_AVAILABLE],
          ...(latest?.review && !locked ? [['Revisión pendiente', `${latest.review.responsible} · compuerta ${latest.review.gate}: ${latest.review.reason} · registros del candidato: ${latest.review.candidateRecordIds.join(', ') || 'ninguno'} · ${latest.review.limitation}`] as [string, string]] : []),
          ['Calidad', live ? QUALITY_TEXT[live.qualityStatus] : NOT_AVAILABLE],
          ['Estado de publicación', live ? <Mark key="p" glyph="✓" text={statusAt(view, live, PUBLICATION_TEXT, locked)} kind="ok" /> : <Mark key="p" glyph="○" text={latest ? statusAt(view, latest, PUBLICATION_TEXT, locked) : 'sin versiones'} kind="warn" />],
          ['Consumidores', product.consumers.join(', ')],
        ]} />
        {pid === 'ventas_por_ciudad' && live && (
          <Facts label="Indicadores de la versión vigente" items={[
            ['Transacciones', indText('transacciones', fmtInt)], ['Total', indText('total', fmtCop)], ['Promedio por transacción', indText('promedio', fmtAvg)],
          ]} />
        )}
        <ul aria-label={`Limitaciones de ${pid}`}>{product.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
      </Panel>
      <Panel id="prod-cols-h" title="Columnas expuestas y clasificación" hint="el acceso a Gold no concede acceso a Bronze">
        <DataTable caption={`Columnas que publica ${pid} y su clasificación`} head={['Columna', 'Clasificación']}
          rows={columns.map((c) => [c, <Mark key={c} glyph={classify(c) === 'restricted' ? '⛔' : '●'} text={CLASS_TEXT[classify(c)]} kind={classify(c) === 'restricted' ? 'bad' : 'idle'} />])} />
        {pid === 'ventas_detalle' && <p className="kit-note">El token del cliente es un seudónimo determinista (seudonimización simulada, no anonimización): el identificador del cliente no se publica.</p>}
      </Panel>
      <Panel id="prod-rows-h" title="Contenido de la versión vigente" hint={live ? `${pid}@${live.version}` : undefined}>
        {!live ? <p className="kit-na" data-testid="prod-no-live">{NOT_AVAILABLE}: este producto no tiene una versión vigente en esta ejecución; sus indicadores no se muestran como 0.</p>
          : !hasRows ? <p className="kit-na">{NOT_AVAILABLE}: el contenido de esta versión fue purgado por la retención.</p>
            : pid === 'ventas_por_ciudad' ? (
              <DataTable caption="Filas de ciudad de ventas_por_ciudad con sus registros contribuyentes" head={['Ciudad', 'Transacciones', 'Total', 'Registros contribuyentes']}
                rows={cities.map((r) => [r.city, String(r.transactions), fmtCop(r.total), r.contributingRecordIds.join(', ')])} />
            ) : (
              <DataTable caption="Filas de ventas_detalle: una por transacción aceptada" head={['Transacción', 'Registro', 'Cliente (token)', 'Ciudad', 'Importe', 'Fecha de venta']}
                rows={details.map((r) => [r.txnId, r.recordId, r.customerToken ?? '—', r.city, fmtCop(r.amountCop), r.saleDate ?? '—'])} />
            )}
      </Panel>
      <Panel id="prod-ver-h" title="Versiones del producto" hint="las candidatas fallidas o bloqueadas también consumen número">
        <DataTable caption={`Versiones de ${pid}`} head={['Versión', 'Estado', 'Filas', 'Registros contribuyentes']}
          rows={versions.map((v) => [`@${v.version}`, statusAt(view, v, PUBLICATION_TEXT, locked), v.purged || v.publication === 'failed' || v.publication === 'blocked' ? NOT_AVAILABLE : String(v.rows.length), v.purged || v.publication === 'failed' || v.publication === 'blocked' ? NOT_AVAILABLE : String(v.manifest.contributingRecordIds.length)])} />
      </Panel>
      {verdict ? <Concealed what="Lectura del producto" /> : (
        <Panel id="prod-verdict-h" title="Lectura del producto">
          <p data-testid="prod-verdict">
            {pid === 'ventas_detalle'
              ? `Gold no significa «siempre agregado»: ${pid} publica una fila por transacción aceptada${hasRows ? ` (${details.length} frente a ${aggregate ? cityRowsOf(aggregate).length : '—'} filas de ciudad del agregado)` : ''}, preparada para un consumidor autorizado y con las columnas permitidas por su contrato.`
              : `${pid} agrega solo filas aceptadas de Silver para la dirección comercial y no expone clientes; es un recorte hecho para un consumo concreto, no la definición de Gold.`}
          </p>
        </Panel>
      )}
    </div>
  );
}

export const productViews: readonly StageViewDef[] = [
  { id: 'prod-explorer', label: 'Productos de datos', hint: 'Explorador de los productos de Gold: ficha, contrato, columnas, versiones y consumidores', Component: ProductExplorerView },
];
