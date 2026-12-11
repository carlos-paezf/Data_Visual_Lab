import type { ReactNode } from 'react';
import type { PlaybackSnapshot, PlaybackStatus } from '../playback/contracts';
import { CopyLinkButton } from '../links/CopyLink';
import { GlossaryButton } from '../ui/GlossaryDialog';
import { Icon } from '../ui/Icons';

export interface ShellOption { id: string; label: string }

const STATUS_LABEL: Record<PlaybackStatus, string> = { idle: 'EN PAUSA', playing: 'REPRODUCIENDO', paused: 'EN PAUSA', ended: 'FIN' };

/** Región A del armazón: identidad, capítulo y variante, objetivo, enlace directo, glosario y estado de la reproducción. */
export function ShellHeader({ libraryHref, term, logo, chapters, chapterId, onChapter, variants, variantId, onVariant, objective, locked = false, labelsAreNeutral = false, glossaryModuleId, playback, clock, statusLabels, children }: {
  libraryHref: string;
  /** Término técnico del módulo, junto al enlace a la biblioteca. */
  term: string;
  logo?: ReactNode;
  chapters?: readonly ShellOption[];
  chapterId?: string;
  onChapter?: (id: string) => void;
  /** Variantes del capítulo actual; sin variantes no se dibuja el selector. */
  variants?: readonly ShellOption[];
  variantId?: string | null;
  onVariant?: (id: string) => void;
  objective?: string;
  /** Candado de evaluación: el objetivo y el nombre de las variantes no adelantan respuestas. */
  locked?: boolean;
  /** Con candado, usa los rótulos de ariants tal cual (el módulo ya los entrega neutros, p. ej. «Caso A»); por defecto se escribe «Variante A». */
  labelsAreNeutral?: boolean;
  /** Si se indica, se ofrece el glosario limitado a los términos del módulo. */
  glossaryModuleId?: string;
  /** Estado de la reproducción; null si el módulo no reproduce. */
  playback: PlaybackSnapshot | null;
  /** Reloj del dominio (por ejemplo, tiempo simulado). Sin reloj se muestra la posición lógica. */
  clock?: { label: string; value: string };
  statusLabels?: Partial<Record<PlaybackStatus, string>>;
  /** Controles propios del módulo al final de la cabecera (por ejemplo, niveles de profundidad). */
  children?: ReactNode;
}) {
  const playing = playback?.status === 'playing';
  const ended = playback?.status === 'ended';
  return (
    <header className="app-header">
      <div className="brand">
        <a className="brand-link" href={libraryHref} title="Volver a la biblioteca de simulaciones" data-testid="library-link">
          {logo ?? <Icon name="code" size={24} />}
          <div>
            <strong>Data Visual Lab</strong>
            <span>‹ Biblioteca<i> · {term}</i></span>
          </div>
        </a>
      </div>

      <div className="chapter">
        {chapters && chapters.length > 0 && (
          <>
            <label className="sr-only" htmlFor="chapter-select">Capítulo</label>
            <select id="chapter-select" value={chapterId} onChange={(e) => onChapter?.(e.target.value)}>
              {chapters.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
            </select>
          </>
        )}
        {variants && variants.length > 0 && (
          <>
            <label className="sr-only" htmlFor="variant-select">Variante del escenario</label>
            {/* Con candado, ni el rótulo ni el `value` del DOM exponen el id de la variante (puede nombrar la respuesta). */}
            <select id="variant-select"
              value={locked ? String(Math.max(0, variants.findIndex((v) => v.id === variantId))) : (variantId ?? '')}
              onChange={(e) => onVariant?.(locked ? (variants[Number(e.target.value)]?.id ?? variants[0].id) : e.target.value)}>
              {variants.map((v, i) => <option key={v.id} value={locked ? String(i) : v.id}>{locked && !labelsAreNeutral ? `Variante ${String.fromCharCode(65 + i)}` : v.label}</option>)}
            </select>
          </>
        )}
        {locked
          ? <p className="objective" data-testid="objective-hidden"><b>Modo evaluación:</b> objetivo oculto hasta que el docente autorice.</p>
          : objective && <p className="objective" title={objective}><b>Objetivo:</b> {objective}</p>}
      </div>

      <CopyLinkButton className="btn small copy-link-btn" />

      {glossaryModuleId && <GlossaryButton moduleId={glossaryModuleId} className="btn small glossary-btn" definitionsOnly={locked} />}

      {playback && (
        <div className="clock" role="group" aria-label={clock?.label ?? 'Posición de la reproducción'}>
          <Icon name="clock" size={16} />
          <span className="clock-t" data-testid="sim-time">{clock?.value ?? playback.positionLabel}</span>
          <span className={`status ${playing ? 'run' : ended ? 'end' : ''}`} data-testid="status">
            {playing ? '▶' : ended ? '■' : '❚❚'} <span>{statusLabels?.[playback.status] ?? STATUS_LABEL[playback.status]}</span>
          </span>
        </div>
      )}

      {children}
    </header>
  );
}
