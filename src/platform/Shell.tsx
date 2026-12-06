import { lazy, Suspense, useEffect, useMemo } from 'react';
import { availableModule } from './catalog';
import { Library } from './Library';
import { LIBRARY_HREF, useRoute } from './router';

/** Application Shell: decide qué se muestra (biblioteca o un módulo) y nada más. */
export function Shell() {
  const route = useRoute();
  const module = route.name === 'simulation' ? availableModule(route.id) : undefined;
  // El componente diferido se crea una vez por módulo: volver a la biblioteca y regresar no reinicia su estado.
  const View = useMemo(() => (module ? lazy(module.load) : null), [module]);

  useEffect(() => {
    document.title = module ? `${module.meta.title} — Data Visual Lab` : 'Data Visual Lab — Biblioteca de simulaciones';
  }, [module]);

  if (!module || !View) {
    return <Library missing={route.name === 'simulation' ? route.id : null} />;
  }
  return (
    <Suspense fallback={<p className="shell-loading" role="status">Cargando la simulación…</p>}>
      <View libraryHref={LIBRARY_HREF} />
    </Suspense>
  );
}
