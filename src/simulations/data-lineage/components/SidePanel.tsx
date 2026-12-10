import { useEffect, useState } from 'react';
import { OperationLog } from '../../../shared/inspectors/OperationLog';
import { Tabs } from '../../../shared/ui/Tabs';
import { MASKED_TEXT, presentStep } from '../content/present';
import { playback, useDl, type SideTab } from '../state/store';
import type { DlView } from '../state/view';

interface TermView { readonly id: string; readonly name: string; readonly definition: string; readonly note?: string }

/**
 * Términos del glosario del capítulo, cargados bajo demanda: el glosario completo NO entra en el fragmento del módulo (se descarga
 * una vez, al abrir el panel de explicación, y se comparte con el diálogo del glosario).
 */
function useChapterTerms(view: DlView): { core: TermView[]; support: TermView[] } | null {
  const [terms, setTerms] = useState<{ core: TermView[]; support: TermView[] } | null>(null);
  const chapterId = view.chapter.id;
  useEffect(() => {
    let live = true;
    void import('../../../shared/glossary/glossary').then(({ termById, firstMention }) => {
      if (!live) return;
      const pick = (ids: readonly string[]): TermView[] => ids.flatMap((id) => { const t = termById(id); return t ? [{ id: t.id, name: firstMention(t), definition: t.definition, note: t.note }] : []; });
      setTerms({ core: pick(view.chapter.terms.core.slice(0, 2)), support: pick(view.chapter.terms.support) });
    });
    return () => { live = false; };
  }, [chapterId, view.chapter.terms]);
  return terms;
}

export function Explain({ view, hidden, locked }: { view: DlView; hidden: ReadonlySet<string>; locked: boolean }) {
  const terms = useChapterTerms(view);
  const p = view.step ? presentStep(view, hidden) : null;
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
        {p ? (
          <>
            <h3><span className="lane-tag">{view.position}</span> {p.label}</h3>
            <dl className="eos"><div className="why"><dt>Por qué</dt><dd>{p.why ?? MASKED_TEXT}</dd></div></dl>
          </>
        ) : <p className="muted">Avance un paso para ver su explicación.</p>}
      </section>
      {!locked && terms && terms.core.length > 0 && (
        <section className="explain-block" data-testid="explain-core-terms">
          <h3>Conceptos del capítulo</h3>
          <dl className="eos eos-terms">{terms.core.map((t) => <div key={t.id}><dt>{t.name}</dt><dd>{t.definition}{t.note ? <> <span className="muted">{t.note}</span></> : null}</dd></div>)}</dl>
        </section>
      )}
      {!locked && terms && terms.support.length > 0 && (
        <details className="explain-block dl-support-terms" data-testid="explain-support-terms">
          <summary>{`Conceptos de apoyo (${terms.support.length})`}</summary>
          <dl className="eos eos-terms">{terms.support.map((t) => <div key={t.id}><dt>{t.name}</dt><dd>{t.definition}</dd></div>)}</dl>
        </details>
      )}
    </div>
  );
}

export function History({ view, hidden }: { view: DlView; hidden: ReadonlySet<string> }) {
  const concealed = hidden.has('history:results');
  const entries = view.trace.steps.slice(0, view.position).map((s, i) => ({
    key: i, at: `Paso ${i + 1}`, source: '', sourceClass: '', label: s.kind === 'op' ? s.title : s.kind === 'version' ? 'Nueva versión de un dataset' : s.kind === 'run-start' ? 'Inicio de una ejecución' : 'Fin de una ejecución',
    note: concealed ? '' : s.detail, onSelect: () => playback.seek(i + 1),
  }));
  return <OperationLog entries={entries} empty="Sin pasos aplicados todavía." label="Historial de pasos de la ejecución" />;
}

const TABS: { id: SideTab; label: string; testId: string }[] = [
  { id: 'explain', label: 'Explicación', testId: 'side-explain' },
  { id: 'history', label: 'Historial', testId: 'side-history' },
];

/** Panel lateral: Explicación · Historial. */
export function SidePanel({ view, locked, hidden }: { view: DlView; locked: boolean; hidden: ReadonlySet<string> }) {
  const stored = useDl((s) => s.sideTab);
  const set = useDl((s) => s.set);
  const current = TABS.some((t) => t.id === stored) ? stored : 'explain';
  return (
    <div className="side-panel">
      <Tabs items={TABS} value={current} onChange={(id) => set({ sideTab: id })} label="Contenido del panel lateral" panelId="dl-side-panel" />
      <div id="dl-side-panel" role="tabpanel" className="side-body">
        {current === 'explain' && <Explain view={view} hidden={hidden} locked={locked} />}
        {current === 'history' && <History view={view} hidden={hidden} />}
      </div>
    </div>
  );
}
