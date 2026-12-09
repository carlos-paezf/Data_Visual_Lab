import { useState } from 'react';
import { COST_PARAMS } from '../../domain';
import { fmtInt, NOT_AVAILABLE, PROFILE_LABEL } from '../../content/format';
import { costModel, type LoadModel, type OptionModel, type QueueModel, type SummaryRow } from '../../state/models-e-cost';
import { Masked } from '../bits';
import type { StageViewProps } from './types';

export const OPTION_LABEL: Readonly<Record<string, string>> = { ...PROFILE_LABEL, hybrid: 'Híbrida (Lake + Warehouse)' };
const optionLabel = (o: string): string => OPTION_LABEL[o] ?? o;
const paramLabel = (id: string): string => COST_PARAMS.find((p) => p.id === id)?.label ?? id;

/** Milisegundos SIMULADOS (nunca 0 cuando no hay valor). */
export const msText = (n: number | null): string => (n === null ? NOT_AVAILABLE : `${fmtInt(n)} ms`);
/** Milli-uc enteras (unidad de costo ILUSTRATIVA). */
export const milliText = (n: number | null): string => (n === null ? NOT_AVAILABLE : `${fmtInt(n)} milli-uc`);
const pct = (n: number | null, max: number): number => (n === null || max <= 0 ? 0 : Math.max(2, Math.round((n / max) * 100)));

function Bar({ value, max, label }: { value: number | null; max: number; label: string }) {
  return <span className="wll-bar" role="img" aria-label={label}><i style={{ width: `${pct(value, max)}%` }} /></span>;
}

const WINNER_MARK = '★ gana';
const FEASIBLE: Readonly<Record<string, string>> = { true: '✓ cumple', false: '✕ no cumple' };

/* ───────────── Cómputo ───────────── */

function JobsTable({ q }: { q: QueueModel }) {
  const horizon = q.makespanMs ?? Math.max(1, ...q.jobs.map((j) => j.finishMs ?? 0));
  return (
    <div className="wll-table-wrap" tabIndex={0} role="region" aria-label={`Consultas de la ráfaga con ${q.units} unidad(es) (tabla desplazable)`} data-testid="cost-jobs">
      <table className="wll-table">
        <thead><tr><th scope="col">Consulta</th><th scope="col">Estado</th><th scope="col">Espera (ms SIM.)</th><th scope="col">Ejecución (ms SIM.)</th><th scope="col">Respuesta (ms SIM.)</th><th scope="col">Línea de tiempo (espera ░ · ejecución █)</th></tr></thead>
        <tbody>{q.jobs.map((j) => (
          <tr key={j.id} data-state={j.status}>
            <th scope="row">{j.id}</th>
            <td>{j.status === 'completed' ? '✓ completada' : '✕ rechazada'}</td>
            <td className="num">{j.waitMs === null ? NOT_AVAILABLE : fmtInt(j.waitMs)}</td>
            <td className="num">{j.serviceMs === null ? NOT_AVAILABLE : fmtInt(j.serviceMs)}</td>
            <td className="num">{j.responseMs === null ? NOT_AVAILABLE : fmtInt(j.responseMs)}</td>
            <td>{j.status === 'completed' && j.startMs !== null && j.finishMs !== null
              ? <span className="wll-track" role="img" aria-label={`espera ${fmtInt(j.waitMs ?? 0)} ms, ejecución ${fmtInt(j.serviceMs ?? 0)} ms`}><i className="w" style={{ width: `${Math.round(((j.waitMs ?? 0) / horizon) * 100)}%` }} /><i className="e" style={{ width: `${Math.max(1, Math.round(((j.serviceMs ?? 0) / horizon) * 100))}%` }} /></span>
              : <span className="muted">{j.reason ?? 'rechazada'}</span>}</td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function ComputeSection({ view, hidden }: StageViewProps) {
  const model = costModel(view.focus.state);
  const [picked, setPicked] = useState<number | null>(null);
  const b = model.burst;
  if (!b) return null;
  const units = b.units;
  const shown = units.find((u) => u.units === picked) ?? units.at(-1) ?? null;
  const maxResp = Math.max(1, ...units.map((u) => u.maxResponseMs ?? 0));
  const cfgMasked = hidden.has('cost:burst-config');
  const queueMasked = hidden.has('cost:queue');
  return (
    <section aria-label="Separación de almacenamiento y cómputo" data-testid="cost-compute">
      <h4>Cómputo separado del almacenamiento: una ráfaga contra 1, 2 y 4 unidades</h4>
      {cfgMasked ? <Masked what="Configuración y demanda" /> : (
        <dl className="wll-kv" data-testid="cost-burst-config">
          <div><dt>Consultas simultáneas (ráfaga)</dt><dd data-testid="cost-clients" data-value={b.clients}>{fmtInt(b.clients)}</dd></div>
          <div><dt>Límite de la cola</dt><dd data-testid="cost-queue-limit">{b.queueLimit === null ? 'sin límite' : fmtInt(b.queueLimit)}</dd></div>
          <div><dt>Archivos abiertos por consulta (medidos en el motor)</dt><dd>{fmtInt(b.demand.filesOpened)}</dd></div>
          <div><dt>Bytes SIMULADOS por consulta</dt><dd>{fmtInt(b.demand.bytesSimulated)}</dd></div>
          <div><dt>Tiempo de servicio de una consulta (ms SIMULADOS)</dt><dd>{msText(b.demand.serviceMs)}</dd></div>
        </dl>
      )}
      {units.length === 0 ? <p className="muted" data-testid="cost-compute-empty">Todavía no se simuló ninguna cola: avance la reproducción.</p> : queueMasked ? <Masked what="Resultado de la cola" /> : (
        <>
          <ul className="wll-cards" aria-label="Resultado por unidades de cómputo">
            {units.map((u) => (
              <li key={u.units} data-testid={`cost-units-${u.units}`} data-max-response={u.maxResponseMs ?? undefined} data-rejected={u.rejected} data-slots={u.slots} data-selected={shown?.units === u.units || undefined}>
                <b>{u.units} unidad(es)</b> · {fmtInt(u.slots)} plazas
                <span className="wll-card-line">Completadas {fmtInt(u.completed)} · rechazadas {fmtInt(u.rejected)} {u.rejected > 0 ? '✕ sobrecarga' : '✓ sin rechazos'}</span>
                <span className="wll-card-line">Espera máxima (SIM.) {msText(u.maxWaitMs)}</span>
                <span className="wll-card-line">Respuesta del peor cliente (SIM.) {msText(u.maxResponseMs)}</span>
                <Bar value={u.maxResponseMs} max={maxResp} label={`Respuesta peor con ${u.units} unidad(es): ${msText(u.maxResponseMs)}`} />
                {u.overloadReason ? <small className="wll-card-reason">{u.overloadReason}</small> : null}
              </li>
            ))}
          </ul>
          <label className="wll-pick">Ver las consultas con{' '}
            <select value={shown?.units ?? ''} onChange={(e) => setPicked(Number(e.target.value))} data-testid="cost-units-select" aria-label="Unidades de cómputo cuya cola se detalla">
              {units.map((u) => <option key={u.units} value={u.units}>{u.units} unidad(es)</option>)}
            </select>
          </label>
          {shown ? <JobsTable q={shown} /> : null}
          {model.scaling ? (
            <p className="wll-note" data-testid="cost-scaling" data-accepted={model.scaling.accepted}>
              <b>{model.scaling.accepted ? '✓ Escalado aceptado' : '✕ Escalado rechazado'}</b> a {fmtInt(model.scaling.requested)} unidades{model.scaling.reason ? `: ${model.scaling.reason}` : ''}.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

function EnginesSection({ view, hidden }: StageViewProps) {
  const model = costModel(view.focus.state);
  if (model.engines.length === 0) return null;
  return (
    <section aria-label="Varios motores sobre el mismo almacenamiento" data-testid="cost-engines">
      <h4>Dos motores leen el mismo almacenamiento (1 unidad cada uno)</h4>
      {hidden.has('cost:engines') ? <Masked /> : (
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Motores sobre el mismo almacenamiento (tabla desplazable)">
          <table className="wll-table">
            <thead><tr><th scope="col">Motor</th><th scope="col">Plazas</th><th scope="col">Archivos abiertos por consulta</th><th scope="col">Completadas</th><th scope="col">Rechazadas</th><th scope="col">Espera máxima (ms SIM.)</th><th scope="col">Respuesta peor (ms SIM.)</th></tr></thead>
            <tbody>{model.engines.map((e) => (
              <tr key={e.profile} data-testid={`cost-engine-${e.profile}`} data-max-response={e.maxResponseMs ?? undefined}>
                <th scope="row">{OPTION_LABEL[e.profile] ?? e.profile}</th><td className="num">{fmtInt(e.slots)}</td><td className="num">{e.demand ? fmtInt(e.demand.filesOpened) : NOT_AVAILABLE}</td>
                <td className="num">{fmtInt(e.completed)}</td><td className="num">{fmtInt(e.rejected)}</td><td className="num">{msText(e.maxWaitMs)}</td><td className="num">{msText(e.maxResponseMs)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ───────────── Costos ───────────── */

function ParamsSection({ view }: StageViewProps) {
  const model = costModel(view.focus.state);
  if (model.params.length === 0) return null;
  return (
    <section aria-label="Parámetros de costo y fórmula única" data-testid="cost-params">
      <h4>Fórmula única y parámetros (milli-uc ILUSTRATIVAS)</h4>
      <p className="wll-sim-label" data-testid="cost-formula">{model.formula}</p>
      <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Parámetros de costo (tabla desplazable)">
        <table className="wll-table">
          <thead><tr><th scope="col">Parámetro</th><th scope="col">Unidad del precio</th><th scope="col">Warehouse</th><th scope="col">Lake</th><th scope="col">Lakehouse</th><th scope="col">Supuesto declarado</th></tr></thead>
          <tbody>{model.params.map((p) => (
            <tr key={p.id} data-testid={`cost-param-${p.id}`}><th scope="row">{p.label}</th><td>{p.unit}</td><td className="num">{fmtInt(p.values['warehouse'] ?? 0)}</td><td className="num">{fmtInt(p.values['lake'] ?? 0)}</td><td className="num">{fmtInt(p.values['lakehouse'] ?? 0)}</td><td>{p.assumption}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}

function Breakdown({ load, option }: { load: LoadModel; option: OptionModel }) {
  return (
    <div className="wll-table-wrap" tabIndex={0} role="region" aria-label={`Desglose del costo de ${optionLabel(option.option)} (tabla desplazable)`} data-testid="cost-breakdown">
      <table className="wll-table">
        <caption className="wll-cap">{load.id} en {optionLabel(option.option)} · cantidad × precio = milli-uc</caption>
        <thead><tr><th scope="col">Componente</th><th scope="col">Perfil</th><th scope="col">Unidades</th><th scope="col">Parámetro</th><th scope="col">Cantidad</th><th scope="col">Precio</th><th scope="col">milli-uc</th></tr></thead>
        <tbody>{option.components.flatMap((c) => c.lines.map((l, i) => (
          <tr key={`${c.id}/${l.id}`} data-testid={`cost-line-${c.id}-${l.id}`}>
            <th scope="row">{i === 0 ? c.id : ''}</th><td>{i === 0 ? optionLabel(c.profile) : ''}</td><td className="num">{i === 0 ? (c.units === null ? NOT_AVAILABLE : fmtInt(c.units)) : ''}</td>
            <td>{paramLabel(l.id)}</td><td className="num">{fmtInt(l.quantity)}</td><td className="num">{fmtInt(l.priceMilli)}</td><td className="num">{fmtInt(l.milli)}</td>
          </tr>
        )))}</tbody>
        {option.transferMilli !== null ? <tfoot><tr><th scope="row" colSpan={6}>Transferencia entre perfiles</th><td className="num">{fmtInt(option.transferMilli)}</td></tr></tfoot> : null}
      </table>
    </div>
  );
}

function LoadsSection({ view, hidden }: StageViewProps) {
  const model = costModel(view.focus.state);
  const [picked, setPicked] = useState<string | null>(null);
  const [pickedOption, setPickedOption] = useState<string | null>(null);
  if (model.loads.length === 0) return null;
  const load = model.loads.find((l) => l.id === picked) ?? model.loads.at(-1) as LoadModel;
  const totalsMasked = hidden.has('cost:totals');
  const winnerMasked = hidden.has('cost:winner');
  // Bajo el candado la opción inicial no delata al ganador: es la primera de la lista.
  const option = load.options.find((o) => o.option === pickedOption) ?? (winnerMasked ? undefined : load.options.find((o) => o.option === load.winner)) ?? load.options[0];
  const max = Math.max(1, ...load.options.map((o) => o.totalMilli ?? 0));
  return (
    <section aria-label="Cargas de trabajo y costos" data-testid="cost-loads">
      <h4>Cargas de trabajo: costo ilustrativo por opción</h4>
      <label className="wll-pick">Carga{' '}
        <select value={load.id} onChange={(e) => { setPicked(e.target.value); setPickedOption(null); }} data-testid="cost-load-select" aria-label="Carga de trabajo evaluada">
          {model.loads.map((l) => <option key={l.id} value={l.id}>{l.id} · {l.title}</option>)}
        </select>
      </label>
      {hidden.has('cost:requirements') ? <Masked what="Requisitos de la carga" /> : (
        <div data-testid="cost-requirements">
          <p><b>{load.id}.</b> {load.description}{load.budgetMilli !== null ? ` Presupuesto máximo: ${milliText(load.budgetMilli)}.` : ''}</p>
          <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Componentes de la carga (tabla desplazable)">
            <table className="wll-table">
              <thead><tr><th scope="col">Componente</th><th scope="col">kB almacenados</th><th scope="col">Consultas</th><th scope="col">Clientes en el pico</th><th scope="col">Objetivo de latencia</th><th scope="col">Necesita</th></tr></thead>
              <tbody>{load.components.map((c) => (
                <tr key={c.id}><th scope="row">{c.label}</th><td className="num">{fmtInt(c.storedKB)}</td><td className="num">{fmtInt(c.queries)}</td><td className="num">{fmtInt(c.peakClients)}</td><td className="num">{c.sloMs === null ? 'sin objetivo' : msText(c.sloMs)}</td><td>{c.needs.length > 0 ? c.needs.join(', ') : 'nada especial'}</td></tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      )}
      <div className="wll-table-wrap" tabIndex={0} role="region" aria-label={`Opciones para ${load.id} (tabla desplazable)`} data-testid="cost-options">
        <table className="wll-table">
          <thead><tr><th scope="col">Opción</th><th scope="col">¿Cumple las restricciones?</th><th scope="col">Costo total (milli-uc ILUSTRATIVAS)</th><th scope="col">Comparación</th></tr></thead>
          <tbody>{load.options.map((o) => (
            <tr key={o.option} data-testid={`cost-opt-${load.id}-${o.option}`} data-selected={o.option === option?.option || undefined}
              {...(totalsMasked || winnerMasked ? {} : { 'data-winner': o.option === load.winner, 'data-total': o.totalMilli ?? undefined, 'data-feasible': o.feasible })}>
              <th scope="row"><button type="button" className="wll-linkbtn" onClick={() => setPickedOption(o.option)} aria-pressed={o.option === option?.option}>{optionLabel(o.option)}</button></th>
              <td>{winnerMasked ? <Masked /> : <>{FEASIBLE[String(o.feasible)]}{o.option === load.winner ? ` · ${WINNER_MARK}` : ''}{!o.feasible && o.blockers[0] ? <small className="wll-block"> {o.blockers[0]}</small> : null}</>}</td>
              <td className="num">{totalsMasked ? <Masked /> : milliText(o.totalMilli)}</td>
              <td>{totalsMasked ? null : <Bar value={o.totalMilli} max={max} label={`${optionLabel(o.option)}: ${milliText(o.totalMilli)}`} />}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {winnerMasked ? <Masked what="Decisión" /> : (
        <p className="wll-note" data-testid="cost-winner" data-winner={load.winner}>
          <b>{load.winner === 'none' ? '✕ Ninguna opción cumple las restricciones.' : `${WINNER_MARK}: ${optionLabel(load.winner)}.`}</b> {load.reason}
        </p>
      )}
      {totalsMasked ? <Masked what="Desglose" /> : option ? <Breakdown load={load} option={option} /> : null}
    </section>
  );
}

/* ───────────── Sensibilidad ───────────── */

function SensitivitySection({ view, hidden }: StageViewProps) {
  const model = costModel(view.focus.state);
  if (model.before.length === 0) return null;
  const a = model.assumption;
  const after = new Map<string, SummaryRow>(model.after.map((r) => [r.workloadId, r]));
  const sensMasked = hidden.has('cost:sensitivity');
  return (
    <section aria-label="Sensibilidad a un supuesto" data-testid="cost-sensitivity">
      <h4>Sensibilidad: ¿cambia el ganador si cambia un supuesto?</h4>
      {a ? (hidden.has('cost:assumption') ? <Masked what="Supuesto" /> : (
        <p className="wll-note" data-testid="cost-assumption"><b>Supuesto alterado:</b> precio de «{a.label}» en {optionLabel(a.profile)}, de {fmtInt(a.from)} a {fmtInt(a.to)} milli-uc. Supuesto declarado: {a.text}.</p>
      )) : <p className="muted">Todavía no se alteró ningún supuesto: avance la reproducción.</p>}
      {sensMasked ? <Masked what="Antes y después" /> : (
        <div className="wll-table-wrap" tabIndex={0} role="region" aria-label="Ganador de cada carga antes y después (tabla desplazable)" data-testid="cost-before-after">
          <table className="wll-table">
            <thead><tr><th scope="col">Carga</th><th scope="col">Ganador antes</th><th scope="col">Costo antes</th><th scope="col">Ganador después</th><th scope="col">Costo después</th><th scope="col">¿Cambia?</th></tr></thead>
            <tbody>{model.before.map((r) => {
              const n = after.get(r.workloadId);
              const changed = n ? n.winner !== r.winner : null;
              return (
                <tr key={r.workloadId} data-testid={`cost-sens-${r.workloadId}`} data-changed={changed ?? undefined} data-before={r.winner} data-after={n?.winner}>
                  <th scope="row">{r.workloadId}</th><td>{r.winner === 'none' ? 'ninguna opción' : optionLabel(r.winner)}</td><td className="num">{milliText(r.winnerTotalMilli)}</td>
                  <td>{n ? (n.winner === 'none' ? 'ninguna opción' : optionLabel(n.winner)) : NOT_AVAILABLE}</td><td className="num">{n ? milliText(n.winnerTotalMilli) : NOT_AVAILABLE}</td>
                  <td>{changed === null ? NOT_AVAILABLE : changed ? '⚠ el ganador cambia' : '= igual'}</td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Capítulo 14: separación de almacenamiento y cómputo, cargas de trabajo y costos ILUSTRATIVOS. Lee del estado publicado por `integration/scenarios-e14.ts`. */
export function WorkloadCostComparator(props: StageViewProps) {
  return (
    <section className="wll-cost" aria-label="Comparador de cargas y costos" data-testid="cost-view">
      <p className="wll-sim-label">Costos en unidades ILUSTRATIVAS (milli-uc, milésimas de unidad de costo) y tiempos en milisegundos SIMULADOS: no son precios de ningún proveedor ni mediciones.</p>
      <ComputeSection {...props} />
      <EnginesSection {...props} />
      <ParamsSection {...props} />
      <LoadsSection {...props} />
      <SensitivitySection {...props} />
    </section>
  );
}
