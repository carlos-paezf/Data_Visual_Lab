import { QuestionList, TeacherPanel, type TeacherSection } from '../../../shared/teacher/TeacherPanel';
import { NOTES } from '../content/notes';
import { QUESTIONS } from '../content/questions';
import type { DqQuestion } from '../content/types';
import { useDq, type TeacherTab } from '../state/store';
import type { DqView } from '../state/view';

export const questionsOf = (chapterId: number): readonly DqQuestion[] => QUESTIONS.filter((q) => q.chapter === chapterId);

const SECTIONS: readonly TeacherSection<TeacherTab>[] = [
  { id: 'questions', label: 'Preguntas', icon: 'question' },
  { id: 'notes', label: 'Notas', icon: 'note' },
];

function NotesSection({ chapterId }: { chapterId: number }) {
  return (
    <div className="drawer-body">
      <h4>Guion sugerido</h4>
      <ul className="notes">{(NOTES[chapterId] ?? []).map((n) => <li key={n}>{n}</li>)}</ul>
      <h4>Atajos</h4>
      <dl className="kv shortcuts">
        <div><dt>Espacio</dt><dd>Reproducir o pausar</dd></div>
        <div><dt>← / →</dt><dd>Paso anterior / siguiente</dd></div>
        <div><dt>R</dt><dd>Volver al inicio</dd></div>
        <div><dt>F</dt><dd>Pantalla completa</dd></div>
        <div><dt>C / M</dt><dd>Código / métricas</dd></div>
        <div><dt>D / P</dt><dd>Docente / presentación</dd></div>
        <div><dt>Esc</dt><dd>Cerrar inspector y paneles</dd></div>
      </dl>
    </div>
  );
}

/** Panel privado del docente: no forma parte del contenido proyectado en modo presentación. */
export function TeacherDrawer({ view }: { view: DqView }) {
  const tab = useDq((s) => s.teacherTab);
  const set = useDq((s) => s.set);
  return (
    <TeacherPanel sections={SECTIONS} value={tab} onChange={(id) => set({ teacherTab: id })} onClose={() => set({ teacher: false })} canEdit={false}>
      {(current) => (
        <>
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
