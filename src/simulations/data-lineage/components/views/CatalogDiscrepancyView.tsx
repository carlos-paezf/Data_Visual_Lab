import { DISCREPANCY_LABEL, EDGE_KIND_LABEL, REASON_LABEL, STATUS_LABEL, fmtInt, plural } from '../../content/format';
import type { EdgeKind, StatusReason } from '../../domain';
import { Masked, StatusBadge } from '../bits';
import type { StageViewProps } from './types';

const LEVELS = [['table', 'Tablas'], ['column', 'Columnas'], ['run', 'Ejecuciones']] as const;

/** Catálogo frente a observado: aristas confirmadas, declaradas, inferidas y desconocidas, con sus discrepancias y el motivo de cada una. */
/** Quién afirma la arista: solo el estado y el origen, sin interpretar la evidencia (la explicación va bajo `catalog:why`). */
function assertedBy(status: string, discrepancy: string | null | undefined): string {
  if (discrepancy === 'not-in-catalog') return 'la ejecución';
  if (discrepancy === 'contradicted-by-run' || discrepancy === 'unverifiable') return 'el catálogo';
  return status === 'declared' ? 'el catálogo' : status === 'confirmed' ? 'la ejecución' : 'ninguna fuente directa';
}

export function CatalogDiscrepancyView({ view, hidden }: StageViewProps) {
  const m = view.catalog;
  if (!m) return null;
  const d = m.discrepancies;
  return (
    <div className="dl-an dl-catalog" data-testid="catalog-view">
      {hidden.has('catalog:summary') ? <p className="dl-summary" data-testid="catalog-summary"><Masked what="Resumen del catálogo" /></p> : (
        <p className="dl-summary" data-testid="catalog-summary">
          El catálogo declara <b>{plural(m.declaredInCatalog, 'arista', 'aristas')}</b>; las ejecuciones confirman <b>{fmtInt(m.observedConfirmed)}</b> de las {fmtInt(m.total)} aristas del grafo.
          {' '}Discrepancias: <b data-testid="catalog-disc">{fmtInt(d.notInCatalog + d.contradicted + d.unverifiable)}</b> ({fmtInt(d.notInCatalog)} no declaradas, {fmtInt(d.contradicted)} contradichas, {fmtInt(d.unverifiable)} sin verificar).
        </p>
      )}
      <section className="dl-box" aria-label="Estado de las aristas por nivel" data-testid="catalog-matrix">
        <h4>Aristas por nivel y estado</h4>
        {hidden.has('catalog:matrix') ? <Masked what="Aristas por nivel" /> : (
          <table className="dl-table">
            <thead><tr><th scope="col">Nivel</th><th scope="col">{STATUS_LABEL.confirmed}</th><th scope="col">{STATUS_LABEL.declared}</th><th scope="col">{STATUS_LABEL.inferred}</th><th scope="col">{STATUS_LABEL.unknown}</th></tr></thead>
            <tbody>
              {LEVELS.map(([lv, name]) => (
                <tr key={lv} data-level={lv}><th scope="row">{name}</th><td>{fmtInt(m.byLevel[lv].confirmed)}</td><td>{fmtInt(m.byLevel[lv].declared)}</td><td>{fmtInt(m.byLevel[lv].inferred)}</td><td>{fmtInt(m.byLevel[lv].unknown)}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <div className="dl-an-grid">
        <section className="dl-box" aria-label="Aristas sin confirmar o con discrepancia" data-testid="catalog-edges">
          <h4>Sin confirmar o con discrepancia</h4>
          {hidden.has('catalog:edges') ? <Masked what="Aristas con discrepancia" /> : (
            m.flagged.length === 0 ? <p className="muted" data-testid="catalog-edges-empty">Ninguna: el catálogo y las ejecuciones coinciden en todas las aristas.</p> : (
              <>
                <ul className="dl-evidence">
                  {m.flagged.map((e) => (
                    <li key={e.id} data-status={e.status} data-discrepancy={e.discrepancy ?? ''}>
                      <code>{e.from}</code> → <code>{e.to}</code> <b>{EDGE_KIND_LABEL[e.kind as EdgeKind] ?? e.kind}</b> <StatusBadge status={e.status as 'confirmed'} />
                      {' '}<span className="muted" data-testid="catalog-asserts">Lo afirma: {assertedBy(e.status, e.discrepancy)}.</span>
                      {!hidden.has('catalog:why') && <span className="muted" data-testid="catalog-why"> {REASON_LABEL[e.reason as StatusReason] ?? e.reason}{e.discrepancy ? `; ${DISCREPANCY_LABEL[e.discrepancy] ?? e.discrepancy}` : ''}</span>}
                    </li>
                  ))}
                </ul>
                {m.moreFlagged > 0 && <p className="muted" data-testid="catalog-more">Y {plural(m.moreFlagged, 'arista más', 'aristas más')} que este listado no muestra.</p>}
              </>
            )
          )}
        </section>
        <section className="dl-box" aria-label="Completitud del linaje" data-testid="catalog-complete">
          <h4>Completitud</h4>
          {hidden.has('catalog:record') && hidden.has('catalog:reads') ? <Masked what="Completitud" /> : (
            <ul className="dl-evidence">
              {!hidden.has('catalog:reads') && <li data-testid="catalog-noevidence">Ejecuciones sin evidencia: {m.runsWithoutEvidence.length === 0 ? 'ninguna' : m.runsWithoutEvidence.join(', ')}.</li>}
              {!hidden.has('catalog:reads') && <li data-testid="catalog-incomplete">Ejecuciones con lecturas no declaradas: {m.runsWithIncompleteReads.length === 0 ? 'ninguna' : m.runsWithIncompleteReads.join(', ')}.</li>}
              {!hidden.has('catalog:record') && m.unknownRecord && <li data-testid="catalog-record">Fila {m.unknownRecord.node}: {plural(m.unknownRecord.unknownEdges, 'arista desconocida', 'aristas desconocidas')}{m.unknownRecord.unknownNodes.length > 0 && <> hacia <code>{m.unknownRecord.unknownNodes.join(', ')}</code></>}.</li>}
              {!hidden.has('catalog:record') && <li data-testid="catalog-fn">Falsos negativos del impacto efectivo de cambiar C02 a Bogotá: <b>{m.falseNegatives === null ? '—' : fmtInt(m.falseNegatives)}</b>{m.falseNegatives && !hidden.has('catalog:reads') ? ' (linaje incompleto).' : '.'}</li>}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
