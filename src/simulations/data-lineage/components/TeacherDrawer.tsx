import { QuestionList, TeacherPanel, type TeacherSection } from '../../../shared/teacher/TeacherPanel';
import { questionsOf, resolveQuestion } from '../content/questions';
import { GENERAL_NOTES, SHORTCUTS, TEACHER_GUIDE } from '../content/teacherGuide';
import { useDl, type TeacherTab } from '../state/store';
import type { DlView } from '../state/view';

const SECTIONS: readonly TeacherSection<TeacherTab>[] = [
  { id: 'questions', label: 'Preguntas', icon: 'question' },
  { id: 'guide', label: 'Guía', icon: 'guide' },
  { id: 'notes', label: 'Notas', icon: 'note' },
];

const Ul = ({ items }: { items: readonly string[] }) => <ul className="notes">{items.map((n) => <li key={n}>{n}</li>)}</ul>;

/** Panel privado del docente: no forma parte del contenido proyectado en modo presentación. */
export function TeacherDrawer({ view }: { view: DlView }) {
  const tab = useDl((s) => s.teacherTab);
  const set = useDl((s) => s.set);
  const guide = TEACHER_GUIDE[view.chapter.id];
  return (
    <TeacherPanel sections={SECTIONS} value={tab} onChange={(id) => set({ teacherTab: id })} onClose={() => set({ teacher: false })} canEdit={false}>
      {(current) => (
        <>
          {current === 'questions' && (
            <QuestionList questions={questionsOf(view.chapter.id).map((q) => resolveQuestion(q, false)).map((q) => ({ id: q.id, prompt: q.prompt, answer: q.answer, meta: `Objetivo: ${q.objective}` }))}
              onAsk={(id) => set({ question: { id, revealed: false } })} />
          )}
          {current === 'guide' && guide && (
            <div className="drawer-body" tabIndex={0} role="region" aria-label="Guía docente del capítulo">
              <p className="muted">Duración sugerida: {guide.minutes} minutos.</p>
              <h4>Preparación</h4><Ul items={guide.prepare} />
              <h4>Secuencia</h4><ol className="notes">{guide.steps.map((n) => <li key={n}>{n}</li>)}</ol>
              <h4>Para discutir</h4><Ul items={guide.discuss} />
              <h4>Errores frecuentes</h4><Ul items={guide.pitfalls} />
              <h4>Cómo evaluar</h4><Ul items={guide.assess} />
            </div>
          )}
          {current === 'notes' && (
            <div className="drawer-body" tabIndex={0} role="region" aria-label="Notas para el docente">
              <h4>Guion sugerido</h4><Ul items={view.chapter.notes} />
              <h4>Para todo el simulador</h4><Ul items={GENERAL_NOTES} />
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
