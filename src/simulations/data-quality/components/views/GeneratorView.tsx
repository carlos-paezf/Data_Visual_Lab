import { ANOMALY_LABEL, GENERATOR_STAGES, UNIT_LABEL } from '../../content/programs3';
import { num } from '../../content/programs';
import { SCHEMA_COLUMNS, type GeneratorParams, type ParamAdjustment, type SchemaColumn } from '../../domain/generator';
import { pct } from '../../domain/metrics';
import { PAGE_SIZE, useDq } from '../../state/store';
import { useMode } from '../../state/view';
import { NumberField } from '../NumberField';
import type { ViewProps } from '../ViewArea';

type NumericKey = Exclude<keyof GeneratorParams, 'schemaChange' | 'schemaColumn'>;
interface Field { key: NumericKey; label: string; percent: boolean; step: number; range: string }

const rate = (key: NumericKey, label: string): Field => ({ key, label, percent: true, step: 1, range: '0–100 %' });
const FIELDS: readonly Field[] = [
  { key: 'n', label: 'Registros base', percent: false, step: 10, range: '10–10.000' },
  { key: 'seed', label: 'Semilla', percent: false, step: 1, range: 'entero ≥ 0' },
  rate('missingRate', 'Correo faltante'), rate('invalidRate', 'Importe inválido'), rate('duplicateRate', 'Duplicados'), rate('contradictoryRate', 'Duplicados contradictorios'),
  rate('inconsistentRate', 'Ciudad inconsistente'), rate('referentialRate', 'Cliente inexistente'), rate('staleRate', 'Dato desactualizado'), rate('outlierRate', 'Importe atípico'),
  rate('invoiceCoverage', 'Pedidos con factura'), rate('inexactRate', 'Importe inexacto'), rate('overlap', 'Solapamiento de anomalías'),
];
const LABEL: Record<string, string> = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.label])), schemaChange: 'Cambio de esquema', schemaColumn: 'Columna renombrada', total: 'Total de registros' };
const SOURCE_LABEL: Record<ParamAdjustment['source'], string> = { input: 'Entrada saneada', capacity: 'Capacidad del dataset', rounding: 'Redondeo del recuento' };

const raw = (v: unknown): string => (typeof v === 'number' ? String(+v.toFixed(4)).replace('.', ',') : typeof v === 'boolean' ? (v ? 'sí' : 'no') : v === undefined || v === null ? '—' : String(v));
const edit = (f: Field, v: number): number => (f.percent ? +(v * 100).toFixed(2) : v);
const COLUMN_LABEL: Record<SchemaColumn, string> = { email: 'email', amount: 'amount', city: 'city', customer_id: 'customer_id', updated_at: 'updated_at', order_date: 'order_date', channel: 'channel', order_id: 'order_id' };

/** Controles del Laboratorio del generador: confirmación diferida; el dominio acota y registra cada ajuste. */
function GeneratorLab({ requested, accepted }: { requested: Partial<GeneratorParams>; accepted: GeneratorParams }) {
  const setGen = useDq((s) => s.setGen);
  return (
    <fieldset className="index-lab" data-testid="gen-lab">
      <legend>Laboratorio del generador</legend>
      <div className="lab-weights">
        {FIELDS.map((f) => {
          const v = requested[f.key] ?? accepted[f.key];
          return (
            <label key={f.key}>{f.label} <small>({f.range})</small>
              <NumberField label={`${f.label}, ${f.range}`} value={edit(f, v)} min={-1e12} max={1e12} step={f.step} testId={`lab-gen-${f.key}`}
                onCommit={(x) => setGen({ [f.key]: f.percent ? x / 100 : x })} />
            </label>
          );
        })}
      </div>
      <div className="lab-rest">
        <label className="check"><input type="checkbox" checked={requested.schemaChange ?? accepted.schemaChange} onChange={(e) => setGen({ schemaChange: e.target.checked })} data-testid="lab-gen-schemaChange" /> Cambio de esquema</label>
        <label>Columna renombrada
          <select value={requested.schemaColumn ?? accepted.schemaColumn} onChange={(e) => setGen({ schemaColumn: e.target.value as SchemaColumn })} data-testid="lab-gen-schemaColumn">
            {SCHEMA_COLUMNS.map((c) => <option key={c} value={c}>{COLUMN_LABEL[c]}</option>)}
          </select>
        </label>
      </div>
    </fieldset>
  );
}

/**
 * Laboratorio del generador: dataset sintético, verdad de referencia y comparación con lo que detectan las siete reglas.
 * La etapa en curso decide cuánto se revela. Con el candado de evaluación quedan los parámetros y el volumen; se ocultan
 * los ajustes, el manifiesto y la comparación. La matriz dibuja como máximo `PAGE_SIZE` filas: el volumen lógico se
 * informa aparte.
 */
export function GeneratorView({ view, locked }: ViewProps) {
  const f = view.generator;
  const requested = useDq((s) => s.genRequested);
  const unitStored = useDq((s) => s.genUnit);
  const setUnit = useDq((s) => s.setUnit);
  const lab = useMode().mode === 'lab' && !locked;
  if (!f) return null;
  const { run, params, comparison: c, stage } = f;
  const gen = run.generated;
  const eff = gen.params.effective;
  const adj = gen.params.adjustments;
  const cells = run.evaluation.cells.length;
  const records = run.evaluation.records.length;
  const rendered = Math.min(PAGE_SIZE, records);
  const entries = gen.manifest.entries;
  const byType = Object.entries(eff.applied).filter(([, v]) => v > 0);
  const expectedBy = (type: string): string => [...new Set(entries.filter((e) => e.type === type).flatMap((e) => e.expectedRules))].sort().join(', ') || 'ninguna regla';
  return (
    <div className="generator-view" data-testid="generator-view">
      {lab && <GeneratorLab requested={requested} accepted={params} />}
      <p className="lens-meta" data-testid="gen-params">
        Semilla <b>{params.seed}</b> · <b>{num(params.n)}</b> registros base · pedidos con factura {pct(params.invoiceCoverage)} · solapamiento {pct(params.overlap)}
        {params.schemaChange ? ` · columna renombrada: ${params.schemaColumn}` : ''}
        {!lab && !locked ? '. Cambie los parámetros en el modo Laboratorio.' : '.'}
      </p>
      {stage === 0 && <p className="verdict" data-testid="gen-empty">Avance una etapa para generar el dataset sintético y su manifiesto de verdad de referencia.</p>}
      {stage >= 1 && (
        <section aria-label="Volumen lógico y volumen dibujado" data-testid="gen-volume">
          <dl className="facts">
            <div><dt>Volumen lógico</dt><dd data-testid="gen-total">{num(eff.totalRecords)} <small>registros</small></dd></div>
            <div><dt>Base + copias</dt><dd>{num(eff.baseRecords)} + {num(eff.duplicateCopies + eff.contradictoryCopies)}</dd></div>
            <div><dt>Celdas evaluadas</dt><dd data-testid="gen-cells">{num(cells)} <small>({records} × {run.evaluation.rules.length})</small></dd></div>
            <div><dt>Filas que dibuja la matriz</dt><dd data-testid="gen-rendered">{rendered} <small>por página, de {num(records)}</small></dd></div>
          </dl>
        </section>
      )}
      {stage >= 1 && !locked && (
        <section aria-label="Ajustes del generador">
          {adj.length === 0 ? <p className="muted" data-testid="gen-no-adjustments">Sin ajustes: se aplicó todo lo pedido.</p> : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Ajustes del generador">
              <table className="mini" data-testid="gen-adjustments">
                <caption>Ajustes: lo pedido frente a lo aplicado</caption>
                <thead><tr><th scope="col">Campo</th><th scope="col">Pedido</th><th scope="col">Aplicado</th><th scope="col">Origen</th><th scope="col">Motivo</th></tr></thead>
                <tbody>
                  {adj.map((a) => (
                    <tr key={`${a.field}-${a.source}`} className={a.source === 'capacity' ? 'capacity' : undefined} data-source={a.source}>
                      <th scope="row">{LABEL[a.field] ?? a.field}</th><td>{raw(a.requested)}</td><td>{raw(a.applied)}</td><td>{SOURCE_LABEL[a.source]}</td><td className="prose">{a.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {stage >= 2 && !locked && <p className="lens-meta" data-testid="gen-incidents">Las siete reglas dan <b>{run.evaluation.incidents.length}</b> incidencias sobre {num(cells)} celdas.</p>}
      {stage >= 3 && !locked && (
        <details className="manifest" open={stage === 3} key={stage === 3 ? 'open' : 'closed'} data-testid="gen-manifest-box">
          <summary>Verdad de referencia: {entries.length} anomalías sembradas ({byType.length} tipos)</summary>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Manifiesto de la verdad de referencia">
            <table className="mini" data-testid="gen-manifest">
              <caption>Anomalías sembradas por tipo y reglas que deberían marcarlas</caption>
              <thead><tr><th scope="col">Tipo</th><th scope="col">Aplicadas</th><th scope="col">Reglas que deberían marcarla</th></tr></thead>
              <tbody>{byType.map(([k, v]) => <tr key={k}><th scope="row">{ANOMALY_LABEL[k] ?? k}</th><td>{v}</td><td className="prose">{expectedBy(k)}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      )}
      {stage >= 4 && !locked && (
        <section aria-label="Comparación con la verdad de referencia" data-testid="gen-compare">
          <div className="lens-bar">
            <label>Unidad de comparación
              <select value={unitStored} onChange={(e) => setUnit(e.target.value as 'pair' | 'record')} data-testid="gen-unit">
                <option value="pair">{UNIT_LABEL.pair}</option>
                <option value="record">{UNIT_LABEL.record}</option>
              </select>
            </label>
            <span className="lens-meta">Las unidades no se mezclan: cada una tiene su propio universo ({num(c.universe)} {f.unit === 'pair' ? 'pares' : 'registros'}).</span>
          </div>
          <div className="gen-confusion">
            <table className="mini counts" data-testid="gen-confusion">
              <caption>Matriz de confusión por {UNIT_LABEL[f.unit]}</caption>
              <thead><tr><th scope="col" /><th scope="col">Esperado</th><th scope="col">No esperado</th></tr></thead>
              <tbody>
                <tr><th scope="row">Marcado «falla»</th><td data-testid="gen-tp">VP {c.tp}</td><td data-testid="gen-fp">FP {c.fp}</td></tr>
                <tr><th scope="row">No marcado</th><td data-testid="gen-fn">FN {c.fn}</td><td data-testid="gen-tn">VN {c.tn}</td></tr>
              </tbody>
            </table>
            <dl className="facts">
              <div><dt>Precisión</dt><dd data-testid="gen-precision">{pct(c.precision)}</dd></div>
              <div><dt>Recall</dt><dd data-testid="gen-recall">{pct(c.recall)}</dd></div>
              <div><dt>F1</dt><dd data-testid="gen-f1">{pct(c.f1)}</dd></div>
              <div><dt>Anomalías detectadas</dt><dd>{c.coverage.detected} de {c.coverage.entries} <small>({pct(c.coverage.rate)})</small></dd></div>
            </dl>
          </div>
        </section>
      )}
      {stage >= 5 && !locked && (
        <section aria-label="Casos difíciles" data-testid="gen-hard">
          <dl className="facts">
            <div><dt>Enmascaradas</dt><dd data-testid="gen-masked">{c.masked}</dd></div>
            <div><dt>Sin regla</dt><dd data-testid="gen-unruled">{c.unruled.entries} <small>({c.unruled.records} registros)</small></dd></div>
            <div><dt>Celdas sin ejecutar (excluidas)</dt><dd data-testid="gen-excluded">{c.excludedError.cells} <small>({c.excludedError.records} registros)</small></dd></div>
            <div><dt>Cambio de esquema</dt><dd data-testid="gen-schema">{c.schemaChange ? `${c.schemaChange.column}: ${c.schemaChange.detected ? 'detectado como error' : 'no detectado'}` : 'no hay'}</dd></div>
          </dl>
          {c.schemaChange && <p className="verdict" data-testid="gen-schema-note">Reglas que debían dar error: {c.schemaChange.expectedErrorRules.join(', ') || 'ninguna'}; dieron error: {c.schemaChange.observedErrorRules.join(', ') || 'ninguna'}. Un error no es una incidencia: la regla no pudo ejecutarse.</p>}
          {c.maskedExamples.length > 0 && (
            <p className="lens-meta" data-testid="gen-masked-examples">Ejemplos de enmascaradas ({Math.min(10, c.maskedExamples.length)} de {c.masked}): {c.maskedExamples.slice(0, 10).map((m) => `${m.recordId} · ${m.ruleId}`).join('; ')}.</p>
          )}
          {c.falsePositiveExamples.length + c.falseNegativeExamples.length > 0 && (
            <p className="lens-meta" data-testid="gen-errors-examples">Falsos negativos (primeros {Math.min(10, c.falseNegativeExamples.length)}): {c.falseNegativeExamples.slice(0, 10).map((x) => `${x.recordId} · ${x.ruleId}`).join('; ') || 'ninguno'}. Falsos positivos: {c.falsePositiveExamples.slice(0, 10).map((x) => `${x.recordId} · ${x.ruleId}`).join('; ') || 'ninguno'}.</p>
          )}
        </section>
      )}
      <p className="lens-meta">Etapa {stage} de {GENERATOR_STAGES.length}{stage > 0 ? `: ${GENERATOR_STAGES[stage - 1]}` : ''}. Explore los registros en las pestañas «Matriz» y «Tabla»: dibujan como máximo {PAGE_SIZE} filas por página.</p>
    </div>
  );
}
