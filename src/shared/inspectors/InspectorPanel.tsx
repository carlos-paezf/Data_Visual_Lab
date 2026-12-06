import type { ReactNode } from 'react';
import { Icon } from '../ui/Icons';

/**
 * Contenedor de inspector: encabezado con rótulo, título y cierre, y cuerpo desplazable. Qué se
 * inspecciona (un evento, una fila, un nodo, un estado) y cómo se muestra lo decide el módulo.
 */
export function InspectorPanel({ label, eyebrow, title, onClose, closeLabel = 'Cerrar inspector', children }: {
  /** Nombre accesible del panel. */
  label: string;
  eyebrow: string;
  title: ReactNode;
  onClose: () => void;
  closeLabel?: string;
  children: ReactNode;
}) {
  return (
    <section className="inspector" aria-label={label}>
      <header>
        <div>
          <span className="eyebrow">{eyebrow}</span>
          <h2>{title}</h2>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label={closeLabel}><Icon name="close" /></button>
      </header>
      <div className="insp-scroll">{children}</div>
    </section>
  );
}

/** Lista de propiedades (nombre y valor) de lo inspeccionado. */
export function PropertyList({ items }: { items: readonly { label: string; value: ReactNode }[] }) {
  return (
    <dl className="kv cols">
      {items.map((it) => <div key={it.label}><dt>{it.label}</dt><dd>{it.value}</dd></div>)}
    </dl>
  );
}
