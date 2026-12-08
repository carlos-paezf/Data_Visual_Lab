import { QuestionList, TeacherPanel, type TeacherSection } from '../../../shared/teacher/TeacherPanel';
import { variantsOf } from '../content/chapters';
import { questionsOf } from '../content/questions';
import { useMed, type TeacherTab } from '../state/store';
import { useMode, type MedView } from '../state/view';

const SECTIONS: readonly TeacherSection<TeacherTab>[] = [
  { id: 'questions', label: 'Preguntas', icon: 'question' },
  { id: 'notes', label: 'Notas', icon: 'note' },
  { id: 'lab', label: 'Laboratorio', icon: 'sliders', editing: true },
];

/** Panel privado del docente: no forma parte del contenido proyectado en modo presentación. */
export function TeacherDrawer({ view }: { view: MedView }) {
  const tab = useMed((s) => s.teacherTab);
  const variantId = useMed((s) => s.variantId);
  const set = useMed((s) => s.set);
  const setVariant = useMed((s) => s.setVariant);
  const mode = useMode();
  const variants = variantsOf(view.chapter);
  return (
    <TeacherPanel sections={SECTIONS} value={tab} onChange={(id) => set({ teacherTab: id })} onClose={() => set({ teacher: false })}
      canEdit={mode.mode === 'lab'} editHint="El laboratorio cambia la política de calidad: solo está disponible en modo Laboratorio.">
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
              <h4>Atajos</h4>
              <dl className="kv shortcuts">
                <div><dt>Espacio</dt><dd>Reproducir o pausar</dd></div>
                <div><dt>← / →</dt><dd>Operación anterior / siguiente</dd></div>
                <div><dt>R</dt><dd>Volver al inicio</dd></div>
                <div><dt>F</dt><dd>Pantalla completa</dd></div>
                <div><dt>C / M</dt><dd>Código / métricas</dd></div>
                <div><dt>D / P</dt><dd>Docente / presentación</dd></div>
                <div><dt>Esc</dt><dd>Cerrar pregunta y paneles</dd></div>
              </dl>
            </div>
          )}
          {current === 'lab' && (
            <div className="drawer-body" data-testid="lab">
              <fieldset>
                <legend>Política de calidad</legend>
                {variants.length > 1 ? variants.map((v) => (
                  <label key={v.id} className="med-radio">
                    <input type="radio" name="med-policy" checked={variantId === v.id} onChange={() => setVariant(v.id)} data-testid={`lab-${v.id}`} />
                    <span><b>{v.label}</b><small>{v.note}</small></span>
                  </label>
                )) : <p className="muted">Este capítulo no ofrece variantes de política.</p>}
              </fieldset>
            </div>
          )}
        </>
      )}
    </TeacherPanel>
  );
}
