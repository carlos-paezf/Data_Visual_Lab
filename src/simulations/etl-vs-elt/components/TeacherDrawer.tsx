import { NumberField } from './NumberField';
import { useState } from 'react';
import { QuestionList, TeacherPanel, type TeacherSection } from '../../../shared/teacher/TeacherPanel';
import { Icon } from '../../../shared/ui/Icons';
import { incidentInfo, INCIDENTS } from '../content/incidents';
import { NOTES } from '../content/notes';
import { QUESTIONS } from '../content/questions';
import type { EtlQuestion } from '../content/types';
import { LAB_LIMITS, type IncidentId, type LabParams } from '../domain/scenario';
import type { Failure, Options } from '../domain/types';
import { useEtl, type TeacherTab } from '../state/store';
import type { View } from '../state/view';

export const questionsOf = (chapterId: number): readonly EtlQuestion[] => QUESTIONS.filter((q) => q.chapter === chapterId);

type Choice<K extends keyof Options> = { key: K; label: string; hint: string; options: readonly { value: Options[K]; label: string }[] };
const choice = <K extends keyof Options>(c: Choice<K>) => c;

/** Decisiones de diseño editables. Son las mismas para las dos tuberías: la comparación es neutral. */
const CHOICES = [
  choice({ key: 'staging', label: 'Staging de ETL', hint: 'Dónde deja ETL la copia original antes de transformar.',
    options: [{ value: 'transient', label: 'Temporal: se purga tras la carga' }, { value: 'persistent', label: 'Persistente: se conserva' }, { value: 'none', label: 'Ninguno: en memoria' }] }),
  choice({ key: 'schemaPolicy', label: 'Cambio de esquema', hint: 'Qué hacer si una columna cambia de nombre o de tipo.',
    options: [{ value: 'reject', label: 'Rechazar el lote afectado' }, { value: 'adapt', label: 'Adaptar con un alias registrado' }, { value: 'accept', label: 'Aceptar sin comprobar' }] }),
  choice({ key: 'nullPolicy', label: 'Importe nulo', hint: 'Política de negocio ante un valor obligatorio sin dato.',
    options: [{ value: 'quarantine', label: 'Cuarentena' }, { value: 'impute-zero', label: 'Imputar 0 (documentado)' }, { value: 'exclude', label: 'Excluir de la publicación' }] }),
  choice({ key: 'conflictPolicy', label: 'Duplicado contradictorio', hint: 'Dos registros con la misma clave y valores distintos.',
    options: [{ value: 'quarantine', label: 'Cuarentena de ambos' }, { value: 'latest', label: 'Prevalece el último adquirido' }] }),
  choice({ key: 'joinMode', label: 'Integración con el catálogo', hint: 'Cómo se une cada venta con su cliente.',
    options: [{ value: 'validated', label: 'Validación referencial + JOIN' }, { value: 'inner', label: 'INNER JOIN sin validar' }, { value: 'left', label: 'LEFT JOIN sin validar' }] }),
  choice({ key: 'loadStrategy', label: 'Estrategia de carga', hint: 'Cómo se escribe en analytics.ventas.',
    options: [{ value: 'merge', label: 'MERGE / UPSERT por clave' }, { value: 'append', label: 'APPEND' }, { value: 'overwrite', label: 'OVERWRITE' }, { value: 'insert', label: 'INSERT con clave primaria' }] }),
  choice({ key: 'piiControl', label: 'Dato personal (correo)', hint: 'Control aplicado al aterrizar los datos.',
    options: [{ value: 'mask', label: 'Enmascarar' }, { value: 'drop', label: 'No cargar (minimización)' }, { value: 'none', label: 'Sin control' }] }),
] as const;

const FLAGS: { key: 'keepRaw' | 'dedupe' | 'outputGate'; label: string }[] = [
  { key: 'keepRaw', label: 'ELT conserva la zona Raw tras publicar' },
  { key: 'dedupe', label: 'Resolver duplicados' },
  { key: 'outputGate', label: 'La validación de salida bloquea la publicación' },
];
const FAILURES: { id: string; label: string; value: Failure | null }[] = [
  { id: 'none', label: 'Sin fallo', value: null },
  { id: 'extract', label: 'Extracción: conexión perdida, con reintento', value: { stage: 'extract', atomic: true, retry: true } },
  { id: 'transform', label: 'Transformación: error, con reintento', value: { stage: 'transform', atomic: true, retry: true } },
  { id: 'load-retry', label: 'Carga parcial sin transacción, con reintento', value: { stage: 'load', atomic: false, retry: true } },
  { id: 'load-atomic', label: 'Carga con transacción (rollback), con reintento', value: { stage: 'load', atomic: true, retry: true } },
  { id: 'load-partial', label: 'Carga parcial sin reintento', value: { stage: 'load', atomic: false, retry: false } },
];
const failureId = (f: Failure | null): string => FAILURES.find((x) => JSON.stringify(x.value) === JSON.stringify(f))?.id ?? 'none';

const LAB_FIELDS: { key: keyof LabParams; label: string; min: number; max: number; step: number }[] = [
  { key: 'records', label: 'Registros', min: LAB_LIMITS.records[0], max: LAB_LIMITS.records[1], step: 1 },
  { key: 'sources', label: 'Fuentes (2 a 4)', min: 2, max: 4, step: 1 },
  { key: 'pNull', label: 'Proporción de importes nulos', min: 0, max: 0.5, step: 0.05 },
  { key: 'pDuplicate', label: 'Proporción de duplicados', min: 0, max: 0.5, step: 0.05 },
  { key: 'pBadAmount', label: 'Proporción de importes negativos', min: 0, max: 0.5, step: 0.05 },
  { key: 'pBadDate', label: 'Proporción de fechas inexistentes', min: 0, max: 0.5, step: 0.05 },
  { key: 'pOrphan', label: 'Proporción de clientes desconocidos', min: 0, max: 0.5, step: 0.05 },
  { key: 'seed', label: 'Semilla', min: LAB_LIMITS.seed[0], max: LAB_LIMITS.seed[1], step: 1 },
];

function ScenarioSection({ view }: { view: View }) {
  const setOption = useEtl((s) => s.setOption);
  const setLab = useEtl((s) => s.setLab);
  const lab = useEtl((s) => s.lab);
  const hypothesis = useEtl((s) => s.hypothesis);
  const setHypothesis = useEtl((s) => s.setHypothesis);
  const reset = useEtl((s) => s.resetScenario);
  const errors = useEtl((s) => s.errors);
  const audit = useEtl((s) => s.audit);
  const o = view.scenario.options;
  const t = view.etl.trace.states[view.etl.trace.states.length - 1];
  return (
    <div className="drawer-body">
      <p className="muted">Cada cambio vuelve a ejecutar las dos tuberías desde el principio con las mismas reglas. La posición de la reproducción se conserva. Los campos numéricos se aplican al salir del campo o con Intro.</p>
      {errors.length > 0 && <p className="halted" role="alert" data-testid="scenario-errors">Cambio rechazado: {errors.join(' ')}</p>}
      {view.chapter.lab && (
        <fieldset>
          <legend>Datos generados</legend>
          {LAB_FIELDS.map((f) => (
            <label key={f.key} className="field" htmlFor={`lab-${f.key}`}>
              <span>{f.label}</span>
              <NumberField id={`lab-${f.key}`} min={f.min} max={f.max} step={f.step} value={lab[f.key]} onCommit={(n) => setLab({ [f.key]: n })} testId={`lab-${f.key}`} />
            </label>
          ))}
          <label className="field" htmlFor="lab-hypothesis">
            <span>Hipótesis antes de ejecutar</span>
            <textarea id="lab-hypothesis" rows={2} maxLength={240} value={hypothesis} onChange={(e) => setHypothesis(e.target.value)} placeholder="Ej.: con APPEND y dos ejecuciones el total se duplica" data-testid="lab-hypothesis" />
          </label>
          <p className="muted" data-testid="lab-result">Resultado al final: {t.target.length} filas publicadas de {t.records.length} adquiridas.</p>
        </fieldset>
      )}
      <fieldset>
        <legend>Decisiones de diseño</legend>
        {CHOICES.map((c) => (
          <label key={c.key} className="field" htmlFor={`opt-${c.key}`} title={c.hint}>
            <span>{c.label}</span>
            <select id={`opt-${c.key}`} value={String(o[c.key])} onChange={(e) => setOption({ [c.key]: e.target.value } as Partial<Options>)} data-testid={`opt-${c.key}`}>
              {c.options.map((x) => <option key={String(x.value)} value={String(x.value)}>{x.label}</option>)}
            </select>
          </label>
        ))}
        {FLAGS.map((f) => (
          <label key={f.key} className="field toggle-field" htmlFor={`opt-${f.key}`}>
            <input id={`opt-${f.key}`} type="checkbox" checked={o[f.key]} onChange={(e) => setOption({ [f.key]: e.target.checked })} data-testid={`opt-${f.key}`} />
            <span>{f.label}</span>
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Ejecuciones, fallos y reglas</legend>
        <label className="field toggle-field" htmlFor="opt-runs">
          <input id="opt-runs" type="checkbox" checked={o.runs === 2} onChange={(e) => setOption({ runs: e.target.checked ? 2 : 1 })} data-testid="opt-runs" />
          <span>Ejecutar el pipeline dos veces</span>
        </label>
        <label className="field" htmlFor="opt-failure">
          <span>Fallo simulado</span>
          <select id="opt-failure" value={failureId(o.failure)} onChange={(e) => setOption({ failure: FAILURES.find((x) => x.id === e.target.value)?.value ?? null })} data-testid="opt-failure">
            {FAILURES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </label>
        <label className="field" htmlFor="opt-ruleVersion">
          <span>Regla de normalización de ciudades</span>
          <select id="opt-ruleVersion" value={o.ruleVersion} onChange={(e) => setOption({ ruleVersion: e.target.value === '2' ? 2 : 1 })} data-testid="opt-ruleVersion">
            <option value={1}>v1: «Bogotá»</option><option value={2}>v2: «Bogotá, D. C.»</option>
          </select>
        </label>
      </fieldset>
      <button type="button" className="btn small" onClick={reset} data-testid="scenario-reset">Restablecer el capítulo</button>
      {audit.length > 0 && (
        <>
          <h4>Cambios registrados ({audit.length})</h4>
          <ol className="notes" data-testid="scenario-audit">{audit.slice(-6).map((a) => <li key={a.n}><b>{a.action}:</b> {a.detail}</li>)}</ol>
        </>
      )}
    </div>
  );
}

function IncidentsSection() {
  const active = useEtl((s) => s.incidents);
  const toggle = useEtl((s) => s.toggleIncident);
  const [focus, setFocus] = useState<IncidentId>('missing-field');
  const info = incidentInfo(focus);
  return (
    <div className="drawer-body">
      <p className="muted">El incidente se añade a los datos de entrada y afecta por igual a las dos tuberías. Pulse de nuevo para retirarlo.</p>
      <div className="incident-grid">
        {INCIDENTS.map((x) => (
          <button key={x.id} type="button" className={`btn small ${active.includes(x.id) ? 'on' : ''}`} aria-pressed={active.includes(x.id)}
            onFocus={() => setFocus(x.id)} onMouseEnter={() => setFocus(x.id)} onClick={() => { setFocus(x.id); toggle(x.id); }} data-testid={`inject-${x.id}`}>
            {active.includes(x.id) ? '✓ ' : ''}{x.label}
          </button>
        ))}
      </div>
      <article className="incident-info" aria-live="polite">
        <h4><Icon name="alert" size={15} /> {info.label}</h4>
        <dl>
          <div><dt>Causa</dt><dd>{info.cause}</dd></div>
          <div><dt>Componente afectado</dt><dd>{info.component}</dd></div>
          <div><dt>Impacto</dt><dd>{info.impact}</dd></div>
          <div><dt>Qué se observa</dt><dd>{info.observable}</dd></div>
          <div><dt>Mitigación</dt><dd>{info.mitigation}</dd></div>
        </dl>
      </article>
      {active.length > 0 && (
        <>
          <h4>Incidentes activos</h4>
          <ul className="injected">
            {active.map((id) => (
              <li key={id}>
                <span>{incidentInfo(id as IncidentId).label}</span>
                <button className="icon-btn" onClick={() => toggle(id)} aria-label={`Retirar incidente ${incidentInfo(id as IncidentId).label}`}><Icon name="close" size={14} /></button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function NotesSection({ chapterId }: { chapterId: number }) {
  return (
    <div className="drawer-body">
      <h4>Guion sugerido</h4>
      <ul className="notes">{(NOTES[chapterId] ?? []).map((n) => <li key={n}>{n}</li>)}</ul>
      <h4>Atajos</h4>
      <dl className="kv shortcuts">
        <div><dt>Espacio</dt><dd>Reproducir o pausar</dd></div>
        <div><dt>← / →</dt><dd>Operación anterior / siguiente</dd></div>
        <div><dt>R</dt><dd>Volver al inicio</dd></div>
        <div><dt>F</dt><dd>Pantalla completa</dd></div>
        <div><dt>C / M</dt><dd>Código / métricas</dd></div>
        <div><dt>D / P</dt><dd>Docente / presentación</dd></div>
        <div><dt>Esc</dt><dd>Cerrar inspector y paneles</dd></div>
      </dl>
    </div>
  );
}

const SECTIONS: readonly TeacherSection<TeacherTab>[] = [
  { id: 'scenario', label: 'Escenario', icon: 'sliders', editing: true },
  { id: 'incidents', label: 'Incidentes', icon: 'alert', editing: true },
  { id: 'questions', label: 'Preguntas', icon: 'question' },
  { id: 'notes', label: 'Notas', icon: 'note' },
];

/** Panel privado del docente: no forma parte del contenido proyectado en modo presentación. */
export function TeacherDrawer({ view, lab }: { view: View; lab: boolean }) {
  const tab = useEtl((s) => s.teacherTab);
  const set = useEtl((s) => s.set);
  return (
    <TeacherPanel sections={SECTIONS} value={tab} onChange={(id) => set({ teacherTab: id })} onClose={() => set({ teacher: false })}
      canEdit={lab} editHint="El escenario y los incidentes se editan en modo Laboratorio.">
      {(current) => (
        <>
          {current === 'scenario' && <ScenarioSection view={view} />}
          {current === 'incidents' && <IncidentsSection />}
          {current === 'questions' && (
            <QuestionList questions={questionsOf(view.chapter.id).map((q) => ({ id: q.id, prompt: q.prompt, answer: q.answer, meta: `Objetivo: ${q.objective}` }))}
              onAsk={(id) => set({ question: { id, revealed: false } })} />
          )}
          {current === 'notes' && <NotesSection chapterId={view.chapter.id} />}
        </>
      )}
    </TeacherPanel>
  );
}
