import { useState } from 'react';
import { Icon } from '../ui/Icons';

/** Menú que proyecta cualquier pregunta del capítulo (solo el enunciado) durante una evaluación. */
export function QuestionMenu({ questions, onPick }: { questions: readonly { id: string; prompt: string }[]; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="eval-questions" onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); } }}>
      <button className={`btn toggle ${open ? 'on' : ''}`} aria-expanded={open} aria-controls="eval-question-list" disabled={!questions.length}
        onClick={() => setOpen(!open)} data-testid="eval-questions"
        title={questions.length ? 'Proyectar una pregunta de este capítulo (sin la respuesta)' : 'Este capítulo no tiene preguntas'}>
        <Icon name="question" size={16} /><span>Preguntas ({questions.length})</span>
      </button>
      {open && (
        <ul id="eval-question-list" className="eval-question-list" aria-label="Preguntas del capítulo">
          {questions.map((q, i) => (
            <li key={q.id}>
              <button onClick={() => { setOpen(false); onPick(q.id); }} data-testid={`eval-question-${q.id}`}>
                <b>{i + 1}.</b> {q.prompt}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Control del docente para autorizar la revelación de respuestas durante la evaluación. */
export function UnlockAnswersButton({ unlocked, onRequest }: { unlocked: boolean; onRequest: () => void }) {
  return (
    <button className={`btn toggle ${unlocked ? 'on' : ''}`} onClick={() => !unlocked && onRequest()}
      aria-pressed={unlocked} disabled={unlocked} data-testid="unlock-answers"
      title="Solo el docente: permite mostrar respuestas y explicaciones durante la evaluación">
      <Icon name="teacher" size={16} /><span>{unlocked ? '🔓 Respuestas autorizadas' : '🔒 Autorizar respuestas'}</span>
    </button>
  );
}
