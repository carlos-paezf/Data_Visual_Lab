import { QuestionCard as SharedQuestionCard } from '../../../../shared/evaluation/QuestionCard';
import { CHAPTERS } from '../../chapters';
import { usePlayer } from '../../stores/player';

/** Adaptador: toma la pregunta proyectada del almacén y añade la acción propia del módulo (ir a la demostración). */
export function QuestionCard() {
  const question = usePlayer((s) => s.question);
  const reveal = usePlayer((s) => s.reveal);
  const showQuestion = usePlayer((s) => s.showQuestion);
  const setChapter = usePlayer((s) => s.setChapter);
  const play = usePlayer((s) => s.play);
  const locked = usePlayer((s) => s.mode === 'evaluation' && !s.answersUnlocked);
  if (!question) return null;
  const q = CHAPTERS.flatMap((c) => c.questions).find((x) => x.id === question.id);
  if (!q) return null;
  return (
    <SharedQuestionCard question={q} revealed={question.revealed} locked={locked}
      onReveal={reveal} onClose={() => showQuestion(null)} onContinue={() => { showQuestion(null); play(); }}
      actions={<button className="btn" onClick={() => { setChapter(q.demo.chapter, { t: q.demo.t, variant: q.demo.variant }); play(); }}>{q.demo.label}</button>} />
  );
}
