import { useSyncExternalStore } from 'react';
import type { SimulationProps } from '../../../src/platform/contracts';
import { CodeListing } from '../../../src/shared/code-viewer/CodeListing';
import { QuestionCard } from '../../../src/shared/evaluation/QuestionCard';
import { InspectorPanel, PropertyList } from '../../../src/shared/inspectors/InspectorPanel';
import { OperationHistory } from '../../../src/shared/inspectors/OperationLog';
import { answersLocked } from '../../../src/shared/modes/modes';
import { usePlaybackSnapshot } from '../../../src/shared/playback/usePlayback';
import { ShellControls } from '../../../src/shared/simulation-shell/ShellControls';
import { ShellHeader } from '../../../src/shared/simulation-shell/ShellHeader';
import { SimulationShell } from '../../../src/shared/simulation-shell/SimulationShell';
import { COMPACT_QUERY } from '../../../src/shared/ui/hooks';
import { CODE, LINE_OF, QUESTIONS, ROWS, stateAt, type RowState } from './model';
import { modes, MODULE_ID, playback, STEPS, ui } from './store';
import './tabular.css';

/** Inspector especializado del dominio: una fila, campo a campo, antes y después de la transformación. */
function RowInspector({ row, position }: { row: RowState; position: number }) {
  const history = STEPS.map((step, i) => ({ step, i })).filter(({ step, i }) => step.rowId === row.id && i < position);
  return (
    <InspectorPanel label={`Inspector de la fila ${row.id}`} eyebrow="Inspector de fila · antes y después" title={row.id}
      onClose={() => ui.set({ selected: null })} closeLabel="Cerrar inspector">
      <PropertyList items={[
        { label: 'Etapa', value: row.stage },
        { label: 'Motivo de rechazo', value: row.reason ?? '—' },
      ]} />
      <div className="fx-diff" data-testid="row-diff">
        <b>campo</b><b>entrada</b><b>ahora</b>
        <span>pais</span><span>«{row.original.pais ?? '∅'}»</span>
        <span className={row.pais !== row.original.pais ? 'changed' : ''} data-testid="row-pais">«{row.pais ?? '∅'}»</span>
        <span>monto</span><span>{row.original.monto ?? '∅'}</span><span>{row.monto ?? '∅'}</span>
      </div>
      <span className="eyebrow">Pasos aplicados ({history.length})</span>
      <OperationHistory empty="Sin pasos todavía." entries={history.map(({ step, i }) => ({
        key: i, at: `Paso ${i + 1}`, source: step.rowId, label: step.label, note: step.note, onSelect: () => playback.seek(i + 1),
      }))} />
    </InspectorPanel>
  );
}

export function TabularApp({ libraryHref, meta }: SimulationProps) {
  const snapshot = usePlaybackSnapshot(playback);
  const mode = useSyncExternalStore(modes.subscribe, modes.getState, modes.getState);
  const view = useSyncExternalStore(ui.subscribe, ui.getState, ui.getState);
  const state = stateAt(ROWS, STEPS, snapshot.position);
  const locked = answersLocked(mode);
  const step = state.last;
  const selected = state.rows.find((r) => r.id === view.selected) ?? null;
  const question = view.question ? QUESTIONS.find((q) => q.id === view.question?.id) ?? null : null;
  const explanation = step ? step.explain : 'Pulse «Paso siguiente» o «Reproducir» para procesar la primera fila.';

  return (
    <SimulationShell
      identity={{ id: MODULE_ID, term: meta.term }} rootClass="fx-tab"
      mode={mode.mode} display={{ fontScale: view.fontScale, reducedMotion: view.reducedMotion }}
      playback={playback}
      shortcuts={{
        keys: { c: () => ui.set({ side: !ui.getState().side }) },
        onEscape: () => {
          const v = ui.getState();
          if (v.selected || v.question) ui.set({ selected: null, question: null });
          else if (window.matchMedia(COMPACT_QUERY).matches && v.side) ui.set({ side: false });
        },
      }}
      panels={{ side: view.side, metrics: view.metrics, drawer: view.drawer }}
      onPanels={(patch) => ui.set(patch)}
      header={(
        <ShellHeader libraryHref={libraryHref} term={meta.term} playback={snapshot} locked={locked}
          objective="Seguir una fila desde que se recibe hasta que se publica o se rechaza." />
      )}
      stageView="table"
      stage={(
        <>
          <div className="fx-stage">
            <table className="fx-table" data-testid="fx-table">
              <caption className="sr-only">Filas de entrada y etapa en la que se encuentra cada una</caption>
              <thead><tr><th scope="col">Fila</th><th scope="col">País</th><th scope="col">Monto</th><th scope="col">Etapa</th></tr></thead>
              <tbody>
                {state.rows.map((r) => (
                  <tr key={r.id} className={step?.rowId === r.id ? 'current' : ''} data-row={r.id}>
                    <td><button className="fx-row-btn" onClick={() => ui.set({ selected: r.id })} aria-label={`Inspeccionar la fila ${r.id}`}>{r.id}</button></td>
                    <td data-testid={`pais-${r.id}`}>«{r.pais ?? '∅'}»</td>
                    <td>{r.monto ?? '∅'}</td>
                    <td><span className={`fx-stage-tag ${r.stage}`} data-testid={`stage-${r.id}`}>{r.stage}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="fx-out">
              <span data-testid="fx-published">Publicadas: {state.published.join(', ') || '—'}</span>
              <span data-testid="fx-rejected">Rechazadas: {state.rejected.join(', ') || '—'}</span>
            </div>
          </div>
          {question && view.question && (
            <QuestionCard question={question} revealed={view.question.revealed} locked={locked}
              onReveal={() => ui.set({ question: { id: question.id, revealed: true } })}
              onClose={() => ui.set({ question: null })} onContinue={() => ui.set({ question: null })} />
          )}
        </>
      )}
      caption={<p className="fx-caption" data-testid="fx-caption">{locked ? 'Explicación oculta durante la evaluación.' : explanation}</p>}
      sideLabel="Panel lateral: código y explicación"
      side={selected ? <RowInspector row={selected} position={snapshot.position} /> : view.side ? (
        <>
          <div className="editors">
            <CodeListing file="transformar.pseudo" kind="Pseudocódigo" status={step ? `▶ ${step.label}` : '○ sin ejecutar'}
              variables={[['fila', step?.rowId ?? '—'], ['publicadas', String(state.published.length)], ['rechazadas', String(state.rejected.length)]]}
              lines={CODE} activeIndex={step ? LINE_OF[step.kind] : -1} annotation={step?.note} instant={view.reducedMotion} />
          </div>
          <p className="fx-explain" data-testid="fx-explain">{locked ? 'Explicación oculta durante la evaluación.' : explanation}</p>
        </>
      ) : null}
      controls={(
        <ShellControls playback={playback}
          timeline={{ ariaLabel: 'Progreso de la transformación', detail: step ? step.label : 'sin pasos aplicados' }}
          modes={{
            available: modes.modes, state: mode, unlockAnswers: modes.unlockAnswers,
            // Al cambiar de modo se retira la pregunta proyectada: una respuesta revelada no sobrevive al cambio.
            setMode: (m, code) => { const ok = modes.setMode(m, code); if (ok) ui.set({ question: null }); return ok; },
            questions: QUESTIONS, onShowQuestion: (id) => ui.set({ question: { id, revealed: false } }),
          }}
          toggles={[{ id: 'code', on: view.side, onToggle: () => ui.set({ side: !view.side }), icon: 'code', label: 'Código', keyHint: 'C', testId: 'toggle-code', panel: 'side' }]}
          display={{ fontScale: view.fontScale, reducedMotion: view.reducedMotion }} onDisplay={(patch) => ui.set(patch)} />
      )}
    />
  );
}
