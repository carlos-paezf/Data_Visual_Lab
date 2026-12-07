import { useRef, useState } from 'react';
import { LEAK_FEATURE, type ConfigAdjustment, type ExperimentConfig, type PipelineResult } from '../../domain/ml';
import { LEAK_LABEL_KEY, NEUTRAL_LEAK_LABEL, PIPELINE_LABEL, mlComparison, pipelineLabel } from '../../content/programs3';
import { num } from '../../content/programs';
import { concealedKeys } from '../../content/questions';
import { pct } from '../../domain/metrics';
import { useDq } from '../../state/store';
import { useMode } from '../../state/view';
import { NumberField } from '../NumberField';
import type { ViewProps } from '../ViewArea';

type NumericKey = Exclude<keyof ExperimentConfig, 'leakage'>;
interface Field { key: NumericKey; label: string; /** Escala de la interfaz: las proporciones se editan en porcentaje. */ percent: boolean; step: number; range: string }

const FIELDS: readonly Field[] = [
  { key: 'n', label: 'Filas', percent: false, step: 100, range: '200–10.000' },
  { key: 'seed', label: 'Semilla', percent: false, step: 1, range: 'entero ≥ 0' },
  { key: 'missingRate', label: 'Celdas nulas', percent: true, step: 1, range: '0–60 %' },
  { key: 'noiseSd', label: 'Ruido (desv. típicas)', percent: false, step: 0.1, range: '0–3' },
  { key: 'labelFlipRate', label: 'Etiquetas invertidas', percent: true, step: 1, range: '0–40 %' },
  { key: 'duplicateRate', label: 'Filas duplicadas', percent: true, step: 1, range: '0–100 %' },
  { key: 'outlierRate', label: 'Filas con valor extremo', percent: true, step: 1, range: '0–20 %' },
  { key: 'shiftMagnitude', label: 'Desfase de la prueba (desv. típicas)', percent: false, step: 0.1, range: '0–3' },
  { key: 'underrepresentation', label: 'Subrepresentación en entrenamiento', percent: true, step: 5, range: '0–95 %' },
  { key: 'irrelevantCount', label: 'Variables irrelevantes', percent: false, step: 1, range: '0–20' },
];
const LABEL: Record<string, string> = { ...Object.fromEntries(FIELDS.map((f) => [f.key, f.label])), leakage: 'Variable adicional (cuarta tubería)' };

const shown = (f: Field, v: unknown): string => (typeof v !== 'number' ? '—' : f.percent ? `${String(+(v * 100).toFixed(2)).replace('.', ',')} %` : String(v).replace('.', ','));
const raw = (v: unknown): string => (typeof v === 'number' ? String(v).replace('.', ',') : typeof v === 'boolean' ? (v ? 'sí' : 'no') : v === undefined || v === null ? '—' : String(v));
const edit = (f: Field, v: number): number => (f.percent ? +(v * 100).toFixed(2) : v);

/** Controles del Laboratorio de ML: cada campo confirma al salir o con Intro; el dominio acota y deja constancia del ajuste. */
function MlLab({ requested, accepted }: { requested: Partial<ExperimentConfig>; accepted: ExperimentConfig }) {
  const store = useDq((s) => s.setMl);
  const [busy, setBusy] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  /** El experimento se calcula en el hilo principal (hasta ~4 s con 10.000 filas): se avisa antes de bloquear y se cede un fotograma. */
  const setMl = (patch: Partial<ExperimentConfig>) => {
    setBusy(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { store(patch); setBusy(false); setLeakNow(null); }, 40);
  };
  /** Valor mostrado de la casilla mientras el cálculo está pendiente (la casilla responde al instante). */
  const [leakNow, setLeakNow] = useState<boolean | null>(null);
  return (
    <fieldset className="index-lab" data-testid="ml-lab" aria-busy={busy}>
      <legend>Laboratorio del experimento</legend>
      <p className="muted" role="status" aria-live="polite" data-testid="ml-computing">{busy ? 'Calculando…' : ''}</p>
      <div className="lab-weights">
        {FIELDS.map((f) => {
          const v = requested[f.key] ?? accepted[f.key];
          return (
            <label key={f.key}>{f.label} <small>({f.range})</small>
              <NumberField label={`${f.label}, ${f.range}`} value={edit(f, v)} min={-1e12} max={1e12} step={f.step} testId={`lab-ml-${f.key}`}
                onCommit={(x) => setMl({ [f.key]: f.percent ? x / 100 : x })} />
            </label>
          );
        })}
        <label className="check"><input type="checkbox" checked={leakNow ?? requested.leakage ?? accepted.leakage} onChange={(e) => { setLeakNow(e.target.checked); setMl({ leakage: e.target.checked }); }} data-testid="lab-ml-leakage" /> Añadir la variante experimental con variable derivada de la etiqueta</label>
      </div>
    </fieldset>
  );
}

function AdjustmentList({ items }: { items: readonly ConfigAdjustment[] }) {
  if (!items.length) return <p className="muted" data-testid="ml-no-adjustments">Sin ajustes: se aceptó todo lo pedido.</p>;
  return (
    <table className="mini" data-testid="ml-adjustments">
      <caption>Ajustes del dominio</caption>
      <thead><tr><th scope="col">Campo</th><th scope="col">Pedido</th><th scope="col">Aplicado</th><th scope="col">Motivo</th></tr></thead>
      <tbody>{items.map((a) => <tr key={a.field}><th scope="row">{LABEL[a.field] ?? a.field}</th><td>{raw(a.requested)}</td><td>{raw(a.accepted)}</td><td className="prose">{a.reason}</td></tr>)}</tbody>
    </table>
  );
}

function Row({ p, locked, valid, concealed }: { p: PipelineResult; locked: boolean; valid: boolean; concealed: boolean }) {
  return (
    <tr data-testid={`ml-pipe-${p.name}`} className={valid || locked ? undefined : 'invalid'}>
      <th scope="row">{pipelineLabel(p.name, concealed)}{!valid && !locked && <small className="flag">Inválida: no es una evaluación</small>}</th>
      <td>{num(p.trainSize)} / {num(p.testSize)}</td>
      {!locked && <><td>{pct(p.metrics.accuracy)}</td><td>{pct(p.metrics.precision)}</td><td>{pct(p.metrics.recall)}</td><td data-testid={`ml-f1-${p.name}`}>{pct(p.metrics.f1)}</td><td>{p.confusion.tp} · {p.confusion.fp} · {p.confusion.tn} · {p.confusion.fn}</td></>}
    </tr>
  );
}

/**
 * Calidad para ML: tres tuberías sobre los mismos datos (referencia, contaminada y tratada) y, si se pide, una variante
 * con fuga de datos que se muestra aparte y marcada como inválida. El tratamiento no se da por mejor: la lectura sale de
 * las cifras. Con el candado de evaluación quedan la configuración aceptada y los tamaños; se ocultan métricas,
 * contaminación efectiva, ajustes y lectura.
 */
export function MlView({ view, locked }: ViewProps) {
  const hide = concealedKeys(view.chapter.id, locked);
  const f = view.ml;
  const requestedStore = useDq((s) => s.mlRequested);
  const lab = useMode().mode === 'lab' && !locked;
  if (!f) return null;
  const r = f.result;
  const valid = f.pipelines.filter((p) => !p.invalid).slice(0, f.shown);
  const leak = f.pipelines.slice(0, f.shown).find((p) => p.invalid) ?? null;
  const cur = f.current;
  const eff = r.effective;
  return (
    <div className="ml-view" data-testid="ml-view">
      {f.shown === 0 ? <p className="verdict" data-testid="ml-empty">Avance un paso para entrenar la primera tubería con los mismos datos.</p> : (
        <>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Resultados por tubería">
            <table className="mini" data-testid="ml-pipelines">
              <caption>{locked ? 'Tuberías' : 'Tuberías válidas (el modelo es el mismo; cambia el tratamiento de los datos)'}</caption>
              <thead><tr><th scope="col">Tubería</th><th scope="col">Entrenamiento / prueba</th>{!locked && <><th scope="col">Exactitud</th><th scope="col">Precisión</th><th scope="col">Recall</th><th scope="col">F1</th><th scope="col">VP · FP · VN · FN</th></>}</tr></thead>
              <tbody>{valid.map((p) => <Row key={p.name} p={p} locked={locked} valid concealed={hide.has(LEAK_LABEL_KEY)} />)}</tbody>
            </table>
          </div>
          {leak && (
            <div className={locked ? 'table-wrap' : 'table-wrap invalid-box'} tabIndex={0} role="region" aria-label={hide.has(LEAK_LABEL_KEY) ? NEUTRAL_LEAK_LABEL : 'Variante experimental'}>
              <table className="mini" data-testid="ml-leakage">
                <caption>{locked ? pipelineLabel('leakage', hide.has(LEAK_LABEL_KEY)) : 'Variante experimental inválida (no se compara con las anteriores)'}</caption>
                <thead><tr><th scope="col">Tubería</th><th scope="col">Entrenamiento / prueba</th>{!locked && <><th scope="col">Exactitud</th><th scope="col">Precisión</th><th scope="col">Recall</th><th scope="col">F1</th><th scope="col">VP · FP · VN · FN</th></>}</tr></thead>
                <tbody><Row p={leak} locked={locked} valid={false} concealed={hide.has(LEAK_LABEL_KEY)} /></tbody>
              </table>
              {!locked && <p className="verdict bad" data-testid="ml-leak-note">La variable {LEAK_FEATURE} se deriva de la etiqueta y no existe al predecir. Un F1 alto aquí no es un buen resultado: es una evaluación incorrecta.</p>}
            </div>
          )}
          {!locked && f.shown >= 3 && (
            <section aria-label="Lectura de la comparación" data-testid="ml-reading">
              <h3>Lectura de la comparación</h3>
              <ul className="reasons">{mlComparison(r).map((t) => <li key={t}>{t}</li>)}</ul>
            </section>
          )}
          {!locked && cur && !cur.invalid && (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Resultado por región">
              <table className="mini" data-testid="ml-regions">
                <caption>Por región · {PIPELINE_LABEL[cur.name]}</caption>
                <thead><tr><th scope="col">Región</th><th scope="col">Filas de prueba</th><th scope="col">Recall</th><th scope="col">F1</th></tr></thead>
                <tbody>{cur.byRegion.map((g) => <tr key={g.group}><th scope="row">{g.group}</th><td>{g.n}</td><td>{pct(g.metrics.recall)}</td><td>{pct(g.metrics.f1)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
      {lab && <MlLab requested={requestedStore} accepted={r.accepted} />}
      <div className="ml-top">
        <table className="mini" data-testid="ml-config">
          <caption>Configuración {locked ? 'aceptada' : 'pedida y aceptada'}</caption>
          <thead><tr><th scope="col">Campo</th>{!locked && <th scope="col">Pedido</th>}<th scope="col">Aceptado</th></tr></thead>
          <tbody>
            {FIELDS.map((x) => <tr key={x.key}><th scope="row">{x.label}</th>{!locked && <td>{r.requested[x.key] === undefined ? 'por defecto' : raw(r.requested[x.key])}</td>}<td>{shown(x, r.accepted[x.key])}</td></tr>)}
            <tr><th scope="row">{LABEL.leakage}</th>{!locked && <td>{r.requested.leakage === undefined ? 'por defecto' : raw(r.requested.leakage)}</td>}<td>{raw(r.accepted.leakage)}</td></tr>
          </tbody>
        </table>
        {!locked && (
          <div>
            <AdjustmentList items={r.adjustments} />
            <table className="mini" data-testid="ml-effective">
              <caption>Contaminación efectiva (lo realmente aplicado)</caption>
              <tbody>
                <tr><th scope="row">Filas limpias → tras contaminar</th><td>{num(eff.cleanRows)} → {num(eff.rowsAfterContamination)}</td></tr>
                <tr><th scope="row">Celdas anuladas</th><td>{num(eff.nullCells)}</td></tr>
                <tr><th scope="row">Celdas con ruido</th><td>{num(eff.noisyCells)}</td></tr>
                <tr><th scope="row">Valores extremos</th><td>{num(eff.outlierCells)}</td></tr>
                <tr><th scope="row">Etiquetas invertidas</th><td>{num(eff.labelsFlipped)}</td></tr>
                <tr><th scope="row">Filas duplicadas añadidas</th><td>{num(eff.duplicatesAdded)}</td></tr>
                <tr><th scope="row">Variables irrelevantes</th><td>{eff.irrelevantColumns}</td></tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
