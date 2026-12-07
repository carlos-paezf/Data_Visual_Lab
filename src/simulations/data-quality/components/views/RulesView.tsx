import { conditionText, POLICY_LABEL, ROLE_LABEL, SCOPE_LABEL, SEVERITY_LABEL } from '../../content/explain';
import { DIMENSION_LABEL, pct } from '../../domain/metrics';
import { RULES } from '../../domain/rules';
import type { RuleDef } from '../../domain/types';
import { useDq } from '../../state/store';
import type { DqView } from '../../state/view';

function RuleCard({ rule, active, picked, locked, onPick }: { rule: RuleDef; active: boolean; picked: boolean; locked: boolean; onPick?: () => void }) {
  const fields: [string, string][] = [
    ['Dimensión', DIMENSION_LABEL[rule.dimension]],
    ['Tabla · columnas', `${rule.table} · ${rule.columns.join(', ')}`],
    ['Condición', conditionText(rule)],
    ['Ámbito', SCOPE_LABEL[rule.scope]],
    ['Severidad', SEVERITY_LABEL[rule.severity]],
    ['Bloqueante', rule.blocking ? 'sí' : 'no'],
    ['Referencia', rule.reference ?? '—'],
    ['Umbral', pct(rule.threshold)],
    // La política de tratamiento es el «posible tratamiento»: con el candado no se muestra.
    ...(locked ? [] : [['Política de tratamiento', POLICY_LABEL[rule.policy]] as [string, string]]),
    ['Responsable', `${ROLE_LABEL[rule.owner]} · custodia: ${ROLE_LABEL[rule.steward]}`],
    ['Versión', `v${rule.version}`],
  ];
  return (
    <article className={`rule-card ${picked ? 'picked' : ''} ${active ? 'active' : ''}`} data-rule={rule.id} data-testid={`rule-${rule.id}`}>
      <header>
        <h3>{onPick ? <button type="button" className="link" aria-pressed={picked} onClick={onPick}>{rule.id}</button> : <b className="rule-id">{rule.id}</b>} {rule.name}</h3>
        <p>{rule.description}</p>
      </header>
      <dl className="kv">{fields.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </article>
  );
}

/** Catálogo de reglas: primero las que se ejecutan en el capítulo y después el resto del catálogo. */
export function RulesView({ view, locked }: { view: DqView; locked: boolean }) {
  const selected = useDq((s) => s.selected);
  const select = useDq((s) => s.select);
  const running = new Set(view.evaluation.rules.map((r) => r.id));
  const mine = view.evaluation.rules;
  const others = RULES.filter((r) => !running.has(r.id));
  const card = (rule: RuleDef) => (
    <RuleCard key={rule.id} rule={rule} active={running.has(rule.id)} picked={selected?.rule === rule.id} locked={locked}
      onPick={() => select(selected?.rule === rule.id && selected.record === null ? null : { record: null, rule: rule.id })} />
  );
  return (
    <div className="rules-view" data-testid="rules-view">
      <h3>Reglas que se ejecutan en este capítulo ({mine.length})</h3>
      <div className="rule-grid">{mine.map(card)}</div>
      {others.length > 0 && (
        <>
          <h3>Otras reglas del catálogo ({others.length})</h3>
          <p className="muted">No se ejecutan en este capítulo; se usan en capítulos posteriores.</p>
          <div className="rule-grid">{others.map((r) => <RuleCard key={r.id} rule={r} active={false} picked={false} locked={locked} />)}</div>
        </>
      )}
    </div>
  );
}
