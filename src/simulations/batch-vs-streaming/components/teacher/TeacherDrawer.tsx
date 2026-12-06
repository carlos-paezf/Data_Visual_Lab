import { useEffect, useRef, useState } from 'react';
import { INCIDENTS, incidentInfo } from '../../engine/incidents/catalog';
import type { IncidentType } from '../../engine/types';
import { chapterById } from '../../chapters';
import { MAX_EVENTS, paramDef, type ParamDef } from '../../params';
import { usePlayer } from '../../stores/player';
import { Icon } from '../../../../shared/ui/Icons';
import { secs } from '../format';
import { Tabs } from '../../../../shared/ui/Tabs';

function Field({ def }: { def: ParamDef }) {
  const config = usePlayer((s) => s.config);
  const setParam = usePlayer((s) => s.setParam);
  const value = def.get(config);
  const id = `param-${def.key}`;
  // El deslizador muestra el valor al instante y recalcula la simulación al dejar de moverse.
  const [draft, setDraft] = useState<number | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<number | null>(null);
  // Al desmontar (cambio de pestaña del panel) el valor pendiente se aplica en lugar de perderse (QA2-13).
  useEffect(() => () => {
    window.clearTimeout(timer.current);
    if (pending.current !== null) { setParam(def.key, pending.current); pending.current = null; }
  }, [def.key, setParam]);
  const slide = (v: number) => {
    setDraft(v);
    pending.current = v;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => { pending.current = null; setParam(def.key, v); setDraft(null); }, 180);
  };
  if (def.kind === 'toggle') {
    return (
      <label className="field toggle-field" htmlFor={id} title={def.hint}>
        <input id={id} type="checkbox" checked={Boolean(value)} onChange={(e) => setParam(def.key, e.target.checked)} />
        <span>{def.label}</span>
      </label>
    );
  }
  if (def.kind === 'select') {
    return (
      <label className="field" htmlFor={id} title={def.hint}>
        <span>{def.label}</span>
        <select id={id} value={String(value)} onChange={(e) => setParam(def.key, e.target.value)}>
          {def.options?.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
    );
  }
  return (
    <label className="field" htmlFor={id} title={def.hint}>
      <span>{def.label} <b>{String(draft ?? value)}{def.unit ? ` ${def.unit}` : ''}</b></span>
      <input id={id} type="range" min={def.min} max={def.max} step={def.step} value={draft ?? Number(value)}
        onChange={(e) => slide(Number(e.target.value))} />
      {def.hint && <small>{def.hint}</small>}
    </label>
  );
}

function Incidents() {
  const inject = usePlayer((s) => s.inject);
  const remove = usePlayer((s) => s.removeIncident);
  const injected = usePlayer((s) => s.injected);
  const simTime = usePlayer((s) => s.simTime);
  const [focus, setFocus] = useState<IncidentType>('duplicate');
  const atEnd = usePlayer((s) => s.simTime >= s.trace.endTime);
  const info = incidentInfo(focus);
  return (
    <div className="drawer-body">
      <p className="muted">Se inyecta en el instante actual (t = {secs(simTime, 2)}) y afecta por igual a todas las arquitecturas. El pasado no cambia.</p>
      <div className="incident-grid">
        {INCIDENTS.map((x) => (
          <button key={x.type} className={`btn small ${focus === x.type ? 'on' : ''}`} onFocus={() => setFocus(x.type)} onMouseEnter={() => setFocus(x.type)}
            onClick={() => { setFocus(x.type); inject(x.type); }} disabled={atEnd} data-testid={`inject-${x.type}`}>
            {x.label}
          </button>
        ))}
      </div>
      <article className="incident-info">
        <h4><Icon name="alert" size={15} /> {info.label}</h4>
        <dl>
          <div><dt>Causa</dt><dd>{info.cause}</dd></div>
          <div><dt>Componente</dt><dd>{info.component}</dd></div>
          <div><dt>Impacto</dt><dd>{info.impact}</dd></div>
          <div><dt>Mitigación</dt><dd>{info.mitigation}</dd></div>
          <div><dt>Lectura de gobernanza</dt><dd>{info.governance}</dd></div>
        </dl>
      </article>
      {injected.length > 0 && (
        <>
          <h4>Incidentes activos</h4>
          <ul className="injected">
            {injected.map((x, i) => (
              <li key={`${x.type}-${x.at}-${i}`}>
                <span>{incidentInfo(x.type).label} · t = {secs(x.at, 2)}</span>
                <button className="icon-btn" onClick={() => remove(i)} aria-label={`Retirar incidente ${incidentInfo(x.type).label}`}><Icon name="close" size={14} /></button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Params() {
  const chapterId = usePlayer((s) => s.chapterId);
  const trace = usePlayer((s) => s.trace);
  const ch = chapterById(chapterId);
  const defs = ch.params.map(paramDef);
  const groups = [...new Set(defs.map((d) => d.group))];
  if (!defs.length) return <div className="drawer-body"><p className="muted">Este capítulo usa el escenario determinístico sin parámetros editables. El Laboratorio (último capítulo) permite modificarlos todos.</p></div>;
  return (
    <div className="drawer-body">
      <p className="muted">Cada cambio recalcula la simulación desde t = 0. Eventos generados: {trace.events.length} (máx. {MAX_EVENTS}).</p>
      {groups.map((g) => (
        <fieldset key={g}>
          <legend>{g}</legend>
          {defs.filter((d) => d.group === g).map((d) => <Field key={d.key} def={d} />)}
        </fieldset>
      ))}
    </div>
  );
}

function Questions() {
  const chapterId = usePlayer((s) => s.chapterId);
  const showQuestion = usePlayer((s) => s.showQuestion);
  const ch = chapterById(chapterId);
  return (
    <div className="drawer-body">
      <p className="muted">Proyecte la pregunta; la respuesta permanece oculta hasta que la revele.</p>
      {ch.questions.map((q) => (
        <article key={q.id} className="q-card">
          <p><b>{q.prompt}</b></p>
          <p className="muted">{q.at !== undefined ? `Pausa automática en t = ${secs(q.at)} (modo guiado).` : 'Pregunta manual.'}</p>
          <details>
            <summary>Respuesta (solo docente)</summary>
            <p>{q.answer}</p>
          </details>
          <button className="btn small" onClick={() => showQuestion(q.id)} data-testid={`ask-${q.id}`}>Proyectar pregunta</button>
        </article>
      ))}
    </div>
  );
}

function Notes() {
  const ch = chapterById(usePlayer((s) => s.chapterId));
  return (
    <div className="drawer-body">
      <h4>Guion sugerido</h4>
      <ul className="notes">{ch.teacher.map((n) => <li key={n}>{n}</li>)}</ul>
      <h4>Atajos</h4>
      <dl className="kv shortcuts">
        <div><dt>Espacio</dt><dd>Reproducir o pausar</dd></div>
        <div><dt>← / →</dt><dd>Operación anterior / siguiente</dd></div>
        <div><dt>R</dt><dd>Reiniciar</dd></div>
        <div><dt>F</dt><dd>Pantalla completa</dd></div>
        <div><dt>C / M</dt><dd>Código / métricas</dd></div>
        <div><dt>D / P / G</dt><dd>Docente / presentación / guiado</dd></div>
        <div><dt>1 – 4</dt><dd>Profundidad conceptual</dd></div>
        <div><dt>Esc</dt><dd>Cerrar paneles</dd></div>
      </dl>
    </div>
  );
}

const TABS = [
  { id: 'incidents', label: 'Incidentes', icon: 'alert' },
  { id: 'params', label: 'Parámetros', icon: 'sliders' },
  { id: 'questions', label: 'Preguntas', icon: 'question' },
  { id: 'notes', label: 'Notas', icon: 'note' },
] as const;

/** Panel privado del docente: no forma parte del contenido proyectado en modo presentación. */
export function TeacherDrawer() {
  const tab = usePlayer((s) => s.teacherTab);
  const set = usePlayer((s) => s.set);
  const lab = usePlayer((s) => s.mode === 'lab');
  // Modificar la configuración (incidentes y parámetros) es propio del modo Laboratorio.
  const editing = (id: string) => id === 'incidents' || id === 'params';
  const current = !lab && editing(tab) ? 'questions' : tab;
  return (
    <aside className="drawer" aria-label="Panel del docente" tabIndex={-1}>
      <header>
        <span className="eyebrow">Panel del docente</span>
        <button className="icon-btn" onClick={() => set({ teacher: false })} aria-label="Cerrar panel del docente"><Icon name="close" /></button>
      </header>
      <Tabs label="Secciones del panel del docente" value={current} onChange={(id) => set({ teacherTab: id })} panelId="drawer-panel"
        items={TABS.map((t) => ({
          id: t.id, testId: `tab-${t.id}`, disabled: !lab && editing(t.id),
          title: !lab && editing(t.id) ? 'Disponible en modo Laboratorio' : undefined,
          label: <><Icon name={t.icon} size={14} />{t.label}</>,
        }))} />
      {!lab && <p className="drawer-hint">Incidentes y parámetros se editan en modo Laboratorio.</p>}
      <div id="drawer-panel" role="tabpanel" className="drawer-panel">
        {current === 'incidents' && <Incidents />}
        {current === 'params' && <Params />}
        {current === 'questions' && <Questions />}
        {current === 'notes' && <Notes />}
      </div>
    </aside>
  );
}
