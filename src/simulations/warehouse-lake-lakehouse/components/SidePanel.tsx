import { CodeListing } from '../../../shared/code-viewer/CodeListing';
import { firstMention, termById, type GlossaryTerm } from '../../../shared/glossary/glossary';
import { OperationLog } from '../../../shared/inspectors/OperationLog';
import { Tabs } from '../../../shared/ui/Tabs';
import { MASKED_TEXT, presentStep } from '../content/present';
import { playback, useWll, type CodeChoice, type SideTab } from '../state/store';
import { planJsonOf, sqlOf } from '../state/plan';
import type { WllView } from '../state/view';
import { Masked } from './bits';

const SQL_KEYWORDS: ReadonlySet<string> = new Set(['SELECT', 'FROM', 'WHERE', 'GROUP', 'BY', 'JOIN', 'ON', 'AS', 'SUM', 'AND', 'OR', 'ORDER', 'INNER', 'LEFT', 'COUNT', 'BETWEEN', 'IN', 'AT', 'VERSION', 'OF', 'CREATE', 'INSERT', 'INTO', 'VALUES', 'UPDATE', 'SET', 'DELETE']);

export const DISCLAIMER = 'Listado ILUSTRATIVO (SQL genérico y JSON del plan) generado por el módulo a partir de la ejecución: es código de ejemplo, no se ejecuta ni corresponde a un producto concreto.';

/** Términos del glosario central del capítulo: núcleo (máximo dos, destacados) y apoyo (plegados). */
export function chapterTerms(view: WllView): { core: GlossaryTerm[]; support: GlossaryTerm[] } {
  const lookup = (ids: readonly string[]): GlossaryTerm[] => ids.map((id) => termById(id)).filter((t): t is GlossaryTerm => t !== undefined);
  return { core: lookup(view.chapter.terms.core.slice(0, 2)), support: lookup(view.chapter.terms.support) };
}

const CHOICES: readonly { id: CodeChoice; label: string }[] = [
  { id: 'step', label: 'Paso activo' }, { id: 'sql', label: 'SQL de la consulta' }, { id: 'plan', label: 'Plan (JSON)' },
];

/** Consulta de la que se muestra código: la que está en curso o la última terminada de la columna conductora. */
function activeQuery(view: WllView) {
  const q = view.focus.query?.query ?? null;
  if (q) return q;
  return view.s2?.query ?? null;
}

export function CodePane({ view, hidden, instant }: { view: WllView; hidden: ReadonlySet<string>; instant: boolean }) {
  const choice = useWll((s) => s.codeChoice);
  const set = useWll((s) => s.set);
  const step = view.focus.step;
  const p = step ? presentStep(step, hidden) : null;
  const query = activeQuery(view);
  const planHidden = hidden.has('code:active') || hidden.has('plan:counters') || hidden.has('query:ignored');
  const allHidden = hidden.has('code:active');
  let file = 'sin paso';
  let kind = '';
  let text: string | null = null;
  if (choice === 'step') {
    if (p?.code) { file = `paso ${view.position}`; kind = p.code.language; text = p.code.text; }
    else if (p) { file = `paso ${view.position}`; kind = '—'; }
  } else if (choice === 'sql' && query && !allHidden) {
    file = 'consulta.sql'; kind = 'SQL genérico'; text = sqlOf(view.focus.run, query);
  } else if (choice === 'plan' && query && !planHidden) {
    file = 'plan.json'; kind = 'JSON'; text = planJsonOf(view.focus.run, query, view.focus.query?.complete ?? false);
  }
  const concealed = (choice === 'step' && p !== null && p.code === null) || (choice === 'sql' && allHidden) || (choice === 'plan' && planHidden);
  const lines = (text ?? '').split('\n').map((t) => ({ text: t }));
  return (
    <div className="code-pane">
      <div className="segmented code-kinds" role="group" aria-label="Listado de código">
        {CHOICES.map((c) => <button key={c.id} type="button" className={choice === c.id ? 'on' : ''} aria-pressed={choice === c.id} data-testid={`code-${c.id}`} onClick={() => set({ codeChoice: c.id })}>{c.label}</button>)}
      </div>
      <div className="editors">
        {concealed ? <Masked what="Código" /> : (
          <CodeListing file={file} kind={kind} kindTitle={DISCLAIMER} status={step ? `▶ paso ${view.position}` : '○ sin iniciar'}
            variables={[['paso', step ? `${view.position}/${view.total}` : '—'], ['listado', 'ilustrativo']]}
            lines={lines} activeIndex={-1} footer={DISCLAIMER} instant={instant} keywords={choice === 'sql' || kind.toLowerCase() === 'sql' ? SQL_KEYWORDS : undefined} comment="--"
            notice={text === null ? (choice === 'step' ? 'Este paso no tiene código propio.' : 'Aún no hay una consulta: avance hasta ella.') : undefined} />
        )}
      </div>
    </div>
  );
}

export function Explain({ view, hidden, locked }: { view: WllView; hidden: ReadonlySet<string>; locked: boolean }) {
  const { core, support } = chapterTerms(view);
  const step = view.focus.step;
  const p = step ? presentStep(step, hidden) : null;
  return (
    <div className="explain" data-testid="explain" tabIndex={0} role="region" aria-label="Explicación de la posición actual">
      {locked ? <p className="muted">El objetivo, la introducción y los conceptos del capítulo se muestran al terminar la evaluación.</p> : (
        <section className="explain-block">
          <h3>{view.chapter.id}. {view.chapter.title}</h3>
          <p data-testid="explain-objective"><b>Objetivo.</b> {view.chapter.objective}</p>
          <p>{view.chapter.intro}</p>
          <p className="muted"><b>Pregunta guía.</b> {view.chapter.guide}</p>
          <p className="muted" data-testid="variant-note"><b>Variante.</b> {view.variant.note}</p>
        </section>
      )}
      <section className="explain-block" data-testid="explain-op">
        {p && step ? (
          <>
            <h3><span className="lane-tag">{view.position}</span> {p.label} <small className="muted">{p.component}</small></h3>
            <dl className="eos">
              <div><dt>Explicación</dt><dd>{p.explanation ?? MASKED_TEXT}</dd></div>
              <div className="why"><dt>Limitación</dt><dd>{p.limitation ?? MASKED_TEXT}</dd></div>
            </dl>
          </>
        ) : <p className="muted">Avance un paso para ver su explicación.</p>}
      </section>
      {!locked && core.length > 0 && (
        <section className="explain-block" data-testid="explain-core-terms">
          <h3>Conceptos del capítulo</h3>
          <dl className="eos eos-terms">{core.map((t) => <div key={t.id}><dt>{firstMention(t)}</dt><dd>{t.definition}{t.note ? <> <span className="muted">{t.note}</span></> : null}</dd></div>)}</dl>
        </section>
      )}
      {!locked && support.length > 0 && (
        <details className="explain-block wll-support-terms" data-testid="explain-support-terms">
          <summary>{`Conceptos de apoyo (${support.length})`}</summary>
          <dl className="eos eos-terms">{support.map((t) => <div key={t.id}><dt>{firstMention(t)}</dt><dd>{t.definition}</dd></div>)}</dl>
        </details>
      )}
    </div>
  );
}

/** Inspector: los diez campos del paso (entrada, ubicación, componente, operación, metadatos, resultado, métrica, código, explicación y limitación). */
export function Inspector({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const step = view.focus.step;
  if (hidden.has('inspector:step')) return <p className="muted wll-empty" data-testid="inspector-hidden">El inspector del paso se oculta en evaluación.</p>;
  if (!step) return <p className="muted wll-empty" data-testid="inspector-empty">Avance un paso para inspeccionarlo.</p>;
  const p = presentStep(step, hidden);
  const rows: [string, string | null][] = [
    ['Paso', `${view.position} de ${view.total} · ${p.label}`], ['Entrada', p.input], ['Ubicación', p.location], ['Componente activo', p.component], ['Operación', p.operation],
    ['Metadatos usados', p.metadataUsed], ['Resultado', p.result], ['Métrica', p.metrics], ['Limitación', p.limitation],
  ];
  return (
    <dl className="kv wll-inspector" data-testid="inspector" tabIndex={0} aria-label="Inspector del paso activo">
      {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? MASKED_TEXT}</dd></div>)}
    </dl>
  );
}

export function History({ view, hidden }: { view: WllView; hidden: ReadonlySet<string> }) {
  const concealed = hidden.has('history:results');
  const entries = view.focus.run.steps.slice(0, view.position).map((s, i) => {
    const p = presentStep(s, hidden);
    return { key: i, at: `Paso ${i + 1}`, source: p.component, sourceClass: '', label: p.label, note: concealed || p.result === null ? '' : p.result, onSelect: () => playback.seek(i + 1) };
  });
  return <OperationLog entries={entries} empty="Sin pasos aplicados todavía." label="Historial de pasos de la ejecución" />;
}

const TABS: { id: SideTab; label: string; testId: string }[] = [
  { id: 'explain', label: 'Explicación', testId: 'side-explain' },
  { id: 'code', label: 'Código', testId: 'side-code' },
  { id: 'inspector', label: 'Inspector', testId: 'side-inspector' },
  { id: 'history', label: 'Historial', testId: 'side-history' },
];

/** Panel lateral: Explicación · Código · Inspector · Historial. */
export function SidePanel({ view, locked, hidden, instant }: { view: WllView; locked: boolean; hidden: ReadonlySet<string>; instant: boolean }) {
  const stored = useWll((s) => s.sideTab);
  const set = useWll((s) => s.set);
  const items = TABS;
  const current = items.some((t) => t.id === stored) ? stored : 'code';
  return (
    <div className="side-panel">
      <Tabs items={items} value={current} onChange={(id) => set({ sideTab: id })} label="Contenido del panel lateral" panelId="wll-side-panel" />
      <div id="wll-side-panel" role="tabpanel" className="side-body">
        {current === 'explain' && <Explain view={view} hidden={hidden} locked={locked} />}
        {current === 'code' && <CodePane view={view} hidden={hidden} instant={instant} />}
        {current === 'inspector' && <Inspector view={view} hidden={hidden} />}
        {current === 'history' && <History view={view} hidden={hidden} />}
      </div>
    </div>
  );
}
