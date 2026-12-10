import { Component, type ReactNode } from 'react';
import { LIBRARY_HREF } from './router';

/** Error de red al pedir el código de un simulador (distinto de un fallo al dibujarlo). */
export class ModuleLoadError extends Error {
  constructor(readonly cause: unknown) { super('No se pudo cargar el módulo'); this.name = 'ModuleLoadError'; }
}

/** Envuelve `load()` para distinguir un fallo de carga de cualquier otro error de render. */
export function tagLoadErrors<T>(load: () => Promise<T>): () => Promise<T> {
  return () => load().catch((e: unknown) => { throw new ModuleLoadError(e); });
}

/**
 * Frontera de error de carga: si el chunk del simulador no llega (por ejemplo sin conexión) muestra un aviso con
 * salida a la biblioteca y reintento, en lugar de dejar la página vacía. Otros errores se propagan como antes.
 */
export class LoadBoundary extends Component<{ onRetry: () => void; children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) { return { error }; }
  render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    if (!(error instanceof ModuleLoadError)) throw error;
    return (
      <main className="shell-load-error" role="alert">
        <h1>No se pudo cargar la simulación</h1>
        <p>Comprueba la conexión y vuelve a intentarlo. Las simulaciones que no se han abierto antes necesitan red la primera vez.</p>
        <p>
          <button type="button" className="btn" onClick={() => { this.setState({ error: null }); this.props.onRetry(); }}>Reintentar</button>{' '}
          <a className="btn" href={LIBRARY_HREF}>Volver a la biblioteca</a>
        </p>
      </main>
    );
  }
}
