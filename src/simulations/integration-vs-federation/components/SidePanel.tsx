import { CodeListing } from '../../../shared/code-viewer/CodeListing';
import { OperationLog } from '../../../shared/inspectors/OperationLog';
import { Tabs } from '../../../shared/ui/Tabs';
import { useReducedMotion } from '../../../shared/ui/motion';
import { PLAN_STAGES, stagesOf } from '../content/chapters';
import { CODE_FOOT, CONCEPTS, pedagogyOf } from '../content/explain';
import { securityCode } from '../state/govern';
import { LOCATION_LABEL, OP_STATE } from '../content/format';
import { nodeLineMap, type CodeView } from '../domain/code';
import { codeFor } from '../state/scenario';
import { playback, useIvf, type CodeKind, type SideTab } from '../state/store';
import type { IvfView } from '../state/view';

const PY_KEYWORDS: ReadonlySet<string> = new Set(['import', 'and', 'or', 'not', 'in', 'True', 'False', 'None']);
const SQL_KEYWORDS: ReadonlySet<string> = new Set([
  'SELECT', 'FROM', 'WHERE', 'AS', 'LEFT', 'INNER', 'JOIN', 'ON', 'WITH', 'UNION', 'ALL', 'GROUP', 'BY', 'ORDER', 'DESC', 'ASC', 'DISTINCT', 'IS', 'NULL', 'AND', 'OR',
]);

const KINDS: { id: CodeKind; label: string; file: string }[] = [
  { id: 'sql', label: 'SQL', file: 'consulta.sql' },
  { id: 'python', label: 'pandas', file: 'consulta.py' },
  { id: 'explain', label: 'EXPLAIN', file: 'plan.txt' },
];

/** Sin las «Decisiones del planificador» del EXPLAIN (son una conclusión: se ocultan con la clave `plan:decisions`). */
function withoutDecisions(v: CodeView): CodeView {
  const at = v.lines.indexOf('Decisiones del planificador:');
  if (at < 0) return v;
  return { ...v, lines: v.lines.slice(0, Math.max(0, at - 1)) };
}

/**
 * Código del panel lateral. En la vista del plan (capítulos 1 a 8 y la pestaña «Plan») resalta el operador activo. En el
 * capítulo 13 se genera con la consulta efectiva del rol elegido. En las demás vistas es el plan del escenario del capítulo 1:
 * se rotula así y no muestra operador activo ni «sin ejecutar», porque esas vistas no recorren el plan.
 */
function CodePane({ view, hidden, instant }: { view: IvfView; hidden: ReadonlySet<string>; instant: boolean }) {
  const kind = useIvf((s) => s.codeKind);
  const set = useIvf((s) => s.set);
  const stored = useIvf((s) => s.stage);
  const role = useIvf((s) => s.secRole);
  const reqId = useIvf((s) => s.secRequest);
  const stages = stagesOf(view.chapter);
  const stage = stages.includes(stored) ? stored : stages[0];
  const security = stage === 'security';
  const planView = PLAN_STAGES.includes(stage);
  const codes = security ? securityCode(role, reqId, view.strategy, view.variant.pushdown) : codeFor(view.strategy, view.join, view.variant.pushdown, view.variant.shape);
  const meta = KINDS.find((k) => k.id === kind) ?? KINDS[0];
  const raw = kind === 'sql' ? codes.sql : kind === 'python' ? codes.python : codes.explain;
  const cv = kind === 'explain' && hidden.has('plan:decisions') ? withoutDecisions(raw) : raw;
  const map = !planView || security ? {} : kind === 'explain' ? (codes as ReturnType<typeof codeFor>).explain.nodeLines : nodeLineMap(raw, view.run.plan);
  const a = planView ? view.active : null;
  const lines = a ? map[a.step.node.id] ?? [] : [];
  const status = security ? 'consulta efectiva del rol' : planView ? (a ? `▶ operador ${a.index + 1}` : '○ sin ejecutar') : 'plan del escenario';
  const vars: [string, string][] = planView
    ? [['operador', a ? `${a.index + 1}/${view.steps}` : '—'], ['ubicación', a ? LOCATION_LABEL[a.step.node.location] : '—']]
    : [['código de', security ? 'la solicitud elegida' : 'el plan del escenario']];
  return (
    <div className="code-pane">
      <div className="segmented code-kinds" role="group" aria-label="Formato del código">
        {KINDS.map((k) => <button key={k.id} type="button" className={kind === k.id ? 'on' : ''} aria-pressed={kind === k.id} data-testid={`code-${k.id}`} onClick={() => set({ codeKind: k.id })}>{k.label}</button>)}
      </div>
      <div className="editors">
        <CodeListing file={meta.file} kind={cv.dialect} kindTitle={cv.dialect} status={status}
          variables={vars}
          lines={cv.lines.map((text) => ({ text }))} activeIndex={lines[0] ?? -1}
          notice={a && lines.length === 0 ? 'Este operador no tiene una línea propia en este formato.' : undefined}
          footer={CODE_FOOT} instant={instant} keywords={kind === 'sql' ? SQL_KEYWORDS : PY_KEYWORDS} comment={kind === 'sql' ? '--' : '#'} />
      </div>
    </div>
  );
}

/** Explicación completa del operador activo y, si no hay ninguno, la apertura del capítulo. */
function Explain({ view }: { view: IvfView }) {
  const a = view.active;
  return (
    <div className="explain" data-testid="explain">
      <section className="explain-block">
        <h3>{view.chapter.id}. {view.chapter.title}</h3>
        <p>{view.chapter.intro}</p>
        {view.chapter.guide && <p className="muted"><b>Pregunta guía.</b> {view.chapter.guide}</p>}
      </section>
      {a ? (
        <section className="explain-block">
          <h3><span className="lane-tag">{a.index + 1}</span> {a.step.node.label}</h3>
          <dl className="eos">
            <div><dt>Qué ocurrió</dt><dd>{a.step.note}</dd></div>
            <div className="why"><dt>Por qué</dt><dd>{pedagogyOf(a.step, view.strategy)}</dd></div>
          </dl>
        </section>
      ) : <p className="muted">Avance un operador para ver su explicación.</p>}
      {view.chapter.id === 1 && (
        <section className="explain-block">
          <h3>Conceptos</h3>
          <dl className="eos">{CONCEPTS.map((c) => <div key={c.term}><dt>{c.term}</dt><dd>{c.text} <i>({c.en})</i></dd></div>)}</dl>
        </section>
      )}
    </div>
  );
}

/** Historial navegable: un registro por operador completado; al elegirlo la reproducción salta a él. */
function History({ view }: { view: IvfView }) {
  const entries = view.ops.slice(0, view.position).map((o) => ({
    key: o.index, at: `Operador ${o.index + 1}`, source: LOCATION_LABEL[o.step.node.location], sourceClass: o.state === 'failed' ? 'failed' : '',
    label: `${OP_STATE[o.state === 'current' ? 'done' : o.state].glyph} ${o.step.node.label}`, note: o.step.note, onSelect: () => playback.seek(o.index + 1),
  }));
  return <OperationLog entries={entries} empty="Sin operadores completados todavía." label="Historial de operaciones del plan" />;
}

const TABS: { id: SideTab; label: string; testId: string }[] = [
  { id: 'code', label: 'Código', testId: 'side-code' },
  { id: 'explain', label: 'Explicación', testId: 'side-explain' },
  { id: 'history', label: 'Historial', testId: 'side-history' },
];

/** Panel lateral: código (SQL, pandas y EXPLAIN) con la línea del operador activo, explicación e historial. */
export function SidePanel({ view, locked, hidden }: { view: IvfView; locked: boolean; hidden: ReadonlySet<string> }) {
  const stored = useIvf((s) => s.sideTab);
  const set = useIvf((s) => s.set);
  const reduced = useReducedMotion(useIvf((s) => s.motion));
  // Con el candado de evaluación la explicación no se ofrece.
  const items = locked ? TABS.filter((t) => t.id !== 'explain') : TABS;
  const current = items.some((t) => t.id === stored) ? stored : 'code';
  return (
    <div className="side-panel">
      <Tabs items={items} value={current} onChange={(id) => set({ sideTab: id })} label="Contenido del panel lateral" panelId="ivf-side-panel" />
      <div id="ivf-side-panel" role="tabpanel" className="side-body">
        {current === 'code' && <CodePane view={view} hidden={hidden} instant={reduced} />}
        {current === 'explain' && <Explain view={view} />}
        {current === 'history' && <History view={view} />}
      </div>
    </div>
  );
}
