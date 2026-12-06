import type { ReactNode } from 'react';
import { Icon } from '../ui/Icons';
import { Tabs } from '../ui/Tabs';

export interface TeacherSection<T extends string> {
  id: T;
  label: string;
  icon: string;
  /** La sección modifica la configuración de la simulación: solo se ofrece cuando `canEdit` es cierto. */
  editing?: boolean;
}

/**
 * Panel privado del docente (ranura `drawer` del armazón): cabecera, secciones en pestañas y cuerpo.
 * No conoce ningún dominio: qué secciones hay y qué contiene cada una lo decide el módulo. Las secciones
 * que editan la configuración se desactivan fuera del modo que lo permite y la selección cae en la
 * primera sección de solo lectura.
 */
export function TeacherPanel<T extends string>({ sections, value, onChange, onClose, canEdit, editHint, children }: {
  sections: readonly TeacherSection<T>[];
  value: T;
  onChange: (id: T) => void;
  onClose: () => void;
  canEdit: boolean;
  /** Aviso que se muestra cuando hay secciones desactivadas. */
  editHint?: string;
  /** Contenido de la sección vigente. */
  children: (current: T) => ReactNode;
}) {
  const selected = sections.find((s) => s.id === value) ?? sections[0];
  const current = !canEdit && selected.editing ? (sections.find((s) => !s.editing) ?? selected).id : selected.id;
  const blocked = !canEdit && sections.some((s) => s.editing);
  return (
    <aside className="drawer" aria-label="Panel del docente" tabIndex={-1}>
      <header>
        <span className="eyebrow">Panel del docente</span>
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar panel del docente"><Icon name="close" /></button>
      </header>
      <Tabs label="Secciones del panel del docente" value={current} onChange={onChange} panelId="drawer-panel"
        items={sections.map((s) => ({
          id: s.id, testId: `tab-${s.id}`, disabled: !canEdit && Boolean(s.editing),
          title: !canEdit && s.editing ? 'Disponible en modo Laboratorio' : undefined,
          label: <><Icon name={s.icon} size={14} />{s.label}</>,
        }))} />
      {blocked && editHint && <p className="drawer-hint">{editHint}</p>}
      <div id="drawer-panel" role="tabpanel" className="drawer-panel">{children(current)}</div>
    </aside>
  );
}

export interface TeacherQuestion {
  id: string;
  prompt: string;
  answer: string;
  /** Línea de contexto bajo el enunciado (cuándo se pregunta, qué objetivo evalúa). */
  meta?: string;
}

/** Lista de preguntas del capítulo para el docente: enunciado, respuesta plegada y botón para proyectarla. */
export function QuestionList({ questions, onAsk, intro = 'Proyecte la pregunta; la respuesta permanece oculta hasta que la revele.', empty = 'Este capítulo no tiene preguntas.' }: {
  questions: readonly TeacherQuestion[];
  onAsk: (id: string) => void;
  intro?: string;
  empty?: string;
}) {
  return (
    <div className="drawer-body">
      <p className="muted">{questions.length ? intro : empty}</p>
      {questions.map((q) => (
        <article key={q.id} className="q-card">
          <p><b>{q.prompt}</b></p>
          {q.meta && <p className="muted">{q.meta}</p>}
          <details>
            <summary>Respuesta (solo docente)</summary>
            <p>{q.answer}</p>
          </details>
          <button className="btn small" onClick={() => onAsk(q.id)} data-testid={`ask-${q.id}`}>Proyectar pregunta</button>
        </article>
      ))}
    </div>
  );
}
