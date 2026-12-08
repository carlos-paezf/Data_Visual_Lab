import { InspectorPanel, PropertyList } from '../../../shared/inspectors/InspectorPanel';
import { fmtCop } from '../content/format';
import { impactOf, nodeId } from '../domain/lineage';
import type { CheckResult } from '../domain/types';
import { recordOf } from '../state/scenario';
import { ruleShort, type Ficha, type MedView } from '../state/view';

const STATUS_TEXT: Readonly<Record<Ficha['status'], string>> = {
  waiting: 'En la fuente: todavía no se ingiere', bronze: 'En Bronze: conservado, aún sin validar', accepted: 'Aceptado en Silver', rejected: 'Rechazado: en cuarentena de Silver',
  duplicate: 'Duplicado excedente: en cuarentena de Silver', held: 'Válido pero retenido: el gate no autorizó la promoción', gold: 'En Gold: contribuye a un indicador', published: 'Publicado en Consumo',
};
const CHECK_TEXT: Readonly<Record<CheckResult['status'], string>> = {
  pass: '✓ cumple', fail: '✕ incumple', 'not-applicable': '— no aplica', 'insufficient-evidence': '? evidencia insuficiente', 'technical-error': '✕ error técnico', pending: '… pendiente',
};

/** Inspector de registro: valor original, transformado, procedencia, reglas aplicadas, estado y linaje Bronze → Silver → Gold. */
export function RecordInspector({ view, recordId, hidden, onClose }: { view: MedView; recordId: string; hidden: ReadonlySet<string>; onClose: () => void }) {
  const ficha = view.fichas.find((f) => f.recordId === recordId);
  const src = recordOf(recordId);
  if (!ficha || !src) return null;
  const { state, run } = view.mr;
  const applied = run.operations.slice(0, view.position);
  const ingested = ficha.status !== 'waiting';
  const bronze = ingested ? state.bronze.find((b) => b.recordId === recordId && b.dataset === 'bronze.ventas_raw') : undefined;
  const silverV = state.silverVersions.find((s) => s.version === run.silverVersion);
  const silver = ['accepted', 'gold', 'published'].includes(ficha.status) ? silverV?.rows.find((r) => r.recordId === recordId) : undefined;
  const validated = applied.some((o) => o.kind === 'validate' && o.effect.recordIds.includes(recordId));
  const dedupe = applied.find((o) => o.kind === 'dedupe' && o.effect.recordIds.includes(recordId));
  const checks = validated ? (silverV?.checks.filter((c) => c.recordId === recordId) ?? []) : [];
  const blocked = ficha.status === 'rejected' || ficha.status === 'duplicate' || ficha.status === 'held';

  const chain: { id: string; kind: string; label: string }[] = [];
  if (bronze) {
    const down = impactOf(view.mr.graph, nodeId.bronze(bronze.rowId), { confirmedOnly: true });
    chain.push({ id: bronze.rowId, kind: 'Bronze', label: bronze.rowId });
    if (silver) chain.push(...down.filter((n) => n.kind === 'silver-row').map((n) => ({ id: n.id, kind: 'Silver', label: n.id.split(':').pop() ?? n.label })));
    if (ficha.status === 'gold' || ficha.status === 'published') {
      chain.push(...down.filter((n) => n.kind === 'gold-row' && n.id.startsWith('gold:ventas_por_ciudad@')).map((n) => ({ id: n.id, kind: 'Gold', label: n.label })));
      chain.push(...down.filter((n) => n.kind === 'indicator' && n.id.includes('ventas_por_ciudad')).map((n) => ({ id: n.id, kind: 'Indicador', label: n.label })));
    }
  }

  return (
    <InspectorPanel label={`Inspector del registro ${recordId}`} eyebrow="Inspector de registro" title={<span data-testid="inspector-title">{recordId} · transacción {src.payload.txn}</span>} onClose={onClose} closeLabel="Cerrar inspector de registro">
      <div className="med-insp" data-testid="inspector" data-record={recordId}>
        <section>
          <h3>Valor original (texto de origen)</h3>
          {!hidden.has('record:original') ? (
            <PropertyList items={[
              { label: 'Importe', value: <code data-testid="insp-importe">{src.payload.importe}</code> },
              { label: 'Fecha', value: <code data-testid="insp-fecha">{src.payload.fecha}</code> },
              { label: 'Cliente', value: <code>{src.payload.cliente}</code> },
              { label: 'Transacción', value: <code>{src.payload.txn}</code> },
            ]} />
          ) : <p className="locked">Valor original oculto en evaluación.</p>}
        </section>
        <section>
          <h3>Procedencia</h3>
          <PropertyList items={[
            { label: 'Fuente', value: `${src.sourceId} (${src.format})` },
            { label: 'Lote', value: bronze?.batchId ?? 'se asigna al ingerir' },
            { label: 'Evento', value: bronze?.eventId ?? 'se asigna al ingerir' },
            { label: 'Fila de Bronze', value: bronze?.rowId ?? 'aún no existe' },
          ]} />
        </section>
        <section>
          <h3>Valor transformado (Silver)</h3>
          {hidden.has('record:transformed') ? <p className="locked">Valor transformado oculto en evaluación.</p>
            : silver ? (
              <PropertyList items={[
                { label: 'Importe (COP)', value: <code data-testid="insp-amount">{fmtCop(silver.amountCop)}</code> },
                { label: 'Fecha', value: <code data-testid="insp-date">{silver.saleDate ?? '—'}</code> },
                { label: 'Ciudad', value: <code data-testid="insp-city">{silver.city}</code> },
                { label: 'Fila de Silver', value: silver.silverRowId },
              ]} />
            ) : <p className="muted" data-testid="insp-no-transformed">Todavía no hay valor transformado{blocked ? ': un registro bloqueado no se transforma' : ''}.</p>}
        </section>
        <section>
          <h3>Estado</h3>
          <p data-testid="insp-status"><b>{hidden.has('record:rules') && blocked ? 'Bloqueado' : STATUS_TEXT[ficha.status]}</b></p>
          {blocked && ficha.reason && !hidden.has('record:rules') && <p className="muted" data-testid="insp-reason">{ficha.reason}{ficha.ruleId ? ` (${ruleShort(ficha.ruleId)})` : ''}</p>}
        </section>
        <section>
          <h3>Reglas aplicadas y resultado</h3>
          {hidden.has('record:rules') ? <p className="locked">Reglas y resultado ocultos en evaluación.</p>
            : checks.length > 0 || dedupe ? (
              <ul className="med-checks" data-testid="insp-checks">
                {dedupe && <li data-status="fail"><b>{dedupe.ruleId}@{dedupe.ruleVersion}</b> ✕ excedente · {dedupe.evidence}</li>}
                {checks.map((c) => (
                  <li key={c.checkId} data-status={c.status}><b>{c.ruleId}@{c.ruleVersion}</b> {CHECK_TEXT[c.status]}{c.observed !== null ? ` · observado ${c.observed}` : ''} · esperado {c.expected}</li>
                ))}
              </ul>
            ) : <p className="muted">Silver todavía no evalúa este registro.</p>}
        </section>
        <section>
          <h3>Linaje</h3>
          {chain.length === 0 ? <p className="muted">Sin linaje todavía: el registro no ha llegado a Bronze.</p> : (
            <ol className="med-lineage" data-testid="insp-lineage" aria-label="Linaje del registro">
              {chain.map((n) => <li key={n.id} data-kind={n.kind}><i>{n.kind}</i> {n.label}</li>)}
            </ol>
          )}
          {blocked && !hidden.has('record:rules') && <p className="muted">El linaje se detiene en Silver: el registro no contribuye a Gold.</p>}
        </section>
      </div>
    </InspectorPanel>
  );
}
