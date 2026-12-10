import { lazy, Suspense, useEffect, useMemo, useState } from 'react';
import { CATALOG, findModule } from './catalog';
import type { CatalogEntry } from './contracts';
import { Library } from './Library';
import { LoadBoundary, tagLoadErrors } from './LoadBoundary';
import { LIBRARY_HREF, useRoute } from './router';

/** Application Shell: decide qué se muestra (biblioteca o un módulo) y nada más. */
export function Shell({ catalog = CATALOG }: { catalog?: readonly CatalogEntry[] }) {
  const route = useRoute();
  const module = route.name === 'simulation' ? findModule(catalog, route.id) : undefined;
  // El componente diferido se crea una vez por módulo. Al volver a la biblioteca el módulo se desmonta;
  // si conserva su estado es porque lo guarda en su propio almacén, no por este memo.
  // `attempt` fuerza una nueva petición tras un fallo de carga (React guarda la promesa rechazada de `lazy`).
  const [attempt, setAttempt] = useState(0);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const View = useMemo(() => (module ? lazy(tagLoadErrors(module.load)) : null), [module, attempt]);

  useEffect(() => {
    document.title = module ? `${module.meta.title} — Data Visual Lab` : 'Data Visual Lab — Biblioteca de simulaciones';
  }, [module]);

  if (!module || !View) {
    return <Library missing={route.name === 'simulation' ? route.id : null} catalog={catalog} />;
  }
  return (
    <LoadBoundary key={`${module.meta.id}-${attempt}`} onRetry={() => setAttempt((n) => n + 1)}>
      <Suspense fallback={<p className="shell-loading" role="status">Cargando la simulación…</p>}>
        <View libraryHref={LIBRARY_HREF} meta={module.meta} />
      </Suspense>
    </LoadBoundary>
  );
}
