import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/styles/tokens.css';
import '../../src/shared/ui/ui.css';
import '../../src/platform/platform.css';
import { CATALOG } from '../../src/platform/catalog';
import { Shell } from '../../src/platform/Shell';
import { tabularEntry } from './tabular';

/**
 * Página de pruebas: la aplicación real con un catálogo ampliado con el fixture. Solo existe en el
 * servidor de desarrollo (`/tests/fixtures/harness.html`); el build de producción parte de `index.html`
 * y no la incluye.
 */
createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <Shell catalog={[...CATALOG, tabularEntry]} />
  </StrictMode>,
);
