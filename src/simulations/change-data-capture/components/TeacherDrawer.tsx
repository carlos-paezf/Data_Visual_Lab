import { QuestionList, TeacherPanel, type TeacherSection } from '../../../shared/teacher/TeacherPanel';
import { questionsOf } from '../content/questions';
import { GENERAL_NOTES, SHORTCUTS } from '../content/teacherGuide';
import { useCdc, type TeacherTab } from '../state/store';
import type { CdcView } from '../state/view';

const SECTIONS: readonly TeacherSection<TeacherTab>[] = [
  { id: 'questions', label: 'Preguntas', icon: 'question' },
  { id: 'notes', label: 'Notas', icon: 'note' },
];

/** Panel privado del docente: no forma parte del contenido proyectado en modo presentación. */
export function TeacherDrawer({ view }: { view: CdcView }) {
  const tab = useCdc((s) => s.teacherTab);
  const set = useCdc((s) => s.set);
  return (
    <TeacherPanel sections={SECTIONS} value={tab} onChange={(id) => set({ teacherTab: id })} onClose={() => set({ teacher: false })} canEdit={false}>
      {(current) => (
        <>
          {current === 'questions' && (
            <QuestionList questions={questionsOf(view.chapter.id).map((q) => ({ id: q.id, prompt: q.prompt, answer: q.answer, meta: `Objetivo: ${q.objective}` }))}
              onAsk={(id) => set({ question: { id, revealed: false } })} />
          )}
          {current === 'notes' && (
            <div className="drawer-body" tabIndex={0} role="region" aria-label="Notas para el docente">
              <h4>Guion sugerido</h4>
              <ul className="notes">{(view.chapter.notes ?? []).map((n) => <li key={n}>{n}</li>)}</ul>
              <h4>Para todo el simulador</h4>
              <ul className="notes">{GENERAL_NOTES.map((n) => <li key={n}>{n}</li>)}</ul>
              <h4>Atajos</h4>
              <dl className="kv shortcuts">
                {SHORTCUTS.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
              </dl>
            </div>
          )}
        </>
      )}
    </TeacherPanel>
  );
}
