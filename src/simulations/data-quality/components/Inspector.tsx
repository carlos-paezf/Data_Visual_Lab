import { InspectorPanel, PropertyList } from '../../../shared/inspectors/InspectorPanel';
import { cellLabel, conditionText, SCOPE_LABEL, SEVERITY_LABEL, STATE_LABEL } from '../content/explain';
import { show } from '../domain/evaluate';
import { DIMENSION_LABEL, pct } from '../domain/metrics';
import { useDq, type Selection } from '../state/store';
import { cellAt, stateAt, type DqView } from '../state/view';
import { Glyph } from './format';

/**
 * Inspector de una celda, un registro o una regla. Muestra los valores originales del registro y el resultado de
 * cada regla sobre él. Con el candado de evaluación se conservan los valores y los estados (son los datos que el
 * estudiante necesita) y se omiten la evidencia redactada, las incidencias y los indicadores.
 */
export function Inspector({ view, locked, selection }: { view: DqView; locked: boolean; /** Selección inyectada (render estático en pruebas); por defecto, la del almacén. */ selection?: Selection | null }) {
  const stored = useDq((s) => s.selected);
  const selected = selection === undefined ? stored : selection;
  const select = useDq((s) => s.select);
  if (!selected) return null;
  const close = () => select(null);
  const ev = view.evaluation;
  const main = ev.dataset.tables[ev.dataset.main];

  if (selected.record === null && selected.rule !== null) {
    const r = ev.rules.findIndex((x) => x.id === selected.rule);
    const rule = ev.rules[r];
    const ind = view.indicators[r];
    if (!rule) return null;
    return (
      <InspectorPanel label={`Inspector de la regla ${rule.id}`} eyebrow="Inspector de regla" title={<>{rule.id} <small>{rule.name}</small></>} onClose={close}>
        <PropertyList items={[
          { label: 'Dimensión', value: DIMENSION_LABEL[rule.dimension] },
          { label: 'Condición', value: conditionText(rule) },
          { label: 'Ámbito', value: SCOPE_LABEL[rule.scope] },
          { label: 'Severidad', value: `${SEVERITY_LABEL[rule.severity]}${rule.blocking ? ' · bloqueante' : ''}` },
          { label: 'Umbral', value: pct(rule.threshold) },
          { label: 'Versión', value: `v${rule.version}` },
          ...(locked ? [] : [{ label: 'Estados en este paso', value: (['PASS', 'FAIL', 'UNKNOWN', 'NOT_APPLICABLE', 'ERROR', 'NOT_EVALUATED'] as const).filter((s) => ind.counts[s] > 0).map((s) => `${ind.counts[s]} ${STATE_LABEL[s]}`).join(' · ') }]),
        ]} />
        <p className="muted">{rule.description}</p>
        <p className="muted">Seleccione un registro de la matriz para ver su resultado en esta regla.</p>
      </InspectorPanel>
    );
  }

  const rid = selected.record as string;
  const i = ev.records.indexOf(rid);
  const row = main?.rows[i];
  if (i < 0 || !row || !main) return null;
  const active = selected.rule;
  const involved = new Set(ev.rules.find((r) => r.id === active)?.columns ?? []);
  const own = ev.incidents.filter((x) => x.recordId === rid && x.at < view.n);
  const picked = active ? cellAt(ev, ev.rules.findIndex((r) => r.id === active), i) : null;
  return (
    <InspectorPanel label={`Inspector del registro ${rid}`} eyebrow="Inspector de registro" title={rid} onClose={close}>
      {picked && (
        <section className="issue" aria-label={`Celda ${rid}, ${picked.ruleId}`} data-testid="cell-detail">
          <span className="eyebrow">{cellLabel(rid, picked.ruleId, stateAt(picked, view.n))}</span>
          <PropertyList items={[
            { label: 'Valor observado', value: show(picked.observed) },
            { label: 'Se esperaba', value: picked.expected },
            ...(locked ? [] : [{ label: 'Evidencia', value: picked.evidence }]),
          ]} />
        </section>
      )}
      <table className="mini diff" data-testid="record-values">
        <caption>Valores originales de {rid} en {main.label}</caption>
        <thead><tr><th scope="col">Campo</th><th scope="col">Valor</th></tr></thead>
        <tbody>
          {main.columns.map((c) => (
            <tr key={c.name} className={involved.has(c.name) ? 'picked' : ''} data-field={c.name}>
              <th scope="row">{c.label}<small>{c.name}</small></th>
              <td className={row[c.name] === null ? 'null' : ''}>{show(row[c.name])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="mini" data-testid="record-results">
        <caption>Resultado de cada regla sobre {rid}</caption>
        <thead><tr><th scope="col">Regla</th><th scope="col">Resultado</th>{!locked && <th scope="col">Evidencia</th>}</tr></thead>
        <tbody>
          {ev.rules.map((rule, r) => {
            const cell = cellAt(ev, r, i);
            const state = stateAt(cell, view.n);
            return (
              <tr key={rule.id} className={active === rule.id ? 'picked' : ''} data-rule={rule.id}>
                <th scope="row"><button type="button" className="link" onClick={() => select({ record: rid, rule: rule.id })} aria-label={cellLabel(rid, rule.id, state)}>{rule.id}</button></th>
                <td><Glyph state={state} /> {STATE_LABEL[state]}</td>
                {!locked && <td className="prose">{state === 'NOT_EVALUATED' ? '—' : cell.evidence}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!locked && (
        <section aria-label={`Incidencias de ${rid}`} data-testid="record-incidents">
          <span className="eyebrow">Incidencias ({own.length})</span>
          {own.length === 0 ? <p className="muted">Ninguna incidencia en los pasos recorridos.</p> : (
            <ul className="incident-items">{own.map((x) => <li key={x.id}><b>{x.id}</b> · {x.ruleId} · severidad {SEVERITY_LABEL[x.severity]}{x.blocking ? ' · bloqueante' : ''}</li>)}</ul>
          )}
        </section>
      )}
    </InspectorPanel>
  );
}
