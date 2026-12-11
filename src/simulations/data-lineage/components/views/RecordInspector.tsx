import { CLASSIFICATION_LABEL, EDGE_KIND_LABEL, EDGE_ROLE_LABEL, shortName } from '../../content/format';
import type { DatasetId } from '../../domain';
import type { Fate } from '../../state/model';
import { useDl } from '../../state/store';
import { Masked, StatusBadge, ValueText } from '../bits';
import type { StageViewProps } from './types';

const FATE_TEXT: Readonly<Record<Fate, string>> = {
  passed: 'Pasó: ninguna operación la apartó.',
  rejected: 'Rechazada por la regla de validación.',
  duplicate: 'Duplicada: otra fila con la misma clave se conservó.',
  orphan: 'Huérfana: no encontró cliente en la integración.',
  derived: 'Derivada: la produjo una operación a partir de otras filas.',
  pending: 'Todavía no existe en este paso de la reproducción.',
};

/** Inspector de una fila: valores según el rol (redacción del dominio), disposición y evidencia de la ejecución. */
export function RecordInspector({ view, hidden }: StageViewProps) {
  const m = view.records;
  const sel = useDl((s) => s.record);
  const setRecord = useDl((s) => s.setRecord);
  if (!m) return null;
  const rows = m.choices.find((c) => c.dataset === sel.dataset)?.rows ?? [];
  return (
    <div className="dl-records" data-testid="records-view">
      <div className="dl-toolbar" role="group" aria-label="Fila a inspeccionar">
        <label>Dataset{' '}
          <select value={sel.dataset} data-testid="record-dataset" onChange={(e) => { const d = e.target.value as DatasetId; setRecord({ dataset: d, ordinal: m.choices.find((c) => c.dataset === d)?.rows[0]?.ordinal ?? 1 }); }}>
            {m.choices.map((c) => <option key={c.dataset} value={c.dataset}>{c.dataset}</option>)}
          </select>
        </label>
        <label>Fila{' '}
          <select value={sel.ordinal} data-testid="record-row" onChange={(e) => setRecord({ dataset: sel.dataset, ordinal: Number(e.target.value) })}>
            {rows.map((r) => <option key={r.ordinal} value={r.ordinal}>{r.ordinal}. {r.identity}</option>)}
          </select>
        </label>
      </div>
      {m.status === 'invalid' ? <p className="muted" data-testid="record-invalid">{m.reason}</p> : (
        <>
          <section className="dl-box" aria-label="Valores de la fila" data-testid="record-values">
            <h4>Valores {m.version !== null ? `(v${m.version}${m.identity ? `, ${m.identity}` : ''})` : ''}</h4>
            {hidden.has('rec:values') ? <Masked what="Valores" /> : m.status === 'pending' ? <p className="muted">{m.reason ?? FATE_TEXT.pending}</p> : (
              <table className="dl-table">
                <thead><tr><th scope="col">Columna</th><th scope="col">Clasificación</th><th scope="col">Valor</th></tr></thead>
                <tbody>{m.columns.map((c) => (
                  <tr key={c.name} data-classification={c.classification}><th scope="row">{c.name}</th><td>{CLASSIFICATION_LABEL[c.classification]}</td><td><ValueText view={c.view} /></td></tr>
                ))}</tbody>
              </table>
            )}
          </section>
          {m.rule !== null && !hidden.has('rec:rule') && <p className="muted" data-testid="record-rule">{m.rule}</p>}
          <section className="dl-box" aria-label="Disposición de la fila" data-testid="record-disposition">
            <h4>Disposición</h4>
            {hidden.has('rec:disposition') ? <Masked what="Disposición" /> : <p>{FATE_TEXT[m.fate]}</p>}
            {m.evidence.length > 0 && !hidden.has('rec:disposition') && (
              <ul className="dl-evidence">{m.evidence.map((e) => (
                <li key={e.edgeId}>{shortName(e.from)} → {shortName(e.to)} · {EDGE_KIND_LABEL[e.kind]} · {EDGE_ROLE_LABEL[e.role]} · {e.ops.join(', ') || 'sin operación'} <StatusBadge status={e.status} />{e.conflict ? ' · conflicto' : ''}</li>
              ))}</ul>
            )}
            {m.sources.length > 0 && !hidden.has('rec:disposition') && (
              <p className="muted">Procede de: {m.sources.map((s) => `${s.dataset} #${s.ordinal} (${s.identity})`).join('; ')}.</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
