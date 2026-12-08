import { useEffect, useState, type ReactNode } from 'react';
import { CodeListing } from '../../../../shared/code-viewer/CodeListing';
import { PropertyList } from '../../../../shared/inspectors/InspectorPanel';
import { Tabs } from '../../../../shared/ui/Tabs';
import { CH06_V2_SCENARIO, CONTRACT_VIEW } from '../../content/chapters/ch06';
import { fmtInt, metricText } from '../../content/format';
import { CONTRACTS_V1, CONTRACTS_V2, diffContracts, diffRules, RULES_V1, RULES_V2 } from '../../domain';
import type { Condition, ConditionType, GateId } from '../../domain/types';
import { runScenario } from '../../state/scenario';
import { NarrativeCard } from '../NarrativeCard';
import { conditionSql, contractYaml, SQL_DIALECT, YAML_DIALECT, YAML_FILE } from './ContractCode';
import {
  COMPAT_HELP, contractOf, gateOfOp, KIND_LABEL, paramsText, ruleLabel, ruleRows, rulesetOf, runContractVersion, SEVERITY_GLYPH, SEVERITY_LABEL, STATUS_GLYPH, STATUS_LABEL, TRAMOS,
  TYPE_HELP, TYPE_LABEL, violationsAt,
} from './ContractModel';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/contract.css';

type Panel = 'ficha' | 'reglas' | 'comparar' | 'conjunto' | 'codigo';
const PANELS: readonly { id: Panel; label: string }[] = [
  { id: 'ficha', label: 'Ficha y esquema' }, { id: 'reglas', label: 'Reglas y condiciones' }, { id: 'comparar', label: 'Comparar versiones' },
  { id: 'conjunto', label: 'Conjunto evaluado' }, { id: 'codigo', label: 'Código' },
];
const TYPES: readonly ConditionType[] = ['technical-contract', 'business-rule', 'quality-expectation', 'sla', 'acceptance'];
const SQL_KEYWORDS: ReadonlySet<string> = new Set(['SELECT', 'FROM', 'CASE', 'WHEN', 'THEN', 'ELSE', 'END', 'AS', 'COUNT', 'SUM', 'MAX', 'NULLIF']);

function Table({ caption, head, children }: { caption: string; head: readonly string[]; children: ReactNode }) {
  return (
    <div className="cv-table-wrap" tabIndex={0} role="region" aria-label={caption}>
      <table className="cv-table">
        <caption className="sr-only">{caption}</caption>
        <thead><tr>{head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

const Severity = ({ s }: { s: keyof typeof SEVERITY_LABEL }) => <span className={`cv-sev cv-sev-${s}`}><span className="glyph" aria-hidden="true">{SEVERITY_GLYPH[s]}</span> {SEVERITY_LABEL[s]}</span>;

export function ContractView({ view, hidden, locked }: StageViewProps) {
  const runVersion = runContractVersion(view);
  const [pickedGate, setPickedGate] = useState<GateId | null>(null);
  const [pickedVersion, setPickedVersion] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>('ficha');
  const [codeKind, setCodeKind] = useState<'yaml' | 'sql'>('yaml');
  const [focus, setFocus] = useState<string | null>(null);
  const variantId = view.variant.id;
  useEffect(() => { setPickedVersion(null); }, [variantId]);

  // Sin elección propia, la vista sigue el tramo de la operación activa (bajo el candado queda fijo: la operación activa delata el avance).
  const gate: GateId = pickedGate ?? (locked ? 'bronze→silver' : gateOfOp(view.op));
  const version = pickedVersion ?? runVersion;
  const contract = contractOf(version, gate);
  const rules = rulesetOf(version);
  const hideTypes = hidden.has('contract:types');
  const hideDiff = hidden.has('contract:diff');
  const hideViolations = hidden.has('contract:violations');
  const conditions: readonly (Condition & { phase: 'promoción' | 'publicación' })[] = [
    ...contract.promotionCondition.map((c) => ({ ...c, phase: 'promoción' as const })), ...contract.publicationCondition.map((c) => ({ ...c, phase: 'publicación' as const })),
  ];
  const yaml = contractYaml(contract, rules, { locked, hideTypes });
  const sqlCond = conditions.find((c) => `cond:${c.id}` === focus) ?? conditions[0];
  const sql = sqlCond ? conditionSql(contract, sqlCond) : [];
  const lines = codeKind === 'yaml' ? yaml : sql;
  const active = focus ? lines.findIndex((l) => l.key === focus) : codeKind === 'sql' ? lines.findIndex((l) => l.key === 'check') : -1;
  const goCode = (key: string) => { setFocus(key); setPanel('codigo'); };

  return (
    <div className="cv" data-testid="contract-view">
      <div className="cv-bar">
        <div className="segmented cv-seg" role="group" aria-label="Tramo del contrato">
          {TRAMOS.map((t) => (
            <button key={t.id} type="button" className={gate === t.id ? 'on' : ''} aria-pressed={gate === t.id} data-testid={`cv-tramo-${t.id}`} onClick={() => { setPickedGate(t.id); setFocus(null); }}>{t.label}</button>
          ))}
        </div>
        <div className="segmented cv-seg" role="group" aria-label="Versión del contrato">
          {['1.0', '2.0'].map((v) => (
            <button key={v} type="button" className={version === v ? 'on' : ''} aria-pressed={version === v} data-testid={`cv-version-${v}`} onClick={() => { setPickedVersion(v); setFocus(null); }}>Contrato v{v}</button>
          ))}
        </div>
        <p className="cv-run" data-testid="cv-run">La ejecución usa los contratos <b>{runVersion}</b> y el conjunto de reglas <b>{rulesetOf(runVersion).version}</b>.</p>
      </div>

      <Tabs items={PANELS.map((p) => ({ id: p.id, label: p.label, testId: `cv-panel-${p.id}` }))} value={panel} onChange={setPanel} label="Secciones del contrato" panelId="cv-panel" className="tabs cv-tabs" />
      <div id="cv-panel" role="tabpanel" className="cv-panel" tabIndex={0} aria-label={`${contract.id} versión ${contract.version}: ${PANELS.find((p) => p.id === panel)?.label}`}>
        {panel === 'ficha' && (
          <div className="cv-grid">
            <section className="cv-card" aria-label="Ficha del contrato" data-testid="cv-ficha">
              <h3>{contract.id} <small>v{contract.version}</small></h3>
              <PropertyList items={[
                { label: 'Tramo', value: contract.gate }, { label: 'Productor', value: contract.producer }, { label: 'Consumidor', value: contract.consumer }, { label: 'Propietario', value: contract.owner },
                { label: 'Conjunto de datos', value: contract.dataset }, { label: 'Claves', value: contract.keys.join(', ') || '—' },
                { label: 'Vigencia', value: `desde ${contract.validFrom}${contract.validTo ? ` hasta ${contract.validTo}` : ' · sin fecha de fin'}` }, { label: 'Frecuencia', value: contract.frequency },
                { label: 'Compatibilidad', value: `${contract.compatibility}${locked ? '' : ` · ${COMPAT_HELP[contract.compatibility]}`}` }, { label: 'Clasificación', value: contract.classification },
                { label: 'Tratamiento', value: contract.treatment },
              ]} />
            </section>
            <section className="cv-card" aria-label="Esquema del contrato">
              <h3>Esquema, tipos y obligatoriedad</h3>
              <Table caption={`Esquema de ${contract.id}`} head={['Campo', 'Tipo', 'Obligatorio', 'Admite nulos', 'Clave']}>
                {contract.schema.map((f) => (
                  <tr key={f.name}>
                    <th scope="row"><button type="button" className="cv-link" onClick={() => goCode(`schema:${f.name}`)} aria-label={`${f.name}: ver en el código`}>{f.name}</button></th>
                    <td>{f.type}</td><td>{f.required ? 'sí' : 'no'}</td><td>{f.nullable ? 'sí' : 'no'}</td><td>{contract.keys.includes(f.name) ? 'sí' : '—'}</td>
                  </tr>
                ))}
              </Table>
            </section>
          </div>
        )}

        {panel === 'reglas' && (
          <div className="cv-stack">
            <section className="cv-card" aria-label="Reglas del contrato">
              <h3>Reglas por registro <small>{rules.version}</small></h3>
              {contract.rules.length === 0 ? <p className="muted">Este tramo no declara reglas por registro: se rige por las condiciones de conjunto.</p> : (
                <Table caption={`Reglas de ${contract.id}`} head={['Regla', 'Comprobación', 'Campo', 'Parámetros', 'Severidad']}>
                  {ruleRows(contract, rules).map(({ id, def }) => (
                    <tr key={id}>
                      <th scope="row"><button type="button" className="cv-link" onClick={() => goCode(`rule:${id}`)} aria-label={`${ruleLabel(id, locked)}: ver en el código`}>{ruleLabel(id, locked)}</button>{def && !locked ? <small> v{def.version}</small> : null}</th>
                      <td>{def ? KIND_LABEL[def.kind] : 'regla no definida'}</td><td>{def?.field ?? '—'}</td><td className="cv-mono">{def ? paramsText(def) : '—'}</td>
                      <td>{def ? <Severity s={def.severity} /> : '—'}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </section>
            <section className="cv-card" aria-label="Umbrales del contrato">
              <h3>Umbrales</h3>
              {Object.keys(contract.thresholds).length === 0 ? <p className="muted">Este contrato no declara umbrales.</p> : (
                <Table caption={`Umbrales de ${contract.id}`} head={['Umbral', 'Valor', 'Lo usa']}>
                  {Object.entries(contract.thresholds).map(([k, v]) => (
                    <tr key={k}>
                      <th scope="row"><button type="button" className="cv-link" onClick={() => goCode(`threshold:${k}`)} aria-label={`${k}: ver en el código`}>{k}</button></th>
                      <td className="cv-mono">{v}</td><td>{conditions.filter((c) => c.threshold === k).map((c) => c.id).join(', ') || '—'}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </section>
            <section className="cv-card" aria-label="Condiciones del contrato">
              <h3>Condiciones de promoción y de publicación</h3>
              {conditions.length === 0 ? <p className="muted">Sin condiciones de conjunto.</p> : (
                <Table caption={`Condiciones de ${contract.id}`} head={['Condición', 'Fase', 'Qué exige', 'Comprobación', 'Umbral', 'Severidad', 'Tipo']}>
                  {conditions.map((c) => (
                    <tr key={c.id} data-testid={`cv-cond-${c.id}`}>
                      <th scope="row"><button type="button" className="cv-link" onClick={() => goCode(`cond:${c.id}`)} aria-label={`${c.id}: ver en el código`}>{c.id}</button></th>
                      <td>{c.phase}</td><td>{c.description}</td><td className="cv-mono">{c.check}</td><td className="cv-mono">{c.threshold ? `${c.threshold} = ${contract.thresholds[c.threshold]}` : '—'}</td>
                      <td><Severity s={c.severity} /></td>
                      <td>{hideTypes ? <span className="muted">oculto en evaluación</span> : TYPE_LABEL[c.type]}</td>
                    </tr>
                  ))}
                </Table>
              )}
            </section>
            {!locked && (
              <section className="cv-card" aria-label="Tipos de condición">
                <h3>Cinco tipos de condición</h3>
                <dl className="cv-types">
                  {TYPES.map((t) => <div key={t}><dt>{TYPE_LABEL[t]}</dt><dd>{TYPE_HELP[t]}</dd></div>)}
                </dl>
                <p className="muted">El tipo dice qué se promete; la severidad (bloqueante, error o aviso) dice qué ocurre al incumplirlo. Principio general: los dos ejes son independientes.</p>
              </section>
            )}
          </div>
        )}

        {panel === 'comparar' && <ComparePanel gate={gate} hidden={hideDiff} locked={locked} />}

        {panel === 'conjunto' && (
          <div className="cv-stack">
            {hideViolations ? <p className="muted cv-hidden" data-testid="cv-violations-hidden">El resultado de la evaluación del conjunto se oculta en evaluación: compare los valores de origen con lo que exige cada regla.</p> : <Violations view={view} gate={gate} locked={locked} />}
          </div>
        )}

        {panel === 'codigo' && (
          <div className="cv-code">
            <div className="cv-code-bar">
              <div className="segmented" role="group" aria-label="Formato del código">
                <button type="button" className={codeKind === 'yaml' ? 'on' : ''} aria-pressed={codeKind === 'yaml'} data-testid="cv-code-yaml" onClick={() => setCodeKind('yaml')}>YAML del contrato</button>
                <button type="button" className={codeKind === 'sql' ? 'on' : ''} aria-pressed={codeKind === 'sql'} data-testid="cv-code-sql" onClick={() => setCodeKind('sql')}>SQL de una condición</button>
              </div>
              {codeKind === 'sql' && conditions.length > 0 && (
                <div className="segmented" role="group" aria-label="Condición">
                  {conditions.map((c) => <button key={c.id} type="button" className={sqlCond?.id === c.id ? 'on' : ''} aria-pressed={sqlCond?.id === c.id} onClick={() => setFocus(`cond:${c.id}`)}>{c.id}</button>)}
                </div>
              )}
            </div>
            <CodeListing file={codeKind === 'yaml' ? YAML_FILE(contract) : `${sqlCond?.id ?? 'condicion'}.sql`} kind={codeKind === 'yaml' ? 'YAML' : 'SQL'}
              kindTitle={codeKind === 'yaml' ? YAML_DIALECT : SQL_DIALECT} lines={lines.map((l) => ({ text: l.text }))} activeIndex={active}
              variables={[['contrato', `${contract.id} v${contract.version}`], ['dialecto', codeKind === 'yaml' ? 'YAML ilustrativo' : 'SQL estándar genérico']]}
              annotation={focus ? 'seleccionado en las tablas' : undefined}
              footer={`${codeKind === 'yaml' ? YAML_DIALECT : SQL_DIALECT}. La aplicación solo simula estos conceptos; el listado se genera desde el contrato que se inspecciona.`}
              keywords={codeKind === 'yaml' ? undefined : SQL_KEYWORDS} comment={codeKind === 'yaml' ? '#' : '--'} instant />
          </div>
        )}
      </div>
      <NarrativeCard view={view} chapter={view.chapter} hidden={hidden} locked={locked} />
    </div>
  );
}

function Violations({ view, gate, locked }: { view: StageViewProps['view']; gate: GateId; locked: boolean }) {
  const rows = violationsAt(view, gate);
  if (gate === 'ingest→bronze') {
    const events = view.mr.run.operations.slice(0, view.position).filter((o) => o.kind === 'ingest-event');
    return (
      <section className="cv-card" aria-label="Entregas evaluadas con el contrato de ingestión" data-testid="cv-violations">
        <h3>Entregas evaluadas por el contrato de ingestión</h3>
        {events.length === 0 ? <p className="muted">Todavía no se ingiere ninguna entrega: avance las operaciones.</p> : (
          <Table caption="Entregas ingeridas" head={['Evento', 'Fuente', 'Lote', 'Resultado de la recepción']}>
            {events.map((o) => <tr key={o.opId}><th scope="row">{String(o.input.eventId)}</th><td>{String(o.input.source)}</td><td>{String(o.input.batchId)}</td><td>{String(o.output.outcome)}</td></tr>)}
          </Table>
        )}
      </section>
    );
  }
  const evaluated = view.position > 0 && view.mr.run.gates.some((g) => g.gate === gate);
  return (
    <section className="cv-card" aria-label="Condiciones que incumple el conjunto" data-testid="cv-violations">
      <h3>Qué condiciones incumple el conjunto en {gate}</h3>
      {!evaluated ? <p className="muted">Todavía no hay comprobaciones evaluadas para este tramo: avance las operaciones de la ejecución.</p>
        : rows.length === 0 ? <p className="muted" data-testid="cv-violations-none">Ninguna regla ni condición incumplida entre las comprobaciones evaluadas hasta esta operación.</p> : (
          <Table caption={`Incumplimientos del tramo ${gate}`} head={['Regla o condición', 'Nivel', 'Severidad', 'Estado', 'Registros', 'Observado', 'Esperado']}>
            {rows.map((r) => (
              <tr key={`${r.ruleId}|${r.status}`} data-testid={`cv-viol-${r.ruleId}`}>
                <th scope="row">{ruleLabel(r.ruleId, locked)}</th>
                <td>{r.scope === 'record' ? 'registro' : 'conjunto'}</td><td><Severity s={r.severity} /></td>
                <td><span className="glyph" aria-hidden="true">{STATUS_GLYPH[r.status]}</span> {STATUS_LABEL[r.status]}{r.exceptionRefs.length ? ` · excepción ${r.exceptionRefs.join(', ')}` : ''}</td>
                <td className="cv-mono">{r.records.join(', ') || '—'}</td><td className="cv-mono">{r.observed.join(' · ')}</td><td>{r.expected}</td>
              </tr>
            ))}
          </Table>
        )}
    </section>
  );
}

function ComparePanel({ gate, hidden, locked }: { gate: GateId; hidden: boolean; locked: boolean }) {
  if (hidden) return <p className="muted cv-hidden" data-testid="cv-diff-hidden">La comparación de versiones se oculta en evaluación: abra cada versión con los botones «Contrato v1.0» y «Contrato v2.0» y compárelas.</p>;
  const diffs = diffContracts(CONTRACTS_V1, CONTRACTS_V2);
  const mine = diffs.find((d) => d.gate === gate);
  const ruleDiff = diffRules(RULES_V1, RULES_V2);
  const a = runScenario('v1', { policy: 'reject-affected' });
  const b = runScenario(CH06_V2_SCENARIO);
  const failing = (r: typeof a, id: string) => r.run.gates.find((g) => g.gate === 'bronze→silver')?.checks.filter((c) => c.recordId === id && c.status === 'fail').map((c) => ruleLabel(c.ruleId, locked)).join(', ') || '—';
  const metric = (m: Parameters<typeof metricText>[0]) => metricText(m, fmtInt).text;
  return (
    <div className="cv-stack">
      <section className="cv-card" aria-label="Diferencias entre versiones" data-testid="cv-diff">
        <h3>{mine?.contractId ?? 'Contrato'}: de v{mine?.fromVersion ?? '—'} a v{mine?.toVersion ?? '—'}</h3>
        {mine && mine.changes.length > 0 ? (
          <Table caption="Cambios entre las versiones 1.0 y 2.0" head={['Qué cambia', 'v1.0', 'v2.0']}>
            {mine.changes.map((c) => <tr key={c.what}><th scope="row">{c.what.split(',').map((x) => ruleLabel(x, locked)).join(', ')}</th><td className="cv-mono cv-wrap">{c.from.split(',').map((x) => ruleLabel(x, locked)).join(', ')}</td><td className="cv-mono cv-wrap">{c.to.split(',').map((x) => ruleLabel(x, locked)).join(', ')}</td></tr>)}
          </Table>
        ) : <p className="muted">Este tramo no cambia entre versiones.</p>}
        {gate === 'bronze→silver' && (
          <p className="cv-note">Conjunto de reglas: {ruleDiff.fromVersion} → {ruleDiff.toVersion}. Se añade {ruleDiff.added.map((r) => `${ruleLabel(r.id, locked)} (${paramsText(r)})`).join(', ') || 'nada'}; se retiran {ruleDiff.removed.length}; se modifican {ruleDiff.changed.length}.</p>
        )}
      </section>
      <section className="cv-card" aria-label="Efecto sobre el mismo conjunto" data-testid="cv-effect">
        <h3>El mismo conjunto de ocho ventas con cada versión</h3>
        <Table caption="Resultado de evaluar el conjunto con los contratos 1.0 y 2.0" head={['Indicador', 'Contratos 1.0', 'Contratos 2.0']}>
          <tr><th scope="row">Aceptados / rechazados / duplicados</th><td>{metric(a.metrics.accepted)} / {metric(a.metrics.rejected)} / {metric(a.metrics.duplicates)}</td><td>{metric(b.metrics.accepted)} / {metric(b.metrics.rejected)} / {metric(b.metrics.duplicates)}</td></tr>
          <tr><th scope="row">Total de Gold publicado</th><td>{metricText(a.metrics.goldTotal, (n) => `$${fmtInt(n)}`).text}</td><td>{metricText(b.metrics.goldTotal, (n) => `$${fmtInt(n)}`).text}</td></tr>
          <tr><th scope="row">Reglas que incumple R06 (40.000, 31/11/2026)</th><td>{failing(a, 'R06')}</td><td>{failing(b, 'R06')}</td></tr>
        </Table>
      </section>
    </div>
  );
}

export const contractView: StageViewDef = {
  id: CONTRACT_VIEW, label: 'Contratos', hint: 'Inspector de contratos de los cuatro tramos, comparación de versiones y condiciones que incumple el conjunto', Component: ContractView,
};
