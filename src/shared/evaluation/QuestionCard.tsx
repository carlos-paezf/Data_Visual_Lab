import { useEffect, useRef, type ReactNode } from 'react';
import { Icon } from '../ui/Icons';
import type { QuestionContent } from './contracts';

/**
 * Pausa pedagógica: la pregunta se proyecta y la respuesta se revela con un botón independiente.
 * Con el candado de evaluación la respuesta no se puede revelar ni permanece a la vista si ya se había revelado. `actions` admite botones propios
 * del módulo (por ejemplo, saltar al escenario que demuestra la respuesta).
 */
export function QuestionCard({ question, revealed, locked, onReveal, onClose, onContinue, actions }: {
  question: QuestionContent;
  revealed: boolean;
  locked: boolean;
  onReveal: () => void;
  onClose: () => void;
  onContinue: () => void;
  actions?: ReactNode;
}) {
  const answer = useRef<HTMLDivElement>(null);
  // Al revelar, el foco pasa a la respuesta para que no se pierda en el documento.
  useEffect(() => { if (revealed && !locked) answer.current?.focus(); }, [revealed, locked]);
  return (
    <div className="question" role="dialog" aria-label="Pregunta para la clase" data-testid="question">
      <header>
        <span className="eyebrow"><Icon name="question" size={15} /> Pregunta para la clase</span>
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar pregunta"><Icon name="close" /></button>
      </header>
      <p className="prompt">{question.prompt}</p>
      {revealed && !locked ? (
        <div className="answer" data-testid="answer" ref={answer} tabIndex={-1}>
          <p><b>Respuesta de referencia.</b> {question.answer}</p>
          <p><b>Justificación.</b> {question.why}</p>
          <div>
            <b>Errores conceptuales frecuentes</b>
            <ul>{question.misconceptions.map((m) => <li key={m}>{m}</li>)}</ul>
          </div>
        </div>
      ) : locked ? (
        <p className="locked" data-testid="answer-locked">🔒 Respuesta bloqueada. El docente debe autorizarla (control «Autorizar respuestas»).</p>
      ) : (
        <p className="muted">Dé tiempo para responder antes de revelar.</p>
      )}
      <footer>
        {!revealed && !locked && <button className="btn primary" onClick={onReveal} data-testid="reveal" autoFocus>Revelar respuesta</button>}
        {!locked && actions}
        <button className="btn" onClick={onContinue}>Continuar</button>
      </footer>
    </div>
  );
}
