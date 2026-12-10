import { CATALOG } from './catalog';
import { metaOf, type CatalogEntry } from './contracts';
import { simulationHref } from './router';
import { GlossaryButton } from '../shared/ui/GlossaryDialog';

function Card({ entry }: { entry: CatalogEntry }) {
  const meta = metaOf(entry);
  const available = entry.status === 'available';
  const body = (
    <>
      <span className={`lib-state ${available ? 'ok' : ''}`}>{available ? '● Disponible' : '○ Planificada · no disponible'}</span>
      <h3>{meta.title}</h3>
      <p className="lib-term" lang="en">{meta.term}</p>
      <p className="lib-summary">{meta.summary}</p>
      <ul className="lib-topics" aria-label="Conceptos">
        {meta.topics.map((t) => <li key={t}>{t}</li>)}
      </ul>
      {available && <span className="lib-open" aria-hidden="true">Abrir simulación →</span>}
    </>
  );
  return (
    <li>
      {available
        ? <a className="lib-card available" href={simulationHref(meta.id)} data-testid={`open-${meta.id}`}>{body}</a>
        : <div className="lib-card planned" data-testid={`planned-${meta.id}`}>{body}</div>}
    </li>
  );
}

/** Pantalla principal: catálogo de simulaciones. Las planificadas se muestran sin enlace. */
export function Library({ missing, invalid = null, catalog = CATALOG }: { missing: string | null; invalid?: string | null; catalog?: readonly CatalogEntry[] }) {
  const available = catalog.filter((e) => e.status === 'available');
  const planned = catalog.filter((e) => e.status === 'planned');
  return (
    <div className="library">
      <header className="lib-header">
        <svg width="30" height="30" viewBox="0 0 26 26" aria-hidden="true">
          <rect x="2" y="5" width="6" height="16" rx="1.5" fill="none" stroke="var(--batch)" strokeWidth="1.8" />
          <path d="M12 8h3M12 13h3M12 18h3M18 8h3M18 13h3M18 18h3" stroke="var(--stream)" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
        <div>
          <h1>Data Visual Lab</h1>
          <p>Biblioteca de simulaciones para la cátedra de Gobernanza de Datos</p>
        </div>
        <GlossaryButton className="btn lib-glossary" />
      </header>
      <main className="lib-main">
        {invalid !== null && (
          <p className="lib-notice" role="alert" data-testid="route-invalid">
            La dirección «{invalid.length > 80 ? `${invalid.slice(0, 80)}…` : invalid}» no corresponde a ninguna página de Data Visual Lab. Elija una simulación de la biblioteca.
          </p>
        )}
        {missing && (
          <p className="lib-notice" role="alert">
            La simulación «{missing}» no está disponible. Estas son las que puede abrir.
          </p>
        )}
        <section aria-labelledby="lib-available">
          <h2 id="lib-available">Disponibles <span>{available.length}</span></h2>
          <ul className="lib-grid">{available.map((e) => <Card key={metaOf(e).id} entry={e} />)}</ul>
        </section>
        <section aria-labelledby="lib-planned">
          <h2 id="lib-planned">Planificadas <span>{planned.length}</span></h2>
          <p className="lib-note">
            Temas previstos para la plataforma. Todavía no están implementados: no tienen contenido ni se pueden abrir.
          </p>
          <ul className="lib-grid">{planned.map((e) => <Card key={metaOf(e).id} entry={e} />)}</ul>
        </section>
      </main>
      <footer className="lib-footer">Sin servicios externos · sin cuentas · sin recolección de datos. Requiere conexión para cargar cada simulación la primera vez.</footer>
    </div>
  );
}
