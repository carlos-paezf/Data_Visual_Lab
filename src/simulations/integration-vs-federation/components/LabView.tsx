import { useEffect, useState } from 'react';
import { labNote } from '../content/conclusions';
import { fmt, fmtMoney, fmtMs } from '../content/format';
import type { LabVariantId } from '../domain/pushdownLab';
import { LAB_VARIANTS } from '../domain/pushdownLab';
import type { Strategy } from '../domain/types';
import {
  DEFAULT_LAB_SCENARIO, labAccept, labExecute, LAB_CACHES, LAB_NUMBERS, LAB_PUSHDOWNS, LAB_SOURCES, LAB_STRATEGIES, labSourceNames, type LabExecution, type LabNumber,
} from '../state/govern';
import { useIvf } from '../state/store';

const NAMES = labSourceNames();
const STATUS: Record<string, string> = { complete: '✓ completo', partial: '▲ PARCIAL', failed: '✕ FALLIDO: sin cifra', cancelled: '✕ cancelado' };

/** Campo numérico que conserva lo que se escribe (incluido el vacío) y solo informa números finitos. */
function NumField({ value, onValue, testId, label }: { value: number; onValue: (n: number) => void; testId: string; label: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText((t) => (t !== '' && Number(t) === value ? t : String(value))); }, [value]);
  return (
    <input type="number" aria-label={label} data-testid={testId} value={text}
      onChange={(e) => { setText(e.target.value); const n = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(n)) onValue(n); }} />
  );
}

function generatedOf(key: LabNumber | 'strategy' | 'pushdown' | 'down' | 'cache', e: LabExecution): string {
  switch (key) {
    case 'records': return `${fmt(e.generated.rows)} filas generadas`;
    case 'selectivityPct': return `${fmt(e.generated.passing)} filas cumplen el filtro`;
    case 'projectedColumns': return `${e.lab.variants[2].transferredColumns} columnas por fila transferida`;
    case 'seed': return `primeras cifras: ${e.generated.sample.map(fmt).join(', ')}`;
    case 'queries': return `costo: integración ${fmtMoney(e.costs.integration.total)}, federación ${fmtMoney(e.costs.federation.total)}`;
    case 'strategy': return `${e.scenario.operators} operadores en el plan`;
    case 'pushdown': return `${e.scenario.delegated} operadores delegados`;
    case 'down': return `${STATUS[e.scenario.status] ?? e.scenario.status}${e.scenario.missing.length ? ` (ausentes: ${e.scenario.missing.join(', ')})` : ''}`;
    default: return `${e.cache.hits} aciertos, ${e.cache.stale} con datos viejos`;
  }
}

/**
 * Capítulo 16: laboratorio. Cada parámetro muestra el valor solicitado, el aceptado (saneado por el dominio) y lo que generó el
 * motor. La persona registra una predicción ANTES de ejecutar; después se compara con el resultado. La semilla es determinista:
 * los mismos parámetros dan el mismo resultado. Cambiar un parámetro invalida la predicción registrada.
 */
export function LabView({ hidden }: { hidden: ReadonlySet<string> }) {
  const req = useIvf((s) => s.labReq);
  const strategy = useIvf((s) => s.labStrategy);
  const pushdown = useIvf((s) => s.labPushdown);
  const down = useIvf((s) => s.labDown);
  const cache = useIvf((s) => s.labCache);
  const predRows = useIvf((s) => s.labPredRows);
  const predBest = useIvf((s) => s.labPredBest);
  const registered = useIvf((s) => s.labRegistered);
  const ran = useIvf((s) => s.labRan);
  const set = useIvf((s) => s.set);
  const accepted = labAccept(req);
  const scenario = { ...DEFAULT_LAB_SCENARIO, strategy, pushdown, down, cache };
  const exec = ran ? labExecute(req, scenario) : null;
  const gen = exec && !hidden.has('lab:result') ? exec : null;
  const canRegister = !registered && predRows !== null && predBest !== null;
  return (
    <div className="lab operate" data-testid="lab-view" data-registered={registered ? 'true' : 'false'} data-ran={ran ? 'true' : 'false'}>
      {!hidden.has('lab:params') && (
        <section className="pl-card wide" aria-label="Parámetros" data-testid="lab-params-card">
          <h3>Parámetros <small>solicitado, aceptado y generado</small></h3>
          <div className="rel-wrap">
            <table className="mini counts params" data-testid="lab-params">
              <caption>Cada parámetro con el valor pedido, el valor que acepta el motor y lo que generó</caption>
              <thead><tr><th scope="col">Parámetro</th><th scope="col">Solicitado</th><th scope="col">Aceptado</th><th scope="col">Ajuste</th><th scope="col">Generado por el motor</th></tr></thead>
              <tbody>
                {LAB_NUMBERS.map((n) => {
                  const row = accepted.rows.find((r) => r.key === n.key)!;
                  return (
                    <tr key={n.key} data-key={n.key} data-adjusted={row.adjusted ? 'true' : 'false'}>
                      <th scope="row">{n.label}</th>
                      <td><NumField value={req[n.key]} label={`Solicitado: ${n.label}`} testId={`lab-in-${n.key}`} onValue={(v) => set({ labReq: { ...req, [n.key]: v } })} /></td>
                      <td data-testid={`lab-acc-${n.key}`}>{fmt(row.accepted)}</td>
                      <td className="txt" data-testid={`lab-adj-${n.key}`}><i className="glyph" aria-hidden="true">{row.adjusted ? '▲' : '✓'}</i> {row.adjusted ? 'ajustado' : 'sin ajuste'}</td>
                      <td className="txt" data-testid={`lab-gen-${n.key}`}>{gen ? generatedOf(n.key, gen) : exec ? '—' : 'se genera al ejecutar'}</td>
                    </tr>
                  );
                })}
                <tr data-key="strategy">
                  <th scope="row">Estrategia</th>
                  <td className="txt"><select aria-label="Solicitado: estrategia" value={strategy} data-testid="lab-strategy" onChange={(e) => set({ labStrategy: e.target.value as Strategy })}>
                    {LAB_STRATEGIES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select></td>
                  <td className="txt" data-testid="lab-acc-strategy">{LAB_STRATEGIES.find((s) => s.id === strategy)?.label}</td>
                  <td className="txt"><i className="glyph" aria-hidden="true">✓</i> sin ajuste</td>
                  <td className="txt">{gen ? generatedOf('strategy', gen) : exec ? '—' : 'se genera al ejecutar'}</td>
                </tr>
                <tr data-key="pushdown">
                  <th scope="row">Delegación</th>
                  <td className="txt"><select aria-label="Solicitado: delegación" value={pushdown} data-testid="lab-pushdown" onChange={(e) => set({ labPushdown: e.target.value as 'none' })}>
                    {LAB_PUSHDOWNS.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select></td>
                  <td className="txt" data-testid="lab-acc-pushdown">{LAB_PUSHDOWNS.find((s) => s.id === pushdown)?.label}</td>
                  <td className="txt"><i className="glyph" aria-hidden="true">✓</i> sin ajuste</td>
                  <td className="txt">{gen ? generatedOf('pushdown', gen) : exec ? '—' : 'se genera al ejecutar'}</td>
                </tr>
                <tr data-key="down">
                  <th scope="row">Fuentes caídas</th>
                  <td className="txt">
                    <fieldset className="checks"><legend className="sr-only">Fuentes caídas</legend>
                      {LAB_SOURCES.map((id) => (
                        <label key={id}><input type="checkbox" checked={down.includes(id)} data-testid={`lab-down-${id}`}
                          onChange={() => set({ labDown: down.includes(id) ? down.filter((x) => x !== id) : [...down, id] })} /> {NAMES[id]}</label>
                      ))}
                    </fieldset>
                  </td>
                  <td className="txt" data-testid="lab-acc-down">{down.length ? down.map((d) => NAMES[d]).join(', ') : 'ninguna'}</td>
                  <td className="txt"><i className="glyph" aria-hidden="true">✓</i> sin ajuste</td>
                  <td className="txt">{gen ? generatedOf('down', gen) : exec ? '—' : 'se genera al ejecutar'}</td>
                </tr>
                <tr data-key="cache">
                  <th scope="row">Caché</th>
                  <td className="txt"><select aria-label="Solicitado: caché" value={cache} data-testid="lab-cache" onChange={(e) => set({ labCache: e.target.value as 'ttl' })}>
                    {LAB_CACHES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select></td>
                  <td className="txt" data-testid="lab-acc-cache">{LAB_CACHES.find((s) => s.id === cache)?.label}</td>
                  <td className="txt"><i className="glyph" aria-hidden="true">✓</i> sin ajuste</td>
                  <td className="txt">{gen ? generatedOf('cache', gen) : exec ? '—' : 'se genera al ejecutar'}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {accepted.lab.adjustments.length > 0 && (
            <ul className="notes" data-testid="lab-adjustments">{accepted.lab.adjustments.map((a) => <li key={a}>{a}</li>)}</ul>
          )}
        </section>
      )}

      <section className="pl-card" aria-label="Predicción" data-testid="lab-prediction">
        <h3>Predicción <small>antes de ejecutar</small></h3>
        <label className="lab-pred">Filas que cruzan la red con el filtro delegado{' '}
          <input type="number" min={0} value={predRows ?? ''} disabled={registered} data-testid="lab-pred-rows"
            onChange={(e) => set({ labPredRows: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <fieldset className="checks" disabled={registered}><legend>Variante que transfiere menos bytes</legend>
          {LAB_VARIANTS.map((v) => (
            <label key={v.id}><input type="radio" name="lab-best" checked={predBest === v.id} data-testid={`lab-pred-${v.id}`} onChange={() => set({ labPredBest: v.id as LabVariantId })} /> {v.label}</label>
          ))}
        </fieldset>
        <div className="join-controls">
          <button type="button" className="btn small" disabled={!canRegister} data-testid="lab-register" onClick={() => set({ labRegistered: true })}>Registrar predicción</button>
          <button type="button" className="btn small" disabled={!registered} data-testid="lab-run" onClick={() => set({ labRan: true })}>Ejecutar</button>
          <button type="button" className="btn small" data-testid="lab-reset" onClick={() => set({ labRegistered: false, labRan: false, labPredRows: null, labPredBest: null })}>Reiniciar</button>
        </div>
        <p className="status-line" data-testid="lab-status" data-status={registered ? 'complete' : 'partial'}>
          <i className="glyph" aria-hidden="true">{registered ? '✓' : '○'}</i> {registered ? 'Predicción registrada: ya se puede ejecutar.' : 'Sin registrar: escriba la predicción y regístrela para poder ejecutar.'}
        </p>
      </section>

      {exec && !hidden.has('lab:result') && (
        <section className="pl-card" aria-label="Resultado del motor" data-testid="lab-result">
          <h3>Resultado <small>observado y estimado por el modelo</small></h3>
          <div className="rel-wrap">
            <table className="mini counts" data-testid="lab-variants">
              <caption>Las tres variantes de delegación con los parámetros aceptados</caption>
              <thead><tr><th scope="col">Variante</th><th scope="col">Filas leídas</th><th scope="col">Filas transferidas</th><th scope="col">Bytes</th><th scope="col">Reducción</th><th scope="col">Latencia <small>(estimado por el modelo)</small></th></tr></thead>
              <tbody>
                {exec.lab.variants.map((v) => (
                  <tr key={v.id} data-variant={v.id}><th scope="row">{v.label}</th><td>{fmt(v.examined)}</td><td data-testid={`lab-v-${v.id}-rows`}>{fmt(v.transferred)}</td><td data-testid={`lab-v-${v.id}-bytes`}>{fmt(v.bytes)} B</td><td>{v.reductionPct} %</td><td>{fmtMs(v.latencyMs)} ms</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <dl className="facts-list">
            <div><dt>Menos bytes</dt><dd data-testid="lab-fewest">{exec.lab.variants.filter((v) => v.bytes === Math.min(...exec.lab.variants.map((x) => x.bytes))).map((v) => v.label).join(' y ')}</dd></div>
            <div><dt>Consulta del escenario</dt><dd data-testid="lab-scenario">{STATUS[exec.scenario.status] ?? exec.scenario.status}{exec.scenario.total ? ` · ${exec.scenario.total.transacciones} transacciones por ${fmt(exec.scenario.total.ventas)}` : ' · sin cifra'}</dd></div>
          </dl>
          <p className="muted">{exec.lab.disclaimer}</p>
        </section>
      )}

      {exec && !hidden.has('text:lab') && predRows !== null && predBest !== null && (
        <p className="diff wide" data-testid="lab-note">{labNote(exec, predRows, predBest)}</p>
      )}
    </div>
  );
}
