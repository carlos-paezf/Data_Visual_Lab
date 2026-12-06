import { useEffect, useRef } from 'react';
import { CHAPTERS } from '../../chapters';
import { usePlayer } from '../../stores/player';
import { Icon } from '../../../../shared/ui/Icons';

/** Pausa pedagógica: la pregunta se proyecta y la respuesta se revela con un botón independiente. */
export function QuestionCard() {
  const question = usePlayer((s) => s.question);
  const reveal = usePlayer((s) => s.reveal);
  const showQuestion = usePlayer((s) => s.showQuestion);
  const setChapter = usePlayer((s) => s.setChapter);
  const play = usePlayer((s) => s.play);
  const locked = usePlayer((s) => s.mode === 'evaluation' && !s.answersUnlocked);
  const answer = useRef<HTMLDivElement>(null);
  const revealed = Boolean(question?.revealed);
  // Al revelar, el foco pasa a la respuesta para que no se pierda en el documento.
  useEffect(() => { if (revealed) answer.current?.focus(); }, [revealed]);
  if (!question) return null;
  const q = CHAPTERS.flatMap((c) => c.questions).find((x) => x.id === question.id);
  if (!q) return null;
  return (
    <div className="question" role="dialog" aria-label="Pregunta para la clase" data-testid="question">
      <header>
        <span className="eyebrow"><Icon name="question" size={15} /> Pregunta para la clase</span>
        <button className="icon-btn" onClick={() => showQuestion(null)} aria-label="Cerrar pregunta"><Icon name="close" /></button>
      </header>
      <p className="prompt">{q.prompt}</p>
      {question.revealed ? (
        <div className="answer" data-testid="answer" ref={answer} tabIndex={-1}>
          <p><b>Respuesta de referencia.</b> {q.answer}</p>
          <p><b>Justificación.</b> {q.why}</p>
          <div>
            <b>Errores conceptuales frecuentes</b>
            <ul>{q.misconceptions.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        </div>
      ) : locked ? (
        <p className="locked" data-testid="answer-locked">🔒 Respuesta bloqueada. El docente debe autorizarla (control «Autorizar respuestas»).</p>
      ) : (
        <p className="muted">Dé tiempo para responder antes de revelar.</p>
      )}
      <footer>
        {!question.revealed && !locked && <button className="btn primary" onClick={reveal} data-testid="reveal" autoFocus>Revelar respuesta</button>}
        {!locked && <button className="btn" onClick={() => { setChapter(q.demo.chapter, { t: q.demo.t, variant: q.demo.variant }); play(); }}>{q.demo.label}</button>}
        <button className="btn" onClick={() => { showQuestion(null); play(); }}>Continuar</button>
      </footer>
    </div>
  );
}
