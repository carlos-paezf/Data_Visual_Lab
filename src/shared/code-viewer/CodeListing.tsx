import { memo, useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { tokenize, type CommentMark } from './tokenize';

/** Línea resaltada. Con `memo`, el listado no se vuelve a tokenizar en cada actualización: solo cambia la línea activa. */
const CodeText = memo(function CodeText({ text, keywords, comment }: { text: string; keywords?: ReadonlySet<string>; comment?: CommentMark }) {
  return <code>{tokenize(text, keywords, comment).map((tk, j) => (<span key={j} className={`tk-${tk.t}`}>{tk.v}</span>))}</code>;
});

export interface CodeListingProps {
  /** Nombre del archivo o fragmento. */
  file: string;
  /** Tipo de listado («Python simplificado», «Pseudocódigo», «SQL»…). */
  kind?: string;
  kindTitle?: string;
  /** Texto del estado de ejecución («▶ Validar», «○ sin ejecutar»). */
  status?: string;
  /** Variables relevantes del instante actual: pares nombre y valor. */
  variables?: readonly (readonly [string, string])[];
  /** Aviso sobre el listado (por ejemplo, un suceso que no corresponde a ninguna instrucción). */
  notice?: ReactNode;
  lines: readonly { text: string }[];
  /** Índice de la instrucción activa; -1 = ninguna. */
  activeIndex: number;
  /** Nota junto a la instrucción activa. */
  annotation?: string;
  /** Pie del listado (aclaraciones sobre el código). */
  footer?: ReactNode;
  /** Desplazamiento inmediato a la línea activa (movimiento reducido o reproducción rápida). */
  instant?: boolean;
  keywords?: ReadonlySet<string>;
  /** Marca de comentario de línea del lenguaje del listado; por defecto «#». */
  comment?: CommentMark;
  style?: CSSProperties;
}

/**
 * Visor de código de solo lectura: numeración, instrucción activa resaltada y centrada, anotación,
 * variables y resaltado de sintaxis. No sabe qué motor decide la instrucción activa.
 */
export function CodeListing({ file, kind, kindTitle, status, variables = [], notice, lines, activeIndex, annotation, footer, instant = false, keywords, comment, style }: CodeListingProps) {
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = body.current?.querySelector<HTMLElement>('.code-line.active');
    if (el && body.current) {
      const top = el.offsetTop - body.current.clientHeight / 2 + el.clientHeight / 2;
      body.current.scrollTo({ top, behavior: instant ? 'auto' : 'smooth' });
    }
    // Solo se desplaza cuando cambia la línea activa, no en cada actualización.
  }, [activeIndex, lines, instant]);

  return (
    <section className="editor" style={style} aria-label={`Código ${file}`}>
      <header className="editor-head">
        <span className="dots" aria-hidden="true"><i /><i /><i /></span>
        <span className="file">{file}</span>
        {kind && <span className="kind" title={kindTitle}>{kind}</span>}
        {status && <span className="exec">{status}</span>}
      </header>
      <div className="vars" role="group" aria-label="Variables">
        {variables.map(([k, v]) => (<span key={k}><i>{k}</i> = <b>{v}</b></span>))}
      </div>
      {notice && <div className="external">{notice}</div>}
      <div className="code-body" ref={body} tabIndex={0} role="group" aria-label={`Listado ${file}`}>
        {lines.map((line, i) => (
          <div key={i} className={`code-line ${i === activeIndex ? 'active' : ''}`}>
            <span className="ln">{i === activeIndex ? '▶' : i + 1}</span>
            <CodeText text={line.text} keywords={keywords} comment={comment} />
            {i === activeIndex && annotation && <span className="annot">{annotation}</span>}
          </div>
        ))}
      </div>
      {footer && <footer className="editor-foot">{footer}</footer>}
    </section>
  );
}
