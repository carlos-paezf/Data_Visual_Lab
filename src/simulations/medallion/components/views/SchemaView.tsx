import { useMemo, useState } from 'react';
import { variantTag } from '../../state/view';
import { CONTRACTS_V1 } from '../../domain/contracts';
import { DEFAULT_CONSUMERS, evaluateSchemaChange, type SchemaChange, type SchemaCompatibility, type SchemaConsumer, type SchemaEvaluation } from '../../domain/schema';
import type { DataContract, FieldSpec, SourceFormat } from '../../domain/types';
import { fmtCop, metricText } from '../../content/format';
import { scenarioSpec } from '../../state/scenarios';
import { useMed } from '../../state/store';
import type { StageViewDef, StageViewProps } from './types';
import '../../styles/views/schema.css';

type Mode = DataContract['compatibility'];
const MODES: readonly Mode[] = ['backward', 'forward', 'full', 'none'];
const MODE_TEXT: Readonly<Record<Mode, string>> = {
  backward: 'backward · los lectores nuevos leen datos antiguos', forward: 'forward · los lectores antiguos leen datos nuevos',
  full: 'full · ambos sentidos', none: 'none · sin garantías',
};

/** Contrato evaluado: el del tramo ingest→bronze en su versión ANTERIOR al cambio (la base no incluye `canal`; decisión de la dirección técnica). */
const FULL_CONTRACT: DataContract = CONTRACTS_V1[0];
const BASE_SCHEMA: readonly FieldSpec[] = FULL_CONTRACT.schema.filter((f) => f.name !== 'canal');

/** Consumidor con esquema estricto que se puede añadir para ver cómo cambia la decisión. */
const STRICT_CONSUMER: SchemaConsumer = { id: 'tablero-estricto', columns: ['txn', 'importe'], strictSchema: true };

interface CaseDef {
  readonly id: string;
  readonly title: string;
  readonly change: (format: SourceFormat) => SchemaChange;
  /** Los consumidores leen `cliente` a través de un alias. */
  readonly aliased?: boolean;
  /** El caso depende del formato de la fuente. */
  readonly usesFormat?: boolean;
}

const INCOMPATIBLE_SCHEMA: readonly FieldSpec[] = [
  { name: 'txn', type: 'string', required: true }, { name: 'client_id', type: 'string', required: true },
  { name: 'importe', type: 'integer', required: true }, { name: 'fecha', type: 'date', required: true },
];

/** Los siete cambios del anexo D.2; el renombramiento aparece dos veces (con alias y sin alias). */
const CASES: readonly CaseDef[] = [
  { id: 'opcional', title: 'Columna opcional nueva', change: () => ({ kind: 'optional-column', column: 'canal' }) },
  { id: 'obligatoria', title: 'Columna obligatoria nueva', change: () => ({ kind: 'required-column', column: 'canal', hasDefault: false }) },
  { id: 'tipo', title: 'Cambio de tipo', change: () => ({ kind: 'type-change', column: 'importe', newType: 'decimal' }) },
  { id: 'renombre-alias', title: 'Renombramiento (con alias)', aliased: true, change: () => ({ kind: 'rename', column: 'cliente', to: 'client_id' }) },
  { id: 'renombre-sin-alias', title: 'Renombramiento (consumidor sin alias)', change: () => ({ kind: 'rename', column: 'cliente', to: 'client_id' }) },
  { id: 'eliminar', title: 'Eliminación', change: () => ({ kind: 'drop', column: 'fecha' }) },
  { id: 'anidado', title: 'Campo anidado', usesFormat: true, change: (format) => ({ kind: 'nested-field', column: 'cliente.direccion', format }) },
  { id: 'incompatible', title: 'Esquema incompatible', change: () => ({ kind: 'incompatible-schema', column: '*', newSchema: INCOMPATIBLE_SCHEMA }) },
];

const KIND_TEXT: Readonly<Record<string, string>> = {
  'optional-column': 'columna opcional nueva', 'required-column': 'columna obligatoria nueva', 'type-change': 'cambio de tipo', rename: 'renombramiento',
  drop: 'eliminación', 'nested-field': 'campo anidado', 'incompatible-schema': 'esquema incompatible',
};

const DECISION: Readonly<Record<SchemaCompatibility, { glyph: string; text: string }>> = {
  compatible: { glyph: '✓', text: 'Compatible' }, migration: { glyph: '⇄', text: 'Requiere migración' }, blocking: { glyph: '⛔', text: 'Bloqueante' },
};

type Mark = '=' | '+' | '~' | '−';
interface FieldRow { readonly name: string; readonly type: string; readonly required: boolean; readonly mark: Mark }

const typeText = (f: { type: string }): string => f.type;
const plain = (schema: readonly FieldSpec[]): FieldRow[] => schema.map((f) => ({ name: f.name, type: typeText(f), required: f.required, mark: '=' }));

/** Esquema propuesto a partir del cambio (función pura de la propuesta; no es una operación del motor). */
function proposedSchema(change: SchemaChange): FieldRow[] {
  const rows = plain(BASE_SCHEMA);
  switch (change.kind) {
    case 'optional-column': return [...rows, { name: change.column, type: 'string', required: false, mark: '+' }];
    case 'required-column': return [...rows, { name: change.column, type: 'string', required: true, mark: '+' }];
    case 'type-change': return rows.map((r) => (r.name === change.column ? { ...r, type: String(change.newType), mark: '~' as const } : r));
    case 'rename': return rows.map((r) => (r.name === change.column ? { ...r, name: String(change.to), mark: '~' as const } : r));
    case 'drop': return rows.map((r) => (r.name === change.column ? { ...r, mark: '−' as const } : r));
    case 'nested-field': return [...rows, { name: change.column, type: 'objeto anidado', required: false, mark: '+' }];
    case 'incompatible-schema': {
      const next = change.newSchema ?? [];
      const old = new Map(BASE_SCHEMA.map((f) => [f.name, f]));
      const added = next.map((f): FieldRow => { const o = old.get(f.name); return { name: f.name, type: f.type, required: f.required, mark: !o ? '+' : o.type !== f.type ? '~' : '=' }; });
      const removed = BASE_SCHEMA.filter((f) => !next.some((n) => n.name === f.name)).map((f): FieldRow => ({ name: f.name, type: f.type, required: f.required, mark: '−' }));
      return [...added, ...removed];
    }
  }
}

const MARK_TEXT: Readonly<Record<Mark, string>> = { '=': 'sin cambio', '+': 'añadida', '~': 'modificada', '−': 'eliminada' };

function SchemaTable({ title, rows, caption }: { title: string; rows: readonly FieldRow[]; caption: string }) {
  return (
    <table className="sch-table" aria-label={title}>
      <caption>{caption}</caption>
      <thead><tr><th scope="col">Columna</th><th scope="col">Tipo</th><th scope="col">Obligatoria</th><th scope="col">Cambio</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={`${r.name}-${r.mark}`} data-mark={r.mark}>
            <th scope="row">{r.name}</th><td>{r.type}</td><td>{r.required ? 'sí' : 'no'}</td>
            <td><span className="sch-mark" aria-hidden="true">{r.mark}</span> {MARK_TEXT[r.mark]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function consumersFor(def: CaseDef, strict: boolean): readonly SchemaConsumer[] {
  const base = DEFAULT_CONSUMERS.map((c): SchemaConsumer => (def.aliased ? { ...c, aliasedColumns: ['cliente'] } : c));
  return strict ? [...base, STRICT_CONSUMER] : base;
}

function evaluate(def: CaseDef, mode: Mode, strict: boolean, format: SourceFormat): { evaluation: SchemaEvaluation; change: SchemaChange; consumers: readonly SchemaConsumer[] } {
  const change = def.change(format);
  const consumers = consumersFor(def, strict);
  const contract: DataContract = { ...FULL_CONTRACT, schema: BASE_SCHEMA, compatibility: mode };
  return { evaluation: evaluateSchemaChange(contract, change, consumers), change, consumers };
}

const CHAPTER_VARIANTS = new Set(['opcional', 'obligatoria', 'renombre-sin-alias']);
const HIDDEN_NOTE = 'oculto durante la evaluación';

/** Vista del capítulo 10: evalúa un cambio de esquema contra la versión anterior del contrato y los consumidores. */
export function SchemaView({ view, hidden, locked }: StageViewProps) {
  const setVariant = useMed((s) => s.setVariant);
  const [picked, setPicked] = useState<{ base: string; id: string } | null>(null);
  const [mode, setMode] = useState<Mode>('backward');
  const [strict, setStrict] = useState(false);
  const [format, setFormat] = useState<SourceFormat>('JSON');
  const current = CASES.find((c) => c.id === (picked && picked.base === view.variant.id ? picked.id : view.variant.id)) ?? CASES[0];
  const all = useMemo(() => CASES.map((c) => ({ def: c, ...evaluate(c, mode, strict, format) })), [mode, strict, format]);
  const sel = all.find((a) => a.def.id === current.id) ?? all[0];
  const { evaluation, change, consumers } = sel;
  const decision = DECISION[evaluation.compatibility];
  const rows = proposedSchema(change);
  const engine = engineFacts(view);
  const concealDecision = hidden.has('schema:decision');
  const concealMigration = hidden.has('schema:migration');
  const concealMatrix = hidden.has('schema:matrix');
  const aliasNote = current.aliased ? 'con alias' : current.id === 'renombre-sin-alias' ? 'sin alias' : null;

  return (
    <div className="sch" data-testid="schema-view">
      <section className="sch-head" aria-label="Contrato y condiciones de la evaluación">
        {!hidden.has('schema:versions') && (
          <p className="sch-contract" data-testid="schema-contract">
            <b>Contrato evaluado:</b> {FULL_CONTRACT.id} v{FULL_CONTRACT.version}, <b>versión anterior al cambio</b> (base sin <code>canal</code>); {FULL_CONTRACT.producer} → {FULL_CONTRACT.consumer},
            dataset <code>{FULL_CONTRACT.dataset}</code>, claves {FULL_CONTRACT.keys.join(', ')}. El cambio se evalúa contra esta versión, no contra la propuesta.
          </p>
        )}
        <div className="sch-knobs">
          <label className="sch-field">Modo de compatibilidad del contrato
            <select value={mode} onChange={(e) => setMode(e.target.value as Mode)} data-testid="schema-mode">
              {MODES.map((m) => <option key={m} value={m}>{MODE_TEXT[m]}</option>)}
            </select>
          </label>
          <label className="sch-check"><input type="checkbox" checked={strict} onChange={(e) => setStrict(e.target.checked)} data-testid="schema-strict" />
            Añadir un consumidor con esquema estricto (<code>{STRICT_CONSUMER.id}</code>)</label>
          <label className="sch-field">Formato de la fuente (campo anidado)
            <select value={format} onChange={(e) => setFormat(e.target.value as SourceFormat)} data-testid="schema-format" disabled={!current.usesFormat} aria-describedby="sch-format-hint">
              <option value="JSON">JSON</option><option value="CSV">CSV</option><option value="SQL">SQL</option>
            </select>
          </label>
          <span id="sch-format-hint" className="muted sch-hint">{current.usesFormat ? 'CSV no admite anidamiento.' : 'Solo aplica al caso «Campo anidado».'}</span>
        </div>
      </section>

      <section className="sch-cases" aria-label="Los siete cambios de esquema">
        <table className="sch-table sch-matrix" data-testid="schema-cases">
          <caption>Casos a evaluar (ocho filas: el renombramiento tiene dos variantes)</caption>
          <thead><tr><th scope="col">Caso</th><th scope="col">Cambio</th><th scope="col">Decisión</th></tr></thead>
          <tbody>
            {all.map(({ def, change: ch, evaluation: ev }) => (
              <tr key={def.id} data-selected={def.id === current.id} data-testid={`schema-case-${def.id}`}>
                <th scope="row">
                  <button type="button" className="sch-pick" aria-pressed={def.id === current.id} onClick={() => (CHAPTER_VARIANTS.has(def.id) ? (setPicked(null), setVariant(def.id)) : setPicked({ base: view.variant.id, id: def.id }))}>{def.title}</button>
                </th>
                <td>{KIND_TEXT[ch.kind]}: <code>{ch.column}</code>{ch.to ? ` → ${ch.to}` : ''}</td>
                <td>
                  {concealMatrix ? <span className="locked">{HIDDEN_NOTE}</span>
                    : <span className="sch-badge" data-decision={ev.compatibility}><span aria-hidden="true">{DECISION[ev.compatibility].glyph}</span> {DECISION[ev.compatibility].text}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="sch-detail" aria-label={`Caso seleccionado: ${current.title}`} data-testid="schema-detail" data-case={current.id}>
        <h3>{current.title}{aliasNote ? ` · ${aliasNote}` : ''}</h3>
        {!hidden.has('schema:versions') && (
          <div className="sch-versions" data-testid="schema-versions">
            <SchemaTable title="Versión anterior" rows={plain(BASE_SCHEMA)} caption={`Versión anterior · ${FULL_CONTRACT.id} v${FULL_CONTRACT.version} (sin canal)`} />
            <SchemaTable title="Versión propuesta" rows={rows} caption={`Versión propuesta · ${KIND_TEXT[change.kind]}`} />
          </div>
        )}
        {!hidden.has('schema:consumers') && (
          <div data-testid="schema-consumers">
            <h4>Consumidores</h4>
            <ul className="sch-consumers">
              {consumers.map((c) => (
                <li key={c.id}><b>{c.id}</b>: lee {c.columns.join(', ')}
                  {(c.aliasedColumns ?? []).length > 0 ? ` · con alias para ${(c.aliasedColumns ?? []).join(', ')}` : ''}
                  {c.strictSchema ? ' · esquema estricto' : ''}</li>
              ))}
            </ul>
          </div>
        )}
        <div className="sch-eval" data-testid="schema-decision">
          <h4>Decisión</h4>
          {concealDecision ? <p className="locked">La compatibilidad, las razones y los consumidores afectados se ocultan durante la evaluación.</p> : (
            <>
              <p><span className="sch-badge big" data-decision={evaluation.compatibility} data-testid="schema-badge"><span aria-hidden="true">{decision.glyph}</span> {decision.text}</span>
                <span className="muted"> · modo {mode}{strict ? ' · con consumidor estricto' : ''}</span></p>
              <ul className="sch-reasons">{evaluation.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              <p><b>Consumidores afectados:</b> {evaluation.affectedConsumers.length ? evaluation.affectedConsumers.join(', ') : 'ninguno'}</p>
            </>
          )}
        </div>
        <div className="sch-mig" data-testid="schema-migration">
          <h4>Transformaciones necesarias</h4>
          {concealMigration ? <p className="locked">Ocultas durante la evaluación.</p> : evaluation.migration ? (
            <>
              <ol>{evaluation.migration.steps.map((s) => <li key={s}>{s}</li>)}</ol>
              {evaluation.migration.sql && (
                <figure className="sch-code">
                  <figcaption>SQL genérico (cercano a Spark SQL / Delta Lake). Ilustrativo: la aplicación no ejecuta SQL.</figcaption>
                  <pre tabIndex={0} aria-label="Código de migración en SQL genérico"><code>{evaluation.migration.sql}</code></pre>
                </figure>
              )}
            </>
          ) : <p className="muted">Este caso no requiere transformaciones para esta combinación de modo, formato y consumidores.</p>}
        </div>
        <div className="sch-engine" data-testid="schema-engine">
          <h4>Lo que hizo el motor en este escenario</h4>
          <p className="muted">Escenario del motor: {locked ? variantTag(view.chapter, view.variant.id) : scenarioSpec(view.variant.scenarioId)?.label ?? view.variant.scenarioId}. La evaluación de esta vista no se ejecuta en el motor; estos son los hechos de la ejecución completa.</p>
          {concealDecision ? <p className="locked">{HIDDEN_NOTE}</p> : (
            <dl className="facts">
              <div><dt>Recepciones con rechazo técnico (ingest→bronze)</dt><dd>{engine.technicalRejects}</dd></div>
              <div><dt>Filas de Bronze que traen canal</dt><dd>{engine.bronzeWithCanal}</dd></div>
              <div><dt>Filas de Silver con canal</dt><dd>{engine.silverWithCanal}</dd></div>
              <div><dt>Total de Gold publicado</dt><dd className={engine.total.reason ? 'na' : ''}>{engine.total.text}{engine.total.reason && <small>{engine.total.reason}</small>}</dd></div>
            </dl>
          )}
        </div>
        <p className="muted sch-limits"><b>Limitaciones.</b> Es una decisión del escenario evaluar contra C-INGESTA-BRONZE y tener dos consumidores fijos; en una organización real la evaluación depende de sus contratos, de su registro de esquemas y de sus consumidores. Los modos backward, forward, full y none son los de un registro de esquemas; la aplicación solo los simula.</p>
      </section>
    </div>
  );
}

function engineFacts(view: StageViewProps['view']) {
  const { state, run, metrics } = view.mr;
  const city = state.goldVersions.find((g) => g.productId === 'ventas_por_ciudad' && g.version === run.goldVersions.ventas_por_ciudad);
  const published = city !== undefined && city.publication === 'published';
  const total = published ? metricText(metrics.goldTotal, fmtCop) : { text: 'no disponible', reason: 'Sin versión publicada en esta ejecución' };
  const silver = state.silverVersions.find((s) => s.version === run.silverVersion);
  return {
    technicalRejects: state.receipts.filter((r) => r.outcome === 'technical-reject').length,
    bronzeWithCanal: state.bronze.filter((b) => b.dataset === 'bronze.ventas_raw' && Object.hasOwn(b.payload, 'canal')).length,
    silverWithCanal: silver ? silver.rows.filter((r) => r.canal !== undefined).length : 0,
    total,
  };
}

export const schemaView: StageViewDef = {
  id: 'schema', label: 'Esquemas', hint: 'Evaluación de un cambio de esquema contra la versión anterior del contrato y los consumidores', Component: SchemaView,
};
